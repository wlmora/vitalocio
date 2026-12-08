import { z } from 'zod';
import { copSchema, isoDateTimeSchema, optionalText, uuidSchema } from './common';

/**
 * Esquemas de `bookings` y de la agenda unificada (spec 02 §13.9, §5.9,
 * §12.7), con mensajes en español.
 *
 * - `bookingCreateSchema` es una unión discriminada por `bookingType` con
 *   las dos modalidades de 1B.9: sesión de servicio (`service_session`) y
 *   reserva directa de espacio (`space`). `campaign_activity` sigue en el
 *   tipo de la base y en `v_agenda`, pero sus altas llegan con las
 *   campañas y quedan fuera de esta subfase.
 * - `bookingUpdateSchema` cubre transiciones, asistencia, pago y
 *   reprogramación; la cancelación exige `cancellationReason` (§12.7).
 * - Los límites del rango de espacio replican `bookings_space_time_check`
 *   (15 minutos a 7 días, §5.9) para responder con `fields` en español
 *   antes de tocar la base.
 */

export const bookingTypeSchema = z.enum(['service_session', 'space', 'campaign_activity']);

export const bookingStatusSchema = z.enum([
  'pending',
  'confirmed',
  'cancelled',
  'completed',
  'no_show',
]);

export const attendanceStatusSchema = z.enum([
  'pending',
  'attended',
  'late',
  'absent',
  'excused',
  'not_applicable',
]);

export const paymentStatusSchema = z.enum([
  'unpaid',
  'partial',
  'paid',
  'covered_by_plan',
  'refunded',
  'waived',
]);

/** Duración de `bookings_space_time_check` (§5.9): 15 minutos. */
const SPACE_BOOKING_MIN_MS = 15 * 60 * 1000;

/** Duración de `bookings_space_time_check` (§5.9): 7 días. */
const SPACE_BOOKING_MAX_MS = 7 * 24 * 60 * 60 * 1000;

const paymentFields = {
  paymentStatus: paymentStatusSchema.default('unpaid'),
  paymentAmountCop: copSchema.optional().nullable(),
  userPlanMemberId: uuidSchema.optional().nullable(),
  notes: optionalText(2000),
};

/**
 * Alta de reserva individual (§13.9 + superset de 1B.9): el pago cubierto
 * por plan exige el vínculo `user_plan_members` del propio beneficiario
 * (`bookings_plan_check`, `validate_plan_quota`), y un plan jamás cubre
 * reservas de espacio (`plan_not_applicable_to_space`, §6.6).
 */
export const bookingCreateSchema = z
  .discriminatedUnion('bookingType', [
    z.object({
      bookingType: z.literal('service_session'),
      beneficiaryProfileId: uuidSchema,
      serviceSessionId: uuidSchema,
      ...paymentFields,
    }),
    z.object({
      bookingType: z.literal('space'),
      beneficiaryProfileId: uuidSchema,
      spaceId: uuidSchema,
      startsAt: isoDateTimeSchema,
      endsAt: isoDateTimeSchema,
      ...paymentFields,
    }),
  ])
  .superRefine((value, ctx) => {
    if (value.paymentStatus === 'covered_by_plan' && !value.userPlanMemberId) {
      ctx.addIssue({
        code: 'custom',
        path: ['userPlanMemberId'],
        message: 'Indica el paquete que cubre la reserva',
      });
    }

    if (value.bookingType !== 'space') return;

    if (value.paymentStatus === 'covered_by_plan') {
      ctx.addIssue({
        code: 'custom',
        path: ['paymentStatus'],
        message: 'Un paquete prepagado no cubre reservas de espacio',
      });
      return;
    }

    const start = new Date(value.startsAt).getTime();
    const end = new Date(value.endsAt).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end)) return; // Ya cubierto por `isoDateTimeSchema`.

    if (end <= start) {
      ctx.addIssue({
        code: 'custom',
        path: ['endsAt'],
        message: 'La hora de fin debe ser posterior al inicio',
      });
      return;
    }

    const duration = end - start;
    if (duration < SPACE_BOOKING_MIN_MS) {
      ctx.addIssue({
        code: 'custom',
        path: ['endsAt'],
        message: 'La reserva debe durar al menos 15 minutos',
      });
    } else if (duration > SPACE_BOOKING_MAX_MS) {
      ctx.addIssue({
        code: 'custom',
        path: ['endsAt'],
        message: 'La reserva no puede superar los 7 días',
      });
    }
  });

