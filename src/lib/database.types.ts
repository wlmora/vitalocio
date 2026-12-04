/**
 * Tipos de la base de datos.
 *
 * ARCHIVO GENERADO — no editar a mano.
 * Regenerar con `npm run db:types` (requiere `supabase start` en local).
 *
 * Placeholder de la Subfase 1B.1: todavía no existen migraciones (se aplican
 * en 1B.2), por lo que el esquema público está vacío. `db:types` lo reemplaza
 * automáticamente tras `supabase db reset`.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: Record<string, never>;
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
