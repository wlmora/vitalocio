<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import {
  PLAN_ALERT_LABELS,
  PLAN_EFFECTIVE_STATUS_LABELS,
  PLAN_EFFECTIVE_STATUS_TONES,
  PLAN_SCOPE_LABELS,
  PLAN_SCOPE_TONES,
  PLAN_STATUS_LABELS,
  formatCop,
} from '../../../lib/admin-contract';
import type {
  EffectivePlanStatus,
  PlanAssignmentDto,
  PlanAssignmentListDto,
  PlanAssignmentMemberDto,
  PlanListDto,
  PlanOption,
  PlanScope,
  UserListDto,
  UserProfileDto,
} from '../../../lib/admin-contract';
import type { AdminIntentUpdateResultDto } from '../../../lib/portal-contract';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { useConfirm } from '../../../lib/composables/useConfirm';
import { useDialog } from '../../../lib/composables/useDialog';
import { useForm } from '../../../lib/composables/useForm';
import { useToast } from '../../../lib/composables/useToast';
import { useUrlFilters } from '../../../lib/composables/useUrlFilters';
import { bogotaDate, formatBogotaDateOnly } from '../../../lib/datetime';
import AppDialog from '../shared/AppDialog.vue';
import ConfirmDialog from '../shared/ConfirmDialog.vue';
import CurrencyInput from '../shared/CurrencyInput.vue';
import DataTable from '../shared/DataTable.vue';
import EmptyState from '../shared/EmptyState.vue';
import FormField from '../shared/FormField.vue';
import NumberField from '../shared/NumberField.vue';
import TextareaField from '../shared/TextareaField.vue';
import PaginationNav from '../shared/PaginationNav.vue';
import StatusBadge from '../shared/StatusBadge.vue';
import { Plus } from '../shared/svg';
import type { DataTableColumn } from '../shared/types';

/**
 * Asignaciones de paquetes prepagados (spec 02 §11.1, §12.5, §12.8): saldo
 * de sesiones, vigencia y estado efectivo desde `v_user_plan_usage`, atajos
 * de alerta (`?alert=expiring|low`), alta con la RPC `admin_assign_plan` y
 * gestión de beneficiarios respetando `plans.max_members`.
 *
 * Los filtros usan claves propias (`q`, `status`, `effective`, `scope`,
 * `alert`, `page`); el catálogo vecino usa las suyas con prefijo `p`.
 * Los avisos van a la cola de `useToast()`, cuya región monta `PlansManager`
 * en esta misma página.
 */

const props = defineProps<{
  initial: PlanAssignmentListDto | null;
  planOptions: PlanOption[];
  /** Titular precargado desde `?holder=` (spec 03 §12.8). */
  initialHolder?: UserProfileDto | null;
  /** Intención que recibirá el paquete creado (`?intent=`). */
  intentId?: string | null;
}>();

/** Copia editable del titular precargado: sobrevive a los resets del alta. */
const holderSeed = ref<UserProfileDto | null>(props.initialHolder ?? null);
/** Intención pendiente de vincular tras crear el paquete. */
const pendingIntentId = ref<string | null>(props.intentId ?? null);

const { filters, apply, reset } = useUrlFilters({
  q: '',
  status: '',
  effective: '',
  scope: '',
  alert: '',
  page: '1',
});
const listApi = useApi(); // Carga del listado.
const mutationApi = useApi(); // Alta, edición y beneficiarios.
const searchApi = useApi(); // Buscadores de perfiles.
const planApi = useApi(); // Refresco del selector de paquetes.
const toast = useToast();
const { state: confirmState, confirm, onConfirm, onCancel } = useConfirm();
const { isOpen: detailOpen, open: openDetail, close: closeDetail } = useDialog();
const { isOpen: createOpen, open: openCreate, close: closeCreate } = useDialog();

const items = ref<PlanAssignmentDto[]>(props.initial?.items ?? []);
const page = ref(props.initial?.page ?? 1);
const perPage = ref(props.initial?.perPage ?? 25);
const total = ref(props.initial?.total ?? 0);
const loading = ref(false);
const loadError = ref<string | null>(null);

/** Copia editable de `filters.q` para no consultar en cada tecla. */
const draftQ = ref(filters.q ?? '');

const pages = computed(() => Math.max(1, Math.ceil(total.value / perPage.value)));
const hasActiveFilters = computed(
  () => Boolean(filters.q || filters.status || filters.effective || filters.scope || filters.alert),
);

const statusOptions = [
  { key: 'active', label: 'Activa' },
  { key: 'cancelled', label: 'Cancelada' },
];

const effectiveOptions: { key: EffectivePlanStatus | ''; label: string }[] = [
  { key: '', label: 'Cualquiera' },
  { key: 'active', label: PLAN_EFFECTIVE_STATUS_LABELS.active },
  { key: 'expired', label: PLAN_EFFECTIVE_STATUS_LABELS.expired },
  { key: 'exhausted', label: PLAN_EFFECTIVE_STATUS_LABELS.exhausted },
  { key: 'cancelled', label: PLAN_EFFECTIVE_STATUS_LABELS.cancelled },
];

const scopeOptions = (Object.keys(PLAN_SCOPE_LABELS) as PlanScope[]).map((key) => ({
  key,
  label: PLAN_SCOPE_LABELS[key],
}));

const columns: DataTableColumn<PlanAssignmentDto>[] = [
  { key: 'holder', label: 'Titular', value: (row) => row.holderName, minWidth: '13rem' },
  {
    key: 'balance',
    label: 'Saldo',
    value: (row) => `${row.sessionsRemaining} de ${row.sessionsIncluded}`,
    minWidth: '10rem',
    nowrap: true,
  },
  { key: 'window', label: 'Vigencia', value: (row) => row.expiresOn, minWidth: '11rem', nowrap: true },
  {
    key: 'status',
    label: 'Estado',
    value: (row) => PLAN_EFFECTIVE_STATUS_LABELS[row.effectiveStatus],
    minWidth: '8rem',
    nowrap: true,
  },
  {
    key: 'members',
    label: 'Beneficiarios',
    value: (row) => `${row.membersCount} de ${row.maxMembers}`,
    minWidth: '8.5rem',
    nowrap: true,
  },
  { key: 'actions', label: 'Acciones', value: () => '', minWidth: '12rem', nowrap: true },
];

const paginationParams = computed(() => {
  const params: Record<string, string> = {};
  if (filters.q) params.q = filters.q;
  if (filters.status) params.status = filters.status;
  if (filters.effective) params.effective = filters.effective;
  if (filters.scope) params.scope = filters.scope;
  if (filters.alert) params.alert = filters.alert;
  return params;
});

/* ------------------------------- Utilidades ------------------------------ */

/** Días naturales desde hoy (fecha civil en Bogotá) hasta `dateOnly`. */
function daysUntil(dateOnly: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) return null;
  const today = Date.parse(`${bogotaDate()}T00:00:00Z`);
  const target = Date.parse(`${dateOnly}T00:00:00Z`);
  if (Number.isNaN(today) || Number.isNaN(target)) return null;
  return Math.round((target - today) / 86_400_000);
}

function isLowBalance(row: PlanAssignmentDto): boolean {
  return row.effectiveStatus === 'active' && row.sessionsRemaining <= 2;
}

/** Cierre inminente: activa y a 30 días o menos. */
function expiryWarning(row: PlanAssignmentDto): string | null {
  if (row.effectiveStatus !== 'active') return null;
  const days = daysUntil(row.expiresOn);
  if (days === null) return null;
  if (days < 0) return 'Vencida';
  if (days === 0) return 'Vence hoy';
  if (days <= 30) return `Vence en ${days} días`;
  return null;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError && error.code === 'aborted') return '';
  if (error instanceof ApiRequestError && error.fields) {
    const messages = Object.values(error.fields).flat();
    if (messages.length > 0) return messages.join(' ');
  }
  return error instanceof Error && error.message ? error.message : fallback;
}

