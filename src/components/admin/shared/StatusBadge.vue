<script setup lang="ts">
/**
 * Insignia de estado (spec 02 §11.5, §11.4): siempre texto visible; el tono
 * es una pista adicional, nunca la única información (sin depender del color).
 */

withDefaults(
  defineProps<{
    /** Texto del estado, p. ej. `Confirmada`. */
    label: string;
    tone?: 'neutral' | 'info' | 'success' | 'warning' | 'danger';
    /** Punto decorativo antes del texto. */
    dot?: boolean;
  }>(),
  {
    tone: 'neutral',
    dot: false,
  },
);
</script>

<template>
  <span class="badge" :data-tone="tone">
    <span v-if="dot" class="badge__dot" aria-hidden="true" />
    {{ label }}
  </span>
</template>

<style scoped>
.badge {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  max-width: 100%;
  padding: 0.125rem 0.625rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-pill);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
  line-height: 1.6;
  white-space: nowrap;
}

.badge__dot {
  flex: none;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: var(--radius-pill);
  background: currentcolor;
}

.badge[data-tone='info'] {
  border-color: color-mix(in oklab, var(--color-feedback-info-ink) 40%, transparent);
  background: color-mix(in oklab, var(--color-feedback-info-ink) 10%, transparent);
  color: var(--color-feedback-info-ink);
}

.badge[data-tone='success'] {
  border-color: color-mix(in oklab, var(--color-feedback-success-ink) 40%, transparent);
  background: color-mix(in oklab, var(--color-feedback-success-ink) 10%, transparent);
  color: var(--color-feedback-success-ink);
}

.badge[data-tone='warning'] {
  border-color: color-mix(in oklab, var(--color-feedback-warning-ink) 40%, transparent);
  background: color-mix(in oklab, var(--color-feedback-warning-ink) 10%, transparent);
  color: var(--color-feedback-warning-ink);
}

.badge[data-tone='danger'] {
  border-color: var(--color-feedback-danger-border);
  background: var(--color-feedback-danger-surface);
  color: var(--color-feedback-danger-ink);
}
</style>
