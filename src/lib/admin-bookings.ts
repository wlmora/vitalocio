import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { ApiHttpError } from './api';
import { mapPostgresError, sanitizeSearchTerm } from './admin';
import type {
  AgendaItemDto,
  AgendaItemType,
  AgendaListDto,
  AgendaRangeDto,
  BookingDto,
  BookingListDto,
  BookingStatus,
} from './admin-contract';
import { agendaWindow } from './datetime';
import type { Database } from './database.types';
import { agendaFiltersSchema, bookingFiltersSchema } from './schemas';

/**
 * Selects, mappers y listados del módulo de agenda y reservas
 * (spec 02 §12.7), compartidos entre los endpoints `GET` y el SSR de
 * `/admin/agenda`.
 *
 * - Las reservas salen de `v_booking_detail` (§8.1): destino y
 *   beneficiario ya resueltos a texto, sin N+1.
 * - La agenda sale de `v_agenda` (§8.2): sesiones, actividades de
 *   campaña y alquileres de espacio en el mismo calendario.
 * - Ojo con los `select` de supabase-js: deben ser **literales únicos**;
 *   concatenar con `+` pierde el tipo literal (verificado en 1B.6–1B.8).
 */

type BookingDetailRow = Database['public']['Views']['v_booking_detail']['Row'];
type AgendaRow = Database['public']['Views']['v_agenda']['Row'];

type BookingFilters = z.infer<typeof bookingFiltersSchema>;

/** Columnas de `toBookingDto()` (literal único). */
export const BOOKING_DETAIL_SELECT =
  'id, booking_type, status, attendance, payment_status, payment_amount_cop, notes, cancellation_reason, reschedule_count, created_at, updated_at, beneficiary_id, beneficiary_name, beneficiary_email, service_id, service_title, service_session_id, session_starts_at, session_ends_at, campaign_activity_id, activity_title, activity_starts_at, activity_ends_at, campaign_id, campaign_name, space_id, space_name, starts_at, ends_at, user_plan_id, plan_name';

/** Columnas de `toAgendaItemDto()` (literal único). */
export const AGENDA_SELECT =
  'item_type, item_id, starts_at, ends_at, status, title, space_name, space_id, service_session_id, campaign_activity_id, booking_id';

/** Máximo de elementos de agenda por consulta: el panel pagina en el rango. */
const AGENDA_LIMIT = 500;

/* ------------------------- Mappers fila → DTO ------------------------- */

function typeOr(value: string | null | undefined, fallback: AgendaItemType): AgendaItemType {
  return value === 'service_session' || value === 'campaign_activity' || value === 'space_booking'
    ? value
    : fallback;
}

export function toBookingDto(row: BookingDetailRow): BookingDto | null {
  // La vista es inner join sobre `profiles`: sin id no es una fila usable.
  if (!row.id) return null;

  return {
    id: row.id,
    bookingType: row.booking_type ?? 'service_session',
    status: row.status ?? 'pending',
    attendance: row.attendance ?? 'pending',
    paymentStatus: row.payment_status ?? 'unpaid',
    paymentAmountCop: row.payment_amount_cop,
    notes: row.notes,
    cancellationReason: row.cancellation_reason,
    rescheduleCount: row.reschedule_count ?? 0,
    beneficiaryId: row.beneficiary_id ?? '',
    beneficiaryName: row.beneficiary_name ?? '—',
    beneficiaryEmail: row.beneficiary_email,
    serviceId: row.service_id,
    serviceTitle: row.service_title,
    serviceSessionId: row.service_session_id,
    sessionStartsAt: row.session_starts_at,
    sessionEndsAt: row.session_ends_at,
    campaignActivityId: row.campaign_activity_id,
    activityTitle: row.activity_title,
    activityStartsAt: row.activity_starts_at,
    activityEndsAt: row.activity_ends_at,
    campaignId: row.campaign_id,
    campaignName: row.campaign_name,
    spaceId: row.space_id,
    spaceName: row.space_name,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    userPlanId: row.user_plan_id,
    planName: row.plan_name,
    createdAt: row.created_at ?? '',
    updatedAt: row.updated_at ?? '',
  };
}

function toAgendaItemDto(row: AgendaRow): AgendaItemDto | null {
  if (!row.item_id || !row.starts_at || !row.ends_at) return null;

  return {
    itemType: typeOr(row.item_type, 'service_session'),
    itemId: row.item_id,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    status: row.status ?? '',
    title: row.title ?? 'Sin título',
    spaceName: row.space_name,
    spaceId: row.space_id,
    serviceSessionId: row.service_session_id,
    campaignActivityId: row.campaign_activity_id,
    bookingId: row.booking_id,
  };
}