/**
 * Reserva grupal de una sesión o actividad vía la RPC
 * `admin_create_group_booking` (§9.2): una sola transacción por reserva,
 * atómica; si una falla, no se crea ninguna.
 */
export const groupBookingCreateSchema = z
  .object({
    bookingType: z.enum(['service_session', 'campaign_activity']),
    serviceSessionId: uuidSchema.optional(),
    campaignActivityId: uuidSchema.optional(),
    beneficiaryProfileIds: z.array(uuidSchema).min(1).max(50),
    userPlanMemberIds: z.array(uuidSchema).max(50).optional().nullable(),
    ...paymentFields,
  })
  .superRefine((value, ctx) => {
    if (value.bookingType === 'service_session' && !value.serviceSessionId) {
      ctx.addIssue({
        code: 'custom',
        path: ['serviceSessionId'],
        message: 'Selecciona la sesión',
      });
    }
    if (value.bookingType === 'campaign_activity' && !value.campaignActivityId) {
      ctx.addIssue({
        code: 'custom',
        path: ['campaignActivityId'],
        message: 'Selecciona la actividad de campaña',
      });
    }
    if (
      value.userPlanMemberIds &&
      value.userPlanMemberIds.length !== value.beneficiaryProfileIds.length
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['userPlanMemberIds'],
        message: 'Debe haber un paquete por beneficiario, en el mismo orden',
      });
    }
    if (value.paymentStatus === 'covered_by_plan' && !value.userPlanMemberIds) {
      ctx.addIssue({
        code: 'custom',
        path: ['userPlanMemberIds'],
        message: 'Indica el paquete de cada beneficiario',
      });
    }
  });

/**
 * Edición de una reserva (§13.9): transiciones, asistencia, pago,
 * reprogramación (solo espacios, §12.7) y notas. Cancelar exige motivo.
 */
export const bookingUpdateSchema = z
  .object({
    status: bookingStatusSchema.optional(),
    attendance: attendanceStatusSchema.optional(),
    paymentStatus: paymentStatusSchema.optional(),
    paymentAmountCop: copSchema.optional().nullable(),
    startsAt: isoDateTimeSchema.optional(),
    endsAt: isoDateTimeSchema.optional(),
    notes: optionalText(2000),
    cancellationReason: z.string().trim().min(3).max(500).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.status === 'cancelled' && !value.cancellationReason) {
      ctx.addIssue({
        code: 'custom',
        path: ['cancellationReason'],
        message: 'Escribe el motivo de la cancelación (mínimo 3 caracteres)',
      });
    }
    if (value.attendance === 'not_applicable') {
      ctx.addIssue({
        code: 'custom',
        path: ['attendance'],
        message: 'La asistencia no se registra en reservas de espacio',
      });
    }
    if (value.startsAt && value.endsAt) {
      const start = new Date(value.startsAt).getTime();
      const end = new Date(value.endsAt).getTime();
      if (Number.isFinite(start) && Number.isFinite(end) && end <= start) {
        ctx.addIssue({
          code: 'custom',
          path: ['endsAt'],
          message: 'La hora de fin debe ser posterior al inicio',
        });
      }
    }
  });

/** Cancelación con motivo obligatorio (§12.7). */
export const bookingCancelSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

/** Filtros de `GET /api/admin/bookings` (§13.9). */
export const bookingFiltersSchema = z.object({
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  type: bookingTypeSchema.optional(),
  status: bookingStatusSchema.optional(),
  attendance: attendanceStatusSchema.optional(),
  payment: paymentStatusSchema.optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(25),
});

/**
 * Filtros de `GET /api/admin/agenda` (§12.7): rango sobre `v_agenda`.
 * `view` es el modo que la isla renderiza (`list` agrupa por día, `week`
 * dibuja la semana); sin `from`/`to` el rango nace hoy y cubre 7 días en
 * semana o 30 en lista.
 */
export const agendaFiltersSchema = z
  .object({
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
    view: z.enum(['list', 'week']).default('list'),
  })
  .superRefine((value, ctx) => {
    if (!value.from || !value.to) return;
    if (new Date(value.to).getTime() <= new Date(value.from).getTime()) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'El rango debe terminar después de iniciar',
      });
    }
  });

export type BookingCreateInput = z.infer<typeof bookingCreateSchema>;
export type GroupBookingCreateInput = z.infer<typeof groupBookingCreateSchema>;
export type BookingUpdateInput = z.infer<typeof bookingUpdateSchema>;
export type BookingFiltersInput = z.infer<typeof bookingFiltersSchema>;
export type AgendaFiltersInput = z.infer<typeof agendaFiltersSchema>;
