<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import {
  BUSY_SOURCE_LABELS,
  SPACE_KIND_LABELS,
  SPACE_KIND_TONES,
  SPACE_STATUS_LABELS,
  SPACE_STATUS_TONES,
  formatCop,
} from '../../../lib/admin-contract';
import type {
  AvailabilityDto,
  BusySlotDto,
  NameOption,
  SpaceDto,
  SpaceKind,
  SpaceListDto,
  SpaceStatus,
} from '../../../lib/admin-contract';
import { ApiFormError } from '../../../lib/api-contract';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { useConfirm } from '../../../lib/composables/useConfirm';
import { useDialog } from '../../../lib/composables/useDialog';
import { useForm } from '../../../lib/composables/useForm';
import { useToast } from '../../../lib/composables/useToast';
import { useUrlFilters } from '../../../lib/composables/useUrlFilters';
import { formatBogotaDateTime, toBogotaInputValue } from '../../../lib/datetime';
import AppDialog from '../shared/AppDialog.vue';
import ConfirmDialog from '../shared/ConfirmDialog.vue';
import CurrencyInput from '../shared/CurrencyInput.vue';
import DataTable from '../shared/DataTable.vue';
import DateTimeField from '../shared/DateTimeField.vue';
import EmptyState from '../shared/EmptyState.vue';
import FormField from '../shared/FormField.vue';
import PaginationNav from '../shared/PaginationNav.vue';
import StatusBadge from '../shared/StatusBadge.vue';
import ToastRegion from '../shared/ToastRegion.vue';
import { Plus } from '../shared/svg';
import type { DataTableColumn } from '../shared/types';

/**
 * Gestión de espacios (spec 02 §11.1): filtros de búsqueda, tipo y estado
 * sincronizados con la URL, creación y edición con tarifas COP enteras,
 * transiciones a mantenimiento/inactivo con confirmación, y consulta rápida
 * de disponibilidad real (`GET /api/admin/availability`) para detectar cruces
 * antes de agendar.
 */

const props = defineProps<{
  initial: SpaceListDto | null;
  options: NameOption[];
}>();

const { filters, apply, reset } = useUrlFilters({ q: '', kind: '', status: '', page: '1' });
const listApi = useApi(); // Carga del listado.
const availApi = useApi(); // Consulta de disponibilidad.
const mutationApi = useApi(); // Altas y ediciones.
const toast = useToast();
const { state: confirmState, confirm, onConfirm, onCancel } = useConfirm();
const { isOpen: dialogOpen, open: openDialog, close: closeDialog } = useDialog();

const items = ref<SpaceDto[]>(props.initial?.items ?? []);
const page = ref(props.initial?.page ?? 1);
const perPage = ref(props.initial?.perPage ?? 25);
const total = ref(props.initial?.total ?? 0);
const loading = ref(false);
const loadError = ref<string | null>(null);

/** Espacios para el verificador de disponibilidad (sin la página actual). */
const spaceOptions = ref<NameOption[]>([...props.options]);

/** Copia editable de `filters.q` para no consultar en cada tecla. */
const draftQ = ref(filters.q ?? '');

const pages = computed(() => Math.max(1, Math.ceil(total.value / perPage.value)));
const hasActiveFilters = computed(() => Boolean(filters.q || filters.kind || filters.status));

const kindOptions = (Object.keys(SPACE_KIND_LABELS) as SpaceKind[]).map((key) => ({
  key,
  label: SPACE_KIND_LABELS[key],
}));
const statusOptions = (Object.keys(SPACE_STATUS_LABELS) as SpaceStatus[]).map((key) => ({
  key,
  label: SPACE_STATUS_LABELS[key],
}));

const columns: DataTableColumn<SpaceDto>[] = [
  { key: 'name', label: 'Nombre', value: (row) => row.name },
  { key: 'kind', label: 'Tipo', value: (row) => SPACE_KIND_LABELS[row.kind] },
  { key: 'status', label: 'Estado', value: (row) => SPACE_STATUS_LABELS[row.status] },
  { key: 'rates', label: 'Tarifas', value: (row) => formatCop(row.pricePerHourCop) },
  { key: 'actions', label: 'Acciones', value: () => '' },
];

