import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const violations = [];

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
    if (['node_modules', '.git', '.astro', 'dist', '.codegraph'].includes(entry)) continue;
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

function checkSrcFile(file) {
  const ext = extname(file);
  if (!['.astro', '.vue', '.ts', '.css', '.mjs'].includes(ext)) return;
  const content = readFileSync(file, 'utf8');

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
