<script setup lang="ts">
import { computed, ref } from 'vue';
import { HeartPulse, UserPlus, Users } from '../../admin/shared/svg';
import DependentDialog from './DependentDialog.vue';
import {
  ACCOUNT_STATUS_LABELS,
  ACCOUNT_STATUS_TONES,
  GUARDIAN_RELATIONSHIP_LABELS,
  PLAN_EFFECTIVE_STATUS_LABELS,
  PLAN_EFFECTIVE_STATUS_TONES,
  PLAN_SCOPE_LABELS,
} from '../../../lib/admin-contract';
import type { PortalFamilyMemberDto, PortalPlanDto } from '../../../lib/portal-contract';
import { formatBogotaDateOnly } from '../../../lib/datetime';

/**
 * Mi Salud y Familia — planes y grupo familiar (spec 03 §12.4.2–§12.4.3).
 *
 * Isla única de la página (`client:load`): recibe DTO ya resueltos en SSR
 * (nunca toca Supabase desde el navegador) y solo aporta la interactividad:
 * apertura de `DependentDialog` y estados de las tarjetas.
 */

const props = defineProps<{
  plans: PortalPlanDto[];
  family: PortalFamilyMemberDto[];
  /** Fecha “hoy” en Bogotá, calculada en el servidor. */
  today: string;
}>();

const dialogOpen = ref(false);

const dependents = computed(() => props.family.filter((entry) => entry.direction === 'dependent'));
const guardians = computed(() => props.family.filter((entry) => entry.direction === 'guardian'));

/** Plan con prioridad: vigente → vencido → agotado → cancelado. */
const sortedPlans = computed(() => {
  const order: Record<PortalPlanDto['effectiveStatus'], number> = {
    active: 0,
    expired: 1,
    exhausted: 2,
    cancelled: 3,
  };
  return [...props.plans].sort((a, b) => order[a.effectiveStatus] - order[b.effectiveStatus]);
});

function expiresLabel(plan: PortalPlanDto): string {
  const date = formatBogotaDateOnly(plan.expiresOn);
  const isPast = plan.expiresOn < props.today;
  return isPast ? `Venció el ${date}` : `Vence el ${date}`;
}

function groupLabel(plan: PortalPlanDto): string {
  if (plan.scope !== 'group') return 'Plan individual';
  return `Tú + ${Math.max(plan.membersCount - 1, 0)} personas`;
}
</script>

<template>
  <div class="portal-health">
    <!-- Planes (§12.4.2) -->
    <div class="block">
      <div class="block__head">
        <h3 class="block__title">
          <HeartPulse :size="18" />
          Tus planes
        </h3>
        <a class="cta" href="/mi-espacio/solicitudes?intent=member">Solicitar plan a la medida</a>
      </div>

      <div v-if="sortedPlans.length === 0" class="state">
        <p class="state__title">Aún no tienes un plan asignado</p>
        <p class="state__note">
          Pide un plan a la medida y el equipo lo revisará contigo; aquí verás
          tus sesiones incluidas, usadas y restantes.
        </p>
      </div>

      <div v-else class="plans">
        <article v-for="plan in sortedPlans" :key="plan.userPlanId" class="plan">
          <div class="plan__head">
            <p class="plan__name">{{ plan.planName }}</p>
            <span class="chip" :data-tone="PLAN_EFFECTIVE_STATUS_TONES[plan.effectiveStatus]">
              {{ PLAN_EFFECTIVE_STATUS_LABELS[plan.effectiveStatus] }}
            </span>
          </div>

          <div class="plan__chips">
            <span class="chip chip--neutral">{{ PLAN_SCOPE_LABELS[plan.scope] }}</span>
            <span class="chip chip--neutral">{{ groupLabel(plan) }}</span>
            <span v-if="!plan.isHolder" class="chip chip--neutral">
              Titular: {{ plan.holderName }}
            </span>
          </div>

          <p class="plan__stat">
            {{ plan.sessionsRemaining }}
            <span class="plan__stat-label">sesiones restantes</span>
          </p>

          <p class="plan__note">
            {{ plan.sessionsUsed }} de {{ plan.sessionsIncluded }} usadas · {{ expiresLabel(plan) }}
          </p>
        </article>
      </div>
    </div>

    <!-- Grupo familiar (§12.4.3) -->
    <div class="block">
      <div class="block__head">
        <h3 class="block__title">
          <Users :size="18" />
          Grupo familiar
        </h3>
        <button type="button" class="cta cta--button" @click="dialogOpen = true">
          <UserPlus :size="16" />
          Registrar familiar
        </button>
      </div>

      <div v-if="family.length === 0" class="state">
        <p class="state__title">Aún no tienes familiares vinculados</p>
        <p class="state__note">
          Registra a quien acompañas: podrás ver sus citas y planes junto con
          los tuyos.
        </p>
      </div>

      <div v-else class="family">
        <section v-if="dependents.length > 0" class="family__group" aria-label="A cargo de ti">
          <h4 class="family__subtitle">A cargo de ti</h4>
          <ul class="family__list">
            <li v-for="entry in dependents" :key="entry.relationId" class="family__row">
              <div class="family__main">
                <p class="family__name">{{ entry.name }}</p>
                <p class="family__meta">
                  {{ GUARDIAN_RELATIONSHIP_LABELS[entry.relationship] }}
                  <template v-if="entry.canBook"> · Puede reservar</template>
                  <template v-if="entry.isPayer"> · Pagador</template>
                </p>
              </div>
              <span
                class="chip"
                :data-tone="ACCOUNT_STATUS_TONES[entry.accountStatus]"
              >
                {{ ACCOUNT_STATUS_LABELS[entry.accountStatus] }}
              </span>
            </li>
          </ul>
        </section>

        <section v-if="guardians.length > 0" class="family__group" aria-label="Tus acudientes">
          <h4 class="family__subtitle">Tus acudientes</h4>
          <ul class="family__list">
            <li v-for="entry in guardians" :key="entry.relationId" class="family__row">
              <div class="family__main">
                <p class="family__name">{{ entry.name }}</p>
                <p class="family__meta">
                  {{ GUARDIAN_RELATIONSHIP_LABELS[entry.relationship] }}
                </p>
              </div>
              <span
                class="chip"
                :data-tone="ACCOUNT_STATUS_TONES[entry.accountStatus]"
              >
                {{ ACCOUNT_STATUS_LABELS[entry.accountStatus] }}
              </span>
            </li>
          </ul>
        </section>
      </div>
    </div>

    <DependentDialog v-model:open="dialogOpen" />
  </div>
