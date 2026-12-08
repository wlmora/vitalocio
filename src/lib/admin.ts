import type { APIContext, APIRoute } from 'astro';
import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { ApiHttpError, apiRoute, assertSameOrigin } from './api';
import type {
  RelationDto,
  UserListDto,
  UserProfileDto,
} from './admin-contract';
import type { Database } from './database.types';
import { profileFiltersSchema, uuidSchema } from './schemas';

/**
 * Utilidades de servidor de los endpoints `/api/admin/*` (spec 02 §12.1).
 *
 * - `requireAdmin()` revalida el rol en cada endpoint `/api/admin/*`,
 *   aunque el middleware ya haya pasado (spec §10.4 regla 4).
 * - `adminRoute()` fija el orden de la spec: `requireAdmin()` →
 *   `assertSameOrigin()` (solo mutaciones) → parse → operación.
 * - `mapPostgresError()` traduce los códigos de Postgres al contrato
 *   (§12.1: `23505 → conflict`, `23514 → validation_error`,
 *   `23503 → validation_error`, `42501 → forbidden`, `P0001 → invalid_transition`,
 *   `23P01 → space_time_conflict`) con mensajes en español; con casos de
 *   dominio adicionales de perfiles, portafolio, sesiones, planes,
 *   campañas y reservas.
 * - Mappers fila → DTO camelCase y `listProfiles()`, compartidos entre el
 *   endpoint `GET` y el SSR de `/admin/usuarios`. El portafolio y los
 *   espacios tienen sus select/mappers/listados en `admin-portfolio.ts`.
 */

type ProfileFilters = z.infer<typeof profileFiltersSchema>;
type ProfileRow = Database['public']['Tables']['profiles']['Row'];

/** Fila tal como la devuelve `PROFILE_SELECT` (todo menos `role`, que la UI no consume). */
type ProfileDtoRow = Omit<ProfileRow, 'role'>;

/**
 * Columnas que consume `toProfileDto()` (el select debe traerlas todas).
 * Ojo: debe ser **un literal**; concatenar con `+` pierde el tipo literal y
 * el parser de tipos de supabase-js cae a `GenericStringError`.
 */
export const PROFILE_SELECT =
  'id, auth_user_id, first_name, last_name, email, phone, document_type, document_number, birth_date, organization_name, notes, categories, account_status, created_at, updated_at';

/** Vínculo con los dos perfiles embebidos para resolver nombres (literal único). */
export const RELATION_SELECT =
  'id, guardian_id, member_id, relationship, can_book, is_payer, created_at, guardian:profiles!guardian_relations_guardian_id_fkey(first_name, last_name), member:profiles!guardian_relations_member_id_fkey(first_name, last_name)';

/* --------------------------- Autorización ---------------------------- */

/**
 * Revalida sesión y rol de administrador (spec 02 §12.1).
 *
 * Nota: el pseudo-código de la spec firma `ApiHttpError(status, code, msg)`;
 * aquí se adapta al constructor real `ApiHttpError(code, message, fields)`.
 */
export async function requireAdmin(context: APIContext): Promise<{
  user: NonNullable<APIContext['locals']['user']>;
  profile: { id: string; role: 'admin' | 'user'; account_status: 'active' | 'unclaimed' | 'suspended' };
}> {
  const {
    data: { user },
  } = await context.locals.supabase.auth.getUser(); // Nunca getSession().
  if (!user) throw new ApiHttpError('unauthorized', 'Sesión requerida');

  const { data: profile } = await context.locals.supabase
    .from('profiles')
    .select('id, role, account_status')
    .eq('auth_user_id', user.id)
    .maybeSingle();

  if (!profile || profile.role !== 'admin' || profile.account_status !== 'active') {
    throw new ApiHttpError('forbidden', 'Acceso reservado al administrador');
  }
  return { user, profile };
}

/**
 * Envuelve un handler de `/api/admin/*`: `requireAdmin()` siempre;
 * `assertSameOrigin()` además en mutaciones (spec 02 §12.1).
 */
