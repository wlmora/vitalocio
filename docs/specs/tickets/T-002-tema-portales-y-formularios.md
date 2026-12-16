# T-002 — Tema claro/oscuro en portales y sistema de formularios VitalOcio

> **Estado:** aprobado e implementado — verificado el 2026-12-16 (`check:guardrails`, `check`, `build`, `check:budgets` en 16 rutas, `db:test:pglite` 133/133 PASS, `test:smoke` y `test:smoke:preview` en 18/18 rutas).
> **Prioridad:** media-alta (consistencia visual, accesibilidad y eficiencia de captura).
> **Ámbito:** layouts y todas las vistas de `/admin/**` y `/mi-espacio/**`; formularios de captura de ambos portales, de `/acceso` y `/403`; estilos y componentes compartidos de formulario; tema oscuro/claro en `/acceso` y `/403`.
> **Depende de:** `AGENTS.md` §2–§4, T-001 (tema en landing), specs 01 §7/§11/§13/§15, 02 §11, 03 §12/§17.
> **Supersede parcialmente:** T-001 §"Fuera de alcance" y §5 ("Portales: siguen el tema del sistema"): con T-002 los portales también tienen selector visible y persistente. La landing conserva intacto su comportamiento y su presupuesto (T-001 y enmienda §6).
> **Enmienda aprobada (2026-12-16):** además de los portales, `/acceso` y `/403` validan previamente el tema seleccionado (`vc-theme`) y muestran el toggle visible con `ThemeToggleScript`.
> **Fuera de alcance:** lógica de negocio, contratos de API, validaciones Zod de servidor, RLS, migraciones SQL, dependencias nuevas, selects personalizados, rediseño de sidebar/dashboard.

---

## 1. Problema y diagnóstico

### 1.1 Tema claro/oscuro solo en la landing

Hoy `#vc-theme-boot` vive únicamente en `src/layouts/BaseLayout.astro` y el único toggle visible está en el Header de la landing (`ThemeToggle`). `AdminLayout.astro` y `PortalLayout.astro` no tienen arranque de tema ni control: quien trabaja en el panel o en el portal no puede elegir claro/oscuro y, si navega desde la landing con una preferencia guardada en `localStorage['vc-theme']`, los portales la ignoran.

### 1.2 Formularios inconsistentes y desalineados

La captura de “Nuevo espacio” evidencia problemas sistémicos repetidos en casi todos los formularios:

1. **Grid impredecible:** `.form-grid` usa `repeat(auto-fit, minmax(min(100%, 13rem), 1fr))`; dentro de un diálogo `lg` de 46 rem caben 3 columnas de ancho variable. Campos hermanos tienen etiquetas, ayudas y errores de distinta longitud, por lo que los controles no comparten línea base ni altura.
2. **Controles con métricas distintas:** cada componente scoped define su propio `.control` (`padding: 0.5rem 0.75rem`) mientras `CurrencyInput` y `DateTimeField` usan `padding: 0.625rem 1rem`; los `select` nativos y `number` no igualan altura ni tipografía. Hay ~15 archivos con bloques `.form-grid`, `.form-summary` y `.control` duplicados que ya divergen entre sí.
3. **Spinner nativo:** los campos numéricos (`Aforo`, `Duración mínima`, cupos, sesiones, orden, etc.) usan `input type="number"` y muestran las flechas del navegador; además el `type="number"` permite notación científica/rueda y rompe la consistencia visual.
4. **Jerarquía y agrupación ausentes:** formularios largos (espacio, servicio, plan, asignación, familiar) vuelcan todos los campos en una rejilla plana sin secciones ni `fieldset/legend`; el usuario debe reconstruir el orden mentalmente.
5. **Envío poco semántico:** en los diálogos, el `<form>` está en el body y los botones del footer viven fuera con `type="button"` y `@click="save"`. Se pierde el envío con Enter y la asociación nativa botón→formulario; hay que replicar validación/foco manualmente.
6. **Estados y microinteracciones pobres:** errores solo con borde/texto, sin contador en textareas largas, checkboxes/radios nativos sin agrupación visual, y en móvil los controles usan `font-size: 0.875rem` (provoca zoom automático en iOS) y el diálogo no gestiona bien teclado móvil/alturas largas.

---

## 2. Decisiones de diseño

