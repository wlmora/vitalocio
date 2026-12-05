import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../lib/api';
import { adminRoute, mapPostgresError, requireUuid } from '../../../../lib/admin';
import {
  SERVICE_SELECT,
  toServiceDto,
} from '../../../../lib/admin-portfolio';
import type { Database } from '../../../../lib/database.types';
import { serviceUpdateSchema } from '../../../../lib/schemas';

export const prerender = false;

type ServicePatch = Database['public']['Tables']['services']['Update'];

/** Texto opcional ausente → omitir la columna; vacío → `null`. */
function textOrNull(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  return value === '' ? null : value;
}

/**
 * `PATCH /api/admin/services/[id]` — edición o archivado lógico
 * (`status: 'archived'`) (spec 02 §12.4). El trigger `validate_service_host`
 * valida que el aliado siga siendo `host_partner` activo.
 */
export const PATCH: APIRoute = adminRoute(
  async (context) => {
    const id = requireUuid(context.params.id, 'Servicio no encontrado');
    const input = serviceUpdateSchema.parse(await readJson(context.request));

    const patch: ServicePatch = {};
    if (input.slug !== undefined) patch.slug = input.slug;
    if (input.title !== undefined) patch.title = input.title;
    if (input.summary !== undefined) patch.summary = textOrNull(input.summary);
    if (input.description !== undefined) patch.description = textOrNull(input.description);
    if (input.kind !== undefined) patch.kind = input.kind;
    if (input.status !== undefined) patch.status = input.status;
    if (input.durationMinutes !== undefined) patch.duration_minutes = input.durationMinutes;
    if (input.capacity !== undefined) patch.capacity = input.capacity;
    if (input.priceCop !== undefined) patch.price_cop = input.priceCop;
    if (input.planEligible !== undefined) patch.plan_eligible = input.planEligible;
    if (input.hostProfileId !== undefined) patch.host_profile_id = input.hostProfileId;
    if (input.locationSpaceId !== undefined) patch.location_space_id = input.locationSpaceId;
    if (input.tags !== undefined) patch.tags = input.tags;

    if (Object.keys(patch).length === 0) {
      throw new ApiHttpError('validation_error', 'Nada que actualizar');
    }

    const { data, error } = await context.locals.supabase
      .from('services')
      .update(patch)
      .eq('id', id)
      .select(SERVICE_SELECT)
      .maybeSingle();

    if (error) throw mapPostgresError(error);
    if (!data) throw new ApiHttpError('not_found', 'Servicio no encontrado');

    return apiSuccess(toServiceDto(data));
  },
  { mutation: true },
);
