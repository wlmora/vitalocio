<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  GUARDIAN_RELATIONSHIP_LABELS,
} from '../../../lib/admin-contract';
import type {
  GuardianRelationship,
  RelationDto,
  UserListDto,
  UserProfileDto,
  UserRelationsDto,
} from '../../../lib/admin-contract';
import { ApiRequestError, useApi } from '../../../lib/composables/useApi';
import { useConfirm } from '../../../lib/composables/useConfirm';
import { useToast } from '../../../lib/composables/useToast';
import ConfirmDialog from '../shared/ConfirmDialog.vue';
import DataTable from '../shared/DataTable.vue';
import FormField from '../shared/FormField.vue';
import type { DataTableColumn } from '../shared/types';

/**
 * Relaciones acudiente ↔ beneficiario de la ficha (spec 02 §11.1, §11.7):
 *
 * - `asGuardian`: pupilos a cargo del usuario; `asMember`: sus acudientes.
 * - Alta con dos direcciones ("el usuario es acudiente de…" / "…beneficiario
 *   de…") y picker de perfiles sobre `GET /api/admin/users?q=`.
 * - `relationship`, `can_book` e `is_payer` se editan en la fila con
 *   actualización optimista y rollback si falla (`PATCH /api/admin/relations/[id]`).
 * - Desvincular exige `ConfirmDialog` (nunca `window.confirm`).
 *
 * Los avisos usan la cola de `useToast()`, cuya región la monta
 * `UserDetailPanel` en esta misma página.
 */

const props = defineProps<{
  userId: string;
  userName: string;
  relations: UserRelationsDto;
}>();

const { request } = useApi(); // Mutaciones.
const searchApi = useApi(); // Buscador del picker: no aborta mutaciones.
const toast = useToast();
const { state: confirmState, confirm, onConfirm, onCancel } = useConfirm();

const asGuardian = ref<RelationDto[]>([...props.relations.asGuardian]);
const asMember = ref<RelationDto[]>([...props.relations.asMember]);

type Direction = 'guardian' | 'member';

const relationshipOptions = (
  Object.keys(GUARDIAN_RELATIONSHIP_LABELS) as GuardianRelationship[]
).map((key) => ({ key, label: GUARDIAN_RELATIONSHIP_LABELS[key] }));

function rowKey(row: RelationDto): string {
  return row.id;
}

const guardianColumns: DataTableColumn<RelationDto>[] = [
  { key: 'member', label: 'Beneficiario', value: (row) => row.memberName },
  {
    key: 'relationship',
    label: 'Relación',
    value: (row) => GUARDIAN_RELATIONSHIP_LABELS[row.relationship],
  },
  { key: 'canBook', label: 'Puede agendar', value: (row) => (row.canBook ? 'Sí' : 'No') },
  { key: 'isPayer', label: 'Pagador', value: (row) => (row.isPayer ? 'Sí' : 'No') },
  { key: 'actions', label: 'Acciones', value: () => '' },
];

const memberColumns: DataTableColumn<RelationDto>[] = [
  { key: 'guardian', label: 'Acudiente', value: (row) => row.guardianName },
  ...guardianColumns.slice(1),
];

function listFor(direction: Direction): RelationDto[] {
  return direction === 'guardian' ? asGuardian.value : asMember.value;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError && error.code === 'aborted') return '';
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Los errores por campo del mapper traen el mensaje útil en `fields`. */
function detailMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError && error.fields) {
    const messages = Object.values(error.fields).flat();
    if (messages.length > 0) return messages.join(' ');
  }
  return errorMessage(error, fallback);
}

/* --------------------------- Edición en fila --------------------------- */

