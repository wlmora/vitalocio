import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { mapPostgresError, sanitizeSearchTerm } from './admin';
import type {
  EffectivePlanStatus,
  PlanAssignmentDto,
  PlanAssignmentListDto,
  PlanAssignmentMemberDto,
  PlanDto,
  PlanListDto,
} from './admin-contract';
import { bogotaDate } from './datetime';
import type { Database } from './database.types';
import { planAssignmentFiltersSchema, planFiltersSchema } from './schemas';

/**
 * Selects, mappers y listados del módulo de planes prepagados
 * (spec 02 §12.5), compartidos entre los endpoints `GET` y el SSR de
 * `/admin/planes`.
 *
 * - El catálogo sale de `plans` con el servicio embebido.
 * - Las asignaciones salen de `v_user_plan_usage` (saldo y estado efectivo,
 *   §8.3) y se hidratan con tres consultas de página: notas/precio de
 *   `user_plans`, beneficiarios con nombre y `plans.max_members`.
 *
 * Ojo con los `select` de supabase-js: deben ser **literales únicos**;
 * concatenar con `+` pierde el tipo literal y el parser de tipos cae a
 * `GenericStringError` (verificado en 1B.5/1B.6).
 */

type PlanRow = Database['public']['Tables']['plans']['Row'];
type UserPlanRow = Database['public']['Tables']['user_plans']['Row'];
type PlanMemberRow = Database['public']['Tables']['user_plan_members']['Row'];
type PlanUsageRow = Database['public']['Views']['v_user_plan_usage']['Row'];

type PlanFilters = z.infer<typeof planFiltersSchema>;
type PlanAssignmentFilters = z.infer<typeof planAssignmentFiltersSchema>;

/** Embebidos to-one: supabase los tipa como objeto; se tolera array. */
type TitleEmbed = { title: string } | { title: string }[] | null;
type NameEmbed =
  | { first_name: string; last_name: string }
  | { first_name: string; last_name: string }[]
  | null;

type PlanEmbedRow = PlanRow & { service: TitleEmbed };
type PlanMemberEmbedRow = PlanMemberRow & { profile: NameEmbed };

/** Columnas de `toPlanDto()` + servicio embebido (literal único). */
export const PLAN_SELECT =
  'id, name, description, scope, sessions_included, validity_days, price_cop, service_id, max_members, is_active, created_at, updated_at, service:services!plans_service_id_fkey(title)';

/** Columnas de `toPlanAssignmentMemberDto()` + perfil embebido (literal único). */
export const PLAN_MEMBER_SELECT =
  'id, user_plan_id, member_id, added_at, profile:profiles!user_plan_members_member_id_fkey(first_name, last_name)';

/** Columnas de `v_user_plan_usage` (literal único). */
export const PLAN_USAGE_SELECT =
  'id, plan_id, plan_name, scope, holder_profile_id, holder_name, sessions_included, starts_on, expires_on, status, members_count, sessions_used, sessions_remaining, effective_status';

/** Columnas de `user_plans` que la vista no expone (literal único). */
const PLAN_EXTRA_SELECT = 'id, price_cop, notes, created_at, updated_at';

/** Subtipo que aporta `PLAN_EXTRA_SELECT` al hidratar asignaciones. */
type PlanExtraRow = Pick<UserPlanRow, 'id' | 'price_cop' | 'notes' | 'created_at' | 'updated_at'>;

/* ------------------------- Mappers fila → DTO ------------------------- */

function titleOf(value: TitleEmbed): string | null {
  const entry = Array.isArray(value) ? value[0] : value;
  return entry ? entry.title : null;
}

function nameOf(value: NameEmbed): string {
  const entry = Array.isArray(value) ? value[0] : value;
  if (!entry) return '—';
  return `${entry.first_name} ${entry.last_name}`.trim() || '—';
}

export function toPlanDto(row: PlanEmbedRow): PlanDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    scope: row.scope,
    sessionsIncluded: row.sessions_included,
    validityDays: row.validity_days,
    priceCop: row.price_cop,
    serviceId: row.service_id,
    serviceName: titleOf(row.service),
    maxMembers: row.max_members,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPlanAssignmentMemberDto(row: PlanMemberEmbedRow): PlanAssignmentMemberDto {
  return {
    id: row.id,
    profileId: row.member_id,
    name: nameOf(row.profile),
    addedAt: row.added_at,
  };
}

/** `effective_status` llega como texto de la vista; se estrecha al contrato. */
function effectiveStatusOf(raw: string | null | undefined): EffectivePlanStatus {
  if (raw === 'expired' || raw === 'exhausted' || raw === 'cancelled') return raw;
  return 'active';
}

