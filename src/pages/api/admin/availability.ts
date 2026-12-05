import type { APIRoute } from 'astro';
import { apiSuccess } from '../../../lib/api';
import { adminRoute, mapPostgresError } from '../../../lib/admin';
import type { AvailabilityDto, BusySlotDto } from '../../../lib/admin-contract';
import { availabilityQuerySchema } from '../../../lib/schemas';

export const prerender = false;

interface OverlapRow {
  id: string;
  starts_at: string | null;
  ends_at: string | null;
}

function toSlots(source: BusySlotDto['source'], rows: OverlapRow[]): BusySlotDto[] {
  const slots: BusySlotDto[] = [];
  for (const row of rows) {
    if (!row.id || !row.starts_at || !row.ends_at) continue;
    slots.push({ source, id: row.id, startsAt: row.starts_at, endsAt: row.ends_at });
  }
  return slots;
}

/**
 * `GET /api/admin/availability?spaceId=&from=&to=` — franjas ocupadas de
 * un espacio en el rango (spec 02 §12.4, §6.7): sesiones `scheduled`,
 * actividades de campaña `scheduled` y reservas de espacio activas.
 * El rango es semabierto (`starts_at < to AND ends_at > from`), el mismo
 * criterio que los triggers de conflicto.
 */
export const GET: APIRoute = adminRoute(async (context) => {
  const parsed = availabilityQuerySchema.parse({
    spaceId: context.url.searchParams.get('spaceId') ?? undefined,
    from: context.url.searchParams.get('from') ?? undefined,
    to: context.url.searchParams.get('to') ?? undefined,
  });

  const supabase = context.locals.supabase;
  const [sessions, activities, bookings] = await Promise.all([
    supabase
      .from('service_sessions')
      .select('id, starts_at, ends_at')
      .eq('space_id', parsed.spaceId)
      .eq('status', 'scheduled')
      .lt('starts_at', parsed.to)
      .gt('ends_at', parsed.from),
    supabase
      .from('campaign_activities')
      .select('id, starts_at, ends_at')
      .eq('space_id', parsed.spaceId)
      .eq('status', 'scheduled')
      .lt('starts_at', parsed.to)
      .gt('ends_at', parsed.from),
    supabase
      .from('bookings')
      .select('id, starts_at, ends_at')
      .eq('booking_type', 'space')
      .in('status', ['pending', 'confirmed'])
      .eq('space_id', parsed.spaceId)
      .lt('starts_at', parsed.to)
      .gt('ends_at', parsed.from),
  ]);

  if (sessions.error) throw mapPostgresError(sessions.error);
  if (activities.error) throw mapPostgresError(activities.error);
  if (bookings.error) throw mapPostgresError(bookings.error);

  const busy = [
    ...toSlots('service_session', sessions.data ?? []),
    ...toSlots('campaign_activity', activities.data ?? []),
    ...toSlots('booking', bookings.data ?? []),
  ].sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  const data: AvailabilityDto = { spaceId: parsed.spaceId, busy };
  return apiSuccess(data);
});
