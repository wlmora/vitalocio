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
  EffectivePlanStatus,
  GuardianRelationship,
  PaymentStatus,
  PlanScope,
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
