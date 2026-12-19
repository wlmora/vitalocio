/**
 * Fuente única de rutas de la salida de `@astrojs/cloudflare` v15
 * (`.cloudflare/output/v1/`). El build ya no genera `dist/client` ni
 * `dist/server`: los assets estáticos viven en
 * `.cloudflare/output/v1/workers/default/assets` y el Worker/SSR en
 * `.cloudflare/output/v1/workers/default/bundle`.
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const CLOUDFLARE_OUTPUT = join(ROOT, '.cloudflare', 'output', 'v1');
export const CLOUDFLARE_CONFIG = join(CLOUDFLARE_OUTPUT, 'config.json');
export const WORKER_OUTPUT = join(CLOUDFLARE_OUTPUT, 'workers', 'default');
export const CLIENT_DIST = join(WORKER_OUTPUT, 'assets');
export const WORKER_BUNDLE = join(WORKER_OUTPUT, 'bundle');
export const SERVER_ENTRY = join(WORKER_BUNDLE, 'entry.mjs');
export const LANDING_HTML = join(CLIENT_DIST, 'index.html');

/** Verifica que exista un build completo de Cloudflare Workers + Assets. */
export function hasCloudflareBuild() {
  return existsSync(CLOUDFLARE_CONFIG) && existsSync(SERVER_ENTRY) && existsSync(LANDING_HTML);
}

/**
 * Falla con un mensaje claro si no hay build de Cloudflare listo para medir
 * o servir en preview.
 */
export function requireCloudflareBuild(command) {
  if (!hasCloudflareBuild()) {
    throw new Error(
      `No hay build de Cloudflare Workers completo en .cloudflare/output/v1/workers/default ` +
        `(se esperaba assets/index.html, bundle/entry.mjs y config.json). ` +
        `Ejecuta \`npm run build\` antes de \`${command}\`.`,
    );
  }
  return { CLIENT_DIST, WORKER_BUNDLE, SERVER_ENTRY, LANDING_HTML };
}

/** Resuelve un path del manifiesto cliente (p. ej. `/_astro/foo.js`). */
export function clientFile(manifestPath) {
  return join(CLIENT_DIST, String(manifestPath).replace(/^\//, ''));
}

/** Resuelve un chunk del bundle Worker/SSR relativo a `bundle/`. */
export function serverFile(modulePath) {
  return join(WORKER_BUNDLE, String(modulePath).replace(/^\//, ''));
}
