# Feature Map & Invariantes — VitalOcio

Mapa vivo de capacidades, archivos críticos, invariantes de arquitectura y Evals asociados. Todo agente (`spec-writer`, `builder`, `evaluator`) debe consultarlo antes de modificar un dominio y actualizarlo al cerrar un ticket.

| Dominio / Feature | Rutas y Archivos Clave | Invariantes Críticos (No Romper) | Evals / Guardrails |
| :--- | :--- | :--- | :--- |
| **Sistema de Diseño y Tema** | `src/styles/global.css`, `src/layouts/BaseLayout.astro`, `src/components/layout/ThemeToggle.astro` | Solo tokens OKLCH + `light-dark()`; cero hex en componentes; `#vc-theme-boot` primer script en `<head>` sin FOUC. | `npm run check:budgets`, `npm run check:guardrails` |
| **Landing Page Pública (`/`)** | `src/pages/index.astro`, `src/components/sections/*`, `src/components/layout/Header.astro` | Máximo 2 `<script>` en `/`; `BrandLogo` siempre variante `dark` sobre `header--overlay`; `img-auto-parallax` diferido. | `astro.config.ts` (`landingRevealGuard`), `npm run check:budgets` |
| **Autenticación y Sesión** | `src/middleware.ts`, `src/lib/supabase.ts`, `src/lib/profile-cache.ts`, `src/pages/acceso.astro`, `src/pages/api/auth/*` | Supabase solo en servidor con cookies `HttpOnly`; `vc_profile` firmado HMAC-SHA256; protección CSRF same-origin. | `npm run db:test:pglite`, `npm run check:guardrails` |
| **Base de Datos y RLS** | `supabase/migrations/0001..0013`, `src/lib/database.types.ts` | RLS activo en 100% de tablas; `anon` sin acceso; mutaciones de usuario vía RPCs `SECURITY DEFINER`. | `npm run db:test:pglite` (133/133 PASS) |
| **Panel Administrador (`/admin`)** | `src/layouts/AdminLayout.astro`, `src/pages/admin/**`, `src/components/admin/**`, `src/pages/api/admin/**` | `prerender = false`, `noindex`, `Cache-Control: private, no-store`, presupuesto gzip ≤ 180 KB por ruta. | `npm run check`, `npm run check:budgets` |
| **Portal Usuario (`/mi-espacio`)** | `src/layouts/PortalLayout.astro`, `src/pages/mi-espacio/**`, `src/components/portal/**`, `src/pages/api/portal/**` | Gating por `categories` (`member`, `host_partner`, `corporate_client`); visibilidad compartida titular/acudiente. | `npm run check`, `npm run check:budgets`, `npm run db:test:pglite` |
