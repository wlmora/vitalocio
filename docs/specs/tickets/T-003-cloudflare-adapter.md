# T-003 — Migrar adaptador SSR de Node a Cloudflare Workers (`@astrojs/cloudflare`)

> **Issue:** [#2 — [FEAT]: Migrar adaptador SSR de Node a Cloudflare Workers (@astrojs/cloudflare)](https://github.com/wlmora/vitalocio/issues/2)
> **Estado:** implementado en rama `feat/cloudflare-adapter` (2026-12-18) — verificación local completa (`npm run verify`); pendiente de CI en verde y despliegue real.
> **Prioridad:** alta (habilitante de despliegue en producción y bloquea el roadmap de publicación).
> **Ámbito:** adaptador Astro SSR, runtime de servidor (env y cookies firmadas), scripts de build/smoke/budgets, configuración de despliegue y documentación operativa.
> **Depende de:** `AGENTS.md` §2–§5, `docs/specs/01-arquitectura-y-sistema-diseno.md` §4/§7/§13, `docs/specs/02-datos-auth-y-admin.md` §10–§12, `docs/specs/03-portales-usuario.md` §11/§17, T-001 y T-002.
> **Requiere aprobación humana:** sí — `requires_human_approval: true`. Toca `package.json`/lockfile (subida de Astro ≥ 7.5 y cambio de adaptador), secretos/bindings de Cloudflare, configuración de Supabase Auth (Site URL / Redirect URLs) y el modelo de despliegue/coste. Implementado con aprobación explícita recibida; el despliegue se mantiene en plan Free y ningún plan pago se ha contratado ni asumido (si la CPU de producción supera el límite Free, se requiere nueva aprobación humana).
> **Fuera de alcance:** cambios de esquema SQL, políticas RLS, lógica de negocio, contratos de API, rediseño UI, nuevas funcionalidades OTP/WhatsApp/Resend, uso de `SUPABASE_SERVICE_ROLE_KEY` o claves de Supabase en cliente, migración de datos.
>
> **Nota de implementación (2026-12-18):** la salida real del build es `.cloudflare/output/v1/workers/default/{assets,bundle}`; las referencias históricas a `dist/client/index.html` o `dist/server/entry.mjs` del texto original describen el estado previo. Las verificaciones vigentes usan la salida Cloudflare mediante `scripts/lib/build-output.mjs`; evidencias en §8.

---

## 1. Problema y contexto

Hoy el proyecto compila la landing como estática y las rutas privadas (`/acceso`, `/403`, `/auth/*`, `/api/**`, `/admin/**`, `/mi-espacio/**`) como SSR bajo demanda mediante `@astrojs/node` en modo `standalone` (`astro.config.ts:176`, `package.json:30`). El objetivo del Issue #2 es ejecutar ese SSR en **Cloudflare Workers + Static Assets**, sin administrar VPS ni dominio propio inicialmente, manteniendo intactos:

- la landing SSG con exactamente **2 `<script>`** (`#vc-theme-boot` + reveal/loader) y sus presupuestos (script ≤ 3 KB gzip, inicial ≤ 18 KB, diferido ≤ 130 KB);
- las rutas privadas con `prerender = false`, middleware de sesión, CSRF (`security.checkOrigin: true` y `assertSameOrigin()`), cabeceras anti-caché y RLS;
- el flujo de auth Supabase (OTP, Google, Microsoft/`azure`, callback PKCE `${APP_URL}/auth/callback`);
- los gates del repo (`npm run verify`).

### 1.1 Restricciones técnicas confirmadas

| Tema | Estado actual / restricción |
|---|---|
| Versiones | `astro ^7.4.13`; `@astrojs/node ^11.1.15`. `@astrojs/cloudflare@15.0.0` exige `astro ^7.5.0` (última 7.5.x al redactar) y usa `@cloudflare/vite-plugin` v2 + `@astrojs/underscore-redirects`; no usa Cloudflare Pages: el destino es **Workers + Assets**. |
| Salida de build | El adaptador v15 escribe la salida de Workers en `.cloudflare/output/v1/` (config en `.cloudflare/output/v1/config.json`) y soporta `astro preview` sobre `workerd`. Los scripts `smoke-routes.mjs` y `check-budgets.mjs` asumían el layout anterior (`dist/server/entry.mjs` y `dist/client/*`); ya usan la salida Cloudflare. |
| Entorno | `src/lib/env.ts` valida Zod sobre `import.meta.env` **en carga de módulo**. En Workers las variables/secretos de runtime no deben depender de `import.meta.env` del bundle; hay que leerlos en runtime (`cloudflare:workers` o `astro:env/server`) y no capturarlos en top-level de módulos. |
| Caché de perfil | `src/lib/profile-cache.ts` usa `node:crypto` (`createHmac`, `randomBytes`, `timingSafeEqual`), `Buffer` y `SECRET = randomBytes(32)` a nivel de módulo. En Workers cada isolate generaría un secreto distinto e invalidaría la caché entre instancias; además `crypto.subtle` es asíncrono. |
| Auth / CSRF | Supabase Auth debe tener Site URL y Redirect URL `${APP_URL}/auth/callback` (sin barra final) para el dominio real del Worker; el flujo CSRF actual exige `Origin === APP_URL`. |
| Coste / límites | Workers Free tiene límite diario de peticiones y límite de CPU y tamaño de bundle; el ticket debe verificar que el bundle comprimido entra en el plan gratuito vigente. Si no entra, se requiere decisión humana explícita antes de asumir coste. |

---

## 2. Alcance y no alcance

### 2.1 Dentro de alcance

1. Subir `astro` a `^7.5.x` (resolviendo la versión exacta en lockfile) y sustituir `@astrojs/node` por `@astrojs/cloudflare` (v15 o superior compatible) en `package.json`, lockfile y `astro.config.ts`.
2. Configurar el adaptador para Workers + Assets, con salida determinista y sin bindings innecesarios; documentar compatibilidad, `imageService` y variables de runtime.
3. Migrar `src/lib/env.ts` a lectura runtime compatible con Cloudflare y actualizar consumidores para no capturar env en top-level.
4. Migrar `src/lib/profile-cache.ts` a Web Crypto (`crypto.subtle`), sin `node:crypto`/`Buffer`, con secreto estable de Worker y API asíncrona; preservar el contrato de cookie `vc_profile` v2.
5. Adaptar `scripts/smoke-routes.mjs` y `scripts/check-budgets.mjs` al layout de salida de Cloudflare, sin perder cobertura ni presupuestos.
6. Actualizar CI, `npm run verify`, `.gitignore`, `.env.example`/`.dev.vars.example` y documentación operativa (Supabase Auth, secretos, despliegue, límites de coste).
7. Añadir/actualizar guardrails y pruebas automatizadas para evitar regresiones de runtime Node-only, fuga de secretos y ruptura de presupuestos.

### 2.2 Fuera de alcance

- Cambios en `supabase/migrations/**`, funciones SQL, políticas RLS o contratos de datos.
- Cambios funcionales en endpoints, flujos de login, redirects de negocio o componentes UI.
- Introducción de `service_role`, claves `PUBLIC_*`, clientes Supabase de navegador o secretos en el bundle cliente.
- Dominio propio, configuración DNS definitiva, automatización completa de provisión de recursos Cloudflare (p. ej. creación de KV/D1) o migración a Cloudflare Pages.
- Aprobar automáticamente un plan pago de Cloudflare si se supera el límite gratuito.

---

## 3. Radio de explosión (Blast Radius)

| Archivo / módulo | Impacto previsto | Riesgo | Verificación |
|---|---|---|---|
| `package.json`, `package-lock.json` | Subir `astro` ≥ 7.5, añadir `@astrojs/cloudflare`, quitar `@astrojs/node`; posibles scripts `preview`/`deploy` y `test:profile-cache`; `verify` conserva el contrato de gates. | Alto: peers/engines/versiones, lockfile y CI. | `npm ci --include=dev`, `npm run check`, `npm run build`, `npm run verify`. |
| `astro.config.ts` | Cambio de adaptador, configuración Cloudflare (`compatibility_date` ≥ `2026-08-04` si lo exige el adapter, assets, env schema), `imageService` explícito y `landingRevealGuard()` intacto. | Alto: `landingRevealGuard()` debe seguir encontrando el HTML de landing y exactamente 2 scripts; el guard de salida puede cambiar de ruta. | `npm run build` (guard pasa), `npm run check:budgets`, inspección de `.cloudflare/output/v1/workers/default/assets/index.html`. |
| `src/lib/env.ts` | Eliminar parse de `import.meta.env` en carga de módulo; lectura runtime vía `astro:env/server` o `cloudflare:workers`, validación Zod al primer uso y memoización por isolate. Añadir `PROFILE_COOKIE_SECRET`. | Alto: fallos de arranque, valores `undefined` en runtime, validación distinta entre dev/build/preview. | `npm run test:profile-cache` cubre env requerido; `npm run test:smoke` y `test:smoke:preview`; prueba negativa sin variable. |
| `src/lib/profile-cache.ts` | Migrar HMAC a `crypto.subtle` (`HMAC`, `SHA-256`), codificación base64url con APIs Web (`TextEncoder`/`TextDecoder`, `btoa`/`atob`), verificación constante sin `timingSafeEqual`/`Buffer`; funciones `readSessionProfile`/`writeSessionProfile` pasan a `async`; secreto `PROFILE_COOKIE_SECRET` estable. | **Muy alto** (seguridad): falsificación de perfil, invalidación entre isolates, cookies sin flags, cambios de firma. | Nueva prueba `npm run test:profile-cache`; revisión de middleware/callback/verify/signout; `check:guardrails` sin `node:crypto`/`Buffer`. |
| `src/middleware.ts` | `await readSessionProfile(...)` / `await writeSessionProfile(...)` (y `clearSessionProfile` si cambia a async); sin alterar `PRIVATE_PREFIXES`, redirects, headers ni CSRF. | Alto: sesión/redirects rotos en todas las rutas privadas. | `npm run test:smoke` y `test:smoke:preview` (18 rutas); pruebas de sesión si hay entorno Supabase real. |
| `src/pages/auth/callback.ts`, `src/pages/api/auth/verify.ts`, `src/pages/api/auth/signout.ts` | `await writeSessionProfile`/`clearSessionProfile`; mantener flujo PKCE, `secure` en producción y redirect `${APP_URL}/auth/callback`. | Medio-alto: login OAuth/OTP roto o cookie no persistida. | Revisión de tipos (`npm run check`) y smoke de `/auth/callback` (400 sin `code`); prueba manual/real de login si hay credenciales. |
| `src/lib/supabase.ts`, `src/lib/api.ts` | Consumir `getEnv()` en lugar de `env` top-level; el cliente y `assertSameOrigin()` deben usar el `APP_URL` runtime. | Alto: CSRF con dominio incorrecto, cliente sin URL/clave, cookies sin `Secure`. | Smoke de `POST /api/auth/signout` con `Origin` inválido (403) y válido; compilación estricta; `check:guardrails`. |
| `src/layouts/AdminLayout.astro`, `src/layouts/PortalLayout.astro` | Consumir `getEnv()` donde corresponda (hoy importan `env` directamente) sin romper render ni presupuestos CSS/JS. | Bajo-medio: rutas privadas con error de render. | `npm run test:smoke:preview`, `npm run check:budgets`. |
| `src/pages/api/auth/otp.ts`, `src/pages/api/auth/oauth/[provider].ts` | Igual: `getEnv()` para construir `emailRedirectTo`/`redirectTo` con `${APP_URL}/auth/callback`. | Medio: redirect de auth mal formado. | Revisión de código y prueba de inicio OTP/OAuth con `APP_URL` correcto. |
| `scripts/smoke-routes.mjs` | Detectar prerequisito de build Cloudflare (no `dist/server/entry.mjs`) y arrancar `astro preview`/equivalente soportado por el adapter; mantener descubrimiento de 18 rutas, detección de errores y `#vc-theme-boot`. | Alto: gate de producción deja de validar el build real o usa salida obsoleta. | `npm run test:smoke` y `npm run test:smoke:preview` en verde sobre servidor fresco. |
| `scripts/check-budgets.mjs` | Localizar HTML cliente y manifiesto/chunks del output Cloudflare mediante helper común; si el adapter fusiona/ofusca el manifiesto, emitir artefacto determinista desde una integración Astro (`astro:build:ssr`/`build:done`) y leerlo. Presupuestos de `/` y rutas privadas intactos. | Alto: presupuesto de landing deja de medirse o se salta la verificación. | `npm run build && npm run check:budgets`; prueba negativa de 3er script en landing. |
| `scripts/check-guardrails.mjs` | Añadir regla que prohíba `node:`/`Buffer` en código runtime de `src/lib/**` y mantenga la detección de secretos/`service_role`, `any`, imports relativos y `prerender = false`. | Medio: falsos positivos o bypass de runtime Node-only. | `npm run check:guardrails` PASS; prueba negativa con import `node:crypto` temporal. |
| `.github/workflows/ci.yml` | Añadir `PROFILE_COOKIE_SECRET` placeholder no real; conservar Node 24, env placeholder y los 6 gates. | Medio: CI rojo si el preview de Workers exige vars/secretos o build distinto. | Workflow en PR con `npm ci --include=dev` + los 6 gates en verde. |
| `.gitignore`, `.env.example` (y `.dev.vars.example` si aplica) | Ignorar `.dev.vars`, `.wrangler/`, `.cloudflare/`; documentar `PROFILE_COOKIE_SECRET` y variables de Cloudflare sin valores reales. | Bajo-medio: fuga accidental de secretos locales. | `git status --short` sin artefactos; `check:guardrails` sin secretos. |
| `docs/specs/01-*.md`, `02-*.md`, `03-*.md`, `docs/feature-map.md` | Actualizar arquitectura de despliegue/runtime, variables de entorno, Site URL/Redirect URLs y referencias a `dist/server/entry.mjs`/`@astrojs/node`. | Bajo: documentación obsoleta. | Revisión documental; `grep` sin referencias activas erróneas a `@astrojs/node`. |

---

## 4. Diseño propuesto

### 4.1 Adaptador y configuración Cloudflare

- Sustituir `node({ mode: 'standalone' })` por el adaptador Cloudflare (v15+), con configuración en `astro.config.ts` y, si el adapter lo exige, `cloudflare.config.ts`/configuración de Worker equivalente. Fijar `compatibility_date` compatible con el adapter (≥ `2026-08-04`) y declarar solo bindings realmente usados; **no** añadir KV/D1/R2 si no son necesarios.
- Fijar explícitamente el servicio de imágenes para que `getImage()` de `BaseLayout`, `BrandLogo`, `Hero` y `/ui-kit` se resuelva en build con assets estáticos (opción `compile` o la equivalente documentada por la versión instalada), evitando depender de un binding de imágenes no aprovisionado.
- El build debe emitir el cliente estático y la salida de Workers. `landingRevealGuard()` se mantiene y debe seguir aceptando el `index.html` real del adaptador; si la ruta cambia, la lista de candidatos se amplía sin relajar la exigencia de exactamente 2 scripts.
- Definir en documentación/config el flujo local (`astro dev`, `astro build`, `astro preview`), el despliegue (CLI oficial del adapter/`wrangler`/`cf` vigente) y la inyección de secretos fuera del repositorio. `wrangler`/CLI solo se añade como dependencia si es imprescindible para preview/deploy reproducible.

### 4.2 Variables de entorno y secretos en Workers

- Sustituir `export const env` por una lectura runtime validada y memoizada por isolate, p. ej. `getEnv(): Env`, usando `astro:env/server` (con `env.schema` en `astro.config.ts`) o `cloudflare:workers` según lo que soporte la versión instalada; **nunca** leer `import.meta.env` para secretos en runtime ni capturar el resultado en top-level de módulos.
- Mantener la validación Zod: `SUPABASE_URL`, `SUPABASE_ANON_KEY` (≥ 20 chars), `APP_URL` (sin barra final), `NODE_ENV` (`development|test|production`) y nuevo `PROFILE_COOKIE_SECRET` (≥ 32 bytes de entropía, formato acordado base64url/utf8). Los errores enumeran claves ausentes, nunca valores.
- Actualizar todos los consumidores (`src/lib/api.ts`, `supabase.ts`, `profile-cache.ts`, layouts privados y endpoints de auth) a `getEnv()` para evitar valores indefinidos en Workers.
- En Cloudflare: variables no secretas como vars del Worker; `PROFILE_COOKIE_SECRET` y cualquier credencial como secreto de Worker. En local/CI: `.dev.vars`/placeholders no versionados. `.env.example` documenta los nombres; ningún valor real se commitea.
- Prohibido `service_role` y cualquier variable con prefijo `PUBLIC_`. El cliente no debe contener `SUPABASE_URL`, `SUPABASE_ANON_KEY` ni `PROFILE_COOKIE_SECRET`.

### 4.3 Caché de perfil con Web Crypto

- Mantener el contrato de `vc_profile`: nombre `vc_profile`, versión `2`, payload `{ v, uid, exp, profile }`, TTL `120 s`, `HttpOnly`, `SameSite=Lax`, `Secure` cuando `NODE_ENV === 'production'`, `Path=/`, y binding `uid` contra `getUser()`.
- Firmar/verificar con `crypto.subtle` HMAC-SHA256 usando `PROFILE_COOKIE_SECRET` importado como `CryptoKey` (memoizado por isolate); comparación mediante `crypto.subtle.verify`. Codificar/decodificar base64url con APIs Web (`TextEncoder`/`TextDecoder`, `btoa`/`atob` o helper equivalente) sin `Buffer`.
- `readSessionProfile` y `writeSessionProfile` pasan a `async` (y `clearSessionProfile` si se unifica); actualizar todos sus llamadores con `await`. El secreto debe ser estable entre isolates para que una cookie emitida en una instancia sea válida en otra; rotarlo invalida solo la caché (no la sesión Supabase).
- Añadir prueba `npm run test:profile-cache` (Node 24, Web Crypto global) que cubra: firma/verificación válida, manipulación de payload/firma rechazada, `uid` distinto rechazado, expiración, versión inválida, cookie flags/TTL, y ausencia de `node:crypto`/`Buffer` en el módulo.

### 4.4 Scripts, CI y presupuestos

- Crear un helper (p. ej. `scripts/lib/build-output.mjs`) que resuelva la salida real del adapter: HTML cliente (`.cloudflare/output/v1/workers/default/assets/index.html` o candidato real), manifiesto/chunks del SSR y Worker. `check-budgets` y `smoke-routes` deben usar la misma fuente de verdad y fallar con mensaje claro si no hay build.
- `check-budgets` conserva exactamente los presupuestos actuales: `/` con 2 scripts, script ≤ 3 KB gzip, JS+CSS inicial ≤ 18 KB, diferido ≤ 130 KB; rutas privadas 120–180 KB; greps de seguridad (`SUPABASE_*`, `service_role`, `supabase-js`, `zod` en cliente). Si el manifiesto SSR no es legible en el output minificado, una integración Astro emitirá un artefacto de manifiesto determinista en `dist/` y el script lo consumirá.
- `smoke-routes.mjs` sigue descubriendo las 18 rutas de `src/pages/**`, arrancando servidor fresco en puerto libre; en modo `preview` valida el build Cloudflare mediante `astro preview` o el comando soportado por el adapter, sin exigir `dist/server/entry.mjs`.
- `npm run verify` mantiene el orden: guardrails → check → PGlite → build → budgets → smoke dev → smoke preview. CI conserva los 6 gates y añade el placeholder de `PROFILE_COOKIE_SECRET` (y cualquier variable requerida por el runtime de preview) sin secretos reales.
- Actualizar `docs/specs/` y `feature-map` con el nuevo runtime y la configuración externa de Supabase Auth: **Site URL** = `APP_URL`; **Redirect URLs** = `${APP_URL}/auth/callback` (local `http://localhost:4321/auth/callback`, producción la URL pública del Worker). El callback y los endpoints deben construir el redirect desde `APP_URL`.

### 4.5 Límites y coste

Antes de cerrar el ticket, medir el tamaño del Worker comprimido y comparar con el límite vigente del plan Free de Cloudflare; documentar peticiones/día, CPU y límites de Workers. Si el bundle o la CPU superan el plan gratuito, **detenerse y pedir aprobación humana** (no contratar plan pago ni cambiar el alcance silenciosamente). Verificar también que no se introducen dependencias de servidor Node-only innecesarias (p. ej. `node:crypto`, `Buffer`, `fs` en runtime SSR).

---

## 5. Criterios de aceptación

> Todos los comandos se ejecutan desde la raíz del repo con Node 24 LTS. El ticket solo se cierra cuando los 6 criterios pasan en local y en CI.

### AC-1 — Astro ≥ 7.5 y build sobre Cloudflare Workers

**Dado** el repo actualizado con el adaptador Cloudflare y sin `@astrojs/node`, **cuando** se instala y compila, **entonces** el build genera la salida de Workers/Assets y las rutas privadas siguen siendo SSR (`prerender = false`).

- `package.json` declara `astro` ≥ 7.5 y `@astrojs/cloudflare` v15+; `@astrojs/node` ya no está en dependencias ni en `astro.config.ts`.
- El build emite la configuración/salida de Workers (`.cloudflare/output/v1/config.json` o ruta equivalente del adapter instalado) y el cliente estático; `landingRevealGuard()` pasa.
- `scripts/smoke-routes.mjs` y `scripts/check-budgets.mjs` ya no exigen `dist/server/entry.mjs` y fallan con mensaje claro si falta el build.

**Verificación**

```bash
npm ci --include=dev
npm run check
npm run build
node -e "const p=require('./package.json');const ok=!p.dependencies['@astrojs/node']&&p.dependencies['@astrojs/cloudflare']&&/^\\^?7\\.(5|[6-9]|[1-9][0-9])/.test(p.dependencies.astro);console.log(ok?'OK adaptador/versiones':'FALLA');process.exit(ok?0:1)"
npm run check:budgets
```

### AC-2 — Landing SSG intacta y presupuestos sin regresión

**Dado** el build Cloudflare, **cuando** se inspecciona `/` y se ejecutan los presupuestos, **entonces** la landing conserva exactamente 2 `<script>`, `#vc-theme-boot` como primer script de `<head>`, y no se supera ningún límite.

- `/`: 2 `<script>`; `#vc-theme-boot` inline, sin `src`, antes del CSS; reveal con `IntersectionObserver`; único `import()` diferido pertenece a `img-auto-parallax`.
- Presupuestos idénticos: script ≤ 3.0 KB gzip, JS+CSS inicial ≤ 18.0 KB gzip, diferido ≤ 130 KB gzip; rutas privadas dentro de 120/150/180 KB.
- El bundle cliente no contiene `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `PROFILE_COOKIE_SECRET`, `service_role`, `@supabase/supabase-js` ni `zod`.
- Prueba negativa: inyectar temporalmente un tercer `<script>` en `src/pages/index.astro` debe romper `npm run build` por `landingRevealGuard()` (luego revertir).

**Verificación**

```bash
npm run check:budgets
grep -c '<script' .cloudflare/output/v1/workers/default/assets/index.html
node -e "const h=require('fs').readFileSync('.cloudflare/output/v1/workers/default/assets/index.html','utf8');const head=h.slice(0,h.indexOf('</head>'));const boot=head.indexOf('id=\"vc-theme-boot\"');const css=head.indexOf('rel=\"stylesheet\"');console.log(boot>0&&boot<css?'OK tema primero':'FALLA');process.exit(boot>0&&boot<css?0:1)"
```

### AC-3 — Entorno runtime en Workers sin secretos en cliente

**Dado** un Worker con variables/secretos configurados, **cuando** se ejecuta una ruta privada, **entonces** `getEnv()` valida y entrega los valores en runtime; sin variables falla con error explícito enumerando solo claves.

- `src/lib/env.ts` no usa `import.meta.env` para obtener `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `APP_URL`, `NODE_ENV` ni `PROFILE_COOKIE_SECRET` en runtime; no hay parse top-level que rompa el arranque/aislamiento del Worker.
- Los consumidores usan `getEnv()` (sin captura top-level de valores); falta una variable → error que nombra la clave, nunca el valor.
- El bundle cliente está libre de secretos; `PROFILE_COOKIE_SECRET` solo existe como secreto de Worker/.dev.vars/CI placeholder, nunca en git ni en `.cloudflare/output/v1/workers/default/assets`.
- `.env.example` documenta todas las variables (incluido `PROFILE_COOKIE_SECRET`) y `.gitignore` ignora `.dev.vars`, `.wrangler/` y `.cloudflare/`.

**Verificación**

```bash
npm run check:guardrails
! grep -RInE "SUPABASE_URL|SUPABASE_ANON_KEY|PROFILE_COOKIE_SECRET|service_role" .cloudflare/output/v1/workers/default/assets
! grep -n "import\.meta\.env" src/lib/env.ts
```

### AC-4 — Caché de perfil con Web Crypto y secreto estable

**Dado** el módulo `src/lib/profile-cache.ts`, **cuando** se firman/leen cookies entre peticiones (y entre isolates simulados), **entonces** se conserva el contrato `vc_profile` v2 y se rechaza cualquier manipulación.

- Sin `node:crypto`, `Buffer`, `randomBytes`, `createHmac` ni `timingSafeEqual`; usa `crypto.subtle` HMAC-SHA256 y APIs Web.
- Secreto `PROFILE_COOKIE_SECRET` estable y validado; ausente o corto → fallo de entorno, sin fallback aleatorio.
- Funciones `async` y todos sus llamadores con `await`; `middleware.ts`, `auth/callback.ts`, `api/auth/verify.ts` y `api/auth/signout.ts` compilan y mantienen el flujo.
- Cookie: `HttpOnly`, `SameSite=Lax`, `Secure` en producción, `Path=/`, `maxAge=120`, versión 2, `uid` ligado al usuario; expiración/firma/`uid` inválidos → `null` y se refresca con `ensure_profile()`.
- `npm run test:profile-cache` cubre firma válida, payload/firma manipulados, `uid` ajeno, expiración y flags/TTL.

**Verificación**

```bash
npm run test:profile-cache
npm run check
! grep -nE "node:crypto|Buffer|randomBytes|timingSafeEqual" src/lib/profile-cache.ts
```

### AC-5 — Auth, CSRF, cabeceras, smokes y RLS intactos

**Dado** el build de Workers, **cuando** se ejecutan los smokes sobre servidores frescos y las pruebas de base de datos, **entonces** las 18 rutas y las políticas RLS se comportan igual que antes.

- `npm run test:smoke` y `npm run test:smoke:preview` → 18/18 rutas OK: públicas 200, `/403` 403, privadas redirigiendo a `/acceso`, sin errores Vite/Astro en HTML/logs y con `#vc-theme-boot` donde corresponde.
- `npm run db:test:pglite` → 133/133 PASS (sin cambios SQL/RLS).
- `POST /api/auth/signout` con `Origin` distinto de `APP_URL` devuelve 403 con `{ ok: false, error: { code: "forbidden" } }`; el flujo con `Origin === APP_URL` no es rechazado por CSRF.
- `/auth/callback` sin `code` devuelve 400; con configuración real, el redirect de Supabase Auth apunta a `${APP_URL}/auth/callback` y las cookies de sesión conservan `HttpOnly`/`SameSite=Lax`/`Secure` en producción.
- Documentación actualizada con Site URL y Redirect URLs de Supabase Auth para el Worker de producción y local.

**Verificación**

```bash
npm run test:smoke
npm run test:smoke:preview
npm run db:test:pglite
curl -s -o /tmp/vc-csrf.json -w "%{http_code}\n" -X POST http://127.0.0.1:4321/api/auth/signout -H "Origin: https://evil.example"
grep -q '"code":"forbidden"' /tmp/vc-csrf.json && echo "OK CSRF"
```

> El `curl` anterior se ejecuta contra el servidor de preview levantado para la prueba (o se incorpora al smoke); el resultado esperado es `403`.

### AC-6 — CI, `verify`, límites y aprobación humana

**Dado** el cambio completo, **cuando** se ejecuta la validación del repo y se revisa el despliegue, **entonces** todos los gates pasan y el coste/límites están verificados sin asumir cargos.

- `npm run verify` pasa de extremo a extremo en local y CI (guardrails, check, PGlite, build, budgets, smoke dev, smoke preview); CI usa Node 24 y añade el placeholder de `PROFILE_COOKIE_SECRET`.
- `check:guardrails` amplía la regla de runtime: `node:`/`Buffer` prohibidos en `src/lib/**` (con la prueba negativa correspondiente).
- Se documenta y verifica el tamaño comprimido del Worker frente al límite vigente del plan Free; si se supera, el ticket queda bloqueado con propuesta explícita de mitigación/plan para aprobación humana.
- Documentación (`docs/specs/`, `docs/feature-map.md`, `.env.example`) actualizada; `T-003` pasa a implementado solo tras aprobación humana y CI en verde.

**Verificación**

```bash
npm run verify
git grep -n "@astrojs/node\|dist/server/entry.mjs" -- ':!docs/specs/tickets/T-003-cloudflare-adapter.md' || true
git status --short
```

---

## 6. Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Incompatibilidad de peers/versiones Astro 7.5 + adapter v15 + Vue/Tailwind | Build/check roto | Resolver versiones exactas en lockfile y ejecutar `npm ci --include=dev`, `npm run check`, `npm run build` y `verify` antes de cerrar. |
| El adapter cambia la ruta del manifiesto/HTML y `check-budgets`/`smoke` dejan de medir el build real | Falsa sensación de verde | Helper común de resolución de salida; fallar si no se encuentra el artefacto; integrar manifiesto determinista si se ofusca; prueba negativa de presupuesto. |
| Secreto de perfil por isolate o ausente | Caché inválida, error 500 o firma predecible | Secreto `PROFILE_COOKIE_SECRET` gestionado como secreto de Worker, validación de longitud y prueba de firma entre isolates simulados. |
| Web Crypto es async y se olvida un `await` | Cookies corruptas, comparaciones con Promises | `npm run check` con tipos estrictos, `test:profile-cache` y revisión de todos los llamadores. |
| Variables de entorno solo disponibles en build y `undefined` en runtime | Fallo de auth/CSRF en producción | `getEnv()` runtime, sin captura top-level, smoke preview con vars/secretos de prueba. |
| Bundle Worker supera el plan gratuito o CPU excesiva | Despliegue fallido o coste no aprobado | Medir tamaño/CPU, eliminar Node-only innecesario, documentar límites; bloquear para aprobación humana si hace falta plan pago. |
| Supabase Auth mal configurado en el dominio del Worker | Callback/OAuth falla en producción | Documentar y verificar Site URL/Redirect URLs `${APP_URL}/auth/callback`; prueba real de login antes de cerrar. |
| Fuga de secretos en `.dev.vars` o docs | Seguridad | `.gitignore`, `.env.example` sin valores reales, `check:guardrails`, revisión de `git status` y del bundle cliente. |

---

## 7. Verificación y Definition of Done

1. Aprobar explícitamente este ticket (requiere aprobación humana por `package.json`, auth/redirects y secretos).
2. Implementar en una rama/worktree aislada; no mezclar con cambios funcionales de negocio.
3. Ejecutar y adjuntar evidencias de AC-1 a AC-6, incluyendo la prueba negativa de `landingRevealGuard` y la medición de tamaño del Worker.
4. Confirmar en CI los 6 gates en verde y ejecutar `npm run verify` localmente.
5. Actualizar specs/documentación y marcar el ticket/Issue como implementado solo tras la aprobación y verificación real; el `in-progress` del Issue se mantiene hasta entonces.


---

## 8. Resultado de implementación y evidencias (2026-12-18)

> Evidencia local con Node `24.22.3` / npm `11.19.1` en la rama `feat/cloudflare-adapter`
> (base `7827fe7`). Las variables de prueba son placeholders de CI
> (`SUPABASE_URL=https://supabase.co`, `SUPABASE_ANON_KEY` ≥ 20, `APP_URL=http://localhost:4321`,
> `NODE_ENV=production`, `PROFILE_COOKIE_SECRET` ≥ 32); no hay secretos reales en git.
> No se ejecutó CI remoto ni despliegue real contra Cloudflare/Supabase.

### 8.1 AC-1 — Versiones, adaptador y salida Cloudflare

- `package.json`: `astro ^7.5.2` (instalado `7.5.2`), `@astrojs/cloudflare ^15.0.0` (instalado `15.0.0`), `wrangler ^4.176.0` y `esbuild ^0.28.2` (dev); `@astrojs/node` eliminado de dependencias y de `astro.config.ts`.
- `cloudflare.config.ts`: Worker `vitalocio`, `compatibilityDate: '2026-12-16'`, `compatibilityFlags: ['nodejs_compat']`, `assets.htmlHandling: 'drop-trailing-slash'`, bindings `secret` para las 5 variables de la app (sin KV/D1/R2/IMAGES; solo `ASSETS` del adaptador). Espejo en `wrangler.jsonc`.
- `astro.config.ts`: `adapter: cloudflare({ imageService: 'compile' })`, `session: false`, `security: { checkOrigin: true }`, `landingRevealGuard()` intacto y plugin `externalParallaxAssets()` que reescribe modelos ONNX y wasm a URLs versionadas de jsDelivr (ningún `.onnx`/`.wasm` en `assets/`, por el límite de 25 MiB/archivo).
- `npm run build`: emite `.cloudflare/output/v1/config.json` + `.cloudflare/output/v1/workers/default/assets/` (102 archivos) y `bundle/` (107 archivos); `dist/` no se genera.
- `scripts/lib/build-output.mjs` es la fuente única de rutas para `check-budgets` y `smoke-routes`; ambos fallan con mensaje claro si falta el build.
- Estado del Issue: pendiente de CI remoto y despliegue; no se marcó cerrado en GitHub.

### 8.2 AC-2 — Landing y presupuestos

- `npm run check:budgets` (build Cloudflare): `/` con 2 `<script>`, script inline `1.9 KB ≤ 3 KB`, JS+CSS inicial `17.0 KB ≤ 18 KB`, diferido `122.0 KB ≤ 130 KB` (5 chunks); `/acceso` `18.1 KB`; rutas privadas entre `16.6 KB` y `88.3 KB` (presupuestos 120/150/180 KB).
- Greps de seguridad del cliente (64 archivos): `@supabase/supabase-js`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `PROFILE_COOKIE_SECRET`, `service_role`, `"zod"` y `zod/v4` ausentes.
- `#vc-theme-boot` es el primer `<script>` de `<head>` en el HTML de `/`; el único `import()` diferido es `img-auto-parallax`.
- Prueba negativa: se inyectó temporalmente `<script is:inline>void 0</script>` en `src/pages/index.astro`; `npm run build` salió con código `1` y `La landing tiene 3 <script>: se permiten exactamente el arranque de tema (#vc-theme-boot) y el reveal + loader diferido.` Fuente revertida y build regenerado.

### 8.3 AC-3 — Entorno runtime y secretos

- `src/lib/env.ts`: sin `import.meta.env` ni parse top-level; `getEnv()` lee `process.env` (disponible en Workers con `nodejs_compat`), valida con Zod (`SUPABASE_URL`, `SUPABASE_ANON_KEY ≥ 20`, `APP_URL` sin barra final, `NODE_ENV`, `PROFILE_COOKIE_SECRET ≥ 32`), memoiza por firma de valores y enumera solo claves en los errores.
- Consumidores (`middleware.ts`, `supabase.ts`, `api.ts`, layouts privados y rutas de auth) usan `getEnv()` en runtime.
- `.env.example`, `.gitignore` (`.dev.vars`, `.wrangler/`, `.cloudflare/`) y `.github/workflows/ci.yml` (placeholder `PROFILE_COOKIE_SECRET` y gate `test:profile-cache`) actualizados; `PROFILE_COOKIE_SECRET` no aparece en el bundle cliente.
- Prueba negativa: archivo temporal `src/lib/tmp-node-only-check.ts` con `node:crypto` + `Buffer`; `npm run check:guardrails` salió con código `1` con dos violaciones `[NODE-ONLY]`. Archivo eliminado; guardrail en verde de nuevo.

### 8.4 AC-4 — Caché de perfil con Web Crypto

- `src/lib/profile-cache.ts` usa `crypto.subtle` HMAC-SHA256 + `crypto.subtle.verify`, `TextEncoder`/`TextDecoder` y base64url con APIs Web; sin `node:crypto`, `Buffer`, `randomBytes`, `createHmac` ni `timingSafeEqual`.
- `readSessionProfile`/`writeSessionProfile`/`clearSessionProfile` son `async` y todos los llamadores usan `await`; contrato `vc_profile` v2 intacto (TTL 120 s, `uid` ligado, `HttpOnly`, `SameSite=Lax`, `Secure` en producción, `Path=/`).
- `npm run test:profile-cache`: **40 aserciones PASS** sobre el módulo real bundleado con esbuild (dos bundles simulan isolates), cubriendo firma válida, manipulación de payload/firma, `uid` ajeno, expiración, versión inválida, flags/TTL, secreto corto/ausente y entorno.

### 8.5 AC-5 — Auth, CSRF, cabeceras, smokes y RLS

- `npm run test:smoke` y `npm run test:smoke:preview`: **18/18 rutas + CSRF** en servidores frescos; públicas 200, `/403` 403, privadas redirigiendo a `/acceso`, sin errores Vite/Astro y con `#vc-theme-boot` como primer script donde corresponde.
- CSRF verificado en preview: `POST /api/auth/signout` con `Origin: https://evil.example` y `Content-Type: application/json` → `403` con `{"ok":false,"error":{"code":"forbidden","message":"Origen no permitido"}}`; con `Origin === APP_URL` → `200` (no rechazado por CSRF). `GET /auth/callback` sin `code` → `400` (`Falta el código de autenticación`).
- `npm run db:test:pglite`: 13 migraciones aplicadas, **133 PASS / 0 FAIL** (sin cambios SQL/RLS).
- Documentación de Site URL/Redirect URLs y runtime actualizada en `docs/specs/01`, `02`, `03`, `docs/feature-map.md` y `.env.example`; `grep` sin referencias activas a `@astrojs/node` ni `dist/server/entry.mjs` fuera de este ticket.

### 8.6 AC-6 — `verify`, CI, límites y coste

- `npm run verify` completo en verde: `check:guardrails` → `check` (0 errores/0 warnings/0 hints; 121 archivos) → `test:profile-cache` (40) → `db:test:pglite` (133/133) → `build` → `check:budgets` → `test:smoke` (18/18 + CSRF) → `test:smoke:preview` (18/18 + CSRF).
- Tamaño medido del build Cloudflare:
  - Worker (`bundle/`): **107 archivos**, **3,045,189 B ≈ 2.90 MiB sin comprimir**, **721,751 B ≈ 0.69 MiB gzip**, archivo máximo `virtual_astro_middleware.mjs` (795,076 B).
  - Assets estáticos (`assets/`): **102 archivos**, **3,706,703 B ≈ 3.54 MiB sin comprimir**, **2,661,223 B ≈ 2.54 MiB gzip**, archivo máximo `favicon.svg` (888,915 B).
- Límites vigentes de Cloudflare Workers Free consultados el 2026-12-18: 100,000 peticiones/día; CPU **10 ms por petición** (Paid: 5 min); memoria 128 MB; 64 variables de entorno/Worker; Worker **64 MiB sin comprimir** (no hay límite de tamaño comprimido); Static Assets **20,000 archivos** y **25 MiB/archivo**; arranque ≤ 1 s. El build entra holgadamente en tamaño, archivos y límites de assets; no se contrata ni asume plan pago.
- **Riesgo operativo de CPU:** el plan Free limita a 10 ms de CPU por petición y la documentación de Cloudflare señala que SSR/autenticación suelen consumir 10–20 ms. El bundle cabe en Free, pero la CPU real de SSR debe medirse en Cloudflare Observability tras el primer despliegue; si supera 10 ms de forma sostenida, se debe pausar y pedir aprobación humana antes de pasar a Workers Paid.
- Pendiente para cierre definitivo del Issue: ejecutar CI en GitHub (workflow actualizado) y desplegar con `cf deploy` configurando secretos del Worker y Site URL/Redirect URLs de Supabase Auth.
