import { z } from 'zod';
import { isoDateSchema, isoDateTimeSchema, optionalText, slugSchema, uuidSchema } from './common';
import { guardianRelationshipSchema } from './guardian';
import { documentTypeSchema, userCategorySchema } from './profile';

/**
 * Esquemas del portal (spec 03 §14).
 *
 * - Los nombres viajan en camelCase; las RPCs reciben snake_case en el
 *   endpoint.
 * - Ningún esquema expone `role`, `auth_user_id` ni `account_status`.
 * - La validación de negocio (categoría, relación, plan, cupo) vive en la
 *   base; Zod solo valida forma y límites.
 *
 * El archivo se amplía por subfase: 1C.2 añadió la intención de login, 1C.4
 * las reservas y disponibilidad, y 1C.5 las intenciones de portal y los
 * filtros/ediciones admin (§14.1).
 */

/**
 * Parámetros de intención que la landing propaga a `/acceso`
 * (spec 03 §11.1): `?intent=member|host_partner|corporate_client&service=<slug>`.
 *
 * Cada campo usa `.catch(undefined)` para que **un valor inválido se ignore
 * individualmente** sin tirar el campo válido al lado (regla §11.1: “un
 * valor inválido se ignora”).
 */
export const loginIntentSchema = z.object({
  intent: userCategorySchema.optional().catch(undefined),
  service: slugSchema.optional().catch(undefined),
});

export type LoginIntentParams = z.infer<typeof loginIntentSchema>;

/**
 * `POST /api/portal/dependents` (spec 03 §13.4, §14.1).
 *
 * - `notes` es logística, no historia clínica (máx. 500; la base rechaza
 *   contenido clínico en su propia validación).
 * - Debe existir **correo** o **tipo + número de documento**: así el
 *   `user_register_dependent` puede deduplicar perfiles existentes
 *   (`dependent_contact_required` / `dependent_document_pair_required`).
 * - `birthDate` es `YYYY-MM-DD` (la RPC lo recibe como `date`).
 */
export const portalDependentCreateSchema = z
  .object({
    firstName: z.string().trim().min(1).max(120),
    lastName: z.string().trim().min(1).max(120),
    relationship: guardianRelationshipSchema,
    email: z.email().max(254).optional().nullable(),
    phone: z.string().trim().max(30).optional().nullable(),
    documentType: documentTypeSchema.optional().nullable(),
    documentNumber: z.string().trim().max(40).optional().nullable(),
    birthDate: isoDateSchema.optional().nullable(),
    notes: optionalText(500),
  })
  .refine(
    (value) =>
      Boolean(value.email) ||
      (Boolean(value.documentType) && Boolean(value.documentNumber)),
    {
      message: 'Indica al menos un correo o el tipo y número de documento',
      path: ['email'],
    },
  );

export type PortalDependentCreateInput = z.infer<typeof portalDependentCreateSchema>;

/* ------------------------- Reservas (1C.4) -------------------------- */

/**
 * `POST /api/portal/bookings/service-session` (spec 03 §13.5, §14.1).
 *
 * - `beneficiaryProfileId` omitido → el propio usuario; si es un tercero, la
 *   RPC exige `can_book_for` (`not_guardian`).
 * - `userPlanMemberId` omitido → la base aplica el **plan automático**
 *   (vence antes, luego inicio más antiguo; §10.3). Elegir un plan explícito
 *   puede fallar con `plan_not_eligible` si el servicio no es cubrible.
 * - La validación de cupo, estado de la sesión y pertenencia del plan vive
 *   en la RPC; Zod solo valida la forma.
 */
export const portalServiceBookingSchema = z.object({
  serviceSessionId: uuidSchema,
  beneficiaryProfileId: uuidSchema.optional().nullable(),
  userPlanMemberId: uuidSchema.optional().nullable(),
});

/**
 * `POST /api/portal/bookings/space` (spec 03 §13.6, §14.1).
 *
 * - `startsAt`/`endsAt` son ISO 8601 con offset (la isla envía UTC).
 * - El refinamiento cubre `endsAt > startsAt`; antelación mínima y duración
 *   máxima las valida la base (`space_lead_time`, `space_min_duration`,
 *   `space_max_duration`).
 */
export const portalSpaceBookingSchema = z
  .object({
    spaceId: uuidSchema,
    startsAt: isoDateTimeSchema,
    endsAt: isoDateTimeSchema,
    notes: optionalText(2000),
  })
  .refine(
    (value) => new Date(value.endsAt).getTime() > new Date(value.startsAt).getTime(),
    {
      message: 'La hora de fin debe ser posterior a la de inicio',
      path: ['endsAt'],
    },
  );

/**
 * `POST /api/portal/bookings/[id]/cancel` (spec 03 §13.7, §14.1).
 *
 * El motivo es obligatorio para el usuario (mín. 3); la base además exige
 * `cancellation_reason_required` y aplica la ventana de cancelación.
 */
