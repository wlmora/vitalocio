import type { APIContext, APIRoute } from 'astro';
import type { PostgrestError } from '@supabase/supabase-js';
import { ApiHttpError, apiRoute, assertSameOrigin } from './api';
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
import { BOOKING_STATUS_LABELS, PAYMENT_STATUS_LABELS } from './admin-contract';
import type {
  DependentCreateDto,
  PortalBookingDto,
  PortalBusySlotDto,
  PortalCancelBookingResultDto,
  PortalFamilyMemberDto,
  PortalIntentDto,
  PortalPlanDto,
  PortalPlanOptionDto,
  PortalServiceBookingResultDto,
  PortalSessionAvailabilityDto,
  PortalSpaceBookingResultDto,
} from './portal-contract';
/**
 * Utilidades de servidor de los endpoints `/api/portal/*` (spec 03 §13.1).
 *
 * - `portalRoute()` revalida en cada petición: sesión con `getUser()`,
 *   perfil `user` activo y — si el módulo lo pide — la categoría requerida
 *   (el middleware ya preparó `locals.profile`, pero el endpoint nunca confía
 *   en él sin revalidar).
 * - `assertSameOrigin()` corre además en mutaciones (CSRF same-origin).
 * - `mapPortalError()` traduce los tokens de `raise exception` de las RPCs
 *   del portal al contrato estándar; el orden de la spec es: token en el
 *   mensaje → `error.code` → `internal_error`. Los detalles solo van al log.
 * - Mappers fila → DTO camelCase para las páginas SSR de `/mi-espacio/*`.
 */

type PortalProfile = NonNullable<APIContext['locals']['profile']>;

/* --------------------------- Autorización ---------------------------- */

/**
 * Revalida sesión, perfil activo y (opcional) categoría del portal
 * (spec 03 §13.1). Lanza `ApiHttpError` con el código de contrato.
 */
export async function requirePortalMember(
  context: APIContext,
  options: { category?: UserCategory } = {},
): Promise<{ profile: PortalProfile }> {
  const {
    data: { user },
  } = await context.locals.supabase.auth.getUser(); // Nunca getSession().
  if (!user) throw new ApiHttpError('unauthorized', 'Sesión requerida');

  let profile: PortalProfile | null = context.locals.profile;
  if (!profile) {
    // Defensa: el middleware corre antes en `/api/portal/*`, pero el endpoint
    // se sostiene solo si alguien lo invoca fuera del flujo esperado.
    const { data } = await context.locals.supabase
      .from('profiles')
      .select('id, role, first_name, last_name, email, categories, account_status')
      .eq('auth_user_id', user.id)
      .maybeSingle();
    profile = data;
  }

  if (!profile) {
    throw new ApiHttpError('forbidden', 'No pudimos cargar tu perfil');
  }
  if (profile.role !== 'user' || profile.account_status !== 'active') {
    throw new ApiHttpError('forbidden', 'Tu cuenta no tiene acceso al portal');
  }
  if (options.category && !profile.categories.includes(options.category)) {
    throw new ApiHttpError('forbidden', 'Este módulo no está disponible para tu cuenta');
  }

  return { profile };
}

/**
 * Envuelve un handler de `/api/portal/*`: `requirePortalMember()` siempre
 * (con la categoría del módulo si aplica) y `assertSameOrigin()` además en
 * mutaciones (spec 03 §13.1).
 */
export function portalRoute(
  handler: (context: APIContext) => Response | Promise<Response>,
  options: { mutation?: boolean; category?: UserCategory } = {},
): APIRoute {
  const { mutation = false, category } = options;
  return apiRoute(async (context) => {
    await requirePortalMember(context, { category });
    if (mutation) assertSameOrigin(context.request);
    return handler(context);
  });
}

/* --------------------------- Errores Postgres ------------------------ */

/** Tokens de `raise exception` de las RPCs del portal (spec 03 §10, §13). */
const TOKEN_RULES: Record<
  string,
  { code: ApiHttpError['code']; message: string; fields?: Record<string, string[]> }
