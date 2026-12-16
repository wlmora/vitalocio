# AGENTS.md — Constitución del Proyecto VitalOcio

## 1. Visión del Producto
Plataforma web de **promoción de la salud y prevención de la enfermedad** para **VitalOcio** (*"Ocio creativo para la vitalidad"*). Combina una landing page ultrarrápida (Astro) con islas interactivas (Vue 3) para agendamiento de experiencias/programas, alquiler de espacios (*coworking* médico y terraza para eventos) y gestión corporativa.

## 2. Stack y Arquitectura Mínima
- **Astro 7:** Renderizado estático (SSG) por defecto para toda la landing page. Únicas dos excepciones de JS, ambas inline y verificadas por `landingRevealGuard()` en `astro.config.ts` y por `npm run check:budgets`: (1) `#vc-theme-boot`, arranque bloqueante del tema claro/oscuro antes del primer pintado (~0.3 KB), y (2) el micro-script de reveal al scroll + loader diferido del WebComponent `img-auto-parallax` del Hero; juntos respetan < 3 KB gzip inicial y su chunk pesado carga tras `load` + idle con presupuesto aparte ≤ 130 KB gzip. Usar renderizado bajo demanda (`prerender = false`) y endpoints (`src/pages/api/`) solo para sesiones y portales privados.
- **Vue 3 (`@astrojs/vue`):** Composition API con `<script setup lang="ts">`. Usar exclusivamente como islas (`client:visible` o `client:load`) para flujos con estado interactivo.
- **Tailwind CSS v4 (`@tailwindcss/vite`):** Tokens semánticos en `src/styles/global.css`. Prohibido usar colores hexadecimales sueltos en componentes.
- **TypeScript estricto (`^6.0.3`):** Prohibido `any`. Validar datos externos con Zod.
- **Supabase:** PostgreSQL + Supabase Auth + **Row Level Security (RLS)** obligatorio en todas las tablas. Cliente único en `src/lib/supabase.ts`.
- **Roadmap Futuro (No implementar en MVP inicial):** OTP por WhatsApp y notificaciones por correo con **Resend**.

## 3. Sistema de Diseño Base e Identidad de Marca
- **Fuente de verdad:** Tokens en `src/styles/global.css` (`light-dark()` + `.light`/`.dark` + `.surface-light`/`.surface-dark`) usando espacio `oklch`.
- **Assets y constantes:** Logotipos y metadatos tipados en `src/data/brand.ts` y `src/data/site.ts`.
- **Estética:** Orgánica, luminosa y clínica-cálida; evitar patrones genéricos de IA.

## 4. Dominio de Negocio: Roles, Categorías y Flujos
1. **Control de Acceso (`profiles`):**
   - **Rol de Seguridad (`role`):** Únicamente `'admin'` (control total del sistema) o `'user'` (acceso acotado por RLS).
   - **Categorías de Usuario (`categories`):** Todo `'user'` se categoriza en una o más modalidades:
     - `member`: Beneficiario de actividades, programas o experiencias.
     - `host_partner`: Profesional de la salud (*coworking*) o particular que reserva espacios privados (ej. terraza para eventos).
     - `corporate_client`: Representante de empresa que consulta campañas inscritas y actividades extramurales realizadas.
   - **Estado de Cuenta e Invitados (`account_status` + `guardian_relations`):** Cuando un `member` inscribe a un tercero/invitado, se crea un nuevo perfil `member` con `account_status = 'unclaimed'` vinculado a su acudiente/pagador (`guardian_id`). Ambos (acudiente y beneficiario) comparten visibilidad sobre reservas futuras e historial de asistencias, y el invitado puede activar su acceso autónomo más adelante sin perder su historial.
2. **Autenticación, Intención y Planes Prepagados (Fase 1B):**
   - Login mediante **Email OTP**, **Google** o **Microsoft (cuenta personal)** vía Supabase Auth.
   - Desde el ingreso se captura la intención (servicio/programa de interés) y datos del usuario.
   - El `admin` revisa la intención y marca/asigna si el usuario cuenta con algún **plan o paquete prepagado a la medida** (individual o grupal).

## 5. Flujo de Trabajo Agéntico (Spec-Driven Development)
1. **Consulta obligatoria:** Antes de diseñar o escribir código, lee `docs/specs/` y consulta las skills (`astro-developer`, `modern-web-guidance`, `landing-page-design`, `impeccable`) y herramientas MCP (`codegraph_explore`).
2. **Planificación antes de ejecución:** Redacta o actualiza la especificación en `docs/specs/` y espera aprobación explícita antes de crear o editar código.
3. **Definition of Done:** antes de cerrar cualquier cambio deben pasar en verde `npm run check:guardrails`, `npm run check`, `npm run db:test:pglite`, `npm run build`, `npm run check:budgets`, `npm run test:smoke` y `npm run test:smoke:preview` (o `npm run verify`, que los encadena).
4. **Verificación real, no solo compilación:** los cambios de UI se comprueban contra un servidor fresco que pida las rutas reales (`scripts/smoke-routes.mjs` arranca su propio `astro dev` en un puerto libre y luego `astro preview`; falla ante 5xx, errores de Vite/Astro en HTML o logs, redirecciones privadas incorrectas y ausencia de `#vc-theme-boot`). Un `astro dev` viejo puede conservar en caché un import que no resolvía antes de crear el archivo: reinícialo o usa el smoke fresco.
5. **Imports relativos verificados:** `scripts/check-guardrails.mjs` comprueba que todo import relativo (`./`, `../`) en `.astro`, `.vue`, `.ts`, `.css` y `.mjs` resuelva a un archivo real; si creas o renombras un archivo importado, ejecuta el guardrail antes de commitear.