function toPlanAssignmentDto(
  row: PlanUsageRow,
  extras: Map<string, PlanExtraRow>,
  memberRows: PlanMemberEmbedRow[],
  maxMembersByPlan: Map<string, number>,
): PlanAssignmentDto {
  const id = row.id ?? '';
  const planId = row.plan_id ?? '';
  const extra = extras.get(id);
  const members = memberRows
    .filter((member) => member.user_plan_id === id)
    .map(toPlanAssignmentMemberDto);

  return {
    id,
    planId,
    planName: row.plan_name ?? 'Paquete sin nombre',
    scope: row.scope ?? 'individual',
    holderProfileId: row.holder_profile_id ?? '',
    holderName: row.holder_name ?? '—',
    sessionsIncluded: row.sessions_included ?? 0,
    sessionsUsed: row.sessions_used ?? 0,
    sessionsRemaining: row.sessions_remaining ?? 0,
    maxMembers: maxMembersByPlan.get(planId) ?? 1,
    membersCount: row.members_count ?? members.length,
    members,
    startsOn: row.starts_on ?? '',
    expiresOn: row.expires_on ?? '',
    status: row.status ?? 'active',
    effectiveStatus: effectiveStatusOf(row.effective_status),
    priceCop: extra?.price_cop ?? 0,
    notes: extra?.notes ?? null,
    createdAt: extra?.created_at ?? '',
    updatedAt: extra?.updated_at ?? '',
  };
}

/* ------------------------------ Hidratación ---------------------------- */

/**
 * Completa las filas de la página con las tres consultas que la vista no
 * cubre (§12.5: notas/precio, beneficiarios con nombre y cupo del plan).
 * Una sola ronda por listado, sin N+1 por fila.
 */
async function hydrateAssignments(
  supabase: SupabaseClient<Database>,
  rows: PlanUsageRow[],
): Promise<PlanAssignmentDto[]> {
  if (rows.length === 0) return [];

  const ids = rows
    .map((row) => row.id)
    .filter((id): id is string => id !== null);
  const planIds = [
    ...new Set(
      rows.map((row) => row.plan_id).filter((planId): planId is string => planId !== null),
    ),
  ];

  const [extrasResult, membersResult, plansResult] = await Promise.all([
    supabase.from('user_plans').select(PLAN_EXTRA_SELECT).in('id', ids),
    supabase
      .from('user_plan_members')
      .select(PLAN_MEMBER_SELECT)
      .in('user_plan_id', ids)
      .order('added_at', { ascending: true }),
    supabase.from('plans').select('id, max_members').in('id', planIds),
  ]);

  if (extrasResult.error) throw mapPostgresError(extrasResult.error);
  if (membersResult.error) throw mapPostgresError(membersResult.error);
  if (plansResult.error) throw mapPostgresError(plansResult.error);

  const extras = new Map<string, PlanExtraRow>(
    (extrasResult.data ?? []).map((row) => [row.id, row]),
  );
  const memberRows = (membersResult.data ?? []) as PlanMemberEmbedRow[];
  const maxMembersByPlan = new Map<string, number>(
    (plansResult.data ?? []).map((row) => [row.id, row.max_members]),
  );

  return rows.map((row) => toPlanAssignmentDto(row, extras, memberRows, maxMembersByPlan));
}

/* ------------------------------ Listados ------------------------------ */

/** `GET /api/admin/plans`: catálogo paginado/filtrado (spec §12.5). */
export async function listPlans(
  supabase: SupabaseClient<Database>,
  filters: PlanFilters,
): Promise<PlanListDto> {
  let query = supabase.from('plans').select(PLAN_SELECT, { count: 'exact' });

  const term = sanitizeSearchTerm(filters.q ?? '');
  if (term.length > 0) query = query.or(`name.ilike.%${term}%,description.ilike.%${term}%`);
  if (filters.scope) query = query.eq('scope', filters.scope);
  if (filters.isActive) query = query.eq('is_active', filters.isActive === 'true');

  const from = (filters.page - 1) * filters.perPage;
  const { data, error, count } = await query
    .order('name', { ascending: true })
    .range(from, from + filters.perPage - 1);

  if (error) throw mapPostgresError(error);

  return {
    items: (data ?? []).map(toPlanDto),
    page: filters.page,
    perPage: filters.perPage,
    total: count ?? 0,
  };
}

/**
 * `GET /api/admin/plan-assignments`: asignaciones con saldo y estado
 * efectivo desde `v_user_plan_usage` (spec §12.5). Orden: la vigencia más
 * próxima primero, que es la que el panel alerta.
 */
