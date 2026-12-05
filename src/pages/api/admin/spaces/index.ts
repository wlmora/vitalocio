import type { APIRoute } from 'astro';
import { apiSuccess, readJson } from '../../../../lib/api';
import { adminRoute, mapPostgresError } from '../../../../lib/admin';
import {
  SPACE_SELECT,
  listSpaces,
  parseSpaceFilters,
  toSpaceDto,
} from '../../../../lib/admin-portfolio';
import { spaceCreateSchema } from '../../../../lib/schemas';

export const prerender = false;

/**
 * `GET /api/admin/spaces` — espacios paginados/filtrados (spec 02 §12.4).
 * Filtros: `q` (nombre/slug), `kind`, `status`, `page`, `perPage`.
 */
export const GET: APIRoute = adminRoute(async (context) => {
  const filters = parseSpaceFilters(context.url.searchParams);
  const list = await listSpaces(context.locals.supabase, filters);
  return apiSuccess(list);
});

/** `POST /api/admin/spaces` — crea un espacio (spec 02 §12.4). */
export const POST: APIRoute = adminRoute(
  async (context) => {
    const input = spaceCreateSchema.parse(await readJson(context.request));

    const { data, error } = await context.locals.supabase
      .from('spaces')
      .insert({
        slug: input.slug,
        name: input.name,
        kind: input.kind,
        status: input.status,
        description: input.description ?? null,
        capacity: input.capacity ?? null,
        price_per_hour_cop: input.pricePerHourCop ?? null,
        price_per_day_cop: input.pricePerDayCop ?? null,
        min_booking_minutes: input.minBookingMinutes,
        amenities: input.amenities,
        is_public: input.isPublic,
      })
      .select(SPACE_SELECT)
      .single();

    if (error) throw mapPostgresError(error);
    return apiSuccess(toSpaceDto(data), { status: 201 });
  },
  { mutation: true },
);
