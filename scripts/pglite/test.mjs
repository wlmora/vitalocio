// Arnés de pruebas de RLS y reglas de negocio sobre un Postgres real (PGlite,
// WASM) sin depender de Docker. Replica la matriz de la spec 02 §10.7.
//
// Uso:  npm run db:test:pglite
//
// Aplica el shim del entorno Supabase (scripts/pglite/shim.sql) y las 9
// migraciones de supabase/migrations/ en una base efímera, y luego ejecuta 47
// aserciones de aislamiento por rol, ensure_profile, aforo, conflictos de
// espacio, portafolio/espacios (1B.6), planes, campañas empresariales (1B.8)
// y RPCs. Sale con código 1 si algo falla.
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

const files = fs.readdirSync(MIG).filter((f) => f.endsWith('.sql')).sort();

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

// ───────────────────────────────────────────────────────────────
// Fixtures (dentro de la transacción, se revierten solas)
// ───────────────────────────────────────────────────────────────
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

const adminId = '11111111-1111-1111-1111-111111111111';
const memberId = '22222222-2222-2222-2222-222222222222';

async function ids() {
  const a = await db.query(`select id from public.profiles where auth_user_id = $1`, [adminId]);
  const m = await db.query(`select id from public.profiles where auth_user_id = $1`, [memberId]);
  return { admin: a.rows[0].id, member: m.rows[0].id };
}

// Ojo: el claim `sub` del JWT lleva el auth_user_id, NO el id de perfil.
const asAdmin = (fn) => asUser(adminId, 'admin@vitalocio.com', fn);
const asMember = (fn) => asUser(memberId, 'member@vitalocio.com', fn);

// ───────────────────────────────────────────────────────────────
// 1. Aislamiento por rol (§7.2, §10.7)
// ───────────────────────────────────────────────────────────────
await inTx(async () => {
  await seedCore();

  // anon → permission denied
  await db.exec(`set local role anon`);
  await expectError(
    'anon → select * from services (permission denied)',
    `select count(*) from public.services`,
    'permission denied',
  );
  await expectError(
    'anon → select * from bookings (permission denied)',
    `select count(*) from public.bookings`,
    'permission denied',
  );
  await safe(`reset role`);

  const { admin, member } = await ids();

  // user → solo su propia fila en profiles
  await asMember(async () => {
    const r = await db.query(`select count(*)::int as n from public.profiles`);
    const n = r.rows[0].n;
    if (n === 1) ok('user → select profiles: 1 fila (la suya)', `n=${n}`);
    else bad('user → select profiles: 1 fila (la suya)', `n=${n}`);

    const own = await db.query(`select id from public.profiles`);
    if (own.rows.length === 1 && own.rows[0].id === member)
      ok('user → la fila visible es exactamente la suya');
    else bad('user → la fila visible es exactamente la suya', JSON.stringify(own.rows));

    const b = await db.query(`select count(*)::int as n from public.bookings`);
    if (b.rows[0].n === 0) ok('user → select bookings: 0 filas');
    else bad('user → select bookings: 0 filas', `n=${b.rows[0].n}`);

    const up = await db.query(`update public.profiles set role = 'admin'`);
    if (up.rowCount === 0) ok('user → update profiles set role=admin: 0 filas', `rowCount=${up.rowCount}`);
    else bad('user → update profiles set role=admin: 0 filas', `rowCount=${up.rowCount}`);

    await expectError(
      'user → insert en spaces (sin política de inserción)',
      `insert into public.spaces (slug, name, kind) values ('x-1','X','terrace')`,
      'row-level security',
    );
  });

  // admin → CRUD en todas las tablas
  await asAdmin(async () => {
    const t = await db.query(
      `select (select count(*)::int from public.profiles) as p,
              (select count(*)::int from public.services) as s,
              (select count(*)::int from public.spaces) as sp,
              (select count(*)::int from public.bookings) as b,
              (select count(*)::int from public.plans) as pl`,
    );
    const r = t.rows[0];
    if (r.p >= 2 && r.s === 0 && r.sp === 0 && r.b === 0 && r.pl === 0)
      ok('admin → SELECT en todas las tablas permitido', JSON.stringify(r));
    else bad('admin → SELECT en todas las tablas permitido', JSON.stringify(r));

    await db.query(
      `insert into public.spaces (slug, name, kind, capacity) values ('terraza-sur','Terraza Sur','terrace', 30)`,
    );
    const ins = await db.query(`select count(*)::int as n from public.spaces`);
    if (ins.rows[0].n === 1) ok('admin → INSERT en spaces permitido');
    else bad('admin → INSERT en spaces permitido', `n=${ins.rows[0].n}`);
  });

  // anon no puede ejecutar ensure_profile
  await db.exec(`set local role anon`);
  await expectError('anon → ensure_profile() denegado', `select public.ensure_profile()`, 'permission denied');
  await safe(`reset role`);
});

