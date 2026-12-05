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

export const PLAN_STATUS_LABELS: Record<UserPlanStatus, string> = {
  active: 'Activa',
  cancelled: 'Cancelada',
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
