<script setup lang="ts">
import { computed, useId } from 'vue';

/**
 * Campo de formulario accesible (spec 02 §11.5, §11.7):
 *
 * - `<label>` visible asociada al control (el slot recibe `id`).
 * - Ayuda persistente (`hint`) y error por campo, ambos en `aria-describedby`.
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
  }>(),
  {
    hint: undefined,
    error: null,
    required: false,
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

    <p v-if="hint" :id="hintId" class="form-field__hint">{{ hint }}</p>
    <p v-if="error" :id="errorId" class="form-field__error">{{ error }}</p>
  </div>
</template>

<style scoped>
.form-field {
  display: grid;
  gap: 0.5rem;
}

.form-field__label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.form-field__req {
  color: var(--color-feedback-danger-ink);
}

.form-field__hint {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.form-field__error {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-feedback-danger-ink);
}
</style>