// ───────────────────────────────────────────────────────────────
// 2. ensure_profile (§6.3)
// ───────────────────────────────────────────────────────────────
await inTx(async () => {
  await seedCore();

  // correo no confirmado → email_not_confirmed
  await db.exec(`set local role authenticated`);
  await db.exec(
    `set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","email":"pending@vitalocio.com"}'`,
  );
  await expectError('ensure_profile() con correo no confirmado', `select public.ensure_profile()`, 'email_not_confirmed');
  await safe(`reset role`);
  await safe(`reset request.jwt.claims`);

  // sin sesión → not_authenticated
  await db.exec(`set local role authenticated`);
  await db.exec(`set local request.jwt.claims = '{"sub":"","role":"authenticated"}'`);
  await expectError('ensure_profile() sin sesión', `select public.ensure_profile()`, 'not_authenticated');
  await safe(`reset role`);
  await safe(`reset request.jwt.claims`);
});

await inTx(async () => {
  // Reclamo de un perfil unclaimed con el mismo correo verificado (§4.1, §6.3)
  await db.query(`
    insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
    values ('44444444-4444-4444-4444-444444444444', 'reclama@vitalocio.com', now(), '{}')
    on conflict do nothing;
  `);
  await db.query(`
    insert into public.profiles (auth_user_id, first_name, last_name, email, account_status, categories)
    values (null, 'Invitado', 'Pendiente', 'reclama@vitalocio.com', 'unclaimed', array['member']::public.user_category[]);
  `);
  const before = await db.query(`select count(*)::int as n from public.profiles where auth_user_id is null`);
  const unclaimedId = (await db.query(`select id from public.profiles where auth_user_id is null`)).rows[0].id;

  await db.exec(`set local role authenticated`);
  await db.exec(
    `set local request.jwt.claims = '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","email":"reclama@vitalocio.com"}'`,
  );
  const r = await db.query(`select public.ensure_profile()`);
  await safe(`reset role`);
  await safe(`reset request.jwt.claims`);

  // PGlite devuelve el tipo compuesto `public.profiles` como texto, así que se
  // verifican las columnas de la fila persistida (mismo resultado observable).
  const pr = await db.query(
    `select id, auth_user_id, account_status, first_name, last_name
       from public.profiles where auth_user_id = '44444444-4444-4444-4444-444444444444'`,
  );
  const prof = pr.rows[0];
  const after = await db.query(`select count(*)::int as n from public.profiles where auth_user_id is null`);

  if (prof && prof.account_status === 'active' && r.rows[0].ensure_profile != null)
    ok('ensure_profile() con unclaimed coincidente → vincula y activa', `status=${prof.account_status}`);
  else bad('ensure_profile() con unclaimed coincidente → vincula y activa', JSON.stringify(prof));

  if (after.rows[0].n === before.rows[0].n - 1)
    ok('ensure_profile() consume el perfil unclaimed', `${before.rows[0].n} → ${after.rows[0].n}`);
  else bad('ensure_profile() consume el perfil unclaimed', `${before.rows[0].n} → ${after.rows[0].n}`);

  if (prof && prof.id === unclaimedId && prof.first_name === 'Invitado' && prof.last_name === 'Pendiente')
    ok('ensure_profile() conserva el id y los datos del perfil');
  else bad('ensure_profile() conserva el id y los datos del perfil', JSON.stringify(prof));
});

