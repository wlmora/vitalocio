import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../lib/api';
import { adminRoute, mapPostgresError, requireUuid } from '../../../../lib/admin';
import { PLAN_SELECT, toPlanDto } from '../../../../lib/admin-plans';
import type { Database } from '../../../../lib/database.types';
import { planScopeMembersError, planUpdateSchema } from '../../../../lib/schemas';

export const prerender = false;

type PlanPatch = Database['public']['Tables']['plans']['Update'];

/** Texto opcional ausente → omitir la columna; vacío → `null`. */
function textOrNull(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  return value === '' ? null : value;
}

/**
 * `PATCH /api/admin/plans/[id]` — edición o activación/desactivación
 * (`isActive`) de un paquete del catálogo (spec 02 §12.5).
 *
 * El par `scope`/`maxMembers` se valida sobre los **valores fusionados**
 * con la fila vigente (los cambios parciales pueden romper el CHECK
 * `plans_scope_members_check` aunque cada campo por sí solo sea válido).
 * Desactivar no afecta las asignaciones ya hechas: `admin_assign_plan` solo
 * exige `is_active` al crear (§9.1).
 */
export const PATCH: APIRoute = adminRoute(
  async (context) => {
    const id = requireUuid(context.params.id, 'Paquete no encontrado');
    const input = planUpdateSchema.parse(await readJson(context.request));

    const { data: current, error: findError } = await context.locals.supabase
      .from('plans')
      .select('id, scope, max_members')
      .eq('id', id)
      .maybeSingle();

    if (findError) throw mapPostgresError(findError);
    if (!current) throw new ApiHttpError('not_found', 'Paquete no encontrado');

    const scope = input.scope ?? current.scope;
    const maxMembers = input.maxMembers ?? current.max_members;
    const membersError = planScopeMembersError(scope, maxMembers);
    if (membersError !== null) {
      throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
        maxMembers: [membersError],
      });
    }

    const patch: PlanPatch = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.description !== undefined) patch.description = textOrNull(input.description);
    if (input.scope !== undefined) patch.scope = input.scope;
    if (input.sessionsIncluded !== undefined) patch.sessions_included = input.sessionsIncluded;
    if (input.validityDays !== undefined) patch.validity_days = input.validityDays;
    if (input.priceCop !== undefined) patch.price_cop = input.priceCop;
    if (input.serviceId !== undefined) patch.service_id = input.serviceId;
    if (input.maxMembers !== undefined) patch.max_members = input.maxMembers;
    if (input.isActive !== undefined) patch.is_active = input.isActive;

    if (Object.keys(patch).length === 0) {
      throw new ApiHttpError('validation_error', 'Nada que actualizar');
    }

    const { data, error } = await context.locals.supabase
      .from('plans')
      .update(patch)
      .eq('id', id)
      .select(PLAN_SELECT)
      .maybeSingle();

    if (error) throw mapPostgresError(error);
    if (!data) throw new ApiHttpError('not_found', 'Paquete no encontrado');

    return apiSuccess(toPlanDto(data));
  },
  { mutation: true },
);
