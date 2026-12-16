# T-001 — Selector de tema Claro / Oscuro en el Header de la landing

> **Issue:** [#1 — [FEAT] Agregar selector de tema Claro / Oscuro en el Header de la Landing Page](https://github.com/wlmora/vitalocio/issues/1)
> **Estado:** aprobado e implementado — incluye la enmienda de tema global aprobada el 2026-12-14 (toda la landing voltea claro/oscuro sin excepciones; ver §6)
> **Prioridad:** baja (mejora estética / preferencia de usuario)
> **Ámbito:** landing pública `/` (`Header` en variante `overlay`) y arranque de tema en `BaseLayout`.
> **Depende de:** `AGENTS.md` §2–§3, `docs/specs/01-arquitectura-y-sistema-diseno.md` §7.4, §8.2, §11.3, §13.1.
> **Fuera de alcance:** portales `/mi-espacio` y `/admin`, estado “Sistema” de tres posiciones, sincronización entre pestañas, cambio de `theme-color` en runtime y cualquier hidratación Vue.

---

## 1. Problema y contexto

La landing arranca con el tema del sistema (`color-scheme: light dark`) y no ofrece control visible. El sistema de diseño ya soporta `.light` / `.dark` en `<html>`, `light-dark()` y superficies forzadas (`.surface-dark` en el Hero). El selector de tema existente en `/ui-kit` (§11.3) es una herramienta de QA: no persiste y no debe reutilizarse tal cual.

El ticket pide un botón accesible en el Header de la landing que alterne claro/oscuro, sin FOUC al recargar, con el logotipo y los textos legibles sobre el Hero oscuro, y sin romper el presupuesto de JavaScript.

### 1.1 Restricción estructural detectada (requiere decisión)

`AGENTS.md` §2 y spec 01 §13.1 fijan **un único `<script>`** en la landing; `landingRevealGuard()` (`astro.config.ts`) y `check:budgets` (`scripts/check-budgets.mjs`) lo hacen cumplir. Para eliminar el FOUC, el tema debe aplicarse **antes del primer pintado**, y eso solo es posible con un script bloqueante en `<head>`: un módulo diferido (el reveal actual) llega tarde.

**Decisión propuesta:** aceptar **dos** `<script>` en la landing:

1. `#vc-theme-boot` — inline, bloqueante, mínimo (~0.3 KB), en `<head>`, sin `src`.
2. El script actual de reveal + loader diferido, sin cambios de comportamiento.

Esto exige enmendar `AGENTS.md` §2, spec 01 §13.1/§15.2 y ampliar `landingRevealGuard()` y el presupuesto de `/` de `1` a `2` scripts, **manteniendo el tope de 3 KB gzip y el total de 17 KB**. Se descarta fusionar el reveal dentro del script de arranque: obligaría a mover el reveal a `<head>` y esperar `DOMContentLoaded`, alterando un script ya ajustado contra parpadeos.

---

## 2. Decisiones de diseño

| ID | Decisión | Justificación |
|---|---|---|
| **D1** | Clave `vc-theme` en `localStorage` con valores `'light'` \| `'dark'`. Ausencia de clave = seguir al sistema. | Contrato mínimo, alineado con el nombre del producto; no se añade el tercer estado “Sistema” al botón. |
| **D2** | El arranque vive en `BaseLayout.astro` (páginas públicas), no solo en la landing. | La preferencia sobrevive a la navegación a `/acceso` y `/403` sin volver a parpadear. `/ui-kit` conserva su selector de QA, que reinicia a “Sistema” al cargar. |
| **D3** | El botón solo se renderiza en el Header de la landing (`variant="overlay"`), mediante prop explícita. | El issue es de landing; portales y `/ui-kit` no cambian. |
| **D4** | ~~El Header `overlay` fuerza la variante dark del logo; el Hero es siempre oscuro.~~ **Superseded por la enmienda §6:** el Header `overlay` y el Hero siguen el tema global (scrim con `var(--color-bg-primary)`, logo y textos por tokens semánticos). | El requisito vigente (2026-12-14) es que **toda** la landing volteee claro/oscuro sin excepciones; los scrims tokenizados garantizan contraste en ambos temas. |
| **D5** | Sin Vue. El click handler vive en el script de landing ya existente; el arranque es un inline `is:inline`. | Cero hidratación; se mantiene el modelo Zero-JS. |

### 2.1 Archivos afectados (previsto)

| Archivo | Cambio |
|---|---|
| `src/layouts/BaseLayout.astro` | Script `is:inline` de arranque como primer elemento de `<head>`; prop para el toggle. |
| `src/components/layout/Header.astro` | Prop `showThemeToggle?: boolean`; grupo de acciones (`brand` / `nav` / `toggle` + `cta`); botón 44×44. |
| `src/components/ui/ThemeToggle.astro` | Nuevo botón accesible con iconos `sun`/`moon` de `@lucide/astro` (`aria-hidden`). |
| `src/pages/index.astro` | Activa el toggle y sincroniza `aria-pressed`/`aria-label`; añade el handler al script existente. |
| `astro.config.ts` | `landingRevealGuard()`: permite exactamente 2 scripts, identificando el de arranque por marcador. |
| `scripts/check-budgets.mjs` | Ruta `/`: `scripts: 2` (sin tocar `scriptGzipKb`, `gzipKb` ni `deferredGzipKb`). |
| `AGENTS.md`, `docs/specs/01-*.md` | Enmienda documental 1 → 2 scripts con el mismo presupuesto. |

---

## 3. Criterios de aceptación

### AC-1 — Sin FOUC: el tema se aplica antes del primer pintado

**Dado** un usuario con `vc-theme` guardado (`'light'` o `'dark'`) que recarga la landing,
**cuando** el navegador empieza a pintar,
**entonces** `<html>` ya tiene la clase `.light`/`.dark` correspondiente y `color-scheme` coherente, sin ningún frame con el tema equivocado.

- El script `#vc-theme-boot` (inline, bloqueante) es el **primer** `<script>` dentro de `<head>`, antes de las hojas de estilo.
- Aplica `document.documentElement.classList.add('light'|'dark')` y fija `document.documentElement.style.colorScheme` con el mismo valor; envuelto en `try/catch` para que un `localStorage` inaccesible nunca bloquee el render.
- Sin `vc-theme` válido no se añade clase ni estilo: se mantiene `color-scheme: light dark` (comportamiento actual).

**Verificación**

```bash
node -e "const h=require('fs').readFileSync('dist/client/index.html','utf8');const head=h.slice(0,h.indexOf('</head>'));const boot=head.indexOf('id=\"vc-theme-boot\"');const css=head.indexOf('rel=\"stylesheet\"');console.log(boot>0&&boot<css?'OK':'FALLA')"
```

Manual: DevTools → Application → Local Storage (`vc-theme=light` y `vc-theme=dark`), cache deshabilitada y CPU ×6, recargar 10 veces grabando pantalla; no debe verse un flash del tema opuesto. Repetir con `vc-theme` corrupto (`'foo'`): arranca con el tema del sistema.

---

### AC-2 — Persistencia en `localStorage`

**Dado** el botón visible en el Header de la landing,
**cuando** el usuario alterna el tema,
**entonces** se guarda la elección en `localStorage['vc-theme']` con el valor `'light'` o `'dark'`, y la elección sobrevive a recargas y navegación a `/acceso` y `/403`.

- La clave es exactamente `vc-theme`; no se escriben otros valores.
- Al alternar se escribe **el tema resuelto opuesto** al actual: si el tema efectivo es oscuro (por clase o por `prefers-color-scheme`), el click fija `'light'`; si es claro, fija `'dark'`.
- Lectura y escritura en `try/catch`: en modo privado o con almacenamiento bloqueado el botón sigue alternando la clase en memoria, sin lanzar excepciones ni romper la consola.
- Un valor inválido se ignora y se trata como ausencia de preferencia.

**Verificación**

En consola tras cada click y recarga:

```js
localStorage.getItem('vc-theme')                                  // 'light' | 'dark'
document.documentElement.classList.contains('dark')               // coincide con el valor
```

Comprobar que tras navegar a `/acceso` y volver a `/` la clase persiste. Probar con `localStorage.setItem = () => { throw new Error('quota') }` inyectado antes del click: no debe aparecer excepción no capturada.

---

### AC-3 — `BrandLogo` y textos correctos sobre el Hero en ambos temas (enmendado §6)

**Dado** el Header `overlay` sobre el Hero en modo claro y en modo oscuro,
**cuando** se cambia el tema,
**entonces** el logotipo y los textos del Header permanecen legibles **y voltean con el tema global**: el scrim usa `var(--color-bg-primary)`, el logo sigue `--brand-logo-*-display` de la raíz y los textos usan tokens semánticos.

- En la landing, con `.light`: `.brand-logo__variant--light` visible y `--color-text-primary` navy-950; con `.dark`: variante dark e ivory. Ninguna sección de la landing usa `.surface-dark` (solo los previews del UI Kit).
- El contraste texto/fondo es ≥ 4.5:1 y el del logotipo (objeto gráfico) ≥ 3:1 contra el scrim en ambos temas.
- En el Header `solid` (`/acceso`, `/403`), igual: el logo sigue al tema.
- Alternar no produce salto de layout: el ancho del logo no cambia (`--brand-logo-width`) y el Header conserva su alto.

**Verificación**

```js
// En /, con .light y luego .dark
getComputedStyle(document.querySelector('.brand-logo__variant--light')).display // 'block' / 'none'
getComputedStyle(document.querySelector('.brand-logo__variant--dark')).display  // 'none' / 'block'
```

Revisar contraste con DevTools (selector de color sobre el scrim) en ambos temas y medir CLS en el panel Performance durante el toggle (`≤ 0.05`).

---

### AC-4 — Accesibilidad del botón (`aria-pressed` / `aria-label`)

**Dado** un usuario de teclado o lector de pantalla,
**cuando** enfoca y activa el botón,
**entonces** el control anuncia su estado y su acción de forma comprensible y cumple los mínimos táctiles y de foco.

- `<button type="button">` real (no `div`), con área mínima 44×44 px y sin `outline: none`.
- `aria-pressed="true"` cuando el tema oscuro está activo; `"false"` en claro. Se sincroniza en el arranque y tras cada cambio.
- `aria-label` en español y contextual: `"Cambiar a modo claro"` cuando está en oscuro, `"Cambiar a modo oscuro"` cuando está en claro.
- El icono (`sun`/`moon`) lleva `aria-hidden="true"`; el botón no depende del icono para tener nombre accesible.
- Funciona con `Enter` y `Espacio`, muestra `:focus-visible` con `--color-focus-ring` y respeta `prefers-reduced-motion` (sin transición obligatoria).
- Orden de tabulación: marca → navegación → toggle → CTA.

**Verificación**

- Axe DevTools / Lighthouse Accessibility sobre `/`: **0 violaciones** en el Header.
- Recorrido solo con teclado en Chrome, Firefox y Safari: foco visible, activación con `Enter`/`Espacio`, `aria-pressed` y `aria-label` cambian como se describe.
- Inspeccionar el DOM renderizado (no solo el fuente Astro) para confirmar los atributos tras el toggle.

---

### AC-5 — Cumplimiento estricto de presupuestos y guardas de build

**Dado** el cambio implementado,
**cuando** se ejecuta la validación completa,
**entonces** `npm run check`, `npm run build` y `npm run check:budgets` pasan sin errores y la landing conserva su presupuesto.

- `landingRevealGuard()` acepta exactamente **2** `<script>`: el de arranque (identificado por `id="vc-theme-boot"`, inline, sin `src`, sin exigencia de `IntersectionObserver`) y el de reveal (que sigue exigiendo `IntersectionObserver` y el `import()` dinámico exclusivo de `img-auto-parallax`). Un tercer script o un chunk diferido ajeno siguen rompiendo el build.
- `check-budgets` para `/`: `2 <script> (presupuesto 2)`, `script ≤ 3.0 KB` gzip, `js+css ≤ 17.0 KB`, `diferido ≤ 130 KB`; el resto de rutas sin regresiones.
- El JS añadido (arranque + handler) no introduce dependencias, `client:*` ni terceros; el handler reutiliza el script de landing existente.
- La enmienda documental (1 → 2 scripts, mismo tope de 3 KB) queda aplicada en `AGENTS.md` §2 y spec 01 §13.1/§15.2.

**Verificación**

```bash
npm run check
npm run build
npm run check:budgets
```

Salida esperada: `OK /` con `2 <script>` y todas las rutas en `OK`; cualquier `FALLA` invalida el ticket. Prueba negativa manual: inyectar un tercer `<script>` en `index.astro` debe hacer fallar `npm run build` con el mensaje del guard.

---

## 4. Definición de Hecho

1. Los cinco criterios anteriores verificados en local (Chrome, Firefox, Safari).
2. `npm run check` → 0 errores; `npm run build` → éxito; `npm run check:budgets` → todas las rutas OK.
3. Sin colores hexadecimales fuera de `src/styles/global.css`, sin `any`, sin variantes `dark:` en componentes.
4. Documentación enmendada (`AGENTS.md`, spec 01) y este ticket marcado como aprobado/implementado.

## 5. Riesgos y notas

- **Enmienda constitucional:** pasar de 1 a 2 scripts toca `AGENTS.md`; sin aprobación explícita no se implementa.
- **`/ui-kit`:** su selector de QA reinicia a “Sistema” al cargar y prevalece sobre el arranque; es intencional y no se modifica.
- **Portales:** ~~siguen el tema del sistema; el arranque no se añade a `PortalLayout`/`AdminLayout` en este ticket.~~ **Enmienda T-002 (2026-12-16):** `AdminLayout` y `PortalLayout` incorporan `ThemeBoot`, `ThemeToggle` en la topbar y `ThemeToggleScript`; `/acceso` y `/403` muestran el toggle y validan el tema previo. La preferencia `vc-theme` es compartida entre landing, acceso y portales.
- **`theme-color`:** las metas siguen `prefers-color-scheme`; un override manual puede dejar la barra del navegador con el color del sistema. Se acepta como deuda menor fuera de alcance.
- **Primer render sin JS:** sin JavaScript no hay toggle ni persistencia; el sitio mantiene el comportamiento actual (tema del sistema).

## 6. Enmienda — Tema global en toda la landing (2026-12-14)

Aprobada por el usuario tras la implementación inicial: **toda la landing cambia de tema sin excepción de componentes**. Esta enmienda supersede D4 y el AC-3 original (Hero/Header siempre oscuros).

- Se retiran `.surface-dark` de `Hero`, `ManifestoBand`, `FinalCta` y `Footer`. Las clases `.surface-*` quedan solo para los previews del UI Kit.
- Hero: los scrims pasan de `--vc-navy-950` crudo a `color-mix(--color-bg-primary …)` (voltea con `light-dark()`); el badge usa `--color-bg-surface` sólido. La foto es el mismo asset en ambos temas (miráse como media, no como superficie): el velo del scrim es lo que voltea.
- Header `overlay`: fuera los tokens locales ivory/slate forzados, el foco cyan local y el logo dark forzado; scrim superior con `--color-bg-primary`.
- `.skip-link` y la aurora `light-cove` también siguen el tema (tokens semánticos / opacidad reducida en claro).
- Verificación: ninguna sección de la landing lleva `.surface-*`; contraste AA del Hero/Header medido en claro y oscuro; `check` + `build` + `check:budgets` en verde.

## 7. Refinamiento mobile y toggle fantasma (2026-12-14)

- **Hero mobile claro:** el scrim vertical ya no satura el tercio superior (96% a 32% desde abajo → 60% a 64% → transparente a 92%); la zona de texto conserva ≥88% de velo en ambos temas y la foto emerge sobre esa altura sin sobreexponerse.
- **Toggle siempre en la fila superior del header**, también en mobile (`brand toggle cta` / `nav nav nav`); por debajo de 400 px la marca cede ancho (`clamp(6.5rem, 30vw, 8.5rem)`) y el CTA reduce su padding.
- **`ThemeToggle` fantasma:** sin borde ni fondo en reposo (área táctil 44×44 intacta), icono 20 px que rota/escala al hover y fondo sutil solo en hover; el logotipo del header escala 1.03 al hover y 0.98 al activar.