> = {
  not_authenticated: { code: 'unauthorized', message: 'Sesión requerida' },
  profile_not_active: { code: 'forbidden', message: 'Tu cuenta no está activa' },
  category_required: {
    code: 'forbidden',
    message: 'Este módulo no está disponible para tu cuenta',
  },
  dependent_name_required: {
    code: 'validation_error',
    message: 'Revisa los datos enviados',
    fields: { firstName: ['Nombre y apellido son obligatorios'] },
  },
  dependent_contact_required: {
    code: 'validation_error',
    message: 'Revisa los datos enviados',
    fields: { email: ['Indica al menos un correo o el tipo y número de documento'] },
  },
  dependent_document_pair_required: {
    code: 'validation_error',
    message: 'Revisa los datos enviados',
    fields: { documentNumber: ['Tipo y número de documento deben ir juntos'] },
  },
  dependent_identity_conflict: {
    code: 'conflict',
    message: 'Ya existe un perfil con esos datos',
  },
  dependent_already_claimed: {
    code: 'conflict',
    message: 'Esa persona ya tiene cuenta activa; pídele que inicie sesión',
  },
  dependent_self_link: {
    code: 'validation_error',
    message: 'Revisa los datos enviados',
    fields: { _: ['Un perfil no puede ser su propio acudiente'] },
  },
  service_not_found: { code: 'not_found', message: 'Servicio no encontrado' },
  intent_target_required: {
    code: 'validation_error',
    message: 'Revisa los datos enviados',
    fields: { category: ['Indica la categoría de tu solicitud'] },
  },
  notes_too_long: {
    code: 'validation_error',
    message: 'Revisa los datos enviados',
    fields: { notes: ['Las notas son demasiado largas'] },
  },

  /* --------------------- Reservas y cancelación (1C.4) ---------------- */
  forbidden: { code: 'forbidden', message: 'No tienes permiso para esta acción' },
  not_guardian: {
    code: 'forbidden',
    message: 'No tienes permiso para actuar por este beneficiario',
  },
  session_not_found: { code: 'not_found', message: 'No encontramos la sesión solicitada' },
  space_not_found: { code: 'not_found', message: 'No encontramos el espacio solicitado' },
  booking_not_found: { code: 'not_found', message: 'No encontramos la reserva solicitada' },
  beneficiary_not_found: { code: 'not_found', message: 'No encontramos al beneficiario' },
  plan_member_not_found: { code: 'not_found', message: 'No encontramos el plan seleccionado' },
  service_not_published: { code: 'conflict', message: 'Este servicio ya no está publicado' },
  session_not_bookable: { code: 'conflict', message: 'Esta sesión ya no está disponible' },
  space_not_available: { code: 'conflict', message: 'Este espacio no está disponible' },
  booking_not_cancellable: { code: 'conflict', message: 'Esta reserva ya no se puede cancelar' },
  cancellation_window_closed: {
    code: 'conflict',
    message: 'Ya pasó el plazo para cancelar; escríbenos',
  },
  capacity_exceeded: {
    code: 'capacity_exceeded',
    message: 'Se agotaron los cupos de esta sesión',
  },
  plan_exhausted: { code: 'plan_exhausted', message: 'El plan no tiene sesiones disponibles' },
  space_time_conflict: { code: 'space_time_conflict', message: 'Ese horario ya está ocupado' },
  plan_not_eligible: {
    code: 'validation_error',
    message: 'Revisa los datos enviados',
    fields: { userPlanMemberId: ['El plan seleccionado no aplica a este servicio'] },
  },
  plan_member_mismatch: {
    code: 'validation_error',
    message: 'Revisa los datos enviados',
    fields: { userPlanMemberId: ['El plan seleccionado no corresponde al beneficiario'] },
  },
  cancellation_reason_required: {
    code: 'validation_error',
    message: 'Revisa los datos enviados',
    fields: { reason: ['Cuéntanos brevemente por qué cancelas'] },
  },
  space_time_invalid: {
    code: 'validation_error',
    message: 'Revisa los datos enviados',
    fields: { startsAt: ['El horario indicado no es válido'] },
  },
  space_lead_time: {
    code: 'validation_error',
    message: 'Revisa los datos enviados',
    fields: { startsAt: ['Esta reserva debe hacerse con más anticipación'] },
  },
  space_min_duration: {
    code: 'validation_error',
    message: 'Revisa los datos enviados',
    fields: { endsAt: ['La duración indicada es menor que la mínima permitida'] },
  },
  space_max_duration: {
    code: 'validation_error',
    message: 'Revisa los datos enviados',
    fields: { endsAt: ['La duración indicada supera la máxima permitida'] },
  },
  invalid_range: {
    code: 'validation_error',
    message: 'Revisa los datos enviados',
    fields: { to: ['El rango de fechas es inválido'] },
  },
  range_too_large: {
    code: 'validation_error',
    message: 'Revisa los datos enviados',
    fields: { to: ['El rango solicitado es demasiado amplio'] },
  },
};

