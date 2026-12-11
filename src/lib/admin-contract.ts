/**
 * Contrato de datos del módulo de usuarios (spec 02 §12.3, §13.3, §13.4).
 *
 * Vive en un archivo neutral (solo tipos y etiquetas, sin importar `astro`,
 * `zod` ni Supabase) para que las islas Vue y los endpoints/SSR compartan
 * las mismas formas sin arrastrar código de servidor al bundle del cliente.
 *
 * **`role` no aparece en ningún DTO**: la UI no lee ni escribe el rol
 * (spec §11.7). `hasAccount` (`auth_user_id != null`) es lo que decide si
 * la UI ofrece suspender/reactivar.
 */

import type { Database } from './database.types';

type Enums = Database['public']['Enums'];

export type UserCategory = Enums['user_category'];
export type AccountStatus = Enums['account_status'];
export type DocumentType = Enums['document_type'];
export type GuardianRelationship = Enums['guardian_relationship'];
export type UserPlanStatus = Enums['plan_assignment_status'];
export type BookingStatus = Enums['booking_status'];
export type ServiceKind = Enums['service_kind'];
export type ServiceStatus = Enums['service_status'];
export type SessionStatus = Enums['session_status'];
export type SpaceKind = Enums['space_kind'];
export type SpaceStatus = Enums['space_status'];
export type PlanScope = Enums['plan_scope'];
export type CampaignStatus = Enums['campaign_status'];
export type ActivityStatus = Enums['activity_status'];
export type IntentStatus = Enums['intent_status'];
export type IntentSource = Enums['intent_source'];
export type BookingType = Enums['booking_type'];
export type AttendanceStatus = Enums['attendance_status'];
export type PaymentStatus = Enums['payment_status'];

/**
 * Estado efectivo de una asignación (spec 02 §8.3, `v_user_plan_usage`):
 * `active` vigente, `expired` vencida, `exhausted` sin saldo y `cancelled`
 * cancelada. Es el que el panel muestra en su badge.
 */
export type EffectivePlanStatus = 'active' | 'expired' | 'exhausted' | 'cancelled';

