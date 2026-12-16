<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import {
  ACTIVITY_STATUS_LABELS,
  ACTIVITY_STATUS_TONES,
  ATTENDANCE_STATUS_LABELS,
  ATTENDANCE_STATUS_TONES,
  BOOKING_STATUS_LABELS,
  BOOKING_STATUS_TONES,
  BOOKING_TYPE_LABELS,
  PAYMENT_STATUS_LABELS,
  PAYMENT_STATUS_TONES,
  SESSION_STATUS_LABELS,
  SESSION_STATUS_TONES,
} from '../../../lib/admin-contract';
import type {
  AgendaItemDto,
  AgendaListDto,
  AgendaView,
  BookingDto,
  BookingListDto,
  BookingStatus,
  NameOption,
} from '../../../lib/admin-contract';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { useConfirm } from '../../../lib/composables/useConfirm';
import { useDialog } from '../../../lib/composables/useDialog';
import { useToast } from '../../../lib/composables/useToast';
import { useUrlFilters } from '../../../lib/composables/useUrlFilters';
import {
  agendaWindow,
  bogotaDate,
  formatBogotaDate,
  formatBogotaDateTime,
  formatBogotaTime,
} from '../../../lib/datetime';
import ConfirmDialog from '../shared/ConfirmDialog.vue';
import DataTable from '../shared/DataTable.vue';
import EmptyState from '../shared/EmptyState.vue';
import FormField from '../shared/FormField.vue';
import PaginationNav from '../shared/PaginationNav.vue';
import StackedDateTime from '../shared/StackedDateTime.vue';
import StatusBadge from '../shared/StatusBadge.vue';
import ToastRegion from '../shared/ToastRegion.vue';
import { Plus } from '../shared/svg';
import type { DataTableColumn } from '../shared/types';
import BookingFormDialog from './BookingFormDialog.vue';

/**
 * Agenda unificada y reservas (spec 02 §11.1, §12.7, 1B.9).
 *
 * - **Agenda**: vista lista (agrupada por día) o semana (7 columnas) sobre
 *   `v_agenda`, con navegación por rango. `view`, `from` y `to` viven en la
 *   URL; el rango solo gobierna el calendario.
 * - **Reservas**: tabla sobre `v_booking_detail` con filtros de tipo,
 *   estado, asistencia, pago y texto, más paginación (`useUrlFilters`).
 * - **Acciones rápidas**: confirmar, asistencia `attended`/`no_show`,
 *   pago, reprogramación (solo espacios) y cancelación con motivo.
 *
 * Los datos iniciales llegan del SSR (`initial*`); si el SSR falló
 * (`null`), la isla carga al montar y ofrece reintento. Tras cada mutación
 * se actualiza el estado local (spec §11.3).
 */

const props = defineProps<{
  initialBookings: BookingListDto | null;
  initialAgenda: AgendaListDto | null;
  spaceOptions: NameOption[];
}>();

const { filters, apply } = useUrlFilters({
  q: '',
  type: '',
  status: '',
  attendance: '',
  payment: '',
  page: '1',
  view: 'list',
  from: '',
  to: '',
});

const bookingApi = useApi(); // Carga del listado de reservas.
const agendaApi = useApi(); // Carga del calendario (no comparte abort con el listado).
const mutationApi = useApi(); // Acciones rápidas y altas.
const toast = useToast();
const { state: confirmState, confirm, onConfirm, onCancel } = useConfirm();
const { isOpen: dialogOpen, open: openDialog, close: closeDialog } = useDialog();

/* -------------------------------- Reservas ------------------------------ */

const items = ref<BookingDto[]>(props.initialBookings?.items ?? []);
const page = ref(props.initialBookings?.page ?? 1);
const perPage = ref(props.initialBookings?.perPage ?? 25);
const total = ref(props.initialBookings?.total ?? 0);
const loading = ref(false);
const loadError = ref<string | null>(null);

const draftQ = ref<string>(filters.q ?? '');
const pages = computed(() => Math.max(1, Math.ceil(total.value / perPage.value)));
const hasActiveFilters = computed(
  () => Boolean(filters.q || filters.type || filters.status || filters.attendance || filters.payment),
);

