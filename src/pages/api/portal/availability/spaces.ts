import type { APIRoute } from 'astro';
import { apiSuccess } from '../../../../lib/api';
import { mapPortalError, portalRoute, toBusySlotDto } from '../../../../lib/portal';
import { portalSpaceAvailabilityQuerySchema } from '../../../../lib/schemas';

/**
 * `GET /api/portal/availability/spaces` (spec 03 §12.5.2, §13.9).
 *
 * - `portalRoute` revalida sesión, perfil `user` activo y categoría
 *   `host_partner` (el módulo de espacios es suyo, §12.5).
 * - `portal_space_busy_slots` (§9.5) devuelve franjas semiabiertas de
 *   sesiones, actividades y reservas; **sin IDs ni datos de terceros**, la
 *   rejilla solo pinta “Ocupado”.
 * - `space_not_found` / `space_not_available` llegan de la RPC y se mapean
 *   a 404 / 409.
 */

export const prerender = false;

export const GET: APIRoute = portalRoute(
  async (context) => {
    const input = portalSpaceAvailabilityQuerySchema.parse(
      Object.fromEntries(new URL(context.request.url).searchParams),
    );

    const { data, error } = await context.locals.supabase.rpc('portal_space_busy_slots', {
      p_space_id: input.spaceId,
      p_from: input.from,
      p_to: input.to,
    });
    if (error) throw mapPortalError(error);

    return apiSuccess({ slots: (data ?? []).map(toBusySlotDto) });
  },
  { category: 'host_partner' },
);
