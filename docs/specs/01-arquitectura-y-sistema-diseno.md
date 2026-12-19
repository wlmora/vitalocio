# 01 — Arquitectura y Sistema de Diseño

> **Estado:** Implementada — verificaciones automáticas en verde
> **Versión:** 1.3
> **Fecha:** 2026-11-25 · cierre de implementación 2026-11-27 · revisión de accesibilidad 2026-11-27
> **Ámbito:** fundación técnica, sistema de diseño, shell de layout, Hero, banda Manifesto y UI Kit.  
> **Decisiones incorporadas:** D1 a D10 auditadas y aprobadas; activos reales y respuestas a §18 incorporados.
> **Cambios 1.3:** activos reales mapeados y verificados, pilares omitidos en `brand.ts`, respuestas de §18 cerradas y corrección de tres riesgos de contraste (badges, bordes de control y scrims del Header/Hero).
> **Nota T-003 (2026-12-18):** el runtime vigente es Cloudflare Workers + Static Assets (`@astrojs/cloudflare`); el build escribe en `.cloudflare/output/v1/workers/default/{assets,bundle}` y `dist/` ya no se genera. Las rutas de salida de esta spec reflejan ese layout.

---

## 1. Resumen ejecutivo

VitalOcio se construirá como una landing estática ultrarrápida con Astro 7 y Tailwind CSS v4, preparada para incorporar islas Vue 3 solo cuando exista un flujo interactivo real. La primera entrega no incluye backend ni autenticación: establece la base técnica, el sistema de diseño y las primeras piezas visuales de la marca.

La arquitectura se apoya en cinco principios:

1. **Zero-JS por defecto, con tres excepciones acotadas:** la landing se renderiza en build y ningún componente se hidrata. Excepción 1: `#vc-theme-boot`, script inline bloqueante en `<head>` que aplica el tema guardado antes del primer pintado (~0.3 KB). Excepción 2: un micro-script inline (reveal al hacer scroll con `IntersectionObserver` + loader diferido del WebComponent `img-auto-parallax` del Hero, importado tras `load` + `requestIdleCallback`; juntos < 3 KB gzip inicial) validado por `landingRevealGuard` en cada build. Excepción 3: el único chunk diferido permitido es el de `img-auto-parallax` (≤ 130 KB gzip), cargado fuera del camino crítico; el `<picture>` estático del Hero (`fetchpriority="high"`) pinta la imagen al instante y el WebComponent solo se superpone tras `parallax-ready`.
2. **Tokens semánticos, no colores sueltos:** los componentes consumen tokens; la paleta cruda vive únicamente en `src/styles/global.css`.
3. **Tema nativo y moderno:** `light-dark()` con `color-scheme`, clases `.light` / `.dark` en `<html>` y superficies forzadas para secciones oscuras.
4. **Rendimiento como requisito de diseño:** una sola imagen LCP por breakpoint, fuentes self-hosted y JavaScript casi nulo en la landing (tema + reveal, sin hidratación ni terceros).
5. **Accesibilidad desde el primer componente:** contraste AA, foco visible, objetivos táctiles de 44 px y respeto por `prefers-reduced-motion`.

La implementación fue **aprobada el 2026-11-25** con los activos reales y las respuestas a §18. Las Fases 1–6 se ejecutan de forma incremental, validando `npm run check` y `npm run build` al cierre de cada una.

---

## 2. Decisiones auditadas D1–D10

| ID | Decisión aprobada | Cómo se implementa en esta especificación |
| --- | --- | --- |
| **D1** | Node 24 LTS para trabajar con Astro 7 | `.nvmrc` con `24`, `engines.node` `>=24.0.0 <25`, Astro `^7.4.13`. Node 24.22.3 es la versión local verificada. |
| **D2** | TypeScript `^6.0.3` | `typescript` en `devDependencies`, `@astrojs/check` `^0.9.12`, `tsconfig` estricto y script `npm run check`. No se adopta TypeScript 7 aunque sea la última versión: el peer de `@astrojs/check` declara `^5` o `^6`. |
| **D3** | Tema con `light-dark()` + `.light` / `.dark` | Tokens semánticos con `light-dark()`, `color-scheme` en `:root`, clases `.light` / `.dark` solo en `<html>` y superficies `.surface-light` / `.surface-dark` para secciones de color fijo. |
| **D4** | Vista `/ui-kit` con `noindex` | Página estática `src/pages/ui-kit.astro`, meta `robots: noindex, nofollow`, exclusión del sitemap y `Disallow: /ui-kit` en `robots.txt`. |
| **D5** | Procesar los dos WebP reales del Hero con `astro:assets` | `src/assets/hero/vitalocio-hero-desktop.webp` y `vitalocio-hero-mobile.webp`, procesados con `getImage()` y `<picture>` con dirección de arte por breakpoint. |
| **D6** | Dominio provisional `https://vitalocio.com` | `site` en Astro, `siteConfig.url`, canonical, Open Graph, sitemap y `robots.txt` derivados de una sola constante. |
| **D7** | Logotipos oficiales claro/oscuro | Cuatro WebP reales en `src/assets/brand/`, tipados en `brand.ts` y renderizados con `astro:assets`; reemplazan el wordmark tipográfico temporal. |
| **D8** | Banda Manifesto sin pilares | Sección de ancho completo, fondo marino, tipografía editorial y glows orgánicos. Sin tarjetas, grid de pilares, iconos ni cifras. |
| **D9** | Header/Footer en `components/layout/` | `src/components/layout/Header.astro` y `src/components/layout/Footer.astro`; `BaseLayout.astro` en `src/layouts/`. |
| **D10** | Fuentes self-hosted con `@fontsource-variable` | Lora Variable y Plus Jakarta Sans Variable, importadas desde `@fontsource-variable`, sin Google Fonts ni peticiones externas. |

### 2.1 Decisiones de implementación derivadas

Estas decisiones no amplían el alcance funcional; concretan puntos que D1–D10 dejan abiertos:

- **Fuentes concretas:** **Lora Variable** para titulares y acentos editoriales; **Plus Jakarta Sans Variable** para cuerpo, interfaz y logotipo textual cuando se use como respaldo. La elección sigue la guía de marca del proyecto (serif editorial cálida + sans geométrica legible).
- **Raíz del proyecto:** confirmado. La raíz del repositorio es la raíz del proyecto Astro. El scaffold `nebulous-nova/` se promueve a la raíz y se elimina tras verificar el build.
- **Tema por defecto:** sigue la preferencia del sistema. No hay selector de tema visible en la landing; el selector existe solo en `/ui-kit` para QA.
- **Header:** variante `overlay` sobre el Hero y variante `solid` en páginas internas. No es sticky en esta fase para preservar Zero-JS y evitar problemas de contraste.
- **Idioma:** `lang="es"` con variante regional `es-CO` en `siteConfig.locale` y `og:locale`.
- **Activos reales:** los cuatro logotipos oficiales (claro/oscuro × desktop/mobile) y los dos WebP del Hero se mueven a `src/assets/` y se procesan con `astro:assets`. Los favicons existentes en `public/` se conservan sin sustituirlos.
- **Pilares:** se omiten por completo de `brand.ts` hasta que exista una spec de portafolio; la banda Manifesto no los necesita.

---

## 3. Alcance

### 3.1 En alcance

- Migración del scaffold mínimo a la raíz del repositorio y eliminación de `nebulous-nova/`.
- Toolchain: Node 24 LTS, Astro 7, TypeScript 6, Tailwind CSS v4, Vue 3 como integración preparada.
- Configuración de build estático, sitemap y `robots.txt`.
- Sistema de tokens: paleta cruda, tokens semánticos, tipografía, espaciado, radios, sombras, movimiento.
- Tema claro/oscuro con `light-dark()` y clases `.light` / `.dark`.
- `BaseLayout` con metadatos SEO, canonical, Open Graph, skip link y composición Header/main/Footer.
- `Header` y `Footer` en `src/components/layout/` con el logotipo oficial.
- Logotipos oficiales claro/oscuro procesados con `astro:assets` y tipados en `brand.ts`.
- Hero con los dos WebP reales procesados por `astro:assets` y dirección de arte responsive.
- Banda Manifesto sin pilares.
- Página `/ui-kit` con `noindex`, catálogo de tokens y componentes, y selector de tema para QA.
- Limpieza de sidecars `*:Zone.Identifier` y de las carpetas vacías `public/images/`.
- Verificación de rendimiento, accesibilidad y Definition of Done.

### 3.2 Fuera de alcance

- Contenido completo de la landing (secciones de experiencias, programas, espacios, empresas, FAQ, contacto). Se especificará en `02-landing-page.md`.
- Autenticación, Supabase, RLS, perfiles y portales privados.
- Reservas, pagos, agendas, formularios con persistencia y envío de correo.
- Islas Vue funcionales. La integración se instala, pero no se hidrata ningún componente en esta fase.
- Panel de administración.
- Analítica, cookies, píxeles publicitarios o consentimiento.
- Fotografías adicionales, iconografía de marca e imágenes Open Graph definitivas distintas del recorte generado desde el Hero.
- Portafolio, pilares y secciones de experiencias, programas o espacios.

### 3.3 Supuestos

1. La raíz del repositorio es la raíz de Astro; `nebulous-nova/` es un scaffold temporal que se elimina tras la migración.
2. El dominio de producción será `https://vitalocio.com` (sin `www`), con redirección de `www` a apex en el hosting/DNS.
3. El sitio se desplegará como estático con assets en `.cloudflare/output/v1/workers/default/assets/` (runtime Cloudflare Workers + Static Assets; en la fase inicial de la landing no había rutas SSR).
4. El correo de contacto, teléfono y datos legales aún no están confirmados; no se inventarán en la interfaz.
5. El contenido en español (`es-CO`) es el único idioma de la primera fase.
6. Los cuatro logotipos oficiales y los dos WebP del Hero son los definitivos para esta entrega.

---

## 4. Stack y versiones

| Pieza | Versión objetivo | Ámbito | Notas |
| --- | --- | --- | --- |
| Node.js | 24 LTS (`>=24.0.0 <25`) | entorno | `.nvmrc` con `24`; CI y hosting deben usar la misma major. |
| npm | `>=11.0.0` | entorno | `package-lock.json` versionado; builds reproducibles con `npm ci`. |
| Astro | `^7.4.13` | dependencia | Salida estática; sin adaptador. |
| TypeScript | `^6.0.3` | devDependency | No subir a 7.x en esta fase. |
| `@astrojs/check` | `^0.9.12` | devDependency | Requerido por `npm run check`. |
| Tailwind CSS | `^4.3.5` | devDependency | Integración vía `@tailwindcss/vite`. |
| `@tailwindcss/vite` | `^4.3.5` | devDependency | Plugin de Vite en `astro.config.ts`. |
| Vue | `^3.5.46` | dependencia | Preparado para islas; no se usa en la landing inicial. |
| `@astrojs/vue` | `^7.1.6` | dependencia | Integración oficial. |
| `@astrojs/sitemap` | `^3.7.6` | dependencia | Sitemap con exclusión de `/ui-kit`. |
| `@fontsource-variable/lora` | `^5.3.0` | dependencia | Pesos 400–700, normal e italic. |
| `@fontsource-variable/plus-jakarta-sans` | `^5.3.0` | dependencia | Pesos 200–800, normal. |

### 4.1 Node 24 LTS

- `.nvmrc` en la raíz con el contenido `24`.
- `package.json`:
  ```json
  "engines": {
    "node": ">=24.0.0 <25",
    "npm": ">=11.0.0"
  }
  ```
- No se usa `node:22` ni versiones impares. Astro 7 acepta Node `>=22.23.4`, pero el proyecto estandariza 24 LTS para alinear entorno local, CI y hosting.
- El hosting debe declarar Node 24 en su configuración de build. Si el proveedor no permite elegir la major, se documenta y se valida antes de desplegar.

### 4.2 TypeScript 6 estricto

- `typescript` se fija en `^6.0.3`; el rango `^6` no permite 7.x.
- `@astrojs/check` se usa para validar `.astro` y `.ts`.
- Reglas:
  - Prohibido `any`. Para datos externos se usa `unknown` + validación con Zod cuando exista una frontera de datos.
  - Prohibido `@ts-ignore`; si fuera imprescindible, `@ts-expect-error` con justificación.
  - Props de componentes tipadas con `interface Props`.
  - Datos estáticos con `as const satisfies`.
- `npm run check` debe terminar con 0 errores.

---

## 5. Arquitectura del proyecto

### 5.1 Raíz del proyecto

Situación de partida:

```text
vitalocio/
├── AGENTS.md
├── docs/
├── public/
│   ├── favicon.ico
│   ├── favicon.svg
│   └── images/
│       ├── brand/*.webp
│       └── hero/*.webp
├── nebulous-nova/        ← scaffold temporal de Astro
└── ...
```

