#!/usr/bin/env node
/**
 * Smoke HTTP de rutas (T-002, enmienda de verificación 2026-12-16).
 *
 * Arranca un servidor propio en un puerto libre —nunca reutiliza un `astro dev`
 * viejo— y solicita todas las páginas de `src/pages/**`:
 *
 * - `dev` (por defecto): transformación real de Vite + Astro en desarrollo.
 * - `preview`: build de producción de Cloudflare Workers + Assets
 *   (`.cloudflare/output/v1/`, requiere `npm run build`).
 *
 * Falla ante cualquier 5xx, error de resolución de módulos en HTML/logs,
 * página pública que no responda 200 (salvo `/403` = 403), ruta privada que
 * no redirija a `/acceso` sin sesión, ausencia del arranque de tema en las
 * páginas que lo muestran o fallo de la guardia CSRF de `POST /api/auth/signout`.
 * Sin dependencias externas.
 */

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, relative, resolve, sep } from 'node:path';
import { requireCloudflareBuild } from './lib/build-output.mjs';

const ROOT = process.cwd();
const MODE = process.argv.includes('preview') ? 'preview' : 'dev';
const ASTRO_BIN = resolve(ROOT, 'node_modules', '.bin', 'astro');
const PAGES_DIR = resolve(ROOT, 'src', 'pages');
const UUID_PLACEHOLDER = '00000000-0000-0000-0000-000000000000';
const APP_URL = (process.env.APP_URL ?? 'http://localhost:4321').replace(/\/+$/, '');

const ERROR_PATTERNS = [
  /Failed to load url/i,
  /FailedToLoadModuleSSR/i,
  /ViteErrorOverlay/i,
  /Pre-transform error/i,
  /Internal server error/i,
  /Cannot find module/i,
  /Could not resolve/i,
];

const HTML_ERROR_PATTERNS = [
  /FailedToLoadModuleSSR/i,
  /Failed to load url/i,
  /ViteErrorOverlay/i,
  /Internal server error/i,
];

const THEME_BOOT_PATTERN =
  /<head[^>]*>\s*(?:<!--[\s\S]*?-->\s*)*<script[^>]*id=["']vc-theme-boot["']/i;

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function findFreePort() {
  return new Promise((resolvePromise, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolvePromise(port));
    });
  });
}

function pageRoute(filePath) {
  const rel = relative(PAGES_DIR, filePath).split(sep).join('/');
  const withoutExt = rel.replace(/\.astro$/, '').replace(/\/index$/, '');
  const route = withoutExt === 'index' ? '/' : `/${withoutExt}`;
  return route
    .split('/')
    .map((segment) => (segment.startsWith('[') ? UUID_PLACEHOLDER : segment))
    .join('/');
}

function discoverRoutes() {
  const routes = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry.endsWith('.astro')) routes.push(pageRoute(full));
    }
  };
  walk(PAGES_DIR);
  return [...new Set(routes)].sort((a, b) => a.localeCompare(b, 'es'));
}

function isPrivateRoute(route) {
  return route === '/admin' || route.startsWith('/admin/') || route === '/mi-espacio' || route.startsWith('/mi-espacio/');
}

function attachLogs(child) {
  let logs = '';
  const append = (chunk) => {
    logs += chunk.toString();
    if (logs.length > 40_000) logs = logs.slice(-40_000);
  };
  child.stdout?.on('data', append);
  child.stderr?.on('data', append);
  return () => logs;
}

async function waitForServer(baseUrl, child, getLogs, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`El servidor ${MODE} terminó antes de estar listo (código ${child.exitCode}).\n${getLogs().slice(-2000)}`);
    }
    try {
      const response = await fetch(`${baseUrl}/acceso`, {
        redirect: 'manual',
        signal: AbortSignal.timeout(5_000),
      });
      if (response.status < 500) return;
    } catch {
      // Aún arrancando.
    }
    await sleep(300);
  }
  throw new Error(`Timeout esperando al servidor ${MODE}. Logs:\n${getLogs().slice(-2000)}`);
}

async function stopServer(child) {
  if (child.exitCode !== null) return;
  child.kill('SIGTERM');
  const exited = once(child, 'exit');
  const timeout = sleep(5_000).then(() => 'timeout');
  if ((await Promise.race([exited, timeout])) === 'timeout' && child.exitCode === null) {
    child.kill('SIGKILL');
    await once(child, 'exit').catch(() => {});
  }
}

function describeError(error) {
  if (error instanceof Error) return error.message;
  return String(error);
}

