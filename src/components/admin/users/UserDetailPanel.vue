<script setup lang="ts">
import { ref } from 'vue';
import {
  ACCOUNT_STATUS_LABELS,
  ACCOUNT_STATUS_TONES,
  BOOKING_STATUS_LABELS,
  BOOKING_STATUS_TONES,
  DOCUMENT_TYPE_LABELS,
  PLAN_STATUS_LABELS,
  USER_CATEGORY_LABELS,
  USER_CATEGORY_TONES,
} from '../../../lib/admin-contract';
import type {
  AccountStatus,
  BookingPreviewItem,
  DocumentType,
  PlanPreviewItem,
  UserCategory,
  UserProfileDto,
} from '../../../lib/admin-contract';
import { ApiFormError } from '../../../lib/api-contract';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { useConfirm } from '../../../lib/composables/useConfirm';
import { useForm } from '../../../lib/composables/useForm';
import { useToast } from '../../../lib/composables/useToast';
import { formatBogotaDateOnly, formatBogotaDateTime } from '../../../lib/datetime';
import ConfirmDialog from '../shared/ConfirmDialog.vue';
import FormField from '../shared/FormField.vue';
import StatusBadge from '../shared/StatusBadge.vue';
import ToastRegion from '../shared/ToastRegion.vue';
import { ChevronLeft } from '../shared/svg';

/**
 * Ficha de usuario (spec 02 §11.1): edición de datos y categorías,
 * suspensión/reactivación con confirmación y vista previa de planes y
 * reservas. El `<h1>` vive aquí para que un cambio de nombre quede
 * reflejado en el estado local sin recargar (spec §11.3).
 */

const props = defineProps<{
  profile: UserProfileDto;
  plans: PlanPreviewItem[];
  bookings: BookingPreviewItem[];
}>();

const { request } = useApi();
const toast = useToast();
const { state: confirmState, confirm, onConfirm, onCancel } = useConfirm();

const current = ref<UserProfileDto>({ ...props.profile });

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
    firstName: props.profile.firstName,
    lastName: props.profile.lastName,
    email: props.profile.email ?? '',
    phone: props.profile.phone ?? '',
    documentType: props.profile.documentType ?? '',
    documentNumber: props.profile.documentNumber ?? '',
    birthDate: props.profile.birthDate ?? '',
    organizationName: props.profile.organizationName ?? '',
    notes: props.profile.notes ?? '',
  },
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
      organizationName: (v) =>
        v.trim().length === 0 || v.trim().length >= 2 ? null : 'Mínimo 2 caracteres',
    },
  },
);

const categories = ref<UserCategory[]>([...props.profile.categories]);
const categoriesError = ref<string | null>(null);

const statusOptions = (Object.keys(DOCUMENT_TYPE_LABELS) as DocumentType[]).map((key) => ({
  key,
  label: DOCUMENT_TYPE_LABELS[key],
}));
const categoryOptions = (Object.keys(USER_CATEGORY_LABELS) as UserCategory[]).map((key) => ({
  key,
  label: USER_CATEGORY_LABELS[key],
}));

function toggleCategory(category: UserCategory): void {
  const index = categories.value.indexOf(category);
  if (index >= 0) categories.value.splice(index, 1);
  else categories.value.push(category);
  if (categories.value.length > 0) categoriesError.value = null;
}

function syncForm(profile: UserProfileDto): void {
  formValues.firstName = profile.firstName;
  formValues.lastName = profile.lastName;
  formValues.email = profile.email ?? '';
  formValues.phone = profile.phone ?? '';
  formValues.documentType = profile.documentType ?? '';
  formValues.documentNumber = profile.documentNumber ?? '';
  formValues.birthDate = profile.birthDate ?? '';
  formValues.organizationName = profile.organizationName ?? '';
  formValues.notes = profile.notes ?? '';
  categories.value = [...profile.categories];
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError && error.code === 'aborted') return '';
  return error instanceof Error && error.message ? error.message : fallback;
}

