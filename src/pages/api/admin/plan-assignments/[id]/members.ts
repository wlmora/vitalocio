import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../../lib/api';
import { adminRoute, mapPostgresError, requireUuid } from '../../../../../lib/admin';
import type { PlanAssignmentMemberDto } from '../../../../../lib/admin-contract';
import { planMemberCreateSchema } from '../../../../../lib/schemas';

export const prerender = false;

/**
 * `POST /api/admin/plan-assignments/[id]/members` — agrega un beneficiario
 * a un paquete grupal (spec 02 §12.5).
 *
 * Reglas validadas aquí para devolver errores por campo en español:
 * asignación no cancelada, plan con `scope = 'group'`, perfil existente con
 * categoría `member` y no suspendido, sin duplicados y dentro de
 * `plans.max_members`. El trigger `enforce_plan_scope` (§6.6) vuelve a
 * validar categoría y cupo dentro de la misma transacción que el insert.
 */
export const POST: APIRoute = adminRoute(
  async (context) => {
    const assignmentId = requireUuid(context.params.id, 'Asignación no encontrada');
    const input = planMemberCreateSchema.parse(await readJson(context.request));
    const supabase = context.locals.supabase;

    const { data: assignment, error: assignmentError } = await supabase
      .from('user_plans')
      .select('id, status, plan_id')
      .eq('id', assignmentId)
      .maybeSingle();

    if (assignmentError) throw mapPostgresError(assignmentError);
    if (!assignment) throw new ApiHttpError('not_found', 'Asignación no encontrada');
    if (assignment.status === 'cancelled') {
      throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
        _: ['La asignación está cancelada; reactívala antes de agregar beneficiarios'],
      });
    }

    const { data: plan, error: planError } = await supabase
      .from('plans')
      .select('id, scope, max_members')
      .eq('id', assignment.plan_id)
      .maybeSingle();

    if (planError) throw mapPostgresError(planError);
    if (!plan) throw new ApiHttpError('not_found', 'Paquete no encontrado');
    if (plan.scope === 'individual') {
      throw new ApiHttpError(
        'plan_max_members_exceeded',
        'Un plan individual no admite beneficiarios adicionales',
      );
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, first_name, last_name, categories, account_status')
      .eq('id', input.memberId)
      .maybeSingle();

    if (profileError) throw mapPostgresError(profileError);
    if (!profile) {
      throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
        memberId: ['El perfil indicado no existe'],
      });
    }
    if (!profile.categories.includes('member')) {
      throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
        memberId: ['El beneficiario debe tener la categoría de beneficiario'],
      });
    }
    if (profile.account_status === 'suspended') {
      throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
        memberId: ['La cuenta del beneficiario está suspendida'],
      });
    }

    const { data: currentMembers, error: membersError } = await supabase
      .from('user_plan_members')
      .select('id, member_id')
      .eq('user_plan_id', assignmentId);

    if (membersError) throw mapPostgresError(membersError);

    const members = currentMembers ?? [];
    if (members.some((member) => member.member_id === input.memberId)) {
      throw new ApiHttpError('conflict', 'Ese beneficiario ya hace parte del paquete');
    }
    if (members.length >= plan.max_members) {
      throw new ApiHttpError(
        'plan_max_members_exceeded',
        `El plan grupal admite hasta ${plan.max_members} beneficiarios`,
      );
    }

    const { data: created, error: insertError } = await supabase
      .from('user_plan_members')
      .insert({ user_plan_id: assignmentId, member_id: input.memberId })
      .select('id, added_at')
      .single();

    if (insertError) throw mapPostgresError(insertError);

    const member: PlanAssignmentMemberDto = {
      id: created.id,
      profileId: profile.id,
      name: `${profile.first_name} ${profile.last_name}`.trim(),
      addedAt: created.added_at,
    };

    return apiSuccess(member, { status: 201 });
  },
  { mutation: true },
);
