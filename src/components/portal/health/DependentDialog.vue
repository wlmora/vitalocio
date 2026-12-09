<script setup lang="ts">
import { ref, watch } from 'vue';
import { DOCUMENT_TYPE_LABELS, GUARDIAN_RELATIONSHIP_LABELS } from '../../../lib/admin-contract';
import type { DocumentType, GuardianRelationship } from '../../../lib/admin-contract';
import { ApiFormError } from '../../../lib/api-contract';
import { useApi } from '../../../lib/composables/useApi';
import { useForm } from '../../../lib/composables/useForm';
import type { DependentCreateDto } from '../../../lib/portal-contract';
import AppDialog from '../../admin/shared/AppDialog.vue';
import FormField from '../../admin/shared/FormField.vue';

/**
 * Registrar o vincular un familiar (spec 03 §12.4.3, §13.4).
 *
 * - Crea un perfil nuevo `unclaimed` o vincula uno existente: lo decide la
 *   base (`user_register_dependent`) según correo o documento.
 * - `useForm` valida por campo en `blur`/`submit` y reparte los `fields` del
 *   `400` del servidor; el par correo ↔ documento se revisa aquí antes de
 *   enviar y en el servidor (Zod + RPC).
 * - Tras el éxito muestra confirmación y recarga para re-SSR el grupo
 *   familiar (el listado vive en el servidor).
 */

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
}>();

const api = useApi();

type DependentFormValues = {
  firstName: string;
  lastName: string;
  relationship: string;
  email: string;
  phone: string;
  documentType: string;
  documentNumber: string;
  birthDate: string;
  notes: string;
};

const initialValues: DependentFormValues = {
  firstName: '',
  lastName: '',
  relationship: 'parent',
  email: '',
  phone: '',
  documentType: '',
  documentNumber: '',
  birthDate: '',
  notes: '',
};

const {
  values,
  errors,
  submitting: saving,
  submitError,
  showSummary,
  onBlur,
  onInput,
  submit,
} = useForm<DependentFormValues>(initialValues, {
  rules: {
    firstName: (v) => (v.trim() !== '' ? null : 'Indica el nombre'),
    lastName: (v) => (v.trim() !== '' ? null : 'Indica el apellido'),
    relationship: (v) => (v !== '' ? null : 'Selecciona la relación'),
    email: (v) => {
      const t = v.trim();
      if (t === '') return null;
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? null : 'Correo inválido';
    },
    documentType: (v) => {
      if (v === '' && values.documentNumber.trim() === '') return null;
      if (v !== '' && values.documentNumber.trim() !== '') return null;
      return 'Tipo y número de documento deben ir juntos';
    },
    documentNumber: (v) => {
      if (values.documentType === '' && v.trim() === '') return null;
      if (values.documentType !== '' && v.trim() !== '') return null;
      return 'Tipo y número de documento deben ir juntos';
    },
    notes: (v) => (v.trim().length <= 500 ? null : 'Máximo 500 caracteres'),
  },
});

const relationshipOptions = (
  Object.keys(GUARDIAN_RELATIONSHIP_LABELS) as GuardianRelationship[]
).map((key) => ({ key, label: GUARDIAN_RELATIONSHIP_LABELS[key] }));

const documentOptions = (Object.keys(DOCUMENT_TYPE_LABELS) as DocumentType[]).map((key) => ({
  key,
  label: DOCUMENT_TYPE_LABELS[key],
}));

/** Éxito: confirmación en el propio diálogo antes de re-SSR la lista. */
const done = ref<DependentCreateDto | null>(null);

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    done.value = null;
    submitError.value = null;
    showSummary.value = false;
    for (const key of Object.keys(errors)) delete errors[key as keyof typeof errors];
    for (const key of Object.keys(initialValues) as (keyof DependentFormValues)[]) {
      values[key] = initialValues[key];
    }
  },
);

function onClose(): void {
  if (saving.value) return;
  emit('update:open', false);
}

async function onSubmit(): Promise<void> {
  const ok = await submit(async (v) => {
    const email = v.email.trim();
    const documentType = v.documentType;
    const documentNumber = v.documentNumber.trim();

    // Contacto mínimo para deduplicar (§14.1): correo o documento completo.
    if (email === '' && (documentType === '' || documentNumber === '')) {
      throw new ApiFormError('Indica al menos un correo o el tipo y número de documento', {
        email: ['Indica al menos un correo o el tipo y número de documento'],
      });
    }

    const result = await api.request<DependentCreateDto>('/api/portal/dependents', {
      method: 'POST',
      body: JSON.stringify({
        firstName: v.firstName.trim(),
        lastName: v.lastName.trim(),
        relationship: v.relationship,
        email: email === '' ? null : email,
        phone: v.phone.trim() === '' ? null : v.phone.trim(),
        documentType: documentType === '' ? null : documentType,
        documentNumber: documentNumber === '' ? null : documentNumber,
        birthDate: v.birthDate === '' ? null : v.birthDate,
        notes: v.notes.trim() === '' ? null : v.notes.trim(),
      }),
    });

    done.value = result;
  });
  if (!ok) return;
}

function reload(): void {
  window.location.reload();
}
</script>