Situación objetivo:

```text
vitalocio/
├── .nvmrc
├── .gitignore
├── AGENTS.md
├── astro.config.ts
├── package.json
├── package-lock.json
├── tsconfig.json
├── docs/
├── public/
│   ├── favicon.ico
│   └── favicon.svg
├── src/
│   ├── assets/
│   │   ├── brand/*.webp
│   │   └── hero/*.webp
│   └── ...
└── ...
```

Migración de la fase 1:

1. Promover `nebulous-nova/package.json`, `astro.config.mjs`, `tsconfig.json`, `.vscode/` y `src/` a la raíz.
2. Renombrar el paquete a `vitalocio`, marcar `private: true` y versión `0.1.0`.
3. Conservar los favicons existentes `public/favicon.svg` y `public/favicon.ico` tal como están; no se sustituyen por un monograma temporal.
4. Mover los cuatro logotipos de `public/images/brand/` a `src/assets/brand/` en kebab-case.
5. Mover los dos WebP del Hero de `public/images/hero/` a `src/assets/hero/` en kebab-case.
6. Eliminar los archivos `*:Zone.Identifier`, las carpetas vacías `public/images/brand`, `public/images/hero` y `public/images`, y añadir el patrón de sidecars a `.gitignore`.
7. Verificar `npm install`, `npm run check` y `npm run build` en la raíz.
8. Eliminar `nebulous-nova/` y cualquier `node_modules` o lockfile anidado.

> **Confirmado:** la raíz del repositorio es la raíz de Astro. `nebulous-nova/` se elimina al finalizar la migración para que coincida con `AGENTS.md`, `src/assets/` y los paths documentados.

### 5.2 Estructura de carpetas objetivo

```text
vitalocio/
├── public/
│   ├── favicon.svg
│   └── favicon.ico
├── src/
│   ├── assets/
│   │   ├── brand/
│   │   │   ├── vitalocio-logo-light-desktop.webp
│   │   │   ├── vitalocio-logo-light-mobile.webp
│   │   │   ├── vitalocio-logo-dark-desktop.webp
│   │   │   └── vitalocio-logo-dark-mobile.webp
│   │   └── hero/
│   │       ├── vitalocio-hero-desktop.webp
│   │       └── vitalocio-hero-mobile.webp
│   ├── components/
│   │   ├── brand/
│   │   │   └── BrandLogo.astro
│   │   ├── layout/
│   │   │   ├── Header.astro
│   │   │   └── Footer.astro
│   │   ├── sections/
│   │   │   ├── EcosystemBento.astro
│   │   │   ├── FinalCta.astro
│   │   │   ├── Hero.astro
│   │   │   ├── HowItWorks.astro
│   │   │   └── ManifestoBand.astro
│   │   └── ui/
│   │       ├── Badge.astro
│   │       ├── Button.astro
│   │       ├── Card.astro
│   │       └── Container.astro
│   ├── data/
│   │   ├── brand.ts
│   │   ├── media.ts
│   │   └── site.ts
│   ├── layouts/
│   │   └── BaseLayout.astro
│   ├── pages/
│   │   ├── index.astro
│   │   ├── robots.txt.ts
│   │   └── ui-kit.astro
│   └── styles/
│       └── global.css
├── astro.config.ts
├── package.json
├── tsconfig.json
└── ...
```

Carpetas futuras, no creadas en esta fase:

- `src/lib/` para clientes y utilidades (por ejemplo, `supabase.ts`).
- `src/pages/api/` para endpoints dinámicos.
- `src/components/islands/` para islas Vue.
- `docs/specs/02-landing-page.md` y siguientes.

#### Mapeo de activos reales (origen → destino)

| Origen en `public/images/` | Destino final | Uso |
| --- | --- | --- |
| `brand/vitalocio_claro_desktop.webp` | `src/assets/brand/vitalocio-logo-light-desktop.webp` | Logo oficial sobre superficie clara, ≥ 768 px. |
| `brand/vitalocio_claro_mobile.webp` | `src/assets/brand/vitalocio-logo-light-mobile.webp` | Logo oficial sobre superficie clara, < 768 px. |
| `brand/vitalocio_oscuro_desktop.webp` | `src/assets/brand/vitalocio-logo-dark-desktop.webp` | Logo oficial sobre superficie oscura, ≥ 768 px. |
| `brand/vitalocio_oscuro_mobile.webp` | `src/assets/brand/vitalocio-logo-dark-mobile.webp` | Logo oficial sobre superficie oscura, < 768 px. |
| `hero/vitalocio_hero_desktop_2400x1350.webp` | `src/assets/hero/vitalocio-hero-desktop.webp` | Hero desktop/tablet (16:9). |
| `hero/vitalocio_hero_mobile_1200x1500.webp` | `src/assets/hero/vitalocio-hero-mobile.webp` | Hero mobile (4:5). |

- Los cuatro logotipos y los dos WebP del Hero se registran con `import` tipado (`ImageMetadata`) en `brand.ts` y `media.ts`.
- Los favicons `public/favicon.svg` y `public/favicon.ico` se conservan sin cambios.
- `public/images/brand`, `public/images/hero` y `public/images` se eliminan junto con los sidecars `*:Zone.Identifier`.

### 5.3 Modelo de renderizado

- **Landing y UI Kit:** SSG. Astro genera HTML estático en `.cloudflare/output/v1/workers/default/assets/`. No hay `prerender = false` en esta fase.
- **JavaScript de landing:** ≤ 3 KB gzip inicial (dos scripts inline: arranque de tema `#vc-theme-boot` + reveal con loader diferido de `img-auto-parallax`) + ≤ 130 KB gzip diferidos (el chunk del WebComponent tras idle). No se usan directivas `client:*`, analítica ni scripts de terceros.
- **UI Kit:** puede incluir un script inline pequeño para el selector de tema; ese JavaScript no se comparte con la landing.
- **Vue:** la dependencia y la configuración quedan preparadas, pero la integración `@astrojs/vue` no se registra en `astro.config.ts` hasta que exista la primera isla real. Astro incluye el entrypoint cliente de cada renderer en el bundle aunque no haya islas, por lo que registrarla ahora emitiría un chunk de Vue sin uso. Verificado en la fase sin renderers: la salida de assets (hoy `.cloudflare/output/v1/workers/default/assets/`) no contenía archivos `.js`.
- **SSR futuro:** cuando existan portales privados, se añadirá un adaptador y rutas con `prerender = false`; la landing seguirá siendo estática.

### 5.4 Límites de futuro

- **Supabase:** no se instala en esta fase. Cuando se incorpore, el cliente único vivirá en `src/lib/supabase.ts`, las claves irán en variables de entorno y todas las tablas tendrán RLS.
- **Vue:** se usará exclusivamente para flujos con estado interactivo, como islas `client:visible` o `client:load`. No se usa Vue para animaciones o navegación que CSS puede resolver.
- **Endpoints:** `src/pages/api/` se reserva para sesiones y portales privados. La landing no consume APIs en esta fase.
- **Contenido:** las secciones futuras se documentan en specs posteriores; este documento no fija la IA completa ni los copies definitivos.

### 5.5 Datos de marca tipados

`src/data/brand.ts` centraliza la identidad y los cuatro logotipos oficiales. **No define pilares**: se incorporarán cuando exista una spec de portafolio. La banda Manifesto (D8) no los necesita.

```ts
import type { ImageMetadata } from 'astro';
import logoLightDesktop from '../assets/brand/vitalocio-logo-light-desktop.webp';
import logoLightMobile from '../assets/brand/vitalocio-logo-light-mobile.webp';
import logoDarkDesktop from '../assets/brand/vitalocio-logo-dark-desktop.webp';
import logoDarkMobile from '../assets/brand/vitalocio-logo-dark-mobile.webp';

export interface BrandLogoPair {
  desktop: ImageMetadata;
  mobile: ImageMetadata;
}

export interface Brand {
  name: string;
  tagline: string;
  description: string;
  logoAlt: string;
  logos: {
    light: BrandLogoPair;
    dark: BrandLogoPair;
  };
}

export const brand = {
  name: 'VitalOcio',
  tagline: 'Ocio creativo para la vitalidad',
  description:
    'Promoción de la salud y prevención de la enfermedad a través de experiencias, programas y espacios.',
  logoAlt: 'VitalOcio',
  logos: {
    light: { desktop: logoLightDesktop, mobile: logoLightMobile },
    dark: { desktop: logoDarkDesktop, mobile: logoDarkMobile },
  },
} as const satisfies Brand;
```

- Los logotipos `light` son para superficies claras; los `dark`, para superficies oscuras (Header overlay y Footer).
- `BrandLogo.astro` renderiza ambas variantes y alterna su visibilidad con variables CSS (`--brand-logo-light-display` / `--brand-logo-dark-display`), de modo que responde tanto a `prefers-color-scheme` como a `.light` / `.dark` y a `.surface-light` / `.surface-dark`.
- `src/data/media.ts` centraliza los dos WebP del Hero para que `Hero.astro` y `BaseLayout` (Open Graph) compartan la misma fuente tipada.
- No se añaden iconos de pilares ni datos de portafolio en esta fase.

---

## 6. Configuración base

### 6.1 `package.json`

```json
{
  "name": "vitalocio",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "engines": {
    "node": ">=24.0.0 <25",
    "npm": ">=11.0.0"
  },
  "scripts": {
    "dev": "astro dev",
    "build": "astro build",
    "preview": "astro preview",
    "check": "astro check",
    "astro": "astro"
  },
  "dependencies": {
    "@astrojs/sitemap": "^3.7.6",
    "@astrojs/vue": "^7.1.6",
    "@fontsource-variable/lora": "^5.3.0",
    "@fontsource-variable/plus-jakarta-sans": "^5.3.0",
    "astro": "^7.4.13",
    "vue": "^3.5.46"
  },
  "devDependencies": {
    "@astrojs/check": "^0.9.12",
    "@tailwindcss/vite": "^4.3.5",
    "tailwindcss": "^4.3.5",
    "typescript": "^6.0.3"
  }
}
```

Reglas:

- `package-lock.json` se versiona.
- No se añaden dependencias de UI, iconos, animación o analítica sin una spec que lo justifique.
- `npm run check` y `npm run build` son los dos comandos obligatorios del Definition of Done.

### 6.2 `astro.config.ts`

```ts
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { siteConfig } from './src/data/site';

// Vue se registra al añadir la primera isla real. Ver nota inferior.
export default defineConfig({
  site: siteConfig.url,
  output: 'static',
  trailingSlash: 'never',
  integrations: [
    sitemap({
      filter: (page) => !page.includes('/ui-kit'),
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
```

Notas:

- `siteConfig.url` es la única fuente del dominio. `astro.config.ts` importa el dato tipado; no se duplica la URL.
- `trailingSlash: 'never'` evita duplicados de canonical y sitemap. El canonical normaliza la barra final.
- `@astrojs/vue` queda instalado para no reconfigurar el proyecto cuando llegue la primera isla, pero **no se registra todavía**: Astro incluye el entrypoint cliente de cada renderer aunque no haya islas, lo que emitiría un chunk de Vue sin uso. Al añadir la primera isla se restaura `vue()` en `integrations`.
- `@astrojs/sitemap` excluye `/ui-kit` de forma explícita.
- No se añade adaptador. `output: 'static'` es explícito para dejar claro el modelo.

### 6.3 `tsconfig.json`

```json
{
  "extends": "astro/tsconfigs/strict",
  "include": [".astro/types.d.ts", "**/*"],
  "exclude": ["dist", "node_modules"],
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "verbatimModuleSyntax": true,
    "allowJs": false
  }
}
```

- Se usan imports relativos en la primera fase para evitar configuración extra de alias. Si más adelante se adopta `@/*`, se configura en `tsconfig` y Vite de forma conjunta.
- `noUncheckedIndexedAccess` obliga a manejar arrays y mapas vacíos; es deliberado.
- No se desactiva `strict` en archivos concretos.

### 6.4 Scripts y validación

| Comando | Uso | Criterio |
| --- | --- | --- |
| `npm ci` | instalación reproducible | lockfile consistente. |
| `npm run dev` | desarrollo | sin errores en consola. |
| `npm run check` | tipos y `.astro` | 0 errores. |
| `npm run build` | build Cloudflare Workers/Assets | genera `.cloudflare/output/v1/` sin errores. |
| `npm run preview` | revisión local del build | sirve el resultado con `astro preview` (workerd) sobre `.cloudflare/output/v1/`. |

No se añaden ESLint, Prettier o Vitest en esta fase. Si se incorporan, será con una spec propia para no ampliar el alcance silenciosamente.

---

## 7. Sistema de diseño

### 7.1 Principios visuales

