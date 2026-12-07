import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../../lib/api';
import { adminRoute, mapPostgresError, requireUuid } from '../../../../../lib/admin';
import {
  CAMPAIGN_ACTIVITY_SELECT,
  assertWithinCampaignRange,
  listCampaignActivities,
  loadCampaignRange,
  parseCampaignActivityFilters,
  toCampaignActivityDto,
} from '../../../../../lib/admin-campaigns';
import { campaignActivityCreateSchema } from '../../../../../lib/schemas';

export const prerender = false;

/**
 * `GET /api/admin/campaigns/[id]/activities` — actividades de la campaña
 * ordenadas por inicio, con filtro opcional de estado para el historial
 * (spec 02 §12.6).
 */
export const GET: APIRoute = adminRoute(async (context) => {
  const campaignId = requireUuid(context.params.id, 'Campaña no encontrada');

  const campaign = await loadCampaignRange(context.locals.supabase, campaignId);
  if (!campaign) throw new ApiHttpError('not_found', 'Campaña no encontrada');

  const filters = parseCampaignActivityFilters(context.url.searchParams);
  return apiSuccess(await listCampaignActivities(context.locals.supabase, campaignId, filters));
});

/**
 * `POST /api/admin/campaigns/[id]/activities` — programa una actividad
 * extramural o en sede dentro de la campaña (spec 02 §12.6).
 *
 * - No se programan actividades en una campaña `cancelled`.
 * - El rango se valida contra la campaña en `America/Bogota`.
 * - El solape con otras ocupaciones del espacio lo revalida la base
 *   (`assert_space_free` + constraint EXCLUDE, §6.7) → `space_time_conflict`.
 */
export const POST: APIRoute = adminRoute(
  async (context) => {
    const campaignId = requireUuid(context.params.id, 'Campaña no encontrada');
    const input = campaignActivityCreateSchema.parse(await readJson(context.request));

    const campaign = await loadCampaignRange(context.locals.supabase, campaignId);
    if (!campaign) throw new ApiHttpError('not_found', 'Campaña no encontrada');

    if (campaign.status === 'cancelled') {
      throw new ApiHttpError(
        'conflict',
        'La campaña está cancelada: no admite nuevas actividades',
      );
    }

    assertWithinCampaignRange(campaign, input.startsAt, input.endsAt);

    const { data, error } = await context.locals.supabase
      .from('campaign_activities')
      .insert({
        campaign_id: campaignId,
        title: input.title,
        description: input.description ?? null,
        service_id: input.serviceId ?? null,
        space_id: input.spaceId ?? null,
        location_text: input.locationText ?? null,
        starts_at: input.startsAt,
        ends_at: input.endsAt,
        capacity: input.capacity ?? null,
        status: input.status,
      })
      .select(CAMPAIGN_ACTIVITY_SELECT)
      .single();

    if (error) throw mapPostgresError(error);
    return apiSuccess(toCampaignActivityDto(data), { status: 201 });
  },
  { mutation: true },
);
