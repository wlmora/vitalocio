/**
 * DTO del portal (spec 03 §13.1): tipos **neutrales** (sin `astro`, `zod` ni
 * `env`) compartidos entre el SSR de `/mi-espacio/*` y las islas Vue, para no
 * arrastrar código de servidor al bundle del cliente.
 *
 * Los mappers fila → DTO viven en `src/lib/portal.ts` (servidor); aquí solo
 * viajan los tipos y se reutilizan las etiquetas de `admin-contract.ts`.
 */

import type {
  AccountStatus,
  AttendanceStatus,
  BookingStatus,
  BookingType,
  BusySource,
  EffectivePlanStatus,
  GuardianRelationship,
  PaymentStatus,
  PlanScope,
  ServiceKind,
  UserCategory,
  UserPlanStatus,
} from './admin-contract';

/** Fila de `portal_bookings` ya aplanada a un solo título legible. */
export interface PortalBookingDto {
  bookingId: string;
  bookingType: BookingType;
  status: BookingStatus;
  attendance: AttendanceStatus;
  paymentStatus: PaymentStatus;
  paymentAmountCop: number;
  beneficiaryProfileId: string;
  beneficiaryName: string;
  /** `true` si el beneficiario es el propio usuario (filtro “Mías”). */
  isBeneficiary: boolean;
  createdByName: string | null;
  /** Servicio, actividad o espacio según el tipo de reserva. */
  title: string;
  startsAt: string;
  endsAt: string;
  planName: string | null;
  cancellationReason: string | null;
  cancelledAt: string | null;
}

/** Fila de `portal_plan_summary`. */
export interface PortalPlanDto {
  userPlanId: string;
  planName: string;
  scope: PlanScope;
  holderName: string;
  isHolder: boolean;
  sessionsIncluded: number;
  sessionsUsed: number;
  sessionsRemaining: number;
  startsOn: string;
  expiresOn: string;
  planStatus: UserPlanStatus;
  effectiveStatus: EffectivePlanStatus;
  membersCount: number;
}

/** Fila de `portal_intents` (solo lectura desde el portal). */
export interface PortalIntentDto {
  intentId: string;
  category: UserCategory;
  serviceTitle: string | null;
  serviceSlug: string | null;
  notes: string | null;
  status: 'new' | 'reviewing' | 'plan_assigned' | 'closed' | 'withdrawn';
  assignedPlanName: string | null;
  createdAt: string;
}

/** Vínculo familiar visible: `dependent` = pupilo a cargo; `guardian` = acudiente propio. */
export interface PortalFamilyMemberDto {
  relationId: string;
  profileId: string;
  name: string;
  direction: 'dependent' | 'guardian';
  relationship: GuardianRelationship;
  canBook: boolean;
  isPayer: boolean;
  accountStatus: AccountStatus;
}

/** Respuesta de `POST /api/portal/dependents` (spec 03 §13.4). */
export interface DependentCreateDto {
  profileId: string;
  relationId: string;
  created: boolean;
  linkedExisting: boolean;
}

/* --------------------- Disponibilidad y reservas (1C.4) --------------- */

/** Fila de `portal_session_availability` (spec 03 §9.4, §13.8). */
export interface PortalSessionAvailabilityDto {
  serviceSessionId: string;
  serviceId: string;
  serviceTitle: string;
  serviceKind: ServiceKind;
  startsAt: string;
  endsAt: string;
  spaceName: string | null;
  /** `null` = sin cupo fijo; la UI muestra “Cupo disponible” sin número. */
  capacity: number | null;
  bookedCount: number;
  /** `null` cuando no hay cupo fijo; `0` cuando se agotó. */
  remaining: number | null;
}

/** Fila de `portal_plan_options` (spec 03 §9.3). */
export interface PortalPlanOptionDto {
  userPlanMemberId: string;
  userPlanId: string;
  planName: string;
  scope: PlanScope;
  sessionsIncluded: number;
  sessionsUsed: number;
  sessionsRemaining: number;
  expiresOn: string;
}

/**
 * Fila de `portal_space_busy_slots` (spec 03 §9.5): **sin IDs ni datos de
 * terceros**, la UI solo pinta “Ocupado”.
 */
export interface PortalBusySlotDto {
  source: BusySource;
  startsAt: string;
  endsAt: string;
}

/** Respuesta de `GET /api/portal/availability/service-sessions` (§13.8). */
export interface PortalServiceAvailabilityDto {
  items: PortalSessionAvailabilityDto[];
  /** Opciones de plan del beneficiario para el `serviceId` consultado. */
  planOptions: PortalPlanOptionDto[];
}

/** Respuesta de `GET /api/portal/availability/spaces` (§13.9). */
export interface PortalSpaceAvailabilityDto {
  slots: PortalBusySlotDto[];
}

/** Respuesta de `POST /api/portal/bookings/service-session` (§13.5). */
export interface PortalServiceBookingResultDto {
  bookingId: string;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  /** `null` cuando la sesión la cubre un plan. */
  paymentAmountCop: number | null;
  planName: string | null;
  planSessionsRemaining: number | null;
  coveredByPlan: boolean;
}

/** Respuesta de `POST /api/portal/bookings/space` (§13.6). */
export interface PortalSpaceBookingResultDto {
  bookingId: string;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  /** `null` cuando el espacio no tiene tarifa configurada. */
  paymentAmountCop: number | null;
}

/** Respuesta de `POST /api/portal/bookings/[id]/cancel` (§13.7). */
export interface PortalCancelBookingResultDto {
  bookingId: string;
  status: BookingStatus;
  /** `true` si la cancelación liberó el cupo del plan. */
  planQuotaFreed: boolean;
  /** Antelación mínima aplicada (minutos), desde `app_settings`. */
  cutoffMinutes: number | null;
}
