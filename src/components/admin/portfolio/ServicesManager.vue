<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import {
  SERVICE_KIND_LABELS,
  SERVICE_KIND_TONES,
  SERVICE_STATUS_LABELS,
  SERVICE_STATUS_TONES,
  formatCop,
} from '../../../lib/admin-contract';
import type {
  NameOption,
  ServiceDto,
  ServiceKind,
  ServiceListDto,
  ServiceStatus,
} from '../../../lib/admin-contract';
import { ApiFormError } from '../../../lib/api-contract';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { useConfirm } from '../../../lib/composables/useConfirm';
import { useDialog } from '../../../lib/composables/useDialog';
import { useForm } from '../../../lib/composables/useForm';
import { useToast } from '../../../lib/composables/useToast';
import { useUrlFilters } from '../../../lib/composables/useUrlFilters';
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
 * Catálogo de servicios/programas (spec 02 §11.1): filtros de búsqueda,
 * tipo y estado sincronizados con la URL (`useUrlFilters`), creación y
 * edición completa, y archivado lógico con confirmación accesible.
 *
 * Tras crear un servicio se emite `admin:services-changed` para que
 * `ServiceSessionsPanel` refresque su selector de servicios.
 */

const props = defineProps<{
  initial: ServiceListDto | null;
  spaces: NameOption[];
  hosts: NameOption[];
}>();

const { filters, apply, reset } = useUrlFilters({ q: '', status: '', kind: '', page: '1' });
const listApi = useApi(); // Carga del catálogo.
const mutationApi = useApi(); // Altas y ediciones: no comparten abort con `load()`.
const toast = useToast();
const { state: confirmState, confirm, onConfirm, onCancel } = useConfirm();
const { isOpen: dialogOpen, open: openDialog, close: closeDialog } = useDialog();

const items = ref<ServiceDto[]>(props.initial?.items ?? []);
const page = ref(props.initial?.page ?? 1);
const perPage = ref(props.initial?.perPage ?? 25);
const total = ref(props.initial?.total ?? 0);
const loading = ref(false);
const loadError = ref<string | null>(null);

/** Copia editable de `filters.q` para no consultar en cada tecla. */
const draftQ = ref(filters.q ?? '');

const pages = computed(() => Math.max(1, Math.ceil(total.value / perPage.value)));
const hasActiveFilters = computed(() => Boolean(filters.q || filters.status || filters.kind));

const statusOptions = (Object.keys(SERVICE_STATUS_LABELS) as ServiceStatus[]).map((key) => ({
  key,
  label: SERVICE_STATUS_LABELS[key],
}));
const kindOptions = (Object.keys(SERVICE_KIND_LABELS) as ServiceKind[]).map((key) => ({
  key,
  label: SERVICE_KIND_LABELS[key],
}));

const columns: DataTableColumn<ServiceDto>[] = [
  { key: 'title', label: 'Nombre', value: (row) => row.title },
  { key: 'kind', label: 'Tipo', value: (row) => SERVICE_KIND_LABELS[row.kind] },
  { key: 'status', label: 'Estado', value: (row) => SERVICE_STATUS_LABELS[row.status] },
  { key: 'price', label: 'Valor', value: (row) => formatCop(row.priceCop) },
  { key: 'actions', label: 'Acciones', value: () => '' },
];

const paginationParams = computed(() => {
  const params: Record<string, string> = {};
  if (filters.q) params.q = filters.q;
  if (filters.status) params.status = filters.status;
  if (filters.kind) params.kind = filters.kind;
  return params;
});

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = null;
  try {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.status) params.set('status', filters.status);
    if (filters.kind) params.set('kind', filters.kind);
    const targetPage = filters.page ?? '1';
    if (Number(targetPage) > 1) params.set('page', targetPage);

    const data = await listApi.request<ServiceListDto>(`/api/admin/services?${params.toString()}`);
    items.value = data.items;
    page.value = data.page;
    perPage.value = data.perPage;
    total.value = data.total;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'aborted') return;
    loadError.value =
      error instanceof Error && error.message ? error.message : 'No pudimos cargar el catálogo.';
  } finally {
    loading.value = false;
  }
}

// Un solo watcher: sincroniza el borrador y recarga ante cambios de filtro
// (`apply`) o del historial (`popstate`).
watch(filters, () => {
  draftQ.value = filters.q ?? '';
  void load();
});

onMounted(() => {
  if (props.initial === null) void load(); // El SSR falló: reintenta al montar.
});

function onFilterSubmit(): void {
  apply({ q: draftQ.value.trim(), page: '1' });
}

function onStatusChange(event: Event): void {
  apply({ status: (event.target as HTMLSelectElement).value, page: '1' });
}

