import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../lib/api';
import {
  RELATION_SELECT,
  adminRoute,
  mapPostgresError,
  requireUuid,
  toRelationDto,
} from '../../../../lib/admin';
import type { Database } from '../../../../lib/database.types';
import { guardianRelationUpdateSchema } from '../../../../lib/schemas';

export const prerender = false;

type RelationPatch = Database['public']['Tables']['guardian_relations']['Update'];

/**
 * `PATCH /api/admin/relations/[id]` — actualiza `relationship`,
 * `can_book` o `is_payer` (spec 02 §12.3, superset de la instrucción
 * de 1B.5 que solo pedía `DELETE`).
 */
export const PATCH: APIRoute = adminRoute(
  async (context) => {
    const id = requireUuid(context.params.id, 'Relación no encontrada');
    const input = guardianRelationUpdateSchema.parse(await readJson(context.request));

    if (
      input.relationship === undefined &&
      input.canBook === undefined &&
      input.isPayer === undefined
    ) {
      throw new ApiHttpError('validation_error', 'Nada que actualizar');
    }

    const patch: RelationPatch = {};
    if (input.relationship !== undefined) patch.relationship = input.relationship;
    if (input.canBook !== undefined) patch.can_book = input.canBook;
    if (input.isPayer !== undefined) patch.is_payer = input.isPayer;

    const { data, error } = await context.locals.supabase
      .from('guardian_relations')
      .update(patch)
      .eq('id', id)
      .select(RELATION_SELECT)
      .maybeSingle();
    if (error) throw mapPostgresError(error);
    if (!data) throw new ApiHttpError('not_found', 'Relación no encontrada');

    return apiSuccess(toRelationDto(data));
  },
  { mutation: true },
);

/**
 * `DELETE /api/admin/relations/[id]` — elimina el vínculo;
 * nunca borra perfiles (spec 02 §12.3).
 */
export const DELETE: APIRoute = adminRoute(
  async (context) => {
    const id = requireUuid(context.params.id, 'Relación no encontrada');

    const { data, error } = await context.locals.supabase
      .from('guardian_relations')
      .delete()
      .eq('id', id)
      .select('id');
    if (error) throw mapPostgresError(error);
    if (!data || data.length === 0) {
      throw new ApiHttpError('not_found', 'Relación no encontrada');
    }

    return apiSuccess({ id });
  },
  { mutation: true },
);