async function patchRelation(
  direction: Direction,
  rel: RelationDto,
  patch: Partial<Pick<RelationDto, 'relationship' | 'canBook' | 'isPayer'>>,
): Promise<void> {
  const list = listFor(direction);
  const index = list.findIndex((item) => item.id === rel.id);
  const current = list[index];
  if (index < 0 || !current) return;

  const snapshot: RelationDto = { ...current };
  list[index] = { ...snapshot, ...patch }; // Optimista.
  try {
    const updated = await request<RelationDto>(`/api/admin/relations/${rel.id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    list[index] = updated;
    toast.success('Vínculo actualizado');
  } catch (error) {
    list[index] = snapshot;
    const message = errorMessage(error, 'No pudimos actualizar el vínculo.');
    if (message) toast.error(message);
  }
}

function onRelationshipChange(direction: Direction, rel: RelationDto, event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  void patchRelation(direction, rel, { relationship: value as GuardianRelationship });
}

function onFlagChange(
  direction: Direction,
  rel: RelationDto,
  flag: 'canBook' | 'isPayer',
  event: Event,
): void {
  const checked = (event.target as HTMLInputElement).checked;
  const patch: Partial<Pick<RelationDto, 'relationship' | 'canBook' | 'isPayer'>> =
    flag === 'canBook' ? { canBook: checked } : { isPayer: checked };
  void patchRelation(direction, rel, patch);
}

async function unlink(direction: Direction, rel: RelationDto): Promise<void> {
  const result = await confirm({
    title: 'Desvincular',
    message: `Se eliminará el vínculo entre ${rel.guardianName} y ${rel.memberName}. Los perfiles no se borran.`,
    confirmLabel: 'Desvincular',
  });
  if (!result.confirmed) return;

  try {
    await request<{ id: string }>(`/api/admin/relations/${rel.id}`, { method: 'DELETE' });
    const list = listFor(direction);
    const index = list.findIndex((item) => item.id === rel.id);
    if (index >= 0) list.splice(index, 1);
    toast.success('Vínculo eliminado');
  } catch (error) {
    const message = errorMessage(error, 'No pudimos desvincular.');
    if (message) toast.error(message);
  }
}

/* -------------------------------- Alta ---------------------------------- */

const direction = ref<Direction>('guardian');
const partnerLabel = ref('');
const relationship = ref<GuardianRelationship>('other');
const canBook = ref(true);
const isPayer = ref(false);
const partnerError = ref<string | null>(null);
const addError = ref<string | null>(null);
const adding = ref(false);

const pickerResults = ref<UserProfileDto[]>([]);
let searchTimer: ReturnType<typeof setTimeout> | null = null;

function labelOf(profile: UserProfileDto): string {
  return `${profile.firstName} ${profile.lastName} — ${profile.email ?? 'sin correo'}`;
}

const labelToId = computed(() => {
  const map = new Map<string, string>();
  for (const item of pickerResults.value) map.set(labelOf(item), item.id);
  return map;
});

async function searchProfiles(term: string): Promise<void> {
  try {
    const data = await searchApi.request<UserListDto>(
      `/api/admin/users?q=${encodeURIComponent(term)}&perPage=8`,
    );
    pickerResults.value = data.items.filter((item) => item.id !== props.userId);
  } catch {
    // El picker no bloquea el formulario: se conservan los últimos resultados.
  }
}

watch(partnerLabel, (value) => {
  if (searchTimer !== null) clearTimeout(searchTimer);
  const term = value.trim();
  if (term.length < 2) {
    pickerResults.value = [];
    return;
  }
  searchTimer = setTimeout(() => {
    void searchProfiles(term);
  }, 250);
});

async function addRelation(): Promise<void> {
  partnerError.value = null;
  addError.value = null;

  const partnerId = labelToId.value.get(partnerLabel.value.trim());
  if (!partnerId) {
    partnerError.value = 'Selecciona un perfil de la lista';
    return;
  }

  adding.value = true;
  try {
    const guardianId = direction.value === 'guardian' ? props.userId : partnerId;
    const memberId = direction.value === 'guardian' ? partnerId : props.userId;
    const created = await request<RelationDto>(`/api/admin/users/${props.userId}/relations`, {
      method: 'POST',
      body: JSON.stringify({
        guardianId,
        memberId,
        relationship: relationship.value,
        canBook: canBook.value,
        isPayer: isPayer.value,
      }),
    });

    if (direction.value === 'guardian') asGuardian.value.push(created);
    else asMember.value.push(created);

    partnerLabel.value = '';
    pickerResults.value = [];
    relationship.value = 'other';
    canBook.value = true;
    isPayer.value = false;
    toast.success('Vínculo creado');
  } catch (error) {
    addError.value = detailMessage(error, 'No pudimos crear el vínculo.');
  } finally {
    adding.value = false;
  }
}
</script>

<template>
  <div class="relations">
    <section class="panel" aria-labelledby="relations-title">
      <h2 id="relations-title" class="panel__title">Relaciones de {{ userName }}</h2>
      <p class="panel__note">
        Acudientes y beneficiarios vinculados a este perfil. Los cambios se guardan en el acto.
      </p>

      <!-- Pupilos a cargo (el usuario es acudiente) -->
      <h3 class="panel__subhead">Pupilos a cargo</h3>
      <p v-if="asGuardian.length === 0" class="panel__note">
        Este usuario no tiene beneficiarios a cargo.
      </p>
      <DataTable
        v-else
        :columns="guardianColumns"
        :rows="asGuardian"
        :row-key="rowKey"
        caption="Beneficiarios a cargo"
        caption-hidden
        region-label="Beneficiarios a cargo"
      >
        <template #cell-member="{ row }">
          <a class="rel-name" :href="`/admin/usuarios/${row.memberId}`">{{ row.memberName }}</a>
        </template>

        <template #cell-relationship="{ row }">
          <select
            class="control control--sm"
            :value="row.relationship"
            :aria-label="`Relación con ${row.memberName}`"
            @change="onRelationshipChange('guardian', row, $event)"
          >
            <option v-for="opt in relationshipOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </template>

        <template #cell-canBook="{ row }">
          <input
            type="checkbox"
            :checked="row.canBook"
            :aria-label="`${row.memberName} puede agendar`"
            @change="onFlagChange('guardian', row, 'canBook', $event)"
          />
        </template>

        <template #cell-isPayer="{ row }">
          <input
            type="checkbox"
            :checked="row.isPayer"
            :aria-label="`${row.memberName} es pagador`"
            @change="onFlagChange('guardian', row, 'isPayer', $event)"
          />
        </template>

        <template #cell-actions="{ row }">
          <button
            type="button"
            class="btn btn--danger-ghost"
            @click="unlink('guardian', row)"
          >
            Desvincular
          </button>
        </template>
      </DataTable>

      <!-- Acudientes del usuario -->
      <h3 class="panel__subhead">Acudientes</h3>
      <p v-if="asMember.length === 0" class="panel__note">
        Este usuario no tiene acudientes vinculados.
      </p>
      <DataTable
        v-else
        :columns="memberColumns"
        :rows="asMember"
        :row-key="rowKey"
        caption="Acudientes del usuario"
        caption-hidden
        region-label="Acudientes del usuario"
      >
        <template #cell-guardian="{ row }">
          <a class="rel-name" :href="`/admin/usuarios/${row.guardianId}`">{{ row.guardianName }}</a>
        </template>

        <template #cell-relationship="{ row }">
          <select
            class="control control--sm"
            :value="row.relationship"
            :aria-label="`Relación de ${row.guardianName}`"
            @change="onRelationshipChange('member', row, $event)"
          >
            <option v-for="opt in relationshipOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </template>

        <template #cell-canBook="{ row }">
          <input
            type="checkbox"
            :checked="row.canBook"
            :aria-label="`Puede agendar: ${row.guardianName}`"
            @change="onFlagChange('member', row, 'canBook', $event)"
          />
        </template>

        <template #cell-isPayer="{ row }">
          <input
            type="checkbox"
            :checked="row.isPayer"
            :aria-label="`Es pagador: ${row.guardianName}`"
            @change="onFlagChange('member', row, 'isPayer', $event)"
          />
        </template>

        <template #cell-actions="{ row }">
          <button type="button" class="btn btn--danger-ghost" @click="unlink('member', row)">
            Desvincular
          </button>
        </template>
      </DataTable>
    </section>

    <!-- Alta de vínculo -->
    <section class="panel" aria-labelledby="add-title">
      <h2 id="add-title" class="panel__title">Vincular un perfil</h2>

      <form class="add" novalidate @submit.prevent="addRelation">
        <fieldset class="add__direction">
          <legend class="add__legend">Dirección del vínculo</legend>
          <label class="add__radio">
            <input v-model="direction" type="radio" value="guardian" />
            <span>{{ userName }} es acudiente de…</span>
          </label>
          <label class="add__radio">
            <input v-model="direction" type="radio" value="member" />
            <span>{{ userName }} es beneficiario de…</span>
          </label>
        </fieldset>

        <FormField
          :label="direction === 'guardian' ? 'Beneficiario' : 'Acudiente'"
          hint="Escribe al menos 2 letras y elige el perfil de la lista."
          :error="partnerError"
          v-slot="{ id, describedBy, invalid }"
        >
          <input
            :id="id"
            v-model="partnerLabel"
            class="control"
            list="relations-profile-picker"
            autocomplete="off"
            :placeholder="direction === 'guardian' ? 'Nombre o correo del beneficiario' : 'Nombre o correo del acudiente'"
            :aria-describedby="describedBy"
            :aria-invalid="invalid || undefined"
          />
          <datalist id="relations-profile-picker">
            <option v-for="item in pickerResults" :key="item.id" :value="labelOf(item)" />
          </datalist>
        </FormField>

        <FormField label="Relación" v-slot="{ id }">
          <select :id="id" v-model="relationship" class="control">
            <option v-for="opt in relationshipOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </FormField>

        <div class="add__flags">
          <label class="add__flag">
            <input v-model="canBook" type="checkbox" />
            <span>Puede agendar</span>
          </label>
          <label class="add__flag">
            <input v-model="isPayer" type="checkbox" />
            <span>Es pagador</span>
          </label>
        </div>

        <div class="add__actions">
          <button
            type="submit"
            class="btn btn--primary"
            :aria-busy="adding || undefined"
            :disabled="adding"
          >
            Vincular
          </button>
          <p v-if="addError" class="add__error" role="alert">{{ addError }}</p>
        </div>
      </form>
    </section>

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
.relations {
  display: grid;
  gap: 1rem;
  min-width: 0;
}

.panel {
  display: grid;
  gap: 0.875rem;
  padding: 1.125rem 1.25rem 1.25rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
}

.panel__title {
  margin: 0;
  color: var(--color-text-secondary);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
}

.panel__subhead {
  margin: 0.5rem 0 0;
  color: var(--color-text-primary);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
}

.panel__note {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.rel-name {
  color: var(--color-brand-cyan-ink);
  font-weight: 600;
  text-decoration: none;
}

.rel-name:hover {
  text-decoration: underline;
}

/* ------------------------------- Controles ------------------------------ */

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

.control--sm {
  min-height: 2.25rem;
  padding: 0.25rem 0.5rem;
  font-size: var(--text-xs);
}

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

.btn--danger-ghost {
  border: 1px solid var(--color-border-danger);
  background: transparent;
  color: var(--color-action-danger);
}

.btn--danger-ghost:hover:not(:disabled) {
  background: var(--color-feedback-danger-surface);
}

/* --------------------------------- Alta --------------------------------- */

.add {
  display: grid;
  gap: 1rem;
}

.add__direction {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 1.25rem;
  margin: 0;
  padding: 0;
  border: 0;
}

.add__legend {
  padding: 0;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.add__radio {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  min-height: 2.75rem;
  font-size: var(--text-sm);
  cursor: pointer;
}

.add__flags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 1.25rem;
}

.add__flag {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  min-height: 2.75rem;
  font-size: var(--text-sm);
  cursor: pointer;
}

.add__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
}

.add__error {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-feedback-danger-ink);
}
</style>