function onKindChange(event: Event): void {
  apply({ kind: (event.target as HTMLSelectElement).value, page: '1' });
}

function clearFilters(): void {
  draftQ.value = '';
  reset(); // Defaults + URL limpia → el watcher recarga.
}

function goToPage(target: number): void {
  apply({ page: String(target) });
}

function rowKey(row: ServiceDto): string {
  return row.id;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError && error.code === 'aborted') return '';
  return error instanceof Error && error.message ? error.message : fallback;
}

function replaceRow(updated: ServiceDto): void {
  const index = items.value.findIndex((item) => item.id === updated.id);
  if (index >= 0) items.value[index] = updated;
}

/* ------------------------------ Archivado ------------------------------ */

async function requestArchive(row: ServiceDto): Promise<void> {
  const result = await confirm({
    title: 'Archivar servicio',
    message: `«${row.title}» dejará de estar activo en el catálogo. Podrás reactivarlo más adelante.`,
    confirmLabel: 'Archivar',
  });
  if (!result.confirmed) return;

  try {
    const updated = await mutationApi.request<ServiceDto>(`/api/admin/services/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'archived' }),
    });
    replaceRow(updated);
    toast.success('Servicio archivado');
  } catch (error) {
    const message = errorMessage(error, 'No pudimos archivar el servicio.');
    if (message) toast.error(message);
  }
}

async function reactivate(row: ServiceDto): Promise<void> {
  try {
    const updated = await mutationApi.request<ServiceDto>(`/api/admin/services/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'draft' }),
    });
    replaceRow(updated);
    toast.success('Servicio reactivado como borrador');
  } catch (error) {
    const message = errorMessage(error, 'No pudimos reactivar el servicio.');
    if (message) toast.error(message);
  }
}

/* -------------------------- Creación y edición ------------------------- */

const editingId = ref<string | null>(null);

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
    slug: '',
    title: '',
    kind: 'experience',
    status: 'draft',
    summary: '',
    description: '',
    durationMinutes: '',
    capacity: '',
    tags: '',
  },
  {
    rules: {
      slug: (v) =>
        v.trim().length >= 2 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v.trim())
          ? null
          : 'Usa minúsculas, números y guiones',
      title: (v) => (v.trim().length >= 3 ? null : 'Mínimo 3 caracteres'),
      // `type="number"`: Vue entrega `number` (o `''` vacío), nunca `string`.
      durationMinutes: (v) => {
        const t = String(v ?? '').trim();
        if (t === '') return null;
        return /^\d+$/.test(t) && Number(t) >= 15 && Number(t) <= 1440
          ? null
          : 'Entre 15 y 1440 minutos (o vacío)';
      },
      capacity: (v) => {
        const t = String(v ?? '').trim();
        if (t === '') return null;
        return /^\d+$/.test(t) && Number(t) >= 1 ? null : 'Mínimo 1 (o vacío)';
      },
      tags: (v) => {
        const tags = v
          .split(',')
          .map((tag) => tag.trim())
          .filter((tag) => tag.length > 0);
        if (tags.length > 20) return 'Máximo 20 etiquetas';
        if (tags.some((tag) => tag.length > 40)) return 'Cada etiqueta máximo 40 caracteres';
        return null;
      },
    },
  },
);

const price = ref<number | null>(0);
const priceError = ref<string | null>(null);
const planEligible = ref(false);
const hostId = ref('');
const spaceId = ref('');

watch(price, () => {
  priceError.value = null;
});

/** `v-model` de `type="number"` puede entregar `number`: se normaliza a texto. */
function intOrNull(raw: string | number): number | null {
  const t = String(raw ?? '').trim();
  if (t === '') return null;
  return Number(t);
}

function resetForm(): void {
  formValues.slug = '';
  formValues.title = '';
  formValues.kind = 'experience';
  formValues.status = 'draft';
  formValues.summary = '';
  formValues.description = '';
  formValues.durationMinutes = '';
  formValues.capacity = '';
  formValues.tags = '';
  price.value = 0;
  planEligible.value = false;
  hostId.value = '';
  spaceId.value = '';
  priceError.value = null;
}

function startCreate(event: Event): void {
  resetForm();
  editingId.value = null;
  openDialog(event);
}

function startEdit(row: ServiceDto): void {
  resetForm();
  editingId.value = row.id;
  formValues.slug = row.slug;
  formValues.title = row.title;
  formValues.kind = row.kind;
  formValues.status = row.status;
  formValues.summary = row.summary ?? '';
  formValues.description = row.description ?? '';
  formValues.durationMinutes = row.durationMinutes === null ? '' : String(row.durationMinutes);
  formValues.capacity = row.capacity === null ? '' : String(row.capacity);
  formValues.tags = row.tags.join(', ');
  price.value = row.priceCop;
  planEligible.value = row.planEligible;
  hostId.value = row.hostProfileId ?? '';
  spaceId.value = row.locationSpaceId ?? '';
  openDialog(event);
}

