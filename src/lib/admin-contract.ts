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

/** Etiqueta con reserva a texto crudo (p. ej. `effective_status`). */
export function labelOr(
  value: string | null | undefined,
  labels: Record<string, string>,
  fallback: string,
): string {
  if (value === null || value === undefined || value === '') return fallback;
  return labels[value] ?? value;
}
