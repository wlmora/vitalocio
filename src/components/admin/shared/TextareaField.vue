<script setup lang="ts">
import { computed } from 'vue';
import FormField from './FormField.vue';

/**
 * Área de texto con contador y auto-crecimiento progresivo (T-002):
 *
 * - `field-sizing: content` cuando el navegador lo soporta; `rows` como base
 *   y `max-height` para no crecer sin límite ni tapar el footer del diálogo.
 * - Contador visible `actual / máximo` cuando hay `maxlength` (informativo,
 *   el límite real lo valida el servidor y `useForm()`).
 * - Reenvía `update:modelValue`, `input` y `blur` para `useForm()`.
 */

const props = withDefaults(
  defineProps<{
    label: string;
    modelValue: string;
    hint?: string;
    error?: string | null;
    required?: boolean;
    name?: string;
    placeholder?: string;
    rows?: number;
    maxlength?: number;
    disabled?: boolean;
  }>(),
  {
    hint: undefined,
    error: null,
    required: false,
    name: undefined,
    placeholder: undefined,
    rows: 3,
    maxlength: undefined,
    disabled: false,
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: string];
  blur: [event: FocusEvent];
  input: [event: Event];
}>();

const counter = computed(() =>
  props.maxlength ? `${props.modelValue.length} / ${props.maxlength}` : undefined,
);

function onInput(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLTextAreaElement)) return;
  emit('update:modelValue', target.value);
  emit('input', event);
}

function onBlur(event: FocusEvent): void {
  emit('blur', event);
}
</script>

<template>
  <FormField
    :label="label"
    :hint="hint"
    :error="error"
    :required="required"
    :counter="counter"
    v-slot="{ id, describedBy, invalid }"
  >
    <textarea
      :id="id"
      class="control control--area textarea-auto"
      :name="name"
      :rows="rows"
      :placeholder="placeholder"
      :maxlength="maxlength"
      :value="modelValue"
      :disabled="disabled"
      :aria-describedby="describedBy"
      :aria-invalid="invalid || undefined"
      :required="required"
      @input="onInput"
      @blur="onBlur"
    ></textarea>
  </FormField>
</template>

<style scoped>
.textarea-auto {
  field-sizing: content;
  min-block-size: 5.5rem;
  max-block-size: 16rem;
  overflow-y: auto;
}
</style>
