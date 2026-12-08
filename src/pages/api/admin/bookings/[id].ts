import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../lib/api';
import { adminRoute, mapPostgresError, requireUuid } from '../../../../lib/admin';
import {
  assertBookingTransition,
  loadBooking,
  loadBookingState,
} from '../../../../lib/admin-bookings';
import type { Database } from '../../../../lib/database.types';
import { bookingUpdateSchema } from '../../../../lib/schemas';

export const prerender = false;

type BookingPatch = Database['public']['Tables']['bookings']['Update'];

/** Duración de `bookings_space_time_check` (§5.9): 15 minutos. */
const SPACE_MIN_MS = 15 * 60 * 1000;

/** Duración de `bookings_space_time_check` (§5.9): 7 días. */
const SPACE_MAX_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * `PATCH /api/admin/bookings/[id]` — transiciones, asistencia, pago y
 * reprogramación (spec 02 §12.7, §13.9).
 *
 * - `status` sigue la tabla de transiciones del §12.7; cancelar exige
 *   `cancellationReason` (también está el alias `POST …/cancel`).
 * - `startsAt`/`endsAt` solo aplican a reservas de espacio: reprogramar
 *   una sesión se hace sobre `service_sessions` (§12.7), no por reserva.
 * - Pasar a `cancelled` libera el aforo y la sesión del paquete: los
 *   contadores de `check_capacity` y `validate_plan_quota` ignoran las
 *   filas canceladas (§6.6), así que no hay nada que deshacer aparte.
 * - El solape de espacio y el resto de reglas las vuelve a validar la
 *   base en la misma escritura → `space_time_conflict` y compañía.
 */
export const PATCH: APIRoute = adminRoute(
  async (context) => {
    const id = requireUuid(context.params.id, 'Reserva no encontrada');
    const input = bookingUpdateSchema.parse(await readJson(context.request));
    const supabase = context.locals.supabase;

    const current = await loadBookingState(supabase, id);
    if (!current) throw new ApiHttpError('not_found', 'Reserva no encontrada');

    const patch: BookingPatch = {};

    if (input.status !== undefined) {
      assertBookingTransition(current.status, input.status);
      patch.status = input.status;
      if (input.status === 'cancelled') {
        // `bookings_cancellation_check` exige el motivo en la misma fila.
        patch.cancellation_reason = input.cancellationReason ?? null;
        // `attendance_requires_confirmed_booking` (§6.6): al cancelar la
        // asistencia deja de corresponder y sin este reinicio la base
        // rechaza la escritura completa.
        if (current.attendance !== 'pending' && current.attendance !== 'not_applicable') {
          patch.attendance = 'pending';
        }
      }
    }

    if (input.attendance !== undefined) {
      if (current.booking_type === 'space') {
        throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
          attendance: ['Las reservas de espacio no registran asistencia'],
        });
      }
      const nextStatus = patch.status ?? current.status;
      if (nextStatus !== 'confirmed' && nextStatus !== 'completed') {
        throw new ApiHttpError(
          'invalid_transition',
          'Confirma la reserva antes de registrar la asistencia',
        );
      }
      patch.attendance = input.attendance;
    }

    if (input.paymentStatus !== undefined) {
      if (input.paymentStatus === 'covered_by_plan' && current.user_plan_member_id === null) {
        throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
          paymentStatus: [
            'Esta reserva no tiene paquete asociado: cancela y créala con el paquete',
          ],
        });
      }
      patch.payment_status = input.paymentStatus;
    }
    if (input.paymentAmountCop !== undefined) patch.payment_amount_cop = input.paymentAmountCop;
    if (input.notes !== undefined) patch.notes = input.notes ?? null;

    if (input.startsAt !== undefined || input.endsAt !== undefined) {
      if (current.booking_type !== 'space') {
        throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
          startsAt: [
            'Esta reserva no es de espacio: reprograma la sesión desde su ficha',
          ],
        });
      }

      const nextStarts = input.startsAt ?? current.starts_at;
      const nextEnds = input.endsAt ?? current.ends_at;
      if (!nextStarts || !nextEnds) {
        throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
          startsAt: ['Indica la nueva fecha y hora'],
        });
      }

      const startTime = new Date(nextStarts).getTime();
      const endTime = new Date(nextEnds).getTime();
      if (endTime <= startTime) {
        throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
          endsAt: ['La hora de fin debe ser posterior al inicio'],
        });
      }
      const duration = endTime - startTime;
      if (duration < SPACE_MIN_MS) {
        throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
          endsAt: ['La reserva debe durar al menos 15 minutos'],
        });
      }
      if (duration > SPACE_MAX_MS) {
        throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
          endsAt: ['La reserva no puede superar los 7 días'],
        });
      }

      patch.starts_at = nextStarts;
      patch.ends_at = nextEnds;
      if (nextStarts !== current.starts_at || nextEnds !== current.ends_at) {
        // §12.7: cada reprogramación queda registrada en la reserva.
        patch.reschedule_count = current.reschedule_count + 1;
      }
    }

    if (Object.keys(patch).length === 0) {
      throw new ApiHttpError('validation_error', 'Nada que actualizar');
    }

    const { error } = await supabase.from('bookings').update(patch).eq('id', id).select('id');
    if (error) throw mapPostgresError(error);

    const updated = await loadBooking(supabase, id);
    if (!updated) throw new ApiHttpError('internal_error', 'No pudimos leer la reserva');

    return apiSuccess(updated);
  },
  { mutation: true },
);
