<script setup lang="ts">
import { computed, useId } from 'vue';

/**
 * Interruptor booleano accesible sobre checkbox nativo (T-002):
 *
 * - `role="switch"` con `aria-checked` implícito del input nativo.
 * - Etiqueta visible + pista opcional; error opcional con `aria-describedby`.
 * - Toda la fila es clickeable (objetivo táctil ≥ 44 px).
 */

const props = withDefaults(
  defineProps<{
    label: string;
    modelValue: boolean;
    hint?: string;
    error?: string | null;
    name?: string;
    disabled?: boolean;
  }>(),
  {
    hint: undefined,
    error: null,
    name: undefined,
    disabled: false,
  },
);

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();

const uid = useId();
const hintId = `switch-hint-${uid}`;
const errorId = `switch-error-${uid}`;

const invalid = computed(() => Boolean(props.error));
const describedBy = computed(
  () => [props.hint ? hintId : null, props.error ? errorId : null].filter(Boolean).join(' ') || undefined,
);

function onChange(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  emit('update:modelValue', target.checked);
}
</script>

<template>
  <div class="switch-field-wrap" :data-invalid="invalid || undefined">
    <label class="switch-field">
      <span class="switch-field__text">
        <span class="switch-field__label">{{ label }}</span>
        <span v-if="hint" :id="hintId" class="switch-field__hint">{{ hint }}</span>
      </span>
      <span class="switch">
        <input
          type="checkbox"
          role="switch"
          :name="name"
          :checked="modelValue"
          :disabled="disabled"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @change="onChange"
        />
        <span class="switch__track" aria-hidden="true"></span>
        <span class="switch__thumb" aria-hidden="true"></span>
      </span>
    </label>
    <p v-if="error" :id="errorId" class="switch-field__error">{{ error }}</p>
  </div>
</template>