// ───────────────────────────────────────────────────────────────
// 3. Reglas de negocio de reservas (§6.6, §6.7)
// ───────────────────────────────────────────────────────────────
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

await inTx(async () => {
  await seedCore();
  const { member } = await seedCatalog();

  const sess = await db.query(`select id from public.service_sessions limit 1`);
  const sessionId = sess.rows[0].id;

  await db.query(
    `insert into public.bookings (booking_type, beneficiary_profile_id, service_session_id, status, attendance)
     values ('service_session', $1, $2, 'confirmed', 'pending')`,
    [member, sessionId],
  );
  ok('Reserva 1 dentro de aforo → permitida');
});

await inTx(async () => {
  await seedCore();
  const { member } = await seedCatalog();
  const sess = await db.query(`select id from public.service_sessions limit 1`);
  const sessionId = sess.rows[0].id;

  await db.query(
    `insert into public.bookings (booking_type, beneficiary_profile_id, service_session_id, status, attendance)
     values ('service_session', $1, $2, 'confirmed', 'pending')`,
    [member, sessionId],
  );

  // capacity_override = 1 → la segunda reserva excede el aforo
  await expectError(
    'Reserva que excede aforo → capacity_exceeded',
    `insert into public.bookings (booking_type, beneficiary_profile_id, service_session_id, status, attendance)
     values ('service_session', '${member}', '${sessionId}', 'confirmed', 'pending')`,
    'capacity_exceeded',
  );
});

// Conflicto de espacio (constraint EXCLUDE + trigger entre tablas)
await inTx(async () => {
  await seedCore();
  await seedCatalog();

  await db.query(`
    insert into public.spaces (slug, name, kind, capacity) values ('terraza-1','Terraza 1','terrace', 10)
    on conflict do nothing;
  `);
  const sp = await db.query(`select id from public.spaces where slug = 'terraza-1'`);
  const spaceId = sp.rows[0].id;

  await db.query(
    `insert into public.bookings (booking_type, beneficiary_profile_id, space_id, starts_at, ends_at, status)
     values ('space', (select id from public.profiles where auth_user_id = '${memberId}'), $1,
             now() + interval '3 day', now() + interval '3 day 2 hours', 'confirmed')`,
    [spaceId],
  );
  ok('Reserva de espacio → permitida');

  await expectError(
    'Reserva de espacio solapada → space_time_conflict',
    `insert into public.bookings (booking_type, beneficiary_profile_id, space_id, starts_at, ends_at, status)
     values ('space', (select id from public.profiles where auth_user_id = '${memberId}'),
             '${spaceId}', now() + interval '3 day 1 hour', now() + interval '3 day 3 hours', 'confirmed')`,
    'space_time_conflict',
  );
});

// Reserva de sesión duplicada → índice único parcial
await inTx(async () => {
  await seedCore();
  const { member } = await seedCatalog();
  const sess = await db.query(`select id from public.service_sessions limit 1`);
  const sessionId = sess.rows[0].id;

  // Aforo suficiente para que dispare el índice único, no el de aforo.
  await db.query(`update public.service_sessions set capacity_override = 5 where id = $1`, [sessionId]);

  await db.query(
    `insert into public.bookings (booking_type, beneficiary_profile_id, service_session_id, status, attendance)
     values ('service_session', $1, $2, 'confirmed', 'pending')`,
    [member, sessionId],
  );

  await expectError(
    'Duplicado en misma sesión → índice único parcial',
    `insert into public.bookings (booking_type, beneficiary_profile_id, service_session_id, status, attendance)
     values ('service_session', '${member}', '${sessionId}', 'pending', 'pending')`,
    'bookings_unique_active_session_idx',
  );
});