async function save(): Promise<void> {
  await submit(async (v) => {
    categoriesError.value =
      categories.value.length > 0 ? null : 'Selecciona al menos una categoría';
    if (categoriesError.value) {
      throw new ApiFormError('Revisa los datos enviados', {});
    }
    if ((v.documentType === '') !== (v.documentNumber.trim() === '')) {
      throw new ApiFormError('Revisa los datos enviados', {
        documentNumber: ['Tipo y número de documento deben ir juntos'],
      });
    }

    const updated = await request<UserProfileDto>(`/api/admin/users/${current.value.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        firstName: v.firstName.trim(),
        lastName: v.lastName.trim(),
        email: v.email.trim() || null,
        phone: v.phone.trim() || null,
        documentType: v.documentType || null,
        documentNumber: v.documentNumber.trim() || null,
        birthDate: v.birthDate || null,
        organizationName: v.organizationName.trim() || null,
        notes: v.notes.trim() || null,
        categories: [...categories.value],
      }),
    });

    current.value = updated;
    syncForm(updated);
    toast.success('Cambios guardados');
  });
}

async function setAccountStatus(status: AccountStatus): Promise<void> {
  try {
    const updated = await request<UserProfileDto>(`/api/admin/users/${current.value.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ accountStatus: status }),
    });
    current.value = updated;
    toast.success(status === 'suspended' ? 'Cuenta suspendida' : 'Cuenta reactivada');
  } catch (error) {
    const message = errorMessage(error, 'No pudimos actualizar la cuenta.');
    if (message) toast.error(message);
  }
}

async function suspend(): Promise<void> {
  const result = await confirm({
    title: 'Suspender cuenta',
    message: `${current.value.firstName} ${current.value.lastName} dejará de poder agendar actividades hasta que se reactive.`,
    confirmLabel: 'Suspender',
  });
  if (!result.confirmed) return;
  await setAccountStatus('suspended');
}

function reactivate(): void {
  void setAccountStatus('active');
}
</script>

