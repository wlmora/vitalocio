<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { bogotaMidnightIso } from '../../../lib/datetime';
import type { SpaceKind } from '../../../lib/admin-contract';
import type {
  PortalBusySlotDto,
  PortalSpaceAvailabilityDto,
} from '../../../lib/portal-contract';
import SpaceBookingDialog from './SpaceBookingDialog.vue';

/**
 * Agenda de espacios (spec 03 §12.5.2–§12.5.3, 1C.5).
 *
 * - Isla única de `/mi-espacio/espacios` (`client:load`): el primer render
 *   lo genera Astro en SSR con las franjas ocupadas del día/espacio
 *   inicial (`portal_space_busy_slots`), así la rejilla existe en HTML
 *   antes de hidratar.
 * - Selector de fecha (`input type="date"`) + `select` de espacios; al
 *   cambiar, recarga las franjas desde `GET /api/portal/availability/spaces`
 *   (el endpoint revalida `host_partner`).
 * - Rejilla 07:00–20:00 en bloques de 30 min, hora de Bogotá. Cada franja
 *   lleva texto (“Libre” / “Ocupado” / “Pasado”), nunca solo color (§12.5.2).
 * - Franja libre → `SpaceBookingDialog` con inicio/fin preseleccionados;
 *   al cerrar el diálogo se recargan las franjas para reflejar la reserva.
 */

/** Opción de espacio que consume la agenda y el diálogo de reserva. */
interface PortalSpaceOption {
  id: string;
  name: string;
  kind: SpaceKind;
  pricePerHourCop: number | null;
  pricePerDayCop: number | null;
  minBookingMinutes: number;
}

const props = defineProps<{
  spaces: PortalSpaceOption[];
  /** Fecha civil “hoy” en Bogotá (`YYYY-MM-DD`), calculada en SSR. */
  today: string;
  /** Espacio preseleccionado por SSR (el primero del catálogo). */
  initialSpaceId: string | null;
  /** Franjas ocupadas SSR para el día/espacio inicial. */
  initialSlots: PortalBusySlotDto[];
  /** `true` si la carga SSR de franjas falló: arranca en estado de error. */
  initialSlotsFailed: boolean;
}>();

/* ------------------------------ Estado ------------------------------- */

const api = useApi();

const date = ref(props.today);
const spaceId = ref(props.initialSpaceId ?? props.spaces[0]?.id ?? '');
const slots = ref<PortalBusySlotDto[]>(props.initialSlots);
const loading = ref(false);
const failed = ref(props.initialSlotsFailed);
/** Hora actual (ms) solo tras montar: evita desajuste de hidratación. */
const nowMs = ref<number | null>(null);

const dialogOpen = ref(false);
const selection = ref<{ startsAt: string; endsAt: string } | null>(null);

/** Testigo de carrera: solo la última carga escribe el estado. */
let loadToken = 0;

const selectedSpace = computed<PortalSpaceOption | undefined>(() =>
  props.spaces.find((space) => space.id === spaceId.value),
);

onMounted(() => {
  nowMs.value = Date.now();
});

/* ------------------------------ Rejilla ------------------------------ */

const GRID_START_MINUTES = 7 * 60; // 07:00 Bogotá
const GRID_END_MINUTES = 20 * 60; // 20:00 Bogotá
const SLOT_MINUTES = 30;
const SLOT_COUNT = (GRID_END_MINUTES - GRID_START_MINUTES) / SLOT_MINUTES;

type SlotState = 'free' | 'busy' | 'past';

function slotLabel(totalMinutes: number): string {
  return `${String(Math.floor(totalMinutes / 60)).padStart(2, '0')}:${String(
    totalMinutes % 60,
  ).padStart(2, '0')}`;
}

interface GridSlot {
  startMs: number;
  endMs: number;
  /** `07:00`, `07:30`, … en hora de Bogotá. */
  label: string;
  /** Fin de la franja, para el `aria-label` del botón. */
  endLabel: string;
  state: SlotState;
}

const busyRanges = computed(() =>
  slots.value.map((slot) => ({
    startMs: Date.parse(slot.startsAt),
    endMs: Date.parse(slot.endsAt),
  })),
);

