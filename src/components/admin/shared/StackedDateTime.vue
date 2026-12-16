<script setup lang="ts">
import { computed } from 'vue';
import { formatBogotaDate, formatBogotaTime } from '../../../lib/datetime';

/**
 * Fecha y hora en Bogotá en dos líneas legibles (T-002, presentación de tablas):
 * fecha arriba y hora abajo en tono secundario, sin apilar cada palabra por
 * falta de ancho. `value` es un ISO 8601 UTC.
 *
 * ```vue
 * <StackedDateTime :value="row.startsAt" />
 * ```
 */

const props = withDefaults(
  defineProps<{
    value: string | null | undefined;
    /** Oculta la línea de hora (fechas sin hora). */
    time?: boolean;
  }>(),
  { time: true },
);

const dateText = computed(() => (props.value ? formatBogotaDate(props.value) : '—'));
const timeText = computed(() => (props.value ? formatBogotaTime(props.value) : ''));
</script>

<template>
  <span class="stacked-date">
    <time class="stacked-date__date" :datetime="props.value ?? undefined">
      {{ dateText }}
    </time>
    <span v-if="props.time && props.value" class="stacked-date__time">{{ timeText }}</span>
  </span>
</template>

<style scoped>
.stacked-date {
  display: inline-grid;
  gap: 0.0625rem;
  justify-items: start;
  line-height: 1.35;
}

.stacked-date__date {
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.stacked-date__time {
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
</style>
