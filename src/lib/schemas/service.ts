import { z } from 'zod';
import { copSchema, isoDateTimeSchema, optionalText, slugSchema, uuidSchema } from './common';

/**
 * Esquemas de `services` y `service_sessions` (spec 02 §13.5).
 *
 * Los horarios viajan como ISO 8601 UTC (con `Z`); la conversión a hora
 * local de Bogotá la hace el cliente con `DateTimeField.vue`
 * (`datetime.ts`), que es donde se aplica `America/Bogota`.
 */

export const serviceKindSchema = z.enum(['experience', 'program', 'service']);
export const serviceStatusSchema = z.enum(['draft', 'published', 'archived']);
export const sessionStatusSchema = z.enum(['scheduled', 'completed', 'cancelled']);

export const serviceCreateSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(3).max(160),
  summary: optionalText(400),
  description: optionalText(8000),
  kind: serviceKindSchema.default('experience'),
  status: serviceStatusSchema.default('draft'),
  durationMinutes: z.number().int().min(15).max(1440).optional().nullable(),
  capacity: z.number().int().min(1).max(5000).optional().nullable(),
  priceCop: copSchema.default(0),
  planEligible: z.boolean().default(false),
  hostProfileId: uuidSchema.optional().nullable(),
  locationSpaceId: uuidSchema.optional().nullable(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
});

export const serviceUpdateSchema = z.object({
  slug: slugSchema.optional(),
  title: z.string().trim().min(3).max(160).optional(),
  summary: optionalText(400),
  description: optionalText(8000),
  kind: serviceKindSchema.optional(),
  status: serviceStatusSchema.optional(),
  durationMinutes: z.number().int().min(15).max(1440).optional().nullable(),
  capacity: z.number().int().min(1).max(5000).optional().nullable(),
  priceCop: copSchema.optional(),
  planEligible: z.boolean().optional(),
  hostProfileId: uuidSchema.optional().nullable(),
  locationSpaceId: uuidSchema.optional().nullable(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
});

const serviceSessionFields = z.object({
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  capacityOverride: z.number().int().min(1).max(5000).optional().nullable(),
  spaceId: uuidSchema.optional().nullable(),
  notes: optionalText(2000),
});

export const serviceSessionCreateSchema = serviceSessionFields
  .refine(
    (value) => new Date(value.endsAt) > new Date(value.startsAt),
    { message: 'La hora de fin debe ser posterior al inicio', path: ['endsAt'] },
  )
  // Superset sobre §13.5: el CHECK de la tabla lo rechazaría igual, pero
  // con un mensaje genérico; aquí sale en español y por campo.
  .refine(
    (value) =>
      new Date(value.endsAt).getTime() - new Date(value.startsAt).getTime() <= 48 * 3600 * 1000,
    { message: 'La sesión no puede durar más de 48 horas', path: ['endsAt'] },
  );

export const serviceSessionUpdateSchema = serviceSessionFields.partial().extend({
  status: sessionStatusSchema.optional(),
});

export const sessionCancelSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

/**
 * Filtros de `GET /api/admin/services` (spec §12.4: `status`, `kind`, `q`
 * + paginación estándar §12.1). Superset tipado, la UI no envía `page`
 * distinto del estándar.
 */
export const serviceFiltersSchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: serviceStatusSchema.optional(),
  kind: serviceKindSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(25),
});

export type ServiceCreateInput = z.infer<typeof serviceCreateSchema>;
export type ServiceUpdateInput = z.infer<typeof serviceUpdateSchema>;
export type ServiceSessionCreateInput = z.infer<typeof serviceSessionCreateSchema>;
export type ServiceSessionUpdateInput = z.infer<typeof serviceSessionUpdateSchema>;
export type ServiceFiltersInput = z.infer<typeof serviceFiltersSchema>;
