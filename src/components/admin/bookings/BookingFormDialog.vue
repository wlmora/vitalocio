<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  BUSY_SOURCE_LABELS,
  PAYMENT_STATUS_LABELS,
  USER_CATEGORY_LABELS,
} from '../../../lib/admin-contract';
import type {
  AgendaListDto,
  AvailabilityDto,
  BookingDto,
  NameOption,
  PaymentStatus,
  PlanAssignmentListDto,
  RelationDto,
  UserListDto,
  UserProfileDto,
  UserRelationsDto,
} from '../../../lib/admin-contract';
import { ApiFormError } from '../../../lib/api-contract';
import { useApi } from '../../../lib/composables/useApi';
import { useForm } from '../../../lib/composables/useForm';
import { formatBogotaDateOnly, formatBogotaDateTime } from '../../../lib/datetime';
import AppDialog from '../shared/AppDialog.vue';
import CurrencyInput from '../shared/CurrencyInput.vue';
import DateTimeField from '../shared/DateTimeField.vue';
import FormField from '../shared/FormField.vue';

/**
 * Alta y reprogramación de reservas (spec 02 §12.7, §13.9, 1B.9).
 *
 * - `mode="create"`: dos modalidades — sesión de servicio o reserva
 *   directa de espacio — con búsqueda de beneficiario (miembros y
 *   terceros/invitados), sus acudientes (`GET …/users/[id]/relations`)
 *   y los paquetes elegibles con saldo (`GET …/plan-assignments?memberId=`).
 * - `mode="reschedule"`: solo reservas de espacio; reprogramar una sesión
 *   se hace desde la ficha de la sesión (§12.7).
 * - El solape de espacio se avisa con `GET /api/admin/availability` antes
 *   de enviar; la decisión final la toma la base (§6.7).
 *
 * Los campos son strings (`useForm`); las fechas y el dinero viajan en
 * refs que se convierten al enviar (`datetime.ts`, enteros COP).
 */

const props = withDefaults(
  defineProps<{
    open: boolean;
    mode: 'create' | 'reschedule';
    /** Reserva en curso; solo se usa en `reschedule`. */
    booking?: BookingDto | null;
    /** Espacios `available` para el alquiler directo. */
    spaceOptions: NameOption[];
  }>(),
  {
    booking: null,
  },
);

const emit = defineEmits<{
  'update:open': [value: boolean];
  /** La reserva quedó creada o reprogramada: el padre refresca su lista. */
  saved: [booking: BookingDto];
}>();

const searchApi = useApi(); // Buscador de beneficiario (debounce 250 ms).
const metaApi = useApi(); // Acudientes, paquetes y sesiones (secuenciales).
const availabilityApi = useApi(); // Consulta de solapes del espacio.
const mutationApi = useApi(); // POST/PATCH de la reserva.

/* ------------------------------ Formulario ------------------------------ */

/** Campos de texto del formulario (`useForm` vive de strings). */
type BookingFormValues = {
  bookingType: string;
  beneficiaryLabel: string;
  serviceSessionId: string;
  spaceId: string;
  startsAt: string;
  endsAt: string;
  paymentStatus: string;
  planLinkId: string;
  amountCop: string;
  notes: string;
};

/**
 * Espejo tipado de los valores: las reglas de campo lo leen para decidir
 * cruzadas (tipo ↔ destino ↔ pago). Se declar antes que `useForm` para
 * no crear un ciclo de inferencia con `values` y se reasigna al terminar,
 * de modo que las reglas apuntan al objeto reactivo vivo.
 */
let formValues: BookingFormValues = {
  bookingType: 'service_session',
  beneficiaryLabel: '',
  serviceSessionId: '',
  spaceId: '',
  startsAt: '',
  endsAt: '',
  paymentStatus: 'unpaid',
  planLinkId: '',
  amountCop: '',
  notes: '',
};

