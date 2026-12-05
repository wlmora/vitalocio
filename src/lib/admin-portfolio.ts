import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { mapPostgresError, sanitizeSearchTerm } from './admin';
import type {
  ServiceListDto,
  ServiceDto,
  ServiceSessionDto,
  SpaceDto,
  SpaceListDto,
} from './admin-contract';
import type { Database } from './database.types';
import { serviceFiltersSchema, spaceFiltersSchema } from './schemas';

/**
 * Selects, mappers y listados del módulo portafolio/espacios
 * (spec 02 §12.4), compartidos entre los endpoints `GET` y el SSR de
 * `/admin/portafolio` y `/admin/espacios`.
 *
 * Ojo con los `select` de supabase-js: deben ser **literales únicos**;
 * concatenar con `+` pierde el tipo literal y el parser de tipos cae a
 * `GenericStringError` (verificado en 1B.5).
 */

type ServiceRow = Database['public']['Tables']['services']['Row'];
type SessionRow = Database['public']['Tables']['service_sessions']['Row'];
type SpaceRow = Database['public']['Tables']['spaces']['Row'];

type ServiceFilters = z.infer<typeof serviceFiltersSchema>;
type SpaceFilters = z.infer<typeof spaceFiltersSchema>;

/** Embebido to-one: supabase lo tipa como objeto; se tolera array. */
type NameEmbed =
  | { first_name: string; last_name: string }
  | { first_name: string; last_name: string }[]
  | null;
type SpaceEmbed = { name: string } | { name: string }[] | null;

type ServiceEmbedRow = ServiceRow & { host: NameEmbed; location_space: SpaceEmbed };
type SessionEmbedRow = SessionRow & { space: SpaceEmbed };

/** Columnas de `toServiceDto()` + los dos embebidos (literal único). */
export const SERVICE_SELECT =
  'id, slug, title, summary, description, kind, status, duration_minutes, capacity, price_cop, plan_eligible, host_profile_id, location_space_id, tags, created_at, updated_at, host:profiles!services_host_profile_id_fkey(first_name, last_name), location_space:spaces!services_location_space_id_fkey(name)';

/** Columnas de `toSessionDto()` + espacio embebido (literal único). */
export const SESSION_SELECT =
  'id, service_id, starts_at, ends_at, capacity_override, space_id, status, notes, created_at, updated_at, space:spaces!service_sessions_space_id_fkey(name)';

/** Columnas de `toSpaceDto()` (sin embebidos). */
export const SPACE_SELECT =
  'id, slug, name, kind, status, description, capacity, price_per_hour_cop, price_per_day_cop, min_booking_minutes, amenities, is_public, created_at, updated_at';

/* ------------------------- Mappers fila → DTO ------------------------- */

function firstNameOf(value: NameEmbed): string | null {
  const entry = Array.isArray(value) ? value[0] : value;
  if (!entry) return null;
  return `${entry.first_name} ${entry.last_name}`.trim();
}

function spaceNameOf(value: SpaceEmbed): string | null {
  const entry = Array.isArray(value) ? value[0] : value;
  return entry ? entry.name : null;
}

export function toServiceDto(row: ServiceEmbedRow): ServiceDto {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    description: row.description,
    kind: row.kind,
    status: row.status,
    durationMinutes: row.duration_minutes,
    capacity: row.capacity,
    priceCop: row.price_cop,
    planEligible: row.plan_eligible,
    hostProfileId: row.host_profile_id,
    hostName: firstNameOf(row.host),
    locationSpaceId: row.location_space_id,
    spaceName: spaceNameOf(row.location_space),
    tags: row.tags,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toSessionDto(row: SessionEmbedRow): ServiceSessionDto {
  return {
    id: row.id,
    serviceId: row.service_id,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    capacityOverride: row.capacity_override,
    spaceId: row.space_id,
    spaceName: spaceNameOf(row.space),
    status: row.status,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toSpaceDto(row: SpaceRow): SpaceDto {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    kind: row.kind,
    status: row.status,
    description: row.description,
    capacity: row.capacity,
    pricePerHourCop: row.price_per_hour_cop,
    pricePerDayCop: row.price_per_day_cop,
    minBookingMinutes: row.min_booking_minutes,
    amenities: row.amenities,
    isPublic: row.is_public,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/* ------------------------------ Listados ------------------------------ */

/** `GET /api/admin/services`: catálogo paginado/filtrado (spec §12.4). */
export async function listServices(
  supabase: SupabaseClient<Database>,
  filters: ServiceFilters,
): Promise<ServiceListDto> {
  let query = supabase.from('services').select(SERVICE_SELECT, { count: 'exact' });

  const term = sanitizeSearchTerm(filters.q ?? '');
  if (term.length > 0) {
    query = query.or(`title.ilike.%${term}%,slug.ilike.%${term}%,summary.ilike.%${term}%`);
  }
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.kind) query = query.eq('kind', filters.kind);

  const from = (filters.page - 1) * filters.perPage;
  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .range(from, from + filters.perPage - 1);

  if (error) throw mapPostgresError(error);

  return {
    items: (data ?? []).map(toServiceDto),
    page: filters.page,
    perPage: filters.perPage,
    total: count ?? 0,
  };
}

/** `GET /api/admin/spaces`: espacios paginados/filtrados (spec §12.4). */
export async function listSpaces(
  supabase: SupabaseClient<Database>,
  filters: SpaceFilters,
): Promise<SpaceListDto> {
  let query = supabase.from('spaces').select(SPACE_SELECT, { count: 'exact' });

  const term = sanitizeSearchTerm(filters.q ?? '');
  if (term.length > 0) {
    query = query.or(`name.ilike.%${term}%,slug.ilike.%${term}%`);
  }
  if (filters.kind) query = query.eq('kind', filters.kind);
  if (filters.status) query = query.eq('status', filters.status);

  const from = (filters.page - 1) * filters.perPage;
  const { data, error, count } = await query
    .order('name', { ascending: true })
    .range(from, from + filters.perPage - 1);

  if (error) throw mapPostgresError(error);

  return {
    items: (data ?? []).map(toSpaceDto),
    page: filters.page,
    perPage: filters.perPage,
    total: count ?? 0,
  };
}

/* ------------------------- Parseo de filtros -------------------------- */

/** Parsea el query string del catálogo; inválido → defaults (SSR). */
export function parseServiceFilters(searchParams: URLSearchParams): ServiceFilters {
  const parsed = serviceFiltersSchema.safeParse({
    q: searchParams.get('q') ?? undefined,
    status: searchParams.get('status') ?? undefined,
    kind: searchParams.get('kind') ?? undefined,
    page: searchParams.get('page') ?? undefined,
    perPage: searchParams.get('perPage') ?? undefined,
  });
  return parsed.success ? parsed.data : serviceFiltersSchema.parse({});
}

/** Parsea el query string de espacios; inválido → defaults (SSR). */
export function parseSpaceFilters(searchParams: URLSearchParams): SpaceFilters {
  const parsed = spaceFiltersSchema.safeParse({
    q: searchParams.get('q') ?? undefined,
    kind: searchParams.get('kind') ?? undefined,
    status: searchParams.get('status') ?? undefined,
    page: searchParams.get('page') ?? undefined,
    perPage: searchParams.get('perPage') ?? undefined,
  });
  return parsed.success ? parsed.data : spaceFiltersSchema.parse({});
}
