/**
 * Saneo del parámetro `next` (spec 02 §10.4, regla 3).
 *
 * Solo se aceptan destinos bajo `/admin`: sin `//`, `\`, `:` ni caracteres
 * de control (bloquean `//evil.com`, `javascript:` y redirecciones a otro
 * origen). Cualquier otro valor cae a `/acceso`.
 */

/** Ruta privada por defecto tras iniciar sesión. */
export const ADMIN_PATH = '/admin';

/** Ruta pública de acceso. */
export const LOGIN_PATH = '/acceso';

/** `true` si el string contiene caracteres de control (0-31 o 127). */
function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

export function sanitizeNext(raw: string | null | undefined): string {
  if (!raw) return LOGIN_PATH;

  const isAdminPath =
    raw === '/admin' ||
    raw.startsWith('/admin/') ||
    raw.startsWith('/admin?') ||
    raw.startsWith('/admin#');
  if (!isAdminPath) return LOGIN_PATH;

  if (raw.includes('\\') || raw.includes(':') || raw.includes('..')) return LOGIN_PATH;
  if (hasControlChars(raw)) return LOGIN_PATH;

  return raw;
}
