import { existsSync, readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import type { AstroIntegration } from 'astro';
import cloudflare from '@astrojs/cloudflare';
import sitemap from '@astrojs/sitemap';
import vue from '@astrojs/vue';
import tailwindcss from '@tailwindcss/vite';
import { siteConfig } from './src/data/site';

/**
 * El prefetch de Astro inyecta un `<script type="module">` en todas las
 * páginas, incluida la landing. La landing carga exactamente dos scripts:
 * el arranque inline del tema (`#vc-theme-boot`, bloqueante, sin `src`) y
 * el micro-script de reveal al scroll + loader diferido de
 * `img-auto-parallax` (< 3 KB gzip, verificado por `check:budgets`). Este
 * hook retira solo el chunk de prefetch y exige que los dos `<script>`
 * restantes sean esos (el reveal contiene `IntersectionObserver` y su
 * `import()` diferido exclusivo es `img-auto-parallax`). Un tercer script o
 * un chunk diferido ajeno rompen el build. Los enlaces de `/admin`
 * conservan `data-astro-prefetch`, así que la precarga sigue activa en el
 * panel.
 */
function landingRevealGuard(): AstroIntegration {
  /** Cierre de imports estáticos de un chunk (los `import()` dinámicos no). */
  const staticClosure = (entry: string, clientRoot: string): Set<string> => {
    const seen = new Set<string>();
    const queue = [entry];
    while (queue.length > 0) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      let code: string;
      try {
        code = readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      const specs = [
        ...code.matchAll(/from\s*[`"']([^`"']+)[`"']/g),
        ...code.matchAll(/import\s*[`"']([^`"']+)[`"']/g),
      ]
        .map((m) => m[1])
        .filter((spec): spec is string => spec !== undefined);
      for (const spec of specs) {
        if (spec.startsWith('/')) {
          queue.push(join(clientRoot, spec.slice(1)));
        } else if (spec.startsWith('.')) {
          queue.push(resolve(dirname(file), spec));
        }
      }
    }
    return seen;
  };

  return {
    name: 'vitalocio-landing-reveal-guard',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const candidates = [new URL('index.html', dir), new URL('client/index.html', dir)];

        for (const candidate of candidates) {
          let html: string;
          try {
            html = await readFile(fileURLToPath(candidate), 'utf8');
          } catch {
            continue;
          }

          const stripped = html.replace(
            /<script type="module" src="\/_astro\/page\.[^"]+\.js"><\/script>/g,
            '',
          );
          if (stripped !== html) {
            await writeFile(fileURLToPath(candidate), stripped);
          }

          const scripts = [...stripped.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
          if (scripts.length !== 2) {
            throw new Error(
              `La landing tiene ${scripts.length} <script>: se permiten exactamente el arranque de tema (#vc-theme-boot) y el reveal + loader diferido.`,
            );
          }

          const clientRoot = fileURLToPath(new URL('.', candidate));
          let bootScripts = 0;
          for (const [, attrs = '', inline = ''] of scripts) {
            const src = /src="([^"]+)"/.exec(attrs)?.[1];
            const isBoot = /\bid="vc-theme-boot"/.test(attrs);
            if (isBoot) {
              bootScripts += 1;
              if (src) {
                throw new Error(
                  'El script #vc-theme-boot de la landing debe ser inline (sin src).',
                );
              }
              if (/\bimport\s*\(/.test(inline)) {
                throw new Error('El script #vc-theme-boot no puede cargar chunks diferidos.');
              }
              continue;
            }

            let source: string;
            let sourceFile: string;
            if (src) {
              const file = new URL(src.replace(/^\//, ''), candidate);
              if (!existsSync(fileURLToPath(file))) {
                throw new Error(`Script de la landing no encontrado en dist: ${src}`);
              }
              sourceFile = fileURLToPath(file);
              source = readFileSync(sourceFile, 'utf8');
            } else {
              sourceFile = fileURLToPath(candidate);
              source = inline;
            }
            if (!source.includes('IntersectionObserver')) {
              throw new Error(
                'El script de reveal de la landing debe incluir IntersectionObserver.',
              );
            }

            // Único JS diferido permitido: los `import()` dinámicos de este
            // script deben ser el chunk de img-auto-parallax.
            const dynamic = [...source.matchAll(/import\(\s*[`"']([^`"']+)[`"']\s*\)/g)]
              .map((m) => m[1])
              .filter((spec): spec is string => spec !== undefined);
            if (dynamic.length === 0) {
              throw new Error(
                'El script de la landing debe diferir img-auto-parallax con un import() dinámico.',
              );
            }
            for (const spec of dynamic) {
              const target = spec.startsWith('/')
                ? join(clientRoot, spec.slice(1))
                : resolve(dirname(sourceFile), spec);
              if (!existsSync(target)) {
                throw new Error(`Chunk diferido de la landing no encontrado en dist: ${spec}`);
              }
              const closure = staticClosure(target, clientRoot);
              const ownsComponent = [...closure].some((file) =>
                readFileSync(file, 'utf8').includes('img-auto-parallax'),
              );
              if (!ownsComponent) {
                throw new Error(
                  `Chunk diferido ajeno a img-auto-parallax en la landing: ${spec}`,
                );
              }
            }
          }
          if (bootScripts !== 1) {
            throw new Error(
              'La landing debe incluir exactamente un script inline #vc-theme-boot.',
            );
          }

          logger.info(
            'Landing verificada: 2 <script> (#vc-theme-boot + reveal/loader; chunk diferido = img-auto-parallax; prefetch retirado).',
          );
          return;
        }

        throw new Error('No se encontró index.html para verificar los scripts de la landing.');
      },
    },
  };
}

const IMG_AUTO_PARALLAX_CDN = 'https://cdn.jsdelivr.net/npm/img-auto-parallax@0.3.3/models/';
const ONNX_RUNTIME_CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';

/**
 * Cloudflare Workers Static Assets rechaza archivos de más de 25 MiB por
 * asset. `img-auto-parallax` referencia por `new URL(..., import.meta.url)` el
 * modelo ONNX (~19 MB), el modelo opcional FastDepth (~5 MB) y el wasm de
 * ONNX Runtime (~28 MB), que Vite copiaría a `assets/_astro/`. Se reescriben a
 * URLs externas versionadas (CDN de jsDelivr) antes de que Vite analice los
 * assets; el runtime se configura con el mismo `wasmPaths` en la landing.
 */
function externalParallaxAssets() {
  return {
    name: 'vitalocio-external-parallax-assets',
    enforce: 'pre' as const,
    transform(code: string) {
      let next = code;
      next = next.replace(
        /new URL\(\s*(["'])\.\.\/models\/depth-anything-v2-small-q4f16\.onnx\1\s*,\s*import\.meta\.url\s*\)/g,
        JSON.stringify(`${IMG_AUTO_PARALLAX_CDN}depth-anything-v2-small-q4f16.onnx`),
      );
      next = next.replace(
        /new URL\(\s*(["'])\.\.\/models\/fastdepth-320x256\.onnx\1\s*,\s*import\.meta\.url\s*\)/g,
        JSON.stringify(`${IMG_AUTO_PARALLAX_CDN}fastdepth-320x256.onnx`),
      );
      next = next.replace(
        /new URL\(\s*(["'])ort-wasm-simd-threaded\.asyncify\.wasm\1\s*,\s*import\.meta\.url\s*\)\.href/g,
        `new URL(${JSON.stringify(`${ONNX_RUNTIME_CDN}ort-wasm-simd-threaded.asyncify.wasm`)}).href`,
      );
      if (next !== code) return { code: next, map: null };
      return null;
    },
  };
}

export default defineConfig({
  site: siteConfig.url,
  output: 'static',
  trailingSlash: 'never',
  // SSR bajo demanda: la landing sigue prerenderizada y cada ruta privada
  // declara `export const prerender = false` (spec 02 §10.3).
  adapter: cloudflare({
    // Optimización de imágenes en build con Sharp y entrega estática desde
    // ASSETS: no requiere el binding IMAGES de Cloudflare en runtime.
    imageService: 'compile',
  }),
  // La app usa cookies Supabase propias, no Astro Sessions: evitar el binding
  // KV `SESSION` innecesario en Workers.
  session: false,
  integrations: [
    sitemap({
      // Excluye rutas privadas y utilitarias del sitemap.
      filter: (page) =>
        !page.includes('/ui-kit') &&
        !page.includes('/acceso') &&
        !page.includes('/403') &&
        !page.includes('/auth') &&
        !page.includes('/admin') &&
        !page.includes('/api/'),
    }),
    vue(),
    landingRevealGuard(),
  ],
  // Protege los POST de endpoints SSR contra CSRF validando el Origin.
  security: { checkOrigin: true },
  // Precarga en hover de las vistas del panel (`data-astro-prefetch` en el
  // menú lateral). `prefetchAll` queda en false: la landing no precarga nada.
  prefetch: { defaultStrategy: 'hover' },
  vite: {
    plugins: [externalParallaxAssets(), tailwindcss()],
  },
});
