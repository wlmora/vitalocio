// Arnés compartido de las suites PGlite (spec 02 §10.7 · spec 03 §16).
//
// `createHarness()` arranca una base PGlite efímera, aplica el shim del
// entorno Supabase y TODAS las migraciones de supabase/migrations/, y
// devuelve los helpers de aserción y fixtures que consumen:
//
//   - scripts/pglite/test-core.mjs   → 78 aserciones de regresión 1B
//   - scripts/pglite/test-portal.mjs → 55 aserciones nuevas de 1C
//
// `scripts/pglite/test.mjs` es la entrada de `npm run db:test:pglite`: crea un
// único harness, ejecuta ambas suites sobre la misma base y suma resultados.
//
// Nota: `supabase test db` (pgTAP, requiere Docker) sigue siendo la prueba
// canónica; esta suite es el sustituto ejecutable en cualquier entorno.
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

/** Migraciones en orden lexicográfico (0001 … 0013). */
export const files = fs
  .readdirSync(MIG)
  .filter((f) => f.endsWith('.sql'))
  .sort();

// Ojo: el claim `sub` del JWT lleva el auth_user_id, NO el id de perfil.
export const adminId = '11111111-1111-1111-1111-111111111111';
export const memberId = '22222222-2222-2222-2222-222222222222';

/**
 * Crea la base efímera y el contexto de aserciones compartido por las suites.
 * Una sola instancia sirve para core + portal: así el total reportado es
 * 78 + 55 = 133 sobre el mismo estado de migraciones.
 */