const paginationParams = computed(() => {
  const params: Record<string, string> = {};
  if (filters.q) params.q = filters.q;
  if (filters.kind) params.kind = filters.kind;
  if (filters.status) params.status = filters.status;
  return params;
});

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = null;
  try {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.kind) params.set('kind', filters.kind);
    if (filters.status) params.set('status', filters.status);
    const targetPage = filters.page ?? '1';
    if (Number(targetPage) > 1) params.set('page', targetPage);

    const data = await listApi.request<SpaceListDto>(`/api/admin/spaces?${params.toString()}`);
    items.value = data.items;
    page.value = data.page;
    perPage.value = data.perPage;
    total.value = data.total;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'aborted') return;
    loadError.value =
      error instanceof Error && error.message ? error.message : 'No pudimos cargar los espacios.';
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

function onKindChange(event: Event): void {
  apply({ kind: (event.target as HTMLSelectElement).value, page: '1' });
}

function onStatusChange(event: Event): void {
  apply({ status: (event.target as HTMLSelectElement).value, page: '1' });
}

function clearFilters(): void {
  draftQ.value = '';
  reset(); // Defaults + URL limpia → el watcher recarga.
}

function goToPage(target: number): void {
  apply({ page: String(target) });
}

function rowKey(row: SpaceDto): string {
  return row.id;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError && error.code === 'aborted') return '';
  return error instanceof Error && error.message ? error.message : fallback;
}

function replaceRow(updated: SpaceDto): void {
  const index = items.value.findIndex((item) => item.id === updated.id);
  if (index >= 0) items.value[index] = updated;
  // El verificador de disponibilidad vive en esta misma página: sincroniza.
  const option = spaceOptions.value.find((entry) => entry.id === updated.id);
  if (option) option.name = updated.name;
}

/* --------------------------- Cambios de estado -------------------------- */

async function requestStatusChange(row: SpaceDto, next: SpaceStatus): Promise<void> {
  const labels: Record<SpaceStatus, string> = {
    available: 'Disponible',
    maintenance: 'En mantenimiento',
    inactive: 'Inactivo',
  };
  const result = await confirm({
    title: `Pasar a ${labels[next].toLowerCase()}`,
    message:
      next === 'available'
        ? `«${row.name}» volverá a estar disponible para nuevas asignaciones.`
        : `«${row.name}» dejará de aceptar nuevas asignaciones mientras esté en ${labels[
            next
          ].toLowerCase()}. Las sesiones existentes no se modifican.`,
    confirmLabel: 'Cambiar estado',
  });
  if (!result.confirmed) return;

  try {
    const updated = await mutationApi.request<SpaceDto>(`/api/admin/spaces/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    replaceRow(updated);
    toast.success(`Estado actualizado a ${labels[next]}`);
  } catch (error) {
    const message = errorMessage(error, 'No pudimos cambiar el estado del espacio.');
    if (message) toast.error(message);
  }
}

/* -------------------------- Creación y edición -------------------------- */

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
    name: '',
    kind: 'consulting_room',
    status: 'available',
    description: '',
    capacity: '',
    minBookingMinutes: '60',
    amenities: '',
  },
  {
    rules: {
      slug: (v) =>
        v.trim().length >= 2 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v.trim())
          ? null
          : 'Usa minúsculas, números y guiones',
      name: (v) => (v.trim().length >= 2 ? null : 'Mínimo 2 caracteres'),
      // `type="number"`: Vue entrega `number` (o `''` vacío), nunca `string`.
      capacity: (v) => {
        const t = String(v ?? '').trim();
        if (t === '') return null;
        return /^\d+$/.test(t) && Number(t) >= 1 ? null : 'Mínimo 1 (o vacío)';
      },
      minBookingMinutes: (v) => {
        const t = String(v ?? '').trim();
        return /^\d+$/.test(t) && Number(t) >= 15 && Number(t) <= 1440
          ? null
          : 'Entre 15 y 1440 minutos';
      },
      amenities: (v) => {
        const items = v
          .split(',')
          .map((item) => item.trim())
          .filter((item) => item.length > 0);
        if (items.length > 40) return 'Máximo 40 amenidades';
        if (items.some((item) => item.length > 60)) return 'Cada amenidad máximo 60 caracteres';
        return null;
      },
    },
  },
);

const pricePerHour = ref<number | null>(null);
const pricePerDay = ref<number | null>(null);

/** `v-model` de `type="number"` puede entregar `number`: se normaliza a texto. */
function intOrNull(raw: string | number): number | null {
  const t = String(raw ?? '').trim();
  if (t === '') return null;
  return Number(t);
}

function resetForm(): void {
  formValues.slug = '';
  formValues.name = '';
  formValues.kind = 'consulting_room';
  formValues.status = 'available';
  formValues.description = '';
  formValues.capacity = '';
  formValues.minBookingMinutes = '60';
  formValues.amenities = '';
  pricePerHour.value = null;
  pricePerDay.value = null;
}

function startCreate(event: Event): void {
  resetForm();
  editingId.value = null;
  openDialog(event);
}

function startEdit(row: SpaceDto): void {
  resetForm();
  editingId.value = row.id;
  formValues.slug = row.slug;
  formValues.name = row.name;
  formValues.kind = row.kind;
  formValues.status = row.status;
  formValues.description = row.description ?? '';
  formValues.capacity = row.capacity === null ? '' : String(row.capacity);
  formValues.minBookingMinutes = String(row.minBookingMinutes);
  formValues.amenities = row.amenities.join(', ');
  pricePerHour.value = row.pricePerHourCop;
  pricePerDay.value = row.pricePerDayCop;
  openDialog(event);
}

async function save(): Promise<void> {
  await submit(async (v) => {
    const body = {
      slug: v.slug.trim(),
      name: v.name.trim(),
      kind: v.kind as SpaceKind,
      status: v.status as SpaceStatus,
      description: v.description.trim() || null,
      capacity: intOrNull(v.capacity),
      pricePerHourCop: pricePerHour.value,
      pricePerDayCop: pricePerDay.value,
      minBookingMinutes: Number(v.minBookingMinutes),
      amenities: v.amenities
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0),
    };

    if (editingId.value !== null) {
      const updated = await mutationApi.request<SpaceDto>(`/api/admin/spaces/${editingId.value}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      replaceRow(updated);
      toast.success('Espacio actualizado');
      closeDialog();
      return;
    }

    await mutationApi.request<SpaceDto>('/api/admin/spaces', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    closeDialog();
    toast.success('Espacio creado');
    await load();
    // El nuevo espacio entra al verificador de disponibilidad.
    const created = items.value.find((item) => item.slug === body.slug);
    if (created && !spaceOptions.value.some((option) => option.id === created.id)) {
      spaceOptions.value.push({ id: created.id, name: created.name });
      spaceOptions.value.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    }
  });
}