### 2.1 Tema

| ID | Decisión | Justificación |
|---|---|---|
| **T1** | Extraer el arranque a `src/components/ui/ThemeBoot.astro` (script inline `is:inline id="vc-theme-boot"`, primer elemento de `<head>`), usado por `BaseLayout`, `AdminLayout` y `PortalLayout`. | Una única fuente de verdad; misma clave `vc-theme`, mismos valores `'light' \| 'dark'`, mismo `try/catch` y ausencia de clase = tema del sistema. Cero FOUC en cualquier página. |
| **T2** | Reutilizar `ThemeToggle.astro` tal cual (botón nativo 44×44, icono sol/luna, `aria-pressed` y `aria-label` en español) en ambos layouts. | Consistencia con la landing y accesibilidad ya probada; no se agrega un tercer estado. |
| **T3** | Un solo toggle visible por página integrado en la topbar: en escritorio dentro de `.topbar__end`; en móvil junto al botón “Menú”/“Módulos”. Se reordena el contenedor derecho de la topbar a `.topbar__controls` sin cambiar el orden de tabulación lógico (marca → toggle → menú/identidad → salir). | Visible siempre, sin obligar a abrir el menú móvil. Si el ancho es crítico (< 30 rem) se oculta la etiqueta `.topbar__tag`, no el toggle. |
| **T4** | Lógica de alternancia en `src/components/ui/ThemeToggleScript.astro` (script de módulo TS compartido, incluido por ambos layouts antes de `</body>`). Usa `querySelectorAll('[data-theme-toggle]')`, `matchMedia('(prefers-color-scheme: dark)')` para resolver el tema efectivo y `localStorage` con `try/catch`. | Tipado estricto, sin duplicar el handler; soporta múltiples toggles si en el futuro se añade otro. La landing conserva su script inline actual sin cambios. |
| **T5** | La preferencia es de origen (`localStorage['vc-theme']`), por lo que landing, admin y portal comparten estado al navegar. | Ya es el contrato de T-001; no se añade `storage` listener (fuera de alcance, T-001 §2). |
| **T6** | Sin JS: el tema sigue al sistema; el botón queda inerte (no rompe nada). | Mejora progresiva real. |

### 2.2 Formularios

