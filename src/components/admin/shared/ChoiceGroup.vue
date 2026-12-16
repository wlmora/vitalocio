<script setup lang="ts">
import { computed, useId } from 'vue';
import { Check, TriangleAlert } from './svg';

/**
 * Grupo de radios o checkboxes nativos con presentación de pills (T-002).
 *
 * - Inputs nativos reales (visualmente ocultos con la receta accesible, no
 *   `display: none`), por lo que teclado, lector de pantalla y `accent-color`
 *   funcionan sin reimplementar nada.
 * - `radio` para opciones excluyentes (2–5 visibles); `checkbox` para multiselección.
 * - `fieldset`/`legend` visibles; ayuda y error vinculados con `aria-describedby`.
 *
 * ```vue
 * <ChoiceGroup v-model="values.kind" type="radio" name="kind" legend="Tipo"
 *   :options="[{ value: 'room', label: 'Sala' }]" />
 * ```
 */

const props = withDefaults(
  defineProps<{
    type: 'radio' | 'checkbox';
    name: string;
    legend?: string;
    options: { value: string; label: string; disabled?: boolean }[];
    modelValue: string | string[];
    hint?: string;
    error?: string | null;
    required?: boolean;
    disabled?: boolean;
  }>(),
  {
    legend: undefined,
    hint: undefined,
    error: null,
    required: false,
    disabled: false,
  },
);

const emit = defineEmits<{ 'update:modelValue': [value: string | string[]] }>();

const uid = useId();
const hintId = `choice-hint-${uid}`;
const errorId = `choice-error-${uid}`;

const invalid = computed(() => Boolean(props.error));
const describedBy = computed(
  () => [props.hint ? hintId : null, props.error ? errorId : null].filter(Boolean).join(' ') || undefined,
);

function isChecked(value: string): boolean {
  if (Array.isArray(props.modelValue)) return props.modelValue.includes(value);
  return props.modelValue === value;
}

function onChange(event: Event, value: string): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;

  if (props.type === 'radio') {
    emit('update:modelValue', value);
    return;
  }

  const current = Array.isArray(props.modelValue) ? [...props.modelValue] : [];
  if (target.checked) {
    if (!current.includes(value)) current.push(value);
  } else {
    const index = current.indexOf(value);
    if (index >= 0) current.splice(index, 1);
  }
  emit('update:modelValue', current);
}
</script>

<template>
  <fieldset class="choice-fieldset" :data-invalid="invalid || undefined">
    <legend v-if="legend" class="choice-fieldset__legend">
      {{ legend }}
      <span v-if="required" class="choice-fieldset__req" aria-hidden="true">*</span>
      <span v-if="required" class="sr-only"> (obligatorio)</span>
    </legend>

    <div class="choice-grid">
      <label
        v-for="option in options"
        :key="option.value"
        class="choice"
        :class="{ 'choice--check': type === 'checkbox' }"
      >
        <input
          :type="type"
          :name="name"
          :value="option.value"
          :checked="isChecked(option.value)"
          :disabled="disabled || option.disabled"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @change="onChange($event, option.value)"
        />
        <span class="choice__mark" aria-hidden="true">
          <Check :size="12" />
        </span>
        <span class="choice__label">{{ option.label }}</span>
      </label>
    </div>

    <p v-if="hint" :id="hintId" class="choice-fieldset__hint">{{ hint }}</p>
    <p v-if="error" :id="errorId" class="choice-fieldset__error">
      <TriangleAlert :size="14" aria-hidden="true" />
      <span>{{ error }}</span>
    </p>
  </fieldset>
</template>

<style scoped>
.choice-fieldset {
  display: grid;
  gap: 0.5rem;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.choice-fieldset__legend {
  display: block;
  width: 100%;
  margin: 0;
  padding: 0;
  color: var(--color-text-primary);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.35;
}

.choice-fieldset__req {
  color: var(--color-feedback-danger-ink);
}

.choice-fieldset__hint {
  margin: 0;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  line-height: 1.45;
}

.choice-fieldset__error {
  display: flex;
  align-items: flex-start;
  gap: 0.375rem;
  margin: 0;
  color: var(--color-feedback-danger-ink);
  font-size: var(--text-xs);
  font-weight: 500;
  line-height: 1.45;
}

.choice-fieldset__error svg {
  flex: none;
  margin-block-start: 0.125rem;
}
</style>
