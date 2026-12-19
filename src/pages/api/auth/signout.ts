import type { APIRoute } from 'astro';
import { apiRoute, apiSuccess, assertSameOrigin } from '../../../lib/api';
import { clearSessionProfile } from '../../../lib/profile-cache';

export const prerender = false;

/**
 * `POST /api/auth/signout` — cierra la sesión (spec 02 §12.2).
 *
 * `signOut()` revoca el refresh token y borra las cookies de sesión; la
 * respuesta indica el destino para que la página navegue a `/acceso`.
 * Un fallo de revocación remota se registra pero no bloquea el cierre
 * local: el usuario nunca queda "atrapado" en una sesión inválida.
 */
export const POST: APIRoute = apiRoute(async (context) => {
  assertSameOrigin(context.request);

  const { error } = await context.locals.supabase.auth.signOut();
  if (error) console.warn('[auth/signout]', error.message);

  // La caché de perfil se descarta de inmediato al cerrar sesión.
  await clearSessionProfile(context.cookies);

  return apiSuccess({ redirectTo: '/acceso' });
});
