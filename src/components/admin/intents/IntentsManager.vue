<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import {
  INTENT_SOURCE_LABELS,
  INTENT_STATUS_LABELS,
  INTENT_STATUS_TONES,
  USER_CATEGORY_LABELS,
  USER_CATEGORY_TONES,
} from '../../../lib/admin-contract';
import type { IntentStatus, PlanAssignmentListDto, UserCategory } from '../../../lib/admin-contract';
import type {
  AdminIntentDto,
  AdminIntentListDto,
  AdminIntentUpdateResultDto,
} from '../../../lib/portal-contract';
import { ApiFormError } from '../../../lib/api-contract';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { useDialog } from '../../../lib/composables/useDialog';
import { useForm } from '../../../lib/composables/useForm';
import { useToast } from '../../../lib/composables/useToast';
import { useUrlFilters } from '../../../lib/composables/useUrlFilters';
import { formatBogotaDateOnly, formatBogotaDateTime } from '../../../lib/datetime';
import AppDialog from '../shared/AppDialog.vue';
import DataTable from '../shared/DataTable.vue';
import EmptyState from '../shared/EmptyState.vue';
import FormField from '../shared/FormField.vue';
import PaginationNav from '../shared/PaginationNav.vue';
import StatusBadge from '../shared/StatusBadge.vue';
import ToastRegion from '../shared/ToastRegion.vue';
import type { DataTableColumn } from '../shared/types';

/**
 * Solicitudes de intención (spec 03 §12.8, §13.10–§13.11): listado
 * filtrable/paginado sobre `v_intent_detail` y revisión en `AppDialog`.
 *
 * - Datos iniciales en SSR (`initial`); si el SSR falló (`null`), carga al
 *   montar y ofrece reintento (patrón de `UsersManager`).
 * - La revisión guarda estado, notas internas y paquete con
 *   `PATCH /api/admin/intents/[id]` (RPC `admin_review_intent`).
 * - «Asignar plan» reutiliza `/admin/planes?holder=&intent=`: al crear allí
 *   el paquete, esa página vincula la intención a `plan_assigned`.
 * - Estados editables: `new`, `reviewing`, `plan_assigned`, `closed`
 *   (decisión 1C.5-B2); `withdrawn` solo se muestra si ya lo tiene la fila.
 */

const props = defineProps<{ initial: AdminIntentListDto | null }>();

const { filters, apply, reset } = useUrlFilters({ q: '', status: '', category: '', page: '1' });
const { request } = useApi(); // Carga del listado.
const mutationApi = useApi(); // Revisión: no comparte abort con `load()`.
const planApi = useApi(); // Paquetes del titular para vincular.
const toast = useToast();
const { isOpen: reviewOpen, open: openReviewDialog, close: closeReviewDialog } = useDialog();

const items = ref<AdminIntentDto[]>(props.initial?.items ?? []);
const page = ref(props.initial?.page ?? 1);
const perPage = ref(props.initial?.perPage ?? 25);
const total = ref(props.initial?.total ?? 0);
const loading = ref(false);
const loadError = ref<string | null>(null);

/** Copia editable de `filters.q` para no consultar en cada tecla. */
const draftQ = ref(filters.q ?? '');

const pages = computed(() => Math.max(1, Math.ceil(total.value / perPage.value)));
const hasActiveFilters = computed(() => Boolean(filters.q || filters.status || filters.category));

/** Estados que el panel admin puede fijar (decisión 1C.5-B2). */
const EDITABLE_STATUSES: IntentStatus[] = ['new', 'reviewing', 'plan_assigned', 'closed'];

const statusFilterOptions = (Object.keys(INTENT_STATUS_LABELS) as IntentStatus[]).map((key) => ({
  key,
  label: INTENT_STATUS_LABELS[key],
}));
const categoryOptions = (Object.keys(USER_CATEGORY_LABELS) as UserCategory[]).map((key) => ({
  key,
  label: USER_CATEGORY_LABELS[key],
}));

