import { z } from 'zod';
import { copSchema, isoDateSchema, isoDateTimeSchema, optionalText, uuidSchema } from './common';

/**
 * Esquemas de `corporate_campaigns` y `campaign_activities` (spec 02 §13.8).
 *
 * - El titular (`corporateProfileId`) debe tener la categoría
 *   `corporate_client`: lo garantiza el trigger `validate_campaign_owner`
 *   (§6.6) y aquí solo se exige el UUID.
 * - `campaignActivityCreateSchema` refina las dos reglas de §12.6 que la
 *   base también cubre (`ends_at > starts_at` y `space_id` **o**
 *   `location_text`): el error temprano llega en español y por campo, sin
 *   esperar al round-trip con Postgres.
 * - El rango de la actividad dentro el de la campaña (en `America/Bogota`)
 *   lo valida el trigger `validate_activity_dates` y lo anticipa el
 *   endpoint con la misma conversión `bogotaDate()`.
 */

export const campaignStatusSchema = z.enum(['draft', 'active', 'completed', 'cancelled']);
export const activityStatusSchema = z.enum(['scheduled', 'completed', 'cancelled']);

const campaignFields = z.object({
  corporateProfileId: uuidSchema,
  name: z.string().trim().min(3).max(200),
  description: optionalText(8000),
  status: campaignStatusSchema.default('draft'),
  startsOn: isoDateSchema,
  endsOn: isoDateSchema,
  budgetCop: copSchema.optional().nullable(),
  spaceId: uuidSchema.optional().nullable(),
});

export const campaignCreateSchema = campaignFields.refine(
  (value) => new Date(value.endsOn) >= new Date(value.startsOn),
  { message: 'La campaña no puede terminar antes de iniciar', path: ['endsOn'] },
);

export const campaignUpdateSchema = z.object({
  corporateProfileId: uuidSchema.optional(),
  name: z.string().trim().min(3).max(200).optional(),
  description: optionalText(8000),
  status: campaignStatusSchema.optional(),
  startsOn: isoDateSchema.optional(),
  endsOn: isoDateSchema.optional(),
  budgetCop: copSchema.optional().nullable(),
  spaceId: uuidSchema.optional().nullable(),
});

const campaignActivityFields = z.object({
  title: z.string().trim().min(3).max(200),
  description: optionalText(4000),
  serviceId: uuidSchema.optional().nullable(),
  spaceId: uuidSchema.optional().nullable(),
  locationText: optionalText(300),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  capacity: z.number().int().min(1).max(5000).optional().nullable(),
  status: activityStatusSchema.default('scheduled'),
});

export const campaignActivityCreateSchema = campaignActivityFields
  .refine((value) => new Date(value.endsAt) > new Date(value.startsAt), {
    message: 'La hora de fin debe ser posterior al inicio',
    path: ['endsAt'],
  })
  .refine((value) => value.spaceId != null || (value.locationText?.length ?? 0) >= 3, {
    message: 'Indica un espacio o una ubicación',
    path: ['locationText'],
  });

export const campaignActivityUpdateSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  description: optionalText(4000),
  serviceId: uuidSchema.optional().nullable(),
  spaceId: uuidSchema.optional().nullable(),
  locationText: optionalText(300),
  startsAt: isoDateTimeSchema.optional(),
  endsAt: isoDateTimeSchema.optional(),
  capacity: z.number().int().min(1).max(5000).optional().nullable(),
  status: activityStatusSchema.optional(),
});

/**
 * Filtros de `GET /api/admin/campaigns` (spec §12.6: estado, cliente y
 * fechas + paginación §12.1). `from`/`to` filtran por solape con el rango
 * de la campaña (`ends_on >= from AND starts_on <= to`), el mismo
 * criterio semántico de "campañas que tocan ese periodo".
 */
export const campaignFiltersSchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    status: campaignStatusSchema.optional(),
    corporateProfileId: uuidSchema.optional(),
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    perPage: z.coerce.number().int().min(1).max(100).default(25),
  })
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: 'El rango de fechas está invertido',
    path: ['from'],
  });

/** Filtros de `GET /api/admin/campaigns/[id]/activities` (historial por estado). */
export const campaignActivityFiltersSchema = z.object({
  status: activityStatusSchema.optional(),
});

export type CampaignStatusValue = z.infer<typeof campaignStatusSchema>;
export type ActivityStatusValue = z.infer<typeof activityStatusSchema>;
export type CampaignCreateInput = z.infer<typeof campaignCreateSchema>;
export type CampaignUpdateInput = z.infer<typeof campaignUpdateSchema>;
export type CampaignActivityCreateInput = z.infer<typeof campaignActivityCreateSchema>;
export type CampaignActivityUpdateInput = z.infer<typeof campaignActivityUpdateSchema>;
export type CampaignFiltersInput = z.infer<typeof campaignFiltersSchema>;
export type CampaignActivityFiltersInput = z.infer<typeof campaignActivityFiltersSchema>;
