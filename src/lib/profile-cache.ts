import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { AstroCookies } from 'astro';
import type { Database } from './database.types';
import { env } from './env';

/**
 * Caché firmada del perfil de sesión (optimización de 1B.10).
 *
 * `ensure_profile()` es idempotente, pero en cada navegación privada costaba
 * un round-trip extra a Supabase (middleware + `getUser()` + RPC). Como el
 * perfil solo cambia por acciones administrativas puntuales, se cachea una
 * copia mínima durante `TTL_SECONDS` en una cookie `HttpOnly` firmada con
 * HMAC-SHA256.
 *
 * Seguridad:
 * - El secreto se genera aleatoriamente al arrancar el proceso y nunca sale
 *   del servidor. Un reinicio solo invalida la caché (vuelve a llamar a
 *   `ensure_profile()`), nunca la sesión.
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
const SECRET = randomBytes(32);

function sign(payload: string): string {
  return createHmac('sha256', SECRET).update(payload).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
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
export function readSessionProfile(
  cookies: AstroCookies,
  userId: string,
): SessionProfile | null {
  const raw = cookies.get(COOKIE_NAME)?.value;
  if (!raw) return null;

  const separator = raw.lastIndexOf('.');
  if (separator <= 0) return null;

  const payload = raw.slice(0, separator);
  const signature = raw.slice(separator + 1);
  if (!safeEqual(signature, sign(payload))) return null;

  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!isCachedPayload(parsed)) return null;
    if (parsed.uid !== userId) return null;
    if (parsed.exp <= Math.floor(Date.now() / 1000)) return null;
    return parsed.profile;
  } catch {
    return null;
  }
}

/** Guarda la copia mínima del perfil para las próximas peticiones. */
export function writeSessionProfile(
  cookies: AstroCookies,
  userId: string,
  profile: SessionProfile,
): void {
  const payload: CachedProfilePayload = {
    v: COOKIE_VERSION,
    uid: userId,
    exp: Math.floor(Date.now() / 1000) + TTL_SECONDS,
    profile,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');

  cookies.set(COOKIE_NAME, `${encoded}.${sign(encoded)}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
    maxAge: TTL_SECONDS,
  });
}

/** Elimina la caché (logout o sesión ausente) para no mostrar datos viejos. */
export function clearSessionProfile(cookies: AstroCookies): void {
  if (cookies.get(COOKIE_NAME)) {
    cookies.delete(COOKIE_NAME, { path: '/' });
  }
}
