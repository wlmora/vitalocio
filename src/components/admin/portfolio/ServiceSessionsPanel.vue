<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { SESSION_STATUS_LABELS, SESSION_STATUS_TONES } from '../../../lib/admin-contract';
import type {
  NameOption,
  ServiceListDto,
  ServiceSessionDto,
  SessionListDto,
} from '../../../lib/admin-contract';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { useConfirm } from '../../../lib/composables/useConfirm';
import { useDialog } from '../../../lib/composables/useDialog';
import { useForm } from '../../../lib/composables/useForm';
import { useToast } from '../../../lib/composables/useToast';
import { formatBogotaDateTime } from '../../../lib/datetime';
import AppDialog from '../shared/AppDialog.vue';
import ConfirmDialog from '../shared/ConfirmDialog.vue';
import DataTable from '../shared/DataTable.vue';
import DateTimeField from '../shared/DateTimeField.vue';
import EmptyState from '../shared/EmptyState.vue';
import FormField from '../shared/FormField.vue';
import StatusBadge from '../shared/StatusBadge.vue';
import { Plus } from '../shared/svg';
import type { DataTableColumn } from '../shared/types';

/**
 * Sesiones programadas de un servicio (spec 02 §11.1, §12.4):
 *
 * - selector de servicio + listado por `starts_at`;
 * - programar y reprogramar (horarios en `America/Bogota` vía
 *   `DateTimeField`, que viaja en ISO UTC al servidor);
 * - marcar completada;
 * - cancelar con motivo obligatorio vía la RPC `admin_cancel_service_session`,
 *   que además cancela las reservas asociadas (§9.3).
 *
 * El solape de espacio lo revalida la base (`space_time_conflict`).
 * Los avisos usan la cola de `useToast()`, cuya región monta
 * `ServicesManager` en esta misma página.
 */

const props = defineProps<{
  services: NameOption[];
  spaces: NameOption[];
}>();

const loadApi = useApi(); // Listado de sesiones y refresco del selector.
const mutationApi = useApi(); // Programar, reprogramar, completar y cancelar.
const toast = useToast();
const { state: confirmState, confirm, onConfirm, onCancel } = useConfirm();
const { isOpen: dialogOpen, open: openDialog, close: closeDialog } = useDialog();

const options = ref<NameOption[]>([...props.services]);
const selectedId = ref(props.services[0]?.id ?? '');
const sessions = ref<ServiceSessionDto[]>([]);
const loading = ref(false);
const loadError = ref<string | null>(null);

const selectedName = computed(
  () => options.value.find((option) => option.id === selectedId.value)?.name ?? '',
);

const hasServices = computed(() => options.value.length > 0);

const columns: DataTableColumn<ServiceSessionDto>[] = [
  { key: 'startsAt', label: 'Inicio', value: (row) => formatBogotaDateTime(row.startsAt) },
  { key: 'endsAt', label: 'Fin', value: (row) => formatBogotaDateTime(row.endsAt) },
  { key: 'space', label: 'Espacio', value: (row) => row.spaceName ?? 'Sin espacio' },
  { key: 'capacity', label: 'Aforo', value: (row) => (row.capacityOverride ?? '—') },
  { key: 'status', label: 'Estado', value: (row) => SESSION_STATUS_LABELS[row.status] },
  { key: 'actions', label: 'Acciones', value: () => '' },
];

function rowKey(row: ServiceSessionDto): string {
  return row.id;
}

async function loadSessions(): Promise<void> {
  if (!selectedId.value) {
    sessions.value = [];
    return;
  }
  loading.value = true;
  loadError.value = null;
  try {
    const data = await loadApi.request<SessionListDto>(
      `/api/admin/services/${selectedId.value}/sessions`,
    );
    sessions.value = data.items;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'aborted') return;
    loadError.value =
      error instanceof Error && error.message ? error.message : 'No pudimos cargar las sesiones.';
  } finally {
    loading.value = false;
  }
}

watch(selectedId, () => {
  void loadSessions();
});

onMounted(() => {
  void loadSessions();
  window.addEventListener('admin:services-changed', refreshOptions);
});

onBeforeUnmount(() => {
  window.removeEventListener('admin:services-changed', refreshOptions);
});