function updateItem(updated: PlanAssignmentDto): void {
  const index = items.value.findIndex((item) => item.id === updated.id);
  if (index >= 0) items.value[index] = updated;
  if (detail.value && detail.value.id === updated.id) detail.value = updated;
}

function rowKey(row: PlanAssignmentDto): string {
  return row.id;
}

/* --------------------------------- Listado -------------------------------- */

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = null;
  try {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.status) params.set('status', filters.status);
    if (filters.effective) params.set('effective', filters.effective);
    if (filters.scope) params.set('scope', filters.scope);
    if (filters.alert) params.set('alert', filters.alert);
    const targetPage = filters.page ?? '1';
    if (Number(targetPage) > 1) params.set('page', targetPage);

    const data = await listApi.request<PlanAssignmentListDto>(
      `/api/admin/plan-assignments?${params.toString()}`,
    );
    items.value = data.items;
    page.value = data.page;
    perPage.value = data.perPage;
    total.value = data.total;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'aborted') return;
    loadError.value =
      error instanceof Error && error.message
        ? error.message
        : 'No pudimos cargar las asignaciones.';
  } finally {
    loading.value = false;
  }
}

watch(filters, () => {
  draftQ.value = filters.q ?? '';
  void load();
});

onMounted(() => {
  if (props.initial === null) void load(); // El SSR falló: reintenta al montar.
});

function onFilterSubmit(): void {
  apply({ q: draftQ.value.trim(), page: '1' });
}

function onStatusChange(event: Event): void {
  apply({ status: (event.target as HTMLSelectElement).value, page: '1' });
}

function onEffectiveChange(event: Event): void {
  apply({ effective: (event.target as HTMLSelectElement).value, page: '1' });
}

function onScopeChange(event: Event): void {
  apply({ scope: (event.target as HTMLSelectElement).value, page: '1' });
}

function toggleAlert(key: 'expiring' | 'low'): void {
  apply({ alert: filters.alert === key ? '' : key, page: '1' });
}

function clearFilters(): void {
  draftQ.value = '';
  reset();
}

function goToPage(target: number): void {
  apply({ page: String(target) });
}

/* ----------------------------- Detalle y edición -------------------------- */

const detail = ref<PlanAssignmentDto | null>(null);

const detailForm = useForm(
  { expiresOn: '', notes: '' },
  {
    rules: {
      expiresOn: (v) => {
        const t = v.trim();
        if (t === '') return null; // Vacío: el servidor conserva la vigencia actual.
        const row = detail.value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return 'Fecha no válida';
        if (!row || !/^\d{4}-\d{2}-\d{2}$/.test(row.startsOn)) return null;
        if (t < row.startsOn) return 'No puede terminar antes de iniciar';
        if (daysBetween(row.startsOn, t) > 1095) return 'Máximo 1095 días desde el inicio';
        return null;
      },
      notes: (v) => (v.trim().length <= 2000 ? null : 'Máximo 2000 caracteres'),
    },
  },
);

/** Días naturales entre dos fechas civiles (`to` - `from`). */
function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return Number.POSITIVE_INFINITY;
  return Math.round((end - start) / 86_400_000);
}

function startDetail(row: PlanAssignmentDto): void {
  detail.value = row;
  detailForm.values.expiresOn = row.expiresOn;
  detailForm.values.notes = row.notes ?? '';
  memberLabel.value = '';
  memberResults.value = [];
  memberError.value = null;
  memberMenuOpen.value = false;
  openDetail();
}

async function saveDetail(): Promise<void> {
  const row = detail.value;
  if (!row) return;

  await detailForm.submit(async (v) => {
    const body = {
      expiresOn: v.expiresOn.trim() === '' ? undefined : v.expiresOn.trim(),
      notes: v.notes.trim(),
    };
    const updated = await mutationApi.request<PlanAssignmentDto>(
      `/api/admin/plan-assignments/${row.id}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    );
    updateItem(updated);
    toast.success('Asignación actualizada');
    closeDetail();
  });
}

async function cancelAssignment(row: PlanAssignmentDto): Promise<void> {
  const result = await confirm({
    title: 'Cancelar asignación',
    message: `Se cancelará el paquete «${row.planName}» de ${row.holderName}. El saldo deja de estar disponible, pero el historial de reservas y beneficiarios se conserva.`,
    confirmLabel: 'Cancelar asignación',
  });
  if (!result.confirmed) return;

  try {
    const updated = await mutationApi.request<PlanAssignmentDto>(
      `/api/admin/plan-assignments/${row.id}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'cancelled' }) },
    );
    updateItem(updated);
    toast.success('Asignación cancelada');
  } catch (error) {
    const message = errorMessage(error, 'No pudimos cancelar la asignación.');
    if (message) toast.error(message);
  }
}

