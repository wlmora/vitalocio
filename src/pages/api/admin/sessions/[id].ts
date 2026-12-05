import type { APIRoute } from 'astro';
import { ApiHttpError, apiSuccess, readJson } from '../../../../lib/api';
import { adminRoute, mapPostgresError, requireUuid } from '../../../../lib/admin';
import {
  SESSION_SELECT,
  toSessionDto,
} from '../../../../lib/admin-portfolio';
import type { Database } from '../../../../lib/database.types';
import { serviceSessionUpdateSchema } from '../../../../lib/schemas';

export const prerender = false;

type SessionPatch = Database['public']['Tables']['service_sessions']['Update'];

const MAX_SESSION_MS = 48 * 60 * 60 * 1000;

/** Texto opcional ausente → omitir la columna; vacío → `null`. */
function textOrNull(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  return value === '' ? null : value;
}

/**
 * `PATCH /api/admin/sessions/[id]` — reprograma horarios, espacio,
 * aforo o notas (spec 02 §12.4).
 *
 * - Se valida el rango combinado (inicio actualizado + fin actualizado)
 *   antes de tocar la base: `ends_at > starts_at` y máximo 48 h.
 * - `status: 'cancelled'` está bloqueado aquí: cancelar exige el motivo y
 *   la RPC `admin_cancel_service_session`, que además cancela las reservas
 *   asociadas (§9.3). Este endpoint sí admite `scheduled` y `completed`.
 * - El solape de espacio lo revalida la base → `space_time_conflict`.
 */
export const PATCH: APIRoute = adminRoute(
  async (context) => {
    const id = requireUuid(context.params.id, 'Sesión no encontrada');
    const input = serviceSessionUpdateSchema.parse(await readJson(context.request));

    if (input.status === 'cancelled') {
      throw new ApiHttpError(
        'invalid_transition',
        'Para cancelar usa el flujo de cancelación con motivo',
      );
    }

    if (
      input.startsAt === undefined &&
      input.endsAt === undefined &&
      input.capacityOverride === undefined &&
      input.spaceId === undefined &&
      input.notes === undefined &&
      input.status === undefined
    ) {
      throw new ApiHttpError('validation_error', 'Nada que actualizar');
    }

    const { data: current, error: fetchError } = await context.locals.supabase
      .from('service_sessions')
      .select('id, starts_at, ends_at')
      .eq('id', id)
      .maybeSingle();
    if (fetchError) throw mapPostgresError(fetchError);
    if (!current) throw new ApiHttpError('not_found', 'Sesión no encontrada');

    const nextStarts = input.startsAt ?? current.starts_at;
    const nextEnds = input.endsAt ?? current.ends_at;
    const startTime = new Date(nextStarts).getTime();
    const endTime = new Date(nextEnds).getTime();

    if (endTime <= startTime) {
      throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
        endsAt: ['La hora de fin debe ser posterior al inicio'],
      });
    }
    if (endTime - startTime > MAX_SESSION_MS) {
      throw new ApiHttpError('validation_error', 'Revisa los datos enviados', {
        endsAt: ['La sesión no puede durar más de 48 horas'],
      });
    }

    const patch: SessionPatch = {};
    if (input.startsAt !== undefined) patch.starts_at = input.startsAt;
    if (input.endsAt !== undefined) patch.ends_at = input.endsAt;
    if (input.capacityOverride !== undefined) patch.capacity_override = input.capacityOverride;
    if (input.spaceId !== undefined) patch.space_id = input.spaceId;
    if (input.notes !== undefined) patch.notes = textOrNull(input.notes);
    if (input.status !== undefined) patch.status = input.status;

    const { data, error } = await context.locals.supabase
      .from('service_sessions')
      .update(patch)
      .eq('id', id)
      .select(SESSION_SELECT)
      .maybeSingle();

    if (error) throw mapPostgresError(error);
    if (!data) throw new ApiHttpError('not_found', 'Sesión no encontrada');

    return apiSuccess(toSessionDto(data));
  },
  { mutation: true },
);
