#!/usr/bin/env node
/**
 * Auditoría de presupuestos de bundle (spec 03 §17.1) + greps de seguridad
 * sobre el bundle cliente (spec 03 §17.3, §17.4).
 *
 * Uso: `npm run build && npm run check:budgets`
 *
 * Cómo mide una ruta (JS + CSS que el navegador paga al abrirla):
 *
 * 1. Lee el manifiesto serializado de `dist/server/entry.mjs` y saca, por
 *    ruta, sus `scripts` y `styles` (externos + inline): ahí viven el script
 *    de página, el CSS global y el CSS de las islas.
 * 2. Resuelve el chunk de servidor de la ruta (`entryModules`) y de él lee
 *    los `client:component-path` (las islas). Cada isla se mapea a su chunk
 *    cliente con `entryModules` y se sigue su cierre de imports relativos
 *    (incluidos imports dinámicos de diálogos) más el renderer de Vue.
 * 3. Suma el gzip de todo y lo compara con el presupuesto.
 *
 * `/` se verifica aparte con su presupuesto propio de landing: exactamente
 * 2 `<script>` (arranque inline del tema + reveal/loader diferido de
 * img-auto-parallax, < 3 KB gzip combinados), carga total inicial JS +
 * CSS <= 18 KB gzip, y el cierre de chunks que el script de reveal importa en
 * diferido (el WebComponent tras idle) < 130 KB gzip, para que siga cargando
 * instantáneamente.
 *
 * Sale con código 1 si cualquier verificación falla.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const CLIENT_DIST = join(ROOT, 'dist/client');
const ENTRY = join(ROOT, 'dist/server/entry.mjs');
const LANDING_HTML = join(CLIENT_DIST, 'index.html');

if (!existsSync(ENTRY) || !existsSync(LANDING_HTML)) {
  console.error('No hay build completo. Ejecuta `npm run build` antes de `npm run check:budgets`.');
  process.exit(1);
}

/** Presupuestos por ruta (spec 03 §17.1). `scripts` cuenta etiquetas `<script>`;
 *  en `/` también se mide el payload en gzip (renovación visual de la landing). */
const ROUTES = [
  // `gzipKb: 18` (JS + CSS inicial): el arranque de tema + reveal + loader
  // diferido del parallax cuestan ~1.9 KB gzip y el CSS de la landing ~15 KB.
  // El chunk pesado va aparte en `deferredGzipKb`.
  { route: '/', scripts: 2, gzipKb: 18, scriptGzipKb: 3, deferredGzipKb: 130 },
  { route: '/acceso', gzipKb: 120 },
  { route: '/mi-espacio', gzipKb: 120 },
  { route: '/mi-espacio/salud', gzipKb: 180 },
  { route: '/mi-espacio/espacios', gzipKb: 180 },
  { route: '/mi-espacio/solicitudes', gzipKb: 150 },
  { route: '/mi-espacio/empresa', gzipKb: 180 },
  { route: '/admin', gzipKb: 180 },
  { route: '/admin/agenda', gzipKb: 180 },
  { route: '/admin/campanas', gzipKb: 180 },
  { route: '/admin/espacios', gzipKb: 180 },
  { route: '/admin/planes', gzipKb: 180 },
  { route: '/admin/portafolio', gzipKb: 180 },
  { route: '/admin/solicitudes', gzipKb: 180 },
  { route: '/admin/usuarios', gzipKb: 180 },
  { route: '/admin/usuarios/[id]', gzipKb: 180 },
];

/** Marcadores prohibidos en el JS/CSS del cliente (§17.3, §17.4). */
const FORBIDDEN = [
  '@supabase/supabase-js',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_URL',
  'service_role',
  '"zod"',
  'zod/v4',
];

/* --------------------------- Manifiesto de build ------------------------- */

const entryText = readFileSync(ENTRY, 'utf8');

/** Extrae el objeto literal balanceado que empieza en `idx`. */
function literalAt(idx) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let j = idx; j < entryText.length; j += 1) {
    const char = entryText[j];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return entryText.slice(idx, j + 1);
    }
  }
  return null;
}

/** Entradas `{file, links, scripts, styles, routeData}` del manifiesto. */
const routeEntries = [];
{
  const key = '{"file":';
  let idx = -1;
  while ((idx = entryText.indexOf(key, idx + 1)) >= 0) {
    const raw = literalAt(idx);
    if (raw === null) continue;
    try {
      routeEntries.push(JSON.parse(raw));
    } catch {
      // Fragmento que no es una entrada de ruta: se ignora.
    }
  }
}

/** `entryModules`: modulo (ruta fuente) -> chunk construido, relativo a dist/client. */
const entryModulesIdx = entryText.indexOf('"entryModules":');
const entryModules =
  entryModulesIdx >= 0 ? JSON.parse(literalAt(entryText.indexOf('{', entryModulesIdx))) : {};