async function reactivateAssignment(row: PlanAssignmentDto): Promise<void> {
  try {
    const updated = await mutationApi.request<PlanAssignmentDto>(
      `/api/admin/plan-assignments/${row.id}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'active' }) },
    );
    updateItem(updated);
    toast.success('Asignación reactivada');
  } catch (error) {
    const message = errorMessage(error, 'No pudimos reactivar la asignación.');
    if (message) toast.error(message);
  }
}

/* ------------------------------ Buscadores -------------------------------- */

function labelOf(profile: UserProfileDto): string {
  return `${profile.firstName} ${profile.lastName} — ${profile.email ?? 'sin correo'}`;
}

const holderResults = ref<UserProfileDto[]>([]);
const memberResults = ref<UserProfileDto[]>([]);
/** Etiqueta visible en el input de beneficiarios (compartido por alta/detalle). */
const memberLabel = ref('');
const memberError = ref<string | null>(null);
/** Menús accesibles bajo cada input: opciones como botones seleccionables. */
const holderMenuOpen = ref(false);
const memberMenuOpen = ref(false);
/** Rebote de búsqueda y cierre de menú, uno por buscador (sin cruces). */
let holderSearchTimer: ReturnType<typeof setTimeout> | null = null;
let memberSearchTimer: ReturnType<typeof setTimeout> | null = null;
let holderCloseTimer: ReturnType<typeof setTimeout> | null = null;
let memberCloseTimer: ReturnType<typeof setTimeout> | null = null;
/** Contadores de búsqueda: una respuesta vieja no pisa a la más reciente. */
let holderSearchSeq = 0;
let memberSearchSeq = 0;

/**
 * Perfiles vistos en cualquier búsqueda. Elegir una opción escribe la etiqueta
 * completa (`"Nombre — correo"`), que el servidor no matchea con `ilike`: sin
 * esta caché, la búsqueda que se dispara al confirmar devolvería `[]` y
 * borraría la selección, dejando el `profile_id` sin resolver.
 */
const holderSeen = ref<UserProfileDto[]>([]);
const memberSeen = ref<UserProfileDto[]>([]);

/** Une por `id`: lo ya conocido nunca se pierde por una búsqueda vacía. */
function mergeProfiles(known: UserProfileDto[], items: UserProfileDto[]): UserProfileDto[] {
  const ids = new Set(known.map((item) => item.id));
  const fresh = items.filter((item) => !ids.has(item.id));
  return fresh.length > 0 ? [...known, ...fresh] : known;
}

const labelToHolderId = computed(() => {
  const map = new Map<string, UserProfileDto>();
  // El titular precargado por `?holder=` entra sin depender de una búsqueda.
  if (holderSeed.value) map.set(labelOf(holderSeed.value), holderSeed.value);
  for (const item of holderSeen.value) map.set(labelOf(item), item);
  for (const item of holderResults.value) map.set(labelOf(item), item);
  return map;
});

const labelToMemberId = computed(() => {
  const map = new Map<string, UserProfileDto>();
  for (const item of memberSeen.value) map.set(labelOf(item), item);
  for (const item of memberResults.value) map.set(labelOf(item), item);
  return map;
});

/** Etiqueta exacta → perfil; `null` si el texto no corresponde a nadie. */
function resolveHolder(raw: string): UserProfileDto | null {
  const label = raw.trim();
  return label === '' ? null : (labelToHolderId.value.get(label) ?? null);
}

function resolveMember(raw: string): UserProfileDto | null {
  const label = raw.trim();
  return label === '' ? null : (labelToMemberId.value.get(label) ?? null);
}

async function searchHolders(term: string): Promise<void> {
  const seq = ++holderSearchSeq;
  try {
    const data = await searchApi.request<UserListDto>(
      `/api/admin/users?q=${encodeURIComponent(term)}&perPage=8`,
    );
    if (seq !== holderSearchSeq) return; // Otra búsqueda ya quedó al mando.
    holderResults.value = data.items;
    holderSeen.value = mergeProfiles(holderSeen.value, data.items);
  } catch {
    // El picker no bloquea el formulario: se conservan los últimos resultados.
  }
}

async function searchMembers(term: string): Promise<void> {
  const seq = ++memberSearchSeq;
  try {
    const data = await searchApi.request<UserListDto>(
      `/api/admin/users?q=${encodeURIComponent(term)}&category=member&perPage=8`,
    );
    if (seq !== memberSearchSeq) return;
    const selected = new Set(members.value.map((member) => member.profileId));
    memberResults.value = data.items.filter((item) => !selected.has(item.id));
    memberSeen.value = mergeProfiles(memberSeen.value, data.items);
  } catch {
    // Igual que el de titulares: sin resultados nuevos se conserva lo previo.
  }
}

/** Rebote de 250 ms antes de consultar; se cancela al resolver la selección. */
function scheduleHolderSearch(term: string): void {
  if (holderSearchTimer !== null) clearTimeout(holderSearchTimer);
  const trimmed = term.trim();
  if (trimmed.length < 2) return;
  holderSearchTimer = setTimeout(() => {
    holderSearchTimer = null;
    void searchHolders(trimmed);
  }, 250);
}

function scheduleMemberSearch(term: string): void {
  if (memberSearchTimer !== null) clearTimeout(memberSearchTimer);
  const trimmed = term.trim();
  if (trimmed.length < 2) return;
  memberSearchTimer = setTimeout(() => {
    memberSearchTimer = null;
    void searchMembers(trimmed);
  }, 250);
}

function cancelHolderSearch(): void {
  if (holderSearchTimer !== null) {
    clearTimeout(holderSearchTimer);
    holderSearchTimer = null;
  }
}

function cancelMemberSearch(): void {
  if (memberSearchTimer !== null) {
    clearTimeout(memberSearchTimer);
    memberSearchTimer = null;
  }
}

/** Opciones iniciales al enfocar un buscador: se piden una vez por diálogo. */
let holderInitialLoaded = false;
let memberInitialLoaded = false;

function ensureHolderOptions(): void {
  if (holderInitialLoaded && holderResults.value.length > 0) return;
  holderInitialLoaded = true;
  void searchHolders('');
}

function ensureMemberOptions(): void {
  if (memberInitialLoaded && memberResults.value.length > 0) return;
  memberInitialLoaded = true;
  void searchMembers('');
}

/** Tras elegir con el teclado, el foco vuelve al input del campo. */
function focusPickerInput(event: Event): void {
  const origin = event.currentTarget;
  const input =
    origin instanceof Element ? origin.closest('.picker-field')?.querySelector('input') : null;
  if (input instanceof HTMLInputElement) input.focus();
}

/* ------------------------ Interacción de los buscadores ------------------ */

function onHolderInput(event: Event): void {
  const value = (event.target as HTMLInputElement).value;
  holderMenuOpen.value = true;
  const profile = resolveHolder(value);
  if (profile !== null) {
    // Etiqueta exacta (datalist o texto completo): ya resuelta, no buscar.
    cancelHolderSearch();
    createForm.onInput('holderLabel');
    syncHolderBeneficiary(profile);
    return;
  }
  scheduleHolderSearch(value);
}

function onHolderChange(event: Event): void {
  const value = (event.target as HTMLInputElement).value;
  const profile = resolveHolder(value);
  if (profile !== null) {
    cancelHolderSearch();
    holderMenuOpen.value = false;
    createForm.onInput('holderLabel');
    syncHolderBeneficiary(profile);
    return;
  }
  createForm.validateField('holderLabel'); // Texto sin perfil en la lista.
}

function onHolderFocus(): void {
  if (holderCloseTimer !== null) {
    clearTimeout(holderCloseTimer);
    holderCloseTimer = null;
  }
  holderMenuOpen.value = true;
  ensureHolderOptions();
}

function onHolderFocusOut(event: FocusEvent): void {
  const next = event.relatedTarget;
  const current = event.currentTarget;
  if (next instanceof Node && current instanceof Node && current.contains(next)) return;
  // En táctil el `click` de la opción llega después del `blur`: se difiere.
  if (holderCloseTimer !== null) clearTimeout(holderCloseTimer);
  holderCloseTimer = setTimeout(() => {
    holderMenuOpen.value = false;
    holderCloseTimer = null;
  }, 150);
}

function onHolderKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !holderMenuOpen.value) return;
  // El `Esc` cierra el menú, no el `<dialog>` nativo.
  event.preventDefault();
  event.stopPropagation();
  holderMenuOpen.value = false;
}

function pickHolder(profile: UserProfileDto, event: Event): void {
  cancelHolderSearch();
  createForm.values.holderLabel = labelOf(profile);
  createForm.onInput('holderLabel');
  holderMenuOpen.value = false;
  syncHolderBeneficiary(profile);
  focusPickerInput(event);
}

function onMemberInput(event: Event): void {
  const value = (event.target as HTMLInputElement).value;
  memberMenuOpen.value = true;
  if (value.trim() === '' || resolveMember(value) !== null) {
    cancelMemberSearch();
    memberError.value = null; // Vacío o ya resuelto: sin error pendiente.
    return;
  }
  scheduleMemberSearch(value);
}

function onMemberChange(event: Event): void {
  const value = (event.target as HTMLInputElement).value;
  if (value.trim() !== '' && resolveMember(value) === null) {
    memberError.value = 'Selecciona un beneficiario de la lista';
    return;
  }
  cancelMemberSearch();
  memberMenuOpen.value = false;
  memberError.value = null;
}

function onMemberFocus(): void {
  if (memberCloseTimer !== null) {
    clearTimeout(memberCloseTimer);
    memberCloseTimer = null;
  }
  memberMenuOpen.value = true;
  ensureMemberOptions();
}

function onMemberFocusOut(event: FocusEvent): void {
  const next = event.relatedTarget;
  const current = event.currentTarget;
  if (next instanceof Node && current instanceof Node && current.contains(next)) return;
  if (memberCloseTimer !== null) clearTimeout(memberCloseTimer);
  memberCloseTimer = setTimeout(() => {
    memberMenuOpen.value = false;
    memberCloseTimer = null;
  }, 150);
}

function onMemberKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !memberMenuOpen.value) return;
  event.preventDefault();
  event.stopPropagation();
  memberMenuOpen.value = false;
}

/** Fija al candidato de beneficiario; el alta queda para el botón «Agregar». */
function pickMember(profile: UserProfileDto, event: Event): void {
  cancelMemberSearch();
  memberLabel.value = labelOf(profile);
  memberError.value = null;
  memberMenuOpen.value = false;
  focusPickerInput(event);
}

/* ---------------------------- Nueva asignación ---------------------------- */

const plans = ref<PlanOption[]>([...props.planOptions]);
const members = ref<{ profileId: string; name: string }[]>([]);
/** Beneficiario pre-añadido desde el titular (ver `syncHolderBeneficiary`). */
const autoMemberId = ref<string | null>(null);
/** Titular al que el admin quitó de la lista: no se vuelve a pre-añadir. */
const declinedHolderId = ref<string | null>(null);
const priceCop = ref<number | null>(null);

const createForm = useForm(
  {
    planId: '',
    holderLabel: '',
    startsOn: '',
    expiresOn: '',
    sessionsIncluded: '',
    notes: '',
    priceCop: '',
  },
  {
    rules: {
      planId: (v) => (v.trim() === '' ? 'Selecciona un paquete' : null),
      holderLabel: (v) =>
        labelToHolderId.value.has(v.trim()) ? null : 'Selecciona un titular de la lista',
      startsOn: (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? null : 'Selecciona la fecha de inicio'),
      expiresOn: (v) => {
        const t = v.trim();
        if (t === '') return null; // La RPC calcula inicio + vigencia del paquete.
        const start = createForm.values.startsOn.trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return 'Fecha no válida';
        if (t < start) return 'No puede terminar antes de iniciar';
        if (start !== '' && daysBetween(start, t) > 1095) return 'Máximo 1095 días desde el inicio';
        return null;
      },
      // `type="number"`: Vue entrega `number` (o `''` vacío), nunca `string`.
      sessionsIncluded: (v) => {
        const t = String(v ?? '').trim();
        if (t === '') return null;
        return /^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= 1000
          ? null
          : 'Entre 1 y 1000 sesiones';
      },
      notes: (v) => (v.trim().length <= 2000 ? null : 'Máximo 2000 caracteres'),
      priceCop: (v) => {
        const t = v.trim();
        if (t === '') return null;
        return /^\d+$/.test(t) && Number(t) <= 1_000_000_000 ? null : 'Precio en pesos enteros';
      },
    },
  },
);

watch(priceCop, (value) => {
  createForm.values.priceCop = value === null ? '' : String(value);
});

/**
 * Las búsquedas las disparan `@input`/`@change` de cada input (no un watcher):
 * así la etiqueta elegida —que ya resuelve— nunca dispara una consulta que la
 * vacíe, y el valor programático (titular de `?holder=`) no consulta de más.
 */

const selectedPlan = computed(() =>
  plans.value.find((plan) => plan.id === createForm.values.planId) ?? null,
);

const holderProfile = computed(
  () => labelToHolderId.value.get(createForm.values.holderLabel.trim()) ?? null,
);

/** Reglas visibles del paquete elegido (alcance, cupo y bolsa). */
const planHint = computed(() => {
  const plan = selectedPlan.value;
  if (!plan) return 'Selecciona un paquete para ver sus reglas.';
  const cupo = plan.maxMembers === 1 ? 'una persona' : `hasta ${plan.maxMembers} personas`;
  return `${PLAN_SCOPE_LABELS[plan.scope]} · ${plan.sessionsIncluded} sesiones · ${plan.validityDays} días · ${cupo}`;
});

const membersLeft = computed(() => {
  const plan = selectedPlan.value;
  if (!plan) return 0;
  return Math.max(0, plan.maxMembers - members.value.length);
});

const priceError = computed(() => createForm.errors.priceCop ?? null);

/** Las reglas de beneficiarios (§12.5) viven fuera de `useForm`. */
const membersRuleError = computed<string | null>(() => {
  const plan = selectedPlan.value;
  if (!plan) return null;
  const count = members.value.length;
  if (plan.scope === 'individual' && count > 1) {
    return 'Un plan individual incluye a una sola persona';
  }
  if (plan.scope === 'group' && count < 2) {
    return 'Un plan grupal requiere al menos dos beneficiarios';
  }
  if (count > plan.maxMembers) {
    return `El plan admite hasta ${plan.maxMembers} beneficiarios`;
  }
  // Sin lista explícita, el servidor usa al titular solo si es beneficiario.
  if (count === 0) {
    const holder = holderProfile.value;
    if (holder && !holder.categories.includes('member')) {
      return 'El titular no es beneficiario: indica quién usa el paquete';
    }
  }
  return null;
});

/**
 * Titular como beneficiario inicial (§12.5): si el titular tiene categoría
 * `member` y la lista está vacía, se añade solo —es quien suele usar el
 * paquete—. El admin puede quitarlo o cambiarlo: quien paga por un tercero
 * edita la lista sin más trámites.
 */
function syncHolderBeneficiary(holder: UserProfileDto): void {
  // El pre-añadido anterior deja de corresponder si cambia el titular.
  if (autoMemberId.value !== null && autoMemberId.value !== holder.id) {
    members.value = members.value.filter((member) => member.profileId !== autoMemberId.value);
    autoMemberId.value = null;
  }
  if (autoMemberId.value === holder.id) return; // Ya está en la lista.
  if (declinedHolderId.value === holder.id) return; // Lo quitó el admin.
  if (!holder.categories.includes('member')) return; // No usa el paquete.
  if (members.value.length > 0) return; // Ya hay beneficiarios elegidos.
  members.value.push({ profileId: holder.id, name: labelOf(holder) });
  autoMemberId.value = holder.id;
}

async function refreshPlans(): Promise<void> {
  try {
    const data = await planApi.request<PlanListDto>('/api/admin/plans?isActive=true&perPage=100');
    plans.value = data.items.map((plan) => ({
      id: plan.id,
      name: plan.name,
      scope: plan.scope,
      sessionsIncluded: plan.sessionsIncluded,
      validityDays: plan.validityDays,
      priceCop: plan.priceCop,
      maxMembers: plan.maxMembers,
    }));
  } catch {
    // Sin refresco se conservan las opciones SSR del selector.
  }
}

function resetCreateForm(): void {
  createForm.values.planId = '';
  // El titular de `?holder=` se conserva: es el motivo de la llegada aquí.
  createForm.values.holderLabel = holderSeed.value ? labelOf(holderSeed.value) : '';
  createForm.values.startsOn = bogotaDate();
  createForm.values.expiresOn = '';
  createForm.values.sessionsIncluded = '';
  createForm.values.notes = '';
  createForm.values.priceCop = '';
  holderResults.value = holderSeed.value ? [holderSeed.value] : [];
  members.value = [];
  autoMemberId.value = null;
  declinedHolderId.value = null;
  memberLabel.value = '';
  memberResults.value = [];
  memberError.value = null;
  holderMenuOpen.value = false;
  memberMenuOpen.value = false;
  holderInitialLoaded = false;
  memberInitialLoaded = false;
  priceCop.value = null;
  // El titular precargado entra ya como beneficiario si le corresponde.
  if (holderSeed.value) syncHolderBeneficiary(holderSeed.value);
}

function startCreate(event: Event): void {
  resetCreateForm();
  openCreate(event);
  void refreshPlans();
}

function onPlanChange(event: Event): void {
  const planId = (event.target as HTMLSelectElement).value;
  createForm.values.planId = planId;
  createForm.validateField('planId');
  const plan = plans.value.find((entry) => entry.id === planId);
  // Precio sugerido por el paquete; puede sobreescribirse.
  if (plan && priceCop.value === null) priceCop.value = plan.priceCop;
  memberError.value = null;
}

function addMemberFromPicker(): void {
  memberError.value = null;
  const profile = resolveMember(memberLabel.value);
  if (!profile) {
    memberError.value = 'Selecciona un beneficiario de la lista';
    return;
  }
  if (members.value.some((member) => member.profileId === profile.id)) {
    memberError.value = 'Ese beneficiario ya está en la lista';
    return;
  }
  if (membersLeft.value <= 0) {
    memberError.value = 'El paquete ya está lleno';
    return;
  }
  members.value.push({ profileId: profile.id, name: labelOf(profile) });
  memberLabel.value = '';
  memberResults.value = [];
  memberMenuOpen.value = false;
}

function removeMember(profileId: string): void {
  members.value = members.value.filter((member) => member.profileId !== profileId);
  if (autoMemberId.value === profileId) {
    // Lo quitó el admin: no se vuelve a pre-añadir con este titular.
    autoMemberId.value = null;
    declinedHolderId.value = profileId;
  }
  memberError.value = null;
}

async function createAssignment(): Promise<void> {
  await createForm.submit(async (v) => {
    if (membersRuleError.value !== null) throw new Error(membersRuleError.value);

    // La regla `holderLabel` ya exige coincidencia exacta con la lista.
    const holder = resolveHolder(v.holderLabel);
    if (!holder) throw new Error('Selecciona un titular de la lista');

    const body = {
      planId: v.planId,
      holderProfileId: holder.id,
      memberIds: members.value.map((member) => member.profileId),
      startsOn: v.startsOn.trim(),
      expiresOn: v.expiresOn.trim() === '' ? null : v.expiresOn.trim(),
      // `type="number"`: Vue entrega `number` (o `''` vacío), nunca `string`.
      sessionsIncluded:
        String(v.sessionsIncluded ?? '').trim() === ''
          ? null
          : Number(v.sessionsIncluded),
      priceCop: priceCop.value,
      notes: v.notes.trim() || null,
    };

    const created = await mutationApi.request<PlanAssignmentDto>(
      '/api/admin/plan-assignments',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
    closeCreate();

    // 1C.5-B2: venido de `/admin/solicitudes?intent=`, el paquete creado
    // queda vinculado a la intención en `plan_assigned`.
    const intentId = pendingIntentId.value;
    if (intentId !== null) {
      try {
        await mutationApi.request<AdminIntentUpdateResultDto>(`/api/admin/intents/${intentId}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'plan_assigned', assignedUserPlanId: created.id }),
        });
        pendingIntentId.value = null;
        toast.success('Paquete asignado y solicitud vinculada');
      } catch {
        toast.error(
          'Paquete creado, pero no pudimos vincularlo a la solicitud. Hazlo desde Solicitudes.',
        );
      }
    } else {
      toast.success('Paquete asignado');
    }
    await load();
  });
}