export async function listPlanAssignments(
  supabase: SupabaseClient<Database>,
  filters: PlanAssignmentFilters,
): Promise<PlanAssignmentListDto> {
  let query = supabase
    .from('v_user_plan_usage')
    .select(PLAN_USAGE_SELECT, { count: 'exact' });

  const term = sanitizeSearchTerm(filters.q ?? '');
  if (term.length > 0) {
    query = query.or(`holder_name.ilike.%${term}%,plan_name.ilike.%${term}%`);
  }
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.scope) query = query.eq('scope', filters.scope);
  if (filters.effective) query = query.eq('effective_status', filters.effective);

  // Paquetes donde esa persona es beneficiaria y aún tiene saldo (1B.9:
  // el formulario de reserva en nombre de un tercero). `id` en la vista es
  // `user_plans.id`, el mismo que referencian `user_plan_members`.
  if (filters.memberId) {
    const { data: memberships, error: membershipError } = await supabase
      .from('user_plan_members')
      .select('user_plan_id')
      .eq('member_id', filters.memberId);

    if (membershipError) throw mapPostgresError(membershipError);

    const assignmentIds = (memberships ?? []).map((row) => row.user_plan_id);
    if (assignmentIds.length === 0) {
      return { items: [], page: filters.page, perPage: filters.perPage, total: 0 };
    }

    query = query
      .in('id', assignmentIds)
      .eq('effective_status', 'active')
      .gt('sessions_remaining', 0);
  }

  // Atajos de alerta (§11.1, §12.8): siempre sobre asignaciones efectivas.
  if (filters.alert === 'expiring') {
    const today = bogotaDate();
    const inThirtyDays = bogotaDate(new Date(Date.now() + 30 * 24 * 3600 * 1000));
    query = query
      .eq('effective_status', 'active')
      .gte('expires_on', today)
      .lte('expires_on', inThirtyDays);
  } else if (filters.alert === 'low') {
    query = query.eq('effective_status', 'active').lte('sessions_remaining', 2);
  }

  const from = (filters.page - 1) * filters.perPage;
  const { data, error, count } = await query
    .order('expires_on', { ascending: true })
    .range(from, from + filters.perPage - 1);

  if (error) throw mapPostgresError(error);

  const items = await hydrateAssignments(supabase, data ?? []);

  return {
    items,
    page: filters.page,
    perPage: filters.perPage,
    total: count ?? 0,
  };
}

/** Una asignación completa para responder altas y ediciones (§12.5). */
export async function loadPlanAssignment(
  supabase: SupabaseClient<Database>,
  id: string,
): Promise<PlanAssignmentDto | null> {
  const { data, error } = await supabase
    .from('v_user_plan_usage')
    .select(PLAN_USAGE_SELECT)
    .eq('id', id)
    .maybeSingle();

  if (error) throw mapPostgresError(error);
  if (!data) return null;

  const [item] = await hydrateAssignments(supabase, [data]);
  return item ?? null;
}

/* ------------------------- Parseo de filtros -------------------------- */

/**
 * Query string de `GET /api/admin/plans`: claves del contrato §12.1
 * (`q`, `scope`, `isActive`, `page`, `perPage`).
 */
export function parsePlanFilters(searchParams: URLSearchParams): PlanFilters {
  const parsed = planFiltersSchema.safeParse({
    q: searchParams.get('q') ?? undefined,
    scope: searchParams.get('scope') ?? undefined,
    isActive: searchParams.get('isActive') ?? undefined,
    page: searchParams.get('page') ?? undefined,
    perPage: searchParams.get('perPage') ?? undefined,
  });
  return parsed.success ? parsed.data : planFiltersSchema.parse({});
}

/**
 * Query string de `/admin/planes` para el SSR del catálogo. Las claves
 * llevan prefijo `p` (`pq`, `pscope`, `pactive`, `ppage`) porque el
 * catálogo y las asignaciones comparten página: sin prefijo, los filtros
 * del catálogo pisarían los de `PlanAssignmentPanel` y el fallback GET
 * sin JS mandaría los parámetros equivocados.
 */
export function parsePlanPageFilters(searchParams: URLSearchParams): PlanFilters {
  const parsed = planFiltersSchema.safeParse({
    q: searchParams.get('pq') ?? undefined,
    scope: searchParams.get('pscope') ?? undefined,
    isActive: searchParams.get('pactive') ?? undefined,
    page: searchParams.get('ppage') ?? undefined,
    perPage: searchParams.get('pperPage') ?? undefined,
  });
  return parsed.success ? parsed.data : planFiltersSchema.parse({});
}

/** Query string de las asignaciones; inválido → defaults (SSR). */
export function parsePlanAssignmentFilters(searchParams: URLSearchParams): PlanAssignmentFilters {
  const parsed = planAssignmentFiltersSchema.safeParse({
    q: searchParams.get('q') ?? undefined,
    status: searchParams.get('status') ?? undefined,
    scope: searchParams.get('scope') ?? undefined,
    effective: searchParams.get('effective') ?? undefined,
    alert: searchParams.get('alert') ?? undefined,
    memberId: searchParams.get('memberId') ?? undefined,
    page: searchParams.get('page') ?? undefined,
    perPage: searchParams.get('perPage') ?? undefined,
  });
  return parsed.success ? parsed.data : planAssignmentFiltersSchema.parse({});
}