| ID | Decisión | Justificación |
|---|---|---|
| **F1** | Crear `src/styles/forms.css` (importado solo por `AdminLayout`, `PortalLayout` y `acceso.astro`; **no** por `BaseLayout`) con la capa común: `.form-grid`, `.form-grid__wide`, `.form-section`, `.form-summary`, `.form-actions`, `.control`, `.control--area`, `.control-group`, `.choice-group`, `.choice`, `.switch`, etc. | Elimina la deriva entre ~18 componentes y no toca el presupuesto CSS de la landing. Los componentes Vue dejan de declarar métricas propias de controles/grid. |
| **F2** | Grid estable de **2 columnas** en diálogos/paneles (1 columna por debajo de 40 rem de ancho del contenedor o viewport móvil), `align-items: start`, campos largos con `.form-grid__wide` (descripción, notas, amenidades, resúmenes). | Se acabaron las 3 columnas apretadas de “Nuevo espacio”; pares legibles y alineados desde la etiqueta. |
| **F3** | Agrupar formularios largos con `<fieldset class="form-section">` + `<legend>` visible (p. ej. “Identificación”, “Operación”, “Tarifas”, “Detalles”; “Datos personales”, “Contacto”, “Documento” en familiar). | Jerarquía semántica y visual; MWG Forms §1 exige `fieldset/legend` para grupos reales, no para estilo. |
| **F4** | Métrica única de control: `min-height: 2.75rem` (48 px en `pointer: coarse`), paddings/radio/borde/fondo/color/tipografía iguales para `input`, `select`, `textarea` y componentes compartidos; `font-size: max(1rem, 1em)` (evita zoom iOS); foco visible con `outline: 2px solid var(--color-focus-ring)` + halo cian sutil; error con `--color-border-danger` y texto; transiciones 160 ms y respeto a `prefers-reduced-motion`. | Consistencia, accesibilidad y cumplimiento de las guías de formularios. |
| **F5** | **Nuevo `NumberField.vue`** que envuelve `FormField`: `type="text"`, `inputmode="numeric"`, `pattern="[0-9]*"`, `autocomplete="off"`, filtra a dígitos, admite sufijo/unidad opcional (p. ej. “min”) y never muestra spinner. Sustituye todos los `input type="number"` de los formularios. | Elimina el spinner nativo y unifica el comportamiento; el servidor sigue validando rangos con Zod. |
| **F6** | **Nuevo `ChoiceGroup.vue`** basado en inputs nativos (`radio` o `checkbox`) visualmente ocultos con la receta accesible y etiquetas tipo pill/tarjeta con icono de check; `fieldset/legend` en el consumidor. Se usa en conjuntos de 2–5 opciones excluyentes (p. ej. dirección de vínculo, tipo de reserva) y en categorías de usuario (multi). Los `select` nativos permanecen para listas largas/dinámicas (spec 01 §11: **no se crean selects personalizados**). | Cumple la matriz de decisión de MWG Forms, mejora escaneo y tacto, conserva teclado/lector de pantalla. |
| **F7** | **Nuevo `SwitchField.vue`** para booleanos únicos (servicio elegible para planes, plan activo, puede reservar, es pagador): checkbox nativo con `role="switch"`, etiqueta visible, pista y error opcionales; pista de 44 px; foco visible; fallback en `forced-colors`. | Reemplaza checkboxes sueltos con una affordance clara; nativo y accesible. |
| **F8** | **Nuevo `TextareaField.vue`** que envuelve `FormField`: auto-crecimiento progresivo con `field-sizing: content` (con `rows` como fallback y `max-height`), contador visible `0 / máximo` cuando hay `maxlength`, sin bloquear resize. | Comodidad para descripciones/notas y guía de límites; mejora visual sin dependencias. |
| **F9** | `FormField.vue`: conservar contrato actual (`label`, `hint`, `error`, `required`, slot con `id/describedBy/invalid`); refinar espaciado, estilos y añadir soporte opcional de `meta`/contador. Errores por campo no son live; el resumen conserva `role="alert"`. | No rompe los 40 usos existentes; mantiene `useForm()` y anuncios accesibles sin duplicar. |
| **F10** | `AppDialog.vue`: panel en columna con `max-height: min(92dvh, …)`, body scrollable, header/footer fijos y footer con separador; en móvil ocupa casi todo el ancho/alto útil; `lg` pasa a ~50 rem. Los botones primarios de footer serán `type="submit"` asociados con `form="<id>"` al `<form>` del body; los `<form>` usan `@submit.prevent="save"` (se conserva botón deshabilitado solo durante la petición). | Recupera envío con Enter, asociación nativa y formularios largos usables en pantallas pequeñas. |
| **F11** | `CurrencyInput.vue` y `DateTimeField.vue` pasan a usar las clases comunes `.control` (sin métricas propias) y conservan su lógica (formato COP con cursor, conversión Bogotá). `SpacesPortal` unifica fecha/espacio con la misma capa visual. | Consistencia visual y comportamiento intacto. |
| **F12** | `acceso.astro` adopta `forms.css` y las clases comunes para correo/OTP (un solo input OTP, `autocomplete="one-time-code"`, `inputmode="numeric"`, sin dividir), estado `aria-invalid`/`aria-describedby` y foco; sin cambiar endpoints ni flujo OAuth/OTP. `/acceso` y `/403` usan `ThemeBoot`, muestran `ThemeToggle` y cargan `ThemeToggleScript` (enmienda aprobada). | Es el formulario de entrada al producto y debe verse igual de cuidado y respetar el tema elegido antes del primer pintado. |
| **F13** | Los filtros tipo búsqueda se envuelven en `<search>` cuando aplique; botones secundarios llevan `type="button"`; no se deshabilita el submit para bloquear validación; se mantienen `novalidate` + `useForm()`. | Cumple MWG Forms y conserva validación actual (blur/submit). |
| **F14** | Sin nuevas dependencias, sin `any`, sin hex fuera de `global.css`/`svg.ts`/`site.ts`, solo tokens semánticos existentes. | Guardrails del proyecto. |

### 2.3 ADN visual (producto, no landing)

