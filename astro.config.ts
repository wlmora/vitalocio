import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import vue from '@astrojs/vue';
import node from '@astrojs/node';
import tailwindcss from '@tailwindcss/vite';
import { siteConfig } from './src/data/site';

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
  ],
  // Protege los POST de endpoints SSR contra CSRF validando el Origin.
  security: { checkOrigin: true },
  vite: {
    plugins: [tailwindcss()],
  },
});