// Plan agotado (§6.6 validate_plan_quota)
await inTx(async () => {
  await seedCore();
  const { admin, member } = await seedCatalog();

  await db.query(
    `insert into public.plans (name, scope, sessions_included, validity_days, price_cop, max_members, is_active)
     values ('Plan Demo', 'individual', 1, 30, 0, 1, true)`,
  );
  const plan = await db.query(`select id from public.plans where name = 'Plan Demo'`);

  const svc = await db.query(`select id from public.services where slug = 'servicio-x'`);
  const sess = await db.query(`select id from public.service_sessions where service_id = $1 limit 1`, [
    svc.rows[0].id,
  ]);
  // Aforo suficiente para que no dispare capacity_exceeded antes que el plan.
  await db.query(`update public.service_sessions set capacity_override = 5 where id = $1`, [sess.rows[0].id]);

  // security invoker: exige is_admin(), así que se ejecuta como el admin.
  await asAdmin(async () => {
    await db.query(`select public.admin_assign_plan($1, $2, array[$2]::uuid[])`, [
      plan.rows[0].id,
      member,
    ]);
  });
  const upm = await db.query(
    `
    select m.id from public.user_plan_members m
    join public.user_plans up on up.id = m.user_plan_id
    where up.holder_profile_id = $1 limit 1
  `,
    [member],
  );

  await db.query(
    `insert into public.bookings (booking_type, beneficiary_profile_id, service_session_id, status, attendance, payment_status, user_plan_member_id)
     values ('service_session', $1, $2, 'confirmed', 'pending', 'covered_by_plan', $3)`,
    [member, sess.rows[0].id, upm.rows[0].id],
  );
  ok('Reserva cubierta por plan (1 de 1) → permitida');

  await expectError(
    'Reserva con plan agotado → plan_exhausted',
    `insert into public.bookings (booking_type, beneficiary_profile_id, service_session_id, status, attendance, payment_status, user_plan_member_id)
     values ('service_session', '${member}', '${sess.rows[0].id}', 'confirmed', 'pending', 'covered_by_plan', '${upm.rows[0].id}')`,
    'plan_exhausted',
  );
});

// ───────────────────────────────────────────────────────────────
// 4. RPCs admin (§9)
// ───────────────────────────────────────────────────────────────
await inTx(async () => {
  await seedCore();
  const { admin, member } = await ids();

  // Los planes se crean como owner (RLS) para que el caso mida solo el RPC.
  await db.query(`insert into public.plans (name, scope, sessions_included, validity_days, max_members)
                  values ('Plan X','individual',5,30,1), ('Plan Y','individual',5,30,1)`);
  const planX = await db.query(`select id from public.plans where name='Plan X'`);
  const planY = await db.query(`select id from public.plans where name='Plan Y'`);

  await asMember(async () => {
    await expectError(
      'admin_assign_plan() sin rol admin → forbidden',
      `select public.admin_assign_plan('${planX.rows[0].id}', '${member}', array['${member}']::uuid[])`,
      'forbidden',
    );
  });

  await asAdmin(async () => {
    const r = await db.query(`select public.admin_assign_plan($1, $2, array[$2]::uuid[])`, [
      planY.rows[0].id,
      member,
    ]);
    if (r.rows[0].admin_assign_plan) ok('admin_assign_plan() como admin → crea el user_plan');
    else bad('admin_assign_plan() como admin → crea el user_plan', JSON.stringify(r.rows[0]));
  });
});