1. **Orgánica y luminosa, no cyberpunk.** Halos suaves, ondas, marfil cálido y azul marino profundo. Se evitan neones agresivos, glassmorphism excesivo y plantillas genéricas.
2. **Editorial y humana.** Lora aporta calidez y carácter en titulares; Plus Jakarta Sans garantiza legibilidad en interfaz y cuerpo.
3. **Luz como material, con moderación.** Un máximo de dos glows decorativos por sección; nunca detrás de texto sin verificar contraste.
4. **Contraste antes que estética.** Los acentos brillantes se usan como relleno o icono con texto marino; para texto sobre fondos claros se usan las variantes `*-ink`.
5. **Movimiento con propósito.** Solo halos y ondas decorativas; transformaciones y opacidad; nada que compita con la lectura.
6. **Menos, pero mejor.** La banda Manifesto no lleva pilares, tarjetas ni iconos. La jerarquía la construyen tipografía, espacio y luz.

### 7.2 Paleta cruda

La paleta cruda vive solo en `src/styles/global.css`. Los componentes no usan estos valores directamente.

| Token | Hex de referencia | OKLCH de referencia | Uso |
| --- | --- | --- | --- |
| `--vc-navy-950` | `#061826` | `oklch(20.17% 0.0372 243.98)` | Fondo oscuro principal, texto sobre claro. |
| `--vc-navy-900` | `#0B253A` | `oklch(25.62% 0.0508 246.06)` | Superficie oscura. |
| `--vc-navy-850` | `#0E2E46` | `oklch(29.07% 0.0576 244.50)` | Superficie elevada oscura. |
| `--vc-navy-800` | `#0A2540` | `oklch(25.99% 0.0604 251.32)` | Azul institucional de marca. |
| `--vc-navy-700` | `#11324D` | `oklch(30.74% 0.0620 246.45)` | Hover/borde sobre oscuro. |
| `--vc-ivory-50` | `#F9FAF8` | `oklch(98.38% 0.0028 128.49)` | Fondo claro principal. |
| `--vc-ivory-100` | `#F3F6F2` | `oklch(96.98% 0.0062 137.77)` | Superficie elevada clara. |
| `--vc-white` | `#FFFFFF` | `oklch(100% 0 0)` | Tarjetas y superficies limpias. |
| `--vc-slate-600` | `#475569` | `oklch(44.55% 0.0374 257.28)` | Texto secundario claro. |
| `--vc-slate-500` | `#64748B` | `oklch(55.44% 0.0407 257.42)` | Texto atenuado claro. |
| `--vc-slate-400` | `#94A3B8` | `oklch(71.07% 0.0351 256.79)` | Texto atenuado oscuro. |
| `--vc-slate-300` | `#CBD5E1` | `oklch(86.90% 0.0198 252.89)` | Texto secundario oscuro. |
| `--vc-cyan` | `#00C4CC` | `oklch(74.56% 0.1268 200.01)` | Pulso vital, acción principal. |
| `--vc-lime` | `#84CC16` | `oklch(76.81% 0.2044 130.85)` | Naturaleza, crecimiento. |
| `--vc-amber` | `#F59E0B` | `oklch(76.86% 0.1647 70.08)` | Energía solar, calidez. |
| `--vc-magenta` | `#D946EF` | `oklch(66.68% 0.2591 322.15)` | Conexión, creatividad. |
| `--vc-cyan-ink` | `#007C82` | `oklch(53.32% 0.0907 200.75)` | Texto/enlace cian sobre claro. |
| `--vc-lime-ink` | `#4D7C0F` | `oklch(53.22% 0.1405 131.59)` | Texto/enlace lima sobre claro. |
| `--vc-amber-ink` | `#B45309` | `oklch(55.53% 0.1455 49.00)` | Texto/enlace ámbar sobre claro. |
| `--vc-magenta-ink` | `#A21CAF` | `oklch(51.80% 0.2258 323.95)` | Texto/enlace magenta sobre claro. |

**Fallback de color:** las custom properties no admiten el patrón `--token: #hex; --token: oklch(...)` porque el último valor gana y, si `oklch()` no se entiende al sustituir, no se recupera el hex anterior. Por eso:

```css
:root {
  --vc-navy-950: #061826;
  /* ... hex para todos los tokens ... */
}

@supports (color: oklch(0% 0 0)) {
  :root {
    --vc-navy-950: oklch(20.17% 0.0372 243.98);
    /* ... oklch para todos los tokens ... */
  }
}
```

Los valores OKLCH son la fuente preferente en navegadores modernos; el hex garantiza un color legible en navegadores antiguos.

### 7.3 Tokens semánticos

Los tokens semánticos se exponen a Tailwind en `@theme` y se resuelven con `light-dark()` cuando el navegador lo soporta.

| Token | Claro | Oscuro | Uso |
| --- | --- | --- | --- |
| `--color-bg-primary` | `--vc-ivory-50` | `--vc-navy-950` | Fondo de página. |
| `--color-bg-surface` | `--vc-white` | `--vc-navy-900` | Tarjetas y superficies. |
| `--color-bg-elevated` | `--vc-ivory-100` | `--vc-navy-850` | Superficie elevada. |
| `--color-text-primary` | `--vc-navy-950` | `--vc-ivory-50` | Texto principal. |
| `--color-text-secondary` | `--vc-slate-600` | `--vc-slate-300` | Texto secundario. |
| `--color-text-muted` | `--vc-slate-500` | `--vc-slate-400` | Metadatos y texto atenuado. |
| `--color-text-on-accent` | `--vc-navy-950` | `--vc-navy-950` | Texto sobre rellenos de acento. |
| `--color-border-subtle` | navy 10% | ivory 12% | Bordes suaves y separadores decorativos. |
| `--color-border-strong` | navy 52% | ivory 40% | Bordes de controles; ≥ 3:1 sobre la superficie adyacente (WCAG 1.4.11). |
| `--color-brand-cyan` | `--vc-cyan` | `--vc-cyan` | Acento y relleno. |
| `--color-brand-lime` | `--vc-lime` | `--vc-lime` | Acento y relleno. |
| `--color-brand-amber` | `--vc-amber` | `--vc-amber` | Acento y relleno. |
| `--color-brand-magenta` | `--vc-magenta` | `--vc-magenta` | Acento y relleno. |
| `--color-brand-cyan-ink` | `--vc-cyan-ink` | `--vc-cyan` | Texto/enlace cian. |
| `--color-brand-lime-ink` | `--vc-lime-ink` | `--vc-lime` | Texto/enlace lima. |
| `--color-brand-amber-ink` | `--vc-amber-ink` | `--vc-amber` | Texto/enlace ámbar. |
| `--color-brand-magenta-ink` | `--vc-magenta-ink` | `--vc-magenta` | Texto/enlace magenta. |
| `--color-action-primary` | `--vc-cyan` | `--vc-cyan` | Fondo de CTA principal. |
| `--color-action-primary-hover` | cyan + 12% blanco | cyan + 12% blanco | Hover del CTA. |
| `--color-action-primary-text` | `--vc-navy-950` | `--vc-navy-950` | Texto del CTA. |
| `--color-focus-ring` | `--vc-navy-950` | `--vc-cyan` | Anillo de foco. |
| `--color-overlay` | navy 65% | navy 65% | Overlays y scrims. |

#### Contraste verificado

| Combinación | Ratio | Uso permitido |
| --- | --- | --- |
| navy 950 sobre ivory 50 | 17.20:1 | Texto principal claro. |
| navy 950 sobre blanco | 18.00:1 | Texto principal claro. |
| slate 600 sobre ivory 50 | 7.24:1 | Texto secundario claro. |
| ivory 50 sobre navy 950 | 17.20:1 | Texto principal oscuro. |
| slate 300 sobre navy 950 | 12.13:1 | Texto secundario oscuro. |
| navy 950 sobre cyan | 8.37:1 | Texto de CTA principal. |
| navy 950 sobre lime | 9.11:1 | Texto sobre acento. |
| navy 950 sobre amber | 8.38:1 | Texto sobre acento. |
| navy 950 sobre magenta | 5.21:1 | Texto sobre acento. |
| cyan sobre blanco | 2.15:1 | **Prohibido como texto**; solo relleno/decoración. |
| cyan-ink sobre ivory 50 | 4.77:1 | Enlaces/texto cian en claro. |
| lime-ink sobre ivory 50 | 4.77:1 | Enlaces/texto lima en claro. |
| amber-ink sobre ivory 50 | 4.80:1 | Enlaces/texto ámbar en claro. |
| magenta-ink sobre ivory 50 | 6.04:1 | Enlaces/texto magenta en claro. |

Regla: los acentos brillantes (`cyan`, `lime`, `amber`, `magenta`) **no se usan como texto sobre fondos claros**. Para texto se usan las variantes `*-ink`; para rellenos, el texto interior es navy 950.

#### Regla adicional: texto acentuado sobre tintes

Un acento `*-ink` sobre un tinte del mismo acento al 10% pierde contraste y baja de AA:

| Combinación | Ratio medido | Veredicto |
| --- | --- | --- |
| `cyan-ink` sobre `cyan/10` (claro) | 4.24:1 | **Prohibido**. |
| `lime-ink` sobre `lime/10` (claro) | 4.32:1 | **Prohibido**. |
| `amber-ink` sobre `amber/10` (claro) | 4.29:1 | **Prohibido**. |
| `magenta` sobre `magenta/10` (oscuro) | 4.13:1 | **Prohibido**. |

Por eso los `Badge` usan `--color-text-primary` (navy/ivory) y comunican el tono con punto y borde. Cualquier superficie tintada que necesite texto acentuado debe oscurecer el tinte o usar texto principal.

### 7.4 Tema: `light-dark()` + `.light` / `.dark`

#### Comportamiento

- **Sin clase en `<html>`:** sigue la preferencia del sistema (`color-scheme: light dark`).
- **`html.light`:** fuerza claro (`color-scheme: only light`).
- **`html.dark`:** fuerza oscuro (`color-scheme: only dark`).
- **`.surface-light` / `.surface-dark`:** fuerzan una superficie concreta, independientemente del tema de página. **Solo quedan para los previews del UI Kit (§11): la landing no usa superficies forzadas** — Hero, Manifesto, FinalCta y Footer siguen el tema global de `<html>` (enmienda tema global 2026-12-14, ver T-001 §6).
- **Preferencia persistida (landing, portales y acceso):** `ThemeBoot.astro` inyecta `#vc-theme-boot` como primer elemento de `<head>` en `BaseLayout`, `AdminLayout` y `PortalLayout`; lee `localStorage['vc-theme']` (`'light'` | `'dark'`) antes del primer pintado, añade la clase correspondiente en `<html>` y fija `style.colorScheme`; sin valor válido se mantiene el tema del sistema. `ThemeToggle` es el botón compartido (44×44, `aria-pressed`/`aria-label`); la landing lo muestra en el Header con `showThemeToggle`, los portales lo integran en la topbar y `/acceso` y `/403` lo muestran junto con `ThemeToggleScript` (T-002).

#### Reglas críticas

1. `light-dark()` solo resuelve si hay `color-scheme` en el elemento o en un ancestro.
2. Los tokens semánticos deben ser **custom properties no registradas**. No usar `@property --color-* { syntax: '<color>' }`: eso congela el valor resuelto y rompe la herencia de `light-dark()`.
3. `.light` y `.dark` se aplican **solo en `<html>`**. Para forzar una sección se usan `.surface-light` / `.surface-dark`, que fijan tokens, `background-color`, `color` y `color-scheme` de forma explícita; **la landing no los usa** (solo los previews del UI Kit): ninguna sección ni componente de la landing fuerza un tema contrario al de página.
4. No usar utilidades `dark:` ni `@media (prefers-color-scheme: dark)` dentro de componentes. Toda la variación vive en tokens.
5. En una superficie forzada, reaplicar las propiedades heredadas que usen color: `color`, `accent-color`, `caret-color`, `fill`, `stroke`. Las superficies de esta spec lo hacen.
6. `<meta name="color-scheme" content="light dark">` y `:root { color-scheme: light dark; }` son obligatorios para evitar FOUC y adaptar controles nativos, scrollbars y canvas.

#### Implementación

```css
:root {
  color-scheme: light dark;
}

html.light {
  color-scheme: only light;
}

html.dark {
  color-scheme: only dark;
}

@supports (color: light-dark(white, black)) {
  :root {
    --color-bg-primary: light-dark(var(--vc-ivory-50), var(--vc-navy-950));
    --color-bg-surface: light-dark(var(--vc-white), var(--vc-navy-900));
    --color-bg-elevated: light-dark(var(--vc-ivory-100), var(--vc-navy-850));
    --color-text-primary: light-dark(var(--vc-navy-950), var(--vc-ivory-50));
    --color-text-secondary: light-dark(var(--vc-slate-600), var(--vc-slate-300));
    --color-text-muted: light-dark(var(--vc-slate-500), var(--vc-slate-400));
    --color-focus-ring: light-dark(var(--vc-navy-950), var(--vc-cyan));
    /* ...resto de tokens semánticos... */
  }
}
```

