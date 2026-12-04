<script setup lang="ts">
import { ref, useId, watch } from 'vue';
import AppDialog from './AppDialog.vue';
import { TriangleAlert } from './svg';

/**
 * Confirmación destructiva con verbo explícito (spec 02 §11.5): nunca
 * `window.confirm`. Se cierra con Esc, X o el botón de cancelar emitiendo
 * `cancel`; el botón de confirmar emite `confirm` con el motivo (obligatorio
 * cuando `requireReason`, p. ej. cancelaciones, spec §11.7).
 *
 * Para usarlo como promesa, envuélvelo con `useConfirm()`.
 */

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    tone?: 'danger' | 'primary';
    requireReason?: boolean;
    reasonLabel?: string;
    reasonPlaceholder?: string;
    /** Bloquea el cierre mientras la petición está en curso. */
    busy?: boolean;
  }>(),
  {
    confirmLabel: 'Confirmar',
    cancelLabel: 'Cancelar',
    tone: 'danger',
    requireReason: false,
    reasonLabel: 'Motivo',
    reasonPlaceholder: 'Escribe el motivo',
    busy: false,
  },
);

const emit = defineEmits<{
  'update:open': [value: boolean];
  confirm: [payload: { reason: string | null }];
  cancel: [];
}>();

const reason = ref('');
const reasonError = ref<string | null>(null);
const reasonEl = ref<HTMLTextAreaElement | null>(null);

const uid = useId();
const reasonId = `confirm-reason-${uid}`;
const reasonErrorId = `confirm-reason-error-${uid}`;

watch(
  () => props.open,
  (open) => {
    if (open) {
      reason.value = '';
      reasonError.value = null;
    }
  },
);

function onCancel(): void {
  if (props.busy) return;
  emit('update:open', false);
  emit('cancel');
}

function onConfirm(): void {
  if (props.busy) return;
  if (props.requireReason && reason.value.trim().length === 0) {
    reasonError.value = 'Escribe el motivo para continuar.';
    reasonEl.value?.focus();
    return;
  }
  reasonError.value = null;
  emit('update:open', false);
  emit('confirm', { reason: props.requireReason ? reason.value.trim() : null });
}
</script>

<template>
  <AppDialog
    :open="open"
    :title="title"
    :dismissible="!busy"
    size="sm"
    @update:open="onCancel"
  >
    <div class="confirm">
      <span class="confirm__icon" :data-tone="tone" aria-hidden="true">
        <TriangleAlert :size="22" />
      </span>
      <p class="confirm__message">{{ message }}</p>
    </div>

    <div v-if="requireReason" class="field">
      <label class="field__label" :for="reasonId">
        {{ reasonLabel }}
        <span class="field__req" aria-hidden="true">*</span>
        <span class="sr-only"> (obligatorio)</span>
      </label>
      <textarea
        :id="reasonId"
        ref="reasonEl"
        v-model="reason"
        class="field__input"
        rows="3"
        :placeholder="reasonPlaceholder"
        :aria-invalid="reasonError ? 'true' : undefined"
        :aria-describedby="reasonError ? reasonErrorId : undefined"
        required
        @input="reasonError = null"
      ></textarea>
      <p v-if="reasonError" :id="reasonErrorId" class="field__error">
        {{ reasonError }}
      </p>
    </div>

    <template #footer>
      <button type="button" class="btn btn--ghost" :disabled="busy" @click="onCancel">
        {{ cancelLabel }}
      </button>
      <button
        type="button"
        class="btn"
        :class="tone === 'danger' ? 'btn--danger' : 'btn--primary'"
        :aria-busy="busy || undefined"
        :disabled="busy"
        @click="onConfirm"
      >
        {{ confirmLabel }}
      </button>
    </template>
  </AppDialog>
</template>

<style scoped>
.confirm {
  display: flex;
  align-items: flex-start;
  gap: 0.875rem;
}

.confirm__icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: var(--radius-pill);
}

.confirm__icon[data-tone='danger'] {
  background: var(--color-feedback-danger-surface);
  color: var(--color-feedback-danger-ink);
}

.confirm__icon[data-tone='primary'] {
  background: color-mix(in oklab, var(--color-action-primary) 18%, transparent);
  color: var(--color-brand-cyan-ink);
}

.confirm__message {
  margin: 0;
  padding-block: 0.25rem;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.field {
  display: grid;
  gap: 0.5rem;
}

.field__label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.field__req {
  color: var(--color-feedback-danger-ink);
}

.field__input {
  width: 100%;
  min-height: 2.75rem;
  padding: 0.625rem 1rem;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font: inherit;
  font-size: var(--text-sm);
  resize: vertical;
}

.field__input[aria-invalid='true'] {
  border-color: var(--color-border-danger);
}

.field__error {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-feedback-danger-ink);
}

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 2.75rem;
  padding: 0 1.25rem;
  border-radius: var(--radius-pill);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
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

.btn--danger {
  border: 1px solid transparent;
  background: var(--color-action-danger);
  color: var(--color-action-danger-text);
}

/* El hover oscurece, no aclara (spec 02 §11.4). */
.btn--danger:hover:not(:disabled) {
  background: var(--color-action-danger-hover);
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
