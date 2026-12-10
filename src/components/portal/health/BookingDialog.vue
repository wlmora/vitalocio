<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { SERVICE_KIND_LABELS, formatCop } from '../../../lib/admin-contract';
import { ApiFormError } from '../../../lib/api-contract';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { useForm } from '../../../lib/composables/useForm';
import { formatBogotaDateOnly, formatBogotaDateTime, formatBogotaTime } from '../../../lib/datetime';
import type {
  PortalFamilyMemberDto,
  PortalPlanOptionDto,
  PortalServiceAvailabilityDto,
  PortalServiceBookingResultDto,
  PortalSessionAvailabilityDto,
} from '../../../lib/portal-contract';
import AppDialog from '../../admin/shared/AppDialog.vue';
import FormField from '../../admin/shared/FormField.vue';
import { CalendarPlus, Check, Clock, MapPin } from '../../admin/shared/svg';

/**
 * Reservar una sesión del explorador (spec 03 §12.4.5, §13.5).
 *
 * - Selector de beneficiario: yo o un pupilo con `can_book` (los suspendidos
 *   se excluyen; la RPC además exige `can_book_for` → `not_guardian`).
 * - Selector opcional de plan desde `portal_plan_options`: por defecto
 *   “automático”, que es lo que hace la base si no se envía
 *   `userPlanMemberId` (§10.3: vence antes, luego inicio más antiguo).
 * - Las opciones se recargan al cambiar de beneficiario; el `serviceId` de
 *   la sesión filtra las que aplican a este servicio (§9.3).
 * - Tras el éxito muestra el resultado (plan, saldo restante o importe COP)
 *   y recarga para re-SSR las próximas citas.
 */

const props = defineProps<{
  open: boolean;
  session: PortalSessionAvailabilityDto | null;
  family: PortalFamilyMemberDto[];
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
}>();

const api = useApi();

type BookingFormValues = {
  beneficiary: string;
  plan: string;
};

const initialValues: BookingFormValues = { beneficiary: '', plan: '' };

const { values, submitting, submitError, showSummary, submit } =
  useForm<BookingFormValues>(initialValues);

/** Opciones de plan del beneficiario para la sesión seleccionada. */
const planOptions = ref<PortalPlanOptionDto[]>([]);
const plansLoading = ref(false);
const plansError = ref(false);

/** Éxito: resultado de `user_book_service_session` antes de re-SSR. */
const done = ref<PortalServiceBookingResultDto | null>(null);

/** Testigo de carrera: evita que una respuesta vieja pise la actual. */
let optionsToken = 0;

/** Último beneficiario ya cargado; `null` fuerza la primera carga. */
let loadedBeneficiary: string | null = null;

const beneficiaryOptions = computed(() => [
  { value: '', label: 'Para mí' },
  ...props.family
    .filter(
      (entry) =>
        entry.direction === 'dependent' && entry.canBook && entry.accountStatus !== 'suspended',
    )
    .map((entry) => ({ value: entry.profileId, label: entry.name })),
]);

const hasCapacity = computed(() => {
  const session = props.session;
  if (!session) return false;
  return session.remaining === null || session.remaining > 0;
});

const cupoLabel = computed(() => {
  const session = props.session;
  if (!session) return '—';
  if (session.capacity === null || session.remaining === null) return 'Cupo disponible';
  if (session.remaining <= 0) return 'Sin cupo';
  return `Quedan ${session.remaining} de ${session.capacity} cupos`;
});

const selectedPlan = computed(() =>
  planOptions.value.find((option) => option.userPlanMemberId === values.plan) ?? null,
);

/** La base aplica el primer plan ordenado (§9.3): es el que verá el usuario. */
const planPreviewLabel = computed(() => {
  if (selectedPlan.value) return selectedPlan.value.planName;
  const first = planOptions.value[0];
  if (first) return `Automático: ${first.planName}`;
  return 'Sin plan aplicable';
});

