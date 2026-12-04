import { ref } from 'vue';

/**
 * Cola de avisos para `ToastRegion.vue` (spec 02 §11.6).
 *
 * El estado vive a nivel de módulo: todas las islas de una página comparten
 * la misma cola y la región se monta una sola vez.
 *
 * ```ts
 * const { toasts, success, error, info } = useToast();
 * success('Cambios guardados');
 * ```
 *
 * `toasts` es un `ref`: destructúralo a nivel superior para que el template
 * lo desempaquete.
 */

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastItem {
  id: number;
  tone: ToastTone;
  text: string;
}

const MAX_TOASTS = 4;
const DEFAULT_DURATION_MS = 5000;

const toasts = ref<ToastItem[]>([]);
const timers = new Map<number, number>();
let sequence = 0;

export function dismissToast(id: number): void {
  const timer = timers.get(id);
  if (timer !== undefined) {
    window.clearTimeout(timer);
    timers.delete(id);
  }
  toasts.value = toasts.value.filter((item) => item.id !== id);
}

function push(tone: ToastTone, text: string, durationMs = DEFAULT_DURATION_MS): number {
  const id = ++sequence;
  // Se recorta por la izquierda: el aviso más reciente siempre es visible.
  const next = [...toasts.value, { id, tone, text }];
  toasts.value = next.slice(Math.max(0, next.length - MAX_TOASTS));

  if (typeof window !== 'undefined' && durationMs > 0) {
    timers.set(
      id,
      window.setTimeout(() => dismissToast(id), durationMs),
    );
  }
  return id;
}

export function useToast() {
  return {
    toasts,
    success: (text: string, durationMs?: number) => push('success', text, durationMs),
    error: (text: string, durationMs?: number) => push('error', text, durationMs),
    info: (text: string, durationMs?: number) => push('info', text, durationMs),
    dismiss: dismissToast,
    dismissAll: (): void => {
      for (const id of [...timers.keys()]) dismissToast(id);
      toasts.value = [];
    },
  };
}