// ───────────────────────────────────────────────────────────────
// 5. Vistas con security_invoker (§8)
// ───────────────────────────────────────────────────────────────
await inTx(async () => {
  await seedCore();
  await seedCatalog();

  await asMember(async () => {
    for (const v of ['v_booking_detail', 'v_agenda', 'v_user_plan_usage']) {
      try {
        const r = await db.query(`select count(*)::int as n from public.${v}`);
        ok(`user → SELECT desde ${v} (RLS subyacente)`, `n=${r.rows[0].n}`);
      } catch (e) {
        bad(`user → SELECT desde ${v} (RLS subyacente)`, e.message.split('\n')[0]);
      }
    }
  });

  await asAdmin(async () => {
    for (const v of ['v_booking_detail', 'v_agenda', 'v_user_plan_usage']) {
      try {
        await db.query(`select count(*)::int from public.${v}`);
        ok(`admin → SELECT desde ${v}`);
      } catch (e) {
        bad(`admin → SELECT desde ${v}`, e.message.split('\n')[0]);
      }
    }
  });
});

// ───────────────────────────────────────────────────────────────
// 6. Portafolio y espacios (1B.6, §14)
// ───────────────────────────────────────────────────────────────
await inTx(async () => {
  await seedCore();
  const { member } = await seedCatalog();

  await db.query(`
    insert into public.spaces (slug, name, kind, capacity)
    values ('sala-conflicto','Sala Conflicto','consulting_room', 8)
    on conflict do nothing;
  `);
  const sp = await db.query(`select id from public.spaces where slug = 'sala-conflicto'`);
  const spaceId = sp.rows[0].id;
  const svc = await db.query(`select id from public.services where slug = 'servicio-x'`);
  const serviceId = svc.rows[0].id;

  // Verificación 1B.6: dos sesiones en el mismo espacio y franja.
  await db.query(
    `insert into public.service_sessions (service_id, space_id, starts_at, ends_at, status)
     values ($1, $2, now() + interval '5 day', now() + interval '5 day 2 hours', 'scheduled')`,
    [serviceId, spaceId],
  );
  ok('Primera sesión en el espacio → permitida');

  await expectError(
    'Segunda sesión en mismo espacio y franja → space_time_conflict',
    `insert into public.service_sessions (service_id, space_id, starts_at, ends_at, status)
     values ('${serviceId}', '${spaceId}', now() + interval '5 day 1 hour',
             now() + interval '5 day 3 hours', 'scheduled')`,
    'space_time_conflict',
  );

  // El conflicto es por espacio, no por tiempo global: otro espacio, misma franja.
  await db.query(`
    insert into public.spaces (slug, name, kind)
    values ('sala-libre','Sala Libre','consulting_room')
    on conflict do nothing;
  `);
  const other = await db.query(`select id from public.spaces where slug = 'sala-libre'`);
  await db.query(
    `insert into public.service_sessions (service_id, space_id, starts_at, ends_at, status)
     values ($1, $2, now() + interval '5 day 1 hour', now() + interval '5 day 3 hours', 'scheduled')`,
    [serviceId, other.rows[0].id],
  );
  ok('Misma franja en otro espacio → permitida');

  // Verificación 1B.6: cambiar estado a 'cancelled' libera la franja.
  const first = await db.query(
    `select id from public.service_sessions
      where space_id = $1 and status = 'scheduled'
      order by starts_at limit 1`,
    [spaceId],
  );
  await db.query(
    `update public.service_sessions set status = 'cancelled' where id = $1`,
    [first.rows[0].id],
  );
  ok('Sesión → cancelled (sin tocar el resto de campos)');

  await db.query(
    `insert into public.service_sessions (service_id, space_id, starts_at, ends_at, status)
     values ($1, $2, now() + interval '5 day 1 hour', now() + interval '5 day 3 hours', 'scheduled')`,
    [serviceId, spaceId],
  );
  ok('Franja liberada tras cancelar → nueva sesión permitida');

  // Cancelación vía RPC con motivo (§9.3): admin, motivo y reserva asociada.
  const created = await db.query(
    `insert into public.service_sessions (service_id, starts_at, ends_at, status, capacity_override)
     values ($1, now() + interval '6 day', now() + interval '6 day 2 hours', 'scheduled', 2)
     returning id`,
    [serviceId],
  );
  const sessionId = created.rows[0].id;
  await db.query(
    `insert into public.bookings (booking_type, beneficiary_profile_id, service_session_id, status, attendance)
     values ('service_session', $1, $2, 'confirmed', 'pending')`,
    [member, sessionId],
  );

  await asMember(async () => {
    await expectError(
      'admin_cancel_service_session() sin rol admin → forbidden',
      `select public.admin_cancel_service_session('${sessionId}', 'motivo válido')`,
      'forbidden',
    );
  });

  await asAdmin(async () => {
    await expectError(
      'admin_cancel_service_session() sin motivo → cancellation_reason_required',
      `select public.admin_cancel_service_session('${sessionId}', '  x ')`,
      'cancellation_reason_required',
    );
    await expectError(
      'admin_cancel_service_session() sesión inexistente → session_not_found',
      `select public.admin_cancel_service_session('00000000-0000-0000-0000-000000000000', 'motivo válido')`,
      'session_not_found',
    );

    const r = await db.query(
      `select public.admin_cancel_service_session($1, $2) as cancelled`,
      [sessionId, 'Reprogramación del taller'],
    );
    const n = r.rows[0].cancelled;
    if (n === 1) ok('admin_cancel_service_session() → devuelve 1 reserva cancelada', `n=${n}`);
    else bad('admin_cancel_service_session() → devuelve 1 reserva cancelada', `n=${n}`);
  });

  const state = await db.query(
    `select s.status as session_status, b.status as booking_status, b.cancellation_reason
       from public.service_sessions s
       left join public.bookings b on b.service_session_id = s.id
      where s.id = $1`,
    [sessionId],
  );
  const row = state.rows[0];
  if (
    row.session_status === 'cancelled' &&
    row.booking_status === 'cancelled' &&
    row.cancellation_reason === 'Reprogramación del taller'
  ) {
    ok('Cancelación → sesión y reserva en cancelled con motivo');
  } else {
    bad('Cancelación → sesión y reserva en cancelled con motivo', JSON.stringify(row));
  }
});