/* --------------------------- Disponibilidad ----------------------------- */

const availSpaceId = ref(props.options[0]?.id ?? '');
const availFrom = ref(toBogotaInputValue(new Date().toISOString()));
const availTo = ref(toBogotaInputValue(new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString()));
const availError = ref<string | null>(null);
const availLoading = ref(false);
const availResult = ref<AvailabilityDto | null>(null);

function onAvailFromChange(value: string | null): void {
  availFrom.value = value ?? '';
  availResult.value = null;
}

function onAvailToChange(value: string | null): void {
  availTo.value = value ?? '';
  availResult.value = null;
}

const availRangeInvalid = computed(() => {
  if (!availFrom.value || !availTo.value) return 'Selecciona el rango completo';
  if (new Date(availTo.value).getTime() <= new Date(availFrom.value).getTime()) {
    return 'El fin debe ser posterior al inicio';
  }
  return null;
});

const availSlots = computed(() => availResult.value?.busy ?? []);

async function checkAvailability(): Promise<void> {
  if (!availSpaceId.value) {
    availError.value = 'Selecciona un espacio';
    return;
  }
  if (availRangeInvalid.value) {
    availError.value = availRangeInvalid.value;
    return;
  }

  availLoading.value = true;
  availError.value = null;
  availResult.value = null;
  try {
    const params = new URLSearchParams({
      spaceId: availSpaceId.value,
      from: availFrom.value,
      to: availTo.value,
    });
    availResult.value = await availApi.request<AvailabilityDto>(`/api/admin/availability?${params}`);
  } catch (error) {
    availError.value = errorMessage(error, 'No pudimos consultar la disponibilidad.');
  } finally {
    availLoading.value = false;
  }
}
</script>

