import type { APIContext, APIRoute } from 'astro';
import { ZodError } from 'zod';
import { env } from './env';

/**
 * Convenciones de los endpoints `src/pages/api/**` (spec 02 §12.1).
 *
 * - Todo responde JSON con envolvente `{ ok, data }` / `{ ok, error }`.
 * - `Cache-Control: no-store` en todas las respuestas.
 * - `Origin`/`Sec-Fetch-Site` validados en mutaciones (`assertSameOrigin`).
 * - `apiRoute` centraliza el mapeo de errores: `ZodError` → 400 con los
 *   mensajes en español de cada campo; cualquier fallo no previsto → 500
 *   genérico (los detalles solo van al log del servidor).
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

const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  validation_error: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  capacity_exceeded: 409,
  space_time_conflict: 409,
  plan_exhausted: 409,
  plan_max_members_exceeded: 409,
  invalid_transition: 409,
  rate_limited: 429,
  internal_error: 500,
};

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
} as const;

/** Respuesta de éxito: `{ ok: true, data }`. */
export function apiSuccess<T>(data: T, init?: ResponseInit): Response {
  return new Response(JSON.stringify({ ok: true, data } satisfies ApiSuccess<T>), {
    status: 200,
    ...init,
    headers: { ...JSON_HEADERS, ...init?.headers },
  });
}

/** Respuesta de error: `{ ok: false, error }` con el status correspondiente al código. */
export function apiError(
  code: ApiErrorCode,
  message: string,
  fields?: Record<string, string[]>,
): Response {
  const body: ApiError = { ok: false, error: { code, message, ...(fields ? { fields } : {}) } };
  return new Response(JSON.stringify(body), {
    status: STATUS_BY_CODE[code],
    headers: JSON_HEADERS,
  });
}

/** Error lanzado por los handlers; `apiRoute` lo convierte en su respuesta JSON. */
export class ApiHttpError extends Error {
  readonly code: ApiErrorCode;
  readonly fields?: Record<string, string[]>;

  constructor(code: ApiErrorCode, message: string, fields?: Record<string, string[]>) {
    super(message);
    this.name = 'ApiHttpError';
    this.code = code;
    this.fields = fields;
  }
}

/**
 * Validación CSRF de mutaciones (spec 02 §12.1): el `Origin`, cuando existe,
 * debe ser `APP_URL`; `Sec-Fetch-Site`, cuando existe, `same-origin` o `none`.
 * Lanza `ApiHttpError('forbidden')` si algo no cuadra.
 */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get('Origin');
  if (origin !== null && origin !== env.APP_URL) {
    throw new ApiHttpError('forbidden', 'Origen no permitido');
  }

  const site = request.headers.get('Sec-Fetch-Site');
  if (site !== null && site !== 'same-origin' && site !== 'none') {
    throw new ApiHttpError('forbidden', 'Origen no permitido');
  }
}

/** Lee el cuerpo JSON de la petición; lo inválido es un 400. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiHttpError('validation_error', 'El cuerpo debe ser JSON válido');
  }
}

/**
 * Envuelve un handler de endpoint: convierte `ApiHttpError`, `ZodError`
 * (→ 400 con `fields` en español) y cualquier excepción no prevista
 * (→ 500 genérico, detalle solo en el log) en respuestas del contrato.
 */
export function apiRoute(
  handler: (context: APIContext) => Response | Promise<Response>,
): APIRoute {
  return async (context) => {
    try {
      return await handler(context);
    } catch (error) {
      if (error instanceof ApiHttpError) {
        return apiError(error.code, error.message, error.fields);
      }
      if (error instanceof ZodError) {
        const fields: Record<string, string[]> = {};
        for (const issue of error.issues) {
          const key = issue.path.length > 0 ? issue.path.join('.') : '_';
          (fields[key] ??= []).push(issue.message);
        }
        return apiError('validation_error', 'Revisa los datos enviados', fields);
      }
      console.error('[api] Error no controlado:', error);
      return apiError('internal_error', 'Error interno del servidor');
    }
  };
}