/* --------------------------------- Medición ------------------------------ */

const gzipCache = new Map();

function gzipSize(buffer) {
  const key = buffer.length + ':' + buffer.subarray(0, 64).toString('hex');
  let size = gzipCache.get(key);
  if (size === undefined) {
    size = gzipSync(buffer).length;
    gzipCache.set(key, size);
  }
  return size;
}

function clientFile(manifestPath) {
  return join(CLIENT_DIST, manifestPath.replace(/^\//, ''));
}

/** Cierre de imports relativos de un chunk cliente (estaticos y dinamicos). */
function importClosure(startFile) {
  const seen = new Set();
  const stack = [startFile];
  while (stack.length > 0) {
    const current = stack.pop();
    if (seen.has(current) || !existsSync(current)) continue;
    seen.add(current);
    const source = readFileSync(current, 'utf8');
    const base = join(current, '..');
    for (const match of source.matchAll(/(?:from|import|export)\s*[`"'](\.[^`"']+\.js)[`"']/g)) {
      stack.push(resolve(base, match[1]));
    }
    for (const match of source.matchAll(/import\(\s*[`"'](\.[^`"']+\.js)[`"']\s*\)/g)) {
      stack.push(resolve(base, match[1]));
    }
  }
  return [...seen];
}

/** Islas de una ruta: chunks construidos a partir del chunk de servidor. */
function islandFiles(entry) {
  const component = entry.routeData?.component;
  if (!component) return [];
  const suffix = component.endsWith('.ts') ? '@_@ts' : '@_@astro';
  const source = component.replace(/\.(astro|ts)$/, '');
  const pageModule = entryModules['\u0000virtual:astro:page:' + source + suffix];
  if (!pageModule) return [];

  const chunkPath = join(ROOT, 'dist/server', pageModule);
  if (!existsSync(chunkPath)) return [];

  const chunk = readFileSync(chunkPath, 'utf8');
  const islands = [];
  for (const match of chunk.matchAll(/client:component-path":\s*"([^"]+)"/g)) {
    const built = entryModules[match[1]];
    if (built) islands.push(clientFile(built));
  }
  return islands;
}

/** JS + CSS que paga la ruta: scripts/styles del manifiesto + islas. */
function measureRoute(entry) {
  const bytes = { js: 0, css: 0, islands: 0 };

  for (const script of entry.scripts ?? []) {
    if (script.type === 'external') {
      const file = clientFile(script.value);
      if (existsSync(file)) bytes.js += gzipSize(readFileSync(file));
    } else if (script.type === 'inline') {
      bytes.js += gzipSize(Buffer.from(script.content));
    }
  }

  for (const style of entry.styles ?? []) {
    if (style.type === 'external') {
      const file = clientFile(style.src);
      if (existsSync(file)) bytes.css += gzipSize(readFileSync(file));
    } else if (style.type === 'inline') {
      bytes.css += gzipSize(Buffer.from(style.content));
    }
  }

  const islands = islandFiles(entry);
  const files = new Set();
  for (const island of islands) {
    for (const file of importClosure(island)) files.add(file);
  }
  if (islands.length > 0) {
    const renderer = entryModules['@astrojs/vue/client.js'];
    if (renderer) files.add(clientFile(renderer));
  }
  for (const file of files) bytes.islands += gzipSize(readFileSync(file));

  return {
    total: bytes.js + bytes.css + bytes.islands,
    bytes,
    islandCount: islands.length,
    chunkCount: files.size,
  };
}

function kb(bytes) {
  return (bytes / 1024).toFixed(1) + ' KB';
}

/**
 * JS + CSS que paga la landing (`/`): etiquetas `<script>`, hojas de estilo
 * externas y bloques `<style>` inline, todo medido en gzip.
 */
function measureLanding(html) {
  let js = 0;
  let css = 0;

  for (const [, attrs, inline] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const src = /src="([^"]+)"/.exec(attrs)?.[1];
    if (src) {
      const file = clientFile(src);
      if (existsSync(file)) js += gzipSize(readFileSync(file));
    } else if (inline) {
      js += gzipSize(Buffer.from(inline));
    }
  }

  for (const [tag] of html.matchAll(/<link\b[^>]*>/g)) {
    if (!/rel="stylesheet"/.test(tag)) continue;
    const href = /href="([^"]+)"/.exec(tag)?.[1];
    if (!href) continue;
    const file = clientFile(href);
    if (existsSync(file)) css += gzipSize(readFileSync(file));
  }

  for (const [, inline] of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)) {
    css += gzipSize(Buffer.from(inline));
  }

  return { js, css, total: js + css };
}

/**
 * JS diferido de la landing: los `import()` dinámicos de sus `<script>` y el
 * cierre de imports de cada chunk alcanzado (el WebComponent
 * img-auto-parallax y sus dependencias). No entra en el payload inicial —
 * se carga tras `load` + idle — pero se presupuesta aparte (`deferredGzipKb`).
 */
function measureLandingDeferred(html) {
  const targets = new Set();

  for (const [, attrs, inline] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const src = /src="([^"]+)"/.exec(attrs)?.[1];
    const scriptFile = src ? clientFile(src) : join(CLIENT_DIST, 'index.html');
    let code = inline ?? '';
    if (src && existsSync(scriptFile)) code = readFileSync(scriptFile, 'utf8');

    for (const match of code.matchAll(/import\(\s*[`"']([^`"']+)[`"']\s*\)/g)) {
      const spec = match[1];
      if (!spec) continue;
      const target = spec.startsWith('/')
        ? clientFile(spec)
        : spec.startsWith('.')
          ? resolve(join(scriptFile, '..'), spec)
          : null;
      if (target) targets.add(target);
    }
  }

  const files = new Set();
  for (const target of targets) {
    for (const file of importClosure(target)) files.add(file);
  }

  let bytes = 0;
  for (const file of files) bytes += gzipSize(readFileSync(file));
  return { bytes, chunkCount: files.size };
}

/* --------------------------------- Reporte ------------------------------- */

let failures = 0;

console.log('Presupuestos de bundle (gzip, JS + CSS por ruta):\n');

for (const budget of ROUTES) {
  if (budget.scripts !== undefined) {
    const html = readFileSync(LANDING_HTML, 'utf8');
    const scripts = (html.match(/<script\b/g) ?? []).length;
    const countOk = scripts === budget.scripts;
    if (!countOk) failures += 1;

    const parts = [scripts + ' <script> (presupuesto ' + budget.scripts + ')'];
    let payloadOk = true;

    if (budget.gzipKb !== undefined) {
      const { js, css, total } = measureLanding(html);
      const scriptOk = js <= (budget.scriptGzipKb ?? Infinity) * 1024;
      const totalOk = total <= budget.gzipKb * 1024;
      payloadOk = scriptOk && totalOk;
      if (!payloadOk) failures += 1;
      parts.push(
        'script ' + kb(js) + ' <= ' + budget.scriptGzipKb + ' KB',
        'css ' + kb(css),
        'js+css ' + kb(total) + ' <= ' + budget.gzipKb + ' KB',
      );
    }

    if (budget.deferredGzipKb !== undefined) {
      const { bytes, chunkCount } = measureLandingDeferred(html);
      const deferredOk = bytes <= budget.deferredGzipKb * 1024;
      if (!deferredOk) failures += 1;
      payloadOk = payloadOk && deferredOk;
      parts.push(
        'diferido ' + kb(bytes) + ' <= ' + budget.deferredGzipKb + ' KB (' + chunkCount + ' chunks)',
      );
    }

    const ok = countOk && payloadOk;
    console.log(
      '  ' + (ok ? 'OK   ' : 'FALLA ') + budget.route.padEnd(24) + parts.join(' · '),
    );
    continue;
  }

  const entry = routeEntries.find((candidate) => candidate.routeData?.route === budget.route);
  if (!entry) {
    failures += 1;
    console.log('  FALLA ' + budget.route.padEnd(24) + ' ruta ausente del manifiesto de build');
    continue;
  }

  const { total, bytes, islandCount, chunkCount } = measureRoute(entry);
  const ok = total <= budget.gzipKb * 1024;
  if (!ok) failures += 1;
  const parts = [
    'script ' + kb(bytes.js),
    'css ' + kb(bytes.css),
    'islas ' + kb(bytes.islands) + ' (' + islandCount + ' isla(s), ' + chunkCount + ' chunks)',
  ];
  console.log(
    '  ' + (ok ? 'OK   ' : 'FALLA ') + budget.route.padEnd(24) +
      kb(total) + ' gzip <= ' + budget.gzipKb + ' KB · ' + parts.join(' · '),
  );
}

console.log('\nGreps de seguridad del bundle cliente (§17.3, §17.4):');

const clientFiles = [];
(function walk(dir) {
  if (!existsSync(dir)) return;
  for (const dirent of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, dirent.name);
    if (dirent.isDirectory()) walk(full);
    else if (/\.(js|css)$/.test(dirent.name)) clientFiles.push(full);
  }
})(CLIENT_DIST);

for (const marker of FORBIDDEN) {
  const hits = clientFiles.filter((file) => readFileSync(file, 'utf8').includes(marker));
  if (hits.length > 0) {
    failures += 1;
    console.log('  FALLA «' + marker + '» presente en ' + hits.length + ' archivo(s) del cliente');
  } else {
    console.log('  OK   «' + marker + '» ausente del cliente (' + clientFiles.length + ' archivos revisados)');
  }
}

if (failures > 0) {
  console.error('\n' + failures + ' verificación(es) fallida(s).');
  process.exit(1);
}
console.log('\nTodas las rutas cumplen sus presupuestos.');
