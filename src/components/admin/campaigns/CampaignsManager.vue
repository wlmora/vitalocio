<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import {
  CAMPAIGN_STATUS_LABELS,
  CAMPAIGN_STATUS_TONES,
  formatCop,
} from '../../../lib/admin-contract';
import type {
  CampaignDto,
  CampaignListDto,
  CampaignStatus,
  NameOption,
  UserProfileDto,
  UserListDto,
} from '../../../lib/admin-contract';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { useConfirm } from '../../../lib/composables/useConfirm';
import { useDialog } from '../../../lib/composables/useDialog';
import { useForm } from '../../../lib/composables/useForm';
import { useToast } from '../../../lib/composables/useToast';
import { useUrlFilters } from '../../../lib/composables/useUrlFilters';
import { formatBogotaDateOnly } from '../../../lib/datetime';
import AppDialog from '../shared/AppDialog.vue';
import ConfirmDialog from '../shared/ConfirmDialog.vue';
import CurrencyInput from '../shared/CurrencyInput.vue';
import DataTable from '../shared/DataTable.vue';
import EmptyState from '../shared/EmptyState.vue';
import FormField from '../shared/FormField.vue';
import PaginationNav from '../shared/PaginationNav.vue';
import StatusBadge from '../shared/StatusBadge.vue';
import ToastRegion from '../shared/ToastRegion.vue';
import { Plus } from '../shared/svg';
import type { DataTableColumn } from '../shared/types';

/**
 * Catálogo de campañas empresariales (spec 02 §11.1, §12.6): filtros de
 * búsqueda, estado y paginación sincronizados con la URL; creación y
 * edición de campañas vinculadas a usuarios `corporate_client`; y las dos
 * transiciones de estado con confirmación (cancelar y reactivar).
 *
 * - Los filtros llevan prefijo `c` (`cq`, `cstatus`, `cpage`) porque el
 *   catálogo y el panel de actividades comparten `/admin/campanas`; la API,
 *   en cambio, recibe las claves semánticas `q`, `status`, `page`.
 * - Tras cada alta o edición se emite `admin:campaigns-changed` para que
 *   `CampaignActivitiesPanel` refresque su selector de campañas.
 * - Esta isla monta también `ToastRegion`: la cola de avisos es única por
 *   módulo y el panel la reutiliza sin duplicar la región.
 */

const props = defineProps<{
  initial: CampaignListDto | null;
  spaces: NameOption[];
}>();

const { filters, apply, reset } = useUrlFilters({ cq: '', cstatus: '', cpage: '1' });
const listApi = useApi(); // Carga del catálogo.
const mutationApi = useApi(); // Altas, ediciones y cambios de estado.
const searchApi = useApi(); // Buscador de representantes corporativos.
const toast = useToast();
const { state: confirmState, confirm, onConfirm, onCancel } = useConfirm();
const { isOpen: dialogOpen, open: openDialog, close: closeDialog } = useDialog();

const items = ref<CampaignDto[]>(props.initial?.items ?? []);
const page = ref(props.initial?.page ?? 1);
const perPage = ref(props.initial?.perPage ?? 25);
const total = ref(props.initial?.total ?? 0);
const loading = ref(false);
const loadError = ref<string | null>(null);

/** Copia editable de `filters.cq` para no consultar en cada tecla. */
const draftQ = ref(filters.cq ?? '');

const pages = computed(() => Math.max(1, Math.ceil(total.value / perPage.value)));
const hasActiveFilters = computed(() => Boolean(filters.cq || filters.cstatus));

const statusOptions = (Object.keys(CAMPAIGN_STATUS_LABELS) as CampaignStatus[]).map((key) => ({
  key,
  label: CAMPAIGN_STATUS_LABELS[key],
}));

const columns: DataTableColumn<CampaignDto>[] = [
  { key: 'name', label: 'Campaña', value: (row) => row.name },
  { key: 'client', label: 'Empresa', value: (row) => row.corporateName },
  { key: 'range', label: 'Rango', value: (row) => `${row.startsOn} → ${row.endsOn}` },
  { key: 'budget', label: 'Presupuesto', value: (row) => formatCop(row.budgetCop), align: 'end' },
  { key: 'status', label: 'Estado', value: (row) => CAMPAIGN_STATUS_LABELS[row.status] },
  { key: 'actions', label: 'Acciones', value: () => '' },
];

