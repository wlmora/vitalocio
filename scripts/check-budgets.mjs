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
 * `/` se verifica aparte por el invariante Zero-JS: 0 etiquetas `<script>`
 * en el HTML prerenderizado.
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

/** Presupuestos por ruta (spec 03 §17.1). `scripts` cuenta etiquetas `<script>`. */
const ROUTES = [
  { route: '/', scripts: 0 },
  { route: '/acceso', gzipKb: 120 },
  { route: '/mi-espacio', gzipKb: 120 },
  { route: '/mi-espacio/salud', gzipKb: 180 },
  { route: '/mi-espacio/espacios', gzipKb: 180 },
  { route: '/mi-espacio/solicitudes', gzipKb: 150 },
  { route: '/admin/solicitudes', gzipKb: 180 },
];

/** Marcadores prohibidos en el JS/CSS del cliente (§17.3, §17.4). */
const FORBIDDEN = ['@supabase/supabase-js', 'SUPABASE_SERVICE_ROLE_KEY', '"zod"'];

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
    for (const match of source.matchAll(/(?:from|import|export)\s*["'](\.[^"']+\.js)["']/g)) {
      stack.push(resolve(base, match[1]));
    }
    for (const match of source.matchAll(/import\(\s*["'](\.[^"']+\.js)["']\s*\)/g)) {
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

/* --------------------------------- Reporte ------------------------------- */

let failures = 0;

console.log('Presupuestos de bundle (gzip, JS + CSS por ruta):\n');

for (const budget of ROUTES) {
  if (budget.scripts !== undefined) {
    const html = readFileSync(LANDING_HTML, 'utf8');
    const scripts = (html.match(/<script\b/g) ?? []).length;
    const ok = scripts === budget.scripts;
    if (!ok) failures += 1;
    console.log(
      '  ' + (ok ? 'OK   ' : 'FALLA ') + budget.route.padEnd(24) +
        scripts + ' <script> en el HTML (presupuesto ' + budget.scripts + ')',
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
