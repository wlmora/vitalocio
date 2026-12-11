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
  IntentSource,
  IntentStatus,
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

/** Fila de `portal_intents` (solo lectura desde el portal; spec 03 §9.7, §13.3). */
export interface PortalIntentDto {
  intentId: string;
  category: UserCategory;
  serviceTitle: string | null;
  serviceSlug: string | null;
  notes: string | null;
  status: IntentStatus;
  source: IntentSource;
  assignedPlanName: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Respuesta de `POST /api/portal/intents` (spec 03 §13.2). */
export interface PortalIntentCreateResultDto {
  intentId: string;
  status: IntentStatus;
  /** `true` cuando `user_record_intent` devolvió una intención ya existente. */
  deduplicated: boolean;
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

/* ------------------- Corporativo e intenciones (1C.5) ----------------- */

/**
 * Fila de `portal_campaign_summary` (spec 03 §9.6): una por actividad de la
 * empresa (o una por campaña sin actividades, con `activityId` nulo). La
 * página `/mi-espacio/empresa` agrupa por `campaignId` en SSR.
 */
export interface PortalCampaignSummaryDto {
  campaignId: string;
  campaignName: string;
  campaignStatus: string;
  campaignStartsOn: string | null;
  campaignEndsOn: string | null;
  campaignDescription: string | null;
  activityId: string | null;
  activityTitle: string | null;
  activityStatus: string | null;
  activityStartsAt: string | null;
  activityEndsAt: string | null;
  locationName: string | null;
  serviceTitle: string | null;
}

/**
 * Fila de `v_intent_detail` para el admin (spec 03 §8.1, §13.10).
 *
 * Vive aquí (y no en `admin-contract.ts`) porque las intenciones son
 * dominio del portal: el mismo tipo consumen `GET /api/admin/intents` y la
 * isla `IntentsManager.vue` (decisión 1C.5, §13.1).
 */
export interface AdminIntentDto {
  id: string;
  profileId: string;
  profileName: string;
  profileEmail: string | null;
  category: UserCategory | null;
  serviceTitle: string | null;
  serviceSlug: string | null;
  notes: string | null;
  source: IntentSource;
  status: IntentStatus;
  adminNotes: string | null;
  assignedUserPlanId: string | null;
  assignedPlanName: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Respuesta paginada de `GET /api/admin/intents` (spec 03 §13.10). */
export interface AdminIntentListDto {
  items: AdminIntentDto[];
  page: number;
  perPage: number;
  total: number;
}

/** Respuesta de `PATCH /api/admin/intents/[id]` (spec 03 §13.11). */
export interface AdminIntentUpdateResultDto {
  intentId: string;
  status: IntentStatus;
}
