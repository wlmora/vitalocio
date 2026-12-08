import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../lib/api';
import { adminRoute, mapPostgresError } from '../../../../lib/admin';
import {
  listPlanAssignments,
  loadPlanAssignment,
  parsePlanAssignmentFilters,
} from '../../../../lib/admin-plans';
import { planAssignmentCreateSchema } from '../../../../lib/schemas';

export const prerender = false;

/**
 * `GET /api/admin/plan-assignments` — asignaciones con saldo y estado
 * efectivo desde `v_user_plan_usage` (spec 02 §12.5). Filtros: `q`
 * (titular/plan), `status`, `scope`, `effective`, `alert`
 * (`expiring`|`low`), `memberId` (paquetes donde ese perfil es
 * beneficiario, con saldo) y paginación.
 */
export const GET: APIRoute = adminRoute(async (context) => {
  const filters = parsePlanAssignmentFilters(context.url.searchParams);
  const list = await listPlanAssignments(context.locals.supabase, filters);
  return apiSuccess(list);
});

/**
 * `POST /api/admin/plan-assignments` — crea el paquete y vincula a sus
 * beneficiarios en **una sola transacción** con la RPC `admin_assign_plan`
 * (spec 02 §9.1, §12.5).
 *
 * Antes de invocar la RPC se validan en servidor las reglas del §12.5 que
 * la base no cubre: `individual` exactamente 1 beneficiario, `group` entre
 * 2 y `plans.max_members`, sin repetir beneficiarios y sin dejar el paquete
 * vacío cuando el titular no es `member`. Las reglas de categoría de
 * `user_plan_members` las aplica el trigger `enforce_plan_scope` (§6.6) en
 * la misma transacción y `mapPostgresError` las traduce.
 *
 * **Superset sobre §12.5:** `sessionsIncluded` ajusta la bolsa de sesiones
 * a la medida (el RPC toma la del plan). Como el RPC no lo acepta, el
 * override es una segunda escritura; si falla, se reviene la asignación
 * recién creada para no dejar un paquete a medias.
 */
export const POST: APIRoute = adminRoute(
  async (context) => {
    const input = planAssignmentCreateSchema.parse(await readJson(context.request));
    const supabase = context.locals.supabase;

    const { data: plan, error: planError } = await supabase
      .from('plans')
      .select('id, scope, max_members, is_active')
      .eq('id', input.planId)
      .maybeSingle();

    if (planError) throw mapPostgresError(planError);
    if (!plan) throw new ApiHttpError('not_found', 'Paquete no encontrado');
    if (!plan.is_active) {
      throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
        planId: ['El paquete está desactivado; actívalo antes de asignarlo'],
      });
    }

    // Beneficiarios efectivos: sin lista, el RPC usa al titular si es `member`.
    let memberIds = [...new Set(input.memberIds)];
    if (memberIds.length === 0) {
      const { data: holder, error: holderError } = await supabase
        .from('profiles')
        .select('id, categories')
        .eq('id', input.holderProfileId)
        .maybeSingle();

      if (holderError) throw mapPostgresError(holderError);
      if (!holder) {
        throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
          holderProfileId: ['El titular indicado no existe'],
        });
      }
      memberIds = holder.categories.includes('member') ? [holder.id] : [];
    }

    if (memberIds.length === 0) {
      throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
        memberIds: ['Indica los beneficiarios: el titular no es beneficiario'],
      });
    }

    if (plan.scope === 'individual' && memberIds.length !== 1) {
      throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
        memberIds: ['Un plan individual incluye a una sola persona'],
      });
    }

    if (plan.scope === 'group') {
      if (memberIds.length < 2) {
        throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
          memberIds: ['Un plan grupal requiere al menos dos beneficiarios'],
        });
      }
      if (memberIds.length > plan.max_members) {
        throw new ApiHttpError(
          'plan_max_members_exceeded',
          `El plan grupal admite hasta ${plan.max_members} beneficiarios`,
        );
      }
    }

    const { data: assignmentId, error } = await supabase.rpc('admin_assign_plan', {
      p_plan_id: input.planId,
      p_holder_profile_id: input.holderProfileId,
      p_member_ids: memberIds,
      p_starts_on: input.startsOn,
      p_expires_on: input.expiresOn ?? null,
      p_price_cop: input.priceCop ?? null,
      p_notes: input.notes ?? null,
    });

    if (error) throw mapPostgresError(error);
    if (typeof assignmentId !== 'string') {
      throw new ApiHttpError('internal_error', 'No pudimos crear la asignación del paquete');
    }

    if (input.sessionsIncluded !== undefined && input.sessionsIncluded !== null) {
      const { error: overrideError } = await supabase
        .from('user_plans')
        .update({ sessions_included: input.sessionsIncluded })
        .eq('id', assignmentId)
        .select('id');

      if (overrideError) {
        // Rollback manual: la RPC ya confirmó y no expone deshacer.
        await supabase.from('user_plans').delete().eq('id', assignmentId);
        throw mapPostgresError(overrideError);
      }
    }

    const created = await loadPlanAssignment(supabase, assignmentId);
    if (!created) {
      throw new ApiHttpError('internal_error', 'No pudimos leer la asignación creada');
    }

    return apiSuccess(created, { status: 201 });
  },
  { mutation: true },
);
