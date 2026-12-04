// Genera `src/lib/database.types.ts` introspeccionando el esquema real.
//
// Uso:  npm run db:types:pglite
//
// Aplica scripts/pglite/shim.sql + supabase/migrations/ en una base PGlite
// efímera y vuelca tablas, vistas, funciones, enums y relaciones foráneas al
// formato que consume @supabase/supabase-js. Es el sustituto de
// `npm run db:types` (supabase gen types --local) cuando no hay stack local
// de Supabase (requiere Docker). Ambos scripts escriben el mismo archivo.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const MIG = path.join(ROOT, 'supabase', 'migrations');
const SHIM = path.join(HERE, 'shim.sql');
const OUT = path.join(ROOT, 'src', 'lib', 'database.types.ts');

const files = fs.readdirSync(MIG).filter((f) => f.endsWith('.sql')).sort();

const db = new PGlite({ extensions: { btree_gist, pgcrypto } });
await db.waitReady;

const apply = async (label, file) => {
  try {
    await db.exec(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    console.error(`Fallo al aplicar ${label}: ${String(e.message).split('\n')[0]}`);
    await db.close();
    process.exit(1);
  }
};

await apply('shim', SHIM);
for (const f of files) await apply(f, path.join(MIG, f));

// ── Introspección ───────────────────────────────────────────────────────────

const { rows: enumRows } = await db.query(`
  select t.typname as name,
         array_agg(e.enumlabel order by e.enumsortorder) as labels
    from pg_type t
    join pg_enum e on e.enumtypid = t.oid
    join pg_namespace n on n.oid = t.typnamespace
   where n.nspname = 'public'
   group by t.typname
   order by t.typname
`);

const { rows: relRows } = await db.query(`
  select c.oid as oid, c.relname as name, c.relkind as kind
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relkind in ('r', 'p', 'v')
     and c.relname not like 'pg\\_%'
   order by c.relname
`);

const { rows: colRows } = await db.query(`
  select a.attrelid as oid,
         a.attname as name,
         format_type(a.atttypid, a.atttypmod) as type,
         a.attnotnull as notnull,
         (a.attgenerated <> '') as generated,
         (a.attidentity <> '') as identity,
         pg_get_expr(d.adbin, d.adrelid) as default_expr
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
   where n.nspname = 'public'
     and c.relkind in ('r', 'p', 'v', 'c')
     and a.attnum > 0
     and not a.attisdropped
   order by a.attrelid, a.attnum
`);

const { rows: fkRows } = await db.query(`
  select tc.table_name as table_name,
         kcu.column_name as column_name,
         kcu.ordinal_position as ordinal,
         ccu.table_name as ref_table,
         ccu.column_name as ref_column,
         tc.constraint_name as constraint_name
    from information_schema.table_constraints tc
    join information_schema.key_column_usage kcu
      on kcu.constraint_name = tc.constraint_name
     and kcu.table_schema = tc.table_schema
    join information_schema.constraint_column_usage ccu
      on ccu.constraint_name = tc.constraint_name
     and ccu.table_schema = tc.table_schema
   where tc.table_schema = 'public'
     and tc.constraint_type = 'FOREIGN KEY'
   order by tc.table_name, tc.constraint_name, kcu.ordinal_position
`);

const { rows: fnRows } = await db.query(`
  select p.proname as name,
         pg_get_function_result(p.oid) as result,
         pg_get_function_arguments(p.oid) as args
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prokind = 'f'
     and p.prorettype not in ('pg_catalog.trigger'::regtype, 'pg_catalog.event_trigger'::regtype)
     and not exists (
       select 1 from pg_depend d
        where d.classid = 'pg_proc'::regclass
          and d.objid = p.oid
          and d.deptype = 'e'
     )
   order by p.proname
`);

const { rows: compositeRows } = await db.query(`
  select t.typname as name, c.oid as oid
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    join pg_class c on c.oid = t.typrelid
   where n.nspname = 'public'
     and t.typtype = 'c'
     and c.relkind = 'c'
   order by t.typname
`);

await db.close();

// ── Modelo en memoria ───────────────────────────────────────────────────────

const enumNames = new Set(enumRows.map((r) => r.name));
const tableNames = new Set(relRows.filter((r) => r.kind !== 'v').map((r) => r.name));
const viewNames = new Set(relRows.filter((r) => r.kind === 'v').map((r) => r.name));

const columnsByOid = new Map();
for (const row of colRows) {
  if (!columnsByOid.has(row.oid)) columnsByOid.set(row.oid, []);
  columnsByOid.get(row.oid).push(row);
}

const relationshipsByTable = new Map();
for (const row of fkRows) {
  if (!relationshipsByTable.has(row.table_name)) relationshipsByTable.set(row.table_name, []);
  const list = relationshipsByTable.get(row.table_name);
  let entry = list.find((e) => e.foreignKeyName === row.constraint_name);
  if (!entry) {
    entry = {
      foreignKeyName: row.constraint_name,
      columns: [],
      referencedRelation: row.ref_table,
      referencedColumns: [],
    };
    list.push(entry);
  }
  entry.columns.push(row.column_name);
  entry.referencedColumns.push(row.ref_column);
}

// ── Mapeo de tipos ──────────────────────────────────────────────────────────

/** `character varying(80)` → `character varying`; `public.x` → `x`. */
function normalizeType(raw) {
  return raw
    .trim()
    .replace(/\(\d+(?:,\s*\d+)?\)$/, '')
    .replace(/^public\./, '');
}

/** Convierte un tipo de Postgres a TypeScript (maneja arrays). */
function pgToTs(raw) {
  let type = raw.trim();
  let array = false;
  if (type.endsWith('[]')) {
    array = true;
    type = type.slice(0, -2);
  }
  type = normalizeType(type);

  let base;
  if (enumNames.has(type)) base = `Database['public']['Enums']['${type}']`;
  else if (tableNames.has(type)) base = `Database['public']['Tables']['${type}']['Row']`;
  else if (viewNames.has(type)) base = `Database['public']['Views']['${type}']['Row']`;
  else
    switch (type) {
      case 'uuid':
      case 'text':
      case 'varchar':
      case 'character varying':
      case 'character':
      case 'name':
      case 'date':
      case 'timestamp without time zone':
      case 'timestamp with time zone':
      case 'time without time zone':
      case 'time with time zone':
      case 'interval':
      case 'bytea':
        base = 'string';
        break;
      case 'integer':
      case 'int':
      case 'int2':
      case 'int4':
      case 'int8':
      case 'bigint':
      case 'smallint':
      case 'numeric':
      case 'decimal':
      case 'real':
      case 'float4':
      case 'float8':
      case 'double precision':
        base = 'number';
        break;
      case 'boolean':
      case 'bool':
        base = 'boolean';
        break;
      case 'json':
      case 'jsonb':
        base = 'Json';
        break;
      case 'void':
        base = 'undefined';
        break;
      case 'record':
        base = 'Json';
        break;
      default:
        console.warn(`Aviso: tipo desconocido "${type}" → se asume string`);
        base = 'string';
    }

  return array ? `${base}[]` : base;
}

/** Separa `a, b` respetando comillas y paréntesis anidados. */
function splitTopLevel(input) {
  const parts = [];
  let current = '';
  let depth = 0;
  let inString = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      current += ch;
      if (ch === "'") {
        if (input[i + 1] === "'") current += input[++i];
        else inString = false;
      }
      continue;
    }
    if (ch === "'") {
      inString = true;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim() !== '') parts.push(current);
  return parts.map((p) => p.trim()).filter((p) => p !== '');
}

