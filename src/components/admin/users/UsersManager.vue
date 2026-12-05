<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import {
  ACCOUNT_STATUS_LABELS,
  ACCOUNT_STATUS_TONES,
  DOCUMENT_TYPE_LABELS,
  USER_CATEGORY_LABELS,
  USER_CATEGORY_TONES,
} from '../../../lib/admin-contract';
import type {
  AccountStatus,
  DocumentType,
  UserCategory,
  UserListDto,
  UserProfileDto,
} from '../../../lib/admin-contract';
import { ApiFormError } from '../../../lib/api-contract';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { useConfirm } from '../../../lib/composables/useConfirm';
import { useDialog } from '../../../lib/composables/useDialog';
import { useForm } from '../../../lib/composables/useForm';
import { useToast } from '../../../lib/composables/useToast';
import { useUrlFilters } from '../../../lib/composables/useUrlFilters';
import { formatBogotaDateOnly } from '../../../lib/datetime';
import AppDialog from '../shared/AppDialog.vue';
import ConfirmDialog from '../shared/ConfirmDialog.vue';
import DataTable from '../shared/DataTable.vue';
import EmptyState from '../shared/EmptyState.vue';
import FormField from '../shared/FormField.vue';
import PaginationNav from '../shared/PaginationNav.vue';
import StatusBadge from '../shared/StatusBadge.vue';
import ToastRegion from '../shared/ToastRegion.vue';
import { Plus } from '../shared/svg';
import type { DataTableColumn } from '../shared/types';

/**
 * Listado de usuarios (spec 02 §11.1, §11.7): filtros de búsqueda,
 * categoría y estado sincronizados con la URL (`useUrlFilters`), creación
 * de perfiles `unclaimed` y suspensión con confirmación accesible.
 *
 * - Datos iniciales en SSR (`initial`); si el SSR falló (`null`), carga
 *   al montar y ofrece reintento.
 * - Tras cada mutación actualiza su estado local (spec §11.3): la tabla
 *   y el total se refrescan con `load()` contra `GET /api/admin/users`.
 */

const props = defineProps<{ initial: UserListDto | null }>();

const { filters, apply, reset } = useUrlFilters({ q: '', status: '', category: '', page: '1' });
const { request } = useApi(); // Carga del listado.
const mutationApi = useApi(); // Altas y cambios de estado: no comparten abort con `load()`.
const toast = useToast();
const { state: confirmState, confirm, onConfirm, onCancel } = useConfirm();
const { isOpen: createOpen, open: openCreateDialog, close: closeCreateDialog } = useDialog();

const items = ref<UserProfileDto[]>(props.initial?.items ?? []);
const page = ref(props.initial?.page ?? 1);
const perPage = ref(props.initial?.perPage ?? 25);
const total = ref(props.initial?.total ?? 0);
const loading = ref(false);
const loadError = ref<string | null>(null);

/** Copia editable de `filters.q` para no consultar en cada tecla. */
const draftQ = ref(filters.q ?? '');

const pages = computed(() => Math.max(1, Math.ceil(total.value / perPage.value)));
const hasActiveFilters = computed(() => Boolean(filters.q || filters.status || filters.category));

const statusOptions = (Object.keys(ACCOUNT_STATUS_LABELS) as AccountStatus[]).map((key) => ({
  key,
  label: ACCOUNT_STATUS_LABELS[key],
}));
const categoryOptions = (Object.keys(USER_CATEGORY_LABELS) as UserCategory[]).map((key) => ({
  key,
  label: USER_CATEGORY_LABELS[key],
}));

const columns: DataTableColumn<UserProfileDto>[] = [
  { key: 'name', label: 'Nombre', value: (row) => `${row.firstName} ${row.lastName}` },
  {
    key: 'categories',
    label: 'Categorías',
    value: (row) => row.categories.map((c) => USER_CATEGORY_LABELS[c]).join(', '),
  },
  { key: 'status', label: 'Estado', value: (row) => ACCOUNT_STATUS_LABELS[row.accountStatus] },
  { key: 'created', label: 'Creado', value: (row) => formatBogotaDateOnly(row.createdAt) },
  { key: 'actions', label: 'Acciones', value: () => '' },
];

