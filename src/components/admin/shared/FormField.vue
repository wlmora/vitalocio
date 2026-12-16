<script setup lang="ts">
import { computed, useId } from 'vue';
import { TriangleAlert } from './svg';

/**
 * Campo de formulario accesible (spec 02 §11.5, §11.7; T-002):
 *
 * - `<label>` visible asociada al control (el slot recibe `id`).
 * - Ayuda persistente (`hint`), contador opcional (`counter`) y error por
 *   campo, ambos en `aria-describedby`.
 * - `aria-invalid` en el control cuando hay error.
 *
 * ```vue
 * <FormField label="Correo" :error="errors.email" v-slot="{ id, describedBy, invalid }">
 *   <input :id="id" v-model="values.email" :aria-describedby="describedBy"
 *          :aria-invalid="invalid || undefined" required />
 * </FormField>
 * ```
 */

const props = withDefaults(
  defineProps<{
    label: string;
    /** Ayuda persistente (siempre visible, no un placeholder). */
    hint?: string;
    error?: string | null;
    required?: boolean;
    /** Contador visible, p. ej. "120 / 4000". */
    counter?: string;
  }>(),
  {
    hint: undefined,
    error: null,
    required: false,
    counter: undefined,
  },
);

const uid = useId();
const controlId = `field-${uid}`;
const hintId = `field-hint-${uid}`;
const errorId = `field-error-${uid}`;

const invalid = computed(() => Boolean(props.error));
const describedBy = computed(() =>
  [props.hint ? hintId : null, props.error ? errorId : null].filter(Boolean).join(' ') || undefined,
);
</script>

<template>
  <div class="form-field" :data-invalid="invalid || undefined">
    <label class="form-field__label" :for="controlId">
      {{ label }}
      <span v-if="required" class="form-field__req" aria-hidden="true">*</span>
      <span v-if="required" class="sr-only"> (obligatorio)</span>
    </label>

    <slot :id="controlId" :describedBy="describedBy" :invalid="invalid" />

    <div v-if="hint || counter" class="form-field__meta">
      <p v-if="hint" :id="hintId" class="form-field__hint">{{ hint }}</p>
      <span v-if="counter" class="form-field__counter">{{ counter }}</span>
    </div>

    <p v-if="error" :id="errorId" class="form-field__error">
      <TriangleAlert :size="14" aria-hidden="true" />
      <span>{{ error }}</span>
    </p>
  </div>
</template>

<style scoped>
.form-field {
  display: grid;
  gap: 0.375rem;
  min-width: 0;
}

.form-field__label {
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.35;
}

.form-field__req {
  color: var(--color-feedback-danger-ink);
}

.form-field__meta {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.75rem;
}

.form-field__hint {
  margin: 0;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  line-height: 1.45;
}

.form-field__counter {
  flex: none;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  line-height: 1.45;
  margin-inline-start: auto;
}

.form-field__error {
  display: flex;
  align-items: flex-start;
  gap: 0.375rem;
  margin: 0;
  color: var(--color-feedback-danger-ink);
  font-size: var(--text-xs);
  font-weight: 500;
  line-height: 1.45;
}

.form-field__error svg {
  flex: none;
  margin-block-start: 0.125rem;
}
</style>