const {
  values,
  errors,
  submitting: saving,
  submitError,
  showSummary,
  onBlur,
  onInput,
  submit,
} = useForm<BookingFormValues>(
  formValues,
  {
    rules: {
      beneficiaryLabel: (v) =>
        props.mode !== 'create' || labelToProfile.value.has(v.trim())
          ? null
          : 'Selecciona un beneficiario de la lista',
      serviceSessionId: (v) =>
        props.mode !== 'create' || formValues.bookingType !== 'service_session' || v !== ''
          ? null
          : 'Selecciona la sesión',
      spaceId: (v) =>
        props.mode !== 'create' || formValues.bookingType !== 'space' || v !== ''
          ? null
          : 'Selecciona el espacio',
      startsAt: (v) => (needsRange() && v === '' ? 'Indica la fecha y hora de inicio' : null),
      endsAt: (v) => {
        if (!needsRange()) return null;
        if (v === '') return 'Indica la fecha y hora de fin';
        const start = formValues.startsAt;
        if (start === '') return null; // Lo cubre `startsAt`.
        const startTime = new Date(start).getTime();
        const endTime = new Date(v).getTime();
        if (Number.isFinite(startTime) && Number.isFinite(endTime) && endTime <= startTime) {
          return 'La hora de fin debe ser posterior al inicio';
        }
        return null;
      },
      planLinkId: (v) =>
        formValues.paymentStatus !== 'covered_by_plan' || v !== ''
          ? null
          : 'Selecciona el paquete que cubre la reserva',
      amountCop: (v) => {
        const t = v.trim();
        if (t === '') return null;
        return /^\d+$/.test(t) && Number(t) <= 1_000_000_000
          ? null
          : 'Valor en pesos enteros';
      },
      notes: (v) => (v.trim().length <= 2000 ? null : 'Máximo 2000 caracteres'),
    },
  },
);

// Las reglas anteriores leen `formValues`: ahora apuntan a los valores vivos.
formValues = values;

const amount = ref<number | null>(null);
const startsAt = ref<string | null>(null);
const endsAt = ref<string | null>(null);

/** ¿Este modo/destino pide franja horaria? (espacio o reprogramación). */
function needsRange(): boolean {
  return props.mode === 'reschedule' || formValues.bookingType === 'space';
}

watch(amount, (value) => {
  values.amountCop = value === null ? '' : String(value);
});
watch(startsAt, (value) => {
  values.startsAt = value ?? '';
});
watch(endsAt, (value) => {
  values.endsAt = value ?? '';
});

const paymentOptions = (Object.keys(PAYMENT_STATUS_LABELS) as PaymentStatus[])
  .filter(
    (key) => key === 'unpaid' || key === 'paid' || key === 'covered_by_plan' || key === 'waived',
  )
  .map((key) => ({ key, label: PAYMENT_STATUS_LABELS[key] }));

const typeOptions = [
  { key: 'service_session', label: 'Sesión de servicio' },
  { key: 'space', label: 'Reserva de espacio' },
];

/* --------------------------- Beneficiario ------------------------------ */

const beneficiaryResults = ref<UserProfileDto[]>([]);
/**
 * Perfiles ya vistos: elegir una opción escribe la etiqueta completa
 * ("Nombre — correo"), que el servidor no matchea con `ilike`. Sin esta
 * caché, la búsqueda posterior devolvería `[]` y borraría la selección.
 */
const beneficiarySeen = ref<UserProfileDto[]>([]);
const relations = ref<RelationDto[]>([]);
let searchTimer: ReturnType<typeof setTimeout> | null = null;
let availabilityTimer: ReturnType<typeof setTimeout> | null = null;

function labelOf(profile: UserProfileDto): string {
  return `${profile.firstName} ${profile.lastName} — ${profile.email ?? 'sin correo'}`;
}

/** Une por `id`: lo ya conocido nunca se pierde por una búsqueda vacía. */
function mergeProfiles(known: UserProfileDto[], items: UserProfileDto[]): UserProfileDto[] {
  const ids = new Set(known.map((item) => item.id));
  const fresh = items.filter((item) => !ids.has(item.id));
  return fresh.length > 0 ? [...known, ...fresh] : known;
}

const labelToProfile = computed(() => {
  const map = new Map<string, UserProfileDto>();
  for (const item of beneficiarySeen.value) map.set(labelOf(item), item);
  for (const item of beneficiaryResults.value) map.set(labelOf(item), item);
  return map;
});

const beneficiary = computed(
  () => labelToProfile.value.get(values.beneficiaryLabel.trim()) ?? null,
);

/** Acudientes del beneficiario elegido (§6.4): quién puede reservar por él. */
const guardians = computed(() => relations.value);

async function searchBeneficiary(term: string): Promise<void> {
  try {
    const data = await searchApi.request<UserListDto>(
      `/api/admin/users?q=${encodeURIComponent(term)}&perPage=8`,
    );
    beneficiaryResults.value = data.items;
    beneficiarySeen.value = mergeProfiles(beneficiarySeen.value, data.items);
  } catch {
    // El picker no bloquea el formulario: se conservan los últimos resultados.
  }
}

