import type { APIRoute } from 'astro';
import { apiRoute, ApiHttpError } from '../../../../lib/api';
import { env } from '../../../../lib/env';

export const prerender = false;

/**
 * `GET /api/auth/oauth/[provider]` — inicia OAuth (spec 02 §10.5, §12.2).
 *
 * Allowlist estricta: solo `google` y `azure`. Microsoft usa el proveedor
 * `azure` de GoTrue, cuyo tenant por defecto es `common` (admite cuentas
 * personales y organizacionales); no se pasa explícitamente porque
 * supabase-js no lo expone y se configura en el dashboard si hiciera falta
 * (`AZURE_TENANT_ID`). El callback registrado es `${APP_URL}/auth/callback`.
 */
export const GET: APIRoute = apiRoute(async (context) => {
  const provider = context.params.provider;
  if (provider !== 'google' && provider !== 'azure') {
    throw new ApiHttpError('validation_error', 'Proveedor no soportado');
  }

  const { data, error } = await context.locals.supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: `${env.APP_URL}/auth/callback?next=/admin`,
      scopes: 'email profile openid',
    },
  });

  if (error || !data.url) {
    console.warn('[auth/oauth]', error?.message ?? 'sin url de autorización');
    return context.redirect('/acceso?error=oauth');
  }

  return context.redirect(data.url);
});