<template>
  <div class="detail">
    <ToastRegion />

    <header class="detail__head">
      <a class="back" href="/admin/usuarios">
        <ChevronLeft :size="16" aria-hidden="true" />
        Todos los usuarios
      </a>
      <h1 class="detail__title">{{ current.firstName }} {{ current.lastName }}</h1>
      <div class="detail__badges">
        <StatusBadge
          :label="ACCOUNT_STATUS_LABELS[current.accountStatus]"
          :tone="ACCOUNT_STATUS_TONES[current.accountStatus]"
          dot
        />
        <StatusBadge
          v-for="category in current.categories"
          :key="category"
          :label="USER_CATEGORY_LABELS[category]"
          :tone="USER_CATEGORY_TONES[category]"
        />
      </div>
      <p class="detail__contact">
        {{ current.email ?? 'Sin correo registrado' }}
        <template v-if="current.phone"> · {{ current.phone }}</template>
      </p>
    </header>

    <!-- Estado de la cuenta -->
    <section class="panel" aria-labelledby="account-title">
      <h2 id="account-title" class="panel__title">Estado de la cuenta</h2>
      <div class="account">
        <StatusBadge
          :label="ACCOUNT_STATUS_LABELS[current.accountStatus]"
          :tone="ACCOUNT_STATUS_TONES[current.accountStatus]"
          dot
        />
        <p v-if="!current.hasAccount" class="panel__note">
          Sin cuenta asociada: se activará cuando su correo inicie sesión (conserva este perfil
          y sus vínculos).
        </p>
        <div v-else class="account__actions">
          <button
            v-if="current.accountStatus === 'active'"
            type="button"
            class="btn btn--danger-ghost"
            @click="suspend"
          >
            Suspender cuenta
          </button>
          <button
            v-if="current.accountStatus === 'suspended'"
            type="button"
            class="btn btn--ghost"
            @click="reactivate"
          >
            Reactivar cuenta
          </button>
        </div>
      </div>
    </section>

    <!-- Datos editables -->
    <section class="panel" aria-labelledby="data-title">
      <h2 id="data-title" class="panel__title">Datos del perfil</h2>
      <form class="form-grid" novalidate @submit.prevent="save">
        <div v-if="showSummary && submitError" class="form-summary" role="alert">
          {{ submitError }}
        </div>

        <FormField label="Nombre" required :error="formErrors.firstName" v-slot="{ id, describedBy, invalid }">
          <input
            :id="id"
            v-model="formValues.firstName"
            class="control"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            autocomplete="given-name"
            required
            @blur="onFieldBlur('firstName')"
            @input="onFieldInput('firstName')"
          />
        </FormField>

        <FormField label="Apellido" required :error="formErrors.lastName" v-slot="{ id, describedBy, invalid }">
          <input
            :id="id"
            v-model="formValues.lastName"
            class="control"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            autocomplete="family-name"
            required
            @blur="onFieldBlur('lastName')"
            @input="onFieldInput('lastName')"
          />
        </FormField>

        <FormField
          label="Correo"
          hint="Sin correo no podrá reclamar la cuenta."
          :error="formErrors.email"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.email"
            class="control"
            type="email"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            autocomplete="email"
            @blur="onFieldBlur('email')"
            @input="onFieldInput('email')"
          />
        </FormField>

        <FormField label="Teléfono" :error="formErrors.phone" v-slot="{ id, describedBy, invalid }">
          <input
            :id="id"
            v-model="formValues.phone"
            class="control"
            type="tel"
            placeholder="+57 300 1234567"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            autocomplete="tel"
            @blur="onFieldBlur('phone')"
            @input="onFieldInput('phone')"
          />
        </FormField>

        <FormField label="Tipo de documento" v-slot="{ id }">
          <select :id="id" v-model="formValues.documentType" class="control">
            <option value="">Sin documento</option>
            <option v-for="opt in statusOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <FormField
          label="Número de documento"
          hint="El tipo y el número deben ir juntos."
          :error="formErrors.documentNumber"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.documentNumber"
            class="control"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            @blur="onFieldBlur('documentNumber')"
            @input="onFieldInput('documentNumber')"
          />
        </FormField>

        <FormField label="Fecha de nacimiento" hint="Opcional." v-slot="{ id, describedBy }">
          <input
            :id="id"
            v-model="formValues.birthDate"
            class="control"
            type="date"
            :aria-describedby="describedBy"
          />
        </FormField>

        <FormField
          label="Organización"
          :error="formErrors.organizationName"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="formValues.organizationName"
            class="control"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            @blur="onFieldBlur('organizationName')"
            @input="onFieldInput('organizationName')"
          />
        </FormField>

        <FormField label="Notas" hint="Opcional. Hasta 2000 caracteres." class="form-grid__wide" v-slot="{ id, describedBy }">
          <textarea
            :id="id"
            v-model="formValues.notes"
            class="control control--area"
            rows="3"
            :aria-describedby="describedBy"
          ></textarea>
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
                :checked="categories.includes(opt.key)"
                @change="toggleCategory(opt.key)"
              />
              <span>{{ opt.label }}</span>
            </label>
          </div>
          <p v-if="categoriesError" class="categories__error" role="alert">
            {{ categoriesError }}
          </p>
        </fieldset>

        <div class="form-actions">
          <button
            type="submit"
            class="btn btn--primary"
            :aria-busy="submitting || undefined"
            :disabled="submitting"
          >
            Guardar cambios
          </button>
        </div>
      </form>
    </section>

    <!-- Vistas previas -->
    <section class="panel" aria-labelledby="plans-title">
      <h2 id="plans-title" class="panel__title">Planes asociados</h2>
      <p v-if="plans.length === 0" class="panel__note">Sin planes asignados.</p>
      <ul v-else class="preview-list">
        <li v-for="plan in plans" :key="plan.id" class="preview">
          <span class="preview__main">
            <span class="preview__name">{{ plan.planName }}</span>
            <span class="preview__meta">
              {{ plan.source === 'holder' ? 'Titular' : 'Miembro' }}
              <template v-if="plan.sessionsRemaining !== null">
                · {{ plan.sessionsRemaining }} sesiones disponibles
              </template>
            </span>
          </span>
          <span class="preview__side">
            <StatusBadge
              :label="PLAN_STATUS_LABELS[plan.status]"
              :tone="plan.status === 'active' ? 'success' : 'neutral'"
            />
            <time v-if="plan.expiresOn" :datetime="plan.expiresOn" class="preview__date">
              Vence {{ formatBogotaDateOnly(plan.expiresOn) }}
            </time>
          </span>
        </li>
      </ul>
      <a class="panel__link" href="/admin/planes">Ver planes</a>
    </section>

    <section class="panel" aria-labelledby="bookings-title">
      <h2 id="bookings-title" class="panel__title">Reservas recientes</h2>
      <p v-if="bookings.length === 0" class="panel__note">Sin reservas registradas.</p>
      <ul v-else class="preview-list">
        <li v-for="booking in bookings" :key="booking.id" class="preview">
          <span class="preview__main">
            <span class="preview__name">{{ booking.subject }}</span>
            <time
              v-if="booking.startsAt"
              :datetime="booking.startsAt"
              class="preview__meta preview__meta--time"
            >
              {{ formatBogotaDateTime(booking.startsAt) }}
            </time>
            <span v-else class="preview__meta">Sin fecha</span>
          </span>
          <StatusBadge
            :label="BOOKING_STATUS_LABELS[booking.status]"
            :tone="BOOKING_STATUS_TONES[booking.status]"
          />
        </li>
      </ul>
      <a class="panel__link" href="/admin/agenda">Ver agenda</a>
    </section>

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
  </div>