const typeOptions = (['service_session', 'space', 'campaign_activity'] as const).map((key) => ({
  key,
  label: BOOKING_TYPE_LABELS[key],
}));
const statusOptions = (Object.keys(BOOKING_STATUS_LABELS) as BookingStatus[]).map((key) => ({
  key,
  label: BOOKING_STATUS_LABELS[key],
}));
const attendanceOptions = Object.entries(ATTENDANCE_STATUS_LABELS).map(([key, label]) => ({
  key,
  label,
}));
const paymentOptions = Object.entries(PAYMENT_STATUS_LABELS).map(([key, label]) => ({
  key,
  label,
}));

function destinationOf(row: BookingDto): string {
  const target =
    row.bookingType === 'service_session'
      ? (row.serviceTitle ?? 'Sesión de servicio')
      : row.bookingType === 'space'
        ? (row.spaceName ?? 'Espacio')
        : (row.activityTitle ?? 'Actividad de campaña');
  return row.planName ? `${target} · ${row.planName}` : target;
}

function endsLabel(row: BookingDto): string {
  if (!row.endsAt) return '';
  if (row.startsAt && formatBogotaDate(row.startsAt) === formatBogotaDate(row.endsAt)) {
    return formatBogotaTime(row.endsAt);
  }
  return formatBogotaDateTime(row.endsAt);
}

const columns: DataTableColumn<BookingDto>[] = [
  {
    key: 'when',
    label: 'Horario',
    value: (row) => (row.startsAt ? formatBogotaDateTime(row.startsAt) : '—'),
    minWidth: '10rem',
    nowrap: true,
  },
  { key: 'beneficiary', label: 'Beneficiario', value: (row) => row.beneficiaryName, minWidth: '12rem' },
  { key: 'destination', label: 'Destino', value: destinationOf, minWidth: '13rem' },
  { key: 'type', label: 'Tipo', value: (row) => BOOKING_TYPE_LABELS[row.bookingType], minWidth: '8rem' },
  {
    key: 'status',
    label: 'Estado',
    value: (row) => BOOKING_STATUS_LABELS[row.status],
    minWidth: '7rem',
    nowrap: true,
  },
  {
    key: 'attendance',
    label: 'Asistencia',
    value: (row) => ATTENDANCE_STATUS_LABELS[row.attendance],
    minWidth: '7.5rem',
    nowrap: true,
  },
  {
    key: 'payment',
    label: 'Pago',
    value: (row) => PAYMENT_STATUS_LABELS[row.paymentStatus],
    minWidth: '7rem',
    nowrap: true,
  },
  { key: 'actions', label: 'Acciones', value: () => '', minWidth: '12rem', nowrap: true },
];

const paginationParams = computed(() => {
  const params: Record<string, string> = {};
  if (filters.q) params.q = filters.q;
  if (filters.type) params.type = filters.type;
  if (filters.status) params.status = filters.status;
  if (filters.attendance) params.attendance = filters.attendance;
  if (filters.payment) params.payment = filters.payment;
  if (filters.view) params.view = filters.view;
  if (filters.from) params.from = filters.from;
  if (filters.to) params.to = filters.to;
  return params;
});

async function loadBookings(): Promise<void> {
  loading.value = true;
  loadError.value = null;
  try {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.type) params.set('type', filters.type);
    if (filters.status) params.set('status', filters.status);
    if (filters.attendance) params.set('attendance', filters.attendance);
    if (filters.payment) params.set('payment', filters.payment);
    const targetPage = filters.page ?? '1';
    if (Number(targetPage) > 1) params.set('page', targetPage);

    const data = await bookingApi.request<BookingListDto>(`/api/admin/bookings?${params.toString()}`);
    items.value = data.items;
    page.value = data.page;
    perPage.value = data.perPage;
    total.value = data.total;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'aborted') return;
    loadError.value =
      error instanceof Error && error.message ? error.message : 'No pudimos cargar las reservas.';
  } finally {
    loading.value = false;
  }
}

/* -------------------------------- Agenda -------------------------------- */

const agendaItems = ref<AgendaItemDto[]>(props.initialAgenda?.items ?? []);
const agendaLoading = ref(false);
const agendaError = ref<string | null>(null);

type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

function statusLabel(map: object, key: string): string {
  return (map as Record<string, string>)[key] ?? key;
}

function statusTone(map: object, key: string): Tone {
  return (map as Record<string, Tone>)[key] ?? 'neutral';
}

