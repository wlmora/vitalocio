import { z } from 'zod';
import { copSchema, optionalText, slugSchema } from './common';

/** Esquemas de `spaces` y de la consulta de disponibilidad (spec 02 §13.6). */

export const spaceKindSchema = z.enum(['consulting_room', 'terrace', 'event_space', 'other']);
export const spaceStatusSchema = z.enum(['available', 'maintenance', 'inactive']);

export const spaceCreateSchema = z.object({
  slug: slugSchema,
  name: z.string().trim().min(2).max(160),
  kind: spaceKindSchema,
  status: spaceStatusSchema.default('available'),
  description: optionalText(4000),
  capacity: z.number().int().min(1).max(5000).optional().nullable(),
  pricePerHourCop: copSchema.optional().nullable(),
  pricePerDayCop: copSchema.optional().nullable(),
  minBookingMinutes: z.number().int().min(15).max(1440).default(60),
  amenities: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
  isPublic: z.boolean().default(false),
});

export const spaceUpdateSchema = z.object({
  slug: slugSchema.optional(),
  name: z.string().trim().min(2).max(160).optional(),
  kind: spaceKindSchema.optional(),
  status: spaceStatusSchema.optional(),
  description: optionalText(4000),
  capacity: z.number().int().min(1).max(5000).optional().nullable(),
  pricePerHourCop: copSchema.optional().nullable(),
  pricePerDayCop: copSchema.optional().nullable(),
  minBookingMinutes: z.number().int().min(15).max(1440).optional(),
  amenities: z.array(z.string().trim().min(1).max(60)).max(40).optional(),
  isPublic: z.boolean().optional(),
});

export const availabilityQuerySchema = z.object({
  spaceId: z.uuid(),
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
});

/**
 * Filtros de `GET /api/admin/spaces` (paginación estándar §12.1).
 * Superset tipado: la spec §12.4 no detalla filtros para espacios.
 */
export const spaceFiltersSchema = z.object({
  q: z.string().trim().max(120).optional(),
  kind: spaceKindSchema.optional(),
  status: spaceStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(25),
});

export type SpaceCreateInput = z.infer<typeof spaceCreateSchema>;
export type SpaceUpdateInput = z.infer<typeof spaceUpdateSchema>;
export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;
export type SpaceFiltersInput = z.infer<typeof spaceFiltersSchema>;
