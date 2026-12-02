# AGENTS.md — Constitución del Proyecto VitalOcio

## 1. Visión del Producto
Plataforma web de **promoción de la salud y prevención de la enfermedad** para **VitalOcio** (*"Ocio creativo para la vitalidad"*). Combina una landing page ultrarrápida (Astro) con islas interactivas (Vue 3) para agendamiento de experiencias/programas, alquiler de espacios (*coworking* médico y terraza para eventos) y gestión corporativa.

## 2. Stack y Arquitectura Mínima
- **Astro (última versión):** Renderizado estático (SSG) por defecto para toda la landing page (Zero-JS). Usar renderizado bajo demanda (`prerender = false`) y endpoints (`src/pages/api/`) solo para sesiones y portales privados.
- **Vue 3 (`@astrojs/vue`):** Composition API con `<script setup lang="ts">`. Usar exclusivamente como islas (`client:visible` o `client:load`) para flujos con estado interactivo.
- **Tailwind CSS v4 (`@tailwindcss/vite`):** Tokens semánticos en `src/styles/global.css` (`@theme`). Prohibido usar colores hexadecimales sueltos en componentes.
- **TypeScript estricto:** Prohibido `any`. Validar datos externos con Zod.
- **Supabase:** PostgreSQL + Supabase Auth + **Row Level Security (RLS)** obligatorio en todas las tablas. Cliente único en `src/lib/supabase.ts`.
- **Roadmap Futuro (No implementar en MVP inicial):** OTP por WhatsApp y notificaciones por correo con **Resend**.

## 3. Sistema de Diseño Base e Identidad de Marca (Prioridad 0)
Antes de maquetar vistas o islas funcionales, todo el sistema debe apoyarse en los Design Tokens de VitalOcio:
- **Fuente de verdad:** Tokens en `src/styles/global.css` (`@theme` + variables `:root` y `.dark` en `<html>`) usando espacio de color moderno `oklch` con respaldo legible.
- **Dualidad Claro / Oscuro:**
  - *Modo Claro:* Superficies marfil/blanco orgánico cálido con tipografía azul marino profundo (`#061826`) y ondas suaves translúcidas.
  - *Modo Oscuro:* Superficies azul marino abisal (`#061826` - `#0B253A`) con halos luminosos orgánicos (cian `#00C4CC`, verde lima `#84CC16`, ámbar solar `#F59E0B` y magenta suave `#D946EF`).
- **Assets y constantes:** Logotipos (variante clara/oscura), pilares y metadatos tipados en `src/data/brand.ts`.

## 4. Dominio de Negocio: Perfiles, Relaciones y Flujos
1. **Perfiles (`profiles`):**
   - `admin`: Control total sobre servicios, agendas, espacios, validación de intenciones, asignación de planes/paquetes y gestión de perfiles.
   - `member`: Beneficiario que asiste a experiencias/programas. Un `member` puede agendar para sí mismo o inscribir a un tercero (creando un nuevo `member` independiente vinculado a su acudiente/pagador, compartiendo visibilidad de reservas futuras e historial de asistencias).
   - `host_partner`: Profesional de la salud que alquila consultorios (*coworking*) o usuario que reserva espacios privados (terraza para eventos). Consulta disponibilidad, reserva y ve su histórico.
   - `corporate_client`: Representante de empresa que consulta campañas inscritas y actividades extramurales realizadas.
2. **Autenticación e Intención (Fase 1):**
   - Login con **Email OTP**, **Google** o **Microsoft (cuenta personal)** vía Supabase Auth.
   - Captura de intención al ingresar y revisión posterior del `admin` para asignar planes o paquetes prepagados a la medida (individual o grupal).

## 5. Flujo de Trabajo Agéntico (Spec-Driven Development)
1. **Consulta obligatoria:** Antes de diseñar o escribir código, lee `docs/specs/` y consulta las skills (`astro-developer`, `modern-web-guidance` y `landing-page-design`) y herramientas MCP (`codegraph_explore`).
2. **Planificación antes de ejecución:** Redacta o actualiza la especificación en `docs/specs/` y espera aprobación explícita antes de crear o editar código.
3. **Definition of Done:** `npm run check` y `npm run build` deben pasar con 0 errores.