function ruleFor(error: PostgrestError): (typeof TOKEN_RULES)[string] {
  const message = error.message ?? '';

  // 1) Token exacto del mensaje (los mensajes de dominio los lanzan las RPCs).
  for (const token of Object.keys(TOKEN_RULES)) {
    if (message === token || message.includes(`'${token}'`) || message.includes(token)) {
      const rule = TOKEN_RULES[token];
      if (rule) return rule;
    }
  }

  // 2) Mapeo genérico por código SQLSTATE.
  switch (error.code) {
    case '23505':
      return { code: 'conflict', message: 'Ya existe un registro con esos datos' };
    case '23514':
    case '23503':
      return { code: 'validation_error', message: 'Revisa los datos enviados' };
    case '42501':
      return { code: 'forbidden', message: 'Acceso denegado' };
    case '28000':
      return { code: 'unauthorized', message: 'Sesión requerida' };
    case 'P0001':
      return { code: 'validation_error', message: 'Revisa los datos enviados' };
    default:
      // 3) Sin regla: 500 genérico; el detalle solo va al log.
      return { code: 'internal_error', message: 'No pudimos completar la operación' };
  }
}

/** Convierte un error de Postgres del portal en el error de contrato. */
export function mapPortalError(error: PostgrestError): ApiHttpError {
  console.warn('[portal] Postgres', error.code, error.message);
  const rule = ruleFor(error);
  return new ApiHttpError(rule.code, rule.message, rule.fields);
}

/* ------------------------- Mappers fila → DTO ------------------------- */

type BookingRow = {
  booking_id: string;
  booking_type: BookingType;
  status: BookingStatus;
  attendance: AttendanceStatus;
  payment_status: PaymentStatus;
  payment_amount_cop: number;
  beneficiary_profile_id: string;
  beneficiary_name: string;
  is_beneficiary: boolean;
  created_by_name: string | null;
  service_title: string | null;
  activity_title: string | null;
  space_name: string | null;
  starts_at: string;
  ends_at: string;
  plan_name: string | null;
  cancellation_reason: string | null;
  cancelled_at: string | null;
};

export function toPortalBookingDto(row: BookingRow): PortalBookingDto {
  return {
    bookingId: row.booking_id,
    bookingType: row.booking_type,
    status: row.status,
    attendance: row.attendance,
    paymentStatus: row.payment_status,
    paymentAmountCop: row.payment_amount_cop,
    beneficiaryProfileId: row.beneficiary_profile_id,
    beneficiaryName: row.beneficiary_name,
    isBeneficiary: row.is_beneficiary,
    createdByName: row.created_by_name,
    title: row.service_title ?? row.activity_title ?? row.space_name ?? 'Reserva',
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    planName: row.plan_name,
    cancellationReason: row.cancellation_reason,
    cancelledAt: row.cancelled_at,
  };
}

type PlanRow = {
  user_plan_id: string;
  plan_name: string;
  scope: PlanScope;
  holder_name: string;
  is_holder: boolean;
  sessions_included: number;
  sessions_used: number;
  sessions_remaining: number;
  starts_on: string;
  expires_on: string;
  plan_status: UserPlanStatus;
  effective_status: string;
  members_count: number;
};

const EFFECTIVE_STATUSES: readonly EffectivePlanStatus[] = [
  'active',
  'expired',
  'exhausted',
  'cancelled',
];

export function toPortalPlanDto(row: PlanRow): PortalPlanDto {
  const effective = EFFECTIVE_STATUSES.includes(row.effective_status as EffectivePlanStatus)
    ? (row.effective_status as EffectivePlanStatus)
    : 'active';
  return {
    userPlanId: row.user_plan_id,
    planName: row.plan_name,
    scope: row.scope,
    holderName: row.holder_name,
    isHolder: row.is_holder,
    sessionsIncluded: row.sessions_included,
    sessionsUsed: row.sessions_used,
    sessionsRemaining: row.sessions_remaining,
    startsOn: row.starts_on,
    expiresOn: row.expires_on,
    planStatus: row.plan_status,
    effectiveStatus: effective,
    membersCount: row.members_count,
  };
}

