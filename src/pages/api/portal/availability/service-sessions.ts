import type { APIRoute } from 'astro';
import { apiSuccess } from '../../../../lib/api';
import {
  mapPortalError,
  portalRoute,
  toPlanOptionDto,
  toSessionAvailabilityDto,
} from '../../../../lib/portal';
import { portalServiceAvailabilityQuerySchema } from '../../../../lib/schemas';

/**
 * `GET /api/portal/availability/service-sessions` (spec 03 §12.4.5, §13.8).
 *
 * - `portalRoute` revalida sesión, perfil `user` activo y categoría `member`.
 * - `portal_session_availability` (§9.4) devuelve sesiones `published` con
 *   su cupo; `capacity`/`remaining` son `null` cuando no hay cupo fijo y la
 *   UI muestra “Cupo disponible” sin número.
 * - En paralelo, `portal_plan_options` (§9.3) devuelve las opciones de plan
 *   del beneficiario (`beneficiaryProfileId` o el propio usuario) filtradas
 *   por el `serviceId` consultado, para el selector del `BookingDialog`.
 * - Nunca expone asistentes ni IDs de terceros.
 */

export const prerender = false;

export const GET: APIRoute = portalRoute(
  async (context) => {
    const input = portalServiceAvailabilityQuerySchema.parse(
      Object.fromEntries(new URL(context.request.url).searchParams),
    );

    const [sessions, plans] = await Promise.all([
      context.locals.supabase.rpc('portal_session_availability', {
        p_from: input.from,
        p_to: input.to,
        p_service_id: input.serviceId ?? null,
      }),
      context.locals.supabase.rpc('portal_plan_options', {
        p_beneficiary_profile_id: input.beneficiaryProfileId ?? null,
        p_service_id: input.serviceId ?? null,
      }),
    ]);

    if (sessions.error) throw mapPortalError(sessions.error);
    if (plans.error) throw mapPortalError(plans.error);

    return apiSuccess({
      items: (sessions.data ?? []).map(toSessionAvailabilityDto),
      planOptions: (plans.data ?? []).map(toPlanOptionDto),
    });
  },
  { category: 'member' },
);
