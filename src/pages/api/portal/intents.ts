import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../lib/api';
import type {
  PortalIntentCreateResultDto,
  PortalIntentDto,
} from '../../../lib/portal-contract';
import {
  loadIntentCreateResult,
  mapPortalError,
  portalRoute,
  toPortalIntentDto,
} from '../../../lib/portal';
import { portalIntentCreateSchema } from '../../../lib/schemas';

export const prerender = false;

/**
 * `GET /api/portal/intents` (spec 03 §13.3): las solicitudes propias con
 * servicio enriquecido vía `portal_intents()` (§9.7), que conserva el título
 * de servicios archivados y no expone `admin_notes` ni `reviewed_by`.
 */
export const GET: APIRoute = portalRoute(async (context) => {
  const { data, error } = await context.locals.supabase.rpc('portal_intents');
  if (error) throw mapPortalError(error);

  const items: PortalIntentDto[] = (data ?? []).map(toPortalIntentDto);
  return apiSuccess({ items });
});

/**
 * `POST /api/portal/intents` (spec 03 §13.2): registra la intención con
 * `source='portal'` vía `user_record_intent` (§10.1).
 *
 * - Al menos un objetivo (categoría, servicio o notas) lo exige Zod y, otra
 *   vez, la RPC con `intent_target_required`.
 * - La deduplicación (misma intención `new` en los últimos 10 minutos) la
 *   decide la base: **no es un error**; se devuelve el mismo id con
 *   `deduplicated: true` (§13.2).
 */
export const POST: APIRoute = portalRoute(
  async (context) => {
    const input = portalIntentCreateSchema.parse(await readJson(context.request));

    const { data: intentId, error } = await context.locals.supabase.rpc('user_record_intent', {
      p_category: input.category ?? null,
      p_service_id: input.serviceId ?? null,
      p_service_slug: input.serviceSlug ?? null,
      p_notes: input.notes ?? null,
      p_source: 'portal',
    });
    if (error) throw mapPortalError(error);
    if (!intentId) throw new ApiHttpError('internal_error', 'No pudimos registrar tu solicitud');

    const dto: PortalIntentCreateResultDto = await loadIntentCreateResult(
      context.locals.supabase,
      intentId,
    );
    return apiSuccess(dto);
  },
  { mutation: true },
);
