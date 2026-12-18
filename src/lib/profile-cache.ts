import type { AstroCookies } from 'astro';
import type { Database } from './database.types';
import { getEnv } from './env';

/**
 * Caché firmada del perfil de sesión (optimización de 1B.10, T-003 §4.3).
 *
 * `ensure_profile()` es idempotente, pero en cada navegación privada costaba
 * un round-trip extra a Supabase (middleware + `getUser()` + RPC). Como el
 * perfil solo cambia por acciones administrativas puntuales, se cachea una
 * copia mínima durante `TTL_SECONDS` en una cookie `HttpOnly` firmada con
 * HMAC-SHA256.
 *
 * Seguridad:
 * - El secreto es `PROFILE_COOKIE_SECRET` (secreto de Worker/.dev.vars) y es
 *   estable entre isolates: una cookie emitida por una instancia sigue siendo
 *   válida en otra. Rotarlo solo invalida la caché (vuelve a llamar a
 *   `ensure_profile()`), nunca la sesión Supabase.
 * - La firma usa Web Crypto (`crypto.subtle`, HMAC-SHA256) y verificación
 *   constante con `subtle.verify`, con APIs Web nativas para correr en
 *   Cloudflare Workers y Node/CI sin dependencias de Node.
 * - La firma impide que un usuario autenticado se fabrique un perfil con
 *   `role = 'admin'`; el `uid` liga la cookie a la sesión de `getUser()`.
 * - La cookie es `HttpOnly`, `SameSite=Lax`, `Secure` en producción y con
 *   `maxAge` corto. `getUser()` sigue validando la sesión en cada petición.
 */

/** Perfil mínimo que consumen el middleware, `AdminLayout` y `/acceso`. */
export type SessionProfile = Pick<
  Database['public']['Tables']['profiles']['Row'],
  'id' | 'role' | 'categories' | 'account_status' | 'first_name' | 'last_name' | 'email'
>;

/** Categorías válidas de `profiles.categories` (spec 03 §4.2). */
const SESSION_CATEGORIES = ['member', 'host_partner', 'corporate_client'] as const;

interface CachedProfilePayload {
  v: 2;
  uid: string;
  exp: number;
  profile: SessionProfile;
}

const COOKIE_NAME = 'vc_profile';
// v1 no llevaba `categories`: subir la versión invalida las copias viejas
// y fuerza un `ensure_profile()` que las reescribe con el nuevo esquema.
const COOKIE_VERSION = 2;
const TTL_SECONDS = 120;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

interface CachedSigningKey {
  secret: string;
  key: Promise<CryptoKey>;
}

let cachedSigningKey: CachedSigningKey | null = null;

function getSigningKey(secret: string): Promise<CryptoKey> {
  if (cachedSigningKey === null || cachedSigningKey.secret !== secret) {
    cachedSigningKey = {
      secret,
      key: globalThis.crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign', 'verify'],
      ),
    };
  }
  return cachedSigningKey.key;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function signPayload(payload: string, secret: string): Promise<string> {
  const key = await getSigningKey(secret);
  const signature = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return bytesToBase64Url(new Uint8Array(signature));
}

async function verifyPayloadSignature(
  payload: string,
  signature: string,
  secret: string,
): Promise<boolean> {
  try {
    const key = await getSigningKey(secret);
    return await globalThis.crypto.subtle.verify(
      'HMAC',
      key,
      base64UrlToBytes(signature),
      encoder.encode(payload),
    );
  } catch {
    return false;
  }
}

function isSessionProfile(value: unknown): value is SessionProfile {
  if (typeof value !== 'object' || value === null) return false;
  const profile = value as Record<string, unknown>;
  return (
    typeof profile.id === 'string' &&
    (profile.role === 'admin' || profile.role === 'user') &&
    Array.isArray(profile.categories) &&
    profile.categories.every(
      (category) =>
        typeof category === 'string' &&
        (SESSION_CATEGORIES as readonly string[]).includes(category),
    ) &&
    (profile.account_status === 'active' ||
      profile.account_status === 'unclaimed' ||
      profile.account_status === 'suspended') &&
    typeof profile.first_name === 'string' &&
    typeof profile.last_name === 'string' &&
    (profile.email === null || typeof profile.email === 'string')
  );
}

function isCachedPayload(value: unknown): value is CachedProfilePayload {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Record<string, unknown>;
  return (
    payload.v === COOKIE_VERSION &&
    typeof payload.uid === 'string' &&
    typeof payload.exp === 'number' &&
    isSessionProfile(payload.profile)
  );
}

/** Extrae la copia mínima de una fila completa de `profiles`. */
export function toSessionProfile(
  row: Pick<
    Database['public']['Tables']['profiles']['Row'],
    'id' | 'role' | 'categories' | 'account_status' | 'first_name' | 'last_name' | 'email'
  >,
): SessionProfile {
  return {
    id: row.id,
    role: row.role,
    categories: [...row.categories],
    account_status: row.account_status,
    first_name: row.first_name,
    last_name: row.last_name,
    email: row.email,
  };
}

/** Lee la caché si es válida, pertenece al usuario y no ha expirado. */
export async function readSessionProfile(
  cookies: AstroCookies,
  userId: string,
): Promise<SessionProfile | null> {
  const raw = cookies.get(COOKIE_NAME)?.value;
  if (!raw) return null;

  const separator = raw.lastIndexOf('.');
  if (separator <= 0) return null;

  const payload = raw.slice(0, separator);
  const signature = raw.slice(separator + 1);
  const secret = getEnv().PROFILE_COOKIE_SECRET;
  if (!(await verifyPayloadSignature(payload, signature, secret))) return null;

  try {
    const parsed: unknown = JSON.parse(decoder.decode(base64UrlToBytes(payload)));
    if (!isCachedPayload(parsed)) return null;
    if (parsed.uid !== userId) return null;
    if (parsed.exp <= Math.floor(Date.now() / 1000)) return null;
    return parsed.profile;
  } catch {
    return null;
  }
}

/** Guarda la copia mínima del perfil para las próximas peticiones. */
export async function writeSessionProfile(
  cookies: AstroCookies,
  userId: string,
  profile: SessionProfile,
): Promise<void> {
  const env = getEnv();
  const payload: CachedProfilePayload = {
    v: COOKIE_VERSION,
    uid: userId,
    exp: Math.floor(Date.now() / 1000) + TTL_SECONDS,
    profile,
  };
  const encoded = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await signPayload(encoded, env.PROFILE_COOKIE_SECRET);

  cookies.set(COOKIE_NAME, `${encoded}.${signature}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
    maxAge: TTL_SECONDS,
  });
}

/** Elimina la caché (logout o sesión ausente) para no mostrar datos viejos. */
export async function clearSessionProfile(cookies: AstroCookies): Promise<void> {
  if (cookies.get(COOKIE_NAME)) {
    cookies.delete(COOKIE_NAME, { path: '/' });
  }
}