/** Tras crear un servicio, el selector se recarga sin perder la selección. */
function refreshOptions(): void {
  void loadApi
    .request<ServiceListDto>('/api/admin/services?perPage=100')
    .then((data) => {
      const previous = selectedId.value;
      options.value = data.items
        .map((item) => ({ id: item.id, name: item.title }))
        .sort((a, b) => a.name.localeCompare(b.name, 'es'));
      if (!options.value.some((option) => option.id === previous)) {
        selectedId.value = options.value[0]?.id ?? '';
      }
    })
    .catch(() => {
      // El selector conserva las opciones ya cargadas.
    });
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError && error.code === 'aborted') return '';
  return error instanceof Error && error.message ? error.message : fallback;
}

/* --------------------------- Programar sesión --------------------------- */

const editingSessionId = ref<string | null>(null);

const {
  values: formValues,
  errors: formErrors,
  submitting,
  submitError,
  showSummary,
  onBlur: onFieldBlur,
  onInput: onFieldInput,
  submit,
} = useForm(
  { startsAt: '', endsAt: '', capacityOverride: '', spaceId: '', notes: '' },
  {
    rules: {
      startsAt: (v) => (v ? null : 'Selecciona la fecha y hora de inicio'),
      endsAt: (v) => {
        if (!v) return 'Selecciona la fecha y hora de fin';
        const starts = formValues.startsAt;
        if (!starts) return null; // Lo resuelve la regla de `startsAt`.
        const diff = new Date(v).getTime() - new Date(starts).getTime();
        if (diff <= 0) return 'Debe ser posterior al inicio';
        if (diff > 48 * 60 * 60 * 1000) return 'La sesión no puede durar más de 48 horas';
        return null;
      },
      // `type="number"`: Vue entrega `number` (o `''` vacío), nunca `string`.
      capacityOverride: (v) => {
        const t = String(v ?? '').trim();
        if (t === '') return null;
        return /^\d+$/.test(t) && Number(t) >= 1 ? null : 'Mínimo 1 (o vacío)';
      },
      notes: (v) => (v.length <= 2000 ? null : 'Máximo 2000 caracteres'),
    },
  },
);

function onStartsAtChange(value: string | null): void {
  formValues.startsAt = value ?? '';
  onFieldInput('startsAt');
}

function onEndsAtChange(value: string | null): void {
  formValues.endsAt = value ?? '';
  onFieldInput('endsAt');
}

/** `v-model` de `type="number"` puede entregar `number`: se normaliza a texto. */
function intOrNull(raw: string | number): number | null {
  const t = String(raw ?? '').trim();
  if (t === '') return null;
  return Number(t);
}

function resetForm(): void {
  formValues.startsAt = '';
  formValues.endsAt = '';
  formValues.capacityOverride = '';
  formValues.spaceId = '';
  formValues.notes = '';
}

function startCreate(): void {
  resetForm();
  editingSessionId.value = null;
  openDialog();
}

function startReschedule(row: ServiceSessionDto): void {
  resetForm();
  editingSessionId.value = row.id;
  formValues.startsAt = row.startsAt;
  formValues.endsAt = row.endsAt;
  formValues.capacityOverride = row.capacityOverride === null ? '' : String(row.capacityOverride);
  formValues.spaceId = row.spaceId ?? '';
  formValues.notes = row.notes ?? '';
  openDialog();
}

async function save(): Promise<void> {
  await submit(async (v) => {
    const body = {
      startsAt: v.startsAt,
      endsAt: v.endsAt,
      capacityOverride: intOrNull(v.capacityOverride),
      spaceId: v.spaceId || null,
      notes: v.notes.trim() || null,
    };

    if (editingSessionId.value !== null) {
      await mutationApi.request<ServiceSessionDto>(`/api/admin/sessions/${editingSessionId.value}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      toast.success('Sesión reprogramada');
    } else {
      await mutationApi.request<ServiceSessionDto>(
        `/api/admin/services/${selectedId.value}/sessions`,
        { method: 'POST', body: JSON.stringify(body) },
      );
      toast.success('Sesión programada');
    }

    closeDialog();
    await loadSessions();
  });
}

/* ------------------------- Completar y cancelar ------------------------- */

async function markCompleted(row: ServiceSessionDto): Promise<void> {
  try {
    await mutationApi.request<ServiceSessionDto>(`/api/admin/sessions/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'completed' }),
    });
    toast.success('Sesión marcada como completada');
    await loadSessions();
  } catch (error) {
    const message = errorMessage(error, 'No pudimos actualizar la sesión.');
    if (message) toast.error(message);
  }
}