En `@theme` se declaran primero los valores claros como fallback. El bloque `@supports` los sustituye por `light-dark()`. Así, un navegador sin soporte obtiene un tema claro legible en lugar de colores rotos.

#### Superficies forzadas

```css
.surface-dark {
  color-scheme: only dark;
  --color-bg-primary: var(--vc-navy-950);
  --color-bg-surface: var(--vc-navy-900);
  --color-bg-elevated: var(--vc-navy-850);
  --color-text-primary: var(--vc-ivory-50);
  --color-text-secondary: var(--vc-slate-300);
  --color-text-muted: var(--vc-slate-400);
  --color-border-subtle: color-mix(in oklab, var(--vc-ivory-50) 12%, transparent);
  --color-border-strong: color-mix(in oklab, var(--vc-ivory-50) 24%, transparent);
  --color-brand-cyan-ink: var(--vc-cyan);
  --color-brand-lime-ink: var(--vc-lime);
  --color-brand-amber-ink: var(--vc-amber);
  --color-brand-magenta-ink: var(--vc-magenta);
  --color-focus-ring: var(--vc-cyan);
  background-color: var(--color-bg-primary);
  color: var(--color-text-primary);
  accent-color: var(--color-action-primary);
  caret-color: var(--color-text-primary);
}
```

`.surface-light` es el espejo: `color-scheme: only light`, tokens claros, fondo ivory/blanco y texto navy. No se usa `color-scheme` en un elemento sin fondo: siempre se declara `background-color` y `color` junto con el cambio de esquema.

#### Metadatos de tema

```html
<meta name="color-scheme" content="light dark" />
<meta name="theme-color" content="#F9FAF8" media="(prefers-color-scheme: light)" />
<meta name="theme-color" content="#061826" media="(prefers-color-scheme: dark)" />
```

Los valores de `theme-color` se guardan en `siteConfig.themeColor` para no dispersar hex en componentes.

### 7.5 Tipografía

#### Fuentes self-hosted

| Rol | Fuente | Paquete | Ejes |
| --- | --- | --- | --- |
| Titulares y acentos | **Lora Variable** | `@fontsource-variable/lora` | `wght` 400–700, normal e italic |
| Cuerpo e interfaz | **Plus Jakarta Sans Variable** | `@fontsource-variable/plus-jakarta-sans` | `wght` 200–800, normal |

Imports en `BaseLayout.astro`:

```astro
---
import '@fontsource-variable/lora/wght.css';
import '@fontsource-variable/lora/wght-italic.css';
import '@fontsource-variable/plus-jakarta-sans/wght.css';
import '../styles/global.css';
---
```

- Los paquetes declaran `font-display: swap` y `unicode-range`; el navegador descarga solo el subset latino que necesita.
- No se usa Google Fonts, `fonts.gstatic.com` ni ninguna petición externa de fuentes.
- Las licencias OFL viajan con los paquetes; no se copian archivos a `public/`.
- No se precargan archivos de fuente en esta fase porque los nombres con hash los genera Vite. Si las métricas muestran un LCP de texto alto, se evalúa una estrategia de preload estable en una spec posterior.
- `font-size-adjust: from-font` es una mejora opcional si se detecta CLS por swap; no se aplica por defecto.

#### Escala tipográfica

| Token | Tamaño | Line-height | Uso |
| --- | --- | --- | --- |
| `--text-display` | `clamp(2.75rem, 1.85rem + 4.4vw, 5.5rem)` | `1.02` | H1 del Hero. |
| `--text-h2` | `clamp(2rem, 1.35rem + 2.8vw, 3.75rem)` | `1.08` | Títulos de sección. |
| `--text-h3` | `clamp(1.375rem, 1.15rem + 1vw, 1.875rem)` | `1.2` | Subtítulos y tarjetas. |
| `--text-body-lg` | `1.125rem` | `1.7` | Lead del Hero y párrafos destacados. |
| `--text-body` | `1rem` | `1.65` | Cuerpo base. |
| `--text-sm` | `0.875rem` | `1.5` | UI, metadatos, navegación. |
| `--text-xs` | `0.75rem` | `1.4` | Notas legales y ayudas. |
| `--text-eyebrow` | `0.75rem` | `1.2` | Etiquetas superiores, tracking `0.14em`. |

Reglas:

- Tamaños en `rem` o `clamp()` con base `rem`; nunca `px` para texto.
- `line-height` unitless.
- `text-wrap: balance` en `h1`, `h2`, `h3`; `text-wrap: pretty` en párrafos. No se aplica a `*`.
- Longitud de línea: cuerpo máximo `68ch`; lead del Hero `36rem`; Manifesto `56rem`.
- El H1 del Hero no debe superar 3–4 líneas en desktop ni 5 en 320 px.
- Pesos: display 500–600; cuerpo 400; UI 500–600; eyebrow 600. No se usan negritas por encima de 700.
- Lora italic se reserva para palabras clave y acentos editoriales; no para párrafos completos.
- `font-synthesis: none` en `body` para evitar negritas/cursivas sintéticas; las dos familias tienen los ejes necesarios.

#### Logotipo oficial (D7)

Componente `src/components/brand/BrandLogo.astro`:

- Renderiza los cuatro WebP oficiales desde `src/assets/brand/` mediante `astro:assets` (`getImage()` + `<picture>`).
- Variantes `light` y `dark`: la visible se controla con `--brand-logo-light-display` / `--brand-logo-dark-display`, definidas en `:root`, en `@media (prefers-color-scheme: dark)`, en `html.light` / `html.dark` y en `.surface-light` / `.surface-dark`.
- Dirección de arte: `vitalocio-logo-*-mobile.webp` por debajo de `48rem`; `vitalocio-logo-*-desktop.webp` desde `48rem`.
- El `<img>` tiene `alt` desde `brand.logoAlt` (por defecto “VitalOcio”), `decoding="async"` y dimensiones explícitas para evitar CLS.
- Se envuelve en un enlace a `/` con nombre accesible “VitalOcio — Inicio”.
- Tamaño de presentación: `clamp(9.5rem, 20vw, 13.75rem)` de ancho; el asset mantiene su proporción (~2.9:1).
- No se estira, no se aplica sombra, no se separa en dos líneas y no se usa como `background-image`.
- El logotipo no depende del tema del texto: su variante clara/oscura se elige por superficie.

### 7.6 Espaciado, radios, sombras y movimiento

| Token | Valor | Uso |
| --- | --- | --- |
| `--spacing-gutter` | `clamp(1.25rem, 4vw, 2.5rem)` | Padding lateral de container. |
| `--spacing-section` | `clamp(4rem, 8vw, 7.5rem)` | Padding vertical de secciones. |
| `--radius-xs` | `0.375rem` | Detalles y focus. |
| `--radius-sm` | `0.625rem` | Inputs y badges. |
| `--radius-md` | `1rem` | Controles y tarjetas pequeñas. |
| `--radius-lg` | `1.5rem` | Tarjetas. |
| `--radius-xl` | `2rem` | Bloques destacados. |
| `--radius-pill` | `9999px` | Botones y badges. |
| `--shadow-soft` | sombra navy/ivory de baja opacidad | Tarjetas y superficies. |
| `--shadow-glow-cyan` | halo cian sutil | CTA principal y elementos activos. |
| `--ease-organic` | `cubic-bezier(0.22, 1, 0.36, 1)` | Transiciones y halos. |
| `--animate-halo` | `halo-drift 18s var(--ease-organic) infinite alternate` | Glows decorativos. |
| `--animate-wave` | `wave-drift 24s linear infinite` | Ondas decorativas futuras. |

Reglas de movimiento:

- Solo se animan `transform` y `opacity`; nunca `width`, `height`, `top` o `left`.
- Los glows de botones se implementan con pseudo-elemento y `opacity`, no con transición de `box-shadow`.
- `prefers-reduced-motion: reduce` desactiva animaciones y transiciones, y fuerza `scroll-behavior: auto`.
- La única excepción de movimiento es el parallax 3D diferido del Hero vía `img-auto-parallax` (se superpone tras `load` + idle y `parallax-ready`): sin autoplay, inerte con `prefers-reduced-motion` y sin ligarse al scroll salvo como fallback táctil del trigger `auto`.
- Los halos no se colocan detrás de texto sin verificar contraste.

### 7.7 Estructura de `global.css`

Orden obligatorio:

```css
@import "tailwindcss";

/* 1. Paleta cruda con fallback hex */
:root { /* ... */ }

@supports (color: oklch(0% 0 0)) {
  :root { /* ... oklch ... */ }
}

/* 2. Tokens expuestos a Tailwind */
@theme {
  --color-*: initial;
  --font-*: initial;
  --text-*: initial;
  --radius-*: initial;
  --shadow-*: initial;
  --container-*: initial;

  --color-transparent: transparent;
  --color-current: currentColor;
  --color-inherit: inherit;

  --font-sans: "Plus Jakarta Sans Variable", "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif;
  --font-display: "Lora Variable", Lora, Georgia, "Times New Roman", serif;

  /* Tokens semánticos en su valor claro (fallback) */
  --color-bg-primary: var(--vc-ivory-50);
  /* ... */

  /* Tipografía, radios, sombras, containers */
  --text-display: clamp(2.75rem, 1.85rem + 4.4vw, 5.5rem);
  --text-display--line-height: 1.02;
  --text-display--letter-spacing: -0.03em;
  /* ... */

  --radius-pill: 9999px;
  --container-content: 75rem;
  --container-narrow: 48rem;
  --container-wide: 90rem;
}

@supports (color: light-dark(white, black)) {
  :root {
    --color-bg-primary: light-dark(var(--vc-ivory-50), var(--vc-navy-950));
    /* ... resto de tokens semánticos ... */
  }
}

@layer base {
  html { color-scheme: light dark; }
  html.light { color-scheme: only light; }
  html.dark { color-scheme: only dark; }
  body { /* fondo, texto, fuente, tamaño */ }
  h1, h2, h3 { text-wrap: balance; }
  p { text-wrap: pretty; }
  :focus-visible { outline: 2px solid var(--color-focus-ring); outline-offset: 3px; }
}

@layer components {
  .surface-light { /* ... */ }
  .surface-dark { /* ... */ }
}

@utility px-gutter {
  padding-inline: var(--spacing-gutter);
}

@utility py-section {
  padding-block: var(--spacing-section);
}

/* Encabezados de sección compartidos (.section-head*) */

@keyframes halo-drift { /* ... */ }
@keyframes wave-drift { /* ... */ }

/* 6. Efectos luminosos y movimiento */
/* --ease-expo: cubic-bezier(0.16, 1, 0.3, 1) (entrada editorial) */
/* .light-cove + .light-cove__aurora (--animate-cove / cove-drift) */
/* .card-glow (borde luminoso; hover solo en @media (hover: hover)) */
/* .reveal-up (estado oculto bajo html.js-reveal; reveal-up-rise) */
@keyframes cove-drift { /* ... */ }
@keyframes beacon-ping { /* ... */ }
@keyframes reveal-up-rise { /* ... */ }

@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
  *, ::before, ::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
  /* Aurora estática y .reveal-up visible (sin ocultamiento) */
}
```

Notas:

- El reset selectivo de namespaces (`--color-*: initial`, etc.) impide que aparezcan colores, tamaños, radios o sombras ajenos al sistema. Solo existen los tokens declarados.
- No se usa `@theme inline` para tokens que dependen del tema: las utilidades deben referenciar `var(--color-*)` para que el cambio de tema en runtime funcione.
- Los estilos específicos de un componente complejo (scrim del Hero, glows del Manifesto) van en `<style>` scoped dentro del `.astro`, siempre consumiendo tokens.
- No se usan hojas por componente en `src/styles/` ni CSS modules en esta fase.
- No se usan hex sueltos en componentes. La única excepción son datos de metadatos (`theme-color`) y la paleta cruda en `global.css`.

### 7.8 Reglas de uso del sistema

**Permitido:**

- Utilidades semánticas: `bg-bg-primary`, `bg-bg-surface`, `text-text-primary`, `text-text-secondary`, `border-border-subtle`, `text-brand-cyan-ink`, `bg-action-primary`, `text-action-primary-text`, `rounded-pill`, `shadow-soft`, `font-display`, `text-display`, `py-section`, `px-gutter`.
- `color-mix(in oklab, ...)` para tints, scrims y glows, partiendo de tokens.
- `<style>` scoped para geometría o composición que Tailwind vuelve ilegible.

**Prohibido:**