function agendaLabel(item: AgendaItemDto): string {
  if (item.itemType === 'service_session') return statusLabel(SESSION_STATUS_LABELS, item.status);
  if (item.itemType === 'campaign_activity') {
    return statusLabel(ACTIVITY_STATUS_LABELS, item.status);
  }
  return statusLabel(BOOKING_STATUS_LABELS, item.status);
}

function agendaTone(item: AgendaItemDto): Tone {
  if (item.itemType === 'service_session') return statusTone(SESSION_STATUS_TONES, item.status);
  if (item.itemType === 'campaign_activity') {
    return statusTone(ACTIVITY_STATUS_TONES, item.status);
  }
  return statusTone(BOOKING_STATUS_TONES, item.status);
}

function itemKey(item: AgendaItemDto): string {
  return `${item.itemType}-${item.itemId}`;
}

const view = computed<AgendaView>(() => (filters.view === 'week' ? 'week' : 'list'));

/** Rango efectivo: el de la URL o la ventana por defecto (§12.7). */
const range = computed(() => {
  const current = agendaWindow(view.value);
  const from = filters.from || current.from;
  const days = view.value === 'week' ? 7 : 30;
  const to = filters.to || new Date(new Date(from).getTime() + days * 24 * 3600 * 1000).toISOString();
  return { from, to };
});

const rangeLabel = computed(
  () => `${formatBogotaDate(range.value.from)} – ${formatBogotaDate(range.value.to)}`,
);

const daysInAgenda = computed(() => {
  const map = new Map<string, AgendaItemDto[]>();
  for (const item of agendaItems.value) {
    const key = bogotaDate(new Date(item.startsAt));
    const bucket = map.get(key);
    if (bucket) bucket.push(item);
    else map.set(key, [item]);
  }
  return map;
});

interface AgendaDay {
  key: string;
  label: string;
  items: AgendaItemDto[];
}

const agendaDays = computed<AgendaDay[]>(() => {
  const out: AgendaDay[] = [];
  for (const [key, list] of daysInAgenda.value) {
    const first = list[0];
    if (!first) continue;
    out.push({ key, label: formatBogotaDate(first.startsAt), items: list });
  }
  return out;
});

const weekFormatter = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

const weekColumns = computed(() => {
  const start = new Date(range.value.from).getTime();
  const columnsOut: { key: string; label: string; items: AgendaItemDto[] }[] = [];
  for (let index = 0; index < 7; index += 1) {
    const day = new Date(start + index * 24 * 3600 * 1000);
    const key = bogotaDate(day);
    columnsOut.push({
      key,
      label: weekFormatter.format(day),
      items: daysInAgenda.value.get(key) ?? [],
    });
  }
  return columnsOut;
});

async function loadAgenda(): Promise<void> {
  agendaLoading.value = true;
  agendaError.value = null;
  try {
    const params = new URLSearchParams({
      view: view.value,
      from: range.value.from,
      to: range.value.to,
    });
    const data = await agendaApi.request<AgendaListDto>(
      `/api/admin/agenda?${params.toString()}`,
    );
    agendaItems.value = data.items;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'aborted') return;
    agendaError.value =
      error instanceof Error && error.message ? error.message : 'No pudimos cargar la agenda.';
  } finally {
    agendaLoading.value = false;
  }
}

function setView(next: AgendaView): void {
  // Cambiar de vista reanuda la ventana en el rango natural de esa vista.
  apply({ view: next, ...agendaWindow(next) });
}

function moveRange(direction: -1 | 1): void {
  const days = view.value === 'week' ? 7 : 30;
  const step = direction * days * 24 * 3600 * 1000;
  const from = new Date(new Date(range.value.from).getTime() + step).toISOString();
  const to = new Date(new Date(range.value.to).getTime() + step).toISOString();
  apply({ from, to });
}

function goToRangeStart(): void {
  apply({ ...agendaWindow(view.value) });
}

/* ---------------------- Sincronización SSR ↔ URL ------------------------ */

async function reloadAll(): Promise<void> {
  await Promise.all([loadBookings(), loadAgenda()]);
}

