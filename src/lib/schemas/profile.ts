import { z } from 'zod';
import { optionalText } from './common';

/**
 * Esquemas de `profiles` (spec 02 §13.3).
 *
 * Nota de implementación: **nada de esto expone `role`**. El rol no se
 * lee ni se escribe desde la UI (spec §11.7): la UI solo gestiona
 * categorías y `account_status`, y `role` queda fuera de los DTOs de
 * forma estructural.
 */

export const userCategorySchema = z.enum(['member', 'host_partner', 'corporate_client']);
export const accountStatusSchema = z.enum(['unclaimed', 'active', 'suspended']);
export const documentTypeSchema = z.enum(['CC', 'CE', 'PA', 'TI', 'NIT', 'PPT', 'other']);

const baseProfileFields = {
  firstName: z.string().trim().min(1).max(120),
  lastName: z.string().trim().min(1).max(120),
  email: z.email().max(254).optional().nullable(),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()\-]{7,20}$/, 'Teléfono inválido')
    .optional()
    .nullable(),
  documentType: documentTypeSchema.optional().nullable(),
  documentNumber: z.string().trim().min(3).max(40).optional().nullable(),
  birthDate: z.iso.date().optional().nullable(),
  organizationName: optionalText(160),
  notes: optionalText(2000),
};

/** `POST /api/admin/users`: creación de un perfil siempre `unclaimed`. */
export const profileCreateSchema = z
  .object({
    ...baseProfileFields,
    categories: z.array(userCategorySchema).min(1).max(3),
    accountStatus: z.literal('unclaimed').default('unclaimed'),
  })
  .superRefine((value, ctx) => {
    const hasType = value.documentType != null;
    const hasNumber = value.documentNumber != null;
    if (hasType !== hasNumber) {
      ctx.addIssue({
        code: 'custom',
        path: ['documentNumber'],
        message: 'Tipo y número de documento deben ir juntos',
      });
    }
    if (new Set(value.categories).size !== value.categories.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['categories'],
        message: 'No se permiten categorías duplicadas',
      });
    }
  });

/** `PATCH /api/admin/users/[id]`: solo campos editables; nunca `role`. */
export const profileUpdateSchema = z
  .object({
    ...baseProfileFields,
    categories: z.array(userCategorySchema).min(1).max(3).optional(),
    accountStatus: accountStatusSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Nada que actualizar');

/**
 * Filtros de `GET /api/admin/users` (spec §12.3).
 *
 * `role` es opcional para reconciliar con la tabla de contratos §12.3,
 * que sí lo lista como filtro de lectura; la UI nunca lo muestra.
 */
export const profileFiltersSchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: accountStatusSchema.optional(),
  category: userCategorySchema.optional(),
  role: z.enum(['admin', 'user']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(25),
});

export type ProfileCreateInput = z.infer<typeof profileCreateSchema>;
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;
export type ProfileFiltersInput = z.infer<typeof profileFiltersSchema>;
