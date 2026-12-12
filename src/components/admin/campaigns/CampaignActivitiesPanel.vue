<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ACTIVITY_STATUS_LABELS, ACTIVITY_STATUS_TONES } from '../../../lib/admin-contract';
import type {
  ActivityStatus,
  CampaignActivityDto,
  CampaignActivityListDto,
  CampaignOption,
  NameOption,
} from '../../../lib/admin-contract';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { useConfirm } from '../../../lib/composables/useConfirm';
import { useDialog } from '../../../lib/composables/useDialog';
import { useForm } from '../../../lib/composables/useForm';
import { useToast } from '../../../lib/composables/useToast';
import { bogotaDate, formatBogotaDateOnly, formatBogotaDateTime } from '../../../lib/datetime';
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
 * Actividades de una campaña empresarial (spec 02 §11.1, §12.6):
 *
 * - selector de campaña + listado por `starts_at` con filtro de estado
 *   para separar lo programado del historial de ejecución;
 * - crear, editar y reprogramar (horarios en `America/Bogota` vía
 *   `DateTimeField`, que viaja en ISO UTC al servidor);
 * - marcar completada o cancelar con confirmación (`completed` es terminal);
 * - toda fecha debe caer dentro del rango de la campaña elegido: la misma
 *   regla que el trigger `validate_activity_dates` (§6.6), anticipada aquí.
 *
 * El solape de espacio lo revalida la base (`space_time_conflict`) y los
 * avisos usan la cola de `useToast()`, cuya región monta `CampaignsManager`
 * en esta misma página.
 */

const props = defineProps<{
  campaignOptions: CampaignOption[];
  spaces: NameOption[];
  services: NameOption[];
}>();

const loadApi = useApi(); // Listado de actividades y refresco del selector.
const mutationApi = useApi(); // Crear, editar, completar y cancelar.
const toast = useToast();
const { state: confirmState, confirm, onConfirm, onCancel } = useConfirm();
const { isOpen: dialogOpen, open: openDialog, close: closeDialog } = useDialog();

const options = ref<CampaignOption[]>([...props.campaignOptions]);
const selectedId = ref(props.campaignOptions[0]?.id ?? '');
const statusFilter = ref<ActivityStatus | ''>('');
const activities = ref<CampaignActivityDto[]>([]);
const loading = ref(false);
const loadError = ref<string | null>(null);

const selectedCampaign = computed(
  () => options.value.find((option) => option.id === selectedId.value) ?? null,
);

const selectedName = computed(() => selectedCampaign.value?.name ?? '');
const hasCampaigns = computed(() => options.value.length > 0);

/** Rango civil de la campaña, para el encabezado y las reglas del formulario. */
const campaignRange = computed(() => {
  const campaign = selectedCampaign.value;
  if (!campaign) return null;
  return {
    startsOn: campaign.startsOn,
    endsOn: campaign.endsOn,
    label: `${formatBogotaDateOnly(campaign.startsOn)} → ${formatBogotaDateOnly(campaign.endsOn)}`,
    cancelled: campaign.status === 'cancelled',
  };
});

/**
 * Límites del rango en ISO UTC para `DateTimeField`: la medianoche de
 * Bogotá es 05:00 UTC y el fin del día es 04:59:59 UTC del día siguiente.
 */
const activityMinUtc = computed(() =>
  campaignRange.value ? `${campaignRange.value.startsOn}T05:00:00Z` : undefined,
);

const activityMaxUtc = computed(() => {
  const range = campaignRange.value;
  if (!range) return undefined;
  const bogotaMidnight = new Date(`${range.endsOn}T05:00:00Z`).getTime();
  return new Date(bogotaMidnight + 24 * 60 * 60 * 1000 - 1000).toISOString();
});

const statusOptions = (Object.keys(ACTIVITY_STATUS_LABELS) as ActivityStatus[]).map((key) => ({
  key,
  label: ACTIVITY_STATUS_LABELS[key],
}));