// Un watcher por bloque: los filtros de reserva no recargan la agenda y
// el rango de la agenda no recarga la tabla (`apply` o Atrás del historial).
watch(
  () =>
    [filters.q, filters.type, filters.status, filters.attendance, filters.payment, filters.page].join(
      '|',
    ),
  () => {
    // Sincroniza el borrador ante `apply` o un Atrás del historial.
    draftQ.value = filters.q ?? '';
    void loadBookings();
  },
);

watch(
  () => [filters.view, filters.from, filters.to].join('|'),
  () => void loadAgenda(),
);

onMounted(() => {
  if (props.initialBookings === null) void loadBookings();
  if (props.initialAgenda === null) void loadAgenda();
});

function onFilterSubmit(): void {
  apply({ q: draftQ.value.trim(), page: '1' });
}

function onTypeChange(event: Event): void {
  apply({ type: (event.target as HTMLSelectElement).value, page: '1' });
}

function onStatusChange(event: Event): void {
  apply({ status: (event.target as HTMLSelectElement).value, page: '1' });
}

function onAttendanceChange(event: Event): void {
  apply({ attendance: (event.target as HTMLSelectElement).value, page: '1' });
}

function onPaymentChange(event: Event): void {
  apply({ payment: (event.target as HTMLSelectElement).value, page: '1' });
}

function clearFilters(): void {
  draftQ.value = '';
  // Solo se limpian los filtros de la tabla: el rango de la agenda se conserva.
  apply({ q: '', type: '', status: '', attendance: '', payment: '', page: '1' });
}

function goToPage(target: number): void {
  apply({ page: String(target) });
}

function rowKey(row: BookingDto): string {
  return row.id;
}

/* ---------------------------- Acciones rápidas -------------------------- */

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError && error.code === 'aborted') return '';
  return error instanceof Error && error.message ? error.message : fallback;
}

function replaceRow(updated: BookingDto): void {
  const index = items.value.findIndex((item) => item.id === updated.id);
  if (index >= 0) items.value[index] = updated;
}

async function patchBooking(
  row: BookingDto,
  body: Record<string, unknown>,
  success: string,
  failure: string,
): Promise<void> {
  try {
    const updated = await mutationApi.request<BookingDto>(`/api/admin/bookings/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
    replaceRow(updated);
    toast.success(success);
  } catch (error) {
    const message = errorMessage(error, failure);
    if (message) toast.error(message);
  }
}

function confirmBooking(row: BookingDto): void {
  void patchBooking(row, { status: 'confirmed' }, 'Reserva confirmada', 'No pudimos confirmarla.');
}

function markAttended(row: BookingDto): void {
  void patchBooking(
    row,
    { attendance: 'attended' },
    'Asistencia registrada',
    'No pudimos registrar la asistencia.',
  );
}

async function markNoShow(row: BookingDto): Promise<void> {
  const result = await confirm({
    title: 'Marcar como no presentado',
    message: `${row.beneficiaryName} no asistió. La reserva queda cerrada y ya no admite cambios.`,
    confirmLabel: 'Marcar no presentado',
  });
  if (!result.confirmed) return;
  await patchBooking(row, { status: 'no_show' }, 'Reserva marcada como no presentada', 'No pudimos actualizarla.');
}

function markPaid(row: BookingDto): void {
  void patchBooking(row, { paymentStatus: 'paid' }, 'Pago registrado', 'No pudimos registrar el pago.');
}

async function cancelBooking(row: BookingDto): Promise<void> {
  const result = await confirm({
    title: 'Cancelar reserva',
    message: `Se cancelará la reserva de ${row.beneficiaryName}. El cupo y la sesión del paquete quedan liberados.`,
    confirmLabel: 'Cancelar reserva',
    requireReason: true,
    reasonLabel: 'Motivo',
  });
  if (!result.confirmed) return;

  try {
    const updated = await mutationApi.request<BookingDto>(
      `/api/admin/bookings/${row.id}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify({ reason: result.reason }),
      },
    );
    replaceRow(updated);
    toast.success('Reserva cancelada');
    // La cancelación libera aforo y saldo: el calendario puede cambiar.
    void loadAgenda();
  } catch (error) {
    const message = errorMessage(error, 'No pudimos cancelar la reserva.');
    if (message) toast.error(message);
  }
}

/* ------------------------------ Diálogo --------------------------------- */

const dialogMode = ref<'create' | 'reschedule'>('create');
const editingBooking = ref<BookingDto | null>(null);

