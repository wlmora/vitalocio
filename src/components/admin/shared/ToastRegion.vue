<script setup lang="ts">
import { useToast } from '../../../lib/composables/useToast';
import { Check, Info, TriangleAlert, X } from './svg';

/**
 * Región de avisos (spec 02 §11.5): `aria-live="polite"` para anunciar
 * confirmaciones sin robar el foco. La cola vive en `useToast()` (compartida
 * entre islas); monta esta región una sola vez por página.
 *
 * El tono va acompañado de icono, nunca es solo color.
 */

const { toasts, dismiss } = useToast();

const iconByTone = { success: Check, error: TriangleAlert, info: Info } as const;
</script>

<template>
  <div class="toast-region" role="status" aria-live="polite" aria-atomic="false">
    <TransitionGroup name="toast">
      <div
        v-for="item in toasts"
        :key="item.id"
        class="toast"
        :data-tone="item.tone"
      >
        <span class="toast__icon" aria-hidden="true">
          <component :is="iconByTone[item.tone]" :size="18" />
        </span>
        <span class="toast__text">{{ item.text }}</span>
        <button
          type="button"
          class="toast__close"
          aria-label="Descartar aviso"
          @click="dismiss(item.id)"
        >
          <X :size="16" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toast-region {
  position: fixed;
  inset-block-start: 1rem;
  inset-inline-end: 1rem;
  z-index: 80;
  display: grid;
  gap: 0.625rem;
  width: min(24rem, calc(100vw - 2rem));
  pointer-events: none;
}

.toast {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
  padding: 0.75rem 0.875rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-soft);
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  pointer-events: auto;
}

.toast[data-tone='success'] {
  border-color: color-mix(in oklab, var(--color-feedback-success-ink) 40%, transparent);
}

.toast[data-tone='error'] {
  border-color: var(--color-feedback-danger-border);
  background: var(--color-feedback-danger-surface);
}

.toast[data-tone='info'] {
  border-color: color-mix(in oklab, var(--color-feedback-info-ink) 40%, transparent);
}

.toast__icon {
  display: inline-flex;
  flex: none;
  padding-block-start: 0.125rem;
}

.toast[data-tone='success'] .toast__icon {
  color: var(--color-feedback-success-ink);
}

.toast[data-tone='error'] .toast__icon {
  color: var(--color-feedback-danger-ink);
}

.toast[data-tone='info'] .toast__icon {
  color: var(--color-feedback-info-ink);
}

.toast__text {
  flex: 1;
}

.toast__close {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.75rem;
  margin: -0.25rem -0.375rem -0.25rem 0;
  padding: 0;
  border: 0;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--color-text-secondary);
  cursor: pointer;
}

.toast__close:hover {
  background: var(--color-bg-hover);
  color: var(--color-text-primary);
}

.toast-enter-active,
.toast-leave-active {
  transition:
    opacity 180ms var(--ease-organic),
    transform 180ms var(--ease-organic);
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(-0.5rem);
}

@media (prefers-reduced-motion: reduce) {
  .toast-enter-active,
  .toast-leave-active {
    transition: none;
  }
}
</style>