/** Filtros que viajan al fallback GET sin JS (claves del catálogo). */
const paginationParams = computed(() => {
  const params: Record<string, string> = {};
  if (filters.cq) params.cq = filters.cq;
  if (filters.cstatus) params.cstatus = filters.cstatus;
  return params;
});

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = null;
  try {
    const params = new URLSearchParams();
    if (filters.cq) params.set('q', filters.cq);
    if (filters.cstatus) params.set('status', filters.cstatus);
    const targetPage = filters.cpage ?? '1';
    if (Number(targetPage) > 1) params.set('page', targetPage);

    const data = await listApi.request<CampaignListDto>(`/api/admin/campaigns?${params.toString()}`);
    items.value = data.items;
    page.value = data.page;
    perPage.value = data.perPage;
    total.value = data.total;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'aborted') return;
    loadError.value =
      error instanceof Error && error.message ? error.message : 'No pudimos cargar las campañas.';
  } finally {
    loading.value = false;
  }
}

// Un solo watcher: sincroniza el borrador y recarga ante cambios de filtro
// (`apply`) o del historial (`popstate`).
watch(filters, () => {
  draftQ.value = filters.cq ?? '';
  void load();
});

onMounted(() => {
  if (props.initial === null) void load(); // El SSR falló: reintenta al montar.
});

function onFilterSubmit(): void {
  apply({ cq: draftQ.value.trim(), cpage: '1' });
}

function onStatusFilterChange(event: Event): void {
  apply({ cstatus: (event.target as HTMLSelectElement).value, cpage: '1' });
}

function clearFilters(): void {
  draftQ.value = '';
  reset(); // Defaults + URL limpia → el watcher recarga.
}

function goToPage(target: number): void {
  apply({ cpage: String(target) });
}

function rowKey(row: CampaignDto): string {
  return row.id;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError && error.code === 'aborted') return '';
  return error instanceof Error && error.message ? error.message : fallback;
}

function replaceRow(updated: CampaignDto): void {
  const index = items.value.findIndex((item) => item.id === updated.id);
  if (index >= 0) items.value[index] = updated;
}

/** El panel de actividades recarga su selector de campañas. */
function announceChange(): void {
  window.dispatchEvent(new CustomEvent('admin:campaigns-changed'));
}

/* --------------------------- Cancelar / reactivar ------------------------ */

async function requestCancel(row: CampaignDto): Promise<void> {
  const result = await confirm({
    title: 'Cancelar campaña',
    message: `Se cancelará «${row.name}». Las actividades ya programadas conservan su historial y la campaña deja de admitir actividades nuevas.`,
    confirmLabel: 'Cancelar campaña',
  });
  if (!result.confirmed) return;

  try {
    const updated = await mutationApi.request<CampaignDto>(`/api/admin/campaigns/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'cancelled' }),
    });
    replaceRow(updated);
    toast.success('Campaña cancelada');
    announceChange();
  } catch (error) {
    const message = errorMessage(error, 'No pudimos cancelar la campaña.');
    if (message) toast.error(message);
  }
}

async function requestReactivate(row: CampaignDto): Promise<void> {
  const result = await confirm({
    title: 'Reactivar campaña',
    message: `«${row.name}» volverá a borrador para que puedas editarla y reprogramar sus actividades.`,
    confirmLabel: 'Reactivar',
  });
  if (!result.confirmed) return;

  try {
    const updated = await mutationApi.request<CampaignDto>(`/api/admin/campaigns/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'draft' }),
    });
    replaceRow(updated);
    toast.success('Campaña reactivada');
    announceChange();
  } catch (error) {
    const message = errorMessage(error, 'No pudimos reactivar la campaña.');
    if (message) toast.error(message);
  }
}

/* -------------------------- Creación y edición -------------------------- */

const editingId = ref<string | null>(null);
const priceCop = ref<number | null>(null);
const draftStatus = ref<CampaignStatus>('draft');

/** Texto visible del representante corporativo en el formulario. */
function ownerLabelOf(profile: UserProfileDto): string {
  const detail = profile.organizationName ?? profile.email ?? 'sin correo';
  return `${profile.firstName} ${profile.lastName} — ${detail}`;
}