- Herramienta familiar y serena: superficie `--color-bg-surface`, bordes `--color-border-strong`, radios `--radius-sm`/`--radius-md`; Plus Jakarta Sans en etiquetas/controles; Lora solo en títulos de diálogo (ya existente).
- Acento cian contenido: foco, selección de controles y acentos de sección; verde/rojo/ámbar solo para estados semánticos. Sin gradientes ni halos decorativos dentro de los campos.
- Movimiento al servicio del estado: transición de borde/fondo/check 160 ms `--ease-organic`, foco con halo suave, sin animaciones de layout ni entradas coreografiadas; `prefers-reduced-motion` ya las neutraliza.
- Copy de acción explícito en botones (“Crear espacio”, “Guardar cambios”) y ayudas persistentes (no placeholders como única instrucción).

---

## 3. Alcance por archivo

### 3.1 Nuevos

| Archivo | Contenido |
|---|---|
| `src/components/ui/ThemeBoot.astro` | Script inline `#vc-theme-boot` (primer elemento de `<head>`). |
| `src/components/ui/ThemeToggleScript.astro` | Script TS de alternancia/sincronización de `[data-theme-toggle]`. |
| `src/styles/forms.css` | Capa común de formularios/controles (solo portales + acceso). |
| `src/components/admin/shared/NumberField.vue` | Numérico accesible sin spinner, sufijo opcional. |
| `src/components/admin/shared/ChoiceGroup.vue` | Radios/checkboxes nativos en pills/tarjetas. |
| `src/components/admin/shared/SwitchField.vue` | Interruptor booleano accesible. |
| `src/components/admin/shared/TextareaField.vue` | Textarea con auto-crecimiento y contador. |

### 3.2 Modificados (previsión)

- **Layouts/tema:** `src/layouts/BaseLayout.astro` (usa `ThemeBoot`, salida equivalente), `src/layouts/AdminLayout.astro`, `src/layouts/PortalLayout.astro` (ThemeBoot primero en `<head>`, import de `forms.css`, `ThemeToggle` en topbar, `ThemeToggleScript`, ajuste responsive de topbar).
- **Compartidos:** `FormField.vue`, `AppDialog.vue`, `CurrencyInput.vue`, `DateTimeField.vue`, `ConfirmDialog.vue`.
- **Admin (13 archivos):** `SpacesManager.vue`, `ServicesManager.vue`, `ServiceSessionsPanel.vue`, `PlansManager.vue`, `PlanAssignmentPanel.vue`, `CampaignsManager.vue`, `CampaignActivitiesPanel.vue`, `BookingFormDialog.vue`, `BookingsManager.vue`, `UsersManager.vue`, `UserDetailPanel.vue`, `RelationsPanel.vue`, `IntentsManager.vue`.
- **Portal:** `IntentForm.vue`, `SpaceBookingDialog.vue`, `SpacesPortal.vue`, `DependentDialog.vue`, `BookingDialog.vue`, `CancelDialog.vue` (y cualquier input/select/textarea restante en `HealthPortal`/`SessionExplorer` que use controles de formulario).
- **Acceso y error:** `src/pages/acceso.astro` (estilos/clases y atributos accesibles de sus campos; sin cambios de flujo; toggle de tema) y `src/pages/403.astro` (toggle de tema).
- **Documentación (tras implementación):** specs 01 (tema y sistema de formularios), 02 (tabla de componentes §11.5, semántica de diálogos), 03 (tema en portal + formularios), `docs/feature-map.md`, y nota de enmienda en T-001 sobre portales.

---

## 4. Criterios de aceptación

### AC-1 — Tema claro/oscuro en todas las páginas de admin y portal

- `AdminLayout` y `PortalLayout` renderizan `#vc-theme-boot` como primer `<script>` dentro de `<head>`, antes de cualquier hoja de estilos. Con `localStorage['vc-theme'] = 'light' | 'dark'` y recarga, `<html>` ya tiene la clase y `color-scheme` correctos antes del primer pintado (sin FOUC).
- Todas las rutas bajo `/admin/**` y `/mi-espacio/**` muestran `ThemeToggle` en la topbar (escritorio y móvil, sin abrir el menú móvil). El toggle funciona con ratón, teclado (`Enter`/`Espacio`) y actualiza `aria-pressed`/`aria-label` (“Cambiar a modo claro/oscuro”).
- Al alternar se guarda `vc-theme` y el cambio se refleja en landing/admin/portal al navegar; con almacenamiento bloqueado o `vc-theme` corrupto no hay excepciones no capturadas y se usa el tema del sistema.
- Sin JS el tema sigue al sistema; el botón no rompe el HTML.
- La landing conserva exactamente 2 `<script>` y su presupuesto (`check-budgets`), sin cambios visuales ni de comportamiento.

