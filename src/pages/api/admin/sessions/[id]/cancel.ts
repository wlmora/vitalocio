import type { APIRoute } from 'astro';
import { apiSuccess, readJson } from '../../../../../lib/api';
import { adminRoute, mapPostgresError, requireUuid } from '../../../../../lib/admin';
import { sessionCancelSchema } from '../../../../../lib/schemas';

export const prerender = false;

/**
 * `POST /api/admin/sessions/[id]/cancel` — cancela la sesión y sus
 * reservas pendientes/confirmadas con motivo, vía la RPC transaccional
 * `admin_cancel_service_session` (spec 02 §9.3, §12.4).
 *
 * Devuelve `{ id, cancelledBookings }` con el número de reservas que la
 * RPC marcó como canceladas. Liberar la franja es un efecto de la
 * cancelación: la constraint EXCLUDE solo aplica a `status = 'scheduled'`.
 */
export const POST: APIRoute = adminRoute(
  async (context) => {
    const id = requireUuid(context.params.id, 'Sesión no encontrada');
    const input = sessionCancelSchema.parse(await readJson(context.request));

    const { data, error } = await context.locals.supabase.rpc(
      'admin_cancel_service_session',
      { p_session_id: id, p_reason: input.reason },
    );

    if (error) throw mapPostgresError(error);

    return apiSuccess({ id, cancelledBookings: data ?? 0 });
  },
  { mutation: true },
);
