<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { formatCop } from '../../../lib/admin-contract';
import { ApiFormError } from '../../../lib/api-contract';
import { useApi } from '../../../lib/composables/useApi';
import { useForm } from '../../../lib/composables/useForm';
import { fromBogotaInputValue, toBogotaInputValue } from '../../../lib/datetime';
import type { PortalSpaceBookingResultDto } from '../../../lib/portal-contract';
import AppDialog from '../../admin/shared/AppDialog.vue';
import FormField from '../../admin/shared/FormField.vue';
import { CalendarPlus, Check, Clock } from '../../admin/shared/svg';

/**
 * Reservar un espacio (spec 03 §12.5.3, §13.6) — **base para 1C.5**.
 *
 * - La rejilla horaria de `/mi-espacio/espacios` preselecciona inicio/fin y
 *   este diálogo los edita en hora de Bogotá (`datetime-local` → ISO UTC).
 * - Estimación COP con la misma fórmula que `user_book_space` (§10.4):
 *   `ceil(minutos / 60) × tarifa por hora`, o `ceil(minutos / 1440) ×
 *   tarifa por día`.
 * - La antelación mínima, la duración y el solape los valida la base
 *   (`space_lead_time`, `space_min_duration`, `space_max_duration`,
 *   `space_time_conflict`); aquí solo se avisa de que queda pendiente.
 */

const props = withDefaults(
  defineProps<{
    open: boolean;
    spaceId: string;
    spaceName: string;
    pricePerHourCop: number | null;
    pricePerDayCop: number | null;
    /** ISO UTC preseleccionado por la rejilla (opcional). */
    initialStartsAt?: string | null;
    initialEndsAt?: string | null;
  }>(),
  {
    initialStartsAt: null,
    initialEndsAt: null,
  },
);

const emit = defineEmits<{
  'update:open': [value: boolean];
}>();

const api = useApi();

type SpaceFormValues = {
  startsAt: string;
  endsAt: string;
  notes: string;
};

const initialValues: SpaceFormValues = { startsAt: '', endsAt: '', notes: '' };

const { values, errors, submitting, submitError, showSummary, onBlur, onInput, submit } =
  useForm<SpaceFormValues>(initialValues, {
    rules: {
      startsAt: (v) => (v === '' ? 'Indica la fecha y hora de inicio' : null),
      endsAt: (v) => (v === '' ? 'Indica la fecha y hora de fin' : null),
      notes: (v) => (v.trim().length <= 2000 ? null : 'Máximo 2000 caracteres'),
    },
  });

const done = ref<PortalSpaceBookingResultDto | null>(null);

/** Duración en minutos de la selección actual (0 si el rango no está completo). */
const durationMinutes = computed(() => {
  if (values.startsAt === '' || values.endsAt === '') return 0;
  const start = new Date(values.startsAt).getTime();
  const end = new Date(values.endsAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return Math.round((end - start) / 60000);
});

/** Misma fórmula que `user_book_space` (§10.4). `null` sin tarifa. */
const estimateCop = computed<number | null>(() => {
  const minutes = durationMinutes.value;
  if (minutes <= 0) return null;
  if (props.pricePerHourCop !== null) {
    return Math.ceil(minutes / 60) * props.pricePerHourCop;
  }
  if (props.pricePerDayCop !== null) {
    return Math.ceil(minutes / 1440) * props.pricePerDayCop;
  }
  return null;
});

const durationLabel = computed(() => {
  const minutes = durationMinutes.value;
  if (minutes <= 0) return '—';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
});

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    done.value = null;
    submitError.value = null;
    showSummary.value = false;
    values.notes = initialValues.notes;
    values.startsAt = props.initialStartsAt
      ? toBogotaInputValue(props.initialStartsAt)
      : initialValues.startsAt;
    values.endsAt = props.initialEndsAt
      ? toBogotaInputValue(props.initialEndsAt)
      : initialValues.endsAt;
    for (const key of Object.keys(errors) as (keyof SpaceFormValues)[]) delete errors[key];
  },
);

function onClose(): void {
  if (submitting.value) return;
  emit('update:open', false);
}

