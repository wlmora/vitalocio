<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { useForm } from '../../../lib/composables/useForm';
import { formatBogotaDateTime } from '../../../lib/datetime';
import type { PortalBookingDto, PortalCancelBookingResultDto } from '../../../lib/portal-contract';
import AppDialog from '../../admin/shared/AppDialog.vue';
import FormField from '../../admin/shared/FormField.vue';

/**
 * Cancelar una cita propia o de un pupilo (spec 03 §12.4.6, §13.7).
 *
 * - Se renderiza como isla por fila (`client:visible`): el botón “Cancelar”
 *   es la raíz visible que dispara la hidratación, y el `<dialog>` solo se
 *   abre con JS (mismo criterio que `DependentDialog`).
 * - Motivo obligatorio (3–500) y aviso de la ventana de cancelación: la
 *   antelación mínima la aplica la base desde `app_settings`.
 * - `409 conflict` (ventana cerrada o reserva no cancelable) añade el aviso
 *   de escribir al equipo; el cupo del plan se libera solo
 *   (`plan_quota_freed`).
 */

const props = defineProps<{
  booking: PortalBookingDto;
}>();

const api = useApi();
const open = ref(false);

type CancelFormValues = { reason: string };

const initialValues: CancelFormValues = { reason: '' };

const {
  values,
  errors,
  submitting,
  submitError,
  showSummary,
  onBlur,
  onInput,
  submit,
} = useForm<CancelFormValues>(initialValues, {
  rules: {
    reason: (v) => (v.trim().length >= 3 ? null : 'Cuéntanos brevemente por qué cancelas'),
  },
});

/** Éxito: resultado de `user_cancel_booking` antes de re-SSR las citas. */
const done = ref<PortalCancelBookingResultDto | null>(null);

/** `true` cuando el servidor respondió 409 (ventana cerrada / no cancelable). */
const conflict = ref(false);

watch(
  () => open.value,
  (isOpen) => {
    if (!isOpen) return;
    done.value = null;
    conflict.value = false;
    submitError.value = null;
    showSummary.value = false;
    values.reason = initialValues.reason;
    delete errors.reason;
  },
);

function onClose(): void {
  if (submitting.value) return;
  open.value = false;
}

async function onSubmit(): Promise<void> {
  const ok = await submit(async (v) => {
    try {
      done.value = await api.request<PortalCancelBookingResultDto>(
        `/api/portal/bookings/${props.booking.bookingId}/cancel`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: v.reason.trim() }),
        },
      );
    } catch (error) {
      conflict.value = error instanceof ApiRequestError && error.code === 'conflict';
      throw error;
    }
  });
  if (!ok) return;
}

const doneNote = computed(() =>
  done.value?.planQuotaFreed
    ? 'Liberamos el cupo de tu plan: ya puedes usarlo en otra sesión.'
    : 'Tu reserva quedó cancelada.',
);

function reload(): void {
  window.location.reload();
}
</script>