const paginationParams = computed(() => {
  const params: Record<string, string> = {};
  if (filters.q) params.q = filters.q;
  if (filters.status) params.status = filters.status;
  if (filters.category) params.category = filters.category;
  return params;
});

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = null;
  try {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.status) params.set('status', filters.status);
    if (filters.category) params.set('category', filters.category);
    const targetPage = filters.page ?? '1';
    if (Number(targetPage) > 1) params.set('page', targetPage);

    const data = await request<UserListDto>(`/api/admin/users?${params.toString()}`);
    items.value = data.items;
    page.value = data.page;
    perPage.value = data.perPage;
    total.value = data.total;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'aborted') return;
    loadError.value =
      error instanceof Error && error.message ? error.message : 'No pudimos cargar los perfiles.';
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

function onCategoryChange(event: Event): void {
  apply({ category: (event.target as HTMLSelectElement).value, page: '1' });
}

function onStatusChange(event: Event): void {
  apply({ status: (event.target as HTMLSelectElement).value, page: '1' });
}

function rowKey(row: UserProfileDto): string {
  return row.id;
}

function clearFilters(): void {
  draftQ.value = '';
  reset(); // Defaults + URL limpia → el watcher recarga.
}

function goToPage(target: number): void {
  apply({ page: String(target) });
}

/* --------------------------- Mutaciones de fila --------------------------- */

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError && error.code === 'aborted') return '';
  return error instanceof Error && error.message ? error.message : fallback;
}

function replaceRow(updated: UserProfileDto): void {
  const index = items.value.findIndex((item) => item.id === updated.id);
  if (index >= 0) items.value[index] = updated;
}

