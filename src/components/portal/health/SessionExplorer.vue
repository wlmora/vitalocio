<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { SERVICE_KIND_LABELS } from '../../../lib/admin-contract';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { formatBogotaDateTime, formatBogotaTime } from '../../../lib/datetime';
import type {
  PortalFamilyMemberDto,
  PortalServiceAvailabilityDto,
  PortalSessionAvailabilityDto,
} from '../../../lib/portal-contract';
import { CalendarPlus, Clock, MapPin } from '../../admin/shared/svg';
import BookingDialog from './BookingDialog.vue';

/**
 * Explorar experiencias (spec 03 §12.4.5).
 *
 * - Isla propia de la página `/mi-espacio/salud`: carga las sesiones
 *   `published` de los próximos días desde
 *   `GET /api/portal/availability/service-sessions` (sin Supabase en el
 *   navegador) y abre `BookingDialog` al elegir una.
 * - Cupo: `remaining === null` → “Cupo disponible” sin número (§9.4);
 *   `remaining === 0` → “Sin cupo” y botón deshabilitado.
 * - Las opciones de plan se piden dentro del diálogo, porque dependen del
 *   beneficiario y del servicio elegidos.
 */

const props = defineProps<{
  family: PortalFamilyMemberDto[];
}>();

const WINDOW_DAYS = 30;

const api = useApi();
const items = ref<PortalSessionAvailabilityDto[]>([]);
const loading = ref(true);
const failed = ref(false);

const selected = ref<PortalSessionAvailabilityDto | null>(null);
const dialogOpen = ref(false);

/** Testigo de carrera: solo la última carga escribe el estado. */
let loadToken = 0;

async function load(): Promise<void> {
  const token = ++loadToken;
  loading.value = true;
  failed.value = false;

  const from = new Date().toISOString();
  const to = new Date(Date.now() + WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const params = new URLSearchParams({ from, to });

  try {
    const result = await api.request<PortalServiceAvailabilityDto>(
      `/api/portal/availability/service-sessions?${params.toString()}`,
    );
    if (token !== loadToken) return;
    items.value = result.items;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'aborted') return;
    if (token !== loadToken) return;
    items.value = [];
    failed.value = true;
  } finally {
    if (token === loadToken) loading.value = false;
  }
}

onMounted(() => {
  void load();
});

function hasCupo(item: PortalSessionAvailabilityDto): boolean {
  return item.remaining === null || item.remaining > 0;
}

function cupoLabel(item: PortalSessionAvailabilityDto): string {
  if (item.capacity === null || item.remaining === null) return 'Cupo disponible';
  if (item.remaining <= 0) return 'Sin cupo';
  return `Quedan ${item.remaining} de ${item.capacity}`;
}

function cupoTone(item: PortalSessionAvailabilityDto): 'success' | 'info' | 'danger' {
  if (item.capacity === null || item.remaining === null) return 'info';
  return item.remaining > 0 ? 'success' : 'danger';
}

function openDialog(item: PortalSessionAvailabilityDto): void {
  if (!hasCupo(item)) return;
  selected.value = item;
  dialogOpen.value = true;
}
</script>

<template>
  <div class="explorer">
    <p v-if="loading" class="state__note" role="status">
      Cargando sesiones disponibles…
    </p>

    <div v-else-if="failed" class="state" role="alert">
      <p class="state__title">No pudimos cargar las sesiones</p>
      <button type="button" class="state__link" @click="load">Intentar de nuevo</button>
    </div>

    <div v-else-if="items.length === 0" class="state">
      <p class="state__title">No hay sesiones publicadas en los próximos días</p>
      <p class="state__note">
        Publicamos nuevas experiencias cada semana; también puedes pedir un plan a la medida.
      </p>
      <a class="state__link" href="/mi-espacio/solicitudes?intent=member">Solicitar plan</a>
    </div>

    <ul v-else class="sessions">
      <li v-for="item in items" :key="item.serviceSessionId" class="session">
        <div class="session__main">
          <p class="session__title">{{ item.serviceTitle }}</p>
          <p class="session__meta">
            <Clock :size="14" />
            {{ formatBogotaDateTime(item.startsAt) }} – {{ formatBogotaTime(item.endsAt) }}
          </p>
          <p class="session__meta">
            <MapPin :size="14" />
            {{ item.spaceName ?? 'Espacio por confirmar' }} ·
            {{ SERVICE_KIND_LABELS[item.serviceKind] }}
          </p>
        </div>

        <div class="session__side">
          <span class="chip" :data-tone="cupoTone(item)">{{ cupoLabel(item) }}</span>
          <button
            type="button"
            class="cta"
            :disabled="!hasCupo(item)"
            @click="openDialog(item)"
          >
            <CalendarPlus :size="16" />
            {{ hasCupo(item) ? 'Reservar' : 'Sin cupo' }}
          </button>
        </div>
      </li>
    </ul>

    <BookingDialog
      v-model:open="dialogOpen"
      :session="selected"
      :family="props.family"
    />
  </div>
</template>

<style scoped>
.explorer {
  display: grid;
  gap: 1rem;
}

/* ------------------------------ Estados ---------------------------- */

.state {
  display: grid;
  gap: 0.375rem;
  justify-items: start;
  padding: 1.25rem;
  border: 1px dashed var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
}

.state__title {
  margin: 0;
  font-weight: 600;
  color: var(--color-text-primary);
}

.state__note {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  line-height: var(--text-sm--line-height);
}

.state__link {
  justify-self: start;
  min-height: 2.75rem;
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-brand-cyan-ink);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 0.2em;
  cursor: pointer;
}

/* ------------------------------ Sesiones --------------------------- */

.sessions {
  display: grid;
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.session {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 1rem 1.125rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
}

.session__main {
  display: grid;
  gap: 0.25rem;
  min-width: 0;
}

.session__title {
  margin: 0;
  font-weight: 600;
  color: var(--color-text-primary);
}

.session__meta {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  line-height: var(--text-sm--line-height);
}

.session__side {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
}

/* -------------------------------- Chip ----------------------------- */

.chip {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  padding: 0.125rem 0.625rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-pill);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
  line-height: 1.6;
  white-space: nowrap;
}

.chip[data-tone='success'] {
  border-color: color-mix(in oklab, var(--color-feedback-success-ink) 40%, transparent);
  background: color-mix(in oklab, var(--color-feedback-success-ink) 10%, transparent);
  color: var(--color-feedback-success-ink);
}

.chip[data-tone='info'] {
  border-color: color-mix(in oklab, var(--color-feedback-info-ink) 40%, transparent);
  background: color-mix(in oklab, var(--color-feedback-info-ink) 10%, transparent);
  color: var(--color-feedback-info-ink);
}

.chip[data-tone='danger'] {
  border-color: color-mix(in oklab, var(--color-feedback-danger-ink) 40%, transparent);
  background: color-mix(in oklab, var(--color-feedback-danger-ink) 10%, transparent);
  color: var(--color-feedback-danger-ink);
}

/* -------------------------------- CTA ------------------------------ */

.cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-height: 2.75rem;
  padding: 0 1.125rem;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-pill);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
  touch-action: manipulation;
  transition:
    background-color 160ms var(--ease-organic),
    border-color 160ms var(--ease-organic);
}

.cta:hover:not(:disabled) {
  background: var(--color-bg-hover);
}

.cta:disabled {
  opacity: 0.55;
  cursor: default;
}
</style>
