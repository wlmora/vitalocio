import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { ApiHttpError } from './api';
import { mapPostgresError, sanitizeSearchTerm } from './admin';
import type {
  CampaignActivityDto,
  CampaignActivityListDto,
  CampaignDto,
  CampaignListDto,
  CampaignStatus,
} from './admin-contract';
import { bogotaDate } from './datetime';
import type { Database } from './database.types';
import { campaignActivityFiltersSchema, campaignFiltersSchema } from './schemas';

/**
 * Selects, mappers y listados del módulo de campañas empresariales
 * (spec 02 §12.6), compartidos entre los endpoints `GET` y el SSR de
 * `/admin/campanas`.
 *
 * - La campaña se hidrata con el representante corporativo y el espacio
 *   embebidos, y con el conteo de actividades de la página (una consulta
 *   extra, sin N+1).
 * - La búsqueda `q` cubre nombre/descripción de la campaña **y** el
 *   representante: se resuelven primero los perfiles que coinciden y se
 *   inyectan como `corporate_profile_id.in.(…)` dentro del mismo `or=`.
 *
 * Ojo con los `select` de supabase-js: deben ser **literales únicos**;
 * concatenar con `+` pierde el tipo literal y el parser de tipos cae a
 * `GenericStringError` (verificado en 1B.5/1B.6).
 */

type CampaignRow = Database['public']['Tables']['corporate_campaigns']['Row'];
type ActivityRow = Database['public']['Tables']['campaign_activities']['Row'];

type CampaignFilters = z.infer<typeof campaignFiltersSchema>;
type ActivityFilters = z.infer<typeof campaignActivityFiltersSchema>;

/** Embebidos to-one: supabase los tipa como objeto; se tolera array. */
type TitleEmbed = { title: string } | { title: string }[] | null;
type NameEmbed = { name: string } | { name: string }[] | null;
type ProfileEmbed =
  | { first_name: string; last_name: string; organization_name: string | null }
  | { first_name: string; last_name: string; organization_name: string | null }[]
  | null;

type CampaignEmbedRow = CampaignRow & { corporate: ProfileEmbed; space: NameEmbed };
type ActivityEmbedRow = ActivityRow & { service: TitleEmbed; space: NameEmbed };

/** Columnas de `toCampaignDto()` + embeds (literal único). */
export const CAMPAIGN_SELECT =
  'id, corporate_profile_id, name, description, status, starts_on, ends_on, budget_cop, space_id, created_at, updated_at, corporate:profiles!corporate_campaigns_corporate_profile_id_fkey(first_name, last_name, organization_name), space:spaces!corporate_campaigns_space_id_fkey(name)';

/** Columnas de `toCampaignActivityDto()` + embeds (literal único). */
export const CAMPAIGN_ACTIVITY_SELECT =
  'id, campaign_id, title, description, service_id, space_id, location_text, starts_at, ends_at, capacity, status, created_at, updated_at, service:services!campaign_activities_service_id_fkey(title), space:spaces!campaign_activities_space_id_fkey(name)';

/* ------------------------- Mappers fila → DTO ------------------------- */

