import { z } from 'zod';

/**
 * Esquemas de `guardian_relations` (spec 02 §13.4): vínculo
 * acudiente/pagador ↔ beneficiario `member`.
 */

export const guardianRelationshipSchema = z.enum([
  'parent',
  'legal_guardian',
  'caregiver',
  'relative',
  'payer',
  'other',
]);

export const guardianRelationCreateSchema = z
  .object({
    guardianId: z.uuid(),
    memberId: z.uuid(),
    relationship: guardianRelationshipSchema.default('other'),
    canBook: z.boolean().default(true),
    isPayer: z.boolean().default(false),
  })
  .refine((value) => value.guardianId !== value.memberId, {
    message: 'Un perfil no puede ser su propio acudiente',
    path: ['memberId'],
  });

export const guardianRelationUpdateSchema = z.object({
  relationship: guardianRelationshipSchema.optional(),
  canBook: z.boolean().optional(),
  isPayer: z.boolean().optional(),
});

export type GuardianRelationCreateInput = z.infer<typeof guardianRelationCreateSchema>;
export type GuardianRelationUpdateInput = z.infer<typeof guardianRelationUpdateSchema>;