function openCreate(event: Event): void {
  editingBooking.value = null;
  dialogMode.value = 'create';
  openDialog(event);
}

function openReschedule(row: BookingDto): void {
  editingBooking.value = row;
  dialogMode.value = 'reschedule';
  openDialog();
}

async function onSaved(saved: BookingDto): Promise<void> {
  closeDialog();
  toast.success(
    dialogMode.value === 'create' ? 'Reserva creada' : 'Reserva reprogramada',
  );
  if (dialogMode.value === 'create' && !items.value.some((item) => item.id === saved.id)) {
    await reloadAll();
    return;
  }
  replaceRow(saved);
  void loadAgenda();
}

/* ------------------------------ Accesos --------------------------------- */

function canMarkAttendance(row: BookingDto): boolean {
  return (
    row.bookingType !== 'space' &&
    row.attendance === 'pending' &&
    (row.status === 'confirmed' || row.status === 'completed')
  );
}

function canMarkNoShow(row: BookingDto): boolean {
  return row.status === 'confirmed';
}

function canPay(row: BookingDto): boolean {
  return row.paymentStatus === 'unpaid' || row.paymentStatus === 'partial';
}

function isCancelable(row: BookingDto): boolean {
  return row.status === 'pending' || row.status === 'confirmed';
}

function canReschedule(row: BookingDto): boolean {
  return row.bookingType === 'space' && isCancelable(row);
}
</script>

