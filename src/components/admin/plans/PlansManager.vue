<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { PLAN_SCOPE_LABELS, PLAN_SCOPE_TONES, formatCop } from '../../../lib/admin-contract';
import type { NameOption, PlanDto, PlanListDto, PlanScope } from '../../../lib/admin-contract';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { useConfirm } from '../../../lib/composables/useConfirm';
import { useDialog } from '../../../lib/composables/useDialog';
import { useForm } from '../../../lib/composables/useForm';
import { useToast } from '../../../lib/composables/useToast';
import { useUrlFilters } from '../../../lib/composables/useUrlFilters';
import AppDialog from '../shared/AppDialog.vue';
import ChoiceGroup from '../shared/ChoiceGroup.vue';
import NumberField from '../shared/NumberField.vue';
import SwitchField from '../shared/SwitchField.vue';
import TextareaField from '../shared/TextareaField.vue';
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
 * Catálogo de planes prepagados (spec 02 §11.1, §12.5): filtros de nombre,
 * alcance y estado sincronizados con la URL, creación y edición de paquetes
 * individuales/grupales con tarifas COP enteras, y activación/desactivación
 * con confirmación (desactivar no toca las asignaciones ya hechas).
 *
 * Los filtros llevan prefijo `p` (`pq`, `pscope`, `pactive`, `ppage`) porque
 * el catálogo y las asignaciones comparten `/admin/planes`; la API, en cambio,
 * recibe las claves semánticas `q`, `scope`, `isActive`, `page`.
 *
 * Esta isla monta también `ToastRegion`: la cola de avisos es única por
 * módulo y `PlanAssignmentPanel` la reutiliza sin duplicar la región.
 */

const props = defineProps<{
  initial: PlanListDto | null;
  services: NameOption[];
}>();

const { filters, apply, reset } = useUrlFilters({ pq: '', pscope: '', pactive: '', ppage: '1' });
const listApi = useApi(); // Carga del listado.
const mutationApi = useApi(); // Altas y ediciones.
const toast = useToast();
const { state: confirmState, confirm, onConfirm, onCancel } = useConfirm();
const { isOpen: dialogOpen, open: openDialog, close: closeDialog } = useDialog();

const items = ref<PlanDto[]>(props.initial?.items ?? []);
const page = ref(props.initial?.page ?? 1);
const perPage = ref(props.initial?.perPage ?? 25);
const total = ref(props.initial?.total ?? 0);
const loading = ref(false);
const loadError = ref<string | null>(null);

/** Copia editable de `filters.pq` para no consultar en cada tecla. */
const draftQ = ref(filters.pq ?? '');

const pages = computed(() => Math.max(1, Math.ceil(total.value / perPage.value)));
const hasActiveFilters = computed(() => Boolean(filters.pq || filters.pscope || filters.pactive));

const scopeOptions = (Object.keys(PLAN_SCOPE_LABELS) as PlanScope[]).map((key) => ({
  key,
  label: PLAN_SCOPE_LABELS[key],
}));
const scopeChoices = scopeOptions.map((opt) => ({ value: opt.key, label: opt.label }));

const activeOptions = [
  { key: '', label: 'Todos' },
  { key: 'true', label: 'Activos' },
  { key: 'false', label: 'Inactivos' },
];

const columns: DataTableColumn<PlanDto>[] = [
  { key: 'name', label: 'Nombre', value: (row) => row.name, minWidth: '13rem' },
  { key: 'scope', label: 'Alcance', value: (row) => PLAN_SCOPE_LABELS[row.scope], minWidth: '7rem', nowrap: true },
  {
    key: 'sessions',
    label: 'Sesiones',
    value: (row) => String(row.sessionsIncluded),
    minWidth: '6rem',
    nowrap: true,
  },
  {
    key: 'validity',
    label: 'Vigencia',
    value: (row) => `${row.validityDays} días`,
    minWidth: '7rem',
    nowrap: true,
  },
  {
    key: 'price',
    label: 'Precio',
    value: (row) => formatCop(row.priceCop),
    align: 'end',
    minWidth: '8rem',
    nowrap: true,
  },
  {
    key: 'status',
    label: 'Estado',
    value: (row) => (row.isActive ? 'Activo' : 'Inactivo'),
    minWidth: '6.5rem',
    nowrap: true,
  },
  { key: 'actions', label: 'Acciones', value: () => '', minWidth: '12rem', nowrap: true },
];

