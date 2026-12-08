import { defineMiddleware } from 'astro:middleware';
import {
  applySupabaseCacheHeaders,
  createSupabaseServerClient,
} from './lib/supabase';

/**
 * Protección de rutas privadas (spec 02 §10.4).
 *
 * - La landing y el resto de páginas públicas no pagan ningún coste:
 *   `isPrivate()` corta antes de tocar Supabase.
 * - En rutas privadas se crea el cliente único, se valida la sesión con
 *   `getUser()` (nunca `getSession()`) y se ejecuta `ensure_profile()`,
 *   idempotente y barato, para que `Astro.locals.profile` siempre exista.
 * - Toda respuesta privada sale con las cabeceras anti-caché de Supabase
 *   (`applySupabaseCacheHeaders`) y las cabeceras de seguridad.
 */
const PRIVATE_PREFIXES = ['/admin', '/api/admin', '/api/auth', '/auth/'];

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
    const { data } = await supabase.rpc('ensure_profile');
    context.locals.profile = data ?? null;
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

  if (context.url.pathname.startsWith('/admin')) {
    if (!user) {
      const nextPath = encodeURIComponent(context.url.pathname + context.url.search);
      return protect(context.redirect(`/acceso?next=${nextPath}`));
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
