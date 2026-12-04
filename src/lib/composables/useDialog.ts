import { ref } from 'vue';

/**
 * Estado de un `<dialog>` modal (spec 02 §11.6).
 *
 * Uso (los refs se destructuran a nivel superior para que el template los
 * desempaquete):
 *
 * ```ts
 * const { isOpen, open, close, restoreFocus } = useDialog();
 * ```
 * ```vue
 * <AppDialog :open="isOpen" @update:open="close" …>
 * ```
 *
 * El retorno de foco lo hace `AppDialog` al cerrarse; `restoreFocus()` está
 * para los casos en que el disparador no era el elemento activo (p. ej. `open()`
 * programático desde un watcher).
 */
export function useDialog() {
  const isOpen = ref(false);
  let trigger: HTMLElement | null = null;

  function open(source?: HTMLElement | Event): void {
    if (source instanceof HTMLElement) {
      trigger = source;
    } else if (source?.currentTarget instanceof HTMLElement) {
      trigger = source.currentTarget;
    } else if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      trigger = document.activeElement;
    } else {
      trigger = null;
    }
    isOpen.value = true;
  }

  function close(): void {
    isOpen.value = false;
  }

  /** Devuelve el foco al elemento que abrió el diálogo (si sigue en el DOM). */
  function restoreFocus(): void {
    if (trigger && typeof document !== 'undefined' && document.contains(trigger)) {
      trigger.focus();
    }
    trigger = null;
  }

  return { isOpen, open, close, restoreFocus };
}
