/// <reference types="astro/client" />

/**
 * Las variables de servidor se leen en runtime con `getEnv()` desde
 * `src/lib/env.ts` (proceso/entorno del Worker, nunca `import.meta.env`).
 * Ninguna lleva prefijo `PUBLIC_` ni debe llegar al bundle del cliente.
 */

/**
 * Estado por petición inyectado por `src/middleware.ts` en las rutas
 * privadas (spec 02 §10.4). En la landing nunca se asigna: solo existe
 * en `/acceso`, `/auth/*`, `/api/auth/*` y `/admin/*`.
 */
declare namespace App {
  interface Locals {
    supabase: import('@supabase/supabase-js').SupabaseClient<import('./lib/database.types').Database>;
    user: import('@supabase/supabase-js').User | null;
    profile: import('./lib/profile-cache').SessionProfile | null;
  }
}
