import { z } from 'zod';
import { slugSchema } from './common';
import { userCategorySchema } from './profile';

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
