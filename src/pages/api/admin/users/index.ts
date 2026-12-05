import type { APIRoute } from 'astro';
import { apiSuccess, readJson } from '../../../../lib/api';
import {
  PROFILE_SELECT,
  adminRoute,
  listProfiles,
  mapPostgresError,
  parseProfileFilters,
  toProfileDto,
} from '../../../../lib/admin';
import { profileCreateSchema } from '../../../../lib/schemas';

export const prerender = false;

/**
 * `GET /api/admin/users` — listado paginado/filtrado (spec 02 §12.3).
 * Filtros: `q` (nombre/correo), `status`, `category`, `role`, `page`, `perPage`.
 */
export const GET: APIRoute = adminRoute(async (context) => {
  const filters = parseProfileFilters(context.url.searchParams);
  const list = await listProfiles(context.locals.supabase, filters);
  return apiSuccess(list);
});

/**
 * `POST /api/admin/users` — crea un perfil siempre `unclaimed`
 * (spec 02 §12.3): sin `auth_user_id`, la cuenta se activa cuando su
 * correo inicie sesión y `ensure_profile()` conserve el `id`.
 */
export const POST: APIRoute = adminRoute(
  async (context) => {
    const input = profileCreateSchema.parse(await readJson(context.request));

    const { data, error } = await context.locals.supabase
      .from('profiles')
      .insert({
        first_name: input.firstName,
        last_name: input.lastName,
        email: input.email ?? null,
        phone: input.phone ?? null,
        document_type: input.documentType ?? null,
        document_number: input.documentNumber ?? null,
        birth_date: input.birthDate ?? null,
        organization_name: input.organizationName ?? null,
        notes: input.notes ?? null,
        categories: input.categories,
        account_status: 'unclaimed',
        // `role` no viaja nunca: queda en el default 'user' de la tabla.
      })
      .select(PROFILE_SELECT)
      .single();

    if (error) throw mapPostgresError(error);
    return apiSuccess(toProfileDto(data), { status: 201 });
  },
  { mutation: true },
);