<template>
  <button type="button" class="row__action" @click="open = true">Cancelar</button>

  <AppDialog
    :open="open"
    title="Cancelar cita"
    :description="`${booking.title} · ${formatBogotaDateTime(booking.startsAt)}`"
    :dismissible="!submitting"
    @update:open="onClose"
  >
    <!-- Éxito (§13.7): el listado se re-SSR al continuar. -->
    <div v-if="done" class="done" role="status">
      <p class="done__title">Cita cancelada</p>
      <p class="done__note">{{ doneNote }}</p>
      <button type="button" class="btn btn--primary" @click="reload">Ver mis citas</button>
    </div>

    <form v-else class="cancel" novalidate @submit.prevent="onSubmit">
      <p class="hint">
        Puedes cancelar hasta 24 horas antes de la cita. Si cancelas, el cupo de tu plan se
        libera automáticamente.
      </p>

      <p v-if="showSummary && submitError" class="form-summary" role="alert">
        {{ submitError }}
      </p>

      <p v-if="conflict" class="notice" role="status">
        Si necesitas cancelar de todas formas, escríbenos al equipo y revisamos tu caso.
      </p>

      <FormField
        label="Motivo"
        required
        hint="Obligatorio: nos ayuda a mejorar la agenda. Máximo 500 caracteres."
        :error="errors.reason"
        v-slot="{ id, describedBy, invalid }"
      >
        <textarea
          :id="id"
          v-model="values.reason"
          class="control control--area"
          rows="3"
          maxlength="500"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @blur="onBlur('reason')"
          @input="onInput('reason')"
        />
      </FormField>
    </form>

    <template #footer>
      <template v-if="done">
        <button type="button" class="btn btn--ghost" @click="onClose">Cerrar</button>
      </template>
      <template v-else>
        <button type="button" class="btn btn--ghost" :disabled="submitting" @click="onClose">
          Volver
        </button>
        <button
          type="button"
          class="btn btn--danger"
          :aria-busy="submitting || undefined"
          :disabled="submitting"
          @click="onSubmit"
        >
          {{ submitting ? 'Cancelando…' : 'Cancelar cita' }}
        </button>
      </template>
    </template>
  </AppDialog>
</template>

<style scoped>
.row__action {
  min-height: 2.75rem;
  padding: 0 0.875rem;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-pill);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
  touch-action: manipulation;
  transition:
    background-color 160ms var(--ease-organic),
    color 160ms var(--ease-organic);
}

.row__action:hover {
  background: var(--color-bg-hover);
}

.cancel {
  display: grid;
  gap: 0.875rem;
}

.hint {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  line-height: var(--text-sm--line-height);
}

.form-summary {
  margin: 0;
  padding: 0.625rem 0.875rem;
  border: 1px solid var(--color-border-danger);
  border-radius: var(--radius-sm);
  background: var(--color-feedback-danger-surface);
  color: var(--color-feedback-danger-ink);
  font-size: var(--text-sm);
}

.notice {
  margin: 0;
  padding: 0.625rem 0.875rem;
  border: 1px solid color-mix(in oklab, var(--color-feedback-warning-ink) 40%, transparent);
  border-radius: var(--radius-sm);
  background: color-mix(in oklab, var(--color-feedback-warning-ink) 10%, transparent);
  color: var(--color-feedback-warning-ink);
  font-size: var(--text-sm);
  line-height: var(--text-sm--line-height);
}

.control {
  width: 100%;
  min-height: 2.75rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font: inherit;
  font-size: var(--text-sm);
}

.control:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.control--area {
  min-height: 5rem;
  resize: vertical;
  line-height: 1.5;
}

/* ------------------------------ Éxito ------------------------------ */

.done {
  display: grid;
  gap: 0.75rem;
  justify-items: start;
}

.done__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--color-text-primary);
}

.done__note {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  line-height: var(--text-sm--line-height);
}

/* ------------------------------ Botones ---------------------------- */

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  min-height: 2.75rem;
  padding: 0 1rem;
  border-radius: var(--radius-pill);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
  touch-action: manipulation;
  transition:
    background-color 160ms var(--ease-organic),
    color 160ms var(--ease-organic),
    border-color 160ms var(--ease-organic);
}

.btn:disabled {
  opacity: 0.55;
  cursor: default;
}

.btn--primary {
  border: 1px solid transparent;
  background: var(--color-action-primary);
  color: var(--color-action-primary-text);
}

.btn--primary:hover:not(:disabled) {
  background: var(--color-action-primary-hover);
}

.btn--danger {
  border: 1px solid transparent;
  background: var(--color-feedback-danger-ink);
  color: var(--color-bg-surface);
}

.btn--danger:hover:not(:disabled) {
  opacity: 0.9;
}

.btn--ghost {
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
}

.btn--ghost:hover:not(:disabled) {
  background: var(--color-bg-hover);
}
</style>