export const portalBookingCancelSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Cuéntanos brevemente por qué cancelas')
    .max(500),
});

/* ---------------------- Intenciones (1C.5) --------------------------- */

/** Estados de `user_intents` (spec 03 §14.1, §10.1). */
export const intentStatusSchema = z.enum([
  'new',
  'reviewing',
  'plan_assigned',
  'closed',
  'withdrawn',
]);

/** Origen de la intención: login, portal o alta administrativa. */
export const intentSourceSchema = z.enum(['login', 'portal', 'admin']);

/**
 * `POST /api/portal/intents` (spec 03 §13.2, §14.1).
 *
 * - Al menos un objetivo: categoría, servicio o notas (la RPC lo exige con
 *   `intent_target_required`).
 * - La deduplicación (misma intención `new` en los últimos 10 minutos) la
 *   decide `user_record_intent`; aquí solo se da forma.
 */
export const portalIntentCreateSchema = z
  .object({
    category: userCategorySchema.optional().nullable(),
    serviceId: uuidSchema.optional().nullable(),
    serviceSlug: slugSchema.optional().nullable(),
    notes: optionalText(2000),
  })
  .refine(
    (value) =>
      Boolean(
        value.category ||
          value.serviceId ||
          value.serviceSlug ||
          (value.notes && value.notes.trim().length > 0),
      ),
    {
      message: 'Cuéntanos qué servicio o modalidad te interesa',
      path: ['notes'],
    },
  );

/** `GET /api/admin/intents` (spec 03 §13.10): estado, categoría, texto, página. */
export const adminIntentFiltersSchema = z.object({
  status: intentStatusSchema.optional(),
  category: userCategorySchema.optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(25),
});

/**
 * `PATCH /api/admin/intents/[id]` (spec 03 §13.11): siempre lleva estado;
 * `adminNotes` vacío o ausente conserva las notas actuales (la RPC hace
 * `coalesce`), igual que `assignedUserPlanId`.
 */
export const adminIntentUpdateSchema = z.object({
  status: intentStatusSchema,
  adminNotes: optionalText(2000),
  assignedUserPlanId: uuidSchema.optional().nullable(),
});

/** Forma compartida por los dos endpoints de disponibilidad. */
const availabilityRangeShape = {
  from: isoDateTimeSchema,
  to: isoDateTimeSchema,
};

function rangeIsOrdered(value: { from: string; to: string }): boolean {
  return new Date(value.to).getTime() > new Date(value.from).getTime();
}

function rangeWithinDays(value: { from: string; to: string }, days: number): boolean {
  return (
    new Date(value.to).getTime() - new Date(value.from).getTime() <=
    days * 24 * 60 * 60 * 1000
  );
}

/**
 * `GET /api/portal/availability/service-sessions` (spec 03 §13.8, §14.1).
 *
 * - `serviceId` filtra por servicio y habilita el filtro de elegibilidad de
 *   `portal_plan_options` (§9.3).
 * - `beneficiaryProfileId` cambia el beneficiario de esas opciones de plan
 *   (por defecto, el usuario actual); la RPC aplica `can_book_for`.
 */
export const portalServiceAvailabilityQuerySchema = z
  .object({
    ...availabilityRangeShape,
    serviceId: uuidSchema.optional(),
    beneficiaryProfileId: uuidSchema.optional(),
  })
  .refine(rangeIsOrdered, {
    message: 'El rango de fechas es inválido',
    path: ['to'],
  })
  .refine((value) => rangeWithinDays(value, 90), {
    message: 'El rango no puede superar 90 días',
    path: ['to'],
  });

/** `GET /api/portal/availability/spaces` (spec 03 §13.9, §14.1). */
export const portalSpaceAvailabilityQuerySchema = z
  .object({
    ...availabilityRangeShape,
    spaceId: uuidSchema,
  })
  .refine(rangeIsOrdered, {
    message: 'El rango de fechas es inválido',
    path: ['to'],
  })
  .refine((value) => rangeWithinDays(value, 31), {
    message: 'El rango no puede superar 31 días',
    path: ['to'],
  });

export type PortalIntentCreateInput = z.infer<typeof portalIntentCreateSchema>;
export type AdminIntentFiltersInput = z.infer<typeof adminIntentFiltersSchema>;
export type AdminIntentUpdateInput = z.infer<typeof adminIntentUpdateSchema>;
export type PortalServiceBookingInput = z.infer<typeof portalServiceBookingSchema>;
export type PortalSpaceBookingInput = z.infer<typeof portalSpaceBookingSchema>;
export type PortalBookingCancelInput = z.infer<typeof portalBookingCancelSchema>;
export type PortalServiceAvailabilityQuery = z.infer<
  typeof portalServiceAvailabilityQuerySchema
>;
export type PortalSpaceAvailabilityQuery = z.infer<typeof portalSpaceAvailabilityQuerySchema>;