async function save(): Promise<void> {
  await submit(async (v) => {
    if (price.value === null) {
      priceError.value = 'Ingresa el valor (0 si es gratuito)';
      throw new ApiFormError('Revisa los datos enviados', {});
    }

    const body = {
      slug: v.slug.trim(),
      title: v.title.trim(),
      summary: v.summary.trim() || null,
      description: v.description.trim() || null,
      kind: v.kind as ServiceKind,
      status: v.status as ServiceStatus,
      durationMinutes: intOrNull(v.durationMinutes),
      capacity: intOrNull(v.capacity),
      priceCop: price.value,
      planEligible: planEligible.value,
      hostProfileId: hostId.value || null,
      locationSpaceId: spaceId.value || null,
      tags: v.tags
        .split(',')
        .map((tag) => tag.trim())
        .filter((tag) => tag.length > 0),
    };

    if (editingId.value !== null) {
      const updated = await mutationApi.request<ServiceDto>(
        `/api/admin/services/${editingId.value}`,
        { method: 'PATCH', body: JSON.stringify(body) },
      );
      replaceRow(updated);
      toast.success('Servicio actualizado');
      closeDialog();
      return;
    }

    await mutationApi.request<ServiceDto>('/api/admin/services', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    closeDialog();
    toast.success('Servicio creado como borrador');
    window.dispatchEvent(new CustomEvent('admin:services-changed'));
    await load();
  });
}
</script>

<template>
  <section class="portfolio" aria-label="Servicios y programas">
    <ToastRegion />

    <div class="toolbar">
      <form class="filters" method="get" @submit.prevent="onFilterSubmit">
        <FormField label="Buscar" class="filters__search" v-slot="{ id, describedBy }">
          <input
            :id="id"
            v-model="draftQ"
            name="q"
            type="search"
            class="control"
            placeholder="Título o alias"
            :aria-describedby="describedBy"
            autocomplete="off"
          />
        </FormField>

        <FormField label="Tipo" v-slot="{ id }">
          <select
            :id="id"
            :value="filters.kind"
            name="kind"
            class="control"
            @change="onKindChange"
          >
            <option value="">Todos</option>
            <option v-for="opt in kindOptions" :key="opt.key" :value="opt.key">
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
        Nuevo servicio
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
        caption="Servicios del catálogo"
        caption-hidden
        region-label="Servicios del catálogo"
        :busy="loading"
      >
        <template #cell-title="{ row }">
          <span class="row-title">{{ row.title }}</span>
          <span class="row-slug">/{{ row.slug }}</span>
          <span v-if="row.tags.length > 0" class="row-tags">{{ row.tags.join(' · ') }}</span>
        </template>

        <template #cell-kind="{ row }">
          <StatusBadge
            :label="SERVICE_KIND_LABELS[row.kind]"
            :tone="SERVICE_KIND_TONES[row.kind]"
          />
        </template>

        <template #cell-status="{ row }">
          <StatusBadge
            :label="SERVICE_STATUS_LABELS[row.status]"
            :tone="SERVICE_STATUS_TONES[row.status]"
            dot
          />
          <span v-if="row.planEligible" class="row-note">Elegible para planes</span>
        </template>

        <template #cell-price="{ row }">
          <span class="row-price">{{ formatCop(row.priceCop) }}</span>
          <span v-if="row.durationMinutes" class="row-note">
            {{ row.durationMinutes }} min
          </span>
          <span v-if="row.capacity" class="row-note">Aforo {{ row.capacity }}</span>
        </template>

        <template #cell-actions="{ row }">
          <span class="row-actions">
            <button type="button" class="btn btn--ghost" @click="startEdit(row)">
              Editar
            </button>
            <button
              v-if="row.status !== 'archived'"
              type="button"
              class="btn btn--danger-ghost"
              @click="requestArchive(row)"
            >
              Archivar
            </button>
            <button
              v-else
              type="button"
              class="btn btn--ghost"
              @click="reactivate(row)"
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
          description="Ningún servicio coincide con los filtros actuales."
        >
          <template #action>
            <button type="button" class="btn btn--ghost" @click="clearFilters">
              Limpiar filtros
            </button>
          </template>
        </EmptyState>
        <EmptyState
          v-else
          title="Aún no hay servicios"
          description="Crea el primer servicio, programa o experiencia del catálogo."
        >
          <template #action>
            <button type="button" class="btn btn--primary" @click="startCreate($event)">
              Nuevo servicio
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
        label="Paginación de servicios"
        @navigate="goToPage"
      />
    </template>

    <!-- Creación / edición -->
    <AppDialog
      :open="dialogOpen"
      :title="editingId === null ? 'Nuevo servicio' : 'Editar servicio'"
      description="Los servicios nuevos se crean como borrador hasta que los publiques."
      size="lg"
      :dismissible="!submitting"
      @update:open="closeDialog"
    >
      <form class="form-grid" novalidate @submit.prevent="save">
        <div v-if="showSummary && submitError" class="form-summary" role="alert">
          {{ submitError }}
        </div>

        <FormField label="Título" required :error="formErrors.title" v-slot="{ id, describedBy, invalid }">
          <input
            :id="id"
            v-model="formValues.title"
            class="control"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            required
            @blur="onFieldBlur('title')"
            @input="onFieldInput('title')"
          />
        </FormField>

        <FormField
          label="Alias (slug)"
          hint="Minúsculas, números y guiones; se usa en la URL."
          required
          :error="formErrors.slug"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.slug"
            class="control"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            required
            @blur="onFieldBlur('slug')"
            @input="onFieldInput('slug')"
          />
        </FormField>

        <FormField label="Tipo" v-slot="{ id }">
          <select :id="id" v-model="formValues.kind" class="control">
            <option v-for="opt in kindOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <FormField label="Estado" v-slot="{ id }">
          <select :id="id" v-model="formValues.status" class="control">
            <option v-for="opt in statusOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <FormField label="Resumen" hint="Máximo 400 caracteres." v-slot="{ id, describedBy }">
          <input
            :id="id"
            v-model="formValues.summary"
            class="control"
            :aria-describedby="describedBy"
            maxlength="400"
          />
        </FormField>

        <FormField
          label="Duración (minutos)"
          hint="Entre 15 y 1440; vacío si aplica."
          :error="formErrors.durationMinutes"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.durationMinutes"
            class="control"
            type="number"
            min="15"
            max="1440"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            @blur="onFieldBlur('durationMinutes')"
            @input="onFieldInput('durationMinutes')"
          />
        </FormField>

        <FormField
          label="Aforo"
          hint="Cupo por sesión; vacío sin cupo fijo."
          :error="formErrors.capacity"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.capacity"
            class="control"
            type="number"
            min="1"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            @blur="onFieldBlur('capacity')"
            @input="onFieldInput('capacity')"
          />
        </FormField>

        <CurrencyInput v-model="price" label="Valor (COP)" :error="priceError" required />

        <FormField label="Aliado anfitrión" hint="Opcional; debe ser anfitrión activo." v-slot="{ id }">
          <select :id="id" v-model="hostId" class="control">
            <option value="">Sin aliado</option>
            <option v-for="opt in hosts" :key="opt.id" :value="opt.id">{{ opt.name }}</option>
          </select>
        </FormField>

        <FormField label="Espacio" hint="Opcional; espacio por defecto." v-slot="{ id }">
          <select :id="id" v-model="spaceId" class="control">
            <option value="">Sin espacio</option>
            <option v-for="opt in spaces" :key="opt.id" :value="opt.id">{{ opt.name }}</option>
          </select>
        </FormField>

        <FormField
          label="Descripción"
          hint="Máximo 8000 caracteres."
          class="form-grid__wide"
          v-slot="{ id, describedBy }"
        >
          <textarea
            :id="id"
            v-model="formValues.description"
            class="control control--area"
            rows="4"
            :aria-describedby="describedBy"
            maxlength="8000"
          ></textarea>
        </FormField>

        <FormField
          label="Etiquetas"
          hint="Separadas por comas; máximo 20."
          :error="formErrors.tags"
          class="form-grid__wide"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.tags"
            class="control"
            placeholder="niños, familia, aire libre"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            @blur="onFieldBlur('tags')"
            @input="onFieldInput('tags')"
          />
        </FormField>

        <label class="check-option">
          <input v-model="planEligible" type="checkbox" />
          <span>Apto para planes prepagados</span>
        </label>
      </form>

      <template #footer>
        <button
          type="button"
          class="btn btn--ghost"
          :disabled="submitting"
          @click="closeDialog"
        >
          Cancelar
        </button>
        <button
          type="button"
          class="btn btn--primary"
          :aria-busy="submitting || undefined"
          :disabled="submitting"
          @click="save"
        >
          {{ editingId === null ? 'Crear servicio' : 'Guardar cambios' }}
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
.portfolio {
  display: grid;
  gap: 1rem;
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
  flex: 1 1 20rem;
}

.filters__search {
  flex: 1 1 14rem;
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

.row-slug {
  display: block;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.row-tags {
  display: block;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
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

.check-option {
  grid-column: 1 / -1;
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  min-height: 2.75rem;
  font-size: var(--text-sm);
  cursor: pointer;
}

.check-option:has(input:focus-visible) {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}
</style>
