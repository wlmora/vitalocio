import type { APIRoute } from 'astro';
import { apiRoute, apiSuccess, assertSameOrigin, readJson } from '../../../lib/api';
import { getEnv } from '../../../lib/env';
import { otpRequestSchema } from '../../../lib/schemas';
import { LOGIN_PATH, PORTAL_PATH, sanitizeNext } from '../../../lib/urls';

export const prerender = false;

/**
 * `POST /api/auth/otp` — envía el código OTP por correo (spec 02 §12.2).
 *
 * Respuesta **siempre genérica** (`{ sent: true }`), exista o no el correo:
 * evita enumerar cuentas. Solo un body inválido produce 400.
 *
 * `next` (spec 03 §11.3) se sanea con la allowlist y viaja al callback;
 * un valor inválido o ausente cae a `/mi-espacio`.
 */
export const POST: APIRoute = apiRoute(async (context) => {
  assertSameOrigin(context.request);
  const { email, next: rawNext } = otpRequestSchema.parse(await readJson(context.request));

  const sanitized = sanitizeNext(rawNext);
  const next = sanitized === LOGIN_PATH ? PORTAL_PATH : sanitized;

  const { error } = await context.locals.supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: `${getEnv().APP_URL}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });

  // El error no se devuelve al cliente: sería un canal de enumeración.
  if (error) console.warn('[auth/otp]', error.message);

  return apiSuccess({ sent: true });
});