/** Filtros que viajan al fallback GET sin JS (claves del catálogo). */
const paginationParams = computed(() => {
  const params: Record<string, string> = {};
  if (filters.pq) params.pq = filters.pq;
  if (filters.pscope) params.pscope = filters.pscope;
  if (filters.pactive) params.pactive = filters.pactive;
  return params;
});

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = null;
  try {
    const params = new URLSearchParams();
    if (filters.pq) params.set('q', filters.pq);
    if (filters.pscope) params.set('scope', filters.pscope);
    if (filters.pactive) params.set('isActive', filters.pactive);
    const targetPage = filters.ppage ?? '1';
    if (Number(targetPage) > 1) params.set('page', targetPage);

    const data = await listApi.request<PlanListDto>(`/api/admin/plans?${params.toString()}`);
    items.value = data.items;
    page.value = data.page;
    perPage.value = data.perPage;
    total.value = data.total;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'aborted') return;
    loadError.value =
      error instanceof Error && error.message ? error.message : 'No pudimos cargar los planes.';
  } finally {
    loading.value = false;
  }
}

// Un solo watcher: sincroniza el borrador y recarga ante cambios de filtro
// (`apply`) o del historial (`popstate`).
watch(filters, () => {
  draftQ.value = filters.pq ?? '';
  void load();
});

onMounted(() => {
  if (props.initial === null) void load(); // El SSR falló: reintenta al montar.
});

function onFilterSubmit(): void {
  apply({ pq: draftQ.value.trim(), ppage: '1' });
}

function onScopeFilterChange(event: Event): void {
  apply({ pscope: (event.target as HTMLSelectElement).value, ppage: '1' });
}

function onActiveFilterChange(event: Event): void {
  apply({ pactive: (event.target as HTMLSelectElement).value, ppage: '1' });
}

function clearFilters(): void {
  draftQ.value = '';
  reset(); // Defaults + URL limpia → el watcher recarga.
}

function goToPage(target: number): void {
  apply({ ppage: String(target) });
}

function rowKey(row: PlanDto): string {
  return row.id;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError && error.code === 'aborted') return '';
  return error instanceof Error && error.message ? error.message : fallback;
}

function replaceRow(updated: PlanDto): void {
  const index = items.value.findIndex((item) => item.id === updated.id);
  if (index >= 0) items.value[index] = updated;
}

/* --------------------------- Activar / desactivar ------------------------ */

