/**
 * Contrato JSON de los endpoints `src/pages/api/**` (spec 02 §12.1).
 *
 * Vive en un archivo neutral (sin importar `astro`, `zod` ni `env`) para que
 * las islas Vue puedan importar los tipos y las clases de error sin arrastrar
 * código de servidor al bundle del cliente.
 */

export type ApiSuccess<T> = { ok: true; data: T };

export type ApiErrorCode =
  | 'validation_error'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'capacity_exceeded'
  | 'space_time_conflict'
  | 'plan_exhausted'
  | 'plan_max_members_exceeded'
  | 'invalid_transition'
  | 'rate_limited'
  | 'internal_error';

export type ApiError = {
  ok: false;
  error: {
    code: ApiErrorCode;
    message: string;
    fields?: Record<string, string[]>;
  };
};

/** Todos los códigos válidos, para validar sin tipos abiertos al parsear respuestas. */
export const API_ERROR_CODES: readonly ApiErrorCode[] = [
  'validation_error',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
  'capacity_exceeded',
  'space_time_conflict',
  'plan_exhausted',
  'plan_max_members_exceeded',
  'invalid_transition',
  'rate_limited',
  'internal_error',
];

export function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return typeof value === 'string' && (API_ERROR_CODES as readonly string[]).includes(value);
}

/**
 * Error de validación lanzado por las islas al recibir un `400` con `fields`.
 * `useForm().submit()` lo captura y reparte los mensajes por campo.
 */
export class ApiFormError extends Error {
  readonly fields: Record<string, string[]>;

  constructor(message: string, fields: Record<string, string[]> = {}) {
    super(message);
    this.name = 'ApiFormError';
    this.fields = fields;
  }
}

/** `true` si el error transporta errores por campo (`ApiFormError`, `ApiRequestError`, …). */
export function errorHasFields(error: unknown): error is { fields: Record<string, string[]> } {
  if (typeof error !== 'object' || error === null || !('fields' in error)) return false;
  const { fields } = error as { fields: unknown };
  if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) return false;
  return Object.values(fields as Record<string, unknown>).every(
    (value) => Array.isArray(value) && value.every((item) => typeof item === 'string'),
  );
}