### AC-2 — Formularios ordenados, semánticos y accesibles

- “Nuevo espacio” y el resto de formularios usan la rejilla común de 2 columnas (1 en móvil) con campos anchos a ancho completo; todos los controles de la misma fila comparten altura, padding, borde, radio y tipografía; sin 3 columnas apretadas ni saltos de alineación.
- Los formularios largos están agrupados con `<fieldset>/<legend>` visible; cada control tiene `<label>` asociada, ayuda persistente y error vinculado por `aria-describedby` + `aria-invalid`; el resumen de errores mantiene `role="alert"` y el foco va al primer campo inválido.
- Envío con Enter funciona en inputs de diálogos y formularios inline; el botón primario del footer es `type="submit"` asociado al form por `form="id"` (o está dentro del form). No hay doble submit; se deshabilita durante la petición.
- Todos los campos numéricos usan `NumberField` (o `CurrencyInput`): sin spinner nativo, `inputmode="numeric"`, sin rueda/notación científica accidental; los rangos siguen validándose en servidor.
- Conjuntos pequeños de opciones usan radios/checkboxes nativos estilizados (`ChoiceGroup`); booleanos únicos usan `SwitchField`; los selects nativos permanecen para listas largas (no hay selects personalizados).
- Textareas largas usan `TextareaField` con contador visible y auto-crecimiento contenido; `maxlength` se respeta.
- Los controles cumplen en ambos temas: foco visible de 2 px, borde/estado de error distinguible sin depender solo del color (mensaje textual), objetivos táctiles ≥ 44 px (48 px en puntero grueso), `font-size` efectivo ≥ 1 rem en controles, sin zoom automático en iOS.
- Revisión responsive a 320 px, 768 px, 1024 px y zoom 200 %, con teclado completo, `prefers-reduced-motion` y `forced-colors`: sin desbordes horizontales, sin controles inalcanzables, sin contenido cortado en diálogos largos.

### AC-3 — Cobertura total y consistencia

- Todos los formularios listados en §3.2 usan la capa común y los componentes nuevos donde corresponden; se eliminan las definiciones locales duplicadas de `.control`, `.form-grid`, `.form-grid__wide`, `.form-summary` y `.form-actions` que queden cubiertas por `forms.css`.
- `AppDialog` mantiene cierre con X, Esc y backdrop, devolución de foco y `dismissible=false` durante peticiones; el nuevo layout con scroll interno no rompe el foco nativo.
- `/acceso` mantiene su flujo OTP/OAuth intacto y usa la misma métrica visual de controles.

### AC-4 — Gates, presupuestos y documentación

- `npm run check:guardrails` → PASS (sin hex fuera de excepción, sin `any`/`@ts-ignore`/`@ts-expect-error`, sin secretos, SSR intacto).
- `npm run check` → 0 errores / 0 warnings / 0 hints.
- `npm run build` → éxito.
- `npm run check:budgets` → todas las rutas OK; `/` mantiene `2 <script>`, JS+CSS ≤ 18 KB, script ≤ 3 KB, diferido ≤ 130 KB; las 14 rutas privadas no superan sus límites (120/150/180 KB).
- Sin cambios en `src/pages/api/**`, `src/lib/**` (salvo que se requiera un tipo compartido de formulario, no previsto), `supabase/migrations/**`, `package.json` dependencias ni `astro.config.ts` (salvo que el guard de landing exija ajustar la ubicación del script de arranque; en ese caso se documenta y se valida con prueba negativa).
- `npm run test:smoke` y `npm run test:smoke:preview` → 18/18 rutas OK (públicas 200, `/403` 403, privadas redirigiendo a `/acceso`, sin errores de Vite/Astro).
- `scripts/check-guardrails.mjs` valida además que todo import relativo resuelva a un archivo existente (probado con un import roto temporal).
- Documentación actualizada (specs 01/02/03, feature-map, nota en T-001) y `docs/specs/tickets/T-002-*.md` marcada como implementada/verificada tras la aprobación y cierre.