export async function createHarness() {
  const db = new PGlite({ extensions: { btree_gist, pgcrypto } });
  await db.waitReady;

  const apply = async (label, file) => {
    try {
      await db.exec(fs.readFileSync(file, 'utf8'));
      console.log(`APPLY OK   ${label}`);
    } catch (e) {
      console.log(`APPLY FAIL ${label}\n     ${String(e.message).split('\n')[0]}`);
      await db.close();
      process.exit(1);
    }
  };

  await apply('shim (roles + auth.users + auth.uid())', SHIM);
  for (const f of files) await apply(f, path.join(MIG, f));

  const results = [];

  const ok = (name, detail = '') => {
    results.push({ pass: true, name, detail });
    console.log(`PASS ${name}${detail ? `  [${detail}]` : ''}`);
  };

  const bad = (name, detail = '') => {
    results.push({ pass: false, name, detail });
    console.log(`FAIL ${name}${detail ? `  [${detail}]` : ''}`);
  };

  /** reset tolerante: no deja que un 25P02 tape el error original del caso. */
  const safe = (sql) =>
    db.exec(sql).catch((e) => console.log(`     (aviso) ${sql} → ${e.code}`));

  /** Ejecuta `fn` dentro de una transacción y la revierte siempre. */
  async function inTx(fn) {
    await db.exec('begin');
    try {
      await fn();
    } finally {
      await db.exec('rollback').catch(() => {});
    }
  }

  /** Ejecuta como `authenticated` con los JWT claims indicados. */
  async function asUser(uid, email, fn) {
    await db.exec(`set local role authenticated`);
    const claims = JSON.stringify({ sub: uid, role: 'authenticated', email });
    await db.exec(`set local request.jwt.claims = '${claims}'`);
    let primary;
    try {
      await fn();
    } catch (e) {
      primary = e;
    }
    // Limpieza tolerante: si la transacción quedó abortada, el `reset` falla
    // con 25P02 y NO debe tapar el error original del caso.
    await safe(`reset role`);
    await safe(`reset request.jwt.claims`);
    if (primary) throw primary;
  }

  /** Espera que la consulta falle con un mensaje que contenga `needle`. */
  async function expectError(name, sql, needle) {
    // Savepoint: el error esperado deja la transacción abortada; sin él, el
    // `reset role` posterior fallaría con "current transaction is aborted".
    await db.exec('savepoint ep_expect');
    try {
      await db.query(sql);
      await db.exec('release savepoint ep_expect');
      bad(name, `No lanzó error; se esperaba "${needle}"`);
    } catch (e) {
      try {
        await db.exec('rollback to savepoint ep_expect');
      } catch (sp) {
        console.log(`     (aviso) rollback to savepoint falló: ${sp.code}`);
      }
      if (String(e.message).includes(needle)) ok(name, e.message.split('\n')[0]);
      else bad(name, `Error distinto: ${e.message.split('\n')[0]} (esperado "${needle}")`);
    }
  }

  async function ids() {
    const a = await db.query(`select id from public.profiles where auth_user_id = $1`, [adminId]);
    const m = await db.query(`select id from public.profiles where auth_user_id = $1`, [memberId]);
    return { admin: a.rows[0].id, member: m.rows[0].id };
  }

  const asAdmin = (fn) => asUser(adminId, 'admin@vitalocio.com', fn);
  const asMember = (fn) => asUser(memberId, 'member@vitalocio.com', fn);

  // ── Fixtures (dentro de la transacción, se revierten solas) ───────────────
  async function seedCore() {
    await db.query(`
      insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
      values
        ('11111111-1111-1111-1111-111111111111', 'admin@vitalocio.com', now(), '{"full_name":"Ana Admin"}'),
        ('22222222-2222-2222-2222-222222222222', 'member@vitalocio.com', now(), '{"full_name":"Luis Member"}'),
        ('33333333-3333-3333-3333-333333333333', 'pending@vitalocio.com', null,   '{"full_name":"Pendiente"}')
      on conflict do nothing;
    `);

    // Perfiles vía ensure_profile (así se validan a la vez)
    await db.exec(`set local role authenticated`);
    for (const [uid, email] of [
      ['11111111-1111-1111-1111-111111111111', 'admin@vitalocio.com'],
      ['22222222-2222-2222-2222-222222222222', 'member@vitalocio.com'],
    ]) {
      await db.exec(
        `set local request.jwt.claims = '${JSON.stringify({ sub: uid, role: 'authenticated', email })}'`,
      );
      await db.query(`select public.ensure_profile()`);
    }
    await safe(`reset role`);
    await safe(`reset request.jwt.claims`);

    // Promover a admin (owner: la RLS no permite auto-promoción)
    await db.query(`
      update public.profiles
         set role = 'admin', categories = '{}'::public.user_category[], account_status = 'active'
       where auth_user_id = '11111111-1111-1111-1111-111111111111';
    `);
    await db.query(`
      update public.profiles set categories = array['member']::public.user_category[]
       where auth_user_id = '22222222-2222-2222-2222-222222222222';
    `);
  }

  async function seedCatalog() {
    const { admin, member } = await ids();
    await db.query(
      `insert into public.spaces (slug, name, kind, capacity) values ('sala-1','Sala 1','consulting_room', 2) on conflict do nothing`,
    );
    await db.query(
      `insert into public.services (slug, title, kind, status, capacity, price_cop)
       values ('servicio-x','Servicio X','experience','published', 2, 0) on conflict do nothing`,
    );
    await db.query(`
      insert into public.service_sessions (service_id, starts_at, ends_at, status, capacity_override)
      select s.id, now() + interval '1 day', now() + interval '1 day 2 hours', 'scheduled', 1
      from public.services s where s.slug = 'servicio-x'
      and not exists (select 1 from public.service_sessions ss where ss.service_id = s.id);
    `);
    return { admin, member };
  }

  /** Imprime el resumen compartido. Devuelve los conteos para el caller. */
  function report() {
    const pass = results.filter((r) => r.pass).length;
    const failed = results.filter((r) => !r.pass);
    console.log('\n================ RESULTADO ================');
    console.log(
      `Migraciones aplicadas: ${files.length} · Aserciones: ${results.length} · PASS: ${pass} · FAIL: ${failed.length}`,
    );
    return { total: results.length, pass, fail: failed.length, failed };
  }

  return {
    db,
    results,
    files,
    adminId,
    memberId,
    ok,
    bad,
    safe,
    inTx,
    asUser,
    expectError,
    ids,
    asAdmin,
    asMember,
    seedCore,
    seedCatalog,
    report,
  };
}