/** `p_email text DEFAULT 'x'` → descriptor de argumento (null si no expuesto). */
function parseArg(raw) {
  let token = raw.trim();
  let mode = 'IN';
  const modeMatch = /^(IN|OUT|INOUT|VARIADIC)\s+/i.exec(token);
  if (modeMatch) {
    mode = modeMatch[1].toUpperCase();
    token = token.slice(modeMatch[0].length).trim();
  }
  if (mode === 'OUT') return null; // Los OUT no forman parte de Args.

  let defaultValue = null;
  const defaultMatch = /\s+default\s+/i.exec(token);
  if (defaultMatch) {
    defaultValue = token.slice(defaultMatch.index + defaultMatch[0].length).trim();
    token = token.slice(0, defaultMatch.index).trim();
  }

  const space = token.indexOf(' ');
  if (space < 0) return null; // Argumento sin nombre: PostgREST no lo expone.

  const name = token.slice(0, space);
  const type = pgToTs(token.slice(space + 1));
  return {
    name,
    type,
    hasDefault: defaultValue !== null,
    defaultIsNull: defaultValue !== null && /^null\b/i.test(defaultValue),
  };
}

/** `pg_get_function_result` → tipo TS de retorno. */
function mapReturn(raw) {
  const result = raw.trim();
  const setof = /^setof\s+/i.exec(result);
  if (setof) return `${pgToTs(result.slice(setof[0].length))}[]`;
  const tableMatch = /^table\s*\((.*)\)\s*$/i.exec(result);
  if (tableMatch) {
    const fields = splitTopLevel(tableMatch[1]).map((f) => {
      const space = f.indexOf(' ');
      return `  ${f.slice(0, space)}: ${pgToTs(f.slice(space + 1))};`;
    });
    return `{\n${fields.join('\n')}\n  }`;
  }
  return pgToTs(result);
}

// ── Render ──────────────────────────────────────────────────────────────────

