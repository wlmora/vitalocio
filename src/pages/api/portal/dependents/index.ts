import type { APIRoute } from 'astro';
import { apiSuccess, readJson } from '../../../../lib/api';
import type { DependentCreateDto } from '../../../../lib/portal-contract';
import { mapPortalError, portalRoute, toDependentCreateDto } from '../../../../lib/portal';
import { portalDependentCreateSchema } from '../../../../lib/schemas';

/**
 * `POST /api/portal/dependents` (spec 03 §12.4.3, §13.4).
 *
 * - `portalRoute` revalida sesión, perfil `user` activo y categoría `member`
 *   (la RPC además lo exige con `category_required`) + CSRF same-origin.
 * - Crea un perfil `unclaimed` o vincula uno existente: la deduplicación por
 *   correo/documento la decide `user_register_dependent` (§10.2).
 * - Los tokens de dominio se traducen con `mapPortalError` (409
 *   `dependent_already_claimed`, `dependent_identity_conflict`, etc.).
 */

export const prerender = false;

export const POST: APIRoute = portalRoute(
  async (context) => {
    const input = portalDependentCreateSchema.parse(await readJson(context.request));

    const { data, error } = await context.locals.supabase.rpc('user_register_dependent', {
      p_first_name: input.firstName,
      p_last_name: input.lastName,
      p_relationship: input.relationship,
      p_email: input.email ?? null,
      p_phone: input.phone ?? null,
      p_document_type: input.documentType ?? null,
      p_document_number: input.documentNumber ?? null,
      p_birth_date: input.birthDate ?? null,
      p_notes: input.notes ?? null,
    });
    if (error) throw mapPortalError(error);

    const dto: DependentCreateDto = toDependentCreateDto(data);
    return apiSuccess(dto);
  },
  { mutation: true, category: 'member' },
);
