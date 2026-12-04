<script setup lang="ts">
import { computed, useAttrs } from 'vue';
import { ChevronLeft, ChevronRight } from './svg';

/**
 * Paginación con enlaces reales y fallback GET (spec 02 §11.5):
 *
 * - Cada página es un `<a href="?page=n">` con los filtros actuales
 *   conservados: sin JS (o sin escuchar `navigate`) el enlace navega solo.
 * - Con listener se emite `navigate` y el padre sincroniza el estado sin
 *   recargar (`useUrlFilters` + `router.refresh()` o fetch).
 * - `aria-current="page"` en la página visible; prev/next con texto
 *   accesible, no solo el icono.
 */

const props = withDefaults(
  defineProps<{
    /** Página actual (1 basada). */
    page: number;
    /** Total de páginas. */
    pages: number;
    /** Filtros actuales que los enlaces deben conservar. */
    params?: Record<string, string>;
    /** Ruta del listado; vacío = ruta actual (enlace relativo). */
    basePath?: string;
    label?: string;
  }>(),
  {
    params: () => ({}),
    basePath: '',
    label: 'Paginación',
  },
);

const emit = defineEmits<{ navigate: [page: number] }>();
const attrs = useAttrs();

type PageItem = number | 'gap';

const items = computed<PageItem[]>(() => {
  const total = Math.max(1, props.pages);
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);

  const current = Math.min(Math.max(1, props.page), total);
  const wanted = [1, total, current - 1, current, current + 1].filter(
    (n) => n >= 1 && n <= total,
  );
  const sorted = [...new Set(wanted)].sort((a, b) => a - b);

  const out: PageItem[] = [];
  let previous = 0;
  for (const n of sorted) {
    if (previous !== 0 && n - previous > 1) out.push('gap');
    out.push(n);
    previous = n;
  }
  return out;
});

const current = computed(() => Math.min(Math.max(1, props.page), Math.max(1, props.pages)));

function hrefFor(target: number): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(props.params)) {
    if (value) params.set(key, value);
  }
  if (target > 1) params.set('page', String(target));
  else params.delete('page');

  const query = params.toString();
  return query ? `${props.basePath}?${query}` : props.basePath;
}

function go(event: MouseEvent, target: number): void {
  // Sin listener (o sin JS) el enlace navega con GET: fallback real.
  if (attrs.onNavigate === undefined) return;
  event.preventDefault();
  emit('navigate', target);
}
</script>

<template>
  <nav class="pager" :aria-label="label">
    <a
      v-if="current > 1"
      class="pager__step"
      :href="hrefFor(current - 1)"
      rel="prev"
      @click="go($event, current - 1)"
    >
      <ChevronLeft :size="16" aria-hidden="true" />
      <span class="sr-only">Página anterior</span>
    </a>

    <ul class="pager__list">
      <li v-for="(item, index) in items" :key="`${item}-${index}`" class="pager__item">
        <span v-if="item === 'gap'" class="pager__gap" aria-hidden="true">…</span>
        <a
          v-else
          class="pager__page"
          :href="hrefFor(item)"
          :aria-current="item === current ? 'page' : undefined"
          @click="go($event, item)"
        >
          {{ item }}
          <span v-if="item === current" class="sr-only"> (página actual)</span>
        </a>
      </li>
    </ul>

    <a
      v-if="current < Math.max(1, props.pages)"
      class="pager__step"
      :href="hrefFor(current + 1)"
      rel="next"
      @click="go($event, current + 1)"
    >
      <span class="sr-only">Página siguiente</span>
      <ChevronRight :size="16" aria-hidden="true" />
    </a>
  </nav>
</template>

<style scoped>
.pager {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
}

.pager__list {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.375rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.pager__page,
.pager__step {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 2.75rem;
  min-height: 2.75rem;
  padding: 0 0.625rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-pill);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  transition:
    background-color 160ms var(--ease-organic),
    border-color 160ms var(--ease-organic);
}

.pager__page:hover,
.pager__step:hover {
  background: var(--color-bg-hover);
  border-color: var(--color-border-strong);
}

.pager__page[aria-current='page'] {
  background: var(--color-bg-selected);
  border-color: var(--color-action-primary);
}

.pager__gap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.5rem;
  min-height: 2.75rem;
  color: var(--color-text-muted);
}
</style>
