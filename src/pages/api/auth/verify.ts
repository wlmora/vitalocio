import type { APIRoute } from 'astro';
import { ApiHttpError, apiRoute, apiSuccess, assertSameOrigin, readJson } from '../../../lib/api';
import { recordLoginIntent } from '../../../lib/portal-intents';
import { toSessionProfile, writeSessionProfile } from '../../../lib/profile-cache';
import { otpVerifySchema } from '../../../lib/schemas';
import { LOGIN_PATH, PORTAL_PATH, resolveLanding, sanitizeNext } from '../../../lib/urls';

export const prerender = false;

/**
 * `POST /api/auth/verify` — canjea el código de 6 dígitos (spec 02 §12.2).
 *
 * `verifyOtp` crea la sesión (cookies HttpOnly vía el cliente de la
 * petición) y `ensure_profile()` materializa/actualiza el perfil. Después
 * (spec 03 §11.3):
 *
 * 1. Se registra la intención de `next` con `user_record_intent(source =
 *    'login')`; un fallo nunca bloquea el login.
 * 2. El destino lo decide `resolveLanding()`: admin activo → `/admin`;
 *    user activo → `next` del portal o `/mi-espacio`; sin perfil →
 *    `/acceso?error=profile`; cuenta no activa → `/acceso?error=suspended`.
 */
export const POST: APIRoute = apiRoute(async (context) => {
  assertSameOrigin(context.request);
  const { email, token, next: rawNext } = otpVerifySchema.parse(await readJson(context.request));

  const sanitized = sanitizeNext(rawNext);
  const next = sanitized === LOGIN_PATH ? PORTAL_PATH : sanitized;

  const { data, error } = await context.locals.supabase.auth.verifyOtp({
    email,
    token,
    type: 'email',
  });

  if (error || !data.session) {
    throw new ApiHttpError('unauthorized', 'El código no es válido o expiró');
  }

  const { data: profile, error: profileError } = await context.locals.supabase.rpc('ensure_profile');
  if (profileError) console.warn('[auth/verify] ensure_profile:', profileError.message);

  // Deja la caché lista para que la siguiente navegación no repita
  // `ensure_profile()` (cookie `vc_profile` v2 con `categories`).
  if (profile?.auth_user_id) {
    await writeSessionProfile(context.cookies, profile.auth_user_id, toSessionProfile(profile));
  }

  await recordLoginIntent(context.locals.supabase, next);

  return apiSuccess({ redirectTo: resolveLanding(profile ?? null, next) });
});