watch(
  () => values.beneficiaryLabel,
  (value) => {
    if (searchTimer !== null) clearTimeout(searchTimer);
    const trimmed = value.trim();
    // Etiqueta exacta ya resuelta (datalist o texto completo): no buscar,
    // porque la consulta con la etiqueta completa no encontraría nada.
    if (trimmed !== '' && labelToProfile.value.has(trimmed)) return;
    if (trimmed.length < 2) return;
    searchTimer = setTimeout(() => void searchBeneficiary(trimmed), 250);
  },
);

/* ------------------- Paquetes elegibles del beneficiario ---------------- */

interface PlanLinkOption {
  /** `user_plan_members.id`: la columna que referencia `bookings`. */
  id: string;
  label: string;
}

const planLinks = ref<PlanLinkOption[]>([]);

const planLinkHint = computed(() => {
  if (values.paymentStatus === 'covered_by_plan') return null;
  if (planLinks.value.length === 0) {
    return beneficiary.value
      ? 'Este beneficiario no tiene paquetes con saldo disponible.'
      : null;
  }
  return `${planLinks.value.length} paquete(s) con saldo disponible para este beneficiario.`;
});

async function loadPlanLinks(profileId: string): Promise<void> {
  try {
    const data = await metaApi.request<PlanAssignmentListDto>(
      `/api/admin/plan-assignments?memberId=${encodeURIComponent(profileId)}&perPage=25`,
    );
    const options: PlanLinkOption[] = [];
    for (const assignment of data.items) {
      const link = assignment.members.find((member) => member.profileId === profileId);
      if (!link) continue;
      options.push({
        id: link.id,
        label: `${assignment.planName} · ${assignment.sessionsRemaining} de ${assignment.sessionsIncluded} disponibles · vence ${formatBogotaDateOnly(assignment.expiresOn)}`,
      });
    }
    planLinks.value = options;
  } catch {
    // Sin paquetes visibles el formulario sigue siendo usable: el pago
    // queda en `unpaid` y el servidor valida si se pide `covered_by_plan`.
    planLinks.value = [];
  }
}

async function loadRelations(profileId: string): Promise<void> {
  try {
    const data = await metaApi.request<UserRelationsDto>(
      `/api/admin/users/${encodeURIComponent(profileId)}/relations`,
    );
    relations.value = data.asMember;
  } catch {
    relations.value = [];
  }
}

watch(beneficiary, (current, previous) => {
  if (current?.id === previous?.id) return;
  relations.value = [];
  planLinks.value = [];
  values.planLinkId = '';
  if (current) {
    void loadRelations(current.id);
    void loadPlanLinks(current.id);
  }
});

/* ------------------------------ Destinos -------------------------------- */

interface SessionOption {
  id: string;
  label: string;
}

const sessionOptions = ref<SessionOption[]>([]);
const sessionsLoading = ref(false);