<template>
  <section class="agenda" aria-label="Agenda y reservas">
    <ToastRegion />

    <div class="toolbar">
      <div class="view-switch" role="group" aria-label="Vista de la agenda">
        <button
          type="button"
          class="btn"
          :class="view === 'list' ? 'btn--primary' : 'btn--ghost'"
          :aria-pressed="view === 'list'"
          @click="setView('list')"
        >
          Lista
        </button>
        <button
          type="button"
          class="btn"
          :class="view === 'week' ? 'btn--primary' : 'btn--ghost'"
          :aria-pressed="view === 'week'"
          @click="setView('week')"
        >
          Semana
        </button>
      </div>

      <div class="range-nav">
        <button type="button" class="btn btn--ghost" @click="moveRange(-1)">
          ← Anterior
        </button>
        <span class="range-nav__label">{{ rangeLabel }}</span>
        <button type="button" class="btn btn--ghost" @click="moveRange(1)">Siguiente →</button>
        <button type="button" class="btn btn--ghost" @click="goToRangeStart">Hoy</button>
      </div>

      <button type="button" class="btn btn--primary" @click="openCreate">
        <Plus :size="16" aria-hidden="true" />
        Nueva reserva
      </button>
    </div>

    <!-- Calendario operativo -->
    <section class="panel" aria-label="Calendario operativo">
      <header class="panel__head">
        <h2 class="panel__title">Calendario</h2>
        <p class="panel__meta">
          {{ rangeLabel }} · {{ agendaItems.length }} elemento(s)
        </p>
      </header>

      <div v-if="agendaError" class="load-error" role="alert">
        <p>{{ agendaError }}</p>
        <button type="button" class="btn btn--ghost" @click="loadAgenda">Reintentar</button>
      </div>

      <div
        v-else-if="view === 'list'"
        class="days"
        :aria-busy="agendaLoading || undefined"
      >
        <article v-for="day in agendaDays" :key="day.key" class="day">
          <h3 class="day__title">{{ day.label }}</h3>
          <ul class="day__list">
            <li v-for="item in day.items" :key="itemKey(item)" class="agenda-item">
              <span class="agenda-item__time">
                {{ formatBogotaTime(item.startsAt) }} – {{ formatBogotaTime(item.endsAt) }}
              </span>
              <span class="agenda-item__body">
                <span class="agenda-item__title">{{ item.title }}</span>
                <span class="agenda-item__meta">
                  {{ item.spaceName ?? 'Sin espacio asignado' }}
                </span>
              </span>
              <StatusBadge :label="agendaLabel(item)" :tone="agendaTone(item)" dot />
            </li>
          </ul>
        </article>

        <EmptyState
          v-if="agendaDays.length === 0 && !agendaLoading"
          title="Sin actividades en este rango"
          description="No hay sesiones, actividades de campaña ni alquileres de espacio en estas fechas."
        >
          <template #action>
            <button type="button" class="btn btn--ghost" @click="goToRangeStart">
              Volver a hoy
            </button>
          </template>
        </EmptyState>
      </div>

      <div
        v-else
        class="week"
        role="region"
        aria-label="Vista semanal de la agenda"
        tabindex="0"
        :aria-busy="agendaLoading || undefined"
      >
        <div v-for="column in weekColumns" :key="column.key" class="week__col">
          <h3 class="week__day">{{ column.label }}</h3>
          <ul class="week__list">
            <li
              v-for="item in column.items"
              :key="itemKey(item)"
              class="agenda-item agenda-item--compact"
            >
              <span class="agenda-item__time">
                {{ formatBogotaTime(item.startsAt) }}
              </span>
              <span class="agenda-item__body">
                <span class="agenda-item__title">{{ item.title }}</span>
                <span class="agenda-item__meta">{{ item.spaceName ?? '—' }}</span>
              </span>
            </li>
          </ul>
          <p v-if="column.items.length === 0" class="week__empty">Sin agenda</p>
        </div>
      </div>
    </section>

    <!-- Reservas -->
    <section class="panel" aria-label="Reservas">
      <header class="panel__head">
        <h2 class="panel__title">Reservas</h2>
        <p class="panel__meta">{{ total }} reserva(s)</p>
      </header>

      <form class="filters" method="get" @submit.prevent="onFilterSubmit">
        <FormField label="Buscar" class="filters__search" v-slot="{ id, describedBy }">
          <input
            :id="id"
            v-model="draftQ"
            name="q"
            type="search"
            class="control"
            placeholder="Beneficiario, servicio, espacio o paquete"
            :aria-describedby="describedBy"
            autocomplete="off"
          />
        </FormField>

        <FormField label="Tipo" v-slot="{ id }">
          <select :id="id" :value="filters.type" name="type" class="control" @change="onTypeChange">
            <option value="">Todos</option>
            <option v-for="opt in typeOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <FormField label="Estado" v-slot="{ id }">
          <select
            :id="id"
            :value="filters.status"
            name="status"
            class="control"
            @change="onStatusChange"
          >
            <option value="">Todos</option>
            <option v-for="opt in statusOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <FormField label="Asistencia" v-slot="{ id }">
          <select
            :id="id"
            :value="filters.attendance"
            name="attendance"
            class="control"
            @change="onAttendanceChange"
          >
            <option value="">Todas</option>
            <option v-for="opt in attendanceOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <FormField label="Pago" v-slot="{ id }">
          <select
            :id="id"
            :value="filters.payment"
            name="payment"
            class="control"
            @change="onPaymentChange"
          >
            <option value="">Todos</option>
            <option v-for="opt in paymentOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <div class="filters__actions">
          <button type="submit" class="btn btn--primary">Aplicar</button>
          <button
            v-if="hasActiveFilters"
            type="button"
            class="btn btn--ghost"
            @click="clearFilters"
          >
            Limpiar
          </button>
        </div>
      </form>

      <div v-if="loadError" class="load-error" role="alert">
        <p>{{ loadError }}</p>
        <button type="button" class="btn btn--ghost" @click="loadBookings">Reintentar</button>
      </div>

      <template v-else>
        <DataTable
          v-if="items.length > 0 || loading"
          :columns="columns"
          :rows="items"
          :row-key="rowKey"
          caption="Reservas registradas"
          caption-hidden
          region-label="Reservas registradas"
          :busy="loading"
        >
          <template #cell-when="{ row }">
            <StackedDateTime v-if="row.startsAt" :value="row.startsAt" />
            <span v-else class="cell-meta">—</span>
            <span v-if="row.endsAt" class="cell-meta cell-end">
              hasta {{ endsLabel(row) }}
            </span>
            <span v-if="row.rescheduleCount > 0" class="cell-meta cell-end">
              {{ row.rescheduleCount }} reprogramación(es)
            </span>
          </template>

          <template #cell-beneficiary="{ row }">
            <a class="row-link" :href="`/admin/usuarios/${row.beneficiaryId}`">
              {{ row.beneficiaryName }}
            </a>
            <span class="cell-meta">{{ row.beneficiaryEmail ?? 'Sin correo' }}</span>
          </template>

          <template #cell-destination="{ row }">
            <span class="cell-strong">{{ destinationOf(row) }}</span>
            <span class="cell-meta" v-if="row.cancellationReason">
              Cancelada: {{ row.cancellationReason }}
            </span>
          </template>

          <template #cell-status="{ row }">
            <StatusBadge
              :label="BOOKING_STATUS_LABELS[row.status]"
              :tone="BOOKING_STATUS_TONES[row.status]"
              dot
            />
          </template>

          <template #cell-attendance="{ row }">
            <StatusBadge
              :label="ATTENDANCE_STATUS_LABELS[row.attendance]"
              :tone="ATTENDANCE_STATUS_TONES[row.attendance]"
            />
          </template>

          <template #cell-payment="{ row }">
            <StatusBadge
              :label="PAYMENT_STATUS_LABELS[row.paymentStatus]"
              :tone="PAYMENT_STATUS_TONES[row.paymentStatus]"
            />
            <span class="cell-meta" v-if="row.paymentAmountCop !== null">
              {{ row.paymentAmountCop.toLocaleString('es-CO') }} COP
            </span>
          </template>

          <template #cell-actions="{ row }">
            <span class="row-actions">
              <a class="row-link" :href="`/admin/usuarios/${row.beneficiaryId}`">Ver ficha</a>
              <button
                v-if="row.status === 'pending'"
                type="button"
                class="btn btn--ghost"
                @click="confirmBooking(row)"
              >
                Confirmar
              </button>
              <button
                v-if="canMarkAttendance(row)"
                type="button"
                class="btn btn--ghost"
                @click="markAttended(row)"
              >
                Asistió
              </button>
              <button
                v-if="canMarkNoShow(row)"
                type="button"
                class="btn btn--danger-ghost"
                @click="markNoShow(row)"
              >
                No presentado
              </button>
              <button
                v-if="canPay(row)"
                type="button"
                class="btn btn--ghost"
                @click="markPaid(row)"
              >
                Marcar pagado
              </button>
              <button
                v-if="canReschedule(row)"
                type="button"
                class="btn btn--ghost"
                @click="openReschedule(row)"
              >
                Reprogramar
              </button>
              <button
                v-if="isCancelable(row)"
                type="button"
                class="btn btn--danger-ghost"
                @click="cancelBooking(row)"
              >
                Cancelar
              </button>
            </span>
          </template>
        </DataTable>

        <div v-else class="empty-wrap">
          <EmptyState
            v-if="hasActiveFilters"
            title="Sin resultados"
            description="Ninguna reserva coincide con los filtros actuales."
          >
            <template #action>
              <button type="button" class="btn btn--ghost" @click="clearFilters">
                Limpiar filtros
              </button>
            </template>
          </EmptyState>
          <EmptyState
            v-else
            title="Aún no hay reservas"
            description="Crea la primera reserva para empezar a operar la agenda."
          >
            <template #action>
              <button type="button" class="btn btn--primary" @click="openCreate($event)">
                Nueva reserva
              </button>
            </template>
          </EmptyState>
        </div>

        <PaginationNav
          v-if="total > perPage"
          class="pager"
          :page="page"
          :pages="pages"
          :params="paginationParams"
          label="Paginación de reservas"
          @navigate="goToPage"
        />
      </template>
    </section>

    <BookingFormDialog
      :open="dialogOpen"
      :mode="dialogMode"
      :booking="editingBooking"
      :space-options="spaceOptions"
      @update:open="closeDialog"
      @saved="onSaved"
    />

    <ConfirmDialog
      :open="confirmState.open"
      :title="confirmState.title"
      :message="confirmState.message"
      :confirm-label="confirmState.confirmLabel"
      :cancel-label="confirmState.cancelLabel"
      :require-reason="confirmState.requireReason"
      :reason-label="confirmState.reasonLabel"
      @update:open="onCancel"
      @confirm="onConfirm"
      @cancel="onCancel"
    />
  </section>