---

## 5. Verificación planificada

1. Automática: `npm run check:guardrails && npm run check && npm run build && npm run check:budgets`; revisar que el landing HTML siga con `#vc-theme-boot` antes del CSS y 2 scripts; revisar presupuesto de cada ruta privada.
2. Tema: DevTools con `vc-theme=light|dark|corrupto` y storage bloqueado; navegación landing → acceso → admin/portal; captura antes del pintado (CPU ×6) sin flash; recorrido teclado y Axe/Lighthouse en una ruta admin y una portal.
3. Formularios: “Nuevo espacio” en claro/oscuro y 320/768/1440 px; resto de diálogos y formularios inline de ambos portales; validación con errores de servidor simulados; Enter en campos de diálogo; Espacio/Enter en radios/checkbox/switch; zoom 200 %; `forced-colors`.
4. Prueba de regresión: `npm run db:test:pglite` (no se espera impacto, pero se corre para confirmar que no hubo cambios accidentales).

---

## 6. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Extraer `ThemeBoot` altera el orden/recuento de scripts de la landing y rompe `landingRevealGuard`. | Verificar en build que el HTML de `/` conserve 2 scripts, `#vc-theme-boot` primero en `<head>` y el guard pase; si Astro reordena, mantener el script inline en `BaseLayout` y reutilizar `ThemeBoot` solo en portales. |
| `forms.css` importado por error vía `BaseLayout` infla el presupuesto de la landing. | Importarlo explícitamente en `AdminLayout`, `PortalLayout` y `acceso.astro`; comprobar `check:budgets` de `/`. |
| Wrappers `NumberField`/`TextareaField` rompen `v-model` o `@blur`/`@input` de `useForm`. | Contratos tipados que reenvían `update:modelValue`, `blur` e `input`; pruebas manuales de validación y revisión de cada uso; el servidor sigue siendo autoridad. |
| Botones `type=submit` con `form="id"` generan doble envío o IDs duplicados. | Un ID único por diálogo, `@submit.prevent` en el form, botón deshabilitado con `submitting`; revisar cada componente. |
| Controles personalizados (`ChoiceGroup`/`SwitchField`) pierden accesibilidad. | Inputs nativos reales visualmente ocultos (no `display:none`), foco visible en el control visual, `fieldset/legend`, pruebas con teclado/lector y `forced-colors`. |
| Topbar móvil desborda a 320 px al añadir el toggle. | Contenedor `.topbar__controls` con `min-width: 0`; ocultar `.topbar__tag` en anchos estrechos; verificar 320 px. |
| Alcance excesivo en 20+ componentes. | Migración mecánica por patrones comunes, sin tocar lógica de negocio; validar con check/build/budgets y prueba funcional de cada formulario. |


---

## 7. Implementación y verificación (2026-12-16)

- **Tema:** `ThemeBoot.astro` (`#vc-theme-boot`) es el primer elemento de `<head>` en `BaseLayout`, `AdminLayout` y `PortalLayout`. `AdminLayout` y `PortalLayout` muestran `ThemeToggle` en `.topbar__controls` (escritorio y móvil) y cargan `ThemeToggleScript.astro`; `BaseLayout` acepta `showThemeToggle`/`themeToggleScript`, usados por `/acceso` y `/403`. `.topbar__tag` se oculta bajo 34 rem para proteger 320 px.
- **Formularios:** `src/styles/forms.css` se importa solo en `AdminLayout`, `PortalLayout` y `acceso.astro`. Se crearon `NumberField`, `TextareaField`, `ChoiceGroup` y `SwitchField`; se actualizaron `FormField` (contador + error con icono), `CurrencyInput`, `DateTimeField`, `ConfirmDialog`, `DataTable` y `AppDialog` (body scrollable, footer fijo, submit por `form="id"`). Se migraron los 13 componentes admin y los 6 componentes portal listados en §3.2, además de `acceso.astro`; se retiraron las definiciones locales duplicadas de `.control`, `.form-grid`, `.form-summary` y controles de formulario.
- **Envío:** cada diálogo tiene `id` de formulario único y botón primario `type="submit" form="<id>"`; los formularios inline conservan submit nativo. Enter envía, `submitting`/`saving` deshabilita solo durante la petición.
- **Gates ejecutados:** `npm run check:guardrails` PASS; `npm run check` 0 errores/0 warnings/0 hints; `npm run build` PASS (landing con 2 `<script>`, `#vc-theme-boot` primero); `npm run check:budgets` 16/16 rutas OK (`/` 1.9 KB script / 16.9 KB js+css); `npm run db:test:pglite` 133/133 PASS.