const columns: DataTableColumn<CampaignActivityDto>[] = [
  { key: 'startsAt', label: 'Inicio', value: (row) => formatBogotaDateTime(row.startsAt) },
  { key: 'endsAt', label: 'Fin', value: (row) => formatBogotaDateTime(row.endsAt) },
  { key: 'title', label: 'Actividad', value: (row) => row.title },
  {
    key: 'place',
    label: 'Lugar',
    value: (row) => row.spaceName ?? row.locationText ?? 'Sin lugar',
  },
  { key: 'capacity', label: 'Cupo', value: (row) => (row.capacity === null ? '—' : String(row.capacity)) },
  { key: 'status', label: 'Estado', value: (row) => ACTIVITY_STATUS_LABELS[row.status] },
  { key: 'actions', label: 'Acciones', value: () => '' },
];

function rowKey(row: CampaignActivityDto): string {
  return row.id;
}

async function loadActivities(): Promise<void> {
  if (!selectedId.value) {
    activities.value = [];
    return;
  }
  loading.value = true;
  loadError.value = null;
  try {
    const suffix = statusFilter.value ? `?status=${statusFilter.value}` : '';
    const data = await loadApi.request<CampaignActivityListDto>(
      `/api/admin/campaigns/${selectedId.value}/activities${suffix}`,
    );
    activities.value = data.items;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'aborted') return;
    loadError.value =
      error instanceof Error && error.message ? error.message : 'No pudimos cargar las actividades.';
  } finally {
    loading.value = false;
  }
}

function onStatusFilterChange(event: Event): void {
  statusFilter.value = (event.target as HTMLSelectElement).value as ActivityStatus | '';
  void loadActivities();
}

watch([selectedId, statusFilter], () => {
  void loadActivities();
});

onMounted(() => {
  void loadActivities();
  window.addEventListener('admin:campaigns-changed', refreshOptions);
});

onBeforeUnmount(() => {
  window.removeEventListener('admin:campaigns-changed', refreshOptions);
});

