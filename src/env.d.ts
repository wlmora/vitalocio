/// <reference types="astro/client" />

/**
 * Variables de entorno del proyecto. Ninguna lleva prefijo `PUBLIC_`:
 * son secretos de servidor y no deben exponerse al cliente.
 */
interface ImportMetaEnv {
  readonly SUPABASE_URL: string;
  readonly SUPABASE_ANON_KEY: string;
  readonly APP_URL: string;
  readonly NODE_ENV?: 'development' | 'test' | 'production';
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/**
 * Estado por petición inyectado por `src/middleware.ts` en las rutas
 * privadas (spec 02 §10.4). En la landing nunca se asigna: solo existe
 * en `/acceso`, `/auth/*`, `/api/auth/*` y `/admin/*`.
 */
declare namespace App {
  interface Locals {
    supabase: import('@supabase/supabase-js').SupabaseClient<import('./lib/database.types').Database>;
    user: import('@supabase/supabase-js').User | null;
    profile: import('./lib/database.types').Database['public']['Tables']['profiles']['Row'] | null;
  }
}
