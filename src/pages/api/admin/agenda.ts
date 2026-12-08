import type { APIRoute } from 'astro';
import { apiSuccess } from '../../../lib/api';
import { adminRoute } from '../../../lib/admin';
import { listAgenda, parseAgendaFilters } from '../../../lib/admin-bookings';

export const prerender = false;

/**
 * `GET /api/admin/agenda?from=&to=&view=list|week` — calendario
 * operativo unificado desde `v_agenda` (spec 02 §12.7, §8.2): sesiones de
 * servicio, actividades de campaña y alquileres de espacio en una misma
 * lista, ordenada por inicio.
 *
 * El rango es semabierto (`ends_at > from AND starts_at < to`), el mismo
 * criterio de cruce que los conflictos de espacio (§6.7). Sin `from`/`to`
 * nace hoy en `America/Bogota` y cubre 7 días en `week` o 30 en `list`
 * (§11.7: el cliente envía los rangos calculados desde Bogotá).
 */
export const GET: APIRoute = adminRoute(async (context) => {
  const range = parseAgendaFilters(context.url.searchParams);
  return apiSuccess(await listAgenda(context.locals.supabase, range));
});