async function onSubmit(): Promise<void> {
  const spaceId = props.spaceId;
  if (spaceId === '') return;

  const ok = await submit(async (v) => {
    const startsAt = fromBogotaInputValue(v.startsAt);
    const endsAt = fromBogotaInputValue(v.endsAt);
    if (startsAt === '' || endsAt === '') {
      throw new ApiFormError('Indica una fecha y hora válidas', {
        startsAt: ['Indica una fecha y hora válidas'],
      });
    }
    // El orden lo comprueba también Zod en el servidor (§14.1).
    if (new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      throw new ApiFormError('La hora de fin debe ser posterior a la de inicio', {
        endsAt: ['La hora de fin debe ser posterior a la de inicio'],
      });
    }

    const result = await api.request<PortalSpaceBookingResultDto>(
      '/api/portal/bookings/space',
      {
        method: 'POST',
        body: JSON.stringify({
          spaceId,
          startsAt,
          endsAt,
          notes: v.notes.trim() === '' ? null : v.notes.trim(),
        }),
      },
    );

    done.value = result;
  });
  if (!ok) return;
}
</script>

<template>
  <AppDialog
    :open="open"
    :title="`Reservar ${spaceName}`"
    description="Elige el horario en hora de Bogotá. La reserva queda pendiente hasta que el equipo confirme el pago y la disponibilidad."
    size="lg"
    :dismissible="!submitting"
    @update:open="onClose"
  >
    <!-- Éxito (§13.6). -->
    <div v-if="done" class="done" role="status">
      <p class="done__title">Solicitud de reserva enviada</p>
      <p class="done__note">
        Registramos tu reserva por {{ formatCop(done.paymentAmountCop) }}. El equipo confirmará
        el pago y la disponibilidad del espacio.
      </p>
      <button type="button" class="btn btn--primary" @click="onClose">Entendido</button>
    </div>

    <form v-else class="space-form" novalidate @submit.prevent="onSubmit">
      <p v-if="showSummary && submitError" class="form-summary" role="alert">
        {{ submitError }}
      </p>

      <FormField
        label="Inicio"
        required
        :error="errors.startsAt"
        v-slot="{ id, describedBy, invalid }"
      >
        <input
          :id="id"
          v-model="values.startsAt"
          class="control"
          type="datetime-local"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @blur="onBlur('startsAt')"
          @input="onInput('startsAt')"
        />
      </FormField>

      <FormField label="Fin" required :error="errors.endsAt" v-slot="{ id, describedBy, invalid }">
        <input
          :id="id"
          v-model="values.endsAt"
          class="control"
          type="datetime-local"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @blur="onBlur('endsAt')"
          @input="onInput('endsAt')"
        />
      </FormField>

      <FormField
        class="field--wide"
        label="Notas"
        hint="Qué vas a hacer, cuántas personas van o cualquier detalle logístico. Máximo 2000 caracteres."
        :error="errors.notes"
        v-slot="{ id, describedBy, invalid }"
      >
        <textarea
          :id="id"
          v-model="values.notes"
          class="control control--area"
          rows="3"
          maxlength="2000"
          :aria-describedby="describedBy"
          :aria-invalid="invalid || undefined"
          @blur="onBlur('notes')"
          @input="onInput('notes')"
        />
      </FormField>

      <dl class="estimate">
        <div class="estimate__row">
          <dt>
            <Clock :size="14" />
            Duración
          </dt>
          <dd>{{ durationLabel }}</dd>
        </div>
        <div class="estimate__row">
          <dt>Estimación</dt>
          <dd>{{ formatCop(estimateCop) }}</dd>
        </div>
      </dl>
    </form>

    <template #footer>
      <template v-if="done">
        <button type="button" class="btn btn--ghost" @click="onClose">Cerrar</button>
      </template>
      <template v-else>
        <button type="button" class="btn btn--ghost" :disabled="submitting" @click="onClose">
          Cancelar
        </button>
        <button
          type="button"
          class="btn btn--primary"
          :aria-busy="submitting || undefined"
          :disabled="submitting || durationMinutes === 0"
          @click="onSubmit"
        >
          <CalendarPlus v-if="!submitting" :size="16" />
          <Check v-else :size="16" />
          {{ submitting ? 'Enviando…' : 'Solicitar reserva' }}
        </button>
      </template>
    </template>
  </AppDialog>
</template>

<style scoped>
.space-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
  gap: 1rem;
}

.space-form > .form-summary,
.space-form > .field--wide,
.space-form > .estimate {
  grid-column: 1 / -1;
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

/* ---------------------------- Estimación --------------------------- */

.estimate {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 1.5rem;
  margin: 0;
  padding: 0.875rem 1rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.estimate__row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.estimate dt {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.estimate dd {
  margin: 0;
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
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

.btn--ghost {
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
}

.btn--ghost:hover:not(:disabled) {
  background: var(--color-bg-hover);
}
</style>