const ownerResults = ref<UserProfileDto[]>([]);
/**
 * Perfiles ya vistos: la etiqueta completa ("Nombre — detalle") no matchea
 * `ilike` en el servidor, así que una búsqueda posterior devolvería `[]` y
 * borraría la selección. La caché la mantiene resoluble.
 */
const ownerSeen = ref<UserProfileDto[]>([]);
const ownerInitialLabel = ref('');
const ownerInitialId = ref<string | null>(null);
let searchTimer: ReturnType<typeof setTimeout> | null = null;

/** Une por `id`: lo ya conocido nunca se pierde por una búsqueda vacía. */
function mergeProfiles(known: UserProfileDto[], items: UserProfileDto[]): UserProfileDto[] {
  const ids = new Set(known.map((item) => item.id));
  const fresh = items.filter((item) => !ids.has(item.id));
  return fresh.length > 0 ? [...known, ...fresh] : known;
}

const labelToOwnerId = computed(() => {
  const map = new Map<string, UserProfileDto>();
  for (const item of ownerSeen.value) map.set(ownerLabelOf(item), item);
  for (const item of ownerResults.value) map.set(ownerLabelOf(item), item);
  return map;
});

async function searchOwners(term: string): Promise<void> {
  try {
    const data = await searchApi.request<UserListDto>(
      `/api/admin/users?q=${encodeURIComponent(term)}&category=corporate_client&perPage=8`,
    );
    ownerResults.value = data.items;
    ownerSeen.value = mergeProfiles(ownerSeen.value, data.items);
  } catch {
    // El picker no bloquea el formulario: se conservan los últimos resultados.
  }
}

function scheduleOwnerSearch(term: string): void {
  if (searchTimer !== null) clearTimeout(searchTimer);
  const trimmed = term.trim();
  if (trimmed.length < 2) return;
  searchTimer = setTimeout(() => void searchOwners(trimmed), 250);
}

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
  {
    name: '',
    ownerLabel: '',
    startsOn: '',
    endsOn: '',
    spaceId: '',
    description: '',
  },
  {
    rules: {
      name: (v) => (v.trim().length >= 3 ? null : 'Mínimo 3 caracteres'),
      ownerLabel: (v) => {
        const label = v.trim();
        if (label === '') return 'Selecciona un representante de la lista';
        if (labelToOwnerId.value.has(label)) return null;
        if (ownerInitialId.value !== null && label === ownerInitialLabel.value) return null;
        return 'Selecciona un representante de la lista';
      },
      startsOn: (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? null : 'Selecciona la fecha de inicio'),
      endsOn: (v) => {
        const t = v.trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return 'Selecciona la fecha de fin';
        const start = formValues.startsOn.trim();
        if (start !== '' && t < start) return 'No puede terminar antes de iniciar';
        return null;
      },
      description: (v) => (v.trim().length <= 8000 ? null : 'Máximo 8000 caracteres'),
    },
  },
);

// Búsqueda del representante corporativo con debounce (250 ms), como en el
// resto de pickers de perfiles.
watch(
  () => formValues.ownerLabel,
  (value) => {
    // Etiqueta exacta ya resuelta: no buscar, porque la consulta con la
    // etiqueta completa no encontraría nada y vaciaría las opciones.
    if (value.trim() !== '' && labelToOwnerId.value.has(value.trim())) return;
    scheduleOwnerSearch(value);
  },
);

function resetForm(): void {
  formValues.name = '';
  formValues.ownerLabel = '';
  formValues.startsOn = '';
  formValues.endsOn = '';
  formValues.spaceId = '';
  formValues.description = '';
  draftStatus.value = 'draft';
  priceCop.value = null;
  ownerInitialLabel.value = '';
  ownerInitialId.value = null;
}

function startCreate(event: Event): void {
  resetForm();
  editingId.value = null;
  openDialog(event);
}

function startEdit(row: CampaignDto): void {
  resetForm();
  editingId.value = row.id;
  formValues.name = row.name;
  formValues.startsOn = row.startsOn;
  formValues.endsOn = row.endsOn;
  formValues.spaceId = row.spaceId ?? '';
  formValues.description = row.description ?? '';
  draftStatus.value = row.status;
  priceCop.value = row.budgetCop;
  // El representante actual ya no necesita aparecer en los resultados.
  ownerInitialLabel.value = row.corporateName;
  ownerInitialId.value = row.corporateProfileId;
  formValues.ownerLabel = row.corporateName;
  openDialog(event);
}

