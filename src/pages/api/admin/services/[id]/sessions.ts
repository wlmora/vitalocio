import type { APIRoute } from 'astro';
import { apiSuccess, readJson } from '../../../../../lib/api';
import { adminRoute, mapPostgresError, requireUuid } from '../../../../../lib/admin';
import {
  SESSION_SELECT,
  toSessionDto,
} from '../../../../../lib/admin-portfolio';
import { serviceSessionCreateSchema } from '../../../../../lib/schemas';

export const prerender = false;

/**
 * `GET /api/admin/services/[id]/sessions` — sesiones del servicio
 * ordenadas por `starts_at` (spec 02 §12.4).
 */
export const GET: APIRoute = adminRoute(async (context) => {
  const serviceId = requireUuid(context.params.id, 'Servicio no encontrado');

  const { data, error } = await context.locals.supabase
    .from('service_sessions')
    .select(SESSION_SELECT)
    .eq('service_id', serviceId)
    .order('starts_at', { ascending: true });

  if (error) throw mapPostgresError(error);
  return apiSuccess({ items: (data ?? []).map(toSessionDto) });
});

/**
 * `POST /api/admin/services/[id]/sessions` — programa una sesión
 * (spec 02 §12.4). El solape con otras sesiones/actividades/reservas del
 * mismo espacio lo garantiza la base (`assert_space_free` + constraint
 * EXCLUDE, §6.7) y se traduce a `space_time_conflict`.
 */
export const POST: APIRoute = adminRoute(
  async (context) => {
    const serviceId = requireUuid(context.params.id, 'Servicio no encontrado');
    const input = serviceSessionCreateSchema.parse(await readJson(context.request));

    const { data, error } = await context.locals.supabase
      .from('service_sessions')
      .insert({
        service_id: serviceId,
        starts_at: input.startsAt,
        ends_at: input.endsAt,
        capacity_override: input.capacityOverride ?? null,
        space_id: input.spaceId ?? null,
        notes: input.notes ?? null,
        // `status` queda en el default 'scheduled' de la tabla.
      })
      .select(SESSION_SELECT)
      .single();

    if (error) throw mapPostgresError(error);
    return apiSuccess(toSessionDto(data), { status: 201 });
  },
  { mutation: true },
);