async function requestActiveChange(row: PlanDto, next: boolean): Promise<void> {
  const result = await confirm({
    title: next ? 'Activar paquete' : 'Desactivar paquete',
    message: next
      ? `«${row.name}» volverá a estar disponible para nuevas asignaciones.`
      : `«${row.name}» dejará de poder asignarse. Las asignaciones existentes no se modifican y siguen consumiendo su saldo.`,
    confirmLabel: next ? 'Activar' : 'Desactivar',
  });
  if (!result.confirmed) return;

  try {
    const updated = await mutationApi.request<PlanDto>(`/api/admin/plans/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: next }),
    });
    replaceRow(updated);
    toast.success(next ? 'Paquete activado' : 'Paquete desactivado');
  } catch (error) {
    const message = errorMessage(error, 'No pudimos cambiar el estado del paquete.');
    if (message) toast.error(message);
  }
}

/* -------------------------- Creación y edición -------------------------- */

/**
 * Consistencia `scope` ↔ `max_members` (CHECK `plans_scope_members_check`,
 * spec 02 §5.7): espejo de `planScopeMembersError()` de `lib/schemas`,
 * replicado aquí para no arrastrar Zod al bundle de la isla (el servidor
 * revalida con el esquema real).
 */
function scopeMembersMessage(scope: PlanScope, maxMembers: number): string | null {
  if (scope === 'individual' && maxMembers !== 1) return 'Un plan individual solo admite un miembro';
  if (scope === 'group' && maxMembers < 2) return 'Un plan grupal requiere al menos dos miembros';
  return null;
}

const draftScope = ref<PlanScope>('individual');
const draftActive = ref(true);
const priceCop = ref<number | null>(null);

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
  {
    name: '',
    description: '',
    serviceId: '',
    sessionsIncluded: '',
    validityDays: '90',
    maxMembers: '1',
    priceCop: '',
  },
  {
    rules: {
      name: (v) => (v.trim().length >= 3 ? null : 'Mínimo 3 caracteres'),
      // `type="number"`: Vue entrega `number` (o `''` vacío), nunca `string`.
      sessionsIncluded: (v) => {
        const t = String(v ?? '').trim();
        return /^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= 1000
          ? null
          : 'Entre 1 y 1000 sesiones';
      },
      validityDays: (v) => {
        const t = String(v ?? '').trim();
        return /^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= 1095
          ? null
          : 'Entre 1 y 1095 días';
      },
      maxMembers: (v) => {
        const t = String(v ?? '').trim();
        if (!/^\d+$/.test(t) || Number(t) < 1 || Number(t) > 50) return 'Entre 1 y 50 personas';
        return scopeMembersMessage(draftScope.value, Number(t));
      },
      priceCop: (v) => {
        const t = v.trim();
        if (t === '') return null;
        return /^\d+$/.test(t) && Number(t) <= 1_000_000_000
          ? null
          : 'Precio en pesos enteros';
      },
      description: (v) => (v.trim().length <= 4000 ? null : 'Máximo 4000 caracteres'),
    },
  },
);

// `CurrencyInput` habla `number | null`: se refleja al campo con regla propia.
watch(priceCop, (value) => {
  formValues.priceCop = value === null ? '' : String(value);
});

const editingId = ref<string | null>(null);

const priceError = computed(() => formErrors.priceCop ?? null);

function resetForm(): void {
  formValues.name = '';
  formValues.description = '';
  formValues.serviceId = '';
  formValues.sessionsIncluded = '';
  formValues.validityDays = '90';
  formValues.maxMembers = '1';
  formValues.priceCop = '';
  draftScope.value = 'individual';
  draftActive.value = true;
  priceCop.value = null;
}

function startCreate(event: Event): void {
  resetForm();
  editingId.value = null;
  openDialog(event);
}

function startEdit(row: PlanDto): void {
  resetForm();
  editingId.value = row.id;
  formValues.name = row.name;
  formValues.description = row.description ?? '';
  formValues.serviceId = row.serviceId ?? '';
  formValues.sessionsIncluded = String(row.sessionsIncluded);
  formValues.validityDays = String(row.validityDays);
  formValues.maxMembers = String(row.maxMembers);
  draftScope.value = row.scope;
  draftActive.value = row.isActive;
  priceCop.value = row.priceCop;
  openDialog(event);
}

/** Al cambiar el alcance, el cupo se ajusta al mínimo permitido. */
function onScopeChange(value: string | string[]): void {
  if (typeof value !== 'string') return;
  draftScope.value = value as PlanScope;
  if (draftScope.value === 'individual') formValues.maxMembers = '1';
  else if (Number(formValues.maxMembers) < 2) formValues.maxMembers = '2';
  validateField('maxMembers');
}

async function save(): Promise<void> {
  await submit(async (v) => {
    const body = {
      name: v.name.trim(),
      description: v.description.trim() || null,
      scope: draftScope.value,
      sessionsIncluded: Number(v.sessionsIncluded),
      validityDays: Number(v.validityDays),
      priceCop: priceCop.value ?? 0,
      serviceId: v.serviceId || null,
      maxMembers: Number(v.maxMembers),
      isActive: draftActive.value,
    };

    if (editingId.value !== null) {
      const updated = await mutationApi.request<PlanDto>(`/api/admin/plans/${editingId.value}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      replaceRow(updated);
      toast.success('Paquete actualizado');
      closeDialog();
      return;
    }

    await mutationApi.request<PlanDto>('/api/admin/plans', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    closeDialog();
    toast.success('Paquete creado');
    await load();
  });
}
</script>

