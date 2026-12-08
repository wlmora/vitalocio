import { z } from 'zod';
import { bogotaDate } from '../datetime';
import { copSchema, isoDateSchema, optionalText, uuidSchema } from './common';

/**
 * Esquemas de `plans`, `user_plans` y `user_plan_members` (spec 02 §13.7).
 *
 * - `planCreateSchema` exige consistencia `scope` ↔ `max_members` (CHECK
 *   `plans_scope_members_check`, §5.7): individual = 1, grupal ≥ 2.
 * - `planAssignmentCreateSchema` describe lo que la RPC `admin_assign_plan`
 *   recibe (§9.1, §12.5); los beneficiarios respetan `plans.max_members`
 *   y el titular solo puede quedar sin beneficiarios si no es `member`.
 * - `sessionsIncluded` es **superset sobre §12.5**: el RPC toma la bolsa del
 *   plan; el endpoint aplica el override del paquete a la medida en una
 *   segunda escritura con rollback si falla.
 */

export const planScopeSchema = z.enum(['individual', 'group']);
export const planAssignmentStatusSchema = z.enum(['active', 'cancelled']);

/** Estado efectivo que deriva `v_user_plan_usage` (spec §8.3). */
export const planEffectiveStatusSchema = z.enum([
  'active',
  'expired',
  'exhausted',
  'cancelled',
]);

export type PlanScopeValue = z.infer<typeof planScopeSchema>;

/**
 * Consistencia `scope` ↔ `max_members`. Compartida entre la creación
 * (`superRefine`) y `PATCH /api/admin/plans/[id]`, que valida con los
 * valores ya fusionados con la fila vigente (superset sobre §13.7, cuyo
 * `planUpdateSchema` no refina el par).
 */
export function planScopeMembersError(
  scope: PlanScopeValue,
  maxMembers: number,
): string | null {
  if (scope === 'individual' && maxMembers !== 1) {
    return 'Un plan individual solo admite un miembro';
  }
  if (scope === 'group' && maxMembers < 2) {
    return 'Un plan grupal requiere al menos dos miembros';
  }
  return null;
}

const planFields = z.object({
  name: z.string().trim().min(3).max(160),
  description: optionalText(4000),
  scope: planScopeSchema.default('individual'),
  sessionsIncluded: z.number().int().min(1).max(1000),
  validityDays: z.number().int().min(1).max(1095),
  priceCop: copSchema.default(0),
  serviceId: uuidSchema.optional().nullable(),
  maxMembers: z.number().int().min(1).max(50).default(1),
  isActive: z.boolean().default(true),
});

export const planCreateSchema = planFields.superRefine((value, ctx) => {
  const message = planScopeMembersError(value.scope, value.maxMembers);
  if (message !== null) {
    ctx.addIssue({ code: 'custom', path: ['maxMembers'], message });
  }
});

export const planUpdateSchema = z.object({
  name: z.string().trim().min(3).max(160).optional(),
  description: optionalText(4000),
  scope: planScopeSchema.optional(),
  sessionsIncluded: z.number().int().min(1).max(1000).optional(),
  validityDays: z.number().int().min(1).max(1095).optional(),
  priceCop: copSchema.optional(),
  serviceId: uuidSchema.optional().nullable(),
  maxMembers: z.number().int().min(1).max(50).optional(),
  isActive: z.boolean().optional(),
});

/** Máxima vigencia permitida por `user_plans_expiry_check` (§5.7). */
const MAX_VALIDITY_DAYS = 1095;

export const planAssignmentCreateSchema = z
  .object({
    planId: uuidSchema,
    holderProfileId: uuidSchema,
    memberIds: z.array(uuidSchema).max(50).default([]),
    startsOn: isoDateSchema.default(() => bogotaDate()),
    expiresOn: isoDateSchema.optional().nullable(),
    sessionsIncluded: z.number().int().min(1).max(1000).optional().nullable(),
    priceCop: copSchema.optional().nullable(),
    notes: optionalText(2000),
  })
  .refine(
    (value) => !value.expiresOn || new Date(value.expiresOn) >= new Date(value.startsOn),
    { message: 'La vigencia no puede terminar antes de iniciar', path: ['expiresOn'] },
  )
  .refine(
    (value) =>
      !value.expiresOn ||
      new Date(value.expiresOn).getTime() - new Date(value.startsOn).getTime() <=
        MAX_VALIDITY_DAYS * 24 * 3600 * 1000,
    { message: `La vigencia no puede superar los ${MAX_VALIDITY_DAYS} días`, path: ['expiresOn'] },
  );

export const planAssignmentUpdateSchema = z.object({
  expiresOn: isoDateSchema.optional(),
  status: planAssignmentStatusSchema.optional(),
  notes: optionalText(2000),
});

/** `POST /api/admin/plan-assignments/[id]/members`: un beneficiario por vez. */
export const planMemberCreateSchema = z.object({
  memberId: uuidSchema,
});

/**
 * Filtros de `GET /api/admin/plans` (spec §12.5: `is_active`, `scope` +
 * paginación §12.1). Superset tipado al estilo de `serviceFiltersSchema`.
 */
export const planFiltersSchema = z.object({
  q: z.string().trim().max(120).optional(),
  scope: planScopeSchema.optional(),
  isActive: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(25),
});

/**
 * Filtros de `GET /api/admin/plan-assignments` sobre `v_user_plan_usage`
 * (spec §12.5). Superset tipado: `effective` replica el estado efectivo de
 * la vista y `alert` agrega los atajos de vencimiento/saldo bajo del panel
 * (spec §11.1, §12.8). `memberId` restringe a los paquetes donde esa
 * persona es beneficiaria (1B.9: planes elegibles con saldo para la
 * reserva en nombre de un tercero).
 */
export const planAssignmentFiltersSchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: planAssignmentStatusSchema.optional(),
  scope: planScopeSchema.optional(),
  effective: planEffectiveStatusSchema.optional(),
  alert: z.enum(['expiring', 'low']).optional(),
  memberId: uuidSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(25),
});

export type PlanCreateInput = z.infer<typeof planCreateSchema>;
export type PlanUpdateInput = z.infer<typeof planUpdateSchema>;
export type PlanAssignmentCreateInput = z.infer<typeof planAssignmentCreateSchema>;
export type PlanAssignmentUpdateInput = z.infer<typeof planAssignmentUpdateSchema>;
export type PlanMemberCreateInput = z.infer<typeof planMemberCreateSchema>;
export type PlanFiltersInput = z.infer<typeof planFiltersSchema>;
export type PlanAssignmentFiltersInput = z.infer<typeof planAssignmentFiltersSchema>;
