import type { UserCategory } from './admin-contract';
import { slugSchema } from './schemas/common';
import { userCategorySchema } from './schemas/profile';
import type { SupabaseServerClient } from './supabase';

/**
 * Intención de login propagada por `next` (spec 03 §11.3).
 *
 * La landing enlaza `/acceso?intent=…&service=…`; `/acceso` lo convierte en
 * un `next` del portal que viaja por OTP/OAuth hasta `verify`/`callback`,
 * que registran la intención con `user_record_intent(source = 'login')`.
 */

export type LoginIntent = {
  intent: UserCategory | null;
  service: string | null;
};

/**
 * Lee `intent`/`service` de un `next` ya saneado. Devuelve `null` si no hay
 * ningún valor válido: un parámetro inválido se ignora por separado
 * (spec 03 §11.1).
 */
export function parseLoginIntent(next: string | null): LoginIntent | null {
  if (!next) return null;
  const url = new URL(next, 'https://placeholder.local');
  const intent = userCategorySchema.safeParse(url.searchParams.get('intent'));
  const service = slugSchema.safeParse(url.searchParams.get('service'));
  if (!intent.success && !service.success) return null;
  return {
    intent: intent.success ? intent.data : null,
    service: service.success ? service.data : null,
  };
}

/**
 * Registra la intención del login. **Nunca bloquea el inicio de sesión**
 * (regla de oro spec 03 §11.3): cualquier fallo se registra en el log del
 * servidor y la persona entra igual.
 */
export async function recordLoginIntent(
  supabase: SupabaseServerClient,
  next: string | null,
): Promise<void> {
  try {
    const parsed = parseLoginIntent(next);
    if (!parsed) return;
    const { error } = await supabase.rpc('user_record_intent', {
      p_category: parsed.intent,
      p_service_slug: parsed.service,
      p_notes: null,
      p_source: 'login',
    });
    if (error) console.warn('[portal-intents]', error.message);
  } catch (err) {
    console.warn('[portal-intents]', err instanceof Error ? err.message : String(err));
  }
}
