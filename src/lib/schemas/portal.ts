import { z } from 'zod';
import { isoDateSchema, optionalText, slugSchema } from './common';
import { guardianRelationshipSchema } from './guardian';
import { documentTypeSchema, userCategorySchema } from './profile';

/**
 * Esquemas del portal (spec 03 §14).
 *
 * - Los nombres viajan en camelCase; las RPCs reciben snake_case en el
 *   endpoint.
 * - Ningún esquema expone `role`, `auth_user_id` ni `account_status`.
 * - La validación de negocio (categoría, relación, plan, cupo) vive en la
 *   base; Zod solo valida forma y límites.
 *
 * El archivo se amplía por subfase: 1C.2 añade la intención de login;
 * 1C.4/1C.5 añaden reservas, intenciones de portal y filtros admin.
 */

/**
 * Parámetros de intención que la landing propaga a `/acceso`
 * (spec 03 §11.1): `?intent=member|host_partner|corporate_client&service=<slug>`.
 *
 * Cada campo usa `.catch(undefined)` para que **un valor inválido se ignore
 * individualmente** sin tirar el campo válido al lado (regla §11.1: “un
 * valor inválido se ignora”).
 */
export const loginIntentSchema = z.object({
  intent: userCategorySchema.optional().catch(undefined),
  service: slugSchema.optional().catch(undefined),
});

export type LoginIntentParams = z.infer<typeof loginIntentSchema>;

/**
 * `POST /api/portal/dependents` (spec 03 §13.4, §14.1).
 *
 * - `notes` es logística, no historia clínica (máx. 500; la base rechaza
 *   contenido clínico en su propia validación).
 * - Debe existir **correo** o **tipo + número de documento**: así el
 *   `user_register_dependent` puede deduplicar perfiles existentes
 *   (`dependent_contact_required` / `dependent_document_pair_required`).
 * - `birthDate` es `YYYY-MM-DD` (la RPC lo recibe como `date`).
 */
export const portalDependentCreateSchema = z
  .object({
    firstName: z.string().trim().min(1).max(120),
    lastName: z.string().trim().min(1).max(120),
    relationship: guardianRelationshipSchema,
    email: z.email().max(254).optional().nullable(),
    phone: z.string().trim().max(30).optional().nullable(),
    documentType: documentTypeSchema.optional().nullable(),
    documentNumber: z.string().trim().max(40).optional().nullable(),
    birthDate: isoDateSchema.optional().nullable(),
    notes: optionalText(500),
  })
  .refine(
    (value) =>
      Boolean(value.email) ||
      (Boolean(value.documentType) && Boolean(value.documentNumber)),
    {
      message: 'Indica al menos un correo o el tipo y número de documento',
      path: ['email'],
    },
  );

export type PortalDependentCreateInput = z.infer<typeof portalDependentCreateSchema>;
