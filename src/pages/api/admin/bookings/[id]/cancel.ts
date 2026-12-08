import type { APIRoute } from 'astro';
import { apiSuccess, readJson } from '../../../../../lib/api';
import { adminRoute, requireUuid } from '../../../../../lib/admin';
import { cancelBooking } from '../../../../../lib/admin-bookings';
import { bookingCancelSchema } from '../../../../../lib/schemas';

export const prerender = false;

/**
 * `POST /api/admin/bookings/[id]/cancel` — cancela con motivo obligatorio
 * (spec 02 §12.7, §13.9) en una escritura sola.
 *
 * Es el alias canónico de la spec; `PATCH …/[id]` con
 * `status: 'cancelled'` + `cancellationReason` hace exactamente lo mismo.
 * Al pasar a `cancelled` la reserva deja de contar para el aforo y para
 * el consumo del paquete (§6.6), y una reserva de espacio libera su
 * franja porque `bookings_no_space_overlap` solo evalúa filas vigentes.
 */
export const POST: APIRoute = adminRoute(
  async (context) => {
    const id = requireUuid(context.params.id, 'Reserva no encontrada');
    const input = bookingCancelSchema.parse(await readJson(context.request));

    return apiSuccess(await cancelBooking(context.locals.supabase, id, input.reason));
  },
  { mutation: true },
);