</template>

<style scoped>
.detail {
  display: grid;
  gap: 1rem;
  min-width: 0;
}

/* --------------------------------- Cabecera ------------------------------ */

.detail__head {
  display: grid;
  gap: 0.5rem;
}

.back {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  justify-self: start;
  color: var(--color-brand-cyan-ink);
  font-size: var(--text-sm);
  font-weight: 600;
  text-decoration: none;
}

.back:hover {
  text-decoration: underline;
}

.detail__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-h3);
  font-weight: 600;
  line-height: 1.2;
}

.detail__badges {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
}

.detail__contact {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

/* --------------------------------- Paneles ------------------------------ */

.panel {
  display: grid;
  gap: 0.875rem;
  padding: 1.125rem 1.25rem 1.25rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
}

.panel__title {
  margin: 0;
  color: var(--color-text-secondary);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
}

.panel__note {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.panel__link {
  justify-self: start;
  color: var(--color-brand-cyan-ink);
  font-size: var(--text-sm);
  font-weight: 600;
  text-decoration: none;
}

.panel__link:hover {
  text-decoration: underline;
}

.panel__link::after {
  content: ' →';
}

.account {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
}

.account__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

/* --------------------------------- Estados ------------------------------ */

.account .panel__note {
  flex: 1 1 16rem;
}

/* --------------------------------- Formulario --------------------------- */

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

.form-actions {
  grid-column: 1 / -1;
  display: flex;
  justify-content: flex-end;
}

/* --------------------------------- Botones ------------------------------ */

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

/* ------------------------------ Vistas previas -------------------------- */

.preview-list {
  display: grid;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.preview {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.375rem 0.75rem;
  padding: 0.625rem 0.75rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
}

.preview__main {
  display: grid;
  gap: 0.125rem;
  min-width: 0;
}

.preview__name {
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.preview__meta {
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.preview__meta--time {
  color: var(--color-text-secondary);
}

.preview__side {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.preview__date {
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  white-space: nowrap;
}
</style>
