/**
 * Tipos compartidos de los componentes del panel (spec 02 §11.5).
 * Viven fuera de los `<script setup>` para poder importarlos desde las islas.
 */

/** Definición tipada de columna para `DataTable.vue`. */
export interface DataTableColumn<TRow> {
  key: string;
  label: string;
  /** Texto de la celda; para contenido rico usa el slot `#cell-{key}`. */
  value: (row: TRow) => string | number | null | undefined;
  align?: 'start' | 'end';
}
