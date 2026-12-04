import { onBeforeUnmount, ref } from 'vue';
import { isApiErrorCode } from '../api-contract';
import type { ApiErrorCode } from '../api-contract';

/**
 * Cliente HTTP tipado de las islas (spec 02 §11.6).
 *
 * - `request<T>(url, init)` parsea la envolvente `{ ok, data } | { ok, error }`
 *   y devuelve `data` o lanza `ApiRequestError`.
 * - `credentials: 'same-origin'` siempre: las cookies de sesión viajan.
 * - Aborta la petición en curso al desmontar la isla.
 * - Sin Supabase en el bundle: todo pasa por `/api/admin/*`.
 */

export type ApiFailureCode = ApiErrorCode | 'network' | 'aborted';

export class ApiRequestError extends Error {
  readonly code: ApiFailureCode;
  readonly status: number;
  readonly fields?: Record<string, string[]>;

  constructor(
    code: ApiFailureCode,
    message: string,
    status: number,
    fields?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = code;
    this.status = status;
    this.fields = fields;
  }
}

const STATUS_FALLBACK: Readonly<Record<number, ApiErrorCode>> = {
  400: 'validation_error',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  429: 'rate_limited',
};

function fallbackCode(status: number): ApiErrorCode {
  return STATUS_FALLBACK[status] ?? 'internal_error';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Extrae `data` o lanza `ApiRequestError` a partir de la envolvente. */
function unwrap<T>(body: unknown, status: number): T {
  if (isRecord(body) && 'ok' in body) {
    if (body.ok === true && 'data' in body) return body.data as T;

    if (body.ok === false && isRecord(body.error)) {
      const raw = body.error;
      const code = isApiErrorCode(raw.code) ? raw.code : fallbackCode(status);
      const message = typeof raw.message === 'string' && raw.message.length > 0
        ? raw.message
        : 'No pudimos completar la solicitud. Inténtalo de nuevo.';
      const fields = isRecord(raw.fields)
        ? Object.fromEntries(
            Object.entries(raw.fields).filter(
              (entry): entry is [string, string[]] =>
                Array.isArray(entry[1]) && entry[1].every((item) => typeof item === 'string'),
            ),
          )
        : undefined;
      throw new ApiRequestError(code, message, status, fields);
    }
  }

  throw new ApiRequestError(
    fallbackCode(status),
    status >= 500
      ? 'No pudimos contactar al servidor. Inténtalo de nuevo.'
      : 'Respuesta inesperada del servidor.',
    status,
  );
}

export function useApi() {
  const pending = ref(false);
  let controller: AbortController | null = null;

  onBeforeUnmount(() => {
    controller?.abort();
    controller = null;
  });

  async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
    controller?.abort();
    const ac = new AbortController();
    controller = ac;
    pending.value = true;

    try {
      let response: Response;
      try {
        const headers = new Headers(init.headers);
        if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
        response = await fetch(url, {
          credentials: 'same-origin',
          ...init,
          headers,
          signal: ac.signal,
        });
      } catch {
        if (ac.signal.aborted) {
          throw new ApiRequestError('aborted', 'Petición cancelada', 0);
        }
        throw new ApiRequestError(
          'network',
          'No pudimos contactar al servidor. Inténtalo de nuevo.',
          0,
        );
      }

      const body: unknown = await response.json().catch(() => null);
      return unwrap<T>(body, response.status);
    } finally {
      if (controller === ac) {
        controller = null;
        pending.value = false;
      }
    }
  }

  return { pending, request };
}