/* --------------------------- Beneficiarios (detalle) ---------------------- */

const memberPickerEnabled = computed(() => {
  const row = detail.value;
  if (!row) return false;
  return row.status !== 'cancelled' && row.scope === 'group' && row.membersCount < row.maxMembers;
});

async function addMemberToAssignment(): Promise<void> {
  const row = detail.value;
  if (!row) return;

  memberError.value = null;
  const profile = resolveMember(memberLabel.value);
  if (!profile) {
    memberError.value = 'Selecciona un beneficiario de la lista';
    return;
  }

  try {
    const created = await mutationApi.request<PlanAssignmentMemberDto>(
      `/api/admin/plan-assignments/${row.id}/members`,
      { method: 'POST', body: JSON.stringify({ memberId: profile.id }) },
    );
    const updated: PlanAssignmentDto = {
      ...row,
      members: [...row.members, created],
      membersCount: row.membersCount + 1,
    };
    updateItem(updated);
    memberLabel.value = '';
    memberResults.value = [];
    memberMenuOpen.value = false;
    toast.success('Beneficiario agregado');
  } catch (error) {
    memberError.value = errorMessage(error, 'No pudimos agregar al beneficiario.');
  }
}

async function removeMemberFromAssignment(member: PlanAssignmentMemberDto): Promise<void> {
  const row = detail.value;
  if (!row) return;

  const result = await confirm({
    title: 'Quitar beneficiario',
    message: `${member.name} dejará de tener este paquete. Si ya tiene reservas asociadas, conserva el historial y la operación se rechaza.`,
    confirmLabel: 'Quitar',
  });
  if (!result.confirmed) return;

  try {
    await mutationApi.request<{ id: string; removed: boolean }>(
      `/api/admin/plan-assignments/${row.id}/members/${member.id}`,
      { method: 'DELETE' },
    );
    updateItem({
      ...row,
      members: row.members.filter((entry) => entry.id !== member.id),
      membersCount: Math.max(0, row.membersCount - 1),
    });
    toast.success('Beneficiario retirado');
  } catch (error) {
    const message = errorMessage(error, 'No pudimos quitar al beneficiario.');
    if (message) toast.error(message);
  }
}