function renderColumns(columns, kind, indent = 10) {
  const pad = ' '.repeat(indent);
  const lines = [];
  for (const col of columns) {
    const rowType = col.notnull ? pgToTs(col.type) : `${pgToTs(col.type)} | null`;
    if (kind === 'Row') lines.push(`${pad}${col.name}: ${rowType};`);
    else if (kind === 'Insert') {
      const optional = !col.notnull || col.default_expr !== null || col.generated || col.identity;
      lines.push(optional ? `${pad}${col.name}?: ${rowType};` : `${pad}${col.name}: ${rowType};`);
    } else lines.push(`${pad}${col.name}?: ${rowType};`);
  }
  return lines.join('\n');
}

function renderRelationships(entries) {
  if (entries.length === 0) return '        Relationships: [];';
  const blocks = entries.map(
    (e) =>
      `        {\n` +
      `          foreignKeyName: '${e.foreignKeyName}';\n` +
      `          columns: [${e.columns.map((c) => `'${c}'`).join(', ')}];\n` +
      `          referencedRelation: '${e.referencedRelation}';\n` +
      `          referencedColumns: [${e.referencedColumns.map((c) => `'${c}'`).join(', ')}];\n` +
      `        }`,
  );
  return `        Relationships: [\n${blocks.join(',\n')},\n        ];`;
}

function renderFunction(fn) {
  const args = splitTopLevel(fn.args).map(parseArg).filter((a) => a !== null);
  const lines = [`    ${fn.name}: {`];
  if (args.length === 0) {
    lines.push('      Args: Record<string, never>;');
  } else {
    lines.push('      Args: {');
    for (const a of args) {
      const type = a.hasDefault && a.defaultIsNull ? `${a.type} | null` : a.type;
      lines.push(a.hasDefault ? `        ${a.name}?: ${type};` : `        ${a.name}: ${type};`);
    }
    lines.push('      };');
  }
  lines.push(`      Returns: ${mapReturn(fn.result)};`);
  lines.push('    }');
  return lines.join('\n');
}

const tableBlocks = [];
const viewBlocks = [];
for (const rel of relRows) {
  const columns = columnsByOid.get(rel.oid) ?? [];
  const relationships = relationshipsByTable.get(rel.name) ?? [];
  if (rel.kind === 'v') {
    viewBlocks.push(
      `      ${rel.name}: {\n` +
        `        Row: {\n${renderColumns(columns, 'Row')}\n        };\n` +
        `${renderRelationships(relationships)}\n` +
        `      };`,
    );
  } else {
    tableBlocks.push(
      `      ${rel.name}: {\n` +
        `        Row: {\n${renderColumns(columns, 'Row')}\n        };\n` +
        `        Insert: {\n${renderColumns(columns, 'Insert')}\n        };\n` +
        `        Update: {\n${renderColumns(columns, 'Update')}\n        };\n` +
        `${renderRelationships(relationships)}\n` +
        `      };`,
    );
  }
}

const enumBlocks = enumRows.map(
  (e) => `      ${e.name}: ${e.labels.map((l) => `'${l}'`).join(' | ')};`,
);

const compositeBlocks = compositeRows.map((c) => {
  const columns = columnsByOid.get(c.oid) ?? [];
  return `      ${c.name}: {\n${renderColumns(columns, 'Row', 8)}\n      };`;
});

const header = `/**
 * Tipos de la base de datos.
 *
 * ARCHIVO GENERADO — no editar a mano.
 *
 * Regeneradores equivalentes:
 *   - \`npm run db:types:pglite\` — introspección vía PGlite, sin Docker
 *     (scripts/pglite/gen-types.mjs; este archivo).
 *   - \`npm run db:types\` — \`supabase gen types typescript --local\`
 *     (requiere \`supabase start\`); sobrescribe este archivo con la salida
 *     oficial del CLI.
 *
 * Subfase 1B.3: generado desde las migraciones de supabase/migrations/.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
${tableBlocks.join('\n')}
    };
    Views: {
${viewBlocks.join('\n')}
    };
    Functions: {
${fnRows.map(renderFunction).join('\n')}
    };
    Enums: {
${enumBlocks.join('\n')}
    };
    CompositeTypes: ${
      compositeBlocks.length > 0
        ? `{\n${compositeBlocks.join('\n')}\n    }`
        : 'Record<string, never>'
    };
  };
};
`;

fs.writeFileSync(OUT, header);
console.log(
  `OK ${path.relative(ROOT, OUT)} — tablas: ${tableBlocks.length}, vistas: ${viewBlocks.length}, ` +
    `funciones: ${fnRows.length}, enums: ${enumBlocks.length}, ` +
    `relaciones: ${fkRows.length}, composits: ${compositeBlocks.length}`,
);
