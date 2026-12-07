import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../lib/api';
import { adminRoute, mapPostgresError, requireUuid } from '../../../../lib/admin';
import {
  CAMPAIGN_ACTIVITY_SELECT,
  assertWithinCampaignRange,
  loadCampaignRange,
  toCampaignActivityDto,
} from '../../../../lib/admin-campaigns';
import type { Database } from '../../../../lib/database.types';
import { campaignActivityUpdateSchema } from '../../../../lib/schemas';

export const prerender = false;

type ActivityPatch = Database['public']['Tables']['campaign_activities']['Update'];

interface CurrentActivityRow {
  id: string;
  campaign_id: string;
  status: Database['public']['Enums']['activity_status'];
  starts_at: string;
  ends_at: string;
}

/** Texto opcional ausente → omitir la columna; vacío → `null`. */
function textOrNull(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  return value === '' ? null : value;
}

/**
 * `PATCH /api/admin/campaign-activities/[id]` — reprograma, completa o
 * cancela una actividad de campaña (spec 02 §12.6).
 *
 * - Transiciones: `scheduled → completed | cancelled` y
 *   `cancelled → scheduled`; `completed` es terminal.
 * - El rango fusionado se valida contra la campaña en `America/Bogota`
 *   (misma regla que el trigger `validate_activity_dates`).
 * - Debe conservar espacio o ubicación (`campaign_activities_location_check`).
 * - El solape de espacio lo revalida la base → `space_time_conflict`.
 *
 * Desviación documentada de la spec §12.6: la ruta pedida es
 * `/api/admin/campaign-activities/[id]` (la spec escribe
 * `/api/admin/activities/[id]`), para no colisionar con un futuro
 * `/api/admin/activities` de la agenda (§12.7).
 */
export const PATCH: APIRoute = adminRoute(
  async (context) => {
    const id = requireUuid(context.params.id, 'Actividad no encontrada');
    const input = campaignActivityUpdateSchema.parse(await readJson(context.request));

    if (Object.keys(input).length === 0) {
      throw new ApiHttpError('validation_error', 'Nada que actualizar');
    }

    const { data: current, error: findError } = await context.locals.supabase
      .from('campaign_activities')
      .select('id, campaign_id, status, starts_at, ends_at')
      .eq('id', id)
      .maybeSingle();

    if (findError) throw mapPostgresError(findError);
    if (!current) throw new ApiHttpError('not_found', 'Actividad no encontrada');

    const activity = current as CurrentActivityRow;

    // `completed` es terminal y `cancelled` solo puede reprogramarse.
    if (activity.status === 'completed') {
      throw new ApiHttpError(
        'invalid_transition',
        'Una actividad completada ya no admite cambios',
      );
    }

    const nextStatus = input.status ?? activity.status;
    if (nextStatus !== activity.status) {
      const allowed =
        (activity.status === 'scheduled' &&
          (nextStatus === 'completed' || nextStatus === 'cancelled')) ||
        (activity.status === 'cancelled' && nextStatus === 'scheduled');
      if (!allowed) {
        throw new ApiHttpError(
          'invalid_transition',
          'Ese cambio de estado no está permitido en la actividad',
        );
      }
    }

    const startsAt = input.startsAt ?? activity.starts_at;
    const endsAt = input.endsAt ?? activity.ends_at;
    if (new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
        endsAt: ['La hora de fin debe ser posterior al inicio'],
      });
    }

    const campaign = await loadCampaignRange(context.locals.supabase, activity.campaign_id);
    if (!campaign) throw new ApiHttpError('not_found', 'Campaña no encontrada');

    if (campaign.status === 'cancelled' && nextStatus === 'scheduled' && activity.status !== 'scheduled') {
      throw new ApiHttpError(
        'conflict',
        'La campaña está cancelada: no admite actividades programadas',
      );
    }

    assertWithinCampaignRange(campaign, startsAt, endsAt);

    const patch: ActivityPatch = {};
    if (input.title !== undefined) patch.title = input.title;
    if (input.description !== undefined) patch.description = textOrNull(input.description);
    if (input.serviceId !== undefined) patch.service_id = input.serviceId;
    if (input.spaceId !== undefined) patch.space_id = input.spaceId;
    if (input.locationText !== undefined) patch.location_text = textOrNull(input.locationText);
    if (input.startsAt !== undefined) patch.starts_at = input.startsAt;
    if (input.endsAt !== undefined) patch.ends_at = input.endsAt;
    if (input.capacity !== undefined) patch.capacity = input.capacity;
    if (input.status !== undefined) patch.status = input.status;

    const { data, error } = await context.locals.supabase
      .from('campaign_activities')
      .update(patch)
      .eq('id', id)
      .select(CAMPAIGN_ACTIVITY_SELECT)
      .maybeSingle();

    if (error) throw mapPostgresError(error);
    if (!data) throw new ApiHttpError('not_found', 'Actividad no encontrada');

    return apiSuccess(toCampaignActivityDto(data));
  },
  { mutation: true },
);