function entryOf<T>(value: T | T[] | null | undefined): T | null {
  if (value === null || value === undefined) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function corporateNameOf(embed: ProfileEmbed): string {
  const entry = entryOf(embed);
  if (!entry) return '—';
  return `${entry.first_name} ${entry.last_name}`.trim() || '—';
}

function nameOf(embed: NameEmbed): string | null {
  return entryOf(embed)?.name ?? null;
}

function titleOf(embed: TitleEmbed): string | null {
  return entryOf(embed)?.title ?? null;
}

export function toCampaignDto(
  row: CampaignEmbedRow,
  activitiesCount = 0,
): CampaignDto {
  const corporate = entryOf(row.corporate);
  return {
    id: row.id,
    corporateProfileId: row.corporate_profile_id,
    corporateName: corporateNameOf(row.corporate),
    organizationName: corporate?.organization_name ?? null,
    name: row.name,
    description: row.description,
    status: row.status,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    budgetCop: row.budget_cop,
    spaceId: row.space_id,
    spaceName: nameOf(row.space),
    activitiesCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toCampaignActivityDto(row: ActivityEmbedRow): CampaignActivityDto {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    title: row.title,
    description: row.description,
    serviceId: row.service_id,
    serviceName: titleOf(row.service),
    spaceId: row.space_id,
    spaceName: nameOf(row.space),
    locationText: row.location_text,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    capacity: row.capacity,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/* ------------------------------ Listados ------------------------------ */

/** Perfiles que coinciden con el término (para buscar también por empresa). */
async function matchingProfileIds(
  supabase: SupabaseClient<Database>,
  term: string,
): Promise<string[]> {
  const or = [
    `first_name.ilike.%${term}%`,
    `last_name.ilike.%${term}%`,
    `organization_name.ilike.%${term}%`,
  ].join(',');

  const { data, error } = await supabase
    .from('profiles')
    .select('id')
    .or(or)
    .limit(100);

  if (error) throw mapPostgresError(error);
  return (data ?? []).map((row) => row.id);
}

/**
 * `GET /api/admin/campaigns`: catálogo paginado/filtrado por estado,
 * representante y fechas (spec §12.6). Las fechas filtran por solape con
 * el rango de la campaña.
 */
export async function listCampaigns(
  supabase: SupabaseClient<Database>,
  filters: CampaignFilters,
): Promise<CampaignListDto> {
  let query = supabase.from('corporate_campaigns').select(CAMPAIGN_SELECT, {
    count: 'exact',
  });

  const term = sanitizeSearchTerm(filters.q ?? '');
  if (term.length > 0) {
    const parts = [`name.ilike.%${term}%`, `description.ilike.%${term}%`];
    const profileIds = await matchingProfileIds(supabase, term);
    if (profileIds.length > 0) parts.push(`corporate_profile_id.in.(${profileIds.join(',')})`);
    query = query.or(parts.join(','));
  }

  if (filters.status) query = query.eq('status', filters.status);
  if (filters.corporateProfileId) {
    query = query.eq('corporate_profile_id', filters.corporateProfileId);
  }
  if (filters.from) query = query.gte('ends_on', filters.from);
  if (filters.to) query = query.lte('starts_on', filters.to);

  const from = (filters.page - 1) * filters.perPage;
  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .range(from, from + filters.perPage - 1);

  if (error) throw mapPostgresError(error);

  const rows = (data ?? []) as CampaignEmbedRow[];
  const counts = await countCampaignActivities(
    supabase,
    rows.map((row) => row.id),
  );

  return {
    items: rows.map((row) => toCampaignDto(row, counts.get(row.id) ?? 0)),
    page: filters.page,
    perPage: filters.perPage,
    total: count ?? 0,
  };
}

/**
 * Conteo de actividades para toda una página de campañas en una sola
 * consulta (sin N+1). Devuelve `campaign_id → cantidad`.
 */
export async function countCampaignActivities(
  supabase: SupabaseClient<Database>,
  campaignIds: string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (campaignIds.length === 0) return counts;

  const { data, error } = await supabase
    .from('campaign_activities')
    .select('campaign_id')
    .in('campaign_id', campaignIds);

  if (error) throw mapPostgresError(error);
  for (const row of data ?? []) {
    counts.set(row.campaign_id, (counts.get(row.campaign_id) ?? 0) + 1);
  }
  return counts;
}

/** `GET /api/admin/campaigns/[id]/activities`: actividades de la campaña (§12.6). */
export async function listCampaignActivities(
  supabase: SupabaseClient<Database>,
  campaignId: string,
  filters: ActivityFilters = {},
): Promise<CampaignActivityListDto> {
  let query = supabase
    .from('campaign_activities')
    .select(CAMPAIGN_ACTIVITY_SELECT)
    .eq('campaign_id', campaignId);

  if (filters.status) query = query.eq('status', filters.status);

  const { data, error } = await query.order('starts_at', { ascending: true });

  if (error) throw mapPostgresError(error);
  return { items: ((data ?? []) as ActivityEmbedRow[]).map(toCampaignActivityDto) };
}

/* --------------------- Rangos y reglas de negocio --------------------- */

/** Columnas mínimas de la campaña que enmarca a una actividad (§12.6). */
export interface CampaignRange {
  id: string;
  status: CampaignStatus;
  starts_on: string;
  ends_on: string;
}

/** Rango y estado de la campaña; `null` si no existe (→ 404). */
export async function loadCampaignRange(
  supabase: SupabaseClient<Database>,
  id: string,
): Promise<CampaignRange | null> {
  const { data, error } = await supabase
    .from('corporate_campaigns')
    .select('id, status, starts_on, ends_on')
    .eq('id', id)
    .maybeSingle();

  if (error) throw mapPostgresError(error);
  return data;
}

/**
 * Exige que la actividad caiga dentro del rango de la campaña en
 * `America/Bogota` (spec 02 §12.6): es la misma regla del trigger
 * `validate_activity_dates` (§6.6), anticipada aquí para responder con
 * `fields` por campo y sin round-trip.
 */
export function assertWithinCampaignRange(
  campaign: CampaignRange,
  startsAt: string,
  endsAt: string,
): void {
  const startsOn = bogotaDate(new Date(startsAt));
  const endsOn = bogotaDate(new Date(endsAt));
  if (startsOn >= campaign.starts_on && endsOn <= campaign.ends_on) return;

  const message = `La actividad debe caer dentro del rango de la campaña (${campaign.starts_on} a ${campaign.ends_on})`;
  throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
    startsAt: [message],
    endsAt: [message],
  });
}

/* ------------------------- Parseo de filtros -------------------------- */

/**
 * Query string de `GET /api/admin/campaigns`: claves del contrato §12.1
 * (`q`, `status`, `corporateProfileId`, `from`, `to`, `page`, `perPage`).
 */
export function parseCampaignFilters(searchParams: URLSearchParams): CampaignFilters {
  const parsed = campaignFiltersSchema.safeParse({
    q: searchParams.get('q') ?? undefined,
    status: searchParams.get('status') ?? undefined,
    corporateProfileId: searchParams.get('corporateProfileId') ?? undefined,
    from: searchParams.get('from') ?? undefined,
    to: searchParams.get('to') ?? undefined,
    page: searchParams.get('page') ?? undefined,
    perPage: searchParams.get('perPage') ?? undefined,
  });
  return parsed.success ? parsed.data : campaignFiltersSchema.parse({});
}

/**
 * Query string de `/admin/campanas` para el SSR. Las claves llevan prefijo
 * `c` (`cq`, `cstatus`, `cpage`) porque el catálogo y el panel de
 * actividades comparten página: sin prefijo, los filtros del catálogo
 * pisarían los parámetros del panel y del fallback GET sin JS.
 */
export function parseCampaignPageFilters(searchParams: URLSearchParams): CampaignFilters {
  const parsed = campaignFiltersSchema.safeParse({
    q: searchParams.get('cq') ?? undefined,
    status: searchParams.get('cstatus') ?? undefined,
    corporateProfileId: searchParams.get('cclient') ?? undefined,
    from: searchParams.get('cfrom') ?? undefined,
    to: searchParams.get('cto') ?? undefined,
    page: searchParams.get('cpage') ?? undefined,
    perPage: searchParams.get('cperPage') ?? undefined,
  });
  return parsed.success ? parsed.data : campaignFiltersSchema.parse({});
}

/** Query string del listado de actividades; inválido → defaults. */
export function parseCampaignActivityFilters(
  searchParams: URLSearchParams,
): ActivityFilters {
  const parsed = campaignActivityFiltersSchema.safeParse({
    status: searchParams.get('status') ?? undefined,
  });
  return parsed.success ? parsed.data : campaignActivityFiltersSchema.parse({});
}
