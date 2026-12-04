import type { APIRoute } from 'astro';
import { ApiHttpError, apiRoute, apiSuccess, assertSameOrigin, readJson } from '../../../lib/api';
import { otpVerifySchema } from '../../../lib/schemas';

export const prerender = false;

/**
 * `POST /api/auth/verify` — canjea el código de 6 dígitos (spec 02 §12.2).
 *
 * `verifyOtp` crea la sesión (cookies HttpOnly vía el cliente de la
 * petición) y `ensure_profile()` materializa/actualiza el perfil. El
 * destino lo decide el rol real: admin activo → `/admin`; resto → `/acceso`.
 */
export const POST: APIRoute = apiRoute(async (context) => {
  assertSameOrigin(context.request);
  const { email, token } = otpVerifySchema.parse(await readJson(context.request));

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

  const isAdmin = profile?.role === 'admin' && profile?.account_status === 'active';
  return apiSuccess({ redirectTo: isAdmin ? '/admin' : '/acceso' });
});