- Hex, `rgb()` o `hsl()` sueltos en componentes.
- Utilidades de la paleta por defecto de Tailwind (`bg-slate-900`, `text-gray-500`, `bg-white`, `text-black`) porque el namespace está reseteado; si se necesita un color, se crea un token.
- Utilidades `dark:` o media queries de color dentro de componentes.
- `@property` sobre tokens semánticos de color.
- `!important` salvo en el bloque de reduced motion.
- Sombras o glows detrás de texto sin verificación de contraste.
- Gradientes de texto.
- `backdrop-filter` en áreas grandes; el Header overlay usa un scrim de gradiente, no blur.

---

## 8. Shell de layout

### 8.1 `BaseLayout.astro`

Responsabilidades:

- Importar fuentes y `global.css`.
- Renderizar `<html lang="es">`, `<head>` completo, skip link, Header, `<main id="contenido">`, slot y Footer.
- Exponer props tipadas:

```ts
interface Props {
  title: string;
  description?: string;
  noindex?: boolean;
  headerVariant?: 'overlay' | 'solid';
  image?: string;
  imageAlt?: string;
}
```

Comportamiento:

- `title`: si es la home, se usa el título completo de `siteConfig`; en páginas internas se compone `"{title} — VitalOcio"`.
- `description`: por defecto `siteConfig.description`; máximo 160 caracteres. La propuesta actual tiene 112.
- `noindex`: añade `<meta name="robots" content="noindex, nofollow">`.
- `headerVariant`: `overlay` para la landing; `solid` para `/ui-kit`.
- `image` / `imageAlt`: Open Graph; por defecto el recorte `1200×630` generado desde el WebP desktop del Hero. `image` permite una URL absoluta o relativa para futuras páginas.
- `main` con `tabindex="-1"` para que el skip link mueva el foco.
- Slot `head` para metadatos específicos de página sin duplicar el `<head>`.

Esqueleto del `<head>`:

```html
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light dark" />
<meta name="theme-color" content={siteConfig.themeColor.light} media="(prefers-color-scheme: light)" />
<meta name="theme-color" content={siteConfig.themeColor.dark} media="(prefers-color-scheme: dark)" />
<title>{pageTitle}</title>
<meta name="description" content={description} />
<link rel="canonical" href={canonical} />
{noindex && <meta name="robots" content="noindex, nofollow" />}
<meta property="og:type" content="website" />
<meta property="og:site_name" content={siteConfig.name} />
<meta property="og:locale" content="es_CO" />
<meta property="og:title" content={pageTitle} />
<meta property="og:description" content={description} />
<meta property="og:url" content={canonical} />
<meta property="og:image" content={ogImageAbsolute} />
<meta property="og:image:alt" content={ogImageAlt} />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:image" content={ogImageAbsolute} />
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<link rel="alternate icon" href="/favicon.ico" sizes="32x32" />
```

- El canonical se calcula con `Astro.site ?? siteConfig.url`, elimina la barra final salvo en `/` y usa siempre HTTPS.
- `ogImageAbsolute` se calcula con `new URL(ogImage.src, Astro.site ?? siteConfig.url)`. `ogImage` se genera en el frontmatter con `getImage()` a partir de `src/assets/hero/vitalocio-hero-desktop.webp`, con recorte `1200×630` y formato WebP; Open Graph y Twitter exigen URL absoluta.
- Los favicons `public/favicon.svg` y `public/favicon.ico` se conservan tal como están.
- No se emite `meta name="generator"`; no aporta valor.
- No se añade JSON-LD en esta fase; se incorporará con logo y datos de contacto definitivos.

### 8.2 `Header.astro` (D9)

Ruta: `src/components/layout/Header.astro`.

Props:

```ts
interface Props {
  variant?: 'overlay' | 'solid';
  showThemeToggle?: boolean;
}
```

Variantes:

- **`overlay` (landing):** `position: absolute`, sobre el Hero, texto por tokens semánticos del tema global, sin fondo sólido. Un pseudo-elemento superior aplica un scrim `color-mix(--color-bg-primary 92% → transparente)` que voltea con el tema para garantizar contraste sobre la imagen. No es sticky.
- **`solid` (UI Kit y futuras páginas):** `position: relative`, fondo `--color-bg-primary`, borde inferior `--color-border-subtle`, texto principal.

Estructura:

- `BrandLogo` a la izquierda; la variante visible sigue el tema global (`--brand-logo-*-display` de `:root`/`html.light`/`html.dark`), también en overlay, porque el scrim del Hero voltea con `--color-bg-primary`.
- Navegación principal (`<nav aria-label="Principal">`) con enlaces de `siteConfig.nav`.
- Grupo de acciones a la derecha: `ThemeToggle` (solo con `showThemeToggle`, 44×44, iconos `sun`/`moon` con `aria-hidden`) y CTA desde `siteConfig.cta`; orden de tabulación marca → navegación → toggle → CTA.
- Desktop: una fila, container `max-w-wide`, altura cómoda.
- Mobile: dos filas. Primera: logotipo + `ThemeToggle` + CTA (el toggle vive siempre en la fila superior, en estilo fantasma sin borde). Segunda: enlaces en una fila con `flex-wrap` y `gap`. No hay hamburguesa, `<details>` ni JavaScript; con pocos enlaces es más fiable y accesible.
- Los enlaces tienen `min-height: 44px` y padding horizontal suficiente.
- El Header overlay reserva espacio superior en el Hero; el Hero añade `padding-top` para que el H1 no quede debajo.

Foco:

- El token global en ambas variantes (navy en claro, cyan en oscuro); el scrim del overlay voltea con el tema, así que el anillo conserva contraste en los dos modos.
- No se elimina el outline en ningún estado.

### 8.3 `Footer.astro` (D9)

Ruta: `src/components/layout/Footer.astro`.

Diseño:

- Superficie pública del tema global (sin `.surface-dark`): el fondo y los textos voltean con `<html>`; el glow ámbar se conserva difuminado.
- Container con:
  - `BrandLogo` (la variante visible sigue el tema global) y tagline “Ocio creativo para la vitalidad”.
  - Una o dos columnas de navegación desde `siteConfig.footerNav`.
  - Bloque de contacto solo si `siteConfig.contactEmail` existe; si no, se omite por completo.
  - Línea inferior con copyright dinámico de build (`new Date().getFullYear()`) y enlace “Volver arriba” a `#top`.
- Sin newsletter, redes sociales ni teléfono hasta confirmar datos reales.
- Sin enlaces legales hasta que existan las páginas; no se publican `href="#"`.
- Glow decorativo sutil en la esquina inferior; `aria-hidden="true"`.
- `id="top"` en `<body>` para el enlace de retorno.

### 8.4 Skip link y foco

- Primer elemento focusable: `<a href="#contenido" class="skip-link">Saltar al contenido</a>`.
- Visualmente oculto hasta `:focus-visible`; al aparecer, fondo navy, texto ivory, borde cyan y `z-index` superior al Header.
- `<main id="contenido" tabindex="-1">`.
- Orden de tabulación: skip link → logotipo → nav → CTA → contenido → footer.
- `:focus-visible` global con `outline: 2px solid var(--color-focus-ring); outline-offset: 3px;`.
- En superficies oscuras, el anillo es cyan; en claras, navy.

---

## 9. Hero

### 9.1 Assets aprobados (D5)

| Archivo | Dimensiones | Peso original / procesado | Uso |
| --- | --- | --- | --- |
| `src/assets/hero/vitalocio-hero-desktop.webp` | 2400 × 1350 (16:9) | ~119 KB / 96.6 KB a 1920 × 1080 | Desktop y tablet, `≥ 768 px`. |
| `src/assets/hero/vitalocio-hero-mobile.webp` | 1200 × 1500 (4:5) | ~80 KB / 66.1 KB a 960 × 1200 | Mobile, `< 768 px`. |

- Los dos archivos se mueven a `src/assets/hero/` y se procesan con `astro:assets`; no se referencian desde `public/`.
- La dirección de arte se resuelve con `<picture>` y `media`, no con `background-image` en CSS. Así el navegador descarga solo la variante necesaria y el LCP es un `<img>` real.
- La imagen es decorativa: `alt=""`. El mensaje lo aporta el H1; no se duplica información para lectores de pantalla.
- No se añaden ondas SVG extra: la imagen ya contiene el motivo orgánico en sus bordes.

```astro
---
import { getImage } from 'astro:assets';
import { heroMedia } from '../../data/media';

const desktop = await getImage({
  src: heroMedia.desktop,
  width: 1920,
  format: 'webp',
  quality: 82,
});
const mobile = await getImage({
  src: heroMedia.mobile,
  width: 960,
  format: 'webp',
  quality: 82,
});
---

<picture class="hero__media">
  <source
    media="(max-width: 47.999rem)"
    srcset={mobile.src}
    width={mobile.attributes.width}
    height={mobile.attributes.height}
    type="image/webp"
  />
  <img
    src={desktop.src}
    alt=""
    width={desktop.attributes.width}
    height={desktop.attributes.height}
    fetchpriority="high"
    decoding="async"
    class="hero__image"
  />
</picture>
```

Reglas de performance:

- `fetchpriority="high"` solo en esta imagen.
- Sin `loading="lazy"` ni `fetchpriority="low"`.
- Sin `<link rel="preload">` en la primera versión; se mide y se añade solo si aporta y no duplica descarga.
- `width` y `height` explícitos; la imagen es absoluta dentro de un contenedor con altura reservada, por lo que no genera CLS.
- `object-fit: cover`; `object-position` inicial `68% center` en desktop y `72% center` en mobile, ajustado en QA visual.
- Los anchos generados (`1920` desktop, `960` mobile) mantienen el presupuesto de LCP y cubren pantallas de alta densidad sin servir el original completo.

### 9.2 Composición responsive

- **Desktop (`≥ 768 px`):**
  - Hero de ancho completo, `min-height: clamp(36rem, 82svh, 52rem)`.
  - Contenido alineado a la izquierda, verticalmente centrado, máximo `38rem`.
  - Imagen desktop a sangre; la mujer queda a la derecha y el scrim protege la columna de texto.
  - Header overlay en la parte superior.
- **Mobile (`< 768 px`):**
  - `min-height: max(40rem, 100svh)` con fallback `100vh`.
  - Contenido alineado abajo, con padding inferior amplio; el H1 no compite con la cara de la modelo.
  - Imagen mobile 4:5, `object-position: 72% center`.
  - Scrim vertical de abajo hacia arriba; el texto siempre sobre la zona navy.
- **Tablet:** se usa la imagen desktop; el contenido mantiene el ancho máximo y el scrim se intensifica si el texto se acerca a la zona clara.
- **320 px:** sin scroll horizontal; el H1 puede ocupar 5 líneas; los botones se apilan si no caben.

### 9.3 Scrims y contraste

El texto del Hero debe alcanzar **4.5:1** en su posición real, no solo contra el color base. Los scrims se construyen con `color-mix()` a partir de `--vc-navy-950`:

- **Desktop (≥ 768 px):** gradiente horizontal desde navy 95% en el borde izquierdo, 88% al 40%, 76% al 62%, 55% al 78%, 28% al 90% y transparente al 100%; más un degradado superior (72% → transparente al 22%) para el Header y uno inferior de cierre. Así el texto conserva contraste incluso en tablet, donde la columna de contenido ocupa ~79% del ancho.
- **Mobile (< 768 px):** gradiente vertical desde navy sólido en la base, 98% al 45%, 96% al 65%, 90% al 75%, 70% al 85%, 35% al 94% y transparente al 100%. La zona de eyebrow, H1 y lead queda sobre ≥ 90% navy; medido sobre el cielo más claro (`#F2FAFE`), el cian del eyebrow queda en 5.2:1 y el ivory del H1 por encima de 9:1.
- **Header overlay:** scrim propio de 92% → 86% al 55% → 55% al 82% → transparente, extendido 2.5 rem por debajo del Header para que los enlaces y el logotipo nunca queden sobre la imagen sin proteger.
- La opacidad bajo el texto nunca baja de ~80% cuando el fondo subyacente es claro.
- No se usa `text-shadow` como sustituto del scrim.
- QA obligatorio con DevTools en 320, 375, 768, 1024 y 1440 px, muestreando el punto más claro detrás de cada línea.

### 9.4 Copy y CTAs

Propuesta editorial preliminar, sujeta a validación en `02-landing-page.md`:

- **Eyebrow:** “Salud, prevención y ocio creativo”.
- **H1:** “Tu vitalidad merece un espacio para florecer.”
- **Lead:** “Experiencias, programas y espacios que combinan cuidado, creatividad y comunidad para que vivir bien sea parte de tu rutina.”
- **CTA principal:** “Conoce VitalOcio” → `/#manifiesto`, con `shadow-glow-cyan`.
- **CTA secundario:** “Quiero empezar” → `/acceso?intent=member` (destino real del portal). No se usan enlaces muertos.
- **Badge:** píldora luminosa con punto cian animado (`beacon-ping`) sobre el eyebrow.