<template>
  <AppDialog
    :open="open"
    title="Registrar familiar"
    description="Crea un perfil para quien acompañas o vincula uno existente. Usa notas logísticas, no historia clínica."
    size="lg"
    :dismissible="!saving"
    @update:open="onClose"
  >
    <!-- Éxito (§13.4): el listado se re-SSR al continuar. -->
    <div v-if="done" class="done" role="status">
      <p class="done__title">
        {{ done.created ? 'Familiar registrado' : 'Vinculamos una cuenta existente' }}
      </p>
      <p class="done__note">
        {{
          done.created
            ? 'Creamos un perfil sin cuenta propia; cuando esa persona active su acceso, conservará su historial contigo.'
            : 'Ya puedes ver sus citas y planes junto con los tuyos en este módulo.'
        }}
      </p>
      <button type="button" class="btn btn--primary" @click="reload">
        Ver grupo familiar
      </button>
    </div>

    <form v-else class="form-grid" novalidate @submit.prevent="onSubmit">
      <p v-if="showSummary && submitError" class="form-summary" role="alert">
        {{ submitError }}
      </p>

      <FormField label="Nombre" required :error="errors.firstName" v-slot="{ id, describedBy, invalid }">
        <input
          :id="id"
          v-model="values.firstName"
          class="control"
          type="text"
          autocomplete="given-name"
          maxlength="120"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @blur="onBlur('firstName')"
          @input="onInput('firstName')"
        />
      </FormField>

      <FormField label="Apellido" required :error="errors.lastName" v-slot="{ id, describedBy, invalid }">
        <input
          :id="id"
          v-model="values.lastName"
          class="control"
          type="text"
          autocomplete="family-name"
          maxlength="120"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @blur="onBlur('lastName')"
          @input="onInput('lastName')"
        />
      </FormField>

      <FormField
        label="Relación"
        required
        :error="errors.relationship"
        v-slot="{ id, describedBy, invalid }"
      >
        <select
          :id="id"
          v-model="values.relationship"
          class="control"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @blur="onBlur('relationship')"
          @change="onInput('relationship')"
        >
          <option v-for="opt in relationshipOptions" :key="opt.key" :value="opt.key">
            {{ opt.label }}
          </option>
        </select>
      </FormField>

      <FormField
        label="Correo"
        hint="Si ya tiene cuenta, usaremos este correo para vincularla."
        :error="errors.email"
        v-slot="{ id, describedBy, invalid }"
      >
        <input
          :id="id"
          v-model="values.email"
          class="control"
          type="email"
          autocomplete="email"
          inputmode="email"
          maxlength="254"
          placeholder="nombre@ejemplo.com"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @blur="onBlur('email')"
          @input="onInput('email')"
        />
      </FormField>

      <FormField label="Teléfono" :error="errors.phone" v-slot="{ id, describedBy, invalid }">
        <input
          :id="id"
          v-model="values.phone"
          class="control"
          type="tel"
          autocomplete="tel"
          inputmode="tel"
          maxlength="30"
          placeholder="+57 300 123 4567"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @blur="onBlur('phone')"
          @input="onInput('phone')"
        />
      </FormField>

      <FormField label="Tipo de documento" :error="errors.documentType" v-slot="{ id }">
        <select
          :id="id"
          v-model="values.documentType"
          class="control"
          @blur="onBlur('documentType')"
          @change="onInput('documentType')"
        >
          <option value="">Sin documento</option>
          <option v-for="opt in documentOptions" :key="opt.key" :value="opt.key">
            {{ opt.label }}
          </option>
        </select>
      </FormField>

      <FormField
        label="Número de documento"
        :error="errors.documentNumber"
        v-slot="{ id, describedBy, invalid }"
      >
        <input
          :id="id"
          v-model="values.documentNumber"
          class="control"
          type="text"
          inputmode="numeric"
          maxlength="40"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @blur="onBlur('documentNumber')"
          @input="onInput('documentNumber')"
        />
      </FormField>

      <FormField label="Fecha de nacimiento" v-slot="{ id }">
        <input :id="id" v-model="values.birthDate" class="control" type="date" />
      </FormField>

      <FormField
        class="field--wide"
        label="Notas"
        hint="Logística: alergias de entorno, preferencias o quién lo acompaña. Máximo 500 caracteres."
        :error="errors.notes"
        v-slot="{ id, describedBy, invalid }"
      >
        <textarea
          :id="id"
          v-model="values.notes"
          class="control control--area"
          rows="3"
          maxlength="500"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @blur="onBlur('notes')"
          @input="onInput('notes')"
        />
      </FormField>
    </form>

    <template #footer>
      <template v-if="done">
        <button type="button" class="btn btn--ghost" @click="onClose">Cerrar</button>
      </template>
      <template v-else>
        <button type="button" class="btn btn--ghost" :disabled="saving" @click="onClose">
          Cancelar
        </button>
        <button
          type="button"
          class="btn btn--primary"
          :aria-busy="saving || undefined"
          :disabled="saving"
          @click="onSubmit"
        >
          {{ saving ? 'Guardando…' : 'Registrar familiar' }}
        </button>
      </template>
    </template>
  </AppDialog>
</template>

<style scoped>
.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
  gap: 1rem;
}

.form-grid > .form-summary,
.form-grid > .field--wide {
  grid-column: 1 / -1;
}

.form-summary {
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
  line-height: 1.5;
}

/* ------------------------------ Éxito ------------------------------ */

.done {
  display: grid;
  gap: 0.75rem;
  justify-items: start;
}

.done__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--color-text-primary);
}

.done__note {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  line-height: var(--text-sm--line-height);
}

/* ------------------------------ Botones ---------------------------- */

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
</style>
