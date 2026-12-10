import type { APIRoute } from 'astro';
import { apiSuccess, readJson } from '../../../../../lib/api';
import { requireUuid } from '../../../../../lib/admin';
import { mapPortalError, portalRoute, toCancelBookingResultDto } from '../../../../../lib/portal';
import { portalBookingCancelSchema } from '../../../../../lib/schemas';

/**
 * `POST /api/portal/bookings/[id]/cancel` (spec 03 §12.4.6, §13.7).
 *
 * - `portalRoute` revalida sesión, perfil `user` activo y el CSRF
 *   same-origin; no pide categoría: cancela quien creó la reserva o quien
 *   tiene `can_book_for` (lo decide la RPC con `forbidden`).
 * - La RPC `user_cancel_booking` (§10.5) exige motivo (mín. 3), que la
 *   reserva exista y sea `pending`/`confirmed` y que se haya cumplido la
 *   antelación mínima de `app_settings` (`cancellation_window_closed`).
 * - Respuesta 200 con `planQuotaFreed` (el cupo del plan se libera solo) y
 *   `cutoffMinutes`, la antelación que se aplicó.
 */

export const prerender = false;

export const POST: APIRoute = portalRoute(
  async (context) => {
    const bookingId = requireUuid(context.params.id, 'No encontramos la reserva solicitada');
    const input = portalBookingCancelSchema.parse(await readJson(context.request));

    const { data, error } = await context.locals.supabase.rpc('user_cancel_booking', {
      p_booking_id: bookingId,
      p_reason: input.reason,
    });
    if (error) throw mapPortalError(error);

    return apiSuccess(toCancelBookingResultDto(data));
  },
  { mutation: true },
);
