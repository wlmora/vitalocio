import type { APIRoute } from 'astro';
import { apiSuccess, readJson } from '../../../../lib/api';
import { adminRoute, mapPostgresError } from '../../../../lib/admin';
import {
  CAMPAIGN_SELECT,
  listCampaigns,
  parseCampaignFilters,
  toCampaignDto,
} from '../../../../lib/admin-campaigns';
import { campaignCreateSchema } from '../../../../lib/schemas';

export const prerender = false;

/**
 * `GET /api/admin/campaigns` — catálogo paginado por estado, representante
 * y fechas (spec 02 §12.6).
 */
export const GET: APIRoute = adminRoute(async (context) => {
  const filters = parseCampaignFilters(context.url.searchParams);
  return apiSuccess(await listCampaigns(context.locals.supabase, filters));
});

/**
 * `POST /api/admin/campaigns` — crea una campaña empresarial (§12.6).
 *
 * Que el titular tenga la categoría `corporate_client` lo garantiza el
 * trigger `validate_campaign_owner` (§6.6) → `campaign_owner_invalid`.
 */
export const POST: APIRoute = adminRoute(
  async (context) => {
    const input = campaignCreateSchema.parse(await readJson(context.request));

    const { data, error } = await context.locals.supabase
      .from('corporate_campaigns')
      .insert({
        corporate_profile_id: input.corporateProfileId,
        name: input.name,
        description: input.description ?? null,
        status: input.status,
        starts_on: input.startsOn,
        ends_on: input.endsOn,
        budget_cop: input.budgetCop ?? null,
        space_id: input.spaceId ?? null,
      })
      .select(CAMPAIGN_SELECT)
      .single();

    if (error) throw mapPostgresError(error);
    return apiSuccess(toCampaignDto(data), { status: 201 });
  },
  { mutation: true },
);
