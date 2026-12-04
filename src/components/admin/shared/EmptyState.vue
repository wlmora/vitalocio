<script setup lang="ts">
import { Inbox } from './svg';

/**
 * Estado vacío con acción primaria (spec 02 §11.5, §11.7): nunca una tabla
 * en blanco sin explicación; siempre qué pasó y qué se puede hacer.
 *
 * - slot `icon` para el SVG (decorativo, `aria-hidden`); por defecto `Inbox`.
 * - slot `action` para el botón/enlace principal.
 */

withDefaults(
  defineProps<{
    title: string;
    description?: string;
  }>(),
  {
    description: undefined,
  },
);
</script>

<template>
  <div class="empty-state">
    <span class="empty-state__icon" aria-hidden="true">
      <slot name="icon"><Inbox :size="26" /></slot>
    </span>
    <p class="empty-state__title">{{ title }}</p>
    <p v-if="description" class="empty-state__desc">{{ description }}</p>
    <div v-if="$slots.action" class="empty-state__action">
      <slot name="action" />
    </div>
  </div>
</template>

<style scoped>
.empty-state {
  display: grid;
  justify-items: center;
  gap: 0.5rem;
  padding: clamp(1.5rem, 5vw, 2.5rem) 1rem;
  text-align: center;
}

.empty-state__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 3rem;
  height: 3rem;
  margin-block-end: 0.25rem;
  border-radius: var(--radius-pill);
  background: var(--color-bg-elevated);
  color: var(--color-text-muted);
}

.empty-state__title {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.empty-state__desc {
  margin: 0;
  max-width: 32rem;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.empty-state__action {
  margin-block-start: 0.75rem;
}
</style>
