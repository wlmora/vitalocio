import type { APIRoute } from 'astro';
import { apiRoute, apiSuccess, assertSameOrigin, readJson } from '../../../lib/api';
import { env } from '../../../lib/env';
import { otpRequestSchema } from '../../../lib/schemas';

export const prerender = false;

/**
 * `POST /api/auth/otp` — envía el código OTP por correo (spec 02 §12.2).
 *
 * Respuesta **siempre genérica** (`{ sent: true }`), exista o no el correo:
 * evita enumerar cuentas. Solo un body inválido produce 400.
 */
export const POST: APIRoute = apiRoute(async (context) => {
  assertSameOrigin(context.request);
  const { email } = otpRequestSchema.parse(await readJson(context.request));

  const { error } = await context.locals.supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: `${env.APP_URL}/auth/callback?next=/admin`,
    },
  });

  // El error no se devuelve al cliente: sería un canal de enumeración.
  if (error) console.warn('[auth/otp]', error.message);

  return apiSuccess({ sent: true });
});
