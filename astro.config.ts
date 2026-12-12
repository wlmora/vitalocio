import { existsSync, readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import type { AstroIntegration } from 'astro';
import sitemap from '@astrojs/sitemap';
import vue from '@astrojs/vue';
import node from '@astrojs/node';
import tailwindcss from '@tailwindcss/vite';
import { siteConfig } from './src/data/site';

/**
 * El prefetch de Astro inyecta un `<script type="module">` en todas las
 * páginas, incluida la landing. La landing carga un único micro-script: el
 * reveal al scroll + el loader diferido de `img-auto-parallax` (< 3 KB gzip,
 * verificado por `check:budgets`). Este hook retira solo el chunk de prefetch
 * y exige que el único `<script>` restante sea ese reveal (su fuente
 * contiene `IntersectionObserver`). Además valida el único JS diferido que la
 * landing se permite: todo `import()` de ese script debe resolver a un chunk
 * cuyo cierre de imports estáticos contenga el WebComponent
 * `img-auto-parallax`; un chunk ajeno rompe el build. Los enlaces de
 * `/admin` conservan `data-astro-prefetch`, así que la precarga sigue activa
 * en el panel.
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
          if (scripts.length > 1) {
            throw new Error(
              `La landing tiene ${scripts.length} <script>: se permite solo el reveal + loader diferido.`,
            );
          }

          const clientRoot = fileURLToPath(new URL('.', candidate));
          for (const [, attrs = '', inline = ''] of scripts) {
            const src = /src="([^"]+)"/.exec(attrs)?.[1];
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
                'El único script permitido en la landing es el reveal al scroll (IntersectionObserver).',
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

          logger.info(
            'Landing verificada: 1 <script> (reveal + loader; chunk diferido = img-auto-parallax; prefetch retirado).',
          );
          return;
        }

        throw new Error('No se encontró index.html para verificar los scripts de la landing.');
      },
    },
  };
}

export default defineConfig({
  site: siteConfig.url,
  output: 'static',
  trailingSlash: 'never',
  // SSR bajo demanda: la landing sigue prerenderizada y cada ruta privada
  // declara `export const prerender = false` (spec 02 §10.3).
  adapter: node({ mode: 'standalone' }),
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
    plugins: [tailwindcss()],
  },
});
