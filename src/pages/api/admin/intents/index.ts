import type { APIRoute } from 'astro';
import { apiSuccess } from '../../../../lib/api';
import { adminRoute } from '../../../../lib/admin';
import { listAdminIntents, parseAdminIntentFilters } from '../../../../lib/portal';

export const prerender = false;

/**
 * `GET /api/admin/intents` — listado paginado/filtrado sobre
 * `v_intent_detail` (spec 03 §13.10, §8.1).
 *
 * - Filtros: `status`, `category`, `q` (persona, correo, servicio o notas),
 *   `page`, `perPage`.
 * - La vista es `security_invoker` con `SELECT` solo para admin (§8.1); el
 *   rol además se revalida con `adminRoute`.
 */
export const GET: APIRoute = adminRoute(async (context) => {
  const filters = parseAdminIntentFilters(context.url.searchParams);
  return apiSuccess(await listAdminIntents(context.locals.supabase, filters));
});