export function adminRoute(
  handler: (context: APIContext) => Response | Promise<Response>,
  options: { mutation?: boolean } = {},
): APIRoute {
  const mutation = options.mutation ?? false;
  return apiRoute(async (context) => {
    await requireAdmin(context);
    if (mutation) assertSameOrigin(context.request);
    return handler(context);
  });
}

/* ------------------------ Parámetros de ruta -------------------------- */

/** UUID de ruta; inválido o ausente → `404` con mensaje amable. */
export function requireUuid(raw: string | undefined, message: string): string {
  const parsed = uuidSchema.safeParse(raw);
  if (!parsed.success) throw new ApiHttpError('not_found', message);
  return parsed.data;
}

/* --------------------------- Mapper Postgres -------------------------- */

interface DomainRule {
  code:
    | 'validation_error'
    | 'conflict'
    | 'invalid_transition'
    | 'forbidden'
    | 'not_found'
    | 'space_time_conflict'
    | 'capacity_exceeded'
    | 'plan_exhausted'
    | 'plan_max_members_exceeded';
  message: string;
  fields?: Record<string, string[]>;
}

function ruleFor(error: PostgrestError): DomainRule {
  const message = error.message ?? '';

  switch (error.code) {
    case '23505': // unique_violation
      if (message.includes('profiles_email_unique_idx')) {
        return { code: 'conflict', message: 'Ya existe un perfil con ese correo' };
      }
      if (message.includes('profiles_document_unique_idx')) {
        return { code: 'conflict', message: 'Ya existe un perfil con ese documento' };
      }
      if (message.includes('guardian_relations_unique_pair')) {
        return { code: 'conflict', message: 'Ya existe ese vínculo entre ambos perfiles' };
      }
      if (message.includes('services_slug_key')) {
        return { code: 'conflict', message: 'Ya existe un servicio con ese identificador' };
      }
      if (message.includes('spaces_slug_key')) {
        return { code: 'conflict', message: 'Ya existe un espacio con ese identificador' };
      }
      if (message.includes('user_plan_members_unique')) {
        return { code: 'conflict', message: 'Ese beneficiario ya hace parte del paquete' };
      }
      if (message.includes('bookings_unique_active_session_idx')) {
        return { code: 'conflict', message: 'Ese beneficiario ya está inscrito en esa sesión' };
      }
      if (message.includes('bookings_unique_active_activity_idx')) {
        return {
          code: 'conflict',
          message: 'Ese beneficiario ya está inscrito en esa actividad',
        };
      }
      return { code: 'conflict', message: 'Ya existe un registro con esos datos' };

    case '23514': // check_violation (constraints y `raise exception … errcode 23514`)
      if (message.includes('profile_categories_duplicated')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { categories: ['No se permiten categorías duplicadas'] },
        };
      }
      if (message.includes('profiles_document_check')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { documentNumber: ['Tipo y número de documento deben ir juntos'] },
        };
      }
      if (message.includes('profiles_role_categories_check')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: {
            categories: [
              'Un perfil administrador no admite categorías y un perfil de usuario necesita al menos una',
            ],
          },
        };
      }
      if (message.includes('profiles_auth_status_check')) {
        return {
          code: 'invalid_transition',
          message: 'El estado de cuenta no corresponde a la cuenta asociada',
        };
      }
      if (message.includes('guardian_member_category_required')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { memberId: ['El beneficiario debe tener la categoría de beneficiario'] },
        };
      }
      if (message.includes('guardian_member_suspended')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { memberId: ['La cuenta del beneficiario está suspendida'] },
        };
      }
      if (message.includes('guardian_relations_distinct_check')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { memberId: ['Un perfil no puede ser su propio acudiente'] },
        };
      }
      if (message.includes('service_host_invalid')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: {
            hostProfileId: ['El aliado debe tener la categoría de anfitrión y no estar suspendido'],
          },
        };
      }
      if (message.includes('campaign_owner_invalid')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: {
            corporateProfileId: [
              'El titular debe tener la categoría de empresa y una cuenta activa',
            ],
          },
        };
      }
      if (message.includes('activity_outside_campaign_range')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: {
            startsAt: ['La actividad debe caer dentro del rango de la campaña'],
            endsAt: ['La actividad debe caer dentro del rango de la campaña'],
          },
        };
      }
      if (message.includes('corporate_campaigns_dates_check')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { endsOn: ['La campaña no puede terminar antes de iniciar'] },
        };
      }
      if (message.includes('campaign_activities_time_check')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { endsAt: ['La hora de fin debe ser posterior al inicio'] },
        };
      }
      if (message.includes('campaign_activities_location_check')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { locationText: ['Indica un espacio o una ubicación'] },
        };
      }
      if (message.includes('booking_beneficiary_suspended')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { beneficiaryProfileId: ['La cuenta del beneficiario está suspendida'] },
        };
      }
      if (message.includes('booking_beneficiary_not_member')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { beneficiaryProfileId: ['El beneficiario debe tener la categoría de beneficiario'] },
        };
      }
      if (message.includes('booking_session_not_schedulable')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { serviceSessionId: ['La sesión ya no admite reservas'] },
        };
      }
      if (message.includes('booking_activity_not_schedulable')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { campaignActivityId: ['La actividad ya no admite reservas'] },
        };
      }
      if (message.includes('session_not_schedulable')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { serviceSessionId: ['La sesión ya no admite reservas'] },
        };
      }
      if (message.includes('activity_not_schedulable')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { campaignActivityId: ['La actividad ya no admite reservas'] },
        };
      }
      if (message.includes('booking_space_not_available')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { spaceId: ['El espacio no está disponible para reservar'] },
        };
      }
      if (message.includes('booking_space_min_duration')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { endsAt: ['La reserva no alcanza la duración mínima del espacio'] },
        };
      }
      if (message.includes('plan_not_applicable_to_space')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { paymentStatus: ['Un paquete prepagado no cubre reservas de espacio'] },
        };
      }
      if (message.includes('booking_plan_member_mismatch')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { userPlanMemberId: ['Ese paquete no corresponde al beneficiario'] },
        };
      }
      // `validate_plan_quota` (§6.6) usa estos dos sin el prefijo `booking_`.
      if (message.includes('plan_member_mismatch')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { userPlanMemberId: ['Ese paquete no corresponde al beneficiario'] },
        };
      }
      if (message.includes('capacity_exceeded')) {
        return { code: 'capacity_exceeded', message: 'La sesión ya alcanzó su aforo' };
      }
      if (message.includes('attendance_requires_confirmed_booking')) {
        return {
          code: 'invalid_transition',
          message: 'Confirma la reserva antes de registrar la asistencia',
        };
      }
      if (message.includes('booking_status_final')) {
        return {
          code: 'invalid_transition',
          message: 'Esta reserva ya está cerrada y no admite más cambios',
        };
      }
      if (message.includes('booking_status_invalid_transition')) {
        return { code: 'invalid_transition', message: 'Ese cambio de estado no está permitido' };
      }
      if (message.includes('space_booking_not_groupable')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { bookingType: ['Una reserva de espacio no puede crearse en grupo'] },
        };
      }
      if (message.includes('beneficiaries_required')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { beneficiaryProfileIds: ['Indica al menos un beneficiario'] },
        };
      }
      if (message.includes('plan_members_length_mismatch')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { userPlanMemberIds: ['Debe haber un paquete por beneficiario'] },
        };
      }
      if (message.includes('bookings_space_time_check')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { endsAt: ['La duración debe estar entre 15 minutos y 7 días'] },
        };
      }
      if (message.includes('bookings_attendance_check')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { attendance: ['La asistencia no aplica a las reservas de espacio'] },
        };
      }
      if (message.includes('bookings_plan_check')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { userPlanMemberId: ['Para pagar con paquete, indica el paquete del beneficiario'] },
        };
      }
      if (message.includes('bookings_cancellation_check')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { cancellationReason: ['Cancela indicando un motivo'] },
        };
      }
      if (message.includes('bookings_target_check')) {
        return { code: 'validation_error', message: 'Revisa los datos de la reserva' };
      }
      if (message.includes('cancellation_reason_required')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { reason: ['Escribe un motivo de al menos 3 caracteres'] },
        };
      }
      if (message.includes('service_sessions_time_check')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { endsAt: ['La hora de fin debe ser posterior al inicio'] },
        };
      }
      if (message.includes('service_sessions_duration_check')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { endsAt: ['La sesión no puede durar más de 48 horas'] },
        };
      }
      if (message.includes('plans_scope_members_check')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: {
            maxMembers: ['Un plan individual admite 1 miembro y un plan grupal al menos 2'],
          },
        };
      }
      if (message.includes('plan_max_members_exceeded')) {
        return { code: 'plan_max_members_exceeded', message: 'El paquete no admite tantos beneficiarios' };
      }
      if (message.includes('plan_member_category_required')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { memberIds: ['El beneficiario debe tener la categoría de beneficiario'] },
        };
      }
      if (message.includes('plan_members_required')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: {
            memberIds: ['Indica los beneficiarios: el titular no es beneficiario'],
          },
        };
      }
      if (message.includes('plan_exhausted')) {
        return { code: 'plan_exhausted', message: 'El paquete no tiene sesiones disponibles' };
      }
      if (message.includes('plan_not_active')) {
        return { code: 'invalid_transition', message: 'La asignación del paquete no está vigente' };
      }
      if (message.includes('user_plans_dates_check')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { expiresOn: ['La vigencia no puede terminar antes de iniciar'] },
        };
      }
      if (message.includes('user_plans_expiry_check')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { expiresOn: ['La vigencia no puede superar los 1095 días'] },
        };
      }
      return { code: 'validation_error', message: 'Revisa los datos enviados' };

    case '23503': // foreign_key_violation
      if (message.includes('plan_not_found')) {
        return { code: 'not_found', message: 'Paquete no encontrado' };
      }
      if (message.includes('holder_not_found')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { holderProfileId: ['El titular indicado no existe'] },
        };
      }
      if (message.includes('user_plan_member_id')) {
        // `bookings.user_plan_member_id` es `ON DELETE RESTRICT` (§5.9): el
        // historial de reservas manda sobre quitar al beneficiario (§12.5).
        return {
          code: 'conflict',
          message:
            'Ese beneficiario ya tiene reservas asociadas: conserva el historial o cancela la asignación completa.',
        };
      }
      if (message.includes('booking_session_not_found')) {
        return { code: 'not_found', message: 'La sesión indicada no existe' };
      }
      if (message.includes('booking_beneficiary_not_found')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { beneficiaryProfileId: ['El beneficiario indicado no existe'] },
        };
      }
      if (message.includes('booking_space_not_found')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { spaceId: ['El espacio indicado no existe'] },
        };
      }
      if (message.includes('booking_activity_not_found')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { campaignActivityId: ['La actividad indicada no existe'] },
        };
      }
      if (message.includes('plan_member_not_found')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { userPlanMemberId: ['La asignación del paquete no existe'] },
        };
      }
      if (message.includes('session_not_found')) {
        return { code: 'not_found', message: 'Sesión no encontrada' };
      }
      if (message.includes('campaign_not_found')) {
        return { code: 'not_found', message: 'Campaña no encontrada' };
      }
      if (message.includes('profiles')) {
        return {
          code: 'validation_error',
          message: 'Revisa los datos enviados',
          fields: { _: ['El perfil indicado no existe'] },
        };
      }
      return {
        code: 'validation_error',
        message: 'Revisa los datos enviados',
        fields: { _: ['El registro referenciado no existe'] },
      };

    case '42501': // insufficient_privilege
      return { code: 'forbidden', message: 'Acceso denegado' };

    case '23P01': // exclusion_violation: solape de espacio (spec §12.1)
      return { code: 'space_time_conflict', message: 'El espacio ya está ocupado en ese horario' };

    case 'P0001': // raise_exception de funciones de dominio
      return { code: 'invalid_transition', message: 'La operación no es válida en el estado actual' };

    default:
      return { code: 'validation_error', message: 'No pudimos completar la operación' };
  }
}

