import type { APIContext, APIRoute } from 'astro';
import { ZodError } from 'zod';
import type { ApiError, ApiErrorCode, ApiSuccess } from './api-contract';
import { getEnv } from './env';

/**
 * Convenciones de los endpoints `src/pages/api/**` (spec 02 §12.1).
 *
 * - Todo responde JSON con envolvente `{ ok, data }` / `{ ok, error }`.
 * - `Cache-Control: no-store` en todas las respuestas.
 * - `Origin`/`Sec-Fetch-Site` validados en mutaciones (`assertSameOrigin`).
 * - `apiRoute` centraliza el mapeo de errores: `ZodError` → 400 con los
 *   mensajes en español de cada campo; cualquier fallo no previsto → 500
 *   genérico (los detalles solo van al log del servidor).
 *
 * Los tipos de la envolvente viven en `api-contract.ts` (neutral, sin
 * dependencias de servidor) para que las islas Vue no importen este archivo.
 */

export type { ApiError, ApiErrorCode, ApiSuccess };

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
 * Validación CSRF de mutaciones (spec 02 §12.1): el `Origin`, cuando existe y
 * no es opaco, debe ser `APP_URL`; `Sec-Fetch-Site`, cuando existe, debe ser
 * `same-origin` o `none`.
 *
 * Navegadores móviles/WebViews pueden omitir `Origin` o enviarlo como `null`
 * en un `POST` same-origin. En ese caso se acepta solo si `Sec-Fetch-Site`
 * confirma `same-origin` o, como respaldo, el `Referer` pertenece a
 * `APP_URL`. Cualquier señal contradictoria (`Origin` distinto, `Referer`
 * cross-site o `Sec-Fetch-Site` cross-site) sigue lanzando `forbidden`.
 */
export function assertSameOrigin(request: Request): void {
  const env = getEnv();
  const origin = request.headers.get('Origin');
  const site = request.headers.get('Sec-Fetch-Site');
  const referer = request.headers.get('Referer');

  // Un Origin explícito y distinto de APP_URL nunca se permite (incluido si
  // Sec-Fetch-Site dice same-origin: defensa en profundidad).
  if (origin !== null && origin !== 'null' && origin !== env.APP_URL) {
    throw new ApiHttpError('forbidden', 'Origen no permitido');
  }
  if (site !== null && site !== 'same-origin' && site !== 'none') {
    throw new ApiHttpError('forbidden', 'Origen no permitido');
  }

  if (origin === env.APP_URL) return;

  // Origin ausente o `null`: validar el respaldo sin abrir CSRF cross-site.
  let refererOrigin: string | null = null;
  if (referer !== null) {
    try {
      refererOrigin = new URL(referer).origin;
    } catch {
      refererOrigin = null;
    }
  }
  const appOrigin = new URL(env.APP_URL).origin;
  const refererMatches = referer !== null && refererOrigin === appOrigin;
  if (referer !== null && !refererMatches) {
    throw new ApiHttpError('forbidden', 'Origen no permitido');
  }

  // `Origin: null` explícito exige una prueba de same-origin (Fetch Metadata
  // o Referer). Su ausencia junto con `Referer` válido se acepta; sin ninguna
  // cabecera se conserva la compatibilidad con clientes same-origin antiguos.
  if (origin === 'null' && site !== 'same-origin' && !refererMatches) {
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
