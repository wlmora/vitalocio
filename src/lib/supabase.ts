import { createServerClient } from '@supabase/ssr';
import type { APIContext } from 'astro';
import { getEnv } from './env';
import type { Database } from './database.types';

/**
 * Cliente único de Supabase — solo lado servidor.
 *
 * Reglas (spec 02 §10.2):
 * - No existe `createBrowserClient`: el navegador nunca ve tokens ni claves.
 * - La sesión vive en cookies `HttpOnly`, `SameSite=Lax` y `Secure` en
 *   producción, escritas por el middleware.
 * - `flowType: 'pkce'` para OAuth y magic link.
 * - Un cliente por petición, guardado en `Astro.locals.supabase`.
 *
 * Nota de implementación (Astro 7 / `@supabase/ssr` 0.12):
 * - `Astro.cookies` no expone `getAll()`; los pares se leen de la cabecera
 *   `Cookie` de la petición, decodificados igual que hace Astro.
 * - `setAll` recibe además las cabeceras anti-caché que Supabase exige cuando
 *   escribe cookies de sesión. En Astro 7 `APIContext` ya no expone
 *   `context.response` (solo existe `Astro.response` dentro de páginas), así
 *   que se acumulan aquí y el middleware las traslada a la respuesta con
 *   `applySupabaseCacheHeaders()` después de `next()`.
 */
type SupabaseRequestContext = Pick<APIContext, 'cookies' | 'request'>;

interface RequestCookie {
  name: string;
  value: string;
}

/**
 * Cabeceras anti-caché pendientes, indexadas por el `Request` de la petición.
 *
 * Supabase las entrega solo en la primera escritura de cookies de un cliente;
 * un cliente reutilizado entre peticiones dejaría las respuestas siguientes
 * sin ellas, de modo que el holder vive y muere con la petición. Se indexa por
 * `request` (referencia estable) para que sobreviva a un desestructurado del
 * contexto.
 */
const pendingCacheHeaders = new WeakMap<Request, Headers>();

/**
 * Lee la cabecera `Cookie` de la petición. Los valores llegan percent-encoded
 * (así los serializa el paquete `cookie`); se decodifican con el mismo
 * comportamiento por defecto de `Astro.cookies.get()`.
 */
function readRequestCookies(header: string | null): RequestCookie[] {
  if (!header) return [];

  const cookies: RequestCookie[] = [];

  for (const part of header.split(';')) {
    const pair = part.trim();
    if (pair === '') continue;

    const separator = pair.indexOf('=');
    if (separator < 1) continue;

    const name = pair.slice(0, separator).trim();
    if (name === '') continue;

    const rawValue = pair.slice(separator + 1);
    let value = rawValue;
    try {
      value = decodeURIComponent(rawValue);
    } catch {
      // Valor mal formado: se conserva tal cual llega.
      value = rawValue;
    }

    cookies.push({ name, value });
  }

  return cookies;
}

export function createSupabaseServerClient(context: SupabaseRequestContext) {
  const { cookies, request } = context;
  const env = getEnv();

  return createServerClient<Database>(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => readRequestCookies(request.headers.get('cookie')),
      setAll: (items, headers) => {
        for (const { name, value, options } of items) {
          cookies.set(name, value, {
            domain: options.domain,
            path: '/',
            expires: options.expires,
            maxAge: options.maxAge,
            httpOnly: true,
            sameSite: 'lax',
            secure: getEnv().NODE_ENV === 'production',
          });
        }

        let holder = pendingCacheHeaders.get(request);
        if (!holder) {
          holder = new Headers();
          pendingCacheHeaders.set(request, holder);
        }
        for (const [key, value] of Object.entries(headers)) {
          holder.set(key, value);
        }
      },
    },
    auth: {
      flowType: 'pkce',
      detectSessionInUrl: false,
      persistSession: true,
      autoRefreshToken: true,
    },
  });
}

/**
 * Traslada a `response` las cabeceras anti-caché acumuladas por
 * `createSupabaseServerClient` durante la petición.
 *
 * Debe llamarse desde el middleware sobre la respuesta devuelta por `next()`:
 * `Cache-Control: private, no-cache, no-store, must-revalidate, max-age=0`,
 * `Expires: 0` y `Pragma: no-cache`. Sin ella, un CDN o proxy podría servir
 * una cookie de sesión a otro usuario.
 */
export function applySupabaseCacheHeaders(
  context: SupabaseRequestContext,
  response: Response,
): void {
  const holder = pendingCacheHeaders.get(context.request);
  if (!holder) return;

  holder.forEach((value, key) => {
    response.headers.set(key, value);
  });
}

export type SupabaseServerClient = ReturnType<typeof createSupabaseServerClient>;
