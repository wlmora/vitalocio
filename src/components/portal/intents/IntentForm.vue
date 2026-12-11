<script setup lang="ts">
import { computed, ref } from 'vue';
import { USER_CATEGORY_LABELS } from '../../../lib/admin-contract';
import type { UserCategory } from '../../../lib/admin-contract';
import { ApiFormError } from '../../../lib/api-contract';
import { useApi } from '../../../lib/composables/useApi';
import { useForm } from '../../../lib/composables/useForm';
import type { PortalIntentCreateResultDto } from '../../../lib/portal-contract';
import FormField from '../../admin/shared/FormField.vue';
import { Check, Inbox } from '../../admin/shared/svg';

/**
 * Enviar una intención (spec 03 §12.7, §13.2).
 *
 * - Categoría de interés preseleccionada por `?intent=` (prop
 *   `initialCategory`), servicio publicado en `select` + “Otro / no estoy
 *   seguro”, y notas (modalidad, personas, fechas tentativas).
 * - Al menos un objetivo (categoría, servicio o notas) lo exige el schema
 *   del servidor; aquí se anticipa el mismo criterio con `ApiFormError`.
 * - Éxito en línea (role="status"): la deduplicación de la base
 *   (`deduplicated`) se comunica como “ya la teníamos”, nunca como error.
 * - Sin edición: para corregir se envía una nueva solicitud (§12.7).
 */

const props = defineProps<{
  /** Servicios publicados, ya resueltos en SSR. */
  services: { id: string; title: string }[];
  /** Categoría preseleccionada desde `?intent=`. */
  initialCategory: UserCategory | null;
}>();

const api = useApi();

const CATEGORY_KEYS = new Set<string>(Object.keys(USER_CATEGORY_LABELS));
const CATEGORY_OPTIONS = (Object.keys(USER_CATEGORY_LABELS) as UserCategory[]).map((key) => ({
  key,
  label: USER_CATEGORY_LABELS[key],
}));

/** Valor sentinela del `select` para “Otro / no estoy seguro”. */
const OTHER_SERVICE = 'other';

type IntentFormValues = {
  category: string;
  service: string;
  notes: string;
};

const initialValues: IntentFormValues = {
  category: props.initialCategory ?? '',
  service: '',
  notes: '',
};

const { values, errors, submitting, submitError, showSummary, onBlur, onInput, submit } =
  useForm<IntentFormValues>(initialValues, {
    rules: {
      notes: (v) => (v.trim().length <= 2000 ? null : 'Máximo 2000 caracteres'),
    },
  });

/** Éxito: resultado de `user_record_intent` antes de re-SSR la lista. */
const done = ref<PortalIntentCreateResultDto | null>(null);

const doneNote = computed(() =>
  done.value?.deduplicated
    ? 'Ya teníamos una solicitud idéntica registrada; el equipo la revisará contigo.'
    : 'Recibimos tu solicitud. El equipo la revisará y te contactará.',
);

function reload(): void {
  window.location.reload();
}

async function onSubmit(): Promise<void> {
  const ok = await submit(async (v) => {
    const category = CATEGORY_KEYS.has(v.category) ? (v.category as UserCategory) : null;
    const serviceId =
      v.service === '' || v.service === OTHER_SERVICE ? null : v.service;
    const notes = v.notes.trim() === '' ? null : v.notes.trim();

    // Mismo criterio que `portalIntentCreateSchema` (§13.2): al menos un
    // objetivo; “Otro” sin categoría ni notas no aporta nada al equipo.
    if (category === null && serviceId === null && notes === null) {
      throw new ApiFormError('Cuéntanos qué necesitas', {
        notes: ['Elige una categoría, un servicio o escribe una nota'],
      });
    }

    done.value = await api.request<PortalIntentCreateResultDto>('/api/portal/intents', {
      method: 'POST',
      body: JSON.stringify({ category, serviceId, notes }),
    });
  });
  if (!ok) return;
}
</script>

<template>
  <div class="intent-form">
    <!-- Éxito (§13.2): deduplicación comunicada como estado, no como error. -->
    <div v-if="done" class="done" role="status">
      <p class="done__title">
        {{ done.deduplicated ? 'Ya teníamos esta solicitud' : 'Solicitud enviada' }}
      </p>
      <p class="done__note">{{ doneNote }}</p>
      <button type="button" class="btn btn--primary" @click="reload">
        <Inbox :size="16" />
        Ver mis solicitudes
      </button>
    </div>

    <form v-else class="intent" novalidate @submit.prevent="onSubmit">
      <p v-if="showSummary && submitError" class="form-summary" role="alert">
        {{ submitError }}
      </p>

      <FormField
        label="Categoría de interés"
        hint="El módulo al que apunta tu solicitud: miembro, anfitrión de espacios o empresa."
        :error="errors.category"
        v-slot="{ id, describedBy, invalid }"
      >
        <select
          :id="id"
          v-model="values.category"
          class="control"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @blur="onBlur('category')"
          @input="onInput('category')"
        >
          <option value="">Sin preferencia</option>
          <option v-for="option in CATEGORY_OPTIONS" :key="option.key" :value="option.key">
            {{ option.label }}
          </option>
        </select>
      </FormField>

      <FormField
        label="Servicio o programa"
        hint="Si no lo tienes claro, elige “Otro / no estoy seguro” y cuéntanos en las notas."
        :error="errors.service"
        v-slot="{ id, describedBy, invalid }"
      >
        <select
          :id="id"
          v-model="values.service"
          class="control"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @blur="onBlur('service')"
          @input="onInput('service')"
        >
          <option value="">Elige una opción</option>
          <option :value="OTHER_SERVICE">Otro / no estoy seguro</option>
          <option v-for="service in services" :key="service.id" :value="service.id">
            {{ service.title }}
          </option>
        </select>
      </FormField>

      <FormField
        class="field--wide"
        label="Notas"
        hint="Modalidad, necesidades, número de personas, fechas tentativas. Máximo 2000 caracteres."
        :error="errors.notes"
        v-slot="{ id, describedBy, invalid }"
      >
        <textarea
          :id="id"
          v-model="values.notes"
          class="control control--area"
          rows="4"
          maxlength="2000"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @blur="onBlur('notes')"
          @input="onInput('notes')"
        />
      </FormField>

      <div class="intent__actions">
        <button
          type="submit"
          class="btn btn--primary"
          :aria-busy="submitting || undefined"
          :disabled="submitting"
        >
          <Check v-if="!submitting" :size="16" />
          {{ submitting ? 'Enviando…' : 'Enviar solicitud' }}
        </button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.intent-form {
  display: grid;
}

.intent {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
  gap: 1rem;
}

.intent > .form-summary,
.intent > .field--wide,
.intent > .intent__actions {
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
  min-height: 6rem;
  resize: vertical;
  line-height: 1.5;
}

.intent__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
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
  font-size: var(--text-body-lg);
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

.btn:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}
</style>
