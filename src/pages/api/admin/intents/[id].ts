import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../lib/api';
import { adminRoute, requireUuid } from '../../../../lib/admin';
import type { AdminIntentUpdateResultDto } from '../../../../lib/portal-contract';
import { mapPortalError } from '../../../../lib/portal';
import { adminIntentUpdateSchema } from '../../../../lib/schemas';

export const prerender = false;

/**
 * `PATCH /api/admin/intents/[id]` — revisión administrativa
 * (spec 03 §13.11, §10.6).
 *
 * - `admin_review_intent` actualiza estado, notas internas y plan asignado,
 *   y deja la auditoría de revisión (`reviewed_by`/`reviewed_at`).
 * - `adminNotes` o `assignedUserPlanId` vacíos conservan el valor actual
 *   (el `coalesce` vive en la RPC).
 * - Los tokens de dominio siguen el mapa §10.7 con `mapPortalError`:
 *   `intent_not_found` y `plan_not_found` → 404, `forbidden` → 403.
 */
export const PATCH: APIRoute = adminRoute(
  async (context) => {
    const id = requireUuid(context.params.id, 'Solicitud no encontrada');
    const input = adminIntentUpdateSchema.parse(await readJson(context.request));

    const { data: intentId, error } = await context.locals.supabase.rpc('admin_review_intent', {
      p_intent_id: id,
      p_status: input.status,
      p_admin_notes: input.adminNotes ?? null,
      p_assigned_user_plan_id: input.assignedUserPlanId ?? null,
    });
    if (error) throw mapPortalError(error);
    if (!intentId) throw new ApiHttpError('internal_error', 'No pudimos guardar la solicitud');

    const dto: AdminIntentUpdateResultDto = { intentId, status: input.status };
    return apiSuccess(dto);
  },
  { mutation: true },
);