/** Convierte un error de Postgres en el error de contrato correspondiente. */
export function mapPostgresError(error: PostgrestError): ApiHttpError {
  console.warn('[admin] Postgres', error.code, error.message);
  const rule = ruleFor(error);
  return new ApiHttpError(rule.code, rule.message, rule.fields);
}

/* ------------------------- Mappers fila → DTO ------------------------- */

function nameOf(
  value:
    | { first_name: string; last_name: string }
    | { first_name: string; last_name: string }[]
    | null
    | undefined,
): string {
  const entry = Array.isArray(value) ? value[0] : value;
  if (!entry) return '—';
  return `${entry.first_name} ${entry.last_name}`.trim();
}

export function toProfileDto(row: ProfileDtoRow): UserProfileDto {
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone,
    documentType: row.document_type,
    documentNumber: row.document_number,
    birthDate: row.birth_date,
    organizationName: row.organization_name,
    notes: row.notes,
    categories: row.categories,
    accountStatus: row.account_status,
    hasAccount: row.auth_user_id !== null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

interface RelationEmbedRow {
  id: string;
  guardian_id: string;
  member_id: string;
  relationship: RelationDto['relationship'];
  can_book: boolean;
  is_payer: boolean;
  created_at: string;
  guardian: { first_name: string; last_name: string } | { first_name: string; last_name: string }[] | null;
  member: { first_name: string; last_name: string } | { first_name: string; last_name: string }[] | null;
}

export function toRelationDto(row: RelationEmbedRow): RelationDto {
  return {
    id: row.id,
    guardianId: row.guardian_id,
    guardianName: nameOf(row.guardian),
    memberId: row.member_id,
    memberName: nameOf(row.member),
    relationship: row.relationship,
    canBook: row.can_book,
    isPayer: row.is_payer,
    createdAt: row.created_at,
  };
}

/* ------------------------------ Listado ------------------------------- */

/**
 * Sanea el término de búsqueda: `,()` rompen la gramática `or=` de
 * PostgREST y `\` rompe el escape; se eliminan antes de componer el filtro.
 */
export function sanitizeSearchTerm(raw: string): string {
  return raw.replace(/[,()\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** `GET /api/admin/users`: listado paginado/filtrado (spec 02 §12.3). */
export async function listProfiles(
  supabase: SupabaseClient<Database>,
  filters: ProfileFilters,
): Promise<UserListDto> {
  let query = supabase
    .from('profiles')
    .select(PROFILE_SELECT, { count: 'exact' });

  const term = sanitizeSearchTerm(filters.q ?? '');
  if (term.length > 0) {
    query = query.or(
      `first_name.ilike.%${term}%,last_name.ilike.%${term}%,email.ilike.%${term}%`,
    );
  }
  if (filters.status) query = query.eq('account_status', filters.status);
  if (filters.category) query = query.contains('categories', [filters.category]);
  if (filters.role) query = query.eq('role', filters.role);

  const from = (filters.page - 1) * filters.perPage;
  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .range(from, from + filters.perPage - 1);

  if (error) throw mapPostgresError(error);

  return {
    items: (data ?? []).map(toProfileDto),
    page: filters.page,
    perPage: filters.perPage,
    total: count ?? 0,
  };
}

/** Parsea el query string de la lista; inválido → defaults (páginas SSR). */
export function parseProfileFilters(searchParams: URLSearchParams): ProfileFilters {
  const parsed = profileFiltersSchema.safeParse({
    q: searchParams.get('q') ?? undefined,
    status: searchParams.get('status') ?? undefined,
    category: searchParams.get('category') ?? undefined,
    role: searchParams.get('role') ?? undefined,
    page: searchParams.get('page') ?? undefined,
    perPage: searchParams.get('perPage') ?? undefined,
  });
  return parsed.success ? parsed.data : profileFiltersSchema.parse({});
}