const gridSlots = computed<GridSlot[]>(() => {
  if (date.value === '') return [];
  const midnight = Date.parse(bogotaMidnightIso(date.value));
  if (!Number.isFinite(midnight)) return [];

  const now = nowMs.value;
  const result: GridSlot[] = [];

  for (let index = 0; index < SLOT_COUNT; index += 1) {
    const startMs = midnight + (GRID_START_MINUTES + index * SLOT_MINUTES) * 60_000;
    const endMs = startMs + SLOT_MINUTES * 60_000;

    const busy = busyRanges.value.some(
      (range) => range.startMs < endMs && range.endMs > startMs,
    );
    const past = now !== null && endMs <= now;

    const minutes = GRID_START_MINUTES + index * SLOT_MINUTES;
    const label = slotLabel(minutes);
    const endLabel = slotLabel(minutes + SLOT_MINUTES);

    result.push({
      startMs,
      endMs,
      label,
      endLabel,
      state: busy ? 'busy' : past ? 'past' : 'free',
    });
  }

  return result;
});

/* --------------------------- Carga de franjas ------------------------ */

async function loadSlots(): Promise<void> {
  const space = spaceId.value;
  if (space === '' || date.value === '') return;

  const token = ++loadToken;
  loading.value = true;
  failed.value = false;

  const from = bogotaMidnightIso(date.value);
  const to = new Date(Date.parse(from) + 24 * 60 * 60 * 1000).toISOString();
  const params = new URLSearchParams({ spaceId: space, from, to });

  try {
    const data = await api.request<PortalSpaceAvailabilityDto>(
      `/api/portal/availability/spaces?${params.toString()}`,
    );
    if (token !== loadToken) return;
    slots.value = data.slots;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'aborted') return;
    if (token !== loadToken) return;
    slots.value = [];
    failed.value = true;
  } finally {
    if (token === loadToken) loading.value = false;
  }
}

watch([date, spaceId], () => {
  void loadSlots();
});

/* --------------------------- Reserva (diálogo) ----------------------- */

function openSlot(slot: GridSlot): void {
  if (slot.state !== 'free') return;
  selection.value = {
    startsAt: new Date(slot.startMs).toISOString(),
    endsAt: new Date(slot.endMs).toISOString(),
  };
  dialogOpen.value = true;
}

function onDialogUpdate(open: boolean): void {
  dialogOpen.value = open;
  // Cerrar (éxito o cancelación) recarga las franjas: una reserva creada
  // debe verse como “Ocupado” sin recargar la página.
  if (!open) void loadSlots();
}
</script>

<template>
  <div class="spaces-portal">
    <div class="controls">
      <div class="control">
        <label class="control__label" for="space-date">Fecha</label>
        <input
          id="space-date"
          v-model="date"
          class="control__input"
          type="date"
          :min="today"
        />
      </div>
      <div class="control">
        <label class="control__label" for="space-select">Espacio</label>
        <select id="space-select" v-model="spaceId" class="control__input">
          <option v-for="option in spaces" :key="option.id" :value="option.id">
            {{ option.name }}
          </option>
        </select>
      </div>
    </div>

    <p class="note">
      Horas en Bogotá, bloques de 30 minutos entre 07:00 y 20:00. La reserva
      queda pendiente hasta que el equipo confirme el pago y la disponibilidad.
      <span v-if="selectedSpace" class="note__extra">
        Duración mínima: {{ selectedSpace.minBookingMinutes }} min.
      </span>
    </p>

    <ul class="legend" aria-label="Leyenda de la rejilla">
      <li class="legend__item">
        <span class="legend__swatch legend__swatch--free" aria-hidden="true" />
        Libre — toca para reservar
      </li>
      <li class="legend__item">
        <span class="legend__swatch legend__swatch--busy" aria-hidden="true" />
        Ocupado
      </li>
      <li class="legend__item">
        <span class="legend__swatch legend__swatch--past" aria-hidden="true" />
        Pasado
      </li>
    </ul>

    <p v-if="loading" class="status" role="status">Cargando disponibilidad…</p>

    <div v-if="failed" class="state" role="alert">
      <p class="state__title">No pudimos cargar la disponibilidad</p>
      <button type="button" class="state__link" @click="loadSlots">
        Intentar de nuevo
      </button>
    </div>

    <ul v-else class="grid" aria-label="Rejilla horaria del día">
      <li v-for="slot in gridSlots" :key="slot.startMs" class="grid__cell">
        <button
          v-if="slot.state === 'free'"
          type="button"
          class="slot slot--free"
          :aria-label="`Reservar de ${slot.label} a ${slot.endLabel}`"
          @click="openSlot(slot)"
        >
          <span class="slot__time">{{ slot.label }}</span>
          <span class="slot__state">Libre</span>
        </button>
        <span
          v-else
          class="slot"
          :class="slot.state === 'busy' ? 'slot--busy' : 'slot--past'"
        >
          <span class="slot__time">{{ slot.label }}</span>
          <span class="slot__state">{{ slot.state === 'busy' ? 'Ocupado' : 'Pasado' }}</span>
        </span>
      </li>
    </ul>

    <SpaceBookingDialog
      v-if="selectedSpace"
      :open="dialogOpen"
      :space-id="selectedSpace.id"
      :space-name="selectedSpace.name"
      :price-per-hour-cop="selectedSpace.pricePerHourCop"
      :price-per-day-cop="selectedSpace.pricePerDayCop"
      :initial-starts-at="selection?.startsAt ?? null"
      :initial-ends-at="selection?.endsAt ?? null"
      @update:open="onDialogUpdate"
    />
  </div>
