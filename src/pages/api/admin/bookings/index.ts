import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../lib/api';
import { adminRoute, mapPostgresError, requireAdmin } from '../../../../lib/admin';
import {
  listBookings,
  loadBooking,
  loadBookings,
  parseBookingFilters,
} from '../../../../lib/admin-bookings';
import {
  bookingCreateSchema,
  groupBookingCreateSchema,
} from '../../../../lib/schemas';

export const prerender = false;

/**
 * `GET /api/admin/bookings` — listado paginado/filtrado sobre
 * `v_booking_detail` (spec 02 §12.7): `type`, `status`, `attendance`,
 * `payment`, `q` (beneficiario, servicio, actividad, espacio, paquete),
 * `from`/`to` sobre el inicio y paginación §12.1.
 *
 * `POST /api/admin/bookings` — alta individual (`service_session` o
 * `space`, §13.9) o grupal (`beneficiaryProfileIds`, §9.2). El rol ya lo
 * validó `adminRoute`; aquí se revalida para registrar quién creó la
 * reserva (`bookings.created_by`, §5.9) sin duplicar la comprobación en
 * el resto de handlers.
 *
 * Toda la regla de negocio vive en la base (§6.6): aforo
 * (`capacity_exceeded`), solape de espacio (`space_time_conflict`),
 * saldo del paquete (`plan_exhausted`), beneficiario y destino
 * (`validate_booking_target`) y la exclusión única por beneficiario
 * (`bookings_unique_active_session_idx`). `mapPostgresError` las traduce.
 */
export const GET: APIRoute = adminRoute(async (context) => {
  const filters = parseBookingFilters(context.url.searchParams);
  return apiSuccess(await listBookings(context.locals.supabase, filters));
});

/** ¿El cuerpo describe una reserva grupal (§9.2)? */
function isGroupInput(raw: unknown): boolean {
  return typeof raw === 'object' && raw !== null && 'beneficiaryProfileIds' in raw;
}

export const POST: APIRoute = adminRoute(
  async (context) => {
    const raw = await readJson(context.request);
    const supabase = context.locals.supabase;

    if (isGroupInput(raw)) {
      const input = groupBookingCreateSchema.parse(raw);
      const { data, error } = await supabase.rpc('admin_create_group_booking', {
        p_booking_type: input.bookingType,
        p_target_id:
          input.bookingType === 'service_session'
            ? (input.serviceSessionId ?? '')
            : (input.campaignActivityId ?? ''),
        p_beneficiary_ids: input.beneficiaryProfileIds,
        p_plan_member_ids: input.userPlanMemberIds ?? null,
        p_payment_status: input.paymentStatus,
        p_payment_amount_cop: input.paymentAmountCop ?? null,
        p_notes: input.notes ?? null,
      });

      if (error) throw mapPostgresError(error);

      const ids = data ?? [];
      return apiSuccess({ ids, items: await loadBookings(supabase, ids) }, { status: 201 });
    }

    const input = bookingCreateSchema.parse(raw);
    const { profile } = await requireAdmin(context);

    const { data, error } = await supabase
      .from('bookings')
      .insert({
        booking_type: input.bookingType,
        beneficiary_profile_id: input.beneficiaryProfileId,
        service_session_id: input.bookingType === 'service_session' ? input.serviceSessionId : null,
        space_id: input.bookingType === 'space' ? input.spaceId : null,
        starts_at: input.bookingType === 'space' ? input.startsAt : null,
        ends_at: input.bookingType === 'space' ? input.endsAt : null,
        // El alta desde el panel es una inscripción hecha: queda confirmada
        // (mismo criterio que la RPC grupal, §9.2); la asistencia se
        // registra después con los botones rápidos. `bookings_attendance_check`
        // exige `not_applicable` en reservas de espacio (§5.9).
        status: 'confirmed',
        attendance: input.bookingType === 'space' ? 'not_applicable' : 'pending',
        payment_status: input.paymentStatus,
        payment_amount_cop: input.paymentAmountCop ?? null,
        user_plan_member_id: input.userPlanMemberId ?? null,
        notes: input.notes ?? null,
        created_by: profile.id,
      })
      .select('id')
      .single();

    if (error) throw mapPostgresError(error);

    const created = await loadBooking(supabase, data.id);
    if (!created) throw new ApiHttpError('internal_error', 'No pudimos leer la reserva creada');

    return apiSuccess(created, { status: 201 });
  },
  { mutation: true },
);
