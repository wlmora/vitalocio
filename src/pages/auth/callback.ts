import type { APIRoute } from 'astro';
import { toSessionProfile, writeSessionProfile } from '../../lib/profile-cache';
import { LOGIN_PATH, sanitizeNext } from '../../lib/urls';

export const prerender = false;

const TEXT_HEADERS = { 'Content-Type': 'text/plain; charset=utf-8' } as const;

/**
 * `GET /auth/callback` — destino de OAuth y magic link (spec 02 §10.5, §12.2).
 *
 * 1. Exige `code` (PKCE); sin él → 400.
 * 2. `exchangeCodeForSession(code)` crea la sesión en cookies.
 * 3. `next` se sanea con `sanitizeNext`: solo destinos bajo `/admin`.
 * 4. Con el rol real en la mano, un usuario sin permiso de administrador
 *    aterriza en `/acceso` (estado "sin acceso") en lugar de un 403.
 */
export const GET: APIRoute = async (context) => {
  const code = context.url.searchParams.get('code');
  if (!code) {
    return new Response('Falta el código de autenticación', {
      status: 400,
      headers: TEXT_HEADERS,
    });
  }

  const next = sanitizeNext(context.url.searchParams.get('next'));

  const { error } = await context.locals.supabase.auth.exchangeCodeForSession(code);
  if (error) {
    console.warn('[auth/callback]', error.message);
    return context.redirect(`${LOGIN_PATH}?error=callback`);
  }

  const {
    data: { user },
  } = await context.locals.supabase.auth.getUser();

  if (!user) {
    return context.redirect(LOGIN_PATH);
  }

  const { data: profile, error: profileError } = await context.locals.supabase.rpc('ensure_profile');
  if (profileError) console.warn('[auth/callback] ensure_profile:', profileError.message);

  // La siguiente navegación a `/admin` reutiliza la caché firmada.
  if (profile?.auth_user_id) {
    writeSessionProfile(context.cookies, profile.auth_user_id, toSessionProfile(profile));
  }

  const isAdmin = profile?.role === 'admin' && profile?.account_status === 'active';
  if (!isAdmin && next.startsWith('/admin')) {
    return context.redirect(LOGIN_PATH);
  }

  return context.redirect(next);
};