</template>

<style scoped>
.spaces-portal {
  display: grid;
  gap: 1rem;
}

/* ------------------------------ Controles ---------------------------- */

.controls {
  display: grid;
  gap: 0.75rem;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
}

.control {
  display: grid;
  gap: 0.5rem;
}

.control__label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.control__input {
  width: 100%;
  min-height: 2.75rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font: inherit;
  font-size: var(--text-sm);
}

.control__input:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.note {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  line-height: var(--text-sm--line-height);
}

.note__extra {
  color: var(--color-text-primary);
  font-weight: 600;
}

/* ------------------------------- Leyenda ----------------------------- */

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 1.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.legend__item {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
}

.legend__swatch {
  width: 0.875rem;
  height: 0.875rem;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
}

.legend__swatch--free {
  background: var(--color-bg-surface);
}

.legend__swatch--busy {
  background: var(--color-bg-elevated);
  border-style: dashed;
  border-color: var(--color-border-subtle);
}

.legend__swatch--past {
  background: transparent;
  border-style: dotted;
  border-color: var(--color-border-subtle);
}

/* -------------------------------- Rejilla ---------------------------- */

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 7rem), 1fr));
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.grid__cell {
  min-width: 0;
}

.slot {
  display: grid;
  gap: 0.125rem;
  width: 100%;
  min-height: 3.5rem;
  padding: 0.5rem 0.625rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  text-align: start;
  font-size: var(--text-xs);
}

.slot__time {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--color-text-primary);
}

.slot__state {
  color: var(--color-text-secondary);
}

.slot--free {
  background: var(--color-bg-surface);
  cursor: pointer;
  touch-action: manipulation;
  transition:
    background-color 160ms var(--ease-organic),
    border-color 160ms var(--ease-organic);
}

.slot--free:hover {
  background: var(--color-bg-hover);
  border-color: var(--color-border-strong);
}

.slot--free:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.slot--busy {
  border-style: dashed;
  background: var(--color-bg-elevated);
}

.slot--busy .slot__time,
.slot--busy .slot__state {
  color: var(--color-text-muted);
}

.slot--past {
  border-style: dotted;
  background: transparent;
}

.slot--past .slot__time,
.slot--past .slot__state {
  color: var(--color-text-muted);
}

/* ------------------------------- Estados ----------------------------- */

.status {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.state {
  display: grid;
  gap: 0.375rem;
  justify-items: start;
  padding: 1.25rem;
  border: 1px solid var(--color-feedback-danger-border);
  border-radius: var(--radius-md);
  background: var(--color-feedback-danger-surface);
}

.state__title {
  margin: 0;
  font-weight: 600;
  color: var(--color-feedback-danger-ink);
}

.state__link {
  min-height: 2.75rem;
  display: inline-flex;
  align-items: center;
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-feedback-danger-ink);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 0.2em;
  cursor: pointer;
}

.state__link:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}
</style>
