/**
 * Saneo del parámetro `next` y destinos de login (spec 02 §10.4, regla 3;
 * spec 03 §11.1–§11.4).
 *
 * Solo se aceptan destinos bajo `/admin` o `/mi-espacio`: sin `//`, `\`, `:`,
 * `..` ni caracteres de control (bloquean `//evil.com`, `javascript:`,
 * `/mi-espacio/../admin` y redirecciones a otro origen). Cualquier otro valor
 * cae a `/acceso`.
 */

import type { SessionProfile } from './profile-cache';

/** Ruta privada por defecto tras iniciar sesión (panel). */
export const ADMIN_PATH = '/admin';

/** Ruta pública de acceso. */
export const LOGIN_PATH = '/acceso';

/** Ruta por defecto del portal tras iniciar sesión (spec 03 §11.4). */
export const PORTAL_PATH = '/mi-espacio';

/** Rutas del portal que acepta `buildPortalNext`. */
export type PortalPath = '/mi-espacio' | `/mi-espacio${string}`;

const ALLOWED_PREFIXES = ['/admin', PORTAL_PATH] as const;

/** `true` si el string contiene caracteres de control (0-31 o 127). */
function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function isAllowedPath(raw: string): boolean {
  return ALLOWED_PREFIXES.some(
    (prefix) =>
      raw === prefix ||
      raw.startsWith(`${prefix}/`) ||
      raw.startsWith(`${prefix}?`) ||
      raw.startsWith(`${prefix}#`),
  );
}

/** `true` si `raw` es una ruta interna del portal (`/mi-espacio…`). */
export function isPortalPath(raw: string): raw is PortalPath {
  return (
    raw === PORTAL_PATH ||
    raw.startsWith(`${PORTAL_PATH}/`) ||
    raw.startsWith(`${PORTAL_PATH}?`) ||
    raw.startsWith(`${PORTAL_PATH}#`)
  );
}

export function sanitizeNext(raw: string | null | undefined): string {
  if (!raw) return LOGIN_PATH;
  if (!isAllowedPath(raw)) return LOGIN_PATH;
  if (raw.includes('\\') || raw.includes(':') || raw.includes('//') || raw.includes('..')) {
    return LOGIN_PATH;
  }
  if (hasControlChars(raw)) return LOGIN_PATH;
  return raw;
}

/**
 * Construye el `next` interno del portal con la intención de login
 * (spec 03 §11.1): `/mi-espacio?intent=member&service=meditacion`.
 *
 * `path` debe venir saneado de `sanitizeNext()` (o ser `PORTAL_PATH`); se
 * parsea como URL relativa para no romper si ya trae query.
 */
export function buildPortalNext({
  intent,
  service,
  path = PORTAL_PATH,
}: {
  intent?: string | null;
  service?: string | null;
  path?: PortalPath;
}): string {
  const url = new URL(path, 'https://portal.local');
  if (intent) url.searchParams.set('intent', intent);
  if (service) url.searchParams.set('service', service);
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Destino después del login (spec 03 §11.4):
 *
 * - Admin activo → `/admin` (siempre, sin importar `next`).
 * - User activo → el `next` saneado si es del portal; si no, `/mi-espacio`.
 * - Sin perfil → `/acceso?error=profile`.
 * - Cuenta no activa → `/acceso?error=suspended`.
 */
export function resolveLanding(profile: SessionProfile | null, next: string | null): string {
  if (profile?.role === 'admin' && profile.account_status === 'active') {
    return ADMIN_PATH;
  }
  if (profile?.role === 'user' && profile.account_status === 'active') {
    const target = sanitizeNext(next);
    return isPortalPath(target) ? target : PORTAL_PATH;
  }
  if (!profile) return `${LOGIN_PATH}?error=profile`;
  return `${LOGIN_PATH}?error=suspended`;
}
