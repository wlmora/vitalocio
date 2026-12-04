import { onBeforeUnmount, reactive } from 'vue';

/**
 * Confirmación como promesa (spec 02 §11.6): envuelve `ConfirmDialog.vue`
 * sin `window.confirm` nunca.
 *
 * ```ts
 * const { state, confirm, onConfirm, onCancel } = useConfirm();
 *
 * const result = await confirm({
 *   title: 'Suspender cuenta',
 *   message: 'El beneficiario dejará de poder agendar actividades.',
 *   confirmLabel: 'Suspender',
 * });
 * if (!result.confirmed) return;
 * ```
 * ```vue
 * <ConfirmDialog
 *   :open="state.open"
 *   :title="state.title"
 *   :message="state.message"
 *   :confirm-label="state.confirmLabel"
 *   :cancel-label="state.cancelLabel"
 *   :require-reason="state.requireReason"
 *   :reason-label="state.reasonLabel"
 *   @update:open="onCancel"
 *   @confirm="onConfirm"
 *   @cancel="onCancel"
 * />
 * ```
 *
 * `state` es reactivo (no un ref), así que puede pasarse con `v-bind`.
 * Los refs internos se destructuran a nivel superior en el componente padre.
 */

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Exige un motivo escrito antes de confirmar (cancelaciones, spec §11.7). */
  requireReason?: boolean;
  reasonLabel?: string;
}

export type ConfirmResult =
  | { confirmed: false; reason: null }
  | { confirmed: true; reason: string | null };

interface ConfirmState {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  requireReason: boolean;
  reasonLabel: string;
}

export function useConfirm() {
  const state = reactive<ConfirmState>({
    open: false,
    title: '',
    message: '',
    confirmLabel: 'Confirmar',
    cancelLabel: 'Cancelar',
    requireReason: false,
    reasonLabel: 'Motivo',
  });

  let settle: ((result: ConfirmResult) => void) | null = null;

  function resolve(result: ConfirmResult): void {
    state.open = false;
    const pending = settle;
    settle = null;
    pending?.(result);
  }

  function confirm(options: ConfirmOptions): Promise<ConfirmResult> {
    // Si ya había una confirmación pendiente, se cierra como cancelada.
    settle?.({ confirmed: false, reason: null });

    state.title = options.title;
    state.message = options.message;
    state.confirmLabel = options.confirmLabel ?? 'Confirmar';
    state.cancelLabel = options.cancelLabel ?? 'Cancelar';
    state.requireReason = options.requireReason ?? false;
    state.reasonLabel = options.reasonLabel ?? 'Motivo';
    state.open = true;

    return new Promise<ConfirmResult>((res) => {
      settle = res;
    });
  }

  function onConfirm(payload: { reason: string | null }): void {
    resolve({ confirmed: true, reason: payload.reason });
  }

  function onCancel(): void {
    resolve({ confirmed: false, reason: null });
  }

  // Si la isla se desmonta con el diálogo abierto, la promesa no queda colgada.
  onBeforeUnmount(() => settle?.({ confirmed: false, reason: null }));

  return { state, confirm, onConfirm, onCancel };
}