// ───────────────────────────────────────────────────────────────
// 7. Campañas empresariales (1B.8, §5.8, §6.6, §12.6)
// ───────────────────────────────────────────────────────────────
await inTx(async () => {
  await seedCore();
  const { member } = await ids();

  // Un perfil con la categoría de empresa (corporate_client) y una sala
  // base para la actividad en sede.
  await db.query(`
    insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
    values ('55555555-5555-5555-5555-555555555555', 'empresa@vitalocio.com', now(), '{"full_name":"Carla Corp"}')
    on conflict do nothing;
  `);
  await db.query(`
    insert into public.profiles (auth_user_id, first_name, last_name, email, account_status, role, categories, organization_name)
    values ('55555555-5555-5555-5555-555555555555', 'Carla', 'Corp', 'empresa@vitalocio.com',
            'active', 'user', array['corporate_client']::public.user_category[], 'Andes Salud SAS')
    on conflict (auth_user_id) do nothing;
  `);
  await db.query(`
    insert into public.spaces (slug, name, kind, capacity)
    values ('sala-campana','Sala Campaña','event_space', 40)
    on conflict do nothing;
  `);

  const corp = await db.query(
    `select id from public.profiles where auth_user_id = '55555555-5555-5555-5555-555555555555'`,
  );
  const corporateId = corp.rows[0].id;
  const space = await db.query(`select id from public.spaces where slug = 'sala-campana'`);
  const spaceId = space.rows[0].id;

  await asAdmin(async () => {
    const created = await db.query(
      `insert into public.corporate_campaigns (corporate_profile_id, name, starts_on, ends_on, status)
       values ($1, 'Campaña Andes 2026', current_date, current_date + 10, 'active')
       returning id`,
      [corporateId],
    );
    const campaignId = created.rows[0].id;
    ok('Campaña con titular corporate_client → creada', campaignId);

    // Verificación 1B.8: titular sin la categoría de empresa.
    await expectError(
      'Campaña con titular sin corporate_client → campaign_owner_invalid',
      `insert into public.corporate_campaigns (corporate_profile_id, name, starts_on, ends_on)
       values ('${member}', 'Campaña Sin Empresa', current_date, current_date + 5)`,
      'campaign_owner_invalid',
    );

    await expectError(
      'Campaña con fin antes del inicio → corporate_campaigns_dates_check',
      `insert into public.corporate_campaigns (corporate_profile_id, name, starts_on, ends_on)
       values ('${corporateId}', 'Campaña Invertida', current_date + 5, current_date)`,
      'corporate_campaigns_dates_check',
    );

    // Actividad en sede (location_text) dentro del rango → permitida.
    // 15:00 UTC = 10:00 en America/Bogota, mismo día civil.
    await db.query(
      `insert into public.campaign_activities (campaign_id, title, starts_at, ends_at, location_text, status)
       values ($1, 'Jornada en la sede del cliente', current_date + 2 + interval '15 hours',
               current_date + 2 + interval '17 hours', 'Sede Andes Salud · Bogotá', 'scheduled')`,
      [campaignId],
    );
    ok('Actividad dentro del rango con ubicación → creada');

    // Verificación 1B.8: fuera del rango de la campaña.
    await expectError(
      'Actividad fuera del rango de campaña → activity_outside_campaign_range',
      `insert into public.campaign_activities (campaign_id, title, starts_at, ends_at, location_text)
       values ('${campaignId}', 'Jornada Fuera de Rango', current_date + 20 + interval '15 hours',
               current_date + 20 + interval '17 hours', 'Bogotá')`,
      'activity_outside_campaign_range',
    );

    // Verificación 1B.8: sin espacio ni ubicación.
    await expectError(
      'Actividad sin espacio ni ubicación → campaign_activities_location_check',
      `insert into public.campaign_activities (campaign_id, title, starts_at, ends_at)
       values ('${campaignId}', 'Jornada Sin Lugar', current_date + 3 + interval '15 hours',
               current_date + 3 + interval '17 hours')`,
      'campaign_activities_location_check',
    );

    // Actividad en la sala de la campaña y solape con otra en la misma sala.
    await db.query(
      `insert into public.campaign_activities (campaign_id, title, space_id, starts_at, ends_at, status)
       values ($1, 'Taller en Sala Campaña', $2, current_date + 4 + interval '15 hours',
               current_date + 4 + interval '17 hours', 'scheduled')`,
      [campaignId, spaceId],
    );
    await expectError(
      'Actividad con la sala ocupada en esa franja → space_time_conflict',
      `insert into public.campaign_activities (campaign_id, title, space_id, starts_at, ends_at, status)
       values ('${campaignId}', 'Segunda Actividad en Sala', '${spaceId}',
               current_date + 4 + interval '16 hours', current_date + 4 + interval '18 hours', 'scheduled')`,
      'space_time_conflict',
    );
  });
});

// ───────────────────────────────────────────────────────────────
// Reporte
// ───────────────────────────────────────────────────────────────
const pass = results.filter((r) => r.pass).length;
const fail = results.filter((r) => !r.pass);
console.log('\n================ RESULTADO ================');
console.log(`Migraciones aplicadas: ${files.length} · Aserciones: ${results.length} · PASS: ${pass} · FAIL: ${fail.length}`);
await db.close();
process.exit(fail.length === 0 ? 0 : 1);
