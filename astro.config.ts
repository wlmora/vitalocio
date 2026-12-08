import { readFile, writeFile } from 'node:fs/promises';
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
 * páginas, incluida la landing. Como `/` es Zero-JS por invariante, este
 * hook retira solo ese chunk de `index.html` después del build y falla si
 * quedara cualquier otro `<script>`. Los enlaces de `/admin` conservan
 * `data-astro-prefetch`, así que la precarga sigue activa en el panel.
 */
function zeroJsLanding(): AstroIntegration {
  return {
    name: 'vitalocio-zero-js-landing',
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
          if (/<script\b/i.test(stripped)) {
            throw new Error(
              'La landing quedó con <script>: revisa el prefetch y el invariante Zero-JS.',
            );
          }
          logger.info('Landing verificada con 0 <script> (prefetch del panel intacto).');
          return;
        }

        throw new Error('No se encontró index.html para verificar el invariante Zero-JS.');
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
    zeroJsLanding(),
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