const columns: DataTableColumn<AdminIntentDto>[] = [
  { key: 'created', label: 'Fecha', value: (row) => formatBogotaDateOnly(row.createdAt) },
  { key: 'person', label: 'Persona', value: (row) => row.profileName },
  {
    key: 'category',
    label: 'Categoría',
    value: (row) => (row.category ? USER_CATEGORY_LABELS[row.category] : 'Sin categoría'),
  },
  { key: 'service', label: 'Servicio', value: (row) => row.serviceTitle ?? 'Sin servicio' },
  { key: 'notes', label: 'Notas', value: (row) => row.notes ?? '—' },
  { key: 'status', label: 'Estado', value: (row) => INTENT_STATUS_LABELS[row.status] },
  { key: 'plan', label: 'Plan asignado', value: (row) => row.assignedPlanName ?? '—' },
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

    const data = await request<AdminIntentListDto>(`/api/admin/intents?${params.toString()}`);
    items.value = data.items;
    page.value = data.page;
    perPage.value = data.perPage;
    total.value = data.total;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'aborted') return;
    loadError.value =
      error instanceof Error && error.message ? error.message : 'No pudimos cargar las solicitudes.';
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

function rowKey(row: AdminIntentDto): string {
  return row.id;
}

function clearFilters(): void {
  draftQ.value = '';
  reset(); // Defaults + URL limpia → el watcher recarga.
}

function goToPage(target: number): void {
  apply({ page: String(target) });
}

/* ---------------------------- Panel de revisión --------------------------- */

const active = ref<AdminIntentDto | null>(null);

const reviewForm = useForm(
  { status: '', adminNotes: '' },
  {
    rules: {
      status: (v) => (v.trim() === '' ? 'Selecciona un estado' : null),
      adminNotes: (v) => (v.length <= 2000 ? null : 'Máximo 2000 caracteres'),
    },
  },
);

/** Paquetes existentes del titular, para vincular sin salir del panel. */
const planOptions = ref<{ id: string; label: string }[]>([]);
const selectedPlanId = ref('');

const reviewStatusOptions = computed(() => {
  const keys: IntentStatus[] = [...EDITABLE_STATUSES];
  const current = active.value?.status;
  if (current && !keys.includes(current)) keys.push(current);
  return keys.map((key) => ({ key, label: INTENT_STATUS_LABELS[key] }));
});

const assignHref = computed(() => {
  const row = active.value;
  if (!row || row.profileId === '') return '/admin/planes';
  return `/admin/planes?holder=${encodeURIComponent(row.profileId)}&intent=${encodeURIComponent(row.id)}`;
});

function optionLabel(row: AdminIntentDto): string {
  return `${row.profileName} — ${row.serviceTitle ?? 'plan o servicio a la medida'}`;
}

async function loadHolderPlans(row: AdminIntentDto): Promise<void> {
  try {
    const data = await planApi.request<PlanAssignmentListDto>(
      `/api/admin/plan-assignments?q=${encodeURIComponent(row.profileName)}&perPage=12`,
    );
    const seen = new Set(planOptions.value.map((option) => option.id));
    for (const item of data.items) {
      // `q` busca por nombre y puede traer homónimos: solo el titular real.
      if (row.profileId !== '' && item.holderProfileId !== row.profileId) continue;
      if (seen.has(item.id)) continue;
      planOptions.value.push({
        id: item.id,
        label: `${item.planName} · vence ${formatBogotaDateOnly(item.expiresOn)}`,
      });
    }
  } catch {
    // El buscador no bloquea la revisión: se conservan las opciones actuales.
  }
}

function openReview(row: AdminIntentDto, event: Event): void {
  active.value = row;
  reviewForm.values.status = row.status;
  reviewForm.values.adminNotes = row.adminNotes ?? '';
  selectedPlanId.value = row.assignedUserPlanId ?? '';
  planOptions.value =
    row.assignedUserPlanId && row.assignedPlanName
      ? [{ id: row.assignedUserPlanId, label: `${row.assignedPlanName} (actual)` }]
      : [];
  openReviewDialog(event);
  void loadHolderPlans(row);
}