const expectedStateLabel = computed(() => {
  if (selectedPlan.value) return 'Confirmada con el plan seleccionado';
  if (planOptions.value.length > 0) {
    return 'Se confirma al enviar; si el servicio tiene costo y tienes saldo, se cubrirá automáticamente';
  }
  return 'Se registra al enviar; si el servicio tiene costo, quedará pendiente de pago';
});

const sessionKindLabel = computed(() =>
  props.session ? SERVICE_KIND_LABELS[props.session.serviceKind] : '',
);

async function loadPlanOptions(): Promise<void> {
  const session = props.session;
  if (!session) return;

  const token = ++optionsToken;
  const params = new URLSearchParams({
    from: session.startsAt,
    to: session.endsAt,
    serviceId: session.serviceId,
  });
  if (values.beneficiary !== '') params.set('beneficiaryProfileId', values.beneficiary);

  plansLoading.value = true;
  plansError.value = false;
  try {
    const result = await api.request<PortalServiceAvailabilityDto>(
      `/api/portal/availability/service-sessions?${params.toString()}`,
    );
    if (token !== optionsToken) return;
    planOptions.value = result.planOptions;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'aborted') return;
    if (token !== optionsToken) return;
    // Sin opciones el usuario igual puede reservar: la base aplica el plan
    // automático o registra la reserva pendiente de pago.
    planOptions.value = [];
    plansError.value = true;
  } finally {
    if (token === optionsToken) plansLoading.value = false;
  }
}

/** Carga las opciones solo si el beneficiario cambió desde la última vez. */
function syncPlanOptions(): void {
  if (values.beneficiary === loadedBeneficiary) return;
  loadedBeneficiary = values.beneficiary;
  void loadPlanOptions();
}

watch(
  () => props.open,
  (open) => {
    if (!open) {
      optionsToken += 1;
      loadedBeneficiary = null;
      return;
    }
    done.value = null;
    submitError.value = null;
    showSummary.value = false;
    planOptions.value = [];
    plansError.value = false;
    values.beneficiary = initialValues.beneficiary;
    values.plan = initialValues.plan;
    loadedBeneficiary = null;
    syncPlanOptions();
  },
);

watch(
  () => values.beneficiary,
  () => {
    if (!props.open || !props.session) return;
    values.plan = initialValues.plan;
    syncPlanOptions();
  },
);

function onClose(): void {
  if (submitting.value) return;
  emit('update:open', false);
}

async function onSubmit(): Promise<void> {
  const session = props.session;
  if (!session) return;

  const ok = await submit(async (v) => {
    if (v.plan !== '' && planOptions.value.length === 0) {
      throw new ApiFormError('Selecciona un plan disponible o déjalo en automático');
    }

    const result = await api.request<PortalServiceBookingResultDto>(
      '/api/portal/bookings/service-session',
      {
        method: 'POST',
        body: JSON.stringify({
          serviceSessionId: session.serviceSessionId,
          beneficiaryProfileId: v.beneficiary === '' ? null : v.beneficiary,
          userPlanMemberId: v.plan === '' ? null : v.plan,
        }),
      },
    );

    done.value = result;
  });
  if (!ok) return;
}

const doneNote = computed(() => {
  const result = done.value;
  if (!result) return '';
  if (result.coveredByPlan) {
    const remaining =
      result.planSessionsRemaining === null
        ? ''
        : `. Quedan ${result.planSessionsRemaining} sesiones`;
    return `Se descontó una sesión de ${result.planName ?? 'tu plan'}${remaining}.`;
  }
  if (result.paymentStatus === 'waived') {
    return 'Este servicio no tiene costo: la reserva quedó confirmada.';
  }
  return `Pendiente de pago: ${formatCop(result.paymentAmountCop)}. El equipo te contactará para confirmarla.`;
});

function reload(): void {
  window.location.reload();
}
</script>