Reglas:

- El H1 usa Lora, peso 500–600, con una palabra clave en italic (por ejemplo, “florecer”) y sin gradiente de texto.
- El lead usa Plus Jakarta Sans, `--text-body-lg`, color `--color-text-secondary` de la superficie oscura.
- El CTA principal usa `Button` variante `primary`, tamaño `lg`.
- Los textos y destinos viven en `siteConfig` o en el frontmatter de `Hero.astro`; no se dispersan en HTML.
- El copy definitivo se aprueba en la spec de landing; esta spec fija estructura, tono y límites.

### 9.5 Accesibilidad y performance del Hero

- La imagen es decorativa (`alt=""`), no recibe foco y no tiene `title`.
- El H1 es el único `h1` de la página.
- El contraste del texto se verifica con el scrim, no con la imagen original.
- El CTA tiene área táctil ≥ 44 px y foco visible.
- La imagen estática no se anima; su capa `img-auto-parallax` (diferida, tras `load` + idle) añade profundidad 3D solo tras `parallax-ready` y nunca se pinta sin JS o con `prefers-reduced-motion`.
- El Hero no bloquea el scroll ni usa `100vh` sin fallback.
- El LCP esperado es la imagen o el H1; ambos deben aparecer por debajo de 2.5 s en Lighthouse mobile.

---

## 10. Banda Manifesto (D8)

### 10.1 Estructura

`src/components/sections/ManifestoBand.astro`:

```astro
<section id="manifiesto" class="manifesto" aria-labelledby="manifesto-title">
  <div class="manifesto__glow manifesto__glow--cyan" aria-hidden="true"></div>
  <div class="manifesto__glow manifesto__glow--lime" aria-hidden="true"></div>
  <div class="container">
    <div class="manifesto__content">
      <p class="eyebrow">Manifiesto</p>
      <h2 id="manifesto-title" class="text-h2">La vitalidad no se consume. Se cultiva.</h2>
      <p class="manifesto__lead">...</p>
      <p>...</p>
      <p class="manifesto__signature">VitalOcio</p>
    </div>
  </div>
</section>
```

### 10.2 Estilo

- Ancho completo, fondo del tema global (`--color-bg-primary` heredado del `body`), texto semántico primario/secundario según el tema.
- Contenido alineado a la izquierda dentro de un contenedor centrado de máximo `56rem`.
- Eyebrow cyan con tracking amplio.
- H2 en Lora, `--text-h2`, con una frase en italic.
- Párrafos en Plus Jakarta Sans, `--text-body-lg`, máximo `60ch`.
- Dos glows radiales como máximo: cyan arriba a la izquierda, lima/ámbar abajo a la derecha, con opacidad baja.
- Una línea divisoria de 6rem con gradiente cyan → transparente.
- Padding vertical `--spacing-section`.
- Sin ondas SVG adicionales; el motivo orgánico ya está en el Hero y en los glows.
- Sin tarjetas, sin grid, sin iconos, sin cifras y sin los cuatro pilares.

### 10.3 Copy preliminar

- **Eyebrow:** “Manifiesto”.
- **H2:** “La vitalidad no se consume. Se cultiva.”
- **Párrafo 1:** “VitalOcio nace para devolverle al cuidado su dimensión más humana: el juego, el encuentro, el movimiento y la pausa. Creamos experiencias y espacios donde la salud deja de ser una obligación y se convierte en una forma de habitar la vida.”
- **Párrafo 2:** “Creemos en el ocio creativo como práctica de prevención: pequeño, cotidiano y colectivo. Un lugar para respirar, aprender y volver a empezar.”
- **Firma:** “VitalOcio”.

El copy es una propuesta; se valida con el equipo antes de publicar. No se incluyen claims clínicos, promesas de resultados ni testimonios inventados.

### 10.4 Lo que no incluye

- No hay sección de pilares dentro de la banda.
- Los pilares no existen todavía en `brand.ts`; se incorporarán con la spec de portafolio y no se renderizan aquí.
- No hay CTA dentro de la banda; el CTA vive en el Hero y en el Header.
- No hay formulario, newsletter ni captura de datos.

### 10.5 Composición completa de la landing (renovación 2026-12)

Orden de `src/pages/index.astro`, todo estático salvo los micro-scripts de tema y reveal:

1. **`Hero.astro`** — badge luminoso (`beacon-ping`), H1 editorial, lead, CTA primario con `shadow-glow-cyan` y CTA secundario a `/acceso?intent=member`. Entrada CSS escalonada con `reveal-up-rise` + `--ease-expo`. Sobre el `<picture>` estático (LCP) se superpone la capa `<img-auto-parallax>` diferida (URLs `getImage()` en `data-desktop-src`/`data-mobile-src`; visible solo con `data-live` tras `parallax-ready`; el scrim `z-index: 1` queda por encima y protege el contraste AA; inerte con `prefers-reduced-motion`).
2. **`ManifestoBand.astro`** — contenido con `reveal-up` y `--reveal-delay`.
3. **`EcosystemBento.astro`** — grid bento “Ecosistema VitalOcio” con 3 tarjetas `card-glow` enteras como `<a>`: Salud personal/familiar (`/acceso?intent=member`), Coworking y terraza (`/acceso?intent=host_partner`) y Programas corporativos (`/acceso?intent=corporate_client`); iconos `@lucide/astro`, sección con `light-cove` en variante `--quiet`.
4. **`HowItWorks.astro`** — 3 pasos (“Elige tu camino”, “Agenda o reserva”, “Cultiva tu vitalidad”) unidos por una línea de gradiente cyan → lima → ámbar en ≥ 56rem.
5. **`FinalCta.astro`** — CTA envolvente del tema global con `light-cove` (opacidad reducida en claro vía `html.light`).

Reglas comunes:

- Estilos de encabezados de sección compartidos (`.section-head*`) en `global.css` para no duplicar CSS.
- Colores de chips y tags solo con tokens `*-ink`; ningún hex sueltos.
- Revelado: `IntersectionObserver` inline en `index.astro`; el estado oculto existe solo bajo `html.js-reveal`, así que sin JS o con `prefers-reduced-motion` todo es visible desde el primer pintado.
- Hover de tarjetas y flechas solo bajo `@media (hover: hover) and (pointer: fine)`; `translate` en vez de `transform` para no chocar con hover.

---

## 11. UI Kit

### 11.1 Ruta y noindex (D4)

- Archivo: `src/pages/ui-kit.astro`.
- Ruta pública: `/ui-kit`.
- `BaseLayout` con `noindex={true}` → `<meta name="robots" content="noindex, nofollow">`.
- Excluida del sitemap por el filtro de `@astrojs/sitemap`.
- `robots.txt` incluye `Disallow: /ui-kit`.
- No se enlaza desde Header, Footer ni landing.
- Si el hosting lo permite, se añade `X-Robots-Tag: noindex` a la ruta como cuarta barrera; no es obligatorio para el build estático.
- La página muestra un aviso visible: “Página interna de QA. No indexar.”

### 11.2 Contenido

1. **Portada interna:** título, propósito, aviso de noindex y selector de tema.
2. **Color:** paleta cruda, tokens semánticos, ratios de contraste y ejemplos de uso correcto/incorrecto.
3. **Tipografía:** display, h2, h3, body-lg, body, sm, xs, eyebrow; Lora italic; logotipo oficial claro/oscuro.
4. **Espaciado y forma:** escala, radios, sombras y containers.
5. **Componentes:** botones (primary/secondary/ghost, tamaños y estados), badges, cards, enlaces y controles de formulario nativos.
6. **Superficies:** panel `.surface-light` y panel `.surface-dark` lado a lado, con texto, botones y controles para verificar contraste y controles nativos.
7. **Movimiento:** demo de halo/onda y nota de `prefers-reduced-motion`.
8. **Accesibilidad:** foco visible, tamaño de objetivo, contraste, texto ampliado y reduced motion.

### 11.3 Selector de tema

- Tres botones: “Sistema”, “Claro”, “Oscuro”, con `aria-pressed`.
- Aplican o retiran `.light` / `.dark` en `<html>`.
- “Sistema” retira ambas clases y vuelve a `color-scheme: light dark`.
- No persiste en `localStorage` en esta fase; es una herramienta de QA, no una preferencia de usuario.
- Script inline pequeño, solo en `/ui-kit`; no se comparte con la landing.
- No se usa Vue para este toggle.
- El selector de la landing es independiente (`ThemeToggle` en el Header overlay + `#vc-theme-boot` en `BaseLayout`); su arranque limpia/hereda según `localStorage['vc-theme']` y `/ui-kit` reinicia a “Sistema” al cargar.

### 11.4 Componentes mínimos

| Componente | Ruta | API |
| --- | --- | --- |
| `Container` | `src/components/ui/Container.astro` | `size?: 'content' \| 'narrow' \| 'wide'`; slot. |
| `Button` | `src/components/ui/Button.astro` | `variant?: 'primary' \| 'secondary' \| 'ghost'`; `size?: 'sm' \| 'md' \| 'lg'`; `href?`; `type?`; slot. |
| `Badge` | `src/components/ui/Badge.astro` | `tone?: 'cyan' \| 'lime' \| 'amber' \| 'magenta' \| 'neutral'`; slot. Texto siempre `--color-text-primary`; el tono se expresa con punto y borde. |
| `Card` | `src/components/ui/Card.astro` | `interactive?: boolean`; slot. |
| `ThemeToggle` | `src/components/ui/ThemeToggle.astro` | Botón 44×44 sin props; iconos `sun`/`moon` con `aria-hidden`, `aria-pressed`/`aria-label` sincronizados por el script de landing o `ThemeToggleScript` (portales, `/acceso`, `/403`). |
| `ThemeBoot` | `src/components/ui/ThemeBoot.astro` | Script inline `#vc-theme-boot`; primer elemento de `<head>` en `BaseLayout`, `AdminLayout` y `PortalLayout`. |

Reglas:

- `Button` renderiza `<a>` si recibe `href`; si no, `<button>`.
- Altura mínima 44 px en `md`/`lg`; `sm` solo para acciones secundarias y nunca para el CTA principal.
- Sin altura fija: `min-height` y padding; el texto puede envolver.
- `Card` no usa glassmorphism; superficie sólida, borde sutil y sombra suave.
- Los formularios del UI Kit usan controles nativos con labels, ayudas y estados de error; no se crean selects personalizados.
- No se añaden iconos de librería. Si se necesita un icono, se usa SVG inline con `stroke="currentColor"`, `aria-hidden="true"` cuando es decorativo y `focusable="false"`.

---

## 12. SEO, dominio e indexabilidad

### 12.1 Fuente única del dominio (D6)

`src/data/site.ts`:

```ts
export interface NavItem {
  label: string;
  href: string;
}

export interface SiteConfig {
  url: string;
  name: string;
  title: string;
  description: string;
  locale: string;
  themeColor: { light: string; dark: string };
  ogImageAlt: string;
  contactEmail?: string;
  nav: readonly NavItem[];
  cta?: NavItem;
  footerNav: readonly { title: string; items: readonly NavItem[] }[];
}

export const siteConfig = {
  url: 'https://vitalocio.com',
  name: 'VitalOcio',
  title: 'VitalOcio — Ocio creativo para la vitalidad',
  description:
    'Experiencias, programas y espacios que cultivan tu salud y bienestar desde el ocio creativo. Descubre VitalOcio.',
  locale: 'es-CO',
  themeColor: { light: '#F9FAF8', dark: '#061826' },
  ogImageAlt: 'Mujer meditando al aire libre frente a un paisaje natural y urbano.',
  nav: [{ label: 'Manifiesto', href: '/#manifiesto' }],
  cta: { label: 'Conoce VitalOcio', href: '/#manifiesto' },
  footerNav: [
    {
      title: 'VitalOcio',
      items: [{ label: 'Manifiesto', href: '/#manifiesto' }],
    },
  ],
} as const satisfies SiteConfig;
```

- `contactEmail` se omite hasta confirmar el correo real. El Footer no renderiza contacto si no existe.
- Los enlaces de navegación solo apuntan a rutas o anclas existentes. La IA completa se amplía en `02-landing-page.md`.
- `astro.config.ts` importa `siteConfig.url`; no se escribe la URL dos veces.
- `www.vitalocio.com` redirige a `vitalocio.com` en el hosting/DNS. El canonical siempre es apex.
- Si el dominio cambia, se actualiza `siteConfig.url` y se regeneran canonical, OG, sitemap y robots.
- La imagen Open Graph no vive en `site.ts`: `BaseLayout` la genera con `astro:assets` desde `src/data/media.ts` y solo toma `ogImageAlt` de la configuración.

### 12.2 Metadatos