type IntentRow = {
  intent_id: string;
  category: UserCategory;
  service_title: string | null;
  service_slug: string | null;
  notes: string | null;
  status: PortalIntentDto['status'];
  assigned_plan_name: string | null;
  created_at: string;
};

export function toPortalIntentDto(row: IntentRow): PortalIntentDto {
  return {
    intentId: row.intent_id,
    category: row.category,
    serviceTitle: row.service_title,
    serviceSlug: row.service_slug,
    notes: row.notes,
    status: row.status,
    assignedPlanName: row.assigned_plan_name,
    createdAt: row.created_at,
  };
}

type FamilyRow = {
  id: string;
  guardian_id: string;
  member_id: string;
  relationship: GuardianRelationship;
  can_book: boolean;
  is_payer: boolean;
  member: { first_name: string; last_name: string; account_status: AccountStatus } | null;
  guardian: { first_name: string; last_name: string; account_status: AccountStatus } | null;
};

/** `guardian_id === me` → pupilo a cargo; `member_id === me` → acudiente propio. */
export function toPortalFamilyDto(row: FamilyRow, me: string): PortalFamilyMemberDto | null {
  const isDependent = row.guardian_id === me;
  const person = isDependent ? row.member : row.guardian;
  if (!person) return null;
  return {
    relationId: row.id,
    profileId: isDependent ? row.member_id : row.guardian_id,
    name: `${person.first_name} ${person.last_name}`.trim(),
    direction: isDependent ? 'dependent' : 'guardian',
    relationship: row.relationship,
    canBook: row.can_book,
    isPayer: row.is_payer,
    accountStatus: person.account_status,
  };
}

/** Respuesta JSON de `user_register_dependent` (spec 03 §10.2, §13.4). */
export function toDependentCreateDto(raw: unknown): DependentCreateDto {
  if (typeof raw !== 'object' || raw === null) {
    throw new ApiHttpError('internal_error', 'No pudimos completar el registro');
  }
  const record = raw as Record<string, unknown>;
  const profileId = record.profile_id;
  const relationId = record.relation_id;
  if (typeof profileId !== 'string' || typeof relationId !== 'string') {
    throw new ApiHttpError('internal_error', 'No pudimos completar el registro');
  }
  return {
    profileId,
    relationId,
    created: record.created === true,
    linkedExisting: record.linked_existing === true,
  };
}

/* ------------------ Disponibilidad y reservas (1C.4) ----------------- */

type SessionAvailabilityRow = {
  service_session_id: string;
  service_id: string;
  service_title: string;
  service_kind: ServiceKind;
  starts_at: string;
  ends_at: string;
  space_name: string | null;
  capacity: number | null;
  booked_count: number;
  remaining: number | null;
};

export function toSessionAvailabilityDto(
  row: SessionAvailabilityRow,
): PortalSessionAvailabilityDto {
  return {
    serviceSessionId: row.service_session_id,
    serviceId: row.service_id,
    serviceTitle: row.service_title,
    serviceKind: row.service_kind,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    spaceName: row.space_name,
    capacity: row.capacity,
    bookedCount: row.booked_count,
    remaining: row.remaining,
  };
}

type PlanOptionRow = {
  user_plan_member_id: string;
  user_plan_id: string;
  plan_name: string;
  scope: PlanScope;
  sessions_included: number;
  sessions_used: number;
  sessions_remaining: number;
  expires_on: string;
};

export function toPlanOptionDto(row: PlanOptionRow): PortalPlanOptionDto {
  return {
    userPlanMemberId: row.user_plan_member_id,
    userPlanId: row.user_plan_id,
    planName: row.plan_name,
    scope: row.scope,
    sessionsIncluded: row.sessions_included,
    sessionsUsed: row.sessions_used,
    sessionsRemaining: row.sessions_remaining,
    expiresOn: row.expires_on,
  };
}

/**
 * `portal_space_busy_slots` no expone IDs ni datos de terceros (§9.5); el
 * `source` viaja como `text` en los tipos generados, así que se estrecha aquí
 * a la unión de la especificación.
 */
