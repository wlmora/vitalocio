<script setup lang="ts">
import { ref, watch } from 'vue';
import FormField from './FormField.vue';

/**
 * Entrada de dinero en pesos enteros (spec 02 §11.5, §11.7):
 *
 * - solo dígitos, sin decimales; el `modelValue` es `number | null` (entero COP).
 * - formateo con `Intl.NumberFormat('es-CO', …)` mientras se escribe,
 *   conservando la posición del cursor (se cuenta en dígitos, no en chars).
 * - sin símbolos sueltos ni colores: el formato es texto, no estilo.
 *
 * ```vue
 * <CurrencyInput v-model="price" label="Precio (COP)" :error="errors.price" />
 * ```
 */

const props = withDefaults(
  defineProps<{
    label?: string;
    /** Entero COP en pesos, o `null` vacío. */
    modelValue: number | null;
    hint?: string;
    error?: string | null;
    required?: boolean;
    name?: string;
    placeholder?: string;
  }>(),
  {
    label: 'Valor (COP)',
    hint: 'Solo cifras, sin decimales.',
    error: null,
    required: false,
    name: undefined,
    placeholder: '$0',
  },
);

const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>();

const formatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
});

const text = ref(format(props.modelValue));

function format(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '';
  return formatter.format(value);
}

function digitsOf(value: string): string {
  return value.replace(/\D/g, '');
}

/** Posición del cursor tras reformatear: se mide en dígitos, no en caracteres. */
function caretAfterDigits(formatted: string, digitCount: number): number {
  if (digitCount <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    const char = formatted[i];
    if (char !== undefined && char >= '0' && char <= '9') {
      seen += 1;
      if (seen === digitCount) return i + 1;
    }
  }
  return formatted.length;
}

function onInput(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;

  const caret = target.selectionStart ?? target.value.length;
  const digitsBeforeCaret = digitsOf(target.value.slice(0, caret)).length;
  // 12 dígitos = hasta 999.999.999.999 COP: tope generoso sin desbordes.
  const digits = digitsOf(target.value).slice(0, 12);
  const next = digits === '' ? '' : formatter.format(Number(digits));

  text.value = next;
  target.value = next;

  const value = digits === '' ? null : Number(digits);
  if (value !== (props.modelValue ?? null)) emit('update:modelValue', value);

  const position = caretAfterDigits(next, digitsBeforeCaret);
  target.setSelectionRange(position, position);
}

// Cambios externos (reset, datos del servidor) actualizan el texto visible.
watch(
  () => props.modelValue,
  (value) => {
    const formatted = format(value);
    if (formatted !== text.value) text.value = formatted;
  },
);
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
      type="text"
      inputmode="numeric"
      autocomplete="off"
      class="currency-field"
      :name="name"
      :value="text"
      :placeholder="placeholder"
      :aria-describedby="describedBy"
      :aria-invalid="invalid || undefined"
      :required="required"
      @input="onInput"
    />
  </FormField>
</template>

<style scoped>
.currency-field {
  width: 100%;
  min-height: 2.75rem;
  padding: 0.625rem 1rem;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font: inherit;
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
  text-align: end;
}

.currency-field[aria-invalid='true'] {
  border-color: var(--color-border-danger);
}
</style>
