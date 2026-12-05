import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../lib/api';
import {
  PROFILE_SELECT,
  adminRoute,
  mapPostgresError,
  requireUuid,
  toProfileDto,
} from '../../../../lib/admin';
import type { Database } from '../../../../lib/database.types';
import { profileUpdateSchema } from '../../../../lib/schemas';

export const prerender = false;

type ProfilePatch = Database['public']['Tables']['profiles']['Update'];

/**
 * `PATCH /api/admin/users/[id]` — edición de datos, categorías y
 * suspensión/reactivación (spec 02 §12.3). Nunca toca `role`.
 *
 * Reglas de `account_status` pre-validadas aquí además del CHECK de la
 * tabla (`profiles_auth_status_check`): `unclaimed` solo existe sin
 * cuenta Auth; `active`/`suspended` solo con cuenta asociada.
 */
export const PATCH: APIRoute = adminRoute(
  async (context) => {
    const id = requireUuid(context.params.id, 'Perfil no encontrado');
    const input = profileUpdateSchema.parse(await readJson(context.request));

    const { data: current, error: fetchError } = await context.locals.supabase
      .from('profiles')
      .select(PROFILE_SELECT)
      .eq('id', id)
      .maybeSingle();
    if (fetchError) throw mapPostgresError(fetchError);
    if (!current) throw new ApiHttpError('not_found', 'Perfil no encontrado');

    if (input.accountStatus !== undefined && input.accountStatus !== current.account_status) {
      if (input.accountStatus === 'unclaimed') {
        if (current.auth_user_id !== null) {
          throw new ApiHttpError(
            'invalid_transition',
            'Una cuenta con acceso no puede volver a estar sin reclamar',
          );
        }
      } else if (current.auth_user_id === null) {
        throw new ApiHttpError(
          'invalid_transition',
          'El perfil aún no tiene cuenta asociada: se activa cuando su correo inicie sesión',
        );
      }
    }

    const patch: ProfilePatch = {};
    if (input.firstName !== undefined) patch.first_name = input.firstName;
    if (input.lastName !== undefined) patch.last_name = input.lastName;
    if (input.email !== undefined) patch.email = input.email;
    if (input.phone !== undefined) patch.phone = input.phone;
    if (input.documentType !== undefined) patch.document_type = input.documentType;
    if (input.documentNumber !== undefined) patch.document_number = input.documentNumber;
    if (input.birthDate !== undefined) patch.birth_date = input.birthDate;
    if (input.organizationName !== undefined) patch.organization_name = input.organizationName;
    if (input.notes !== undefined) patch.notes = input.notes;
    if (input.categories !== undefined) patch.categories = input.categories;
    if (input.accountStatus !== undefined) patch.account_status = input.accountStatus;

    if (Object.keys(patch).length === 0) {
      throw new ApiHttpError('validation_error', 'Nada que actualizar');
    }

    const { data, error } = await context.locals.supabase
      .from('profiles')
      .update(patch)
      .eq('id', id)
      .select(PROFILE_SELECT)
      .single();
    if (error) throw mapPostgresError(error);

    return apiSuccess(toProfileDto(data));
  },
  { mutation: true },
);