/** Perfil en formato camelCase; sin `role`, con `hasAccount` para la UI. */
export interface UserProfileDto {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  documentType: DocumentType | null;
  documentNumber: string | null;
  birthDate: string | null;
  organizationName: string | null;
  notes: string | null;
  categories: UserCategory[];
  accountStatus: AccountStatus;
  hasAccount: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Respuesta paginada estándar (spec 02 §12.1). */
export interface UserListDto {
  items: UserProfileDto[];
  page: number;
  perPage: number;
  total: number;
}

/** Vínculo acudiente ↔ beneficiario con los nombres resueltos. */
export interface RelationDto {
  id: string;
  guardianId: string;
  guardianName: string;
  memberId: string;
  memberName: string;
  relationship: GuardianRelationship;
  canBook: boolean;
  isPayer: boolean;
  createdAt: string;
}

/**
 * Relaciones de una ficha en ambas direcciones:
 * `asGuardian` = pupilos a cargo del usuario; `asMember` = acudientes del usuario.
 */
export interface UserRelationsDto {
  asGuardian: RelationDto[];
  asMember: RelationDto[];
}

/** Vista previa de planes (titular o miembro) para la ficha. */
export interface PlanPreviewItem {
  id: string;
  planName: string;
  scope: 'individual' | 'group';
  status: UserPlanStatus;
  expiresOn: string | null;
  sessionsRemaining: number | null;
  source: 'holder' | 'member';
}

/** Vista previa de reservas recientes del beneficiario para la ficha. */
export interface BookingPreviewItem {
  id: string;
  subject: string;
  startsAt: string | null;
  status: BookingStatus;
}

/* ------------------------ Portafolio y espacios ------------------------ */

/** Opción compacta para selectores (servicios, espacios, aliados). */
export interface NameOption {
  id: string;
  name: string;
}

/** Servicio/programa del catálogo (spec 02 §12.4). */
export interface ServiceDto {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  description: string | null;
  kind: ServiceKind;
  status: ServiceStatus;
  durationMinutes: number | null;
  capacity: number | null;
  priceCop: number;
  planEligible: boolean;
  hostProfileId: string | null;
  hostName: string | null;
  locationSpaceId: string | null;
  spaceName: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

/** Respuesta paginada estándar (spec 02 §12.1). */
export interface ServiceListDto {
  items: ServiceDto[];
  page: number;
  perPage: number;
  total: number;
}

/** Sesión programada de un servicio. */
export interface ServiceSessionDto {
  id: string;
  serviceId: string;
  startsAt: string;
  endsAt: string;
  capacityOverride: number | null;
  spaceId: string | null;
  spaceName: string | null;
  status: SessionStatus;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Listado de sesiones de un servicio, ordenado por `starts_at` (§12.4). */
export interface SessionListDto {
  items: ServiceSessionDto[];
}

/** Espacio físico (consultorio, terraza, salón…). */
export interface SpaceDto {
  id: string;
  slug: string;
  name: string;
  kind: SpaceKind;
  status: SpaceStatus;
  description: string | null;
  capacity: number | null;
  pricePerHourCop: number | null;
  pricePerDayCop: number | null;
  minBookingMinutes: number;
  amenities: string[];
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Respuesta paginada estándar (spec 02 §12.1). */
export interface SpaceListDto {
  items: SpaceDto[];
  page: number;
  perPage: number;
  total: number;
}

/** Origen de una franja ocupada en `/api/admin/availability` (§12.4, §6.7). */
export type BusySource = 'service_session' | 'campaign_activity' | 'booking';

export interface BusySlotDto {
  source: BusySource;
  id: string;
  startsAt: string;
  endsAt: string;
}

export interface AvailabilityDto {
  spaceId: string;
  busy: BusySlotDto[];
}

/* ------------------------- Planes prepagados --------------------------- */

/** Definición de paquete del catálogo (spec 02 §12.5). */
export interface PlanDto {
  id: string;
  name: string;
  description: string | null;
  scope: PlanScope;
  sessionsIncluded: number;
  validityDays: number;
  priceCop: number;
  serviceId: string | null;
  serviceName: string | null;
  maxMembers: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Respuesta paginada estándar (spec 02 §12.1). */
export interface PlanListDto {
  items: PlanDto[];
  page: number;
  perPage: number;
  total: number;
}

/** Opción de catálogo para el selector de "nueva asignación". */
export interface PlanOption {
  id: string;
  name: string;
  scope: PlanScope;
  sessionsIncluded: number;
  validityDays: number;
  priceCop: number;
  maxMembers: number;
}

/** Beneficiario incluido en una asignación (`user_plan_members`). */
export interface PlanAssignmentMemberDto {
  /** Id del vínculo (`user_plan_members.id`), el que referencia `bookings`. */
  id: string;
  profileId: string;
  name: string;
  addedAt: string;
}

/**
 * Asignación concreta con saldo, vigencia y estado efectivo
 * (spec 02 §12.5, sobre `v_user_plan_usage`).
 */
export interface PlanAssignmentDto {
  id: string;
  planId: string;
  planName: string;
  scope: PlanScope;
  holderProfileId: string;
  holderName: string;
  sessionsIncluded: number;
  sessionsUsed: number;
  sessionsRemaining: number;
  maxMembers: number;
  membersCount: number;
  members: PlanAssignmentMemberDto[];
  startsOn: string;
  expiresOn: string;
  status: UserPlanStatus;
  effectiveStatus: EffectivePlanStatus;
  priceCop: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Respuesta paginada estándar (spec 02 §12.1). */
export interface PlanAssignmentListDto {
  items: PlanAssignmentDto[];
  page: number;
  perPage: number;
  total: number;
}

/* ------------------------ Campañas empresariales ------------------------ */

/**
 * Campaña empresarial de un `corporate_client` (spec 02 §12.6). El
 * representante y el espacio llegan resueltos a texto para la tabla.
 */
export interface CampaignDto {
  id: string;
  corporateProfileId: string;
  /** Nombre completo del representante corporativo. */
  corporateName: string;
  /** Razón social del representante, si la tiene. */
  organizationName: string | null;
  name: string;
  description: string | null;
  status: CampaignStatus;
  startsOn: string;
  endsOn: string;
  budgetCop: number | null;
  spaceId: string | null;
  spaceName: string | null;
  /** Actividades creadas para esta campaña en la página listada. */
  activitiesCount: number;
  createdAt: string;
  updatedAt: string;
}

/** Respuesta paginada estándar (spec 02 §12.1). */
export interface CampaignListDto {
  items: CampaignDto[];
  page: number;
  perPage: number;
  total: number;
}

/** Opción compacta para el selector de campañas del panel de actividades. */
export interface CampaignOption {
  id: string;
  name: string;
  status: CampaignStatus;
  startsOn: string;
  endsOn: string;
}

/** Actividad extramural o en sede dentro de una campaña (§12.6). */
export interface CampaignActivityDto {
  id: string;
  campaignId: string;
  title: string;
  description: string | null;
  serviceId: string | null;
  serviceName: string | null;
  spaceId: string | null;
  spaceName: string | null;
  /** Texto libre de ubicación cuando no hay espacio asignado. */
  locationText: string | null;
  startsAt: string;
  endsAt: string;
  capacity: number | null;
  status: ActivityStatus;
  createdAt: string;
  updatedAt: string;
}

/** Listado de actividades de una campaña, ordenado por `starts_at` (§12.6). */
export interface CampaignActivityListDto {
  items: CampaignActivityDto[];
}

/* ------------------------ Reservas y agenda (1B.9) -------------------- */

/**
 * Reserva con destino y beneficiario resueltos desde `v_booking_detail`
 * (spec 02 §8.1, §12.7): `startsAt`/`endsAt` son los de la sesión, la
 * actividad o la franja del alquiler, según `bookingType`.
 */
export interface BookingDto {
  id: string;
  bookingType: BookingType;
  status: BookingStatus;
  attendance: AttendanceStatus;
  paymentStatus: PaymentStatus;
  paymentAmountCop: number | null;
  notes: string | null;
  cancellationReason: string | null;
  rescheduleCount: number;
  /** Beneficiario: un `member` o un invitado `unclaimed` (tercero). */
  beneficiaryId: string;
  beneficiaryName: string;
  beneficiaryEmail: string | null;
  serviceId: string | null;
  serviceTitle: string | null;
  serviceSessionId: string | null;
  sessionStartsAt: string | null;
  sessionEndsAt: string | null;
  campaignActivityId: string | null;
  activityTitle: string | null;
  activityStartsAt: string | null;
  activityEndsAt: string | null;
  campaignId: string | null;
  campaignName: string | null;
  spaceId: string | null;
  spaceName: string | null;
  startsAt: string | null;
  endsAt: string | null;
  userPlanId: string | null;
  planName: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Respuesta paginada estándar (spec 02 §12.1). */
export interface BookingListDto {
  items: BookingDto[];
  page: number;
  perPage: number;
  total: number;
}

/** Fila de `v_agenda` (§8.2): un elemento del calendario operativo. */
export type AgendaItemType = 'service_session' | 'campaign_activity' | 'space_booking';

export interface AgendaItemDto {
  itemType: AgendaItemType;
  itemId: string;
  startsAt: string;
  endsAt: string;
  /** Estado como texto de la vista (sesión, actividad o reserva). */
  status: string;
  title: string;
  spaceName: string | null;
  spaceId: string | null;
  /** Presente en las sesiones: es el id que acepta la reserva. */
  serviceSessionId: string | null;
  campaignActivityId: string | null;
  bookingId: string | null;
}

/** Agenda de un rango, ordenada por inicio (spec 02 §12.7). */
export interface AgendaListDto {
  items: AgendaItemDto[];
  from: string;
  to: string;
}

/** Modo de render de la agenda (§12.7): lista agrupada o semana. */
export type AgendaView = 'list' | 'week';

/**
 * Rango efectivo de `GET /api/admin/agenda` con los defaults ya
 * aplicados (hoy en Bogotá + ventana según la vista, §11.7).
 */
export interface AgendaRangeDto {
  from: string;
  to: string;
  view: AgendaView;
}

/* ------------------------------- Etiquetas ------------------------------- */

export const USER_CATEGORY_LABELS: Record<UserCategory, string> = {
  member: 'Miembro',
  host_partner: 'Anfitrión',
  corporate_client: 'Empresa',
};

export const USER_CATEGORY_TONES: Record<UserCategory, 'info' | 'success' | 'neutral'> = {
  member: 'info',
  host_partner: 'success',
  corporate_client: 'neutral',
};

export const ACCOUNT_STATUS_LABELS: Record<AccountStatus, string> = {
  unclaimed: 'Sin reclamar',
  active: 'Activa',
  suspended: 'Suspendida',
};

export const ACCOUNT_STATUS_TONES: Record<AccountStatus, 'neutral' | 'success' | 'danger'> = {
  unclaimed: 'neutral',
  active: 'success',
  suspended: 'danger',
};

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  CC: 'Cédula de ciudadanía',
  CE: 'Cédula de extranjería',
  PA: 'Pasaporte',
  TI: 'Tarjeta de identidad',
  NIT: 'NIT',
  PPT: 'Permiso por protección temporal',
  other: 'Otro',
};

export const GUARDIAN_RELATIONSHIP_LABELS: Record<GuardianRelationship, string> = {
  parent: 'Padre o madre',
  legal_guardian: 'Acudiente legal',
  caregiver: 'Cuidador(a)',
  relative: 'Familiar',
  payer: 'Pagador(a)',
  other: 'Otro',
};

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  pending: 'Pendiente',
  confirmed: 'Confirmada',
  cancelled: 'Cancelada',
  completed: 'Completada',
  no_show: 'No asistió',
};

export const BOOKING_STATUS_TONES: Record<
  BookingStatus,
  'neutral' | 'info' | 'success' | 'warning' | 'danger'
> = {
  pending: 'warning',
  confirmed: 'success',
  cancelled: 'neutral',
  completed: 'info',
  no_show: 'danger',
};

export const BOOKING_TYPE_LABELS: Record<BookingType, string> = {
  service_session: 'Sesión de servicio',
  space: 'Reserva de espacio',
  campaign_activity: 'Actividad de campaña',
};

export const BOOKING_TYPE_TONES: Record<
  BookingType,
  'neutral' | 'info' | 'success' | 'warning' | 'danger'
> = {
  service_session: 'info',
  space: 'success',
  campaign_activity: 'neutral',
};

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  pending: 'Asistencia pendiente',
  attended: 'Asistió',
  late: 'Llegó tarde',
  absent: 'No asistió',
  excused: 'Justificada',
  not_applicable: 'No aplica',
};

export const ATTENDANCE_STATUS_TONES: Record<
  AttendanceStatus,
  'neutral' | 'info' | 'success' | 'warning' | 'danger'
> = {
  pending: 'warning',
  attended: 'success',
  late: 'warning',
  absent: 'danger',
  excused: 'info',
  not_applicable: 'neutral',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: 'Sin pagar',
  partial: 'Pago parcial',
  paid: 'Pagado',
  covered_by_plan: 'Cubierto por paquete',
  refunded: 'Reembolsado',
  waived: 'Exento',
};

export const PAYMENT_STATUS_TONES: Record<
  PaymentStatus,
  'neutral' | 'info' | 'success' | 'warning' | 'danger'
> = {
  unpaid: 'warning',
  partial: 'info',
  paid: 'success',
  covered_by_plan: 'success',
  refunded: 'neutral',
  waived: 'neutral',
};

export const AGENDA_ITEM_LABELS: Record<AgendaItemType, string> = {
  service_session: 'Sesión',
  campaign_activity: 'Actividad',
  space_booking: 'Espacio',
};

export const AGENDA_ITEM_TONES: Record<
  AgendaItemType,
  'neutral' | 'info' | 'success' | 'warning' | 'danger'
> = {
  service_session: 'info',
  campaign_activity: 'neutral',
  space_booking: 'success',
};

export const PLAN_STATUS_LABELS: Record<UserPlanStatus, string> = {
  active: 'Activa',
  cancelled: 'Cancelada',
};

export const PLAN_STATUS_TONES: Record<UserPlanStatus, 'neutral' | 'danger'> = {
  active: 'neutral',
  cancelled: 'danger',
};

export const PLAN_SCOPE_LABELS: Record<PlanScope, string> = {
  individual: 'Individual',
  group: 'Grupal',
};

export const PLAN_SCOPE_TONES: Record<PlanScope, 'info' | 'success'> = {
  individual: 'info',
  group: 'success',
};

export const PLAN_EFFECTIVE_STATUS_LABELS: Record<EffectivePlanStatus, string> = {
  active: 'Vigente',
  expired: 'Vencida',
  exhausted: 'Agotada',
  cancelled: 'Cancelada',
};

export const PLAN_EFFECTIVE_STATUS_TONES: Record<
  EffectivePlanStatus,
  'success' | 'warning' | 'neutral'
> = {
  active: 'success',
  expired: 'warning',
  exhausted: 'warning',
  cancelled: 'neutral',
};

/** Etiquetas de los atajos de alerta del panel (`?alert=`). */
export const PLAN_ALERT_LABELS: Record<'expiring' | 'low', string> = {
  expiring: 'Por vencer (30 días)',
  low: 'Saldo bajo (≤ 2)',
};

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  draft: 'Borrador',
  active: 'Activa',
  completed: 'Completada',
  cancelled: 'Cancelada',
};

export const CAMPAIGN_STATUS_TONES: Record<
  CampaignStatus,
  'warning' | 'info' | 'success' | 'neutral'
> = {
  draft: 'warning',
  active: 'info',
  completed: 'success',
  cancelled: 'neutral',
};

export const ACTIVITY_STATUS_LABELS: Record<ActivityStatus, string> = {
  scheduled: 'Programada',
  completed: 'Completada',
  cancelled: 'Cancelada',
};

export const ACTIVITY_STATUS_TONES: Record<ActivityStatus, 'info' | 'success' | 'neutral'> = {
  scheduled: 'info',
  completed: 'success',
  cancelled: 'neutral',
};

export const INTENT_STATUS_LABELS: Record<IntentStatus, string> = {
  new: 'Nueva',
  reviewing: 'En revisión',
  plan_assigned: 'Plan asignado',
  closed: 'Cerrada',
  withdrawn: 'Retirada',
};

export const INTENT_STATUS_TONES: Record<
  IntentStatus,
  'warning' | 'info' | 'success' | 'neutral'
> = {
  new: 'warning',
  reviewing: 'info',
  plan_assigned: 'success',
  closed: 'neutral',
  withdrawn: 'neutral',
};

export const INTENT_SOURCE_LABELS: Record<IntentSource, string> = {
  login: 'Inicio de sesión',
  portal: 'Portal',
  admin: 'Administración',
};

export const SERVICE_KIND_LABELS: Record<ServiceKind, string> = {
  experience: 'Experiencia',
  program: 'Programa',
  service: 'Servicio',
};

export const SERVICE_KIND_TONES: Record<ServiceKind, 'info' | 'success' | 'neutral'> = {
  experience: 'info',
  program: 'success',
  service: 'neutral',
};

export const SERVICE_STATUS_LABELS: Record<ServiceStatus, string> = {
  draft: 'Borrador',
  published: 'Publicado',
  archived: 'Archivado',
};

export const SERVICE_STATUS_TONES: Record<ServiceStatus, 'warning' | 'success' | 'neutral'> = {
  draft: 'warning',
  published: 'success',
  archived: 'neutral',
};

export const SESSION_STATUS_LABELS: Record<SessionStatus, string> = {
  scheduled: 'Programada',
  completed: 'Completada',
  cancelled: 'Cancelada',
};

export const SESSION_STATUS_TONES: Record<SessionStatus, 'info' | 'success' | 'neutral'> = {
  scheduled: 'info',
  completed: 'success',
  cancelled: 'neutral',
};

export const SPACE_KIND_LABELS: Record<SpaceKind, string> = {
  consulting_room: 'Consultorio',
  terrace: 'Terraza',
  event_space: 'Salón de eventos',
  other: 'Otro',
};

export const SPACE_KIND_TONES: Record<SpaceKind, 'info' | 'success' | 'neutral'> = {
  consulting_room: 'info',
  terrace: 'success',
  event_space: 'neutral',
  other: 'neutral',
};

export const SPACE_STATUS_LABELS: Record<SpaceStatus, string> = {
  available: 'Disponible',
  maintenance: 'En mantenimiento',
  inactive: 'Inactivo',
};

export const SPACE_STATUS_TONES: Record<SpaceStatus, 'success' | 'warning' | 'neutral'> = {
  available: 'success',
  maintenance: 'warning',
  inactive: 'neutral',
};

export const BUSY_SOURCE_LABELS: Record<BusySource, string> = {
  service_session: 'Sesión',
  campaign_activity: 'Actividad de campaña',
  booking: 'Reserva de espacio',
};

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
});

/** Formato COP entero para tablas y fichas (`—` si no hay valor). */
export function formatCop(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return copFormatter.format(value);
}

/** Etiqueta con reserva a texto crudo (p. ej. `effective_status`). */
export function labelOr(
  value: string | null | undefined,
  labels: Record<string, string>,
  fallback: string,
): string {
  if (value === null || value === undefined || value === '') return fallback;
  return labels[value] ?? value;
}