async function requestCancel(row: ServiceSessionDto): Promise<void> {
  const result = await confirm({
    title: 'Cancelar sesión',
    message: `Se cancelará la sesión y sus reservas pendientes o confirmadas (${formatBogotaDateTime(
      row.startsAt,
    )}). Esta acción no se puede deshacer.`,
    confirmLabel: 'Cancelar sesión',
    requireReason: true,
    reasonLabel: 'Motivo de la cancelación',
  });
  if (!result.confirmed) return;

  const reason = (result.reason ?? '').trim();
  if (reason.length < 3) {
    toast.error('Escribe un motivo de al menos 3 caracteres');
    return;
  }

  try {
    const data = await mutationApi.request<{ id: string; cancelledBookings: number }>(
      `/api/admin/sessions/${row.id}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    );
    toast.success(
      data.cancelledBookings > 0
        ? `Sesión cancelada · ${data.cancelledBookings} reservas canceladas`
        : 'Sesión cancelada',
    );
    await loadSessions();
  } catch (error) {
    const message = errorMessage(error, 'No pudimos cancelar la sesión.');
    if (message) toast.error(message);
  }
}
</script>

<template>
  <section class="sessions-panel" aria-labelledby="sessions-title">
    <header class="panel-head">
      <div class="panel-head__text">
        <h2 id="sessions-title" class="panel-head__title">Sesiones programadas</h2>
        <p class="panel-head__desc">
          {{
            selectedName
              ? `Horarios de «${selectedName}» en hora de Colombia (America/Bogota).`
              : 'Selecciona un servicio para ver sus horarios.'
          }}
        </p>
      </div>

      <div class="panel-head__controls">
        <FormField label="Servicio" class="picker" v-slot="{ id, describedBy }">
          <select
            :id="id"
            v-model="selectedId"
            class="control"
            :aria-describedby="describedBy"
            :disabled="!hasServices"
          >
            <option v-if="!hasServices" value="">Sin servicios</option>
            <option v-for="opt in options" :key="opt.id" :value="opt.id">
              {{ opt.name }}
            </option>
          </select>
        </FormField>

        <button
          type="button"
          class="btn btn--primary"
          :disabled="!selectedId"
          @click="startCreate"
        >
          <Plus :size="16" aria-hidden="true" />
          Nueva sesión
        </button>
      </div>
    </header>

    <div v-if="loadError" class="load-error" role="alert">
      <p>{{ loadError }}</p>
      <button type="button" class="btn btn--ghost" @click="loadSessions">Reintentar</button>
    </div>

    <template v-else>
      <EmptyState
        v-if="!hasServices"
        title="Aún no hay servicios"
        description="Crea un servicio en el catálogo para programar sus sesiones."
      />

      <EmptyState
        v-else-if="sessions.length === 0 && !loading"
        title="Sin sesiones programadas"
        description="Programa el primer horario de este servicio para abrirlo a reservas."
      >
        <template #action>
          <button type="button" class="btn btn--primary" @click="startCreate">
            Programar sesión
          </button>
        </template>
      </EmptyState>

      <DataTable
        v-else
        :columns="columns"
        :rows="sessions"
        :row-key="rowKey"
        caption="Sesiones del servicio seleccionado"
        caption-hidden
        region-label="Sesiones del servicio seleccionado"
        :busy="loading"
      >
        <template #cell-startsAt="{ row }">
          <time :datetime="row.startsAt" class="cell-time">
            {{ formatBogotaDateTime(row.startsAt) }}
          </time>
        </template>

        <template #cell-endsAt="{ row }">
          <time :datetime="row.endsAt" class="cell-time">
            {{ formatBogotaDateTime(row.endsAt) }}
          </time>
        </template>

        <template #cell-status="{ row }">
          <StatusBadge
            :label="SESSION_STATUS_LABELS[row.status]"
            :tone="SESSION_STATUS_TONES[row.status]"
            dot
          />
        </template>

        <template #cell-actions="{ row }">
          <span v-if="row.status !== 'scheduled'" class="row-note">Sin acciones</span>
          <span v-else class="row-actions">
            <button type="button" class="btn btn--ghost" @click="startReschedule(row)">
              Reprogramar
            </button>
            <button type="button" class="btn btn--ghost" @click="markCompleted(row)">
              Completar
            </button>
            <button type="button" class="btn btn--danger-ghost" @click="requestCancel(row)">
              Cancelar
            </button>
          </span>
        </template>
      </DataTable>
    </template>

    <!-- Programar / reprogramar -->
    <AppDialog
      :open="dialogOpen"
      :title="editingSessionId === null ? 'Programar sesión' : 'Reprogramar sesión'"
      description="Los horarios se guardan en hora de Colombia y se validan contra otras ocupaciones del espacio."
      size="md"
      :dismissible="!submitting"
      @update:open="closeDialog"
    >
      <form class="form-grid" novalidate @submit.prevent="save">
        <div v-if="showSummary && submitError" class="form-summary" role="alert">
          {{ submitError }}
        </div>

        <DateTimeField
          label="Inicio"
          required
          :model-value="formValues.startsAt || null"
          :error="formErrors.startsAt"
          @update:model-value="onStartsAtChange"
        />

        <DateTimeField
          label="Fin"
          required
          :model-value="formValues.endsAt || null"
          :error="formErrors.endsAt"
          @update:model-value="onEndsAtChange"
        />

        <FormField
          label="Aforo de la sesión"
          hint="Cubre el del servicio; vacío para usarlo."
          :error="formErrors.capacityOverride"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.capacityOverride"
            class="control"
            type="number"
            min="1"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            @blur="onFieldBlur('capacityOverride')"
            @input="onFieldInput('capacityOverride')"
          />
        </FormField>

        <FormField label="Espacio" hint="Opcional; valida el solape al guardar." v-slot="{ id }">
          <select :id="id" v-model="formValues.spaceId" class="control">
            <option value="">Sin espacio</option>
            <option v-for="opt in spaces" :key="opt.id" :value="opt.id">{{ opt.name }}</option>
          </select>
        </FormField>

        <FormField
          label="Notas"
          hint="Opcional. Hasta 2000 caracteres."
          class="form-grid__wide"
          v-slot="{ id, describedBy }"
        >
          <textarea
            :id="id"
            v-model="formValues.notes"
            class="control control--area"
            rows="3"
            :aria-describedby="describedBy"
            maxlength="2000"
          ></textarea>
        </FormField>
      </form>

      <template #footer>
        <button type="button" class="btn btn--ghost" :disabled="submitting" @click="closeDialog">
          Cancelar
        </button>
        <button
          type="button"
          class="btn btn--primary"
          :aria-busy="submitting || undefined"
          :disabled="submitting"
          @click="save"
        >
          {{ editingSessionId === null ? 'Programar' : 'Guardar cambios' }}
        </button>
      </template>
    </AppDialog>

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
.sessions-panel {
  display: grid;
  gap: 1rem;
  padding: 1.125rem 1.25rem 1.25rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
}

/* -------------------------------- Cabecera ------------------------------ */

.panel-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 0.75rem;
}

.panel-head__text {
  display: grid;
  gap: 0.25rem;
  min-width: 0;
}

.panel-head__title {
  margin: 0;
  color: var(--color-text-secondary);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
}

.panel-head__desc {
  margin: 0;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.panel-head__controls {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.75rem;
}

.picker {
  min-width: 14rem;
}

/* -------------------------------- Controles ----------------------------- */

.control {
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

.control:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.control--area {
  min-height: 5rem;
  resize: vertical;
}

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

/* --------------------------------- Filas -------------------------------- */

.cell-time {
  color: var(--color-text-primary);
  white-space: nowrap;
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

.row-note {
  color: var(--color-text-muted);
  font-size: var(--text-xs);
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

/* ------------------------------ Formulario ------------------------------ */

.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
  gap: 1rem;
}

.form-grid__wide {
  grid-column: 1 / -1;
}

.form-summary {
  grid-column: 1 / -1;
  margin: 0;
  padding: 0.625rem 0.875rem;
  border: 1px solid var(--color-border-danger);
  border-radius: var(--radius-sm);
  background: var(--color-feedback-danger-surface);
  color: var(--color-feedback-danger-ink);
  font-size: var(--text-sm);
}
</style>