async function probeRoute(baseUrl, route) {
  const failures = [];
  let status = 0;
  let location = '';
  let body = '';

  try {
    const response = await fetch(`${baseUrl}${route}`, {
      redirect: 'manual',
      headers: { accept: 'text/html' },
      signal: AbortSignal.timeout(15_000),
    });
    status = response.status;
    location = response.headers.get('location') ?? '';
    body = await response.text();
  } catch (error) {
    failures.push(`fetch falló: ${describeError(error)}`);
    return { route, status, failures };
  }

  if (status >= 500) failures.push(`devolvió ${status} (5xx)`);

  for (const pattern of HTML_ERROR_PATTERNS) {
    if (pattern.test(body)) {
      failures.push(`HTML contiene error de Vite/Astro (${pattern})`);
      break;
    }
  }

  if (isPrivateRoute(route)) {
    if (status < 300 || status >= 400) {
      failures.push(`sin sesión debería redirigir a /acceso, no ${status}`);
    } else {
      let target = '';
      try {
        target = new URL(location, baseUrl).pathname;
      } catch {
        failures.push(`Location inválida: "${location}"`);
      }
      if (target && target !== '/acceso') {
        failures.push(`redirige a ${target} en lugar de /acceso`);
      }
    }
    return { route, status, failures };
  }

  const expected = route === '/403' ? 403 : 200;
  if (status !== expected) failures.push(`se esperaba ${expected}, recibió ${status}`);

  const requiresTheme = ['/', '/acceso', '/403', '/ui-kit'].includes(route);
  if (requiresTheme) {
    if (!THEME_BOOT_PATTERN.test(body)) {
      failures.push('falta #vc-theme-boot como primer script de <head>');
    }
    if (['/', '/acceso', '/403'].includes(route) && !/data-theme-toggle/.test(body)) {
      failures.push('falta el botón de tema (data-theme-toggle)');
    }
  }

  return { route, status, failures };
}

async function probeCsrf(baseUrl) {
  const failures = [];
  let status = 0;
  let body = '';
  try {
    const response = await fetch(`${baseUrl}/api/auth/signout`, {
      method: 'POST',
      redirect: 'manual',
      // JSON evita el preflight/chequeo de formularios nativos de Astro y
      // ejerce `assertSameOrigin()` (respuesta JSON forbidden).
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    status = response.status;
    body = await response.text();
  } catch (error) {
    failures.push(`POST /api/auth/signout falló: ${describeError(error)}`);
    return { route: 'POST /api/auth/signout (CSRF Origin inválido)', status, failures };
  }

  if (status !== 403) {
    failures.push(`se esperaba 403 para Origin inválido, recibió ${status}`);
  }
  try {
    const parsed = JSON.parse(body);
    if (parsed?.ok !== false || parsed?.error?.code !== 'forbidden') {
      failures.push(`respuesta CSRF inesperada: ${body.slice(0, 160)}`);
    }
  } catch {
    failures.push(`respuesta CSRF no es JSON: ${body.slice(0, 160)}`);
  }
  return { route: 'POST /api/auth/signout (CSRF Origin inválido)', status, failures };
}

async function probeCsrfValidOrigin(baseUrl) {
  const failures = [];
  let status = 0;
  let body = '';
  try {
    const response = await fetch(`${baseUrl}/api/auth/signout`, {
      method: 'POST',
      redirect: 'manual',
      headers: { Origin: APP_URL, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    status = response.status;
    body = await response.text();
  } catch (error) {
    failures.push(`POST /api/auth/signout falló: ${describeError(error)}`);
    return { route: 'POST /api/auth/signout (Origin válido)', status, failures };
  }

  if (status === 403) {
    failures.push(`Origin válido (${APP_URL}) fue rechazado por CSRF (403)`);
  }
  if (status >= 500) failures.push(`devolvió ${status} (5xx)`);
  return { route: 'POST /api/auth/signout (Origin válido)', status, failures };
}

async function run() {
  if (!existsSync(ASTRO_BIN)) {
    throw new Error(`No se encontró el binario de Astro en ${ASTRO_BIN}; ejecuta npm ci.`);
  }
  if (MODE === 'preview') {
    requireCloudflareBuild('npm run test:smoke:preview');
  }

  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const args =
    MODE === 'dev'
      ? ['dev', '--host', '127.0.0.1', '--port', String(port), '--ignore-lock']
      : ['preview', '--host', '127.0.0.1', '--port', String(port), '--ignore-lock'];

  const child = spawn(ASTRO_BIN, args, {
    cwd: ROOT,
    env: {
      ...process.env,
      ASTRO_TELEMETRY_DISABLED: '1',
      FORCE_COLOR: '0',
      NO_COLOR: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const getLogs = attachLogs(child);

  try {
    await waitForServer(baseUrl, child, getLogs);

    const routes = discoverRoutes();
    const results = [];
    for (const route of routes) {
      results.push(await probeRoute(baseUrl, route));
    }
    results.push(await probeCsrf(baseUrl));
    results.push(await probeCsrfValidOrigin(baseUrl));

    const logFailures = ERROR_PATTERNS.filter((pattern) => pattern.test(getLogs()));
    for (const pattern of logFailures) {
      results.push({ route: '(logs del servidor)', status: 0, failures: [`log coincide con ${pattern}`] });
    }

    const failed = results.filter((result) => result.failures.length > 0);
    console.log(`\nSmoke ${MODE} (${routes.length} rutas + CSRF, servidor fresco en ${baseUrl})`);
    for (const result of results) {
      const icon = result.failures.length === 0 ? '✔' : '✘';
      const status = result.status ? ` [${result.status}]` : '';
      console.log(`  ${icon} ${result.route}${status}${result.failures.length ? ` — ${result.failures.join('; ')}` : ''}`);
    }

    if (failed.length > 0) {
      console.error(`\n❌ Smoke ${MODE}: ${failed.length} fallo(s).`);
      console.error(`--- logs del servidor (últimas líneas) ---\n${getLogs().slice(-2000)}`);
      process.exitCode = 1;
    } else {
      console.log(`\n✅ Smoke ${MODE} OK: ${routes.length}/${routes.length} rutas + CSRF.`);
    }
  } finally {
    await stopServer(child);
  }
}

run().catch((error) => {
  console.error(`❌ Smoke ${MODE} falló: ${describeError(error)}`);
  process.exitCode = 1;
});