- `lang="es"` con `siteConfig.locale = 'es-CO'`.
- Título de home: `VitalOcio — Ocio creativo para la vitalidad`.
- Descripción: 150–160 caracteres, sin keyword stuffing.
- Canonical absoluto, sin barra final salvo en `/`.
- Open Graph: `website`, `site_name`, `locale` (`es_CO`), `title`, `description`, `url`, `image`, `image:alt`.
- Twitter: `summary_large_image`.
- `og:image`: recorte `1200×630` generado con `astro:assets` desde el WebP desktop del Hero. Es 1.91:1, adecuado para Open Graph y Twitter.
- No se añade JSON-LD hasta tener contacto y datos legales definitivos.
- Favicons: se conservan `public/favicon.svg` y `public/favicon.ico` tal como están; no se sustituyen por un monograma temporal.

### 12.3 `robots.txt` y sitemap

`src/pages/robots.txt.ts` se prerenderiza y se deriva de `Astro.site`:

```ts
import type { APIRoute } from 'astro';
import { siteConfig } from '../data/site';

export const prerender = true;

export const GET: APIRoute = ({ site }) => {
  const base = site ?? new URL(siteConfig.url);
  const body = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /ui-kit',
    '',
    `Sitemap: ${new URL('sitemap-index.xml', base).href}`,
    '',
  ].join('\n');

  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
```

- `@astrojs/sitemap` genera `sitemap-index.xml`.
- El filtro excluye `/ui-kit`.
- `robots.txt` bloquea `/ui-kit` y declara el sitemap.
- La home y las futuras páginas públicas se indexan por defecto.
- No se bloquea el sitio entero en staging mediante `robots.txt`; se usa autenticación o `noindex` por entorno si hiciera falta.

### 12.4 Indexabilidad de `/ui-kit`

Cuatro barreras:

1. `noindex, nofollow` en el `<head>`.
2. Exclusión del sitemap.
3. `Disallow: /ui-kit` en `robots.txt`.
4. Ausencia de enlaces desde la landing y el Footer.

La página sigue siendo accesible por URL directa para el equipo. No se protege con contraseña en esta fase.

---

## 13. Performance

### 13.1 Presupuestos

| Métrica | Objetivo |
| --- | --- |
| JavaScript en `/` | **≤ 3 KB gzip** (dos scripts inline: arranque de tema `#vc-theme-boot` + reveal al scroll con loader diferido; sin hidratación, sin analítica, sin terceros). El chunk pesado de `img-auto-parallax` va en diferido (≤ 130 KB gzip). |
| JS + CSS en `/` | **≤ 18 KB gzip** inicial (medido por `check:budgets`). |
| JavaScript en `/ui-kit` | ≤ 2 KB para el selector de tema. |
| HTML de `/` | ≤ 40 KB sin comprimir. |
| CSS inicial | ≤ 50 KB comprimido (Brotli). |
| Fuentes descargadas | ≤ 120 KB para los subsets latinos realmente usados. |
| Imagen LCP desktop | ≤ 130 KB. |
| Imagen LCP mobile | ≤ 90 KB. |
| Transferencia inicial total | ≤ 350 KB (sin contar caché). |
| Lighthouse mobile Performance | ≥ 95. |
| Lighthouse Accessibility | 100. |
| Lighthouse Best Practices | 100. |
| Lighthouse SEO | 100. |
| LCP | ≤ 2.5 s en Lighthouse mobile; objetivo ideal ≤ 2.0 s. |
| CLS | ≤ 0.05. |
| INP | ≤ 200 ms (sin JS en landing, holgado). |
| TBT | ≤ 100 ms. |

Los presupuestos son criterios de aceptación, no estimaciones. Si un asset los excede, se documenta y se decide antes de cerrar la fase.

### 13.2 Imágenes

- Dos WebP reales en `src/assets/hero/`, procesados con `astro:assets`; una descarga por viewport mediante `<picture>`.
- `fetchpriority="high"` solo en la imagen LCP.
- Sin `loading="lazy"` en el Hero.
- `width` y `height` explícitos y contenedor con altura reservada.
- `object-fit: cover`; no se usa la imagen como `background-image` porque perdería prioridad y semántica de `<img>`.
- Los logotipos también se procesan con `astro:assets` y se sirven en WebP optimizado; las variantes ocultas por tema no bloquean el render.
- Las imágenes decorativas del Manifesto son CSS (glows), no assets.

### 13.3 Fuentes

- Self-hosted vía `@fontsource-variable`; sin peticiones a Google.
- Variables: un archivo por estilo (normal/italic) y subset; el navegador descarga solo latino por `unicode-range`.
- `font-display: swap` viene en el paquete.
- Stacks de fallback con métricas razonables: `Georgia` para Lora; `system-ui`/`sans-serif` para Plus Jakarta Sans.
- No se cargan pesos intermedios adicionales; se usa el eje variable.
- Si el CLS de texto supera 0.05, se evalúa `font-size-adjust` o `size-adjust` en una spec de tuning.

### 13.4 CSS y JavaScript

- Tailwind v4 genera solo las utilidades usadas.
- Reset selectivo de namespaces para evitar colores, tamaños y sombras no usados.
- Sin `backdrop-filter` en áreas grandes; sin filtros costosos.
- Animaciones solo de `transform`/`opacity`.
- La landing no incluye `client:*`, `ViewTransitions`, scripts de terceros ni analítica. Sus dos `<script>` son `#vc-theme-boot` (inline, bloqueante, solo aplica `vc-theme` antes del primer pintado) y el reveal inline con `IntersectionObserver` (estados ocultos bajo `html.js-reveal`, visibles sin JS o con `prefers-reduced-motion`).
- El script del UI Kit se carga solo en esa ruta.
- La integración `landingRevealGuard` retira el chunk de prefetch y falla el build si la landing no tuviera exactamente esos dos `<script>` o si el reveal no contuviera `IntersectionObserver`.
- Verificar en `.cloudflare/output/v1/workers/default/assets/` que `index.html` no referencia chunks JS externos de la landing (el reveal va inline) y que el runtime de Vue no se envía sin islas. La integración `@astrojs/vue` se registra solo al añadir la primera isla.

### 13.5 Caching y despliegue (checklist de hosting)

- `/_astro/*` (incluye imágenes procesadas por `astro:assets`): `Cache-Control: public, max-age=31536000, immutable`.
- `/favicon.ico` y `/favicon.svg`: cache media con revalidación.
- HTML: cache corta o revalidación.
- HTTPS obligatorio; HSTS a nivel de hosting.
- Redirección `www` → apex.
- Node 24 en el entorno de build.
- Sin variables secretas en el cliente.

---

## 14. Accesibilidad

Objetivo: **WCAG 2.2 AA** en todas las páginas de esta fase.

### 14.1 Estructura y semántica

- Un solo `<h1>` por página; jerarquía de encabezados sin saltos.
- Landmarks: `<header>`, `<nav aria-label="Principal">`, `<main id="contenido">`, `<footer>`.
- Skip link como primer focusable.
- Enlaces con texto descriptivo; no “clic aquí”.
- Logotipo con nombre accesible “VitalOcio — Inicio”.
- Imagen del Hero decorativa (`alt=""`); glows y ondas `aria-hidden="true"`.
- Secciones con `aria-labelledby` cuando tienen título visible.

### 14.2 Contraste y color

- Texto normal ≥ 4.5:1; texto grande ≥ 3:1; componentes y foco ≥ 3:1.
- Los acentos brillantes no se usan como texto sobre claro; se usan `*-ink`.
- El color no es el único indicador de estado; los estados llevan texto, icono o subrayado.
- El foco visible usa outline de 2 px con offset; no se elimina.
- En `forced-colors`, botones y tarjetas mantienen borde y el foco usa `Highlight`.

### 14.3 Interacción

- Objetivos táctiles ≥ 44×44 px en CTAs y navegación.
- Sin alturas fijas en elementos con texto; `min-height` y wrapping.
- Sin trampas de teclado; el Header no tiene menús modales.
- El selector de tema del UI Kit es un grupo de botones con `aria-pressed`.
- Formularios del UI Kit: `<label for>`, ayudas asociadas, errores con texto e icono, no solo color.
- `accent-color` configurado para checkboxes/radios nativos.

### 14.4 Movimiento y preferencias

- `prefers-reduced-motion: reduce` desactiva animaciones, transiciones y smooth scroll.
- Sin autoplay ni animaciones que impidan leer. Única excepción: el parallax diferido del Hero (§10.5), inerte con movimiento reducido.
- `prefers-contrast: more` se prueba y, si hace falta, refuerza bordes y texto secundario.
- `forced-colors: active` se prueba en Windows High Contrast.
- Zoom 200% y texto ampliado sin pérdida de contenido.
- Reflow a 320 CSS px sin scroll horizontal.

### 14.5 Pruebas manuales

- Navegación completa solo con teclado.
- Lector de pantalla: NVDA o VoiceOver en la home y el UI Kit.
- Axe DevTools sin errores críticos.
- Lighthouse Accessibility 100.
- Revisión de contraste en los puntos más claros del Hero.

---

## 15. Testing y Definition of Done

### 15.1 Comandos obligatorios

```bash
node -v                 # v24.x
npm ci
npm run check:guardrails # tokens, tipos, secretos, SSR e imports relativos existentes
npm run check           # 0 errores
npm run db:test:pglite  # 133/133 PASS
npm run build           # éxito
npm run check:budgets   # presupuestos gzip y greps del bundle
npm run test:smoke      # HTTP real sobre servidor dev fresco
npm run test:smoke:preview # HTTP real sobre el build servido con Astro preview
npm run verify          # encadena todos los gates anteriores
```

El smoke HTTP (`scripts/smoke-routes.mjs`) arranca su propio servidor en un puerto libre (nunca reutiliza un `astro dev` viejo), descubre todas las páginas de `src/pages/**`, verifica códigos esperados (privadas → redirección a `/acceso`, `/403` → 403, públicas → 200), ausencia de 5xx/errores de Vite o Astro en HTML y logs, y presencia de `#vc-theme-boot`/`ThemeToggle` en las páginas correspondientes. Lección aprendida (2026-12-16): un servidor Vite iniciado antes de crear un archivo importado conserva la resolución fallida en caché aunque el archivo ya exista; por eso el smoke siempre usa servidor fresco y el guardrail bloquea imports relativos rotos.

### 15.2 Matriz manual

| Área | Casos |
| --- | --- |
| Viewports | 320×568, 375×812, 768×1024, 1024×768, 1440×900, 1920×1080. |
| Temas | Sistema claro, sistema oscuro, `.light`, `.dark`, superficie clara y oscura lado a lado. |
| Navegadores | Chrome, Firefox, Safari (macOS/iOS), Edge. |
| Teclado | Skip link, Header, CTA, Footer, selector del UI Kit. |
| Movimiento | `prefers-reduced-motion: reduce` activo. |
| Contraste | `prefers-contrast: more` y `forced-colors: active`. |
| Zoom | 200% y reflow a 320 px. |
| Red | Slow 4G; fuentes bloqueadas para ver fallback. |
| SEO | `view-source`, canonical, OG, `robots.txt`, sitemap, noindex del UI Kit. |
| Build | `.cloudflare/output/v1/workers/default/assets/index.html` con exactamente 2 `<script>` (`#vc-theme-boot` inline + reveal); el único `import()` dinámico del reveal resuelve al chunk de `img-auto-parallax`; `.cloudflare/output/v1/workers/default/assets/ui-kit/index.html` con noindex. |

### 15.3 Greps de control

```bash
# Sin colores sueltos fuera de global.css y datos de metadatos
rg '#[0-9a-fA-F]{3,8}' src --glob '!src/styles/global.css' --glob '!src/data/site.ts'

# Sin any
rg '\bany\b' src

# Sin variantes dark: en componentes (los hits legítimos son las claves
# `themeColor.dark` y `logos.dark`, no utilidades de Tailwind)
rg 'dark:' src

# Sin hidratación en la landing
rg 'client:' src/pages/index.astro src/components/sections

# Sin fuentes externas
rg 'fonts\.googleapis|fonts\.gstatic' src public astro.config.ts

# Sin sidecars de Windows
find public -name '*:Zone.Identifier'
```

Si `rg` no está instalado, los equivalentes son:

```bash
grep -rnE '#[0-9a-fA-F]{3,8}' src --include='*.astro' --include='*.ts' --include='*.css' \
  | grep -v 'src/styles/global.css' | grep -v 'src/data/site.ts'
grep -rnE '\bany\b' src
grep -rn 'client:' src/pages/index.astro src/components/sections
```

Los resultados deben ser cero o estar justificados en un comentario de revisión.

### 15.4 Criterios de aceptación

