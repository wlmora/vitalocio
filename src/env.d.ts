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