</template>

<style scoped>
.agenda {
  display: grid;
  gap: 1.5rem;
}

/* ------------------------------- Toolbar -------------------------------- */

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.view-switch {
  display: inline-flex;
  gap: 0.5rem;
}

.range-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.range-nav__label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-secondary);
}

/* -------------------------------- Paneles ------------------------------- */

.panel {
  display: grid;
  gap: 1rem;
  padding: clamp(1rem, 2.5vw, 1.5rem);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
}

.panel__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
}

.panel__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-h4, 1.125rem);
  font-weight: 600;
  line-height: 1.3;
}

.panel__meta {
  margin: 0;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

/* -------------------------------- Agenda -------------------------------- */

.days {
  display: grid;
  gap: 1.25rem;
}

.day {
  display: grid;
  gap: 0.5rem;
}

.day__title {
  margin: 0;
  padding-block-end: 0.375rem;
  border-block-end: 1px solid var(--color-border-subtle);
  font-size: var(--text-sm);
  font-weight: 700;
  color: var(--color-text-secondary);
}

.day__list,
.week__list {
  display: grid;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.agenda-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
  padding: 0.625rem 0.75rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
}

.agenda-item__time {
  flex: none;
  min-width: 9rem;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text-secondary);
}

.agenda-item__body {
  display: grid;
  gap: 0.125rem;
  flex: 1 1 12rem;
  min-width: 0;
}

