import type { APIRoute } from 'astro';
import { apiSuccess, readJson } from '../../../../lib/api';
import { adminRoute, mapPostgresError } from '../../../../lib/admin';
import {
  SERVICE_SELECT,
  listServices,
  parseServiceFilters,
  toServiceDto,
} from '../../../../lib/admin-portfolio';
import { serviceCreateSchema } from '../../../../lib/schemas';

export const prerender = false;

/**
 * `GET /api/admin/services` — catálogo filtrado (spec 02 §12.4).
 * Filtros: `q` (título/slug/resumen), `status`, `kind`, `page`, `perPage`.
 */
export const GET: APIRoute = adminRoute(async (context) => {
  const filters = parseServiceFilters(context.url.searchParams);
  const list = await listServices(context.locals.supabase, filters);
  return apiSuccess(list);
});

/**
 * `POST /api/admin/services` — crea un servicio/programa (spec 02 §12.4).
 * El estado por defecto es `draft`; el alias (`slug`) es único.
 */
export const POST: APIRoute = adminRoute(
  async (context) => {
    const input = serviceCreateSchema.parse(await readJson(context.request));

    const { data, error } = await context.locals.supabase
      .from('services')
      .insert({
        slug: input.slug,
        title: input.title,
        summary: input.summary ?? null,
        description: input.description ?? null,
        kind: input.kind,
        status: input.status,
        duration_minutes: input.durationMinutes ?? null,
        capacity: input.capacity ?? null,
        price_cop: input.priceCop,
        plan_eligible: input.planEligible,
        host_profile_id: input.hostProfileId ?? null,
        location_space_id: input.locationSpaceId ?? null,
        tags: input.tags,
      })
      .select(SERVICE_SELECT)
      .single();

    if (error) throw mapPostgresError(error);
    return apiSuccess(toServiceDto(data), { status: 201 });
  },
  { mutation: true },
);
