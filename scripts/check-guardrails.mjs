import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';

const violations = [];
const SOURCE_EXTENSIONS = ['.astro', '.vue', '.ts', '.css', '.mjs'];
const RESOLVE_EXTENSIONS = ['.ts', '.tsx', '.vue', '.astro', '.js', '.mjs', '.css', '.json', '.svg', '.png', '.webp', '.avif', '.jpg', '.jpeg'];

const SECRET_PATTERNS = [
  /SUPABASE_SERVICE_ROLE_KEY/,
  /sb_secret_[a-zA-Z0-9_-]{10,}/,
  /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[a-zA-Z0-9_-]{20,}/,
  /AKIA[0-9A-Z]{16}/,
  /ghp_[a-zA-Z0-9]{36}/,
  /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/
];

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if ([
      'node_modules',
      '.git',
      '.astro',
      'dist',
      '.codegraph',
      '.cloudflare',
      '.wrangler',
    ].includes(entry)) continue;
    const full = join(dir, entry);
    if (entry.endsWith(':Zone.Identifier')) {
      violations.push(`[ZONE-ID] ${full}: metadato residual de Windows detectado`);
      continue;
    }
    if (statSync(full).isDirectory()) {
      walk(full);
    } else if (full.startsWith('src/')) {
      checkSrcFile(full);
    }
  }
}

/** Specs de import relativo encontradas en el archivo (ESM y CSS `@import`). */
function relativeImportSpecs(content) {
  const specs = [];
  const patterns = [
    /\b(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gs,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /@import\s+(?:url\(\s*)?['"]([^'"]+)['"]/g,
  ];
  for (const pattern of patterns) {
    for (const match of content.matchAll(pattern)) {
      const spec = match[1];
      if (spec.startsWith('./') || spec.startsWith('../')) specs.push(spec);
    }
  }
  return specs;
}

/** True si el import relativo resuelve a un archivo real (con extensión o índice). */
function resolvesRelativeImport(fromFile, spec) {
  const base = resolve(dirname(fromFile), spec.split(/[?#]/)[0]);
  const candidates = [
    base,
    ...RESOLVE_EXTENSIONS.map((ext) => `${base}${ext}`),
    ...RESOLVE_EXTENSIONS.map((ext) => join(base, `index${ext}`)),
  ];
  return candidates.some((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

function checkSrcFile(file) {
  const ext = extname(file);
  if (!SOURCE_EXTENSIONS.includes(ext)) return;
  const content = readFileSync(file, 'utf8');

  // Guardrail 5: todo import relativo debe apuntar a un archivo existente.
  for (const spec of relativeImportSpecs(content)) {
    if (!resolvesRelativeImport(file, spec)) {
      violations.push(`[BROKEN-IMPORT] ${file}: import relativo no resuelve "${spec}"`);
    }
  }

  // Guardrail 1: Prohibido colores hexadecimales fuera de global.css, svg.ts y site.ts
  if (file !== 'src/styles/global.css' && file !== 'src/components/admin/shared/svg.ts' && file !== 'src/data/site.ts') {
    const hexMatches = content.match(/#[0-9a-fA-F]{3,8}\b/g);
    if (hexMatches) {
      violations.push(`[HEX-TOKEN] ${file}: colores hexadecimales detectados (${hexMatches.slice(0, 3).join(', ')})`);
    }
  }

  // Guardrail 2: Prohibido uso explícito de `any` y supresiones de TypeScript
  if (['.ts', '.vue', '.astro'].includes(ext) && file !== 'src/lib/database.types.ts') {
    const forbiddenTypePatterns = [
      /:\s*any\b/,
      /\bas\s+any\b/,
      /<any>/,
      /\bany\s*\[\]/,
      /Record\s*<\s*string\s*,\s*any\s*>/,
      /@ts-ignore\b/,
      /@ts-expect-error\b/,
    ];
    if (forbiddenTypePatterns.some((pattern) => pattern.test(content))) {
      violations.push(`[NO-ANY] ${file}: uso explícito de 'any' o supresión de tipos detectado`);
    }
  }

  // Guardrail 3: Detección de secretos / tokens hardcodeados
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(content)) {
      violations.push(`[SECRET-LEAK] ${file}: patrón de secreto o service_role detectado (${pattern})`);
    }
  }

  // Guardrail 6: runtime Workers sin APIs Node-only en módulos de servidor.
  if (file.startsWith('src/lib/')) {
    const nodeOnlyPatterns = [
      { pattern: /['"]node:[a-zA-Z0-9_/-]+['"]/, label: "import/require de 'node:*'" },
      { pattern: /\bBuffer\b/, label: 'Buffer' },
    ];
    for (const { pattern, label } of nodeOnlyPatterns) {
      if (pattern.test(content)) {
        violations.push(`[NODE-ONLY] ${file}: uso prohibido de ${label} en runtime Workers`);
      }
    }
  }

  // Guardrail 4: Rutas privadas y APIs deben tener prerender = false
  const isPrivateRoute =
    file.startsWith('src/pages/admin/') ||
    file.startsWith('src/pages/mi-espacio/') ||
    file.startsWith('src/pages/api/') ||
    file.startsWith('src/pages/auth/') ||
    file === 'src/pages/acceso.astro' ||
    file === 'src/pages/403.astro';
  if (isPrivateRoute && ['.astro', '.ts'].includes(ext)) {
    if (!content.includes('export const prerender = false')) {
      violations.push(`[SSR-GUARD] ${file}: falta 'export const prerender = false' en ruta privada/API`);
    }
  }
}

walk('.');

if (violations.length > 0) {
  console.error('❌ Guardrails fallaron:\n' + violations.map((v) => '  - ' + v).join('\n'));
  process.exit(1);
}
console.log('✅ Guardrails OK: tokens, tipos, secretos, SSR e higiene verificados.');