/** Sesiones `scheduled` de los próximos 60 días desde `v_agenda` (§8.2). */
async function loadSessions(): Promise<void> {
  sessionsLoading.value = true;
  try {
    const from = new Date().toISOString();
    const to = new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString();
    const data = await metaApi.request<AgendaListDto>(
      `/api/admin/agenda?view=list&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    );
    const options: SessionOption[] = [];
    for (const item of data.items) {
      if (item.itemType !== 'service_session' || item.status !== 'scheduled') continue;
      options.push({
        id: item.serviceSessionId ?? item.itemId,
        label: `${item.title} · ${formatBogotaDateTime(item.startsAt)}${item.spaceName ? ` · ${item.spaceName}` : ''}`,
      });
    }
    sessionOptions.value = options;
  } catch {
    sessionOptions.value = [];
  } finally {
    sessionsLoading.value = false;
  }
}

/* ---------------------------- Disponibilidad ---------------------------- */

const conflicts = ref<string[]>([]);

async function checkAvailability(): Promise<void> {
  const spaceId = props.mode === 'reschedule' ? (props.booking?.spaceId ?? null) : values.spaceId;
  const from = startsAt.value;
  const to = endsAt.value;
  conflicts.value = [];
  if (!spaceId || !from || !to) return;
  if (new Date(to).getTime() <= new Date(from).getTime()) return;

  try {
    const data = await availabilityApi.request<AvailabilityDto>(
      `/api/admin/availability?spaceId=${encodeURIComponent(spaceId)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    );
    conflicts.value = data.busy
      // En reprogramación la reserva ocupa su propia franja: no es un conflicto.
      .filter((slot) => !(props.mode === 'reschedule' && slot.id === props.booking?.id))
      .map(
        (slot) =>
          `${formatBogotaDateTime(slot.startsAt)} – ${formatBogotaDateTime(slot.endsAt)} · ${BUSY_SOURCE_LABELS[slot.source]}`,
      );
  } catch {
    // Sin disponibilidad no se bloquea el envío: el solape lo decide la base.
    conflicts.value = [];
  }
}

function scheduleAvailabilityCheck(): void {
  if (availabilityTimer !== null) clearTimeout(availabilityTimer);
  availabilityTimer = setTimeout(() => void checkAvailability(), 250);
}

watch(
  () =>
    [
      props.mode === 'reschedule' ? (props.booking?.spaceId ?? '') : values.spaceId,
      startsAt.value,
      endsAt.value,
    ].join('|'),
  scheduleAvailabilityCheck,
);

/* ------------------------------- Abrir/Cerrar --------------------------- */

function clearFieldErrors(): void {
  for (const key of Object.keys(errors)) delete errors[key as keyof typeof errors];
}

function resetForm(): void {
  values.bookingType = 'service_session';
  values.beneficiaryLabel = '';
  values.serviceSessionId = '';
  values.spaceId = '';
  values.paymentStatus = 'unpaid';
  values.planLinkId = '';
  values.notes = '';
  values.startsAt = '';
  values.endsAt = '';
  values.amountCop = '';
  amount.value = null;
  startsAt.value = null;
  endsAt.value = null;
  beneficiaryResults.value = [];
  relations.value = [];
  planLinks.value = [];
  sessionOptions.value = [];
  sessionsLoading.value = false;
  conflicts.value = [];
  submitError.value = null;
  showSummary.value = false;
  clearFieldErrors();
}

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    resetForm();
    if (props.mode === 'reschedule' && props.booking) {
      startsAt.value = props.booking.startsAt;
      endsAt.value = props.booking.endsAt;
      values.spaceId = props.booking.spaceId ?? '';
      void checkAvailability();
    } else {
      void loadSessions();
    }
  },
);

function onClose(): void {
  if (saving.value) return;
  emit('update:open', false);
}

function onTypeChange(): void {
  values.serviceSessionId = '';
  values.spaceId = '';
  values.planLinkId = '';
  startsAt.value = null;
  endsAt.value = null;
  conflicts.value = [];
}

const description = computed(() =>
  props.mode === 'create'
    ? 'Inscribe a un beneficiario directo o en nombre de un tercero; el aforo y el saldo del paquete se validan al guardar.'
    : 'Cambia la franja de una reserva de espacio. Reprogramar una sesión se hace desde la ficha de la sesión.',
);

/* -------------------------------- Guardar ------------------------------- */