async function save(): Promise<void> {
  await submit(async (v) => {
    const label = v.ownerLabel.trim();
    const match = labelToOwnerId.value.get(label);
    const corporateProfileId = match?.id ?? ownerInitialId.value;
    if (corporateProfileId === null) {
      throw new Error('Selecciona un representante de la lista');
    }

    const body = {
      name: v.name.trim(),
      corporateProfileId,
      startsOn: v.startsOn.trim(),
      endsOn: v.endsOn.trim(),
      status: draftStatus.value,
      budgetCop: priceCop.value,
      spaceId: v.spaceId || null,
      description: v.description.trim() || null,
    };

    if (editingId.value !== null) {
      const updated = await mutationApi.request<CampaignDto>(
        `/api/admin/campaigns/${editingId.value}`,
        { method: 'PATCH', body: JSON.stringify(body) },
      );
      replaceRow(updated);
      toast.success('Campaña actualizada');
      announceChange();
      closeDialog();
      return;
    }

    await mutationApi.request<CampaignDto>('/api/admin/campaigns', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    toast.success('Campaña creada');
    announceChange();
    closeDialog();
    await load();
  });
}
</script>

<template>
  <section class="campaigns" aria-label="Campañas empresariales">
    <ToastRegion />

    <div class="toolbar">
      <form class="filters" method="get" @submit.prevent="onFilterSubmit">
        <FormField label="Buscar" class="filters__search" v-slot="{ id, describedBy }">
          <input
            :id="id"
            v-model="draftQ"
            name="cq"
            type="search"
            class="control"
            placeholder="Campaña, descripción o empresa"
            :aria-describedby="describedBy"
            autocomplete="off"
          />
        </FormField>

        <FormField label="Estado" v-slot="{ id }">
          <select
            :id="id"
            :value="filters.cstatus"
            name="cstatus"
            class="control"
            @change="onStatusFilterChange"
          >
            <option value="">Todos</option>
            <option v-for="opt in statusOptions" :key="opt.key" :value="opt.key">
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

      <button type="button" class="btn btn--primary toolbar__create" @click="startCreate">
        <Plus :size="16" aria-hidden="true" />
        Nueva campaña
      </button>
    </div>

    <div v-if="loadError" class="load-error" role="alert">
      <p>{{ loadError }}</p>
      <button type="button" class="btn btn--ghost" @click="load">Reintentar</button>
    </div>

    <template v-else>
      <DataTable
        v-if="items.length > 0 || loading"
        :columns="columns"
        :rows="items"
        :row-key="rowKey"
        caption="Campañas empresariales"
        caption-hidden
        region-label="Campañas empresariales"
        :busy="loading"
      >
        <template #cell-name="{ row }">
          <span class="row-title">{{ row.name }}</span>
          <span v-if="row.description" class="row-note">{{ row.description }}</span>
          <span v-else-if="row.spaceName" class="row-note">Espacio base: {{ row.spaceName }}</span>
        </template>

        <template #cell-client="{ row }">
          <span class="row-title">{{ row.corporateName }}</span>
          <span v-if="row.organizationName" class="row-note">{{ row.organizationName }}</span>
          <span v-else class="row-note">{{ row.activitiesCount }} actividad(es)</span>
        </template>

        <template #cell-range="{ row }">
          <span class="row-price">{{ formatBogotaDateOnly(row.startsOn) }}</span>
          <span class="row-note">hasta {{ formatBogotaDateOnly(row.endsOn) }}</span>
        </template>

        <template #cell-budget="{ row }">
          <span class="row-price">{{ formatCop(row.budgetCop) }}</span>
          <span class="row-note">presupuesto</span>
        </template>

        <template #cell-status="{ row }">
          <StatusBadge
            :label="CAMPAIGN_STATUS_LABELS[row.status]"
            :tone="CAMPAIGN_STATUS_TONES[row.status]"
            dot
          />
        </template>

        <template #cell-actions="{ row }">
          <span class="row-actions">
            <button type="button" class="btn btn--ghost" @click="startEdit(row)">
              Editar
            </button>
            <button
              v-if="row.status !== 'cancelled'"
              type="button"
              class="btn btn--danger-ghost"
              @click="requestCancel(row)"
            >
              Cancelar
            </button>
            <button
              v-else
              type="button"
              class="btn btn--ghost"
              @click="requestReactivate(row)"
            >
              Reactivar
            </button>
          </span>
        </template>
      </DataTable>

      <div v-else class="empty-wrap">
        <EmptyState
          v-if="hasActiveFilters"
          title="Sin resultados"
          description="Ninguna campaña coincide con los filtros actuales."
        >
          <template #action>
            <button type="button" class="btn btn--ghost" @click="clearFilters">
              Limpiar filtros
            </button>
          </template>
        </EmptyState>
        <EmptyState
          v-else
          title="Aún no hay campañas"
          description="Crea la primera campaña de una empresa para programar sus actividades extramurales."
        >
          <template #action>
            <button type="button" class="btn btn--primary" @click="startCreate($event)">
              Nueva campaña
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
        label="Paginación de campañas"
        @navigate="goToPage"
      />
    </template>

    <!-- Creación / edición -->
    <AppDialog
      :open="dialogOpen"
      :title="editingId === null ? 'Nueva campaña' : 'Editar campaña'"
      description="La campaña pertenece a un cliente con categoría de empresa; sus actividades se programan en el panel inferior."
      size="lg"
      :dismissible="!submitting"
      @update:open="closeDialog"
    >
      <form class="form-grid" novalidate @submit.prevent="save">
        <div v-if="showSummary && submitError" class="form-summary" role="alert">
          {{ submitError }}
        </div>

        <FormField
          label="Nombre de la campaña"
          required
          class="form-grid__wide"
          :error="formErrors.name"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.name"
            class="control"
            placeholder="Jornada de bienestar 2026"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            required
            @blur="onFieldBlur('name')"
            @input="onFieldInput('name')"
          />
        </FormField>

        <FormField
          label="Representante corporativo"
          hint="Busca por nombre o empresa; debe tener la categoría de empresa."
          class="form-grid__wide"
          required
          :error="formErrors.ownerLabel"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.ownerLabel"
            class="control"
            list="campaign-owner-picker"
            placeholder="Nombre o empresa del representante"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            autocomplete="off"
            required
            @blur="onFieldBlur('ownerLabel')"
            @input="onFieldInput('ownerLabel')"
          />
          <datalist id="campaign-owner-picker">
            <option v-for="item in ownerResults" :key="item.id" :value="ownerLabelOf(item)" />
          </datalist>
        </FormField>

        <FormField
          label="Inicio"
          required
          :error="formErrors.startsOn"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.startsOn"
            class="control"
            type="date"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            required
            @blur="onFieldBlur('startsOn')"
            @input="onFieldInput('startsOn')"
          />
        </FormField>

        <FormField
          label="Fin"
          required
          :error="formErrors.endsOn"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.endsOn"
            class="control"
            type="date"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            required
            @blur="onFieldBlur('endsOn')"
            @input="onFieldInput('endsOn')"
          />
        </FormField>

        <FormField label="Estado" v-slot="{ id }">
          <select :id="id" v-model="draftStatus" class="control">
            <option v-for="opt in statusOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <FormField label="Espacio base" hint="Opcional: sede habitual de la campaña." v-slot="{ id }">
          <select :id="id" v-model="formValues.spaceId" class="control">
            <option value="">Sin espacio asignado</option>
            <option v-for="opt in props.spaces" :key="opt.id" :value="opt.id">
              {{ opt.name }}
            </option>
          </select>
        </FormField>

        <CurrencyInput
          v-model="priceCop"
          label="Presupuesto (COP)"
          hint="Entero en pesos; vacío si aún no está definido."
        />

        <FormField
          label="Descripción"
          hint="Máximo 8000 caracteres."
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
            maxlength="8000"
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
          {{ editingId === null ? 'Crear campaña' : 'Guardar cambios' }}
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
.campaigns {
  display: grid;
  gap: 1.25rem;
}

/* ------------------------------- Toolbar -------------------------------- */

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 0.75rem;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.75rem;
  min-width: 0;
  flex: 1 1 22rem;
}

.filters__search {
  flex: 1 1 16rem;
  min-width: 0;
}

.filters__actions {
  display: flex;
  gap: 0.5rem;
}

.toolbar__create {
  flex: none;
}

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

/* -------------------------------- Botones -------------------------------- */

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

.row-price {
  color: var(--color-text-primary);
  font-weight: 600;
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
