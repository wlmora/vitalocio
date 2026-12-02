import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { siteConfig } from './src/data/site';

// Vue está instalado y tipado, pero la integración no se registra hasta que
// exista la primera isla real. Astro incluye el entrypoint cliente de cada
// renderer en el bundle aunque no haya islas; registrarlo ahora emitiría un
// chunk de Vue (~74 KB) sin uso. Al añadir una isla, restaurar:
//   import vue from '@astrojs/vue';
//   integrations: [vue(), sitemap(...)]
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
