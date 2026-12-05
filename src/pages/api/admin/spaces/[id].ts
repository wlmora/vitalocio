import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../lib/api';
import { adminRoute, mapPostgresError, requireUuid } from '../../../../lib/admin';
import { SPACE_SELECT, toSpaceDto } from '../../../../lib/admin-portfolio';
import type { Database } from '../../../../lib/database.types';
import { spaceUpdateSchema } from '../../../../lib/schemas';

export const prerender = false;

type SpacePatch = Database['public']['Tables']['spaces']['Update'];

/** Texto opcional ausente → omitir la columna; vacío → `null`. */
function textOrNull(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  return value === '' ? null : value;
}

/**
 * `PATCH /api/admin/spaces/[id]` — edita datos, tarifas o estado
 * (`available` ↔ `maintenance`/`inactive`) (spec 02 §12.4).
 * Las sesiones/reservas existentes no se tocan: el estado solo afecta a
 * nuevas asignaciones y a la UI.
 */
export const PATCH: APIRoute = adminRoute(
  async (context) => {
    const id = requireUuid(context.params.id, 'Espacio no encontrado');
    const input = spaceUpdateSchema.parse(await readJson(context.request));

    const patch: SpacePatch = {};
    if (input.slug !== undefined) patch.slug = input.slug;
    if (input.name !== undefined) patch.name = input.name;
    if (input.kind !== undefined) patch.kind = input.kind;
    if (input.status !== undefined) patch.status = input.status;
    if (input.description !== undefined) patch.description = textOrNull(input.description);
    if (input.capacity !== undefined) patch.capacity = input.capacity;
    if (input.pricePerHourCop !== undefined) patch.price_per_hour_cop = input.pricePerHourCop;
    if (input.pricePerDayCop !== undefined) patch.price_per_day_cop = input.pricePerDayCop;
    if (input.minBookingMinutes !== undefined) patch.min_booking_minutes = input.minBookingMinutes;
    if (input.amenities !== undefined) patch.amenities = input.amenities;
    if (input.isPublic !== undefined) patch.is_public = input.isPublic;

    if (Object.keys(patch).length === 0) {
      throw new ApiHttpError('validation_error', 'Nada que actualizar');
    }

    const { data, error } = await context.locals.supabase
      .from('spaces')
      .update(patch)
      .eq('id', id)
      .select(SPACE_SELECT)
      .maybeSingle();

    if (error) throw mapPostgresError(error);
    if (!data) throw new ApiHttpError('not_found', 'Espacio no encontrado');

    return apiSuccess(toSpaceDto(data));
  },
  { mutation: true },
);
