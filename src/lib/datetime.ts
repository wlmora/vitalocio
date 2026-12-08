/**
 * Utilidades de fecha y hora para el panel (spec 02 §11.7).
 *
 * Colombia (`America/Bogota`) está fija en UTC−5 sin horario de verano, así
 * que la conversión es un corrimiento de −5 h sobre la representación UTC:
 * sin `Intl` en el camino de ida/vuelta (que debería ser determinista) y sin
 * ambigüedades de zona horaria. El formateo de presentación sí usa
 * `Intl.DateTimeFormat` con `timeZone: 'America/Bogota'`.
 *
 * Contrato con las islas: los props viajan como ISO 8601 UTC; los inputs
 * `datetime-local` hablan en hora local de Bogotá (`YYYY-MM-DDTHH:mm`).
 */

const BOGOTA_OFFSET_MS = -5 * 60 * 60 * 1000;

/** ISO UTC → valor de `datetime-local` en hora de Bogotá. `''` si es inválido. */
export function toBogotaInputValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() + BOGOTA_OFFSET_MS).toISOString().slice(0, 16);
}

/** Valor de `datetime-local` en hora de Bogotá → ISO UTC. `''` si es inválido. */
export function fromBogotaInputValue(value: string): string {
  if (!value) return '';
  const local = new Date(`${value}:00Z`); // la lectura se hace como si fuera UTC
  if (Number.isNaN(local.getTime())) return '';
  return new Date(local.getTime() - BOGOTA_OFFSET_MS).toISOString();
}

const dateFormatter = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const dateTimeFormatter = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

/** Formatea una fecha civil `YYYY-MM-DD` sin corrimiento (se parsea como UTC). */
const dateOnlyFormatter = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'UTC',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

/** ISO UTC → fecha legible en Bogotá (p. ej. `04 dic 2026`). `—` si es inválido. */
export function formatBogotaDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return dateFormatter.format(date);
}

/** ISO UTC → fecha y hora en Bogotá (p. ej., `4 dic 2026, 10:30 a. m.`). `—` si es inválido. */
export function formatBogotaDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return dateTimeFormatter.format(date);
}

/**
 * Fecha civil `YYYY-MM-DD` (p. ej. `expires_on`) → `04 dic 2026`.
 * No usa la zona de Bogotá: un `date` de Postgres es una fecha sin hora,
 * corromperlo a la medianoche UTC−5 desplazaría un día hacia atrás.
 */
export function formatBogotaDateOnly(dateOnly: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) return '—';
  return dateOnlyFormatter.format(new Date(`${dateOnly}T00:00:00Z`));
}

/**
 * Fecha civil en Bogotá (`YYYY-MM-DD`) para una fecha UTC dada — por defecto,
 * ahora. Útil para comparar con columnas `date` (p. ej. `expires_on`).
 */
export function bogotaDate(now: Date = new Date()): string {
  return new Date(now.getTime() + BOGOTA_OFFSET_MS).toISOString().slice(0, 10);
}

/** Medianoche de Bogotá de una fecha civil (`YYYY-MM-DD`) como ISO UTC. */
export function bogotaMidnightIso(dateOnly: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) return '';
  return new Date(`${dateOnly}T05:00:00Z`).toISOString();
}

/**
 * Lunes (en Bogotá) de la semana que contiene la fecha civil dada.
 * Se calcula sobre la fecha como fecha (el día de la semana no cambia con
 * el corrimiento horario, que además es fijo en Colombia).
 */
export function bogotaWeekStart(dateOnly: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) return dateOnly;
  const day = new Date(`${dateOnly}T00:00:00Z`);
  const backToMonday = (day.getUTCDay() + 6) % 7; // lunes = 0 … domingo = 6
  return new Date(day.getTime() - backToMonday * 24 * 3600 * 1000)
    .toISOString()
    .slice(0, 10);
}

/**
 * Ventana por defecto de `/admin/agenda` (spec 02 §12.7): hoy en Bogotá y
 * 30 días hacia adelante en vista lista; la semana actual (lunes a
 * domingo) en vista semana. La comparten el SSR (`parseAgendaFilters`) y
 * la isla para que el primer render no salte.
 */
export function agendaWindow(
  view: 'list' | 'week',
  now: Date = new Date(),
): { from: string; to: string } {
  const today = bogotaDate(now);
  const days = view === 'week' ? 7 : 30;
  const from = bogotaMidnightIso(view === 'week' ? bogotaWeekStart(today) : today);
  return { from, to: new Date(new Date(from).getTime() + days * 24 * 3600 * 1000).toISOString() };
}

const timeFormatter = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

/** ISO UTC → hora en Bogotá (p. ej. `10:30 a. m.`). `—` si es inválido. */
export function formatBogotaTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return timeFormatter.format(date);
}