<template>
  <section class="spaces" aria-label="Espacios">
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
            placeholder="Nombre o alias"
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
        Nuevo espacio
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
        caption="Espacios de la sede"
        caption-hidden
        region-label="Espacios de la sede"
        :busy="loading"
      >
        <template #cell-name="{ row }">
          <span class="row-title">{{ row.name }}</span>
          <span class="row-slug">/{{ row.slug }}</span>
          <span v-if="row.amenities.length > 0" class="row-note">
            {{ row.amenities.join(' · ') }}
          </span>
        </template>

        <template #cell-kind="{ row }">
          <StatusBadge
            :label="SPACE_KIND_LABELS[row.kind]"
            :tone="SPACE_KIND_TONES[row.kind]"
          />
          <span v-if="row.isPublic" class="row-note">Público</span>
        </template>

        <template #cell-status="{ row }">
          <StatusBadge
            :label="SPACE_STATUS_LABELS[row.status]"
            :tone="SPACE_STATUS_TONES[row.status]"
            dot
          />
          <span v-if="row.capacity" class="row-note">Aforo {{ row.capacity }}</span>
          <span class="row-note">Mín. {{ row.minBookingMinutes }} min</span>
        </template>

        <template #cell-rates="{ row }">
          <span class="row-price">{{ formatCop(row.pricePerHourCop) }}/h</span>
          <span class="row-note">{{ formatCop(row.pricePerDayCop) }}/día</span>
        </template>

        <template #cell-actions="{ row }">
          <span class="row-actions">
            <button type="button" class="btn btn--ghost" @click="startEdit(row)">Editar</button>
            <button
              v-if="row.status !== 'maintenance'"
              type="button"
              class="btn btn--ghost"
              @click="requestStatusChange(row, 'maintenance')"
            >
              Mantenimiento
            </button>
            <button
              v-if="row.status === 'available'"
              type="button"
              class="btn btn--danger-ghost"
              @click="requestStatusChange(row, 'inactive')"
            >
              Inactivar
            </button>
            <button
              v-else
              type="button"
              class="btn btn--ghost"
              @click="requestStatusChange(row, 'available')"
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
          description="Ningún espacio coincide con los filtros actuales."
        >
          <template #action>
            <button type="button" class="btn btn--ghost" @click="clearFilters">
              Limpiar filtros
            </button>
          </template>
        </EmptyState>
        <EmptyState
          v-else
          title="Aún no hay espacios"
          description="Crea el primer consultorio, terraza o salón de eventos."
        >
          <template #action>
            <button type="button" class="btn btn--primary" @click="startCreate($event)">
              Nuevo espacio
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
        label="Paginación de espacios"
        @navigate="goToPage"
      />
    </template>

    <!-- Consulta de disponibilidad -->
    <section class="availability" aria-labelledby="avail-title">
      <header class="avail-head">
        <div class="avail-head__text">
          <h2 id="avail-title" class="avail-head__title">Disponibilidad</h2>
          <p class="avail-head__desc">
            Franjas ocupadas por sesiones, actividades de campaña y reservas en el rango
            (hora de Colombia).
          </p>
        </div>

        <form class="avail-form" novalidate @submit.prevent="checkAvailability">
          <FormField label="Espacio" v-slot="{ id, describedBy }">
            <select
              :id="id"
              v-model="availSpaceId"
              class="control"
              :aria-describedby="describedBy"
              :disabled="spaceOptions.length === 0"
            >
              <option v-if="spaceOptions.length === 0" value="">Sin espacios</option>
              <option v-for="opt in spaceOptions" :key="opt.id" :value="opt.id">
                {{ opt.name }}
              </option>
            </select>
          </FormField>

          <DateTimeField
            label="Desde"
            required
            :model-value="availFrom || null"
            @update:model-value="onAvailFromChange"
          />

          <DateTimeField
            label="Hasta"
            required
            :model-value="availTo || null"
            :error="availRangeInvalid"
            @update:model-value="onAvailToChange"
          />

          <button
            type="submit"
            class="btn btn--primary"
            :aria-busy="availLoading || undefined"
            :disabled="availLoading"
          >
            Consultar
          </button>
        </form>
      </header>

      <p v-if="availError" class="avail-error" role="alert">{{ availError }}</p>

      <template v-if="availResult">
        <p class="avail-summary" role="status">
          {{
            availSlots.length === 0
              ? 'El espacio está libre en todo el rango consultado.'
              : `${availSlots.length} franja${availSlots.length === 1 ? '' : 's'} ocupada${
                  availSlots.length === 1 ? '' : 's'
                } en el rango.`
          }}
        </p>

        <ul v-if="availSlots.length > 0" class="avail-list">
          <li v-for="slot in availSlots" :key="`${slot.source}-${slot.id}`" class="avail-item">
            <StatusBadge :label="BUSY_SOURCE_LABELS[slot.source]" tone="info" />
            <time :datetime="slot.startsAt" class="avail-time">
              {{ formatBogotaDateTime(slot.startsAt) }}
            </time>
            <span class="avail-arrow" aria-hidden="true">→</span>
            <time :datetime="slot.endsAt" class="avail-time">
              {{ formatBogotaDateTime(slot.endsAt) }}
            </time>
          </li>
        </ul>
      </template>
    </section>

    <!-- Creación / edición -->
    <AppDialog
      :open="dialogOpen"
      :title="editingId === null ? 'Nuevo espacio' : 'Editar espacio'"
      description="Las tarifas se guardan en pesos colombianos enteros; déjalas vacías si aún no tienes tarifa."
      size="lg"
      :dismissible="!submitting"
      @update:open="closeDialog"
    >
      <form class="form-grid" novalidate @submit.prevent="save">
        <div v-if="showSummary && submitError" class="form-summary" role="alert">
          {{ submitError }}
        </div>

        <FormField
          label="Nombre"
          required
          :error="formErrors.name"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.name"
            class="control"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            required
            @blur="onFieldBlur('name')"
            @input="onFieldInput('name')"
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

        <FormField label="Estado inicial" v-slot="{ id }">
          <select :id="id" v-model="formValues.status" class="control">
            <option v-for="opt in statusOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <FormField
          label="Aforo"
          hint="Capacidad máxima; vacío sin aforo fijo."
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

        <FormField
          label="Duración mínima (minutos)"
          hint="Entre 15 y 1440."
          required
          :error="formErrors.minBookingMinutes"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.minBookingMinutes"
            class="control"
            type="number"
            min="15"
            max="1440"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            required
            @blur="onFieldBlur('minBookingMinutes')"
            @input="onFieldInput('minBookingMinutes')"
          />
        </FormField>

        <CurrencyInput
          v-model="pricePerHour"
          label="Tarifa por hora (COP)"
          hint="Vacío si aún no tienes tarifa por hora."
        />

        <CurrencyInput
          v-model="pricePerDay"
          label="Tarifa por día (COP)"
          hint="Vacío si aún no tienes tarifa por día."
        />

        <FormField
          label="Descripción"
          hint="Máximo 4000 caracteres."
          class="form-grid__wide"
          v-slot="{ id, describedBy }"
        >
          <textarea
            :id="id"
            v-model="formValues.description"
            class="control control--area"
            rows="3"
            :aria-describedby="describedBy"
            maxlength="4000"
          ></textarea>
        </FormField>

        <FormField
          label="Amenidades"
          hint="Separadas por comas; máximo 40."
          :error="formErrors.amenities"
          class="form-grid__wide"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.amenities"
            class="control"
            placeholder="wifi, proyector, parqueadero"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            @blur="onFieldBlur('amenities')"
            @input="onFieldInput('amenities')"
          />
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
          {{ editingId === null ? 'Crear espacio' : 'Guardar cambios' }}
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
.spaces {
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

/* ----------------------------- Disponibilidad --------------------------- */

.availability {
  display: grid;
  gap: 0.875rem;
  padding: 1.125rem 1.25rem 1.25rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
}

.avail-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 0.75rem 1.5rem;
}

.avail-head__text {
  display: grid;
  gap: 0.25rem;
  min-width: 0;
}

.avail-head__title {
  margin: 0;
  color: var(--color-text-secondary);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
}

.avail-head__desc {
  margin: 0;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  max-width: 36rem;
}

.avail-form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.75rem;
}

.avail-form :deep(.form-field) {
  min-width: 13rem;
}

.avail-error {
  margin: 0;
  color: var(--color-action-danger);
  font-size: var(--text-sm);
}

.avail-summary {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.avail-list {
  display: grid;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.avail-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.625rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-sunken);
  font-size: var(--text-sm);
}

.avail-time {
  color: var(--color-text-primary);
  white-space: nowrap;
}

.avail-arrow {
  color: var(--color-text-muted);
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
