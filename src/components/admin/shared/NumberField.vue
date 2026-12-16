<script setup lang="ts">
import { computed } from 'vue';
import FormField from './FormField.vue';

/**
 * Campo numérico entero accesible (T-002):
 *
 * - `type="text"` + `inputmode="numeric"`: sin spinner nativo, sin rueda ni
 *   notación científica accidental; teclado numérico en móvil.
 * - Filtra a dígitos y emite `string` (compatible con `useForm()`), además
 *   de reenviar `blur`/`input` para la validación por campo.
 * - Sufijo opcional para unidades (p. ej. "min").
 *
 * ```vue
 * <NumberField v-model="values.capacity" label="Aforo" hint="Máximo de personas." />
 * ```
 */

const props = withDefaults(
  defineProps<{
    label?: string;
    modelValue: string | number | null;
    hint?: string;
    error?: string | null;
    required?: boolean;
    name?: string;
    placeholder?: string;
    suffix?: string;
    autocomplete?: string;
  }>(),
  {
    label: 'Valor',
    hint: undefined,
    error: null,
    required: false,
    name: undefined,
    placeholder: undefined,
    suffix: undefined,
    autocomplete: 'off',
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: string];
  blur: [event: FocusEvent];
  input: [event: Event];
}>();

const display = computed(() => {
  const value = props.modelValue;
  if (value === null || value === undefined) return '';
  return String(value);
});

function onInput(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  const digits = target.value.replace(/\D/g, '').slice(0, 9);
  if (target.value !== digits) target.value = digits;
  emit('update:modelValue', digits);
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
    v-slot="{ id, describedBy, invalid }"
  >
    <span class="control-affix">
      <input
        :id="id"
        type="text"
        inputmode="numeric"
        pattern="[0-9]*"
        class="control control--numeric"
        :name="name"
        :value="display"
        :placeholder="placeholder"
        :autocomplete="autocomplete"
        :aria-describedby="describedBy"
        :aria-invalid="invalid || undefined"
        :required="required"
        @input="onInput"
        @blur="onBlur"
      />
      <span v-if="suffix" class="control-affix__suffix" aria-hidden="true">{{ suffix }}</span>
    </span>
  </FormField>
</template>
