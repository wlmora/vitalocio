import { onBeforeUnmount, onMounted, reactive } from 'vue';

/**
 * Sincroniza los filtros de un listado con `URLSearchParams` (spec 02 §11.6).
 *
 * - `filters` arranca desde el query string actual (los defaults llenan lo ausente).
 * - `apply(patch)` mezcla cambios y reescribe la URL; sin `replace` añade entrada
 *   al historial (botón Atrás funciona); con `replace: true` la sobreescribe.
 * - `reset()` vuelve a los defaults y limpia el query string.
 * - `popstate` relee la URL en `filters`, así el padre solo necesita un
 *   `watch(filters, …)` para recargar datos (sea por `apply` o por Atrás).
 * - Sin JS: los formularios usan `method="get"` y los enlaces llevan hrefs
 *   reales (ver `PaginationNav.vue`), así el filtrado sigue funcionando.
 *
 * Los refs se destructuran a nivel superior:
 * `const { filters, apply, reset } = useUrlFilters({ q: '', page: '1' });`
 */

export type FilterDefaults = Record<string, string>;

function readSearch(keys: readonly string[]): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const source = new URLSearchParams(window.location.search);
  const out: Record<string, string> = {};
  for (const key of keys) {
    const value = source.get(key);
    if (value !== null) out[key] = value;
  }
  return out;
}

export function useUrlFilters(defaults: FilterDefaults) {
  const keys = Object.keys(defaults);
  const filters = reactive<Record<string, string>>({ ...defaults, ...readSearch(keys) });

  function syncUrl(replace: boolean): void {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    for (const key of keys) {
      const value = filters[key];
      if (value && value !== defaults[key]) params.set(key, value);
      else params.delete(key);
    }
    const query = params.toString();
    const url = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (url === current) return;
    if (replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
  }

  /** Aplica cambios de filtro y los lleva a la URL. */
  function apply(patch?: Partial<Record<string, string>>, options?: { replace?: boolean }): void {
    if (patch) {
      for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined) filters[key] = value;
      }
    }
    syncUrl(options?.replace ?? false);
  }

  /** Restaura los defaults y limpia el query string. */
  function reset(options?: { replace?: boolean }): void {
    for (const key of keys) filters[key] = defaults[key] ?? '';
    syncUrl(options?.replace ?? true);
  }

  function onPopState(): void {
    const next = readSearch(keys);
    for (const key of keys) filters[key] = next[key] ?? defaults[key] ?? '';
  }

  onMounted(() => window.addEventListener('popstate', onPopState));
  onBeforeUnmount(() => window.removeEventListener('popstate', onPopState));

  return { filters, apply, reset };
}