<template>
  <AppDialog
    :open="open"
    title="Reservar sesión"
    size="lg"
    :dismissible="!submitting"
    @update:open="onClose"
  >
    <!-- Éxito (§13.5): el listado se re-SSR al continuar. -->
    <div v-if="done" class="done" role="status">
      <p class="done__title">
        {{ done.status === 'confirmed' ? 'Reserva confirmada' : 'Reserva registrada' }}
      </p>
      <p class="done__note">{{ doneNote }}</p>
      <button type="button" class="btn btn--primary" @click="reload">Ver mis citas</button>
    </div>

    <div v-else-if="session" class="booking">
      <p class="form-summary" role="alert" :hidden="!(showSummary && submitError)">
        {{ submitError }}
      </p>

      <p v-if="plansError" class="form-summary" role="status">
        No pudimos cargar tus planes; se aplicará el plan automático al reservar.
      </p>

      <!-- Resumen (§12.4.5) -->
      <dl class="summary">
        <div class="summary__row">
          <dt>Servicio</dt>
          <dd>{{ session.serviceTitle }} · {{ sessionKindLabel }}</dd>
        </div>
        <div class="summary__row">
          <dt>Fecha</dt>
          <dd>
            <Clock :size="14" />
            {{ formatBogotaDateTime(session.startsAt) }} – {{ formatBogotaTime(session.endsAt) }}
          </dd>
        </div>
        <div class="summary__row">
          <dt>Espacio</dt>
          <dd>
            <MapPin :size="14" />
            {{ session.spaceName ?? 'Por confirmar' }}
          </dd>
        </div>
        <div class="summary__row">
          <dt>Cupo</dt>
          <dd>{{ cupoLabel }}</dd>
        </div>
        <div class="summary__row">
          <dt>Plan</dt>
          <dd>{{ plansLoading ? 'Cargando planes…' : planPreviewLabel }}</dd>
        </div>
        <div class="summary__row">
          <dt>Estado esperado</dt>
          <dd>{{ expectedStateLabel }}</dd>
        </div>
      </dl>

      <form class="form" novalidate @submit.prevent="onSubmit">
        <FormField label="Reservar para" v-slot="{ id }">
          <select :id="id" v-model="values.beneficiary" class="control">
            <option v-for="option in beneficiaryOptions" :key="option.value" :value="option.value">
              {{ option.label }}
            </option>
          </select>
        </FormField>

        <FormField
          label="Plan"
          hint="Por defecto se aplica automáticamente el plan vigente con saldo."
          v-slot="{ id }"
        >
          <select
            :id="id"
            v-model="values.plan"
            class="control"
            :disabled="plansLoading || planOptions.length === 0"
          >
            <option value="">
              {{
                planOptions.length === 0
                  ? 'Sin plan disponible'
                  : 'Automático (recomendado)'
              }}
            </option>
            <option v-for="option in planOptions" :key="option.userPlanMemberId" :value="option.userPlanMemberId">
              {{ option.planName }} · {{ option.sessionsRemaining }} disponibles · vence
              {{ formatBogotaDateOnly(option.expiresOn) }}
            </option>
          </select>
        </FormField>
      </form>
    </div>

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
          :disabled="submitting || !hasCapacity"
          @click="onSubmit"
        >
          <CalendarPlus v-if="!submitting" :size="16" />
          <Check v-else :size="16" />
          {{ submitting ? 'Reservando…' : hasCapacity ? 'Confirmar reserva' : 'Sin cupo' }}
        </button>
      </template>
    </template>
  </AppDialog>
</template>

<style scoped>
.booking {
  display: grid;
  gap: 1rem;
}

.form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
  gap: 1rem;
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

.control:disabled {
  opacity: 0.6;
  cursor: default;
}

/* ------------------------------ Resumen ----------------------------- */

.summary {
  display: grid;
  gap: 0.5rem;
  margin: 0;
  padding: 0.875rem 1rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.summary__row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem 1rem;
}

.summary dt {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.summary dd {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  margin: 0;
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
  text-align: end;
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