- [ ] `npm run check:guardrails` termina sin violaciones (incluidos imports relativos existentes).
- [ ] `npm run check` termina con 0 errores.
- [ ] `npm run build` termina con éxito y genera `.cloudflare/output/v1/`.
- [ ] `npm run test:smoke` y `npm run test:smoke:preview` pasan sobre todas las rutas descubiertas.
- [ ] La landing no hidrata componentes: su JS inicial son dos scripts inline (`#vc-theme-boot` + reveal, < 3 KB gzip) y su único chunk diferido es `img-auto-parallax` (≤ 130 KB gzip, tras `load` + idle).
- [ ] `.cloudflare/output/v1/workers/default/assets/index.html` tiene exactamente 2 `<script>` y ningún chunk JS externo en el HTML.
- [ ] El UI Kit está `noindex` por meta, robots y sitemap.
- [ ] El dominio canónico es `https://vitalocio.com` en canonical, OG, sitemap y robots.
- [ ] El tema sigue al sistema y `.light` / `.dark` funcionan sin FOUC.
- [ ] Las superficies oscuras mantienen contraste AA en texto, bordes y foco.
- [ ] El Hero descarga solo una variante de imagen por viewport.
- [ ] La imagen LCP tiene `fetchpriority="high"` y no es lazy.
- [ ] No hay scroll horizontal a 320 px.
- [ ] Todos los enlaces resuelven; no hay `href="#"` ni rutas inexistentes.
- [ ] Las fuentes son self-hosted y no hay peticiones externas.
- [ ] `prefers-reduced-motion` desactiva el movimiento decorativo.
- [ ] Lighthouse mobile cumple los presupuestos de la sección 13.
- [ ] No hay `any`, `@ts-ignore` ni colores sueltos en componentes.
- [ ] El Header y el Footer viven en `src/components/layout/`.
- [ ] La banda Manifesto no contiene pilares, tarjetas ni iconos.
- [ ] El Header y el Footer renderizan el logotipo oficial claro/oscuro con `astro:assets`.
- [ ] Los cuatro logotipos y los dos WebP del Hero viven en `src/assets/` en kebab-case y están tipados.
- [ ] Los WebP del Hero se procesan con `astro:assets` y no se referencian desde `public/`.
- [ ] `public/favicon.svg` y `public/favicon.ico` se conservan sin cambios.
- [ ] `brand.ts` no define pilares ni el tipo `Pillar`.
- [ ] `nebulous-nova/` fue eliminado y no quedan configuraciones duplicadas.
- [ ] Los archivos `*:Zone.Identifier` fueron eliminados e ignorados.
- [ ] `public/images/` fue eliminado por completo.

### 15.5 Resultado de la ejecución (2026-11-27)

Verificaciones automáticas ejecutadas en la raíz del proyecto tras la revisión 1.3:

| Verificación | Resultado |
| --- | --- |
| `node -v` / `npm -v` | `v24.22.3` / `11.19.1` |
| `npm run check` | 0 errores, 0 warnings, 0 hints (18 archivos). |
| `npm run build` | Éxito; 2 páginas + `robots.txt` + sitemap. |
| `.cloudflare/output/v1/workers/default/assets/` con chunks JS | Landing: solo `img-auto-parallax` (diferido); islas Vue en rutas privadas. |
| `<script>` en `.cloudflare/output/v1/workers/default/assets/index.html` | Dos scripts inline: `#vc-theme-boot` (tema) + reveal/loader de `img-auto-parallax`. |
| `<script>` en `.cloudflare/output/v1/workers/default/assets/ui-kit/index.html` | Solo el selector de tema inline. |
| `.cloudflare/output/v1/workers/default/assets/ui-kit/index.html` | `noindex, nofollow`; excluido del sitemap y de `robots.txt`. |
| Sitemap | Solo `https://vitalocio.com/`. |
| Canonical / OG / Twitter | Absolutos sobre `https://vitalocio.com`; OG `1200×630`. |
| Favicons | `favicon.svg` y `favicon.ico` servidos con HTTP 200 sin cambios. |
| Hero | `<picture>` con variante mobile/desktop; LCP con `fetchpriority="high"` y sin `loading="lazy"`. |
| Pesos | HTML `/` 9.2 KB · CSS 44.9 KB sin comprimir · hero desktop 96.6 KB (1920×1080) · hero mobile 66.1 KB (960×1200) · OG 1200×630. |
| Greps de control | Hex fuera de `global.css`/`site.ts`: 0. `any`/`@ts-ignore`: 0. `client:*`: 0. Fuentes externas: 0. Sidecars: 0. `href="#"`: 0. |
| `npm run preview` | `/` y `/ui-kit` responden 200. |

Correcciones de accesibilidad aplicadas en la revisión 1.3:

| Hallazgo | Medición | Corrección |
| --- | --- | --- |
| Badge con `*-ink` sobre tinte 10% | 4.24–4.43:1 en claro; 4.13:1 en oscuro | Texto `--color-text-primary` + punto y borde de tono. |
| Borde de controles | 1.5–2.4:1 | `--color-border-strong` a navy 52% / ivory 40% (≥ 3:1). |
| Scrim del Header overlay | 2.33:1 en la zona de enlaces sobre cielo claro | 92% → 86% → 55%, extendido 2.5 rem. |
| Scrim mobile del Hero | 2.8–3.7:1 en la zona del H1 | ≥ 90% navy bajo el texto; cian 5.2:1, ivory > 9:1. |

Pendiente de revisión manual en navegador (no ejecutable en este entorno): matriz de viewports y navegadores, teclado, contraste/`forced-colors`, zoom 200 %, red lenta, presupuestos de Lighthouse mobile y ausencia de scroll horizontal a 320 px.

---

## 16. Plan de implementación

### Fase 0 — Aprobación de esta spec

- Revisar decisiones, supuestos y preguntas abiertas.
- No se toca código hasta la confirmación explícita.

### Fase 1 — Toolchain y migración

- Crear `.nvmrc`, `package.json`, `astro.config.ts`, `tsconfig.json`.
- Promover el scaffold `nebulous-nova/` a la raíz y eliminarlo después.
- Mover los cuatro logotipos a `src/assets/brand/` y los dos WebP del Hero a `src/assets/hero/`, en kebab-case.
- Instalar dependencias y generar `package-lock.json`.
- Verificar `npm run check` y `npm run build`.
- Limpiar sidecars `*:Zone.Identifier`, `public/images/` y cualquier lockfile anidado; conservar los favicons.

### Fase 2 — Tokens y tema

- Implementar `global.css`: paleta cruda, tokens, `@theme`, `@supports`, superficies, base y utilidades.
- Crear una primera versión del UI Kit para validar color y tema.
- Verificar `light-dark()`, `.light` / `.dark`, controles nativos y fallback claro.

### Fase 3 — Shell y SEO

- Implementar `BaseLayout`, `Header`, `Footer`, `BrandLogo`, `Container`.
- Implementar metadatos, canonical, OG generado con `astro:assets`, favicons y `robots.txt.ts`.
- Verificar sitemap y noindex del UI Kit.
- QA de Header overlay sobre Hero y Header solid en UI Kit.

### Fase 4 — Hero y Manifesto

- Implementar `Hero.astro` con `getImage()`, `<picture>`, scrims, copy y CTA.
- Implementar `ManifestoBand.astro` sin pilares.
- QA responsive, contraste real y LCP.
- Ajustar `object-position`, scrims y escala tipográfica.

### Fase 5 — UI Kit completo

- Catálogo de color, tipografía, espaciado, componentes, logotipos y superficies.
- Selector de tema.
- Formularios nativos accesibles.
- Notas de accesibilidad y movimiento.

### Fase 6 — QA y cierre

- Ejecutar matriz manual, greps y Lighthouse.
- Corregir deuda visual o técnica.
- Actualizar `docs/specs/` si alguna decisión cambió.
- Commit de cierre con `check` y `build` verdes.

Cada fase debe terminar con `npm run check` y `npm run build` en verde. No se acumulan fases sin validar.

---

## 17. Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
| --- | --- | --- |
| `light-dark()` no soportado en navegadores antiguos | Tema oscuro ausente | Fallback claro en `@theme` + `@supports`; política de soporte moderna documentada. |
| Interacción de `light-dark()` con Tailwind v4 | Utilidades con color incorrecto | Inspeccionar CSS generado; usar tokens no registrados; probar `bg-*`, `text-*` y opacidades. |
| Contraste del Hero sobre la imagen | Texto ilegible | Scrims medidos, QA en varios viewports y muestreo del píxel más claro. |
| Fuentes variables pesadas | LCP/CLS altos | Solo subsets latinos, `font-display: swap`, presupuesto de 120 KB y tuning si hace falta. |
| Migración de `nebulous-nova/` | Configuración duplicada o build roto | Migrar en fase 1, verificar antes de borrar y revisar `git status`. |
| Dominio provisional | Canonical/OG incorrectos | `siteConfig.url` como fuente única; checklist al cambiar de dominio. |
| UI Kit indexado | Contenido interno en buscadores | Meta noindex, robots, sitemap y ausencia de enlaces. |
| TypeScript 6 vs ecosistema | `check` roto | `@astrojs/check` soporta `^6`; no subir a TS 7; lockfile. |
| Node 24 no disponible en hosting | Build falla | Declarar versión en hosting/CI; `.nvmrc` y `engines`. |
| Header no sticky | Navegación menos accesible al hacer scroll | Aceptado en MVP; se evalúa sticky con CSS scroll-driven o JS en spec posterior. |
| CTAs sin destino real | Enlaces muertos | No publicar CTA secundario; CTA principal a `#manifiesto`; completar en spec 02. |
| Datos de contacto inventados | Riesgo de marca | `contactEmail` opcional; el Footer omite contacto hasta confirmación. |

---

## 18. Preguntas abiertas

Respuestas incorporadas el 2026-11-25:

1. **Raíz del proyecto:** confirmado. `nebulous-nova/` se promueve a la raíz y se elimina.
2. **Fuentes:** confirmado. Lora Variable + Plus Jakarta Sans Variable.
3. **Idioma/región:** `lang="es"` con `es-CO` en `siteConfig.locale` y `og:locale`.
4. **Contacto:** pendiente. No se publican correo, teléfono ni datos legales hasta confirmarlos; el Footer omite el bloque de contacto.
5. **Navegación y CTAs:** la IA inicial se limita a “Manifiesto” + “Conoce VitalOcio”.
6. **Legal:** pendiente. No se enlazan páginas de privacidad ni términos hasta que existan.
7. **Open Graph:** se genera un recorte `1200×630` con `astro:assets` desde el Hero desktop; no se usa el WebP completo 2400×1350.
8. **UI Kit:** permanece en producción con `noindex`, exclusión de sitemap y `Disallow` en `robots.txt`.
9. **Logo y favicon:** los cuatro logotipos oficiales ya están disponibles y se usan en Header/Footer. Los favicons existentes se conservan tal como están.

---

## 19. Aprobación

Al aprobar este documento se autoriza:

- La migración del scaffold y la instalación del stack D1–D2.
- La creación del sistema de tokens y tema D3.
- La creación de `/ui-kit` con noindex D4.
- El uso de los dos WebP reales del Hero procesados con `astro:assets` D5.
- La configuración del dominio provisional D6.
- El uso de los cuatro logotipos oficiales claro/oscuro D7.
- La banda Manifesto sin pilares D8.
- Header/Footer en `src/components/layout/` D9.
- Fuentes self-hosted con `@fontsource-variable` D10.
- La conservación de `public/favicon.svg` y `public/favicon.ico` sin sustituirlos.
- La omisión total de pilares en `brand.ts`.

No se autoriza todavía:

- Contenido completo de la landing ni secciones adicionales.
- Autenticación, Supabase, reservas, pagos o correo.
- Islas Vue funcionales.
- Analítica, cookies o terceros.
- Fotografías adicionales, iconografía de marca o assets distintos de los aprobados.

**Estado:** implementada; Fases 1–6 cerradas con verificaciones automáticas en verde. La matriz manual y los presupuestos de Lighthouse quedan pendientes de revisión en navegador real.

---

## 20. Referencias internas y normativas

- `AGENTS.md` — constitución del proyecto.
- `docs/specs/` — specs de producto; este documento es el `01`.
- `src/styles/global.css` — fuente de verdad de tokens.
- `src/assets/brand/` — cuatro logotipos oficiales claro/oscuro.
- `src/assets/hero/` — dos WebP del Hero procesados con `astro:assets`.
- `src/data/brand.ts` — identidad y logotipos tipados (sin pilares).
- `src/data/media.ts` — imágenes del Hero compartidas entre `Hero` y `BaseLayout`.
- `src/data/site.ts` — dominio, navegación y metadatos SEO.
- Guías modernas consultadas: `dark-mode`, `component-specific-light-dark-theme`, `color`, `optimize-image-priority`, `typography`, `visually-stable-font-fallbacks`.
- Astro 7, Tailwind CSS v4, TypeScript 6 y `@fontsource-variable` según las versiones fijadas en la sección 4.

---

*Fin de la especificación 01.*