.agenda-item__title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.agenda-item__meta {
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.week {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(11rem, 1fr);
  gap: 0.75rem;
  overflow-x: auto;
  padding-block-end: 0.5rem;
}

.week:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.week__col {
  display: grid;
  align-content: start;
  gap: 0.5rem;
  padding: 0.625rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
}

.week__day {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-secondary);
}

.week__empty {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.agenda-item--compact {
  display: grid;
  gap: 0.25rem;
  padding: 0.5rem;
  background: var(--color-bg-surface);
}

.agenda-item--compact .agenda-item__time {
  min-width: 0;
}

/* -------------------------------- Filtros ------------------------------- */

.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.75rem;
}

.filters__search {
  flex: 1 1 16rem;
  min-width: 0;
}

.filters__actions {
  display: flex;
  gap: 0.5rem;
}

/* -------------------------------- Botones ------------------------------- */

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  min-height: 2.75rem;
  padding: 0 1rem;
  border-radius: var(--radius-pill);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
  touch-action: manipulation;
  transition:
    background-color 160ms var(--ease-organic),
    color 160ms var(--ease-organic),
    border-color 160ms var(--ease-organic);
}

.btn:disabled {
  opacity: 0.55;
  cursor: default;
}

.btn--primary {
  border: 1px solid transparent;
  background: var(--color-action-primary);
  color: var(--color-action-primary-text);
}

.btn--primary:hover:not(:disabled) {
  background: var(--color-action-primary-hover);
}

.btn--ghost {
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
}

.btn--ghost:hover:not(:disabled) {
  background: var(--color-bg-hover);
}

.btn--danger-ghost {
  border: 1px solid var(--color-border-danger);
  background: transparent;
  color: var(--color-action-danger);
}

.btn--danger-ghost:hover:not(:disabled) {
  background: var(--color-feedback-danger-surface);
}

/* -------------------------------- Estados ------------------------------- */

.load-error {
  display: grid;
  gap: 0.75rem;
  justify-items: start;
  padding: 1.25rem;
  border: 1px solid var(--color-border-danger);
  border-radius: var(--radius-md);
  background: var(--color-feedback-danger-surface);
  color: var(--color-feedback-danger-ink);
  font-size: var(--text-sm);
}

.load-error p {
  margin: 0;
}

.empty-wrap {
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}

.pager {
  margin-block-start: 0.25rem;
}

/* --------------------------------- Filas -------------------------------- */

.cell-strong {
  display: block;
  color: var(--color-text-primary);
  font-weight: 600;
}

.cell-meta {
  display: block;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.cell-end {
  white-space: normal;
}

.row-link {
  display: block;
  color: var(--color-brand-cyan-ink);
  font-weight: 600;
  text-decoration: none;
}

.row-link:hover {
  text-decoration: underline;
}

.row-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.row-actions .btn {
  min-height: 2.25rem;
  padding: 0 0.75rem;
  font-size: var(--text-xs);
}

.row-actions .row-link {
  font-size: var(--text-xs);
}

/* ------------------------------ Responsive ------------------------------ */

@media (max-width: 48rem) {
  .toolbar {
    align-items: stretch;
  }

  .agenda-item__time {
    min-width: 0;
  }
}
</style>