async function saveReview(): Promise<void> {
  const row = active.value;
  if (!row) return;

  await reviewForm.submit(async (v) => {
    const status = v.status as IntentStatus;
    if (
      status === 'plan_assigned' &&
      selectedPlanId.value === '' &&
      row.assignedUserPlanId === null
    ) {
      throw new ApiFormError('Selecciona un paquete para marcar «Plan asignado»', {
        status: ['Vincula un paquete existente o usa «Asignar plan» para crearlo'],
      });
    }

    await mutationApi.request<AdminIntentUpdateResultDto>(`/api/admin/intents/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        adminNotes: v.adminNotes.trim(),
        assignedUserPlanId: selectedPlanId.value === '' ? null : selectedPlanId.value,
      }),
    });

    closeReviewDialog();
    toast.success('Solicitud actualizada');
    await load();
  });
}
</script>

<template>
  <section class="intents" aria-label="Listado de solicitudes">
    <ToastRegion />

    <form class="filters" method="get" @submit.prevent="onFilterSubmit">
      <FormField label="Buscar" class="filters__search" v-slot="{ id, describedBy }">
        <input
          :id="id"
          v-model="draftQ"
          name="q"
          type="search"
          class="control"
          placeholder="Persona, correo, servicio o notas"
          :aria-describedby="describedBy"
          autocomplete="off"
        />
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
          <option v-for="opt in statusFilterOptions" :key="opt.key" :value="opt.key">
            {{ opt.label }}
          </option>
        </select>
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
      <button type="button" class="btn btn--ghost" @click="load">Reintentar</button>
    </div>

    <template v-else>
      <DataTable
        v-if="items.length > 0 || loading"
        :columns="columns"
        :rows="items"
        :row-key="rowKey"
        caption="Solicitudes de intención"
        caption-hidden
        region-label="Solicitudes de intención"
        :busy="loading"
      >
        <template #cell-created="{ row }">
          <time class="row-date" :datetime="row.createdAt">
            {{ formatBogotaDateOnly(row.createdAt) }}
          </time>
          <span class="row-date__time">{{ formatBogotaDateTime(row.createdAt) }}</span>
        </template>

        <template #cell-person="{ row }">
          <span class="row-name">{{ row.profileName }}</span>
          <span class="row-email">{{ row.profileEmail ?? 'Sin correo registrado' }}</span>
        </template>

        <template #cell-category="{ row }">
          <StatusBadge
            v-if="row.category"
            :label="USER_CATEGORY_LABELS[row.category]"
            :tone="USER_CATEGORY_TONES[row.category]"
          />
          <span v-else class="row-muted">Sin categoría</span>
        </template>

        <template #cell-notes="{ row }">
          <span class="row-notes" :title="row.notes ?? undefined">{{ row.notes ?? '—' }}</span>
        </template>

        <template #cell-status="{ row }">
          <StatusBadge
            :label="INTENT_STATUS_LABELS[row.status]"
            :tone="INTENT_STATUS_TONES[row.status]"
            dot
          />
        </template>

        <template #cell-actions="{ row }">
          <span class="row-actions">
            <button type="button" class="btn btn--ghost" @click="openReview(row, $event)">
              Revisar
            </button>
          </span>
        </template>
      </DataTable>

      <div v-else class="empty-wrap">
        <EmptyState
          v-if="hasActiveFilters"
          title="Sin resultados"
          description="Ninguna solicitud coincide con los filtros actuales."
        >
          <template #action>
            <button type="button" class="btn btn--ghost" @click="clearFilters">
              Limpiar filtros
            </button>
          </template>
        </EmptyState>
        <EmptyState
          v-else
          title="Aún no hay solicitudes"
          description="Las intenciones que registren los usuarios aparecerán aquí para su revisión."
        />
      </div>

      <PaginationNav
        v-if="total > perPage"
        class="pager"
        :page="page"
        :pages="pages"
        :params="paginationParams"
        label="Paginación de solicitudes"
        @navigate="goToPage"
      />
    </template>

    <!-- Revisión de la solicitud -->
    <AppDialog
      :open="reviewOpen && active !== null"
      :title="active ? `Solicitud de ${active.profileName}` : 'Revisar solicitud'"
      :description="active ? optionLabel(active) : undefined"
      size="lg"
      :dismissible="!reviewForm.submitting.value"
      @update:open="closeReviewDialog"
    >
      <template v-if="active">
        <dl class="summary">
          <div class="summary__item">
            <dt class="summary__label">Recibida</dt>
            <dd class="summary__value">{{ formatBogotaDateTime(active.createdAt) }}</dd>
          </div>
          <div class="summary__item">
            <dt class="summary__label">Origen</dt>
            <dd class="summary__value">{{ INTENT_SOURCE_LABELS[active.source] }}</dd>
          </div>
          <div class="summary__item">
            <dt class="summary__label">Servicio</dt>
            <dd class="summary__value">{{ active.serviceTitle ?? 'Sin servicio específico' }}</dd>
          </div>
          <div class="summary__item">
            <dt class="summary__label">Última revisión</dt>
            <dd class="summary__value">
              {{ active.reviewedAt ? formatBogotaDateTime(active.reviewedAt) : 'Sin revisar' }}
            </dd>
          </div>
        </dl>

        <p class="request-note">
          <span class="request-note__label">Lo que pidió:</span>
          {{ active.notes ?? 'Sin notas de la persona solicitante.' }}
        </p>

        <form class="form-grid" novalidate @submit.prevent="saveReview">
          <div
            v-if="reviewForm.showSummary.value && reviewForm.submitError.value"
            class="form-summary"
            role="alert"
          >
            {{ reviewForm.submitError.value }}
          </div>

          <FormField
            label="Estado"
            required
            :error="reviewForm.errors.status"
            v-slot="{ id, describedBy, invalid }"
          >
            <select
              :id="id"
              v-model="reviewForm.values.status"
              class="control"
              :aria-describedby="describedBy"
              :aria-invalid="invalid || undefined"
              required
              @blur="reviewForm.onBlur('status')"
              @change="reviewForm.onInput('status')"
            >
              <option v-for="opt in reviewStatusOptions" :key="opt.key" :value="opt.key">
                {{ opt.label }}
              </option>
            </select>
          </FormField>

          <FormField
            label="Paquete vinculado"
            hint="Si cambias el paquete, queda registrado en la intención."
            v-slot="{ id, describedBy }"
          >
            <select
              :id="id"
              v-model="selectedPlanId"
              class="control"
              :aria-describedby="describedBy"
            >
              <option v-if="!active.assignedUserPlanId" value="">
                Sin paquete todavía
              </option>
              <option v-for="opt in planOptions" :key="opt.id" :value="opt.id">
                {{ opt.label }}
              </option>
            </select>
          </FormField>

          <FormField
            label="Notas internas"
            hint="Solo las ve el equipo. Máximo 2000 caracteres."
            class="form-grid__wide"
            :error="reviewForm.errors.adminNotes"
            v-slot="{ id, describedBy, invalid }"
          >
            <textarea
              :id="id"
              v-model="reviewForm.values.adminNotes"
              class="control control--area"
              rows="3"
              maxlength="2000"
              :aria-describedby="describedBy"
              :aria-invalid="invalid || undefined"
              @blur="reviewForm.onBlur('adminNotes')"
              @input="reviewForm.onInput('adminNotes')"
            ></textarea>
          </FormField>
        </form>

        <p class="assign-hint">
          ¿Falta crear el paquete?
          <a class="assign-hint__link" :href="assignHref">Asignar plan con este titular</a>
          (se vincula automáticamente al guardar allí).
        </p>
      </template>

      <template #footer>
        <button
          type="button"
          class="btn btn--ghost"
          :disabled="reviewForm.submitting.value"
          @click="closeReviewDialog"
        >
          Cancelar
        </button>
        <button
          type="button"
          class="btn btn--primary"
          :aria-busy="reviewForm.submitting.value || undefined"
          :disabled="reviewForm.submitting.value"
          @click="saveReview"
        >
          Guardar cambios
        </button>
      </template>
    </AppDialog>
  </section>
</template>

<style scoped>
.intents {
  display: grid;
  gap: 1rem;
}

/* ------------------------------- Filtros -------------------------------- */

.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.75rem;
  min-width: 0;
}

.filters__search {
  flex: 1 1 16rem;
  min-width: 0;
}

.filters__actions {
  display: flex;
  gap: 0.5rem;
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
  min-height: 5.5rem;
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

.row-date {
  display: block;
  color: var(--color-text-primary);
  font-weight: 600;
}

.row-date__time {
  display: block;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.row-name {
  display: block;
  color: var(--color-text-primary);
  font-weight: 600;
}

.row-email {
  display: block;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.row-muted {
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.row-notes {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  color: var(--color-text-secondary);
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

/* ------------------------------ Revisión -------------------------------- */

.summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr));
  gap: 0.75rem 1rem;
  margin: 0 0 1rem;
}

.summary__item {
  min-width: 0;
}

.summary__label {
  margin: 0;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.summary__value {
  margin: 0.125rem 0 0;
  color: var(--color-text-primary);
  font-size: var(--text-sm);
}

.request-note {
  margin: 0 0 1rem;
  padding: 0.75rem 0.875rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.request-note__label {
  color: var(--color-text-primary);
  font-weight: 600;
}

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

.assign-hint {
  margin: 1rem 0 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.assign-hint__link {
  color: var(--color-brand-cyan-ink);
  font-weight: 600;
}

@media (prefers-reduced-motion: reduce) {
  .btn {
    transition: none;
  }
}
</style>