/* ------------------------------ Listados ------------------------------ */

/**
 * `GET /api/admin/bookings`: listado paginado/filtrado sobre
 * `v_booking_detail` (spec 02 §12.7). La búsqueda cubre beneficiario,
 * correo, servicio, actividad, espacio y paquete.
 */
export async function listBookings(
  supabase: SupabaseClient<Database>,
  filters: BookingFilters,
): Promise<BookingListDto> {
  let query = supabase
    .from('v_booking_detail')
    .select(BOOKING_DETAIL_SELECT, { count: 'exact' });

  if (filters.from) query = query.gte('starts_at', filters.from);
  if (filters.to) query = query.lte('starts_at', filters.to);
  if (filters.type) query = query.eq('booking_type', filters.type);
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.attendance) query = query.eq('attendance', filters.attendance);
  if (filters.payment) query = query.eq('payment_status', filters.payment);

  const term = sanitizeSearchTerm(filters.q ?? '');
  if (term.length > 0) {
    query = query.or(
      `beneficiary_name.ilike.%${term}%,beneficiary_email.ilike.%${term}%,service_title.ilike.%${term}%,activity_title.ilike.%${term}%,space_name.ilike.%${term}%,plan_name.ilike.%${term}%`,
    );
  }

  const from = (filters.page - 1) * filters.perPage;
  const { data, error, count } = await query
    .order('starts_at', { ascending: false, nullsFirst: false })
    .range(from, from + filters.perPage - 1);

  if (error) throw mapPostgresError(error);

  const items: BookingDto[] = [];
  for (const row of data ?? []) {
    const dto = toBookingDto(row);
    if (dto) items.push(dto);
  }

  return { items, page: filters.page, perPage: filters.perPage, total: count ?? 0 };
}

/** Una reserva completa para responder altas y ediciones (§12.7). */
export async function loadBooking(
  supabase: SupabaseClient<Database>,
  id: string,
): Promise<BookingDto | null> {
  const { data, error } = await supabase
    .from('v_booking_detail')
    .select(BOOKING_DETAIL_SELECT)
    .eq('id', id)
    .maybeSingle();

  if (error) throw mapPostgresError(error);
  if (!data) return null;
  return toBookingDto(data);
}

/** Reservas de varias filas en una sola consulta (respuesta de alta grupal). */
export async function loadBookings(
  supabase: SupabaseClient<Database>,
  ids: string[],
): Promise<BookingDto[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from('v_booking_detail')
    .select(BOOKING_DETAIL_SELECT)
    .in('id', ids);

  if (error) throw mapPostgresError(error);

  const items: BookingDto[] = [];
  for (const row of data ?? []) {
    const dto = toBookingDto(row);
    if (dto) items.push(dto);
  }
  return items;
}

/**
 * `GET /api/admin/agenda`: elementos de `v_agenda` cuyo rango se cruza con
 * `[from, to)` (spec 02 §12.7, §8.2), ordenados por inicio. El límite es
 * un red de seguridad; la ventana real la fija la isla.
 */
export async function listAgenda(
  supabase: SupabaseClient<Database>,
  range: AgendaRangeDto,
): Promise<AgendaListDto> {
  const { data, error } = await supabase
    .from('v_agenda')
    .select(AGENDA_SELECT)
    .gt('ends_at', range.from)
    .lt('starts_at', range.to)
    .order('starts_at', { ascending: true })
    .limit(AGENDA_LIMIT);

  if (error) throw mapPostgresError(error);

  const items: AgendaItemDto[] = [];
  for (const row of data ?? []) {
    const dto = toAgendaItemDto(row);
    if (dto) items.push(dto);
  }

  return { items, from: range.from, to: range.to };
}

/* --------------------- Transiciones y cancelación --------------------- */

/** Columnas que leen las reglas de estado (literal único). */
const BOOKING_STATE_SELECT =
  'id, booking_type, status, attendance, payment_status, user_plan_member_id, starts_at, ends_at, reschedule_count';

type BookingStateRow = Pick<
  Database['public']['Tables']['bookings']['Row'],
  | 'id'
  | 'booking_type'
  | 'status'
  | 'attendance'
  | 'payment_status'
  | 'user_plan_member_id'
  | 'starts_at'
  | 'ends_at'
  | 'reschedule_count'
>;

/**
 * Transiciones permitidas por `validate_booking_status_transition` (§6.6)
 * y por la tabla del §12.7: `cancelled`, `completed` y `no_show` son
 * estados finales y solo lectura.
 */
const ALLOWED_TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'no_show', 'cancelled'],
  cancelled: [],
  completed: [],
  no_show: [],
};

