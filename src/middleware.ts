import { defineMiddleware } from 'astro:middleware';
import {
  applySupabaseCacheHeaders,
  createSupabaseServerClient,
} from './lib/supabase';
import {
  clearSessionProfile,
  readSessionProfile,
  toSessionProfile,
  writeSessionProfile,
} from './lib/profile-cache';
import { ADMIN_PATH, LOGIN_PATH } from './lib/urls';

/**
 * Protección de rutas privadas (spec 02 §10.4; spec 03 §11.7).
 *
 * - La landing y el resto de páginas públicas no pagan ningún coste:
 *   `isPrivate()` corta antes de tocar Supabase.
 * - En rutas privadas se crea el cliente único y se valida la sesión con
 *   `getUser()` (nunca `getSession()`). `ensure_profile()` se ejecuta solo
 *   cuando no hay copia firmada vigente en la cookie de sesión, para que
 *   `Astro.locals.profile` siempre exista sin pagar un RPC por navegación.
 * - `/mi-espacio/*` redirige (es una navegación): anónimo →
 *   `/acceso?next=…`, sin perfil → `/acceso?error=profile`, admin →
 *   `/admin`, cuenta no activa → `/acceso?error=suspended`.
 * - `/api/portal/*` **no redirige**: el middleware solo prepara el cliente
 *   y el perfil; los endpoints responden 401/403 en JSON (spec 03 §11.7).
 * - Toda respuesta privada sale con las cabeceras anti-caché de Supabase
 *   (`applySupabaseCacheHeaders`) y las cabeceras de seguridad.
 */
const PRIVATE_PREFIXES = ['/admin', '/api/admin', '/api/auth', '/api/portal', '/auth/'];

const SECURITY_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
} as const;

function isPrivate(pathname: string): boolean {
  // `/403` es una página de estado privada: aunque no requiere sesión, debe
  // salir con `Cache-Control: private, no-store` y las cabeceras de seguridad.
  return (
    pathname === '/acceso' ||
    pathname === '/403' ||
    pathname.startsWith('/mi-espacio') ||
    PRIVATE_PREFIXES.some((p) => pathname.startsWith(p))
  );
}

export const onRequest = defineMiddleware(async (context, next) => {
  if (!isPrivate(context.url.pathname)) {
    return next(); // La landing no paga ningún coste.
  }

  // Astro 7: `APIContext` no expone `response`, así que el cliente recibe el
  // contexto completo y acumula sus cabeceras anti-caché internamente.
  const supabase = createSupabaseServerClient(context);
  context.locals.supabase = supabase;

  const {
    data: { user },
  } = await supabase.auth.getUser(); // Nunca getSession().

  context.locals.user = user ?? null;
  context.locals.profile = null;

  if (user) {
    // `getUser()` sigue validando la sesión contra Supabase en cada petición.
    // `ensure_profile()` solo se ejecuta si no hay una copia firmada vigente
    // para este `user.id`: en navegaciones seguidas el panel ahorra un
    // round-trip por clic (además de los que ya elimina el prefetch).
    const cached = await readSessionProfile(context.cookies, user.id);
    if (cached) {
      context.locals.profile = cached;
    } else {
      const { data } = await supabase.rpc('ensure_profile');
      if (data) {
        const profile = toSessionProfile(data);
        context.locals.profile = profile;
        await writeSessionProfile(context.cookies, user.id, profile);
      }
    }
  } else {
    await clearSessionProfile(context.cookies);
  }

  // Toda respuesta privada lleva las cabeceras de Supabase y las de seguridad.
  // Se aplica en cada salida: `getUser()` puede haber refrescado tokens y
  // escrito cookies antes de un `redirect` o un 403.
  const protect = (response: Response): Response => {
    applySupabaseCacheHeaders(context, response);
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
      response.headers.set(key, value);
    }
    return response;
  };

  // Guardia del portal (spec 03 §11.7): `/mi-espacio/*` redirige porque es
  // una navegación; la categoría se valida en cada módulo, no aquí.
  if (context.url.pathname.startsWith('/mi-espacio')) {
    if (!user) {
      const nextPath = encodeURIComponent(context.url.pathname + context.url.search);
      return protect(context.redirect(`${LOGIN_PATH}?next=${nextPath}`));
    }

    const portalProfile = context.locals.profile;
    if (!portalProfile) {
      return protect(context.redirect(`${LOGIN_PATH}?error=profile`));
    }
    if (portalProfile.role === 'admin') {
      return protect(context.redirect(ADMIN_PATH));
    }
    if (portalProfile.role !== 'user' || portalProfile.account_status !== 'active') {
      return protect(context.redirect(`${LOGIN_PATH}?error=suspended`));
    }
  }

  if (context.url.pathname.startsWith('/admin')) {
    if (!user) {
      const nextPath = encodeURIComponent(context.url.pathname + context.url.search);
      return protect(context.redirect(`${LOGIN_PATH}?next=${nextPath}`));
    }

    const profile = context.locals.profile;
    if (!profile || profile.role !== 'admin' || profile.account_status !== 'active') {
      return protect(
        new Response('Acceso denegado', {
          status: 403,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }),
      );
    }
  }

  return protect(await next());
});