### Modern Web Guidance

Guía `forms` consultada (versión más reciente disponible `2026_12_03-43a3eefc`): `<form>` con `submit` real, `<fieldset class="form-section">` con `<legend>` para grupos reales, `type="button"` en acciones secundarias, controles nativos (`<select>` para listas largas, sin selects personalizados), `inputmode`/`autocomplete` correctos, foco visible y errores anunciados con texto; guía `dialog`: `<dialog>` nativo sin `role="dialog"` ni focus trap manual.

---

## 8. Enmienda de verificación y pulido visual (2026-12-16)

### 8.1 Verificación real sobre servidor fresco

- **Diagnóstico:** el error `Failed to load url ../styles/forms.css` en `/admin` provino de un `astro dev` iniciado antes de crear/importar `forms.css`; Vite conservó la resolución fallida en caché. El archivo y el import existían en HEAD; tras reiniciar el servidor, `/admin` volvió a responder correctamente.
- **Smoke HTTP (`scripts/smoke-routes.mjs`, scripts `test:smoke` y `test:smoke:preview`):** arranca un servidor propio en un puerto libre (no reutiliza un dev lock activo), descubre todas las rutas de `src/pages/**` (18), valida estados esperados (públicas 200, `/403` 403, privadas `/admin/**` y `/mi-espacio/**` redirigen a `/acceso` sin sesión), ausencia de 5xx y de marcadores de error de Vite/Astro en HTML y logs, y presencia de `#vc-theme-boot` y toggle donde corresponde. Integrado en CI como gates 5 y 6.
- **Guardrail de imports (`scripts/check-guardrails.mjs`):** todo import relativo (`./`, `../`) en `.astro`, `.vue`, `.ts`, `.css` y `.mjs` debe resolver a un archivo real. Se validó con un archivo roto temporal y se documenta la regla de reiniciar `astro dev` al crear/renombrar archivos importados.
- **Comando compuesto:** `npm run verify` encadena guardrails, check, PGlite, build, presupuestos y ambos smokes.

### 8.2 Pulido de formularios y tablas admin

- **Disponibilidad (`SpacesManager.vue`):** el formulario de consulta pasa de flex desalineado a grid (`Repeat(auto-fit, minmax(min(100%, 13rem), 1fr))`) con campos alineados arriba y acciones (`Consultar`) en fila propia.
- **Tablas (`DataTable.vue` + `types.ts`):** nuevos metadatos de columna `minWidth` y `nowrap` aplicados en `<th>/<td>` en escritorio y neutralizados en modo tarjeta móvil; se conserva el scroll horizontal de la región cuando la tabla suma anchos mínimos.
- **Fechas/horas:** nuevo `StackedDateTime.vue` (fecha con `formatBogotaDate`, hora con `formatBogotaTime` en dos líneas). Se corrigió `IntentsManager.vue`, que pasaba un ISO completo a `formatBogotaDateOnly` (devolvía `—`) y duplicaba la fecha en la línea de hora; ahora usa `formatBogotaDate`/`StackedDateTime`. Se aplicaron anchos/nowrap y formato consistente en `PlanAssignmentPanel.vue` (vigencia en dos líneas `Inicio → Vence`, saldo y beneficiarios sin compresión), `BookingsManager.vue`, `ServiceSessionsPanel.vue`, `CampaignActivitiesPanel.vue`, `CampaignsManager.vue`, `PlansManager.vue`, `ServicesManager.vue`, `SpacesManager.vue`, `UsersManager.vue` y `RelationsPanel.vue`.

### 8.3 Lección aprendida

Un smoke de rutas reales sobre servidor fresco detecta fallos de resolución/hidratación que `check` y `build` no ven (p. ej. caché de Vite o redirecciones SSR), y el guardrail de imports evita que un import relativo roto llegue al commit. Ambos son gates obligatorios en el Definition of Done (`AGENTS.md` §5) y en CI.