</template>

<style scoped>
.portal-health {
  display: grid;
  gap: clamp(1.5rem, 4vw, 2.25rem);
}

.block {
  display: grid;
  gap: 1rem;
}

.block__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.block__title {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-lg);
  font-weight: 600;
  line-height: 1.3;
}

.block__title svg {
  color: var(--color-brand-cyan-ink);
}

/* ---------- CTA ---------- */

.cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-height: 2.75rem;
  padding: 0 1.125rem;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-pill);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  touch-action: manipulation;
  transition:
    background-color 160ms var(--ease-organic),
    border-color 160ms var(--ease-organic);
}

.cta:hover {
  background: var(--color-bg-hover);
}

.cta--button {
  font-family: var(--font-sans);
}

/* ---------- Estados ---------- */

.state {
  display: grid;
  gap: 0.375rem;
  padding: 1.25rem;
  border: 1px dashed var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
}

.state__title {
  margin: 0;
  font-weight: 600;
  color: var(--color-text-primary);
}

.state__note {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  line-height: var(--text-sm--line-height);
}

/* ---------- Planes ---------- */

.plans {
  display: grid;
  gap: 1rem;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr));
}

.plan {
  display: grid;
  align-content: start;
  gap: 0.625rem;
  min-width: 0;
  padding: 1.125rem 1.25rem 1.25rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
}

.plan__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.plan__name {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--color-text-primary);
}

.plan__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
}

.plan__stat {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.75rem, 1.3rem + 1.5vw, 2.25rem);
  font-weight: 600;
  line-height: 1.1;
  color: var(--color-text-primary);
  font-variant-numeric: tabular-nums;
}

.plan__stat-label {
  display: block;
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-secondary);
}

.plan__note {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  line-height: var(--text-sm--line-height);
}

/* ---------- Chips ---------- */

.chip {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  padding: 0.125rem 0.625rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-pill);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
  line-height: 1.6;
  white-space: nowrap;
}

.chip[data-tone='success'] {
  border-color: color-mix(in oklab, var(--color-feedback-success-ink) 40%, transparent);
  background: color-mix(in oklab, var(--color-feedback-success-ink) 10%, transparent);
  color: var(--color-feedback-success-ink);
}

.chip[data-tone='info'] {
  border-color: color-mix(in oklab, var(--color-feedback-info-ink) 40%, transparent);
  background: color-mix(in oklab, var(--color-feedback-info-ink) 10%, transparent);
  color: var(--color-feedback-info-ink);
}

.chip[data-tone='warning'] {
  border-color: color-mix(in oklab, var(--color-feedback-warning-ink) 40%, transparent);
  background: color-mix(in oklab, var(--color-feedback-warning-ink) 10%, transparent);
  color: var(--color-feedback-warning-ink);
}

.chip[data-tone='danger'] {
  border-color: color-mix(in oklab, var(--color-feedback-danger-ink) 40%, transparent);
  background: color-mix(in oklab, var(--color-feedback-danger-ink) 10%, transparent);
  color: var(--color-feedback-danger-ink);
}

/* ---------- Grupo familiar ---------- */

.family {
  display: grid;
  gap: 1.25rem;
}

.family__subtitle {
  margin: 0 0 0.5rem;
  color: var(--color-text-muted);
  font-family: var(--font-sans);
  font-size: var(--text-xs);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.family__list {
  display: grid;
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.family__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.875rem 1rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
}

.family__main {
  display: grid;
  gap: 0.25rem;
  min-width: 0;
}

.family__name {
  margin: 0;
  font-weight: 600;
  color: var(--color-text-primary);
}

.family__meta {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  line-height: var(--text-sm--line-height);
}
</style>
