import { z } from 'zod';

/**
 * Validación estricta de variables de entorno — solo servidor.
 *
 * Reglas (spec 02 §10.1):
 * - Sin prefijo `PUBLIC_`: ninguna variable llega al bundle del cliente.
 * - Si falta una variable, el arranque falla enumerando las claves ausentes,
 *   nunca sus valores.
 * - `APP_URL` se normaliza para no llevar barra final.
 *
 * Astro expone todas las variables de entorno en el lado servidor a través de
 * `import.meta.env`; solo las `PUBLIC_` están disponibles en el cliente.
 * Los valores se resuelven al iniciar `astro dev` o al compilar con `astro build`.
 */
const envSchema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_ANON_KEY: z.string().min(20),
  APP_URL: z
    .url()
    .transform((value) => value.replace(/\/+$/, '')),
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default(import.meta.env.PROD ? 'production' : 'development'),
});

const parsed = envSchema.safeParse(import.meta.env);

if (!parsed.success) {
  const invalid = [
    ...new Set(
      parsed.error.issues.map((issue) =>
        issue.path.length > 0 ? issue.path.join('.') : '(root)',
      ),
    ),
  ].join(', ');

  throw new Error(
    `Variables de entorno inválidas o ausentes: ${invalid}. Revisa .env (hay plantilla en .env.example).`,
  );
}

export const env = parsed.data;

export type Env = typeof env;
