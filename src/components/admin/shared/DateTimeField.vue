<script setup lang="ts">
import { computed } from 'vue';
import { fromBogotaInputValue, toBogotaInputValue } from '../../../lib/datetime';
import FormField from './FormField.vue';

/**
 * Campo `datetime-local` etiquetado “Hora de Colombia (America/Bogota)”
 * (spec 02 §11.5, §11.7): el `modelValue` viaja como ISO 8601 UTC y el input
 * habla en hora de Bogotá; la conversión es explícita en ambos sentidos.
 *
 * ```vue
 * <DateTimeField v-model="startsAt" label="Inicio" :error="errors.startsAt" required />
 * ```
 */

const props = withDefaults(
  defineProps<{
    label?: string;
    /** ISO 8601 UTC o `null`. */
    modelValue: string | null;
    hint?: string;
    error?: string | null;
    required?: boolean;
    name?: string;
    /** Límites como ISO UTC (se convierten a hora de Bogotá para el input). */
    min?: string | undefined;
    max?: string | undefined;
  }>(),
  {
    label: 'Fecha y hora',
    hint: 'Hora de Colombia (America/Bogota)',
    error: null,
    required: false,
    name: undefined,
    min: undefined,
    max: undefined,
  },
);

const emit = defineEmits<{ 'update:modelValue': [value: string | null] }>();

const inputValue = computed(() =>
  props.modelValue ? toBogotaInputValue(props.modelValue) : '',
);

function onInput(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  emit('update:modelValue', target.value ? fromBogotaInputValue(target.value) : null);
}
</script>

<template>
  <FormField
    :label="label"
    :hint="hint"
    :error="error"
    :required="required"
    v-slot="{ id, describedBy, invalid }"
  >
    <input
      :id="id"
      type="datetime-local"
      class="datetime-field"
      :name="name"
      :value="inputValue"
      :min="min ? toBogotaInputValue(min) : undefined"
      :max="max ? toBogotaInputValue(max) : undefined"
      :aria-describedby="describedBy"
      :aria-invalid="invalid || undefined"
      :required="required"
      @input="onInput"
    />
  </FormField>
</template>

<style scoped>
.datetime-field {
  width: 100%;
  min-height: 2.75rem;
  padding: 0.625rem 1rem;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font: inherit;
  font-size: var(--text-sm);
  color-scheme: light dark;
}

.datetime-field[aria-invalid='true'] {
  border-color: var(--color-border-danger);
}
</style>