/** Fila de estado de una reserva; `null` si no existe. */
export async function loadBookingState(
  supabase: SupabaseClient<Database>,
  id: string,
): Promise<BookingStateRow | null> {
  const { data, error } = await supabase
    .from('bookings')
    .select(BOOKING_STATE_SELECT)
    .eq('id', id)
    .maybeSingle();

  if (error) throw mapPostgresError(error);
  return data;
}

/**
 * Valida la transición antes de escribir para responder con un mensaje en
 * español en lugar del `P0001` genérico que levanta el trigger.
 */
export function assertBookingTransition(from: BookingStatus, to: BookingStatus): void {
  if (from === to) return;
  if (ALLOWED_TRANSITIONS[from].includes(to)) return;

  if (ALLOWED_TRANSITIONS[from].length === 0) {
    throw new ApiHttpError(
      'invalid_transition',
      'Esta reserva ya está cerrada y no admite más cambios',
    );
  }
  throw new ApiHttpError('invalid_transition', 'Ese cambio de estado no está permitido');
}

/**
 * Cancela una reserva con motivo obligatorio (§12.7) en una sola
 * escritura: el trigger exige `cancellation_reason` y, al pasar a
 * `cancelled`, la reserva deja de contar para el aforo y para el consumo
 * del paquete (`check_capacity` y `validate_plan_quota` solo cuentan
 * filas distintas de `cancelled`, §6.6).
 */
export async function cancelBooking(
  supabase: SupabaseClient<Database>,
  id: string,
  reason: string,
): Promise<BookingDto> {
  const current = await loadBookingState(supabase, id);
  if (!current) throw new ApiHttpError('not_found', 'Reserva no encontrada');
  if (current.status === 'cancelled') {
    throw new ApiHttpError('invalid_transition', 'La reserva ya está cancelada');
  }

  assertBookingTransition(current.status, 'cancelled');

  // `attendance_requires_confirmed_booking` (§6.6): la asistencia solo es
  // válida en `confirmed`/`completed`. Al cancelar deja de corresponder, así
  // que se reinicia antes de escribir (en los espacios el trigger
  // `validate_booking_target` vuelve a imponer `not_applicable`).
  const patch: Database['public']['Tables']['bookings']['Update'] = {
    status: 'cancelled',
    cancellation_reason: reason,
  };
  if (current.attendance !== 'pending' && current.attendance !== 'not_applicable') {
    patch.attendance = 'pending';
  }

  const { error } = await supabase
    .from('bookings')
    .update(patch)
    .eq('id', id)
    .select('id');

  if (error) throw mapPostgresError(error);

  const booking = await loadBooking(supabase, id);
  if (!booking) throw new ApiHttpError('internal_error', 'No pudimos leer la reserva cancelada');
  return booking;
}

/* ------------------------- Parseo de filtros -------------------------- */

/** Query string de `GET /api/admin/bookings` (claves §12.1, §13.9). */
export function parseBookingFilters(searchParams: URLSearchParams): BookingFilters {
  const parsed = bookingFiltersSchema.safeParse({
    from: searchParams.get('from') ?? undefined,
    to: searchParams.get('to') ?? undefined,
    type: searchParams.get('type') ?? undefined,
    status: searchParams.get('status') ?? undefined,
    attendance: searchParams.get('attendance') ?? undefined,
    payment: searchParams.get('payment') ?? undefined,
    q: searchParams.get('q') ?? undefined,
    page: searchParams.get('page') ?? undefined,
    perPage: searchParams.get('perPage') ?? undefined,
  });
  return parsed.success ? parsed.data : bookingFiltersSchema.parse({});
}

/**
 * Query string de `GET /api/admin/agenda` con defaults: la ventana que
 * fija `agendaWindow()` (hoy en Bogotá + 30 días en lista, la semana
 * actual en semana), compartida con la isla para que el SSR y el primer
 * render del cliente coincidan. Un `from` sin `to` (o al revés) se
 * completa para no devolver rangos incompletos.
 */
export function parseAgendaFilters(searchParams: URLSearchParams): AgendaRangeDto {
  const parsed = agendaFiltersSchema.safeParse({
    from: searchParams.get('from') ?? undefined,
    to: searchParams.get('to') ?? undefined,
    view: searchParams.get('view') ?? undefined,
  });
  const base = parsed.success ? parsed.data : agendaFiltersSchema.parse({});

  const window = agendaWindow(base.view);
  const start = base.from ?? window.from;
  const days = base.view === 'week' ? 7 : 30;
  const end = base.to ?? new Date(new Date(start).getTime() + days * 24 * 3600 * 1000).toISOString();

  return { from: start, to: end, view: base.view };
}
