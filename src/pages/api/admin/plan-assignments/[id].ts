import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../lib/api';
import { adminRoute, mapPostgresError, requireUuid } from '../../../../lib/admin';
import { loadPlanAssignment } from '../../../../lib/admin-plans';
import type { Database } from '../../../../lib/database.types';
import { planAssignmentUpdateSchema } from '../../../../lib/schemas';

export const prerender = false;

type UserPlanPatch = Database['public']['Tables']['user_plans']['Update'];

/** Máxima vigencia permitida por `user_plans_expiry_check` (spec 02 §5.7). */
const MAX_VALIDITY_DAYS = 1095;

/** Fecha civil `YYYY-MM-DD` + N días, como fecha civil. */
function plusDays(dateOnly: string, days: number): string {
  const start = new Date(`${dateOnly}T00:00:00Z`);
  return new Date(start.getTime() + days * 24 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Notas opcionales: ausente → omitir; vacío o `null` → limpiar. */
function notesOrNull(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  return value === '' ? null : value;
}

/**
 * `PATCH /api/admin/plan-assignments/[id]` — ajusta la vigencia y las
 * notas de una asignación o la cancela con `status: 'cancelled'`
 * (spec 02 §12.5, D12: borrado lógico, sin borrado físico).
 *
 * `expiresOn` se valida contra la fila vigente: nunca antes de `starts_on`
 * ni a más de 1095 días (CHECK `user_plans_dates_check`/`user_plans_expiry_check`).
 * Cancelar no borra beneficiarios ni reservas: solo cambia el estado.
 */
export const PATCH: APIRoute = adminRoute(
  async (context) => {
    const id = requireUuid(context.params.id, 'Asignación no encontrada');
    const input = planAssignmentUpdateSchema.parse(await readJson(context.request));

    const { data: current, error: findError } = await context.locals.supabase
      .from('user_plans')
      .select('id, starts_on, status')
      .eq('id', id)
      .maybeSingle();

    if (findError) throw mapPostgresError(findError);
    if (!current) throw new ApiHttpError('not_found', 'Asignación no encontrada');

    const patch: UserPlanPatch = {};

    if (input.expiresOn !== undefined) {
      if (input.expiresOn < current.starts_on) {
        throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
          expiresOn: ['La vigencia no puede terminar antes de iniciar'],
        });
      }
      if (input.expiresOn > plusDays(current.starts_on, MAX_VALIDITY_DAYS)) {
        throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
          expiresOn: [`La vigencia no puede superar los ${MAX_VALIDITY_DAYS} días`],
        });
      }
      patch.expires_on = input.expiresOn;
    }

    if (input.status !== undefined) patch.status = input.status;
    if (input.notes !== undefined) patch.notes = notesOrNull(input.notes);

    if (Object.keys(patch).length === 0) {
      throw new ApiHttpError('validation_error', 'Nada que actualizar');
    }

    const { error } = await context.locals.supabase
      .from('user_plans')
      .update(patch)
      .eq('id', id);

    if (error) throw mapPostgresError(error);

    const updated = await loadPlanAssignment(context.locals.supabase, id);
    if (!updated) throw new ApiHttpError('not_found', 'Asignación no encontrada');

    return apiSuccess(updated);
  },
  { mutation: true },
);