<template>
  <section class="plans" aria-label="Catálogo de planes">
    <ToastRegion />

    <div class="toolbar">
      <form class="filters" method="get" @submit.prevent="onFilterSubmit">
        <FormField label="Buscar" class="filters__search" v-slot="{ id, describedBy }">
          <input
            :id="id"
            v-model="draftQ"
            name="pq"
            type="search"
            class="control"
            placeholder="Nombre o descripción"
            :aria-describedby="describedBy"
            autocomplete="off"
          />
        </FormField>

        <FormField label="Alcance" v-slot="{ id }">
          <select
            :id="id"
            :value="filters.pscope"
            name="pscope"
            class="control"
            @change="onScopeFilterChange"
          >
            <option value="">Todos</option>
            <option v-for="opt in scopeOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <FormField label="Estado" v-slot="{ id }">
          <select
            :id="id"
            :value="filters.pactive"
            name="pactive"
            class="control"
            @change="onActiveFilterChange"
          >
            <option v-for="opt in activeOptions" :key="opt.key" :value="opt.key">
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
        Nuevo paquete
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
        caption="Paquetes del catálogo"
        caption-hidden
        region-label="Paquetes del catálogo"
        :busy="loading"
      >
        <template #cell-name="{ row }">
          <span class="row-title">{{ row.name }}</span>
          <span v-if="row.serviceName" class="row-note">{{ row.serviceName }}</span>
          <span v-else-if="row.description" class="row-note">{{ row.description }}</span>
        </template>

        <template #cell-scope="{ row }">
          <StatusBadge
            :label="PLAN_SCOPE_LABELS[row.scope]"
            :tone="PLAN_SCOPE_TONES[row.scope]"
          />
          <span class="row-note">
            {{ row.maxMembers === 1 ? 'Una persona' : `Hasta ${row.maxMembers} personas` }}
          </span>
        </template>

        <template #cell-sessions="{ row }">
          <span class="row-price">{{ row.sessionsIncluded }}</span>
          <span class="row-note">sesiones incluidas</span>
        </template>

        <template #cell-validity="{ row }">
          <span class="row-price">{{ row.validityDays }}</span>
          <span class="row-note">días desde el inicio</span>
        </template>

        <template #cell-price="{ row }">
          <span class="row-price">{{ formatCop(row.priceCop) }}</span>
          <span class="row-note">por paquete</span>
        </template>

        <template #cell-status="{ row }">
          <StatusBadge
            :label="row.isActive ? 'Activo' : 'Inactivo'"
            :tone="row.isActive ? 'success' : 'neutral'"
            dot
          />
        </template>

        <template #cell-actions="{ row }">
          <span class="row-actions">
            <button type="button" class="btn btn--ghost" @click="startEdit(row)">
              Editar
            </button>
            <button
              v-if="!row.isActive"
              type="button"
              class="btn btn--ghost"
              @click="requestActiveChange(row, true)"
            >
              Activar
            </button>
            <button
              v-else
              type="button"
              class="btn btn--danger-ghost"
              @click="requestActiveChange(row, false)"
            >
              Desactivar
            </button>
          </span>
        </template>
      </DataTable>

      <div v-else class="empty-wrap">
        <EmptyState
          v-if="hasActiveFilters"
          title="Sin resultados"
          description="Ningún paquete coincide con los filtros actuales."
        >
          <template #action>
            <button type="button" class="btn btn--ghost" @click="clearFilters">
              Limpiar filtros
            </button>
          </template>
        </EmptyState>
        <EmptyState
          v-else
          title="Aún no hay paquetes"
          description="Crea el primer paquete individual o grupal para asignarlo a los beneficiarios."
        >
          <template #action>
            <button type="button" class="btn btn--primary" @click="startCreate($event)">
              Nuevo paquete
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
        label="Paginación de paquetes"
        @navigate="goToPage"
      />
    </template>

    <!-- Creación / edición -->
    <AppDialog
      :open="dialogOpen"
      :title="editingId === null ? 'Nuevo paquete' : 'Editar paquete'"
      description="Las sesiones, la vigencia y el precio definen el paquete; las asignaciones conservan su propio saldo."
      size="lg"
      :dismissible="!submitting"
      @update:open="closeDialog"
    >
      <form id="plan-form" class="form-stack" novalidate @submit.prevent="save">
        <div v-if="showSummary && submitError" class="form-summary" role="alert">
          {{ submitError }}
        </div>

        <fieldset class="form-section">
          <legend>Paquete</legend>
          <div class="form-grid">
            <FormField
              label="Nombre"
              required
              class="form-grid__wide"
              :error="formErrors.name"
              v-slot="{ id, describedBy, invalid }"
            >
              <input
                :id="id"
                v-model="formValues.name"
                class="control"
                placeholder="Paquete de 12 sesiones"
                :aria-describedby="describedBy"
                :aria-invalid="invalid || undefined"
                required
                @blur="onFieldBlur('name')"
                @input="onFieldInput('name')"
              />
            </FormField>

            <ChoiceGroup
              type="radio"
              name="plan-scope"
              legend="Alcance"
              :options="scopeChoices"
              :model-value="draftScope"
              @update:model-value="onScopeChange"
            />

            <FormField label="Servicio o programa" hint="Opcional: vincula el paquete al catálogo." v-slot="{ id }">
              <select :id="id" v-model="formValues.serviceId" class="control">
                <option value="">Sin servicio asociado</option>
                <option v-for="opt in props.services" :key="opt.id" :value="opt.id">
                  {{ opt.name }}
                </option>
              </select>
            </FormField>
          </div>
        </fieldset>

        <fieldset class="form-section">
          <legend>Condiciones</legend>
          <div class="form-grid">
            <NumberField
              v-model="formValues.sessionsIncluded"
              label="Sesiones incluidas"
              hint="Máximo 1000."
              required
              :error="formErrors.sessionsIncluded"
              @blur="onFieldBlur('sessionsIncluded')"
              @input="onFieldInput('sessionsIncluded')"
            />

            <NumberField
              v-model="formValues.validityDays"
              label="Vigencia"
              hint="Entre 1 y 1095 días desde el inicio."
              suffix="días"
              required
              :error="formErrors.validityDays"
              @blur="onFieldBlur('validityDays')"
              @input="onFieldInput('validityDays')"
            />

            <NumberField
              v-model="formValues.maxMembers"
              label="Cupo de beneficiarios"
              hint="Individual: 1 persona. Grupal: mínimo 2."
              suffix="pers."
              required
              :error="formErrors.maxMembers"
              @blur="onFieldBlur('maxMembers')"
              @input="onFieldInput('maxMembers')"
            />

            <CurrencyInput
              v-model="priceCop"
              label="Precio del paquete (COP)"
              hint="Entero en pesos; $0 si es sin costo."
              :error="priceError"
            />
          </div>
        </fieldset>

        <fieldset class="form-section">
          <legend>Detalles</legend>
          <div class="form-grid">
            <TextareaField
              v-model="formValues.description"
              label="Descripción"
              hint="Máximo 4000 caracteres."
              class="form-grid__wide"
              :rows="3"
              :maxlength="4000"
            />

            <SwitchField
              v-model="draftActive"
              label="Activo para nuevas asignaciones"
              hint="Los paquetes inactivos no se ofrecen al asignar."
              class="form-grid__wide"
            />
          </div>
        </fieldset>
      </form>

      <template #footer>
        <button type="button" class="btn btn--ghost" :disabled="submitting" @click="closeDialog">
          Cancelar
        </button>
        <button
          type="submit"
          form="plan-form"
          class="btn btn--primary"
          :aria-busy="submitting || undefined"
          :disabled="submitting"
        >
          {{ editingId === null ? 'Crear paquete' : 'Guardar cambios' }}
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
.plans {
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
</style>
