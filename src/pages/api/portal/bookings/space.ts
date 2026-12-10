import type { APIRoute } from 'astro';
import { apiSuccess, readJson } from '../../../../lib/api';
import { mapPortalError, portalRoute, toSpaceBookingResultDto } from '../../../../lib/portal';
import { portalSpaceBookingSchema } from '../../../../lib/schemas';

/**
 * `POST /api/portal/bookings/space` (spec 03 §12.5.3, §13.6).
 *
 * - `portalRoute` revalida sesión, perfil `user` activo, categoría
 *   `host_partner` y el CSRF same-origin.
 * - La RPC `user_book_space` (§10.4) valida antelación, duración y solape
 *   (`space_lead_time`, `space_min_duration`, `space_max_duration`,
 *   `space_time_conflict`) y calcula el importe COP.
 * - Respuesta 200: `pending + unpaid`, porque el equipo confirma pago y
 *   disponibilidad (§12.5.3).
 */

export const prerender = false;

export const POST: APIRoute = portalRoute(
  async (context) => {
    const input = portalSpaceBookingSchema.parse(await readJson(context.request));

    const { data, error } = await context.locals.supabase.rpc('user_book_space', {
      p_space_id: input.spaceId,
      p_starts_at: input.startsAt,
      p_ends_at: input.endsAt,
      p_notes: input.notes ?? null,
    });
    if (error) throw mapPortalError(error);

    return apiSuccess(toSpaceBookingResultDto(data));
  },
  { mutation: true, category: 'host_partner' },
);
