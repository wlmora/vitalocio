import type { APIRoute } from 'astro';
import { recordLoginIntent } from '../../lib/portal-intents';
import { toSessionProfile, writeSessionProfile } from '../../lib/profile-cache';
import { LOGIN_PATH, PORTAL_PATH, resolveLanding, sanitizeNext } from '../../lib/urls';

export const prerender = false;

const TEXT_HEADERS = { 'Content-Type': 'text/plain; charset=utf-8' } as const;

/**
 * `GET /auth/callback` — destino de OAuth y magic link (spec 02 §10.5,
 * §12.2; spec 03 §11.3–§11.4).
 *
 * 1. Exige `code` (PKCE); sin él → 400.
 * 2. `exchangeCodeForSession(code)` crea la sesión en cookies.
 * 3. `next` se sanea con `sanitizeNext` (solo `/admin` o `/mi-espacio`);
 *    un valor inválido o ausente cae a `/mi-espacio`.
 * 4. `ensure_profile()` materializa el perfil y deja la caché `vc_profile`.
 * 5. Se registra la intención del login; un fallo nunca bloquea el acceso.
 * 6. El destino lo decide `resolveLanding()` con el rol real: admin →
 *    `/admin`; user activo → `next` del portal o `/mi-espacio`; sin perfil
 *    → `/acceso?error=profile`; cuenta no activa →
 *    `/acceso?error=suspended`.
 */
export const GET: APIRoute = async (context) => {
  const code = context.url.searchParams.get('code');
  if (!code) {
    return new Response('Falta el código de autenticación', {
      status: 400,
      headers: TEXT_HEADERS,
    });
  }

  const sanitized = sanitizeNext(context.url.searchParams.get('next'));
  const next = sanitized === LOGIN_PATH ? PORTAL_PATH : sanitized;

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

  // La siguiente navegación reutiliza la caché firmada (cookie v2).
  if (profile?.auth_user_id) {
    await writeSessionProfile(context.cookies, profile.auth_user_id, toSessionProfile(profile));
  }

  await recordLoginIntent(context.locals.supabase, next);

  return context.redirect(resolveLanding(profile ?? null, next));
};
