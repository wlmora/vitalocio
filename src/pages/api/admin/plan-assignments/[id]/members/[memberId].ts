import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess } from '../../../../../../lib/api';
import { adminRoute, mapPostgresError, requireUuid } from '../../../../../../lib/admin';

export const prerender = false;

/**
 * `DELETE /api/admin/plan-assignments/[id]/members/[memberId]` — retira un
 * beneficiario de la asignación (spec 02 §12.5).
 *
 * `[memberId]` es el id del vínculo (`user_plan_members.id`), el que
 * referencia `bookings`. No se borra ningún historial: si el beneficiario
 * ya tiene reservas, `bookings.user_plan_member_id` es `ON DELETE RESTRICT`
 * (§5.9) y la operación se rechaza con un conflicto claro (D12: borrado
 * lógico, sin borrado físico del historial).
 */
export const DELETE: APIRoute = adminRoute(
  async (context) => {
    const assignmentId = requireUuid(context.params.id, 'Asignación no encontrada');
    const memberId = requireUuid(
      context.params.memberId,
      'Beneficiario no encontrado en este paquete',
    );
    const supabase = context.locals.supabase;

    const { data: link, error: linkError } = await supabase
      .from('user_plan_members')
      .select('id, member_id')
      .eq('id', memberId)
      .eq('user_plan_id', assignmentId)
      .maybeSingle();

    if (linkError) throw mapPostgresError(linkError);
    if (!link) {
      throw new ApiHttpError('not_found', 'Beneficiario no encontrado en este paquete');
    }

    const { count, error: bookingsError } = await supabase
      .from('bookings')
      .select('id', { count: 'exact', head: true })
      .eq('user_plan_member_id', link.id);

    if (bookingsError) throw mapPostgresError(bookingsError);
    if ((count ?? 0) > 0) {
      throw new ApiHttpError(
        'conflict',
        'Ese beneficiario ya tiene reservas asociadas: conserva el historial o cancela la asignación completa.',
      );
    }

    const { error: deleteError } = await supabase
      .from('user_plan_members')
      .delete()
      .eq('id', link.id);

    if (deleteError) throw mapPostgresError(deleteError);

    return apiSuccess({ id: link.id, removed: true });
  },
  { mutation: true },
);
