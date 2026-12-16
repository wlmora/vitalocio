<script setup lang="ts" generic="T">
import type { DataTableColumn } from './types';

/**
 * Tabla semántica con modo responsive (spec 02 §11.5, §11.7):
 *
 * - `<table>` real con `<caption>`, `th scope="col"` y celdas vinculadas a su
 *   cabecera (relación conservada en móvil).
 * - Contenedor enfocable: `tabindex="0"`, `role="region"` y `aria-label`
 *   para recorrerla con teclado cuando desborda.
 * - En móvil se apila en tarjetas con etiquetas inyectadas por CSS
 *   (`data-label`), sin perder la relación celda-cabecera.
 * - Columnas tipadas con `value(row)`; para celdas ricas usa el slot
 *   `#cell-{key}` con `{ row }`.
 */

const props = withDefaults(
  defineProps<{
    columns: DataTableColumn<T>[];
    rows: T[];
    caption: string;
    /** Oculta la caption visualmente (queda para lectores de pantalla). */
    captionHidden?: boolean;
    rowKey: (row: T) => string;
    /** Etiqueta de la región accesible; por defecto, la caption. */
    regionLabel?: string;
    busy?: boolean;
  }>(),
  {
    captionHidden: false,
    regionLabel: undefined,
    busy: false,
  },
);

function cellText(column: DataTableColumn<T>, row: T): string {
  const value = column.value(row);
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}
</script>

<template>
  <div
    class="dt-region"
    role="region"
    :aria-label="regionLabel ?? caption"
    tabindex="0"
  >
    <table class="dt" :aria-busy="busy || undefined">
      <caption class="dt__caption" :class="{ 'sr-only': captionHidden }">
        {{ caption }}
      </caption>
      <thead class="dt__head">
        <tr>
          <th
            v-for="column in props.columns"
            :key="column.key"
            scope="col"
            :class="[
              column.align === 'end' ? 'dt__th--end' : undefined,
              column.nowrap ? 'dt__nowrap' : undefined,
            ]"
            :style="column.minWidth ? { minWidth: column.minWidth } : undefined"
          >
            {{ column.label }}
          </th>
        </tr>
      </thead>
      <tbody class="dt__body">
        <tr v-for="row in props.rows" :key="props.rowKey(row)" class="dt__row">
          <td
            v-for="column in props.columns"
            :key="column.key"
            :data-label="column.label"
            :class="[
              column.align === 'end' ? 'dt__td--end' : undefined,
              column.nowrap ? 'dt__nowrap' : undefined,
            ]"
            :style="column.minWidth ? { minWidth: column.minWidth } : undefined"
          >
            <slot :name="`cell-${column.key}`" :row="row">
              {{ cellText(column, row) }}
            </slot>
          </td>
        </tr>
        <tr v-if="props.rows.length === 0">
          <td class="dt__empty" :colspan="props.columns.length">
            <slot name="empty">Sin registros.</slot>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.dt-region {
  overflow-x: auto;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}

.dt-region:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.dt {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-sm);
}

.dt__caption {
  padding: 0.75rem 1rem;
  text-align: start;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.dt__head th {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 0.625rem 1rem;
  border-block-end: 1px solid var(--color-border-subtle);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 700;
  letter-spacing: 0.02em;
  text-align: start;
  text-transform: uppercase;
  white-space: nowrap;
}

.dt__th--end,
.dt__td--end {
  text-align: end;
}

.dt__body td {
  padding: 0.625rem 1rem;
  border-top: 1px solid var(--color-border-subtle);
  color: var(--color-text-primary);
  line-height: 1.4;
  vertical-align: middle;
  overflow-wrap: break-word;
  transition: background-color 160ms var(--ease-organic);
}

.dt__nowrap {
  white-space: nowrap;
}

.dt__body tr:first-child td {
  border-top: 0;
}

.dt__body tr:hover td,
.dt__body tr:focus-within td {
  background: var(--color-bg-hover);
}

.dt__body tr:focus-within td {
  box-shadow: inset 0 1px 0 var(--color-border-strong), inset 0 -1px 0 var(--color-border-strong);
}

.dt__body tr:focus-within td:first-child {
  box-shadow:
    inset 3px 0 0 var(--color-brand-cyan),
    inset 0 1px 0 var(--color-border-strong),
    inset 0 -1px 0 var(--color-border-strong);
}

.dt__empty {
  padding: 2rem 1rem;
  text-align: center;
  color: var(--color-text-muted);
}

/* Apilado en tarjetas bajo 40rem: etiqueta por celda con `data-label`. */
@media (max-width: 40rem) {
  .dt__caption {
    padding: 0.75rem;
  }

  .dt,
  .dt__body,
  .dt__row,
  .dt__body td {
    display: block;
    width: 100%;
  }

  .dt__head {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .dt__row {
    padding: 0.5rem 0.75rem;
    border-top: 1px solid var(--color-border-subtle);
  }

  .dt__body tr {
    transition: background-color 160ms var(--ease-organic);
  }

  .dt__body tr:first-child {
    border-top: 0;
  }

  .dt__body td {
    display: grid;
    grid-template-columns: minmax(7rem, 42%) 1fr;
    gap: 0.75rem;
    align-items: baseline;
    padding: 0.375rem 0;
    border-top: 0;
    min-width: 0 !important;
    white-space: normal;
    text-align: start;
  }

  .dt__body tr:hover td,
  .dt__body tr:focus-within td {
    background: transparent;
  }

  .dt__body tr:hover,
  .dt__body tr:focus-within {
    background: var(--color-bg-hover);
  }

  .dt__body tr:focus-within td {
    box-shadow: none;
  }

  .dt__body tr:focus-within td:first-child {
    box-shadow: inset 3px 0 0 var(--color-brand-cyan);
  }

  .dt__body td::before {
    content: attr(data-label);
    color: var(--color-text-secondary);
    font-weight: 600;
  }

  .dt__td--end {
    text-align: start;
  }

  .dt__empty {
    display: block;
    padding: 1.5rem 0;
    text-align: center;
  }

  .dt__empty::before {
    content: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .dt__body td,
  .dt__body tr {
    transition-duration: 0.01ms;
  }
}
</style>
