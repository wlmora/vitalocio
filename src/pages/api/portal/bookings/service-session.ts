import type { APIRoute } from 'astro';
import { apiSuccess, readJson } from '../../../../lib/api';
import { mapPortalError, portalRoute, toServiceBookingResultDto } from '../../../../lib/portal';
import { portalServiceBookingSchema } from '../../../../lib/schemas';

/**
 * `POST /api/portal/bookings/service-session` (spec 03 §12.4.5, §13.5).
 *
 * - `portalRoute` revalida sesión, perfil `user` activo, categoría `member`
 *   y el CSRF same-origin de las mutaciones.
 * - La RPC `user_book_service_session` (§10.3) decide el resultado en la
 *   base: cupo (`capacity_exceeded`), estado de la sesión
 *   (`session_not_bookable`), pertenencia del beneficiario (`not_guardian`)
 *   y cobertura (`plan_not_eligible`, `plan_exhausted` o plan automático).
 * - Respuesta 200: `confirmed + waived` (servicio gratuito),
 *   `confirmed + covered_by_plan` o `pending + unpaid` con importe COP.
 */

export const prerender = false;

export const POST: APIRoute = portalRoute(
  async (context) => {
    const input = portalServiceBookingSchema.parse(await readJson(context.request));

    const { data, error } = await context.locals.supabase.rpc('user_book_service_session', {
      p_service_session_id: input.serviceSessionId,
      p_beneficiary_profile_id: input.beneficiaryProfileId ?? null,
      p_user_plan_member_id: input.userPlanMemberId ?? null,
    });
    if (error) throw mapPortalError(error);

    return apiSuccess(toServiceBookingResultDto(data));
  },
  { mutation: true, category: 'member' },
);