/* ------------------------------ Perfil del detalle ------------------------ */

const detailExpiryError = computed(() => detailForm.errors.expiresOn ?? null);
</script>

<template>
  <div class="assignments">
    <section class="panel" aria-labelledby="assignments-title">
      <header class="toolbar">
        <div class="toolbar__text">
          <h2 id="assignments-title" class="panel__title">Asignaciones y saldo</h2>
          <p class="panel__note">
            Paquetes entregados a personas o empresas, con saldo de sesiones y vigencia.
          </p>
        </div>

        <button type="button" class="btn btn--primary" @click="startCreate">
          <Plus :size="16" aria-hidden="true" />
          Nueva asignación
        </button>
      </header>

      <!-- Aviso del flujo 1C.5-B2: llegada desde /admin/solicitudes -->
      <p v-if="holderSeed" class="flow-notice" role="status">
        Solicitud en curso: el titular
        <strong>{{ holderSeed.firstName }} {{ holderSeed.lastName }}</strong>
        está precargado.
        <a class="flow-notice__link" href="/admin/solicitudes">Volver a Solicitudes</a>
      </p>

      <div class="chips" role="group" aria-label="Alertas rápidas">
        <button
          type="button"
          class="chip"
          :class="{ 'chip--on': filters.alert === 'expiring' }"
          :aria-pressed="filters.alert === 'expiring' ? 'true' : 'false'"
          @click="toggleAlert('expiring')"
        >
          {{ PLAN_ALERT_LABELS.expiring }}
        </button>
        <button
          type="button"
          class="chip"
          :class="{ 'chip--on': filters.alert === 'low' }"
          :aria-pressed="filters.alert === 'low' ? 'true' : 'false'"
          @click="toggleAlert('low')"
        >
          {{ PLAN_ALERT_LABELS.low }}
        </button>
      </div>

      <form class="filters" method="get" @submit.prevent="onFilterSubmit">
        <FormField label="Buscar" class="filters__search" v-slot="{ id, describedBy }">
          <input
            :id="id"
            v-model="draftQ"
            name="q"
            type="search"
            class="control"
            placeholder="Titular o paquete"
            :aria-describedby="describedBy"
            autocomplete="off"
          />
        </FormField>

        <FormField label="Estado" v-slot="{ id }">
          <select
            :id="id"
            :value="filters.status"
            name="status"
            class="control"
            @change="onStatusChange"
          >
            <option value="">Todos</option>
            <option v-for="opt in statusOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <FormField label="Vigencia" v-slot="{ id }">
          <select
            :id="id"
            :value="filters.effective"
            name="effective"
            class="control"
            @change="onEffectiveChange"
          >
            <option
              v-for="opt in effectiveOptions"
              :key="opt.key"
              :value="opt.key"
            >
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <FormField label="Alcance" v-slot="{ id }">
          <select
            :id="id"
            :value="filters.scope"
            name="scope"
            class="control"
            @change="onScopeChange"
          >
            <option value="">Todos</option>
            <option v-for="opt in scopeOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <div class="filters__actions">
          <button type="submit" class="btn btn--primary">Aplicar</button>
          <button
            v-if="hasActiveFilters"
            type="button"
            class="btn btn--ghost"
            @click="clearFilters"
          >
            Limpiar
          </button>
        </div>
      </form>

      <div v-if="loadError" class="load-error" role="alert">
        <p>{{ loadError }}</p>
        <button type="button" class="btn btn--ghost" @click="load">Reintentar</button>
      </div>

      <template v-else>
        <DataTable
          v-if="items.length > 0 || loading"
          :columns="columns"
          :rows="items"
          :row-key="rowKey"
          caption="Asignaciones de paquetes"
          caption-hidden
          region-label="Asignaciones de paquetes"
          :busy="loading"
        >
          <template #cell-holder="{ row }">
            <span class="row-title">{{ row.holderName }}</span>
            <span class="row-note">{{ row.planName }}</span>
            <span v-if="row.status === 'cancelled'" class="row-note">Cancelada manualmente</span>
          </template>

          <template #cell-balance="{ row }">
            <span class="row-stack">
              <span class="row-price">{{ row.sessionsRemaining }}/{{ row.sessionsIncluded }}</span>
              <span class="row-note">restantes · {{ row.sessionsUsed }} usadas</span>
              <StatusBadge v-if="isLowBalance(row)" label="Saldo bajo" tone="warning" dot />
            </span>
          </template>

          <template #cell-window="{ row }">
            <span class="row-stack">
              <span class="date-range">
                <time class="date-range__start" :datetime="row.startsOn">
                  {{ formatBogotaDateOnly(row.startsOn) }}
                </time>
                <span class="date-range__end">
                  <span class="date-range__sep" aria-hidden="true">→</span>
                  <time :datetime="row.expiresOn">{{ formatBogotaDateOnly(row.expiresOn) }}</time>
                </span>
              </span>
              <StatusBadge
                v-if="expiryWarning(row)"
                :label="expiryWarning(row) ?? ''"
                tone="warning"
                dot
              />
            </span>
          </template>

          <template #cell-status="{ row }">
            <span class="row-stack">
              <StatusBadge
                :label="PLAN_EFFECTIVE_STATUS_LABELS[row.effectiveStatus]"
                :tone="PLAN_EFFECTIVE_STATUS_TONES[row.effectiveStatus]"
                dot
              />
              <span class="row-note">{{ PLAN_STATUS_LABELS[row.status] }}</span>
            </span>
          </template>

          <template #cell-members="{ row }">
            <span class="row-stack">
              <span class="row-price">{{ row.membersCount }}/{{ row.maxMembers }}</span>
              <span class="row-note">
                {{ row.scope === 'individual' ? 'Una persona' : 'beneficiarios' }}
              </span>
            </span>
          </template>

          <template #cell-actions="{ row }">
            <span class="row-actions">
              <button type="button" class="btn btn--ghost" @click="startDetail(row)">
                Detalle
              </button>
              <button
                v-if="row.status === 'active'"
                type="button"
                class="btn btn--danger-ghost"
                @click="cancelAssignment(row)"
              >
                Cancelar
              </button>
            </span>
          </template>
        </DataTable>

        <div v-else class="empty-wrap">
          <EmptyState
            v-if="hasActiveFilters"
            title="Sin resultados"
            description="Ninguna asignación coincide con los filtros actuales."
          >
            <template #action>
              <button type="button" class="btn btn--ghost" @click="clearFilters">
                Limpiar filtros
              </button>
            </template>
          </EmptyState>
          <EmptyState
            v-else
            title="Aún no hay asignaciones"
            description="Asigna un paquete del catálogo a un beneficiario, una empresa o un anfitrión."
          >
            <template #action>
              <button type="button" class="btn btn--primary" @click="startCreate($event)">
                Nueva asignación
              </button>
            </template>
          </EmptyState>
        </div>

        <PaginationNav
          v-if="total > perPage"
          class="pager"
          :page="page"
          :pages="pages"
          :params="paginationParams"
          label="Paginación de asignaciones"
          @navigate="goToPage"
        />
      </template>
    </section>

    <!-- Nueva asignación -->
    <AppDialog
      :open="createOpen"
      title="Nueva asignación"
      description="El paquete se crea y se vincula a sus beneficiarios en una sola transacción."
      size="lg"
      :dismissible="!createForm.submitting.value"
      @update:open="closeCreate"
    >
      <form id="assignment-create-form" class="form-stack" novalidate @submit.prevent="createAssignment">
        <div
          v-if="createForm.showSummary.value && createForm.submitError.value"
          class="form-summary"
          role="alert"
        >
          {{ createForm.submitError.value }}
        </div>

        <p v-if="pendingIntentId" class="intent-hint" role="status">
          Al asignar, este paquete quedará vinculado a la solicitud que estás revisando.
        </p>

        <fieldset class="form-section">
          <legend>Paquete y titular</legend>
          <div class="form-grid">
        <FormField
          label="Paquete"
          required
          class="form-grid__wide"
          :error="createForm.errors.planId"
          v-slot="{ id, describedBy, invalid }"
        >
          <select
            :id="id"
            :value="createForm.values.planId"
            class="control"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            required
            @change="onPlanChange"
          >
            <option value="">Selecciona un paquete</option>
            <option v-for="plan in plans" :key="plan.id" :value="plan.id">
              {{ plan.name }}
            </option>
          </select>
        </FormField>

        <p class="form-hint form-grid__wide">{{ planHint }}</p>

        <FormField
          label="Titular"
          required
          class="form-grid__wide"
          hint="Escribe al menos 2 letras o usa el menú que aparece al enfocar."
          :error="createForm.errors.holderLabel"
          v-slot="{ id, describedBy, invalid }"
        >
          <div class="picker-field" @focusout="onHolderFocusOut">
            <input
              :id="id"
              v-model="createForm.values.holderLabel"
              class="control"
              list="plan-holder-picker"
              autocomplete="off"
              placeholder="Nombre o correo del titular"
              :aria-describedby="describedBy"
              :aria-invalid="invalid || undefined"
              @input="onHolderInput"
              @change="onHolderChange"
              @focus="onHolderFocus"
              @keydown.esc="onHolderKeydown"
            />
            <datalist id="plan-holder-picker">
              <option v-for="item in holderResults" :key="item.id" :value="labelOf(item)" />
            </datalist>
            <div
              v-if="holderMenuOpen && holderResults.length > 0"
              class="picker-menu"
              role="group"
              aria-label="Sugerencias de titular"
            >
              <button
                v-for="item in holderResults"
                :key="item.id"
                type="button"
                class="picker-menu__option"
                @mousedown.prevent
                @click="pickHolder(item, $event)"
              >
                <span class="picker-menu__text">{{ labelOf(item) }}</span>
                <span v-if="item.categories.includes('member')" class="picker-menu__tag">
                  Beneficiario
                </span>
              </button>
            </div>
          </div>
        </FormField>
          </div>
        </fieldset>

        <fieldset class="form-section">
          <legend>Beneficiarios</legend>
          <div class="form-grid">
        <FormField
          label="Beneficiarios"
          class="form-grid__wide"
          hint="Escribe al menos 2 letras, elige del menú y agrega a cada beneficiario."
          :error="memberError ?? membersRuleError"
          v-slot="{ id, describedBy, invalid }"
        >
          <div class="picker-field" @focusout="onMemberFocusOut">
            <span class="picker">
              <input
                :id="id"
                v-model="memberLabel"
                class="control"
                list="plan-member-picker"
                autocomplete="off"
                placeholder="Nombre o correo del beneficiario"
                :aria-describedby="describedBy"
                :aria-invalid="invalid || undefined"
                :disabled="selectedPlan !== null && membersLeft <= 0"
                @input="onMemberInput"
                @change="onMemberChange"
                @focus="onMemberFocus"
                @keydown.esc="onMemberKeydown"
              />
              <datalist id="plan-member-picker">
                <option v-for="item in memberResults" :key="item.id" :value="labelOf(item)" />
              </datalist>
              <button
                type="button"
                class="btn btn--ghost"
                :disabled="memberLabel.trim() === ''"
                @click="addMemberFromPicker"
              >
                Agregar
              </button>
            </span>
            <div
              v-if="memberMenuOpen && memberResults.length > 0"
              class="picker-menu"
              role="group"
              aria-label="Sugerencias de beneficiario"
            >
              <button
                v-for="item in memberResults"
                :key="item.id"
                type="button"
                class="picker-menu__option"
                @mousedown.prevent
                @click="pickMember(item, $event)"
              >
                <span class="picker-menu__text">{{ labelOf(item) }}</span>
                <span class="picker-menu__tag">Beneficiario</span>
              </button>
            </div>
          </div>
        </FormField>

        <ul v-if="members.length > 0" class="member-list form-grid__wide">
          <li v-for="member in members" :key="member.profileId" class="member">
            <span class="member__name">{{ member.name }}</span>
            <button
              type="button"
              class="btn btn--danger-ghost btn--sm"
              :aria-label="`Quitar a ${member.name}`"
              @click="removeMember(member.profileId)"
            >
              Quitar
            </button>
          </li>
        </ul>
          </div>
        </fieldset>

        <fieldset class="form-section">
          <legend>Condiciones</legend>
          <div class="form-grid">
        <FormField
          label="Inicio"
          required
          :error="createForm.errors.startsOn"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="createForm.values.startsOn"
            class="control"
            type="date"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            required
            @blur="createForm.onBlur('startsOn')"
            @input="createForm.onInput('startsOn')"
          />
        </FormField>

        <FormField
          label="Vencimiento"
          hint="Vacío: el paquete calcula inicio + su vigencia."
          :error="createForm.errors.expiresOn"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="createForm.values.expiresOn"
            class="control"
            type="date"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
            @blur="createForm.onBlur('expiresOn')"
            @input="createForm.onInput('expiresOn')"
          />
        </FormField>

        <NumberField
          v-model="createForm.values.sessionsIncluded"
          label="Sesiones del paquete"
          hint="Vacío: usa las del catálogo. Ajuste a la medida."
          suffix="ses."
          :error="createForm.errors.sessionsIncluded"
          @blur="createForm.onBlur('sessionsIncluded')"
          @input="createForm.onInput('sessionsIncluded')"
        />

        <CurrencyInput
          v-model="priceCop"
          label="Precio acordado (COP)"
          hint="Se sugiere el del paquete; puedes ajustarlo."
          :error="priceError"
        />

        <TextareaField
          v-model="createForm.values.notes"
          label="Notas"
          hint="Máximo 2000 caracteres."
          class="form-grid__wide"
          :rows="3"
          :maxlength="2000"
          :error="createForm.errors.notes"
          @blur="createForm.onBlur('notes')"
          @input="createForm.onInput('notes')"
        />
          </div>
        </fieldset>
      </form>

      <template #footer>
        <button
          type="button"
          class="btn btn--ghost"
          :disabled="createForm.submitting.value"
          @click="closeCreate"
        >
          Cancelar
        </button>
        <button
          type="submit"
          form="assignment-create-form"
          class="btn btn--primary"
          :aria-busy="createForm.submitting.value || undefined"
          :disabled="createForm.submitting.value"
        >
          Asignar paquete
        </button>
      </template>
    </AppDialog>

    <!-- Detalle de la asignación -->
    <AppDialog
      :open="detailOpen && detail !== null"
      :title="detail ? `Paquete: ${detail.planName}` : 'Asignación'"
      :description="detail ? `${detail.holderName} · ${PLAN_SCOPE_LABELS[detail.scope]}` : undefined"
      size="lg"
      :dismissible="!detailForm.submitting.value"
      @update:open="closeDetail"
    >
      <template v-if="detail">
        <div class="summary">
          <div class="summary__item">
            <span class="summary__label">Saldo</span>
            <span class="summary__value">
              {{ detail.sessionsRemaining }}/{{ detail.sessionsIncluded }} restantes
            </span>
            <StatusBadge v-if="isLowBalance(detail)" label="Saldo bajo" tone="warning" dot />
          </div>
          <div class="summary__item">
            <span class="summary__label">Usadas</span>
            <span class="summary__value">{{ detail.sessionsUsed }}</span>
          </div>
          <div class="summary__item">
            <span class="summary__label">Precio</span>
            <span class="summary__value">{{ formatCop(detail.priceCop) }}</span>
          </div>
          <div class="summary__item">
            <span class="summary__label">Estado</span>
            <StatusBadge
              :label="PLAN_EFFECTIVE_STATUS_LABELS[detail.effectiveStatus]"
              :tone="PLAN_EFFECTIVE_STATUS_TONES[detail.effectiveStatus]"
              dot
            />
          </div>
        </div>

        <p class="detail-note">
          Inicio: {{ formatBogotaDateOnly(detail.startsOn) }} ·
          Vence: {{ formatBogotaDateOnly(detail.expiresOn) }}
        </p>

        <form id="assignment-detail-form" class="form-grid" novalidate @submit.prevent="saveDetail">
          <div
            v-if="detailForm.showSummary.value && detailForm.submitError.value"
            class="form-summary"
            role="alert"
          >
            {{ detailForm.submitError.value }}
          </div>

          <FormField
            label="Vencimiento"
            hint="Vacío: conserva la vigencia actual."
            :error="detailExpiryError"
            v-slot="{ id, describedBy, invalid }"
          >
            <input
              :id="id"
              v-model="detailForm.values.expiresOn"
              class="control"
              type="date"
              :disabled="detail.status === 'cancelled'"
              :aria-describedby="describedBy"
              :aria-invalid="invalid || undefined"
              @blur="detailForm.onBlur('expiresOn')"
              @input="detailForm.onInput('expiresOn')"
            />
          </FormField>

          <TextareaField
            v-model="detailForm.values.notes"
            label="Notas"
            hint="Máximo 2000 caracteres."
            class="form-grid__wide"
            :rows="3"
            :maxlength="2000"
            :disabled="detail.status === 'cancelled'"
            :error="detailForm.errors.notes"
            @blur="detailForm.onBlur('notes')"
            @input="detailForm.onInput('notes')"
          />
        </form>

        <section class="members" aria-labelledby="detail-members">
          <h3 id="detail-members" class="members__title">
            Beneficiarios ({{ detail.membersCount }}/{{ detail.maxMembers }})
          </h3>

          <p v-if="detail.members.length === 0" class="panel__note">
            Este paquete aún no tiene beneficiarios registrados.
          </p>

          <ul v-else class="member-list">
            <li v-for="member in detail.members" :key="member.id" class="member">
              <span class="member__name">
                {{ member.name }}
                <span class="row-note">desde {{ formatBogotaDateOnly(member.addedAt.slice(0, 10)) }}</span>
              </span>
              <button
                v-if="detail.status !== 'cancelled'"
                type="button"
                class="btn btn--danger-ghost btn--sm"
                @click="removeMemberFromAssignment(member)"
              >
                Quitar
              </button>
            </li>
          </ul>

          <FormField
            v-if="memberPickerEnabled"
            label="Agregar beneficiario"
            hint="Solo perfiles con categoría de beneficiario."
            :error="memberError"
            v-slot="{ id, describedBy, invalid }"
          >
            <div class="picker-field" @focusout="onMemberFocusOut">
              <span class="picker">
                <input
                  :id="id"
                  v-model="memberLabel"
                  class="control"
                  list="detail-member-picker"
                  autocomplete="off"
                  placeholder="Nombre o correo"
                  :aria-describedby="describedBy"
                  :aria-invalid="invalid || undefined"
                  @input="onMemberInput"
                  @change="onMemberChange"
                  @focus="onMemberFocus"
                  @keydown.esc="onMemberKeydown"
                />
                <datalist id="detail-member-picker">
                  <option v-for="item in memberResults" :key="item.id" :value="labelOf(item)" />
                </datalist>
                <button
                  type="button"
                  class="btn btn--ghost"
                  :disabled="memberLabel.trim() === ''"
                  @click="addMemberToAssignment"
                >
                  Agregar
                </button>
              </span>
              <div
                v-if="memberMenuOpen && memberResults.length > 0"
                class="picker-menu"
                role="group"
                aria-label="Sugerencias de beneficiario"
              >
                <button
                  v-for="item in memberResults"
                  :key="item.id"
                  type="button"
                  class="picker-menu__option"
                  @mousedown.prevent
                  @click="pickMember(item, $event)"
                >
                  <span class="picker-menu__text">{{ labelOf(item) }}</span>
                  <span class="picker-menu__tag">Beneficiario</span>
                </button>
              </div>
            </div>
          </FormField>

          <p v-else-if="detail.scope === 'individual'" class="panel__note">
            Es un paquete individual: no admite beneficiarios adicionales.
          </p>
          <p v-else-if="detail.status === 'cancelled'" class="panel__note">
            La asignación está cancelada: reactívala para agregar beneficiarios.
          </p>
          <p v-else class="panel__note">El paquete ya está lleno.</p>
        </section>
      </template>

      <template #footer>
        <button
          v-if="detail && detail.status === 'active'"
          type="button"
          class="btn btn--danger-ghost"
          :disabled="detailForm.submitting.value"
          @click="cancelAssignment(detail)"
        >
          Cancelar asignación
        </button>
        <button
          v-else-if="detail"
          type="button"
          class="btn btn--ghost"
          @click="reactivateAssignment(detail)"
        >
          Reactivar
        </button>
        <button type="button" class="btn btn--ghost" @click="closeDetail">Cerrar</button>
        <button
          type="submit"
          form="assignment-detail-form"
          class="btn btn--primary"
          :aria-busy="detailForm.submitting.value || undefined"
          :disabled="detailForm.submitting.value"
        >
          Guardar cambios
        </button>
      </template>
    </AppDialog>

    <ConfirmDialog
      :open="confirmState.open"
      :title="confirmState.title"
      :message="confirmState.message"
      :confirm-label="confirmState.confirmLabel"
      :cancel-label="confirmState.cancelLabel"
      :require-reason="confirmState.requireReason"
      :reason-label="confirmState.reasonLabel"
      @update:open="onCancel"
      @confirm="onConfirm"
      @cancel="onCancel"
    />
  </div>