async function createBooking(v: typeof values): Promise<BookingDto> {
  const profile = beneficiary.value;
  if (!profile) {
    throw new ApiFormError('Selecciona un beneficiario de la lista', {
      beneficiaryLabel: ['Selecciona un beneficiario de la lista'],
    });
  }

  const body: Record<string, unknown> = {
    bookingType: v.bookingType,
    beneficiaryProfileId: profile.id,
    paymentStatus: v.paymentStatus,
    notes: v.notes.trim() === '' ? null : v.notes.trim(),
  };

  if (v.bookingType === 'service_session') {
    body.serviceSessionId = v.serviceSessionId;
  } else {
    body.spaceId = v.spaceId;
    body.startsAt = startsAt.value;
    body.endsAt = endsAt.value;
  }

  if (v.paymentStatus === 'covered_by_plan') {
    body.userPlanMemberId = v.planLinkId;
  } else if (amount.value !== null) {
    body.paymentAmountCop = amount.value;
  }

  return mutationApi.request<BookingDto>('/api/admin/bookings', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

async function rescheduleBooking(): Promise<BookingDto> {
  const booking = props.booking;
  if (!booking) {
    throw new ApiFormError('Reserva no encontrada', {});
  }
  return mutationApi.request<BookingDto>(`/api/admin/bookings/${booking.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ startsAt: startsAt.value, endsAt: endsAt.value }),
  });
}

async function onSubmit(): Promise<void> {
  const ok = await submit(async (v) => {
    const saved =
      props.mode === 'reschedule' ? await rescheduleBooking() : await createBooking(v);
    emit('saved', saved);
    emit('update:open', false);
  });
  if (!ok) return;
}
</script>

<template>
  <AppDialog
    :open="open"
    :title="mode === 'create' ? 'Nueva reserva' : 'Reprogramar reserva'"
    :description="description"
    size="lg"
    :dismissible="!saving"
    @update:open="onClose"
  >
    <form class="form-grid" novalidate @submit.prevent="onSubmit">
      <p v-if="showSummary && submitError" class="form-summary" role="alert">
        {{ submitError }}
      </p>

      <template v-if="mode === 'create'">
        <FormField label="Tipo de reserva" required v-slot="{ id }">
          <select :id="id" v-model="values.bookingType" class="control" @change="onTypeChange">
            <option v-for="opt in typeOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <FormField
          label="Beneficiario"
          hint="Busca por nombre o correo: miembros y terceros/invitados."
          required
          :error="errors.beneficiaryLabel"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="values.beneficiaryLabel"
            class="control"
            type="search"
            list="booking-beneficiary-picker"
            placeholder="Nombre o correo"
            autocomplete="off"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            @blur="onBlur('beneficiaryLabel')"
            @input="onInput('beneficiaryLabel')"
          />
          <datalist id="booking-beneficiary-picker">
            <option v-for="item in beneficiaryResults" :key="item.id" :value="labelOf(item)" />
          </datalist>
        </FormField>

        <div v-if="beneficiary" class="picked">
          <p class="picked__line">
            <strong>{{ beneficiary.firstName }} {{ beneficiary.lastName }}</strong>
            <span class="picked__meta">
              {{ beneficiary.categories.map((c) => USER_CATEGORY_LABELS[c]).join(' · ') }}
            </span>
          </p>
          <p class="picked__note">
            <template v-if="guardians.length > 0">
              Acudiente(s):
              <span v-for="relation in guardians" :key="relation.id" class="picked__guardian">
                {{ relation.guardianName }} ({{ relation.canBook ? 'puede reservar' : 'solo pagador' }})
              </span>
            </template>
            <template v-else>Sin acudientes registrados.</template>
          </p>
        </div>

        <FormField
          v-if="values.bookingType === 'service_session'"
          label="Sesión"
          required
          :error="errors.serviceSessionId"
          v-slot="{ id, describedBy, invalid }"
        >
          <select
            :id="id"
            v-model="values.serviceSessionId"
            class="control"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            @blur="onBlur('serviceSessionId')"
            @change="onInput('serviceSessionId')"
          >
            <option value="">
              {{ sessionsLoading ? 'Cargando sesiones…' : 'Selecciona una sesión' }}
            </option>
            <option v-for="opt in sessionOptions" :key="opt.id" :value="opt.id">
              {{ opt.label }}
            </option>
          </select>
          <p v-if="!sessionsLoading && sessionOptions.length === 0" class="field-note">
            No hay sesiones programadas en los próximos 60 días.
          </p>
        </FormField>

        <template v-else>
          <FormField
            label="Espacio"
            required
            :error="errors.spaceId"
            v-slot="{ id, describedBy, invalid }"
          >
            <select
              :id="id"
              v-model="values.spaceId"
              class="control"
              :aria-describedby="describedBy"
              :aria-invalid="invalid || undefined"
              @blur="onBlur('spaceId')"
              @change="onInput('spaceId')"
            >
              <option value="">Selecciona un espacio</option>
              <option v-for="opt in spaceOptions" :key="opt.id" :value="opt.id">
                {{ opt.name }}
              </option>
            </select>
          </FormField>

          <div class="pair">
            <DateTimeField
              v-model="startsAt"
              label="Inicio"
              required
              :error="errors.startsAt"
            />
            <DateTimeField v-model="endsAt" label="Fin" required :error="errors.endsAt" />
          </div>

          <p v-if="conflicts.length > 0" class="conflict" role="status">
            Ese horario ya tiene ocupación:
            <span v-for="line in conflicts" :key="line" class="conflict__item">{{ line }}</span>
          </p>
        </template>
      </template>

      <template v-else>
        <p class="current">
          <strong>{{ booking?.beneficiaryName }}</strong>
          <span class="current__meta">
            {{ booking?.spaceName }} ·
            {{ booking?.startsAt ? formatBogotaDateTime(booking.startsAt) : '—' }} –
            {{ booking?.endsAt ? formatBogotaDateTime(booking.endsAt) : '—' }}
            <template v-if="(booking?.rescheduleCount ?? 0) > 0">
              · {{ booking?.rescheduleCount }} reprogramación(es)
            </template>
          </span>
        </p>

        <div class="pair">
          <DateTimeField v-model="startsAt" label="Nuevo inicio" required :error="errors.startsAt" />
          <DateTimeField v-model="endsAt" label="Nuevo fin" required :error="errors.endsAt" />
        </div>

        <p v-if="conflicts.length > 0" class="conflict" role="status">
          Ese horario ya tiene ocupación:
          <span v-for="line in conflicts" :key="line" class="conflict__item">{{ line }}</span>
        </p>
      </template>

      <template v-if="mode === 'create'">
        <FormField label="Pago" v-slot="{ id }">
          <select :id="id" v-model="values.paymentStatus" class="control">
            <option v-for="opt in paymentOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <FormField
          v-if="values.paymentStatus === 'covered_by_plan'"
          label="Paquete"
          required
          :error="errors.planLinkId"
          v-slot="{ id, describedBy, invalid }"
        >
          <select
            :id="id"
            v-model="values.planLinkId"
            class="control"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            @blur="onBlur('planLinkId')"
            @change="onInput('planLinkId')"
          >
            <option value="">Selecciona un paquete</option>
            <option v-for="opt in planLinks" :key="opt.id" :value="opt.id">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <p v-else-if="planLinkHint" class="field-note field-note--wide">
          {{ planLinkHint }}
        </p>

        <CurrencyInput
          v-if="values.paymentStatus !== 'covered_by_plan'"
          v-model="amount"
          label="Valor (COP)"
          hint="Opcional: lo que ya se cobró o se va a cobrar."
          :error="errors.amountCop"
        />
      </template>

      <FormField
        label="Notas"
        hint="Máximo 2000 caracteres."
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
    </form>

    <template #footer>
      <button type="button" class="btn btn--ghost" :disabled="saving" @click="onClose">
        Cancelar
      </button>
      <button
        type="button"
        class="btn btn--primary"
        :aria-busy="saving || undefined"
        :disabled="saving"
        @click="onSubmit"
      >
        {{ mode === 'create' ? 'Crear reserva' : 'Guardar horario' }}
      </button>
    </template>
  </AppDialog>
</template>

<style scoped>
/* --------------------------------- Formulario --------------------------- */

.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
  gap: 1rem;
}

.form-grid > .picked,
.form-grid > .current,
.form-grid > .conflict,
.form-grid > .pair,
.form-grid > .field-note--wide {
  grid-column: 1 / -1;
}

.form-summary {
  grid-column: 1 / -1;
  margin: 0;
  padding: 0.625rem 0.875rem;
  border: 1px solid var(--color-border-danger);
  border-radius: var(--radius-sm);
  background: var(--color-feedback-danger-surface);
  color: var(--color-feedback-danger-ink);
  font-size: var(--text-sm);
}

.pair {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
  gap: 1rem;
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

.field-note {
  margin: 0.375rem 0 0;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.field-note--wide {
  margin: 0;
  align-self: end;
  padding-block-end: 0.5rem;
}

/* ------------------------------ Beneficiario ---------------------------- */

.picked {
  display: grid;
  gap: 0.25rem;
  padding: 0.75rem 0.875rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  font-size: var(--text-sm);
}

.picked__line {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin: 0;
}

.picked__meta,
.picked__note {
  color: var(--color-text-secondary);
}

.picked__note {
  margin: 0;
  font-size: var(--text-xs);
}

.picked__guardian {
  display: inline-block;
  margin-inline-end: 0.5rem;
}

.current {
  display: grid;
  gap: 0.25rem;
  margin: 0;
  padding: 0.75rem 0.875rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  font-size: var(--text-sm);
}

.current__meta {
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
}

/* ------------------------------ Disponibilidad -------------------------- */

.conflict {
  display: grid;
  gap: 0.25rem;
  margin: 0;
  padding: 0.625rem 0.875rem;
  border: 1px solid var(--color-border-danger);
  border-radius: var(--radius-sm);
  background: var(--color-feedback-danger-surface);
  color: var(--color-feedback-danger-ink);
  font-size: var(--text-sm);
}

.conflict__item {
  font-size: var(--text-xs);
}

/* --------------------------------- Botones ------------------------------ */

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
