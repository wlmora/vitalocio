import { z } from 'zod';

/**
 * Validación estricta de variables de entorno — solo servidor.
 *
 * Reglas (spec 02 §10.1, T-003 §4.2):
 * - Sin prefijo `PUBLIC_`: ninguna variable llega al bundle del cliente.
 * - Lectura en runtime (`process.env` del isolate/entorno), nunca desde el
 *   entorno compilado de Vite ni parse bloqueante en tiempo de importación:
 *   así funciona igual en Cloudflare Workers (nodejs_compat), `astro dev`,
 *   `astro preview` y Node/CI.
 * - Si falta o es inválida una variable, se falla enumerando solo las claves
 *   afectadas, nunca sus valores.
 * - `APP_URL` se normaliza para no llevar barra final.
 * - El resultado validado se memoiza por isolate; en Node/CI la caché se
 *   invalida si cambian los valores de entorno (útil en pruebas).
 */
const envSchema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_ANON_KEY: z.string().min(20),
  APP_URL: z.url().transform((value) => value.replace(/\/+$/, '')),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PROFILE_COOKIE_SECRET: z.string().min(32),
});

export type Env = z.output<typeof envSchema>;

interface RuntimeProcess {
  env?: Record<string, string | undefined>;
}

const ENV_KEYS = [
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'APP_URL',
  'NODE_ENV',
  'PROFILE_COOKIE_SECRET',
] as const;

let cachedSignature: string | null = null;
let cachedEnv: Env | null = null;

function readRuntimeEnv(): Record<string, string | undefined> {
  const runtime = (globalThis as { process?: RuntimeProcess }).process;
  return runtime?.env ?? {};
}

/**
 * Devuelve las variables de entorno validadas. Lazy: no se ejecuta ni lee
 * nada al importar el módulo.
 */
export function getEnv(): Env {
  const raw = readRuntimeEnv();
  const signature = ENV_KEYS.map((key) => `${key}=${raw[key] ?? ''}`).join('\u0000');
  if (cachedEnv !== null && cachedSignature === signature) {
    return cachedEnv;
  }

  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const invalid = [
      ...new Set(
        parsed.error.issues.map((issue) =>
          issue.path.length > 0 ? issue.path.join('.') : '(root)',
        ),
      ),
    ].join(', ');

    throw new Error(
      `Variables de entorno inválidas o ausentes: ${invalid}. Revisa .dev.vars (Cloudflare) o .env (Node) — hay plantilla en .env.example.`,
    );
  }

  cachedSignature = signature;
  cachedEnv = parsed.data;
  return cachedEnv;
}