</template>

<style scoped>
.assignments {
  display: grid;
  gap: 1.25rem;
  min-width: 0;
}

.panel {
  display: grid;
  gap: 1rem;
  padding: 1.125rem 1.25rem 1.25rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
}

.panel__title {
  margin: 0;
  color: var(--color-text-primary);
  font-family: var(--font-display);
  font-size: var(--text-h4);
  font-weight: 600;
}

.panel__note {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

/* ------------------------------- Toolbar -------------------------------- */

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 0.75rem;
}

.toolbar__text {
  display: grid;
  gap: 0.25rem;
  min-width: 0;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.75rem;
}

.filters__search {
  flex: 1 1 14rem;
  min-width: 0;
}

.filters__actions {
  display: flex;
  gap: 0.5rem;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.chip {
  min-height: 2.25rem;
  padding: 0.25rem 0.875rem;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-pill);
  background: var(--color-bg-surface);
  color: var(--color-text-secondary);
  font-family: var(--font-sans);
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
  touch-action: manipulation;
  transition:
    background-color 160ms var(--ease-organic),
    color 160ms var(--ease-organic),
    border-color 160ms var(--ease-organic);
}

.chip:hover {
  background: var(--color-bg-hover);
}

.chip--on {
  border-color: var(--color-action-primary);
  background: var(--color-bg-selected);
  color: var(--color-text-primary);
}

