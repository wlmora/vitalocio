import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../../lib/api';
import {
  RELATION_SELECT,
  adminRoute,
  mapPostgresError,
  requireUuid,
  toRelationDto,
} from '../../../../../lib/admin';
import type { UserRelationsDto } from '../../../../../lib/admin-contract';
import { guardianRelationCreateSchema } from '../../../../../lib/schemas';

export const prerender = false;

/**
 * `GET /api/admin/users/[id]/relations` — acudientes y pupilos del
 * perfil en ambas direcciones (spec 02 §12.3, §11.3).
 *
 * Existe para que el formulario de reserva pueda mostrar los acudientes
 * de un tercero/invitado en el momento en que se elige (la ficha
 * `/admin/usuarios/[id]` se sigue sirviendo en SSR; ver la nota de esa
 * página). La misma consulta que su SSR, con la misma proyección.
 */
export const GET: APIRoute = adminRoute(async (context) => {
  const userId = requireUuid(context.params.id, 'Perfil no encontrado');

  const { data, error } = await context.locals.supabase
    .from('guardian_relations')
    .select(RELATION_SELECT)
    .or(`guardian_id.eq.${userId},member_id.eq.${userId}`)
    .order('created_at', { ascending: true });

  if (error) throw mapPostgresError(error);

  const rows = data ?? [];
  const relations: UserRelationsDto = {
    asGuardian: rows.filter((row) => row.guardian_id === userId).map(toRelationDto),
    asMember: rows.filter((row) => row.member_id === userId).map(toRelationDto),
  };

  return apiSuccess(relations);
});

/**
 * `POST /api/admin/users/[id]/relations` — crea un vínculo
 * acudiente ↔ beneficiario (spec 02 §12.3).
 *
 * El `[id]` es el usuario de la ficha desde la que se vincula: debe ser
 * o el acudiente o el beneficiario del cuerpo (§13.4 envía ambos ids).
 * Las reglas de categoría/estado del beneficiario las valida la base
 * (`validate_guardian_relation`, §6.4) y se mapean a errores amables.
 */
export const POST: APIRoute = adminRoute(
  async (context) => {
    const userId = requireUuid(context.params.id, 'Perfil no encontrado');
    const input = guardianRelationCreateSchema.parse(await readJson(context.request));

    if (input.guardianId !== userId && input.memberId !== userId) {
      throw new ApiHttpError(
        'validation_error',
        'La relación debe incluir al perfil de esta ficha',
      );
    }

    const { data, error } = await context.locals.supabase
      .from('guardian_relations')
      .insert({
        guardian_id: input.guardianId,
        member_id: input.memberId,
        relationship: input.relationship,
        can_book: input.canBook,
        is_payer: input.isPayer,
      })
      .select(RELATION_SELECT)
      .single();

    if (error) throw mapPostgresError(error);
    return apiSuccess(toRelationDto(data), { status: 201 });
  },
  { mutation: true },
);