const BUSY_SOURCES: readonly BusySource[] = [
  'service_session',
  'campaign_activity',
  'booking',
];

type BusySlotRow = {
  source: string;
  starts_at: string;
  ends_at: string;
};

export function toBusySlotDto(row: BusySlotRow): PortalBusySlotDto {
  const source = BUSY_SOURCES.find((candidate) => candidate === row.source) ?? 'booking';
  return {
    source,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
  };
}

/* --------------------- Lectura de respuestas `jsonb` ------------------ */

function asRecord(raw: unknown, message: string): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null) throw new ApiHttpError('internal_error', message);
  return raw as Record<string, unknown>;
}

function readString(record: Record<string, unknown>, key: string, message: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value === '') throw new ApiHttpError('internal_error', message);
  return value;
}

function readNumberOrNull(
  record: Record<string, unknown>,
  key: string,
  message: string,
): number | null {
  const value = record[key];
  if (value === null) return null;
  if (typeof value !== 'number') throw new ApiHttpError('internal_error', message);
  return value;
}

function readBoolean(record: Record<string, unknown>, key: string, message: string): boolean {
  const value = record[key];
  if (typeof value !== 'boolean') throw new ApiHttpError('internal_error', message);
  return value;
}

function readEnum<T extends string>(
  record: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  message: string,
): T {
  const value = record[key];
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new ApiHttpError('internal_error', message);
  }
  return value as T;
}

/** Las claves de los mapas de etiquetas son, por tipo, la unión completa. */
const BOOKING_STATUSES = Object.keys(BOOKING_STATUS_LABELS) as BookingStatus[];
const PAYMENT_STATUSES = Object.keys(PAYMENT_STATUS_LABELS) as PaymentStatus[];

const BOOKING_RESULT_MSG = 'No pudimos confirmar tu reserva';
const CANCEL_RESULT_MSG = 'No pudimos cancelar la reserva';

/** Respuesta JSON de `user_book_service_session` (spec 03 §10.3, §13.5). */
export function toServiceBookingResultDto(raw: unknown): PortalServiceBookingResultDto {
  const record = asRecord(raw, BOOKING_RESULT_MSG);
  return {
    bookingId: readString(record, 'booking_id', BOOKING_RESULT_MSG),
    status: readEnum(record, 'status', BOOKING_STATUSES, BOOKING_RESULT_MSG),
    paymentStatus: readEnum(record, 'payment_status', PAYMENT_STATUSES, BOOKING_RESULT_MSG),
    paymentAmountCop: readNumberOrNull(record, 'payment_amount_cop', BOOKING_RESULT_MSG),
    planName: typeof record.plan_name === 'string' ? record.plan_name : null,
    planSessionsRemaining: readNumberOrNull(record, 'plan_sessions_remaining', BOOKING_RESULT_MSG),
    coveredByPlan: readBoolean(record, 'covered_by_plan', BOOKING_RESULT_MSG),
  };
}

/** Respuesta JSON de `user_book_space` (spec 03 §10.4, §13.6). */
export function toSpaceBookingResultDto(raw: unknown): PortalSpaceBookingResultDto {
  const record = asRecord(raw, BOOKING_RESULT_MSG);
  return {
    bookingId: readString(record, 'booking_id', BOOKING_RESULT_MSG),
    status: readEnum(record, 'status', BOOKING_STATUSES, BOOKING_RESULT_MSG),
    paymentStatus: readEnum(record, 'payment_status', PAYMENT_STATUSES, BOOKING_RESULT_MSG),
    paymentAmountCop: readNumberOrNull(record, 'payment_amount_cop', BOOKING_RESULT_MSG),
  };
}

/** Respuesta JSON de `user_cancel_booking` (spec 03 §10.5, §13.7). */
export function toCancelBookingResultDto(raw: unknown): PortalCancelBookingResultDto {
  const record = asRecord(raw, CANCEL_RESULT_MSG);
  return {
    bookingId: readString(record, 'booking_id', CANCEL_RESULT_MSG),
    status: readEnum(record, 'status', BOOKING_STATUSES, CANCEL_RESULT_MSG),
    planQuotaFreed: readBoolean(record, 'plan_quota_freed', CANCEL_RESULT_MSG),
    cutoffMinutes: readNumberOrNull(record, 'cutoff_minutes', CANCEL_RESULT_MSG),
  };
}