async function setAccountStatus(row: UserProfileDto, status: AccountStatus): Promise<void> {
  try {
    const updated = await mutationApi.request<UserProfileDto>(`/api/admin/users/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ accountStatus: status }),
    });
    replaceRow(updated);
    toast.success(status === 'suspended' ? 'Cuenta suspendida' : 'Cuenta reactivada');
  } catch (error) {
    const message = errorMessage(error, 'No pudimos actualizar la cuenta.');
    if (message) toast.error(message);
  }
}

async function requestSuspend(row: UserProfileDto): Promise<void> {
  const result = await confirm({
    title: 'Suspender cuenta',
    message: `${row.firstName} ${row.lastName} dejará de poder agendar actividades hasta que se reactive.`,
    confirmLabel: 'Suspender',
  });
  if (!result.confirmed) return;
  await setAccountStatus(row, 'suspended');
}

function requestReactivate(row: UserProfileDto): void {
  void setAccountStatus(row, 'active');
}

/* ------------------------------ Creación ---------------------------------- */

const {
  values: createValues,
  errors: createErrors,
  submitting: creating,
  submitError: createSubmitError,
  showSummary: createShowSummary,
  onBlur: onCreateBlur,
  onInput: onCreateInput,
  submit: submitCreate,
} = useForm(
  { firstName: '', lastName: '', email: '', phone: '', documentType: '', documentNumber: '' },
  {
    rules: {
      firstName: (v) => (v.trim().length > 0 ? null : 'Escribe el nombre'),
      lastName: (v) => (v.trim().length > 0 ? null : 'Escribe el apellido'),
      email: (v) => (v.trim().length === 0 || v.includes('@') ? null : 'Correo inválido'),
      phone: (v) =>
        v.trim().length === 0 || /^\+?[0-9 ()\-]{7,20}$/.test(v.trim())
          ? null
          : 'Teléfono inválido',
      documentNumber: (v) =>
        v.trim().length === 0 || v.trim().length >= 3 ? null : 'Mínimo 3 caracteres',
    },
  },
);

const documentTypeOptions = (Object.keys(DOCUMENT_TYPE_LABELS) as DocumentType[]).map((key) => ({
  key,
  label: DOCUMENT_TYPE_LABELS[key],
}));

const newCategories = ref<UserCategory[]>(['member']);
const categoriesError = ref<string | null>(null);

function toggleCategory(category: UserCategory): void {
  const index = newCategories.value.indexOf(category);
  if (index >= 0) newCategories.value.splice(index, 1);
  else newCategories.value.push(category);
  if (newCategories.value.length > 0) categoriesError.value = null;
}

function resetCreateForm(): void {
  createValues.firstName = '';
  createValues.lastName = '';
  createValues.email = '';
  createValues.phone = '';
  createValues.documentType = '';
  createValues.documentNumber = '';
  newCategories.value = ['member'];
  categoriesError.value = null;
}

function startCreate(event: Event): void {
  resetCreateForm();
  openCreateDialog(event);
}

async function createProfile(): Promise<void> {
  await submitCreate(async (v) => {
    categoriesError.value =
      newCategories.value.length > 0 ? null : 'Selecciona al menos una categoría';
    if (categoriesError.value) {
      throw new ApiFormError('Revisa los datos enviados', {});
    }
    if ((v.documentType === '') !== (v.documentNumber.trim() === '')) {
      throw new ApiFormError('Revisa los datos enviados', {
        documentNumber: ['Tipo y número de documento deben ir juntos'],
      });
    }

    await mutationApi.request<UserProfileDto>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify({
        firstName: v.firstName.trim(),
        lastName: v.lastName.trim(),
        email: v.email.trim() || null,
        phone: v.phone.trim() || null,
        documentType: v.documentType || null,
        documentNumber: v.documentNumber.trim() || null,
        categories: [...newCategories.value],
      }),
    });

    closeCreateDialog();
    toast.success('Perfil creado. Se activará cuando su correo inicie sesión.');
    await load();
  });
}
</script>

<template>
  <section class="users" aria-label="Listado de usuarios">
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
            placeholder="Nombre o correo"
            :aria-describedby="describedBy"
            autocomplete="off"
          />
        </FormField>

        <FormField label="Categoría" v-slot="{ id }">
          <select
            :id="id"
            :value="filters.category"
            name="category"
            class="control"
            @change="onCategoryChange"
          >
            <option value="">Todas</option>
            <option v-for="opt in categoryOptions" :key="opt.key" :value="opt.key">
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
        Nuevo perfil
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
        caption="Perfiles registrados"
        caption-hidden
        region-label="Perfiles registrados"
        :busy="loading"
      >
        <template #cell-name="{ row }">
          <a class="row-name" :href="`/admin/usuarios/${row.id}`">{{ row.firstName }} {{ row.lastName }}</a>
          <span class="row-email">{{ row.email ?? 'Sin correo registrado' }}</span>
        </template>

        <template #cell-categories="{ row }">
          <span class="badges">
            <StatusBadge
              v-for="category in row.categories"
              :key="category"
              :label="USER_CATEGORY_LABELS[category]"
              :tone="USER_CATEGORY_TONES[category]"
            />
          </span>
        </template>

        <template #cell-status="{ row }">
          <StatusBadge
            :label="ACCOUNT_STATUS_LABELS[row.accountStatus]"
            :tone="ACCOUNT_STATUS_TONES[row.accountStatus]"
            dot
          />
        </template>

        <template #cell-actions="{ row }">
          <span class="row-actions">
            <a class="row-actions__link" :href="`/admin/usuarios/${row.id}`">Ver ficha</a>
            <button
              v-if="row.hasAccount && row.accountStatus === 'active'"
              type="button"
              class="btn btn--danger-ghost"
              @click="requestSuspend(row)"
            >
              Suspender
            </button>
            <button
              v-if="row.hasAccount && row.accountStatus === 'suspended'"
              type="button"
              class="btn btn--ghost"
              @click="requestReactivate(row)"
            >
              Reactivar
            </button>
            <span v-if="!row.hasAccount" class="row-actions__note">Sin acceso aún</span>
          </span>
        </template>
      </DataTable>

      <div v-else class="empty-wrap">
        <EmptyState
          v-if="hasActiveFilters"
          title="Sin resultados"
          description="Ningún perfil coincide con los filtros actuales."
        >
          <template #action>
            <button type="button" class="btn btn--ghost" @click="clearFilters">
              Limpiar filtros
            </button>
          </template>
        </EmptyState>
        <EmptyState
          v-else
          title="Aún no hay perfiles"
          description="Crea el primer perfil para empezar a gestionar usuarios."
        >
          <template #action>
            <button type="button" class="btn btn--primary" @click="startCreate($event)">
              Nuevo perfil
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
        label="Paginación de usuarios"
        @navigate="goToPage"
      />
    </template>

    <!-- Creación de perfil unclaimed -->
    <AppDialog
      :open="createOpen"
      title="Nuevo perfil"
      description="Se creará sin reclamar: la cuenta se activará cuando su correo inicie sesión."
      size="lg"
      :dismissible="!creating"
      @update:open="closeCreateDialog"
    >
      <form class="form-grid" novalidate @submit.prevent="createProfile">
        <p
          v-if="createShowSummary && createSubmitError"
          class="form-summary"
          role="alert"
        >
          {{ createSubmitError }}
        </p>

        <FormField label="Nombre" required :error="createErrors.firstName" v-slot="{ id, describedBy, invalid }">
          <input
            :id="id"
            v-model="createValues.firstName"
            class="control"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            autocomplete="given-name"
            required
            @blur="onCreateBlur('firstName')"
            @input="onCreateInput('firstName')"
          />
        </FormField>

        <FormField label="Apellido" required :error="createErrors.lastName" v-slot="{ id, describedBy, invalid }">
          <input
            :id="id"
            v-model="createValues.lastName"
            class="control"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            autocomplete="family-name"
            required
            @blur="onCreateBlur('lastName')"
            @input="onCreateInput('lastName')"
          />
        </FormField>

        <FormField
          label="Correo"
          hint="Sin correo no podrá reclamar la cuenta desde el inicio de sesión."
          :error="createErrors.email"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="createValues.email"
            class="control"
            type="email"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            autocomplete="email"
            @blur="onCreateBlur('email')"
            @input="onCreateInput('email')"
          />
        </FormField>

        <FormField label="Teléfono" :error="createErrors.phone" v-slot="{ id, describedBy, invalid }">
          <input
            :id="id"
            v-model="createValues.phone"
            class="control"
            type="tel"
            placeholder="+57 300 1234567"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            autocomplete="tel"
            @blur="onCreateBlur('phone')"
            @input="onCreateInput('phone')"
          />
        </FormField>

        <FormField label="Tipo de documento" v-slot="{ id }">
          <select :id="id" v-model="createValues.documentType" class="control">
            <option value="">Sin documento</option>
            <option v-for="opt in documentTypeOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <FormField
          label="Número de documento"
          hint="El tipo y el número deben ir juntos."
          :error="createErrors.documentNumber"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="createValues.documentNumber"
            class="control"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            @blur="onCreateBlur('documentNumber')"
            @input="onCreateInput('documentNumber')"
          />
        </FormField>

        <fieldset class="categories">
          <legend class="categories__legend">
            Categorías
            <span aria-hidden="true">*</span>
            <span class="sr-only"> (obligatorio)</span>
          </legend>
          <div class="categories__list">
            <label v-for="opt in categoryOptions" :key="opt.key" class="categories__option">
              <input
                type="checkbox"
                :value="opt.key"
                :checked="newCategories.includes(opt.key)"
                @change="toggleCategory(opt.key)"
              />
              <span>{{ opt.label }}</span>
            </label>
          </div>
          <p v-if="categoriesError" class="categories__error" role="alert">
            {{ categoriesError }}
          </p>
        </fieldset>
      </form>

      <template #footer>
        <button type="button" class="btn btn--ghost" :disabled="creating" @click="closeCreateDialog">
          Cancelar
        </button>
        <button
          type="button"
          class="btn btn--primary"
          :aria-busy="creating || undefined"
          :disabled="creating"
          @click="createProfile"
        >
          Crear perfil
        </button>
      </template>
    </AppDialog>

    <!-- Suspensión con confirmación accesible -->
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
.users {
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

.row-name {
  display: block;
  color: var(--color-text-primary);
  font-weight: 600;
  text-decoration: none;
}

.row-name:hover {
  text-decoration: underline;
}

.row-email {
  display: block;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.badges {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
}

.row-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.row-actions__link {
  color: var(--color-brand-cyan-ink);
  font-weight: 600;
  text-decoration: none;
}

.row-actions__link:hover {
  text-decoration: underline;
}

.row-actions__note {
  color: var(--color-text-muted);
  font-size: var(--text-xs);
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

.categories {
  grid-column: 1 / -1;
  margin: 0;
  padding: 0;
  border: 0;
}

.categories__legend {
  padding: 0;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.categories__list {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-block-start: 0.5rem;
}

.categories__option {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  min-height: 2.75rem;
  padding: 0 0.5rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  font-size: var(--text-sm);
  cursor: pointer;
}

.categories__option:has(input:focus-visible) {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.categories__error {
  margin: 0.5rem 0 0;
  font-size: var(--text-xs);
  color: var(--color-feedback-danger-ink);
}
</style>