/* -------------------------------- Botones -------------------------------- */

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

.btn--sm {
  min-height: 2.25rem;
  padding: 0 0.75rem;
  font-size: var(--text-xs);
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

.btn--danger-ghost {
  border: 1px solid var(--color-border-danger);
  background: transparent;
  color: var(--color-action-danger);
}

.btn--danger-ghost:hover:not(:disabled) {
  background: var(--color-feedback-danger-surface);
}

/* -------------------------------- Estados ------------------------------- */

.load-error {
  display: grid;
  gap: 0.75rem;
  justify-items: start;
  padding: 1.25rem;
  border: 1px solid var(--color-border-danger);
  border-radius: var(--radius-md);
  background: var(--color-feedback-danger-surface);
  color: var(--color-feedback-danger-ink);
  font-size: var(--text-sm);
}

.load-error p {
  margin: 0;
}

.empty-wrap {
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}

.pager {
  margin-block-start: 0.25rem;
}

/* --------------------------------- Filas -------------------------------- */

.row-title {
  display: block;
  color: var(--color-text-primary);
  font-weight: 600;
}

.row-note {
  display: block;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  line-height: 1.4;
}

.row-stack .row-note {
  white-space: nowrap;
}

.row-price {
  display: block;
  color: var(--color-text-primary);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.row-stack {
  display: grid;
  gap: 0.25rem;
  justify-items: start;
}

.date-range {
  display: grid;
  gap: 0.0625rem;
  font-variant-numeric: tabular-nums;
  line-height: 1.4;
}

.date-range__start,
.date-range__end {
  white-space: nowrap;
}

.date-range__start {
  color: var(--color-text-primary);
  font-weight: 600;
}

.date-range__end {
  color: var(--color-text-secondary);
}

.date-range__sep {
  color: var(--color-text-muted);
}

.row-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.row-actions .btn {
  min-height: 2.25rem;
  padding: 0 0.75rem;
  font-size: var(--text-xs);
  white-space: nowrap;
}

/* ------------------------------ Diálogos -------------------------------- */

/* Aviso del flujo desde /admin/solicitudes (1C.5-B2). */
.flow-notice {
  margin: 0 0 1rem;
  padding: 0.625rem 0.875rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.flow-notice strong {
  color: var(--color-text-primary);
}

.flow-notice__link {
  color: var(--color-brand-cyan-ink);
  font-weight: 600;
}

.intent-hint {
  grid-column: 1 / -1;
  margin: 0;
  padding: 0.625rem 0.875rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.picker {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}

.picker .control {
  flex: 1 1 auto;
  min-width: 0;
}

.picker .btn {
  flex: none;
}

/* Menú accesible bajo el input: opciones como botones reales (el foco
   permanece en el input mientras se navega con el teclado). */
.picker-field {
  display: grid;
  gap: 0.375rem;
}

.picker-menu {
  display: grid;
  gap: 0.125rem;
  margin: 0;
  padding: 0.25rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-soft);
}

.picker-menu__option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  width: 100%;
  padding: 0.5rem 0.625rem;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-primary);
  font: inherit;
  font-size: var(--text-sm);
  text-align: start;
  cursor: pointer;
}

.picker-menu__option:hover {
  background: var(--color-bg-hover);
}

.picker-menu__option:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: -2px;
}

.picker-menu__text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.picker-menu__tag {
  flex: none;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.member-list {
  display: grid;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.member {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-sunken);
}

.member__name {
  display: grid;
  gap: 0.125rem;
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
  min-width: 0;
}

.summary {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem 1.5rem;
  padding: 0.875rem 1rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-sunken);
}

.summary__item {
  display: grid;
  gap: 0.25rem;
  justify-items: start;
}

.summary__label {
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.summary__value {
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.detail-note {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.members {
  display: grid;
  gap: 0.75rem;
}

.members__title {
  margin: 0;
  color: var(--color-text-primary);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
}
</style>
