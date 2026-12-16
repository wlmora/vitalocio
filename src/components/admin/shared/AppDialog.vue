<script setup lang="ts">
import { onMounted, ref, useId, watch } from 'vue';
import { X } from './svg';

/**
 * Diálogo modal genérico sobre `<dialog>` nativo (spec 02 §11.5).
 *
 * - `showModal()` → tap de foco nativo, `Esc` y `::backdrop` sin JS extra.
 * - Cierre visible con botón (X), con `Esc` (`cancel`) y con clic en el
 *   backdrop: todos emiten `update:open(false)` y el cierre real lo hace el
 *   watch de `open` (contrato v-model estándar).
 * - Devuelve el foco al elemento que abrió el diálogo (evento `close`).
 * - Con `:dismissible="false"` bloquea todos los cierres del usuario
 *   (útil mientras una petición está en curso); el padre puede cerrar
 *   cambiando la prop.
 *
 * Los refs se destructuran a nivel superior en el padre:
 * `const { isOpen, open, close } = useDialog();`
 */

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    description?: string;
    size?: 'sm' | 'md' | 'lg';
    closeLabel?: string;
    /** `false` impide que el usuario lo cierre (Esc, X, backdrop). */
    dismissible?: boolean;
  }>(),
  {
    description: undefined,
    size: 'md',
    closeLabel: 'Cerrar',
    dismissible: true,
  },
);

const emit = defineEmits<{
  'update:open': [value: boolean];
  close: [];
}>();

const uid = useId();
const titleId = `dialog-title-${uid}`;
const descId = `dialog-desc-${uid}`;

const dialogEl = ref<HTMLDialogElement | null>(null);
let lastActive: HTMLElement | null = null;

function openDialog(): void {
  const el = dialogEl.value;
  if (!el || el.open) return;
  lastActive =
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  el.showModal();
}

function closeDialog(): void {
  const el = dialogEl.value;
  if (el?.open) el.close();
}

/** Cierre solicitado por el usuario: decide el padre vía `update:open`. */
function requestClose(): void {
  if (!props.dismissible) return;
  emit('update:open', false);
}

function onCancel(event: Event): void {
  // `Esc` → `cancel` antes de `close`; con `dismissible=false` se cancela el cierre.
  if (!props.dismissible) {
    event.preventDefault();
    return;
  }
  emit('update:open', false);
}

function onClose(): void {
  emit('close');
  const target = lastActive;
  lastActive = null;
  if (target && document.contains(target)) target.focus();
}

watch(
  () => props.open,
  (open) => {
    if (open) openDialog();
    else closeDialog();
  },
);

onMounted(() => {
  if (props.open) openDialog();
});
</script>

<template>
  <dialog
    ref="dialogEl"
    class="app-dialog"
    :class="`app-dialog--${size}`"
    :aria-labelledby="titleId"
    :aria-describedby="description ? descId : undefined"
    @cancel="onCancel"
    @close="onClose"
    @click.self="requestClose"
  >
    <div class="app-dialog__panel">
      <header class="app-dialog__head">
        <h2 :id="titleId" class="app-dialog__title">{{ title }}</h2>
        <button
          type="button"
          class="app-dialog__close"
          :aria-label="closeLabel"
          :disabled="!dismissible"
          @click="requestClose"
        >
          <X :size="20" />
        </button>
      </header>

      <p v-if="description" :id="descId" class="app-dialog__desc">
        {{ description }}
      </p>

      <div class="app-dialog__body">
        <slot />
      </div>

      <footer v-if="$slots.footer" class="app-dialog__foot">
        <slot name="footer" />
      </footer>
    </div>
  </dialog>
</template>

<style scoped>
.app-dialog {
  /* El `<dialog>` trae padding por UA: el diseño vive en el panel. */
  max-height: min(92dvh, 54rem);
  padding: 0;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  box-shadow: var(--shadow-soft);
  width: min(92vw, 38rem);
  max-width: none;
  margin: auto;
  overflow: hidden;
  overscroll-behavior: contain;
}

.app-dialog--sm {
  width: min(92vw, 28rem);
}

.app-dialog--lg {
  width: min(96vw, 52rem);
}

.app-dialog::backdrop {
  background: var(--color-overlay);
}

.app-dialog[open] {
  animation: app-dialog-in 180ms var(--ease-organic);
}

@keyframes app-dialog-in {
  from {
    opacity: 0;
    transform: translateY(8px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .app-dialog[open] {
    animation: none;
  }
}

@media (max-width: 32rem) {
  .app-dialog {
    width: calc(100vw - 1.25rem);
    max-height: calc(100dvh - 1.25rem);
  }
}

.app-dialog__panel {
  display: flex;
  flex-direction: column;
  max-height: inherit;
}

.app-dialog__head {
  display: flex;
  flex: none;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  padding: clamp(1.125rem, 3.5vw, 1.5rem) clamp(1.125rem, 4vw, 1.75rem) 0.75rem;
}

.app-dialog__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-h3);
  font-weight: 600;
  line-height: 1.25;
}

.app-dialog__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 2.75rem;
  height: 2.75rem;
  margin: -0.5rem -0.5rem 0 0;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--color-text-secondary);
  cursor: pointer;
  transition:
    background-color 160ms var(--ease-organic),
    color 160ms var(--ease-organic);
}

.app-dialog__close:hover:not(:disabled) {
  background: var(--color-bg-hover);
  color: var(--color-text-primary);
}

.app-dialog__close:disabled {
  opacity: 0.5;
  cursor: default;
}

.app-dialog__desc {
  flex: none;
  margin: 0;
  padding: 0 clamp(1.125rem, 4vw, 1.75rem) 0.75rem;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.app-dialog__body {
  display: grid;
  flex: 1 1 auto;
  gap: 1rem;
  min-height: 0;
  padding: 0.25rem clamp(1.125rem, 4vw, 1.75rem) 1.25rem;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.app-dialog__foot {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.75rem;
  padding: 1rem clamp(1.125rem, 4vw, 1.75rem) clamp(1.125rem, 3.5vw, 1.5rem);
  border-block-start: 1px solid var(--color-border-subtle);
  background: var(--color-bg-surface);
}
</style>
