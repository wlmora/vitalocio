import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../lib/api';
import { adminRoute, mapPostgresError, requireUuid } from '../../../../lib/admin';
import {
  CAMPAIGN_SELECT,
  countCampaignActivities,
  toCampaignDto,
} from '../../../../lib/admin-campaigns';
import { bogotaDate } from '../../../../lib/datetime';
import type { Database } from '../../../../lib/database.types';
import { campaignUpdateSchema } from '../../../../lib/schemas';

export const prerender = false;

type CampaignPatch = Database['public']['Tables']['corporate_campaigns']['Update'];

interface ScheduledRangeRow {
  starts_at: string;
  ends_at: string;
}

/** Texto opcional ausente → omitir la columna; vacío → `null`. */
function textOrNull(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  return value === '' ? null : value;
}

/**
 * `PATCH /api/admin/campaigns/[id]` — edita estado, fechas, presupuesto,
 * espacio o representante (spec 02 §12.6).
 *
 * - El rango fusionado (`starts_on`/`ends_on`) se valida antes de tocar la
 *   base y **no puede excluir actividades programadas**: la base solo
 *   valida el rango al escribir la actividad, no al mover la campaña.
 * - Que el nuevo titular sea `corporate_client` lo revalida el trigger
 *   `validate_campaign_owner` → `campaign_owner_invalid`.
 */
export const PATCH: APIRoute = adminRoute(
  async (context) => {
    const id = requireUuid(context.params.id, 'Campaña no encontrada');
    const input = campaignUpdateSchema.parse(await readJson(context.request));

    if (Object.keys(input).length === 0) {
      throw new ApiHttpError('validation_error', 'Nada que actualizar');
    }

    const { data: current, error: fetchError } = await context.locals.supabase
      .from('corporate_campaigns')
      .select('id, starts_on, ends_on')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) throw mapPostgresError(fetchError);
    if (!current) throw new ApiHttpError('not_found', 'Campaña no encontrada');

    const nextStarts = input.startsOn ?? current.starts_on;
    const nextEnds = input.endsOn ?? current.ends_on;

    if (nextEnds < nextStarts) {
      throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
        endsOn: ['La campaña no puede terminar antes de iniciar'],
      });
    }

    if (nextStarts !== current.starts_on || nextEnds !== current.ends_on) {
      const { data: activities, error: rangeError } = await context.locals.supabase
        .from('campaign_activities')
        .select('starts_at, ends_at')
        .eq('campaign_id', id)
        .eq('status', 'scheduled');

      if (rangeError) throw mapPostgresError(rangeError);

      const rows: ScheduledRangeRow[] = activities ?? [];
      const outside = rows.some((row) => {
        const startsOn = bogotaDate(new Date(row.starts_at));
        const endsOn = bogotaDate(new Date(row.ends_at));
        return startsOn < nextStarts || endsOn > nextEnds;
      });

      if (outside) {
        throw new ApiHttpError(
          'validation_error',
          'Revisa los datos enviados',
          {
            startsOn: ['El rango no puede excluir actividades ya programadas'],
            endsOn: ['El rango no puede excluir actividades ya programadas'],
          },
        );
      }
    }

    const patch: CampaignPatch = {};
    if (input.corporateProfileId !== undefined) {
      patch.corporate_profile_id = input.corporateProfileId;
    }
    if (input.name !== undefined) patch.name = input.name;
    if (input.description !== undefined) patch.description = textOrNull(input.description);
    if (input.status !== undefined) patch.status = input.status;
    if (input.startsOn !== undefined) patch.starts_on = input.startsOn;
    if (input.endsOn !== undefined) patch.ends_on = input.endsOn;
    if (input.budgetCop !== undefined) patch.budget_cop = input.budgetCop;
    if (input.spaceId !== undefined) patch.space_id = input.spaceId;

    const { data, error } = await context.locals.supabase
      .from('corporate_campaigns')
      .update(patch)
      .eq('id', id)
      .select(CAMPAIGN_SELECT)
      .maybeSingle();

    if (error) throw mapPostgresError(error);
    if (!data) throw new ApiHttpError('not_found', 'Campaña no encontrada');

    const counts = await countCampaignActivities(context.locals.supabase, [id]);
    return apiSuccess(toCampaignDto(data, counts.get(id) ?? 0));
  },
  { mutation: true },
);
