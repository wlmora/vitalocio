import type { APIRoute } from 'astro';
import { apiSuccess, readJson } from '../../../../lib/api';
import { adminRoute, mapPostgresError } from '../../../../lib/admin';
import {
  PLAN_SELECT,
  listPlans,
  parsePlanFilters,
  toPlanDto,
} from '../../../../lib/admin-plans';
import { planCreateSchema } from '../../../../lib/schemas';

export const prerender = false;

/**
 * `GET /api/admin/plans` — catálogo de paquetes (spec 02 §12.5).
 * Filtros: `q` (nombre/descripción), `scope`, `isActive`, `page`, `perPage`.
 */
export const GET: APIRoute = adminRoute(async (context) => {
  const filters = parsePlanFilters(context.url.searchParams);
  const list = await listPlans(context.locals.supabase, filters);
  return apiSuccess(list);
});

/**
 * `POST /api/admin/plans` — crea un paquete individual o grupal
 * (spec 02 §12.5). La consistencia `scope` ↔ `maxMembers` la exige
 * `planCreateSchema` (CHECK `plans_scope_members_check`, §5.7).
 */
export const POST: APIRoute = adminRoute(
  async (context) => {
    const input = planCreateSchema.parse(await readJson(context.request));

    const { data, error } = await context.locals.supabase
      .from('plans')
      .insert({
        name: input.name,
        description: input.description ?? null,
        scope: input.scope,
        sessions_included: input.sessionsIncluded,
        validity_days: input.validityDays,
        price_cop: input.priceCop,
        service_id: input.serviceId ?? null,
        max_members: input.maxMembers,
        is_active: input.isActive,
      })
      .select(PLAN_SELECT)
      .single();

    if (error) throw mapPostgresError(error);
    return apiSuccess(toPlanDto(data), { status: 201 });
  },
  { mutation: true },
);
