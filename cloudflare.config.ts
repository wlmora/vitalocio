/**
 * Configuración del Worker de Cloudflare (formato `cloudflare.config.ts`,
 * requerido por `@cloudflare/vite-plugin` v2 / `@astrojs/cloudflare` v15).
 *
 * `wrangler.jsonc` mantiene los metadatos equivalentes para la CLI de
 * Wrangler; esta es la fuente que consume el plugin de Vite en dev/build.
 *
 * Las variables se declaran como bindings `secret` para que en local/CI se
 * inyecten desde `.dev.vars` o el entorno del proceso, y en producción se
 * gestionen con `wrangler secret put` (nunca en git ni en el bundle cliente).
 */
export default {
  worker: {
    name: 'vitalocio',
    compatibilityDate: '2026-12-16',
    compatibilityFlags: ['nodejs_compat'],
    // Astro usa `trailingSlash: 'never'`: `/ui-kit` debe servirse desde
    // `ui-kit/index.html` sin redirigir a `/ui-kit/`.
    assets: {
      htmlHandling: 'drop-trailing-slash' as const,
    },
    env: {
      SUPABASE_URL: { type: 'secret' as const },
      SUPABASE_ANON_KEY: { type: 'secret' as const },
      APP_URL: { type: 'secret' as const },
      NODE_ENV: { type: 'secret' as const },
      PROFILE_COOKIE_SECRET: { type: 'secret' as const },
    },
  },
};