/** Tras crear o editar una campaña, el selector se recarga sin perder la selección. */
function refreshOptions(): void {
  void loadApi
    .request<{ items: CampaignOption[] }>('/api/admin/campaigns?perPage=100')
    .then((data) => {
      const previous = selectedId.value;
      options.value = data.items;
      // Si la selección sigue existiendo, el watcher no dispara: no hay
      // nada nuevo que cargar; si desaparece, el watcher recarga por sí solo.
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

/* --------------------------- Crear y editar ----------------------------- */

const editingId = ref<string | null>(null);
/** Una actividad `cancelled` que se vuelve a guardar reprograma (`→ scheduled`). */
const reactivating = ref(false);

/** ¿Una fecha ISO UTC cae dentro del rango civil de la campaña? */
function withinCampaign(iso: string): boolean {
  const range = campaignRange.value;
  if (!range) return true;
  const day = bogotaDate(new Date(iso));
  return day >= range.startsOn && day <= range.endsOn;
}

const {
  values: formValues,
  errors: formErrors,
  submitting,
  submitError,
  showSummary,
  onBlur: onFieldBlur,
  onInput: onFieldInput,
  validateField,
  submit,
} = useForm(
  { title: '', serviceId: '', spaceId: '', locationText: '', startsAt: '', endsAt: '', capacity: '', description: '' },
  {
    rules: {
      title: (v) => (v.trim().length >= 3 ? null : 'Mínimo 3 caracteres'),
      startsAt: (v) => {
        if (!v) return 'Selecciona la fecha y hora de inicio';
        if (!withinCampaign(v)) return 'Debe caer dentro del rango de la campaña';
        return null;
      },
      endsAt: (v) => {
        if (!v) return 'Selecciona la fecha y hora de fin';
        const starts = formValues.startsAt;
        if (starts && new Date(v).getTime() <= new Date(starts).getTime()) {
          return 'Debe ser posterior al inicio';
        }
        if (!withinCampaign(v)) return 'Debe caer dentro del rango de la campaña';
        return null;
      },
      locationText: (v) => {
        if (formValues.spaceId.trim() !== '') return null; // El espacio ya cubre la regla.
        return v.trim().length >= 3 ? null : 'Indica un espacio o una ubicación';
      },
      // `type="number"`: Vue entrega `number` (o `''` vacío), nunca `string`.
      capacity: (v) => {
        const t = String(v ?? '').trim();
        if (t === '') return null;
        return /^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= 5000
          ? null
          : 'Entre 1 y 5000 personas';
      },
      description: (v) => (v.trim().length <= 4000 ? null : 'Máximo 4000 caracteres'),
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

/** Elegir un espacio levanta la exigencia de ubicación libre. */
function onSpaceChange(): void {
  if (formValues.spaceId.trim() !== '' && formErrors.locationText) validateField('locationText');
}

/** `v-model` de `type="number"` puede entregar `number`: se normaliza a texto. */
function intOrNull(raw: string | number): number | null {
  const t = String(raw ?? '').trim();
  if (t === '') return null;
  return Number(t);
}

function resetForm(): void {
  formValues.title = '';
  formValues.serviceId = '';
  formValues.spaceId = '';
  formValues.locationText = '';
  formValues.startsAt = '';
  formValues.endsAt = '';
  formValues.capacity = '';
  formValues.description = '';
  reactivating.value = false;
}

function startCreate(): void {
  resetForm();
  editingId.value = null;
  openDialog();
}

function startEdit(row: CampaignActivityDto): void {
  resetForm();
  editingId.value = row.id;
  formValues.title = row.title;
  formValues.serviceId = row.serviceId ?? '';
  formValues.spaceId = row.spaceId ?? '';
  formValues.locationText = row.locationText ?? '';
  formValues.startsAt = row.startsAt;
  formValues.endsAt = row.endsAt;
  formValues.capacity = row.capacity === null ? '' : String(row.capacity);
  formValues.description = row.description ?? '';
  reactivating.value = row.status === 'cancelled';
  openDialog();
}

async function save(): Promise<void> {
  await submit(async (v) => {
    const body: Record<string, unknown> = {
      title: v.title.trim(),
      serviceId: v.serviceId || null,
      spaceId: v.spaceId || null,
      locationText: v.locationText.trim() || null,
      startsAt: v.startsAt,
      endsAt: v.endsAt,
      capacity: intOrNull(v.capacity),
      description: v.description.trim() || null,
    };
    if (reactivating.value) body.status = 'scheduled';

    if (editingId.value !== null) {
      await mutationApi.request<CampaignActivityDto>(
        `/api/admin/campaign-activities/${editingId.value}`,
        { method: 'PATCH', body: JSON.stringify(body) },
      );
      toast.success(reactivating.value ? 'Actividad reprogramada' : 'Actividad actualizada');
    } else {
      await mutationApi.request<CampaignActivityDto>(
        `/api/admin/campaigns/${selectedId.value}/activities`,
        { method: 'POST', body: JSON.stringify(body) },
      );
      toast.success('Actividad programada');
    }

    closeDialog();
    await loadActivities();
  });
}

/* ------------------------- Completar y cancelar ------------------------- */

async function markCompleted(row: CampaignActivityDto): Promise<void> {
  try {
    await mutationApi.request<CampaignActivityDto>(`/api/admin/campaign-activities/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'completed' }),
    });
    toast.success('Actividad marcada como completada');
    await loadActivities();
  } catch (error) {
    const message = errorMessage(error, 'No pudimos actualizar la actividad.');
    if (message) toast.error(message);
  }
}

async function requestCancel(row: CampaignActivityDto): Promise<void> {
  const result = await confirm({
    title: 'Cancelar actividad',
    message: `Se cancelará «${row.title}» (${formatBogotaDateTime(row.startsAt)}) y quedará libre su franja en el espacio. Esta acción no se puede deshacer.`,
    confirmLabel: 'Cancelar actividad',
  });
  if (!result.confirmed) return;

  try {
    await mutationApi.request<CampaignActivityDto>(`/api/admin/campaign-activities/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'cancelled' }),
    });
    toast.success('Actividad cancelada');
    await loadActivities();
  } catch (error) {
    const message = errorMessage(error, 'No pudimos cancelar la actividad.');
    if (message) toast.error(message);
  }
}
</script>

<template>
  <section class="activities-panel" aria-labelledby="activities-title">
    <header class="panel-head">
      <div class="panel-head__text">
        <h2 id="activities-title" class="panel-head__title">Actividades de la campaña</h2>
        <p class="panel-head__desc">
          <template v-if="selectedName">
            «{{ selectedName }}»
            <template v-if="campaignRange"> · rango {{ campaignRange.label }}</template>
            · hora de Colombia (America/Bogota).
          </template>
          <template v-else>Selecciona una campaña para ver sus actividades.</template>
        </p>
      </div>

      <div class="panel-head__controls">
        <FormField label="Campaña" class="picker" v-slot="{ id, describedBy }">
          <select
            :id="id"
            v-model="selectedId"
            class="control"
            :aria-describedby="describedBy"
            :disabled="!hasCampaigns"
          >
            <option v-if="!hasCampaigns" value="">Sin campañas</option>
            <option v-for="opt in options" :key="opt.id" :value="opt.id">
              {{ opt.name }}
            </option>
          </select>
        </FormField>

        <FormField label="Ver" v-slot="{ id }">
          <select
            :id="id"
            :value="statusFilter"
            class="control control--compact"
            @change="onStatusFilterChange"
          >
            <option value="">Todas</option>
            <option v-for="opt in statusOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <button
          type="button"
          class="btn btn--primary"
          :disabled="!selectedId || campaignRange?.cancelled"
          :title="campaignRange?.cancelled ? 'La campaña está cancelada' : undefined"
          @click="startCreate"
        >
          <Plus :size="16" aria-hidden="true" />
          Nueva actividad
        </button>
      </div>
    </header>

    <div v-if="loadError" class="load-error" role="alert">
      <p>{{ loadError }}</p>
      <button type="button" class="btn btn--ghost" @click="loadActivities">Reintentar</button>
    </div>

    <template v-else>
      <EmptyState
        v-if="!hasCampaigns"
        title="Aún no hay campañas"
        description="Crea una campaña en el listado superior para programar sus actividades."
      />

      <EmptyState
        v-else-if="activities.length === 0 && !loading"
        :title="statusFilter ? 'Sin actividades con ese estado' : 'Sin actividades programadas'"
        :description="
          statusFilter
            ? 'Cambia el filtro para ver el resto del historial de la campaña.'
            : 'Programa la primera actividad de esta campaña, en sede o en sitio.'
        "
      >
        <template v-if="!statusFilter" #action>
          <button
            type="button"
            class="btn btn--primary"
            :disabled="campaignRange?.cancelled"
            @click="startCreate"
          >
            Programar actividad
          </button>
        </template>
      </EmptyState>

      <DataTable
        v-else
        :columns="columns"
        :rows="activities"
        :row-key="rowKey"
        caption="Actividades de la campaña seleccionada"
        caption-hidden
        region-label="Actividades de la campaña seleccionada"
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

        <template #cell-title="{ row }">
          <span class="row-title">{{ row.title }}</span>
          <span v-if="row.serviceName" class="row-note">Servicio: {{ row.serviceName }}</span>
          <span v-else-if="row.description" class="row-note">{{ row.description }}</span>
        </template>

        <template #cell-status="{ row }">
          <StatusBadge
            :label="ACTIVITY_STATUS_LABELS[row.status]"
            :tone="ACTIVITY_STATUS_TONES[row.status]"
            dot
          />
        </template>

        <template #cell-actions="{ row }">
          <span v-if="row.status === 'completed'" class="row-note">Sin acciones</span>
          <span v-else class="row-actions">
            <button type="button" class="btn btn--ghost" @click="startEdit(row)">
              {{ row.status === 'cancelled' ? 'Reprogramar' : 'Editar' }}
            </button>
            <button
              v-if="row.status === 'scheduled'"
              type="button"
              class="btn btn--ghost"
              @click="markCompleted(row)"
            >
              Completar
            </button>
            <button
              v-if="row.status === 'scheduled'"
              type="button"
              class="btn btn--danger-ghost"
              @click="requestCancel(row)"
            >
              Cancelar
            </button>
          </span>
        </template>
      </DataTable>
    </template>

    <!-- Crear / editar / reprogramar -->
    <AppDialog
      :open="dialogOpen"
      :title="editingId === null ? 'Programar actividad' : reactivating ? 'Reprogramar actividad' : 'Editar actividad'"
      description="La actividad debe caer dentro del rango de la campaña; si eliges un espacio, su disponibilidad se valida al guardar."
      size="lg"
      :dismissible="!submitting"
      @update:open="closeDialog"
    >
      <form class="form-grid" novalidate @submit.prevent="save">
        <div v-if="showSummary && submitError" class="form-summary" role="alert">
          {{ submitError }}
        </div>

        <FormField
          label="Título de la actividad"
          required
          class="form-grid__wide"
          :error="formErrors.title"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.title"
            class="control"
            placeholder="Jornada de bienestar en la sede del cliente"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            required
            @blur="onFieldBlur('title')"
            @input="onFieldInput('title')"
          />
        </FormField>

        <DateTimeField
          label="Inicio"
          required
          :model-value="formValues.startsAt || null"
          :error="formErrors.startsAt"
          :min="activityMinUtc"
          :max="activityMaxUtc"
          @update:model-value="onStartsAtChange"
        />

        <DateTimeField
          label="Fin"
          required
          :model-value="formValues.endsAt || null"
          :error="formErrors.endsAt"
          :min="activityMinUtc"
          :max="activityMaxUtc"
          @update:model-value="onEndsAtChange"
        />

        <FormField label="Servicio asociado" hint="Opcional: enlaza con el catálogo." v-slot="{ id }">
          <select :id="id" v-model="formValues.serviceId" class="control">
            <option value="">Sin servicio asociado</option>
            <option v-for="opt in props.services" :key="opt.id" :value="opt.id">
              {{ opt.name }}
            </option>
          </select>
        </FormField>

        <FormField
          label="Espacio"
          hint="Opcional; valida el solape al guardar."
          v-slot="{ id }"
        >
          <select
            :id="id"
            v-model="formValues.spaceId"
            class="control"
            @change="onSpaceChange"
          >
            <option value="">Sin espacio</option>
            <option v-for="opt in props.spaces" :key="opt.id" :value="opt.id">
              {{ opt.name }}
            </option>
          </select>
        </FormField>

        <FormField
          label="Ubicación o modalidad"
          hint="Si no hay espacio: dirección, ciudad o «virtual»."
          :error="formErrors.locationText"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.locationText"
            class="control"
            placeholder="Sede del cliente · Bogotá"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            maxlength="300"
            @blur="onFieldBlur('locationText')"
            @input="onFieldInput('locationText')"
          />
        </FormField>

        <FormField
          label="Cupo"
          hint="Entre 1 y 5000; vacío si no aplica."
          :error="formErrors.capacity"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.capacity"
            class="control"
            type="number"
            min="1"
            max="5000"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            @blur="onFieldBlur('capacity')"
            @input="onFieldInput('capacity')"
          />
        </FormField>

        <FormField
          label="Descripción"
          hint="Opcional. Hasta 4000 caracteres."
          class="form-grid__wide"
          :error="formErrors.description"
          v-slot="{ id, describedBy, invalid }"
        >
          <textarea
            :id="id"
            v-model="formValues.description"
            class="control control--area"
            rows="3"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            maxlength="4000"
            @blur="onFieldBlur('description')"
            @input="onFieldInput('description')"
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
          {{ editingId === null ? 'Programar' : 'Guardar cambios' }}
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
.activities-panel {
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

.control--compact {
  min-width: 9rem;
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

/* --------------------------------- Filas -------------------------------- */

.cell-time {
  font-variant-numeric: tabular-nums;
}

.row-title {
  display: block;
  color: var(--color-text-primary);
  font-weight: 600;
}

.row-note {
  display: block;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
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
