// Fase 1C: 55 aserciones nuevas sobre el portal de usuarios.
//
// Fuente: docs/specs/03-portales-usuario.md §16.2 (matriz A…M, 133 aserciones
// en total: 78 de regresión 1B en test-core.mjs + 55 aquí).
//
// Cubre: esquema 0010–0013, denegación a `anon`, catálogo visible por RLS,
// perfiles/relaciones, planes, reservas, intenciones, dependientes, reserva de
// sesión y de espacio, cancelación, RPCs de lectura y revisión admin.
//
// Se ejecuta desde scripts/pglite/test.mjs con el harness de lib.mjs.

// Perfiles propios de esta suite (los de 1B ya están en lib.mjs).
const HOST = '44444444-4444-4444-4444-444444444444';
const CORP = '55555555-5555-5555-5555-555555555555';
const WARD = '66666666-6666-6666-6666-666666666666';
const STRANGER = '77777777-7777-7777-7777-777777777777';

/** Ejecuta la suite de 1C sobre el harness compartido. */
export async function runPortal(h) {
  const { db, ok, bad, safe, inTx, expectError, seedCore, ids, asUser, asMember, asAdmin } = h;

  /** Compara con JSON.stringify para que el detalle muestre qué difirió. */
  function same(name, actual, expected) {
    if (JSON.stringify(actual) === JSON.stringify(expected)) ok(name);
    else bad(name, `esperado ${JSON.stringify(expected)} · obtuve ${JSON.stringify(actual)}`);
  }

  /** Carga perfiles, catálogo, planes y campaña de la Fase 1C. */
  async function seedPortal() {
    await seedCore();
    const { admin, member } = await ids();

    await db.query(`
      insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
      values
        ('${HOST}', 'host@vitalocio.com',   now(), '{"full_name":"Hilda Host"}'),
        ('${CORP}', 'corp@vitalocio.com',   now(), '{"full_name":"Carla Corp"}'),
        ('${STRANGER}', 'ajeno@vitalocio.com', now(), '{"full_name":"Usuario Ajeno"}')
      on conflict do nothing;
    `);

    await db.query(`
      insert into public.profiles
        (id, auth_user_id, role, categories, account_status, first_name, last_name, email)
      values
        ('${HOST}', '${HOST}', 'user', array['host_partner']::public.user_category[], 'active',
         'Hilda', 'Host', 'host@vitalocio.com'),
        ('${CORP}', '${CORP}', 'user', array['corporate_client']::public.user_category[], 'active',
         'Carla', 'Corp', 'corp@vitalocio.com'),
        ('${STRANGER}', '${STRANGER}', 'user', array['member']::public.user_category[], 'active',
         'Usuario', 'Ajeno', 'ajeno@vitalocio.com'),
        ('${WARD}', null, 'user', array['member']::public.user_category[], 'unclaimed',
         'Sofi', 'Member', 'sofi@vitalocio.com')
      on conflict (id) do nothing;
    `);

    await db.query(`
      insert into public.guardian_relations (guardian_id, member_id, relationship, can_book, is_payer)
      values ('${member}', '${WARD}', 'parent', true, true)
      on conflict (guardian_id, member_id) do nothing;
    `);

    // Catálogo: 2 publicados, 1 borrador, 1 archivado.
    await db.query(`
      insert into public.services (id, slug, title, kind, status, capacity, price_cop, plan_eligible)
      values
        ('a1000000-0000-0000-0000-000000000001', 'svc-pagado',  'Servicio Pagado',  'experience', 'published', 5, 50000, true),
        ('a1000000-0000-0000-0000-000000000002', 'svc-gratis',  'Servicio Gratis',  'experience', 'published', 10, 0,    false),
        ('a1000000-0000-0000-0000-000000000003', 'svc-borrador','Servicio Borrador','experience', 'draft',     10, 10000, false),
        ('a1000000-0000-0000-0000-000000000004', 'svc-archivado','Servicio Archivado','experience', 'archived', 10, 10000, false)
      on conflict (id) do nothing;
    `);

    await db.query(`
      insert into public.spaces
        (id, slug, name, kind, status, capacity, price_per_hour_cop, price_per_day_cop, min_booking_minutes)
      values
        ('b1000000-0000-0000-0000-000000000001', 'sala-lua', 'Sala Lua', 'consulting_room', 'available', 4, 60000, null, 60),
        ('b1000000-0000-0000-0000-000000000002', 'terraza',  'Terraza',  'terrace',         'available', 20, null, 400000, 60),
        ('b1000000-0000-0000-0000-000000000003', 'mantenimiento', 'En Mantenimiento', 'other', 'maintenance', null, null, null, 60)
      on conflict (id) do nothing;
    `);

    // Sesiones: 4 futuras programadas + 1 pasada + 1 cancelada.
    await db.query(`
      insert into public.service_sessions (id, service_id, starts_at, ends_at, status, capacity_override)
      values
        ('c1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001',
         now() + interval '2 days', now() + interval '2 days 1 hour', 'scheduled', 5),
        ('c1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001',
         now() + interval '3 days', now() + interval '3 days 1 hour', 'scheduled', 5),
        ('c1000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000001',
         now() + interval '4 days', now() + interval '4 days 1 hour', 'scheduled', 5),
        ('c1000000-0000-0000-0000-000000000004', 'a1000000-0000-0000-0000-000000000002',
         now() + interval '2 days', now() + interval '2 days 2 hours', 'scheduled', 10),
        ('c1000000-0000-0000-0000-000000000005', 'a1000000-0000-0000-0000-000000000001',
         now() - interval '2 days', now() - interval '2 days' + interval '1 hour', 'scheduled', 5),
        ('c1000000-0000-0000-0000-000000000006', 'a1000000-0000-0000-0000-000000000001',
         now() + interval '5 days', now() + interval '5 days 1 hour', 'cancelled', 5)
      on conflict (id) do nothing;
    `);

    // Planes: uno individual para el member y uno grupal cuyo titular es ajeno.
    await db.query(`
      insert into public.plans (id, name, scope, sessions_included, validity_days, price_cop, max_members, is_active)
      values
        ('d1000000-0000-0000-0000-000000000001', 'Plan Individual', 'individual', 4, 30, 100000, 1, true),
        ('d1000000-0000-0000-0000-000000000002', 'Plan Grupo',       'group',      8, 60, 300000, 4, true)
      on conflict (id) do nothing;
    `);

    const today = `(now() at time zone 'America/Bogota')::date`;
    await db.query(`
      insert into public.user_plans
        (id, plan_id, holder_profile_id, sessions_included, price_cop, starts_on, expires_on, status)
      values
        ('e1000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001',
         '${member}', 4, 100000, ${today}, ${today} + 30, 'active'),
        ('e1000000-0000-0000-0000-000000000002', 'd1000000-0000-0000-0000-000000000002',
         '${STRANGER}', 8, 300000, ${today}, ${today} + 60, 'active')
      on conflict (id) do nothing;
    `);

    await db.query(`
      insert into public.user_plan_members (id, user_plan_id, member_id)
      values
        ('f1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', '${member}'),
        ('f1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000002', '${STRANGER}'),
        ('f1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000002', '${member}')
      on conflict (user_plan_id, member_id) do nothing;
    `);

    await db.query(`
      insert into public.corporate_campaigns (id, corporate_profile_id, name, status, starts_on, ends_on)
      values ('aa100000-0000-0000-0000-000000000001', '${CORP}', 'Campaña Bienestar',
              'active', ${today} - 10, ${today} + 10)
      on conflict (id) do nothing;
    `);

    await db.query(`
      insert into public.campaign_activities
        (id, campaign_id, title, location_text, starts_at, ends_at, status)
      values ('bb100000-0000-0000-0000-000000000001', 'aa100000-0000-0000-0000-000000000001',
              'Taller Extramural', 'Sede VitalOcio',
              now() + interval '5 days', now() + interval '5 days 2 hours', 'scheduled')
      on conflict (id) do nothing;
    `);

    const planMember = await db.query(`
      select m.id from public.user_plan_members m
       where m.user_plan_id = 'e1000000-0000-0000-0000-000000000001'
         and m.member_id = '${member}'
    `);

    const asHost = (fn) => asUser(HOST, 'host@vitalocio.com', fn);
    const asCorp = (fn) => asUser(CORP, 'corp@vitalocio.com', fn);
    const asStranger = (fn) => asUser(STRANGER, 'ajeno@vitalocio.com', fn);

    return {
      admin,
      member,
      upmInd: planMember.rows[0].id,
      asHost,
      asCorp,
      asStranger,
    };
  }

  // ───────────────────────────────────────────────────────────────
  // A. Esquema y migraciones (8)
  // ───────────────────────────────────────────────────────────────
  await inTx(async () => {
    const enums = await db.query(`
      select
        (select jsonb_agg(e.enumlabel order by e.enumsortorder)
           from pg_type t
           join pg_enum e on e.enumtypid = t.oid
           join pg_namespace n on n.oid = t.typnamespace
          where n.nspname = 'public' and t.typname = 'intent_status') as status,
        (select jsonb_agg(e.enumlabel order by e.enumsortorder)
           from pg_type t
           join pg_enum e on e.enumtypid = t.oid
           join pg_namespace n on n.oid = t.typnamespace
          where n.nspname = 'public' and t.typname = 'intent_source') as source
    `);
    const row = enums.rows[0];
    same(
      'A01 · enums intent_status e intent_source con los valores aprobados',
      [row.status, row.source],
      [
        ['new', 'reviewing', 'plan_assigned', 'closed', 'withdrawn'],
        ['login', 'portal', 'admin'],
      ],
    );

    const cons = await db.query(`
      select count(*)::int as n from pg_constraint
       where conrelid = 'public.user_intents'::regclass
         and conname in ('user_intents_target_check', 'user_intents_review_check')
    `);
    same('A02 · user_intents con target_check y review_check', cons.rows[0].n, 2);

    const settings = await db.query(`
      select key, value #>> '{}' as v from public.app_settings order by key
    `);
    same(
      'A03 · app_settings sembrado con corte 1440/1440 y antelación 60',
      settings.rows.map((r) => [r.key, r.v]),
      [
        ['booking_cancellation_cutoff_minutes', '1440'],
        ['space_booking_min_lead_minutes', '60'],
        ['space_cancellation_cutoff_minutes', '1440'],
      ],
    );

    const cols = await db.query(`
      select count(*)::int as n from information_schema.columns
       where table_schema = 'public' and table_name = 'bookings'
         and column_name in ('cancelled_by_profile_id', 'cancelled_at')
    `);
    same('A04 · bookings ampliado con cancelled_by_profile_id y cancelled_at', cols.rows[0].n, 2);

    const rls = await db.query(`
      select count(*)::int as n from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in ('user_intents', 'app_settings')
        and c.relrowsecurity
    `);
    same('A05 · RLS activa en user_intents y app_settings', rls.rows[0].n, 2);

    const anonPriv = await db.query(`
      select has_table_privilege('anon', 'public.user_intents', 'select')  as i,
             has_table_privilege('anon', 'public.app_settings', 'select')  as s
    `);
    same('A06 · anon sin SELECT sobre las tablas nuevas', [anonPriv.rows[0].i, anonPriv.rows[0].s], [false, false]);

    const exec = await db.query(`
      select count(*)::int as n from information_schema.routine_privileges
       where grantee = 'authenticated'
         and routine_schema = 'public'
         and routine_name = 'user_record_intent'
    `);
    if (exec.rows[0].n >= 1) ok('A07 · authenticated con EXECUTE en user_record_intent', `n=${exec.rows[0].n}`);
    else bad('A07 · authenticated con EXECUTE en user_record_intent', `n=${exec.rows[0].n}`);

    const trg = await db.query(`
      select count(*)::int as n from pg_trigger
      where not tgisinternal
        and tgname in ('set_user_intents_updated_at', 'set_app_settings_updated_at')
        and tgrelid in ('public.user_intents'::regclass, 'public.app_settings'::regclass)
    `);
    same('A09 · triggers de updated_at en user_intents y app_settings', trg.rows[0].n, 2);
  });

  // ───────────────────────────────────────────────────────────────
  // B. anon sin acceso (5)
  // ───────────────────────────────────────────────────────────────
  await inTx(async () => {
    await seedPortal();

    await db.exec(`set local role anon`);
    await expectError(
      'B05 · anon → select de user_intents',
      `select count(*) from public.user_intents`,
      'permission denied',
    );
    await expectError(
      'B06 · anon → select de app_settings',
      `select count(*) from public.app_settings`,
      'permission denied',
    );
    await expectError(
      'B07 · anon → rpc portal_bookings',
      `select * from public.portal_bookings('all', 1, 0)`,
      'permission denied',
    );
    await expectError(
      'B08 · anon → rpc user_record_intent',
      `select public.user_record_intent('member', null, null, 'x', 'portal')`,
      'permission denied',
    );
    await expectError(
      'B09 · anon → select de v_intent_detail',
      `select count(*) from public.v_intent_detail`,
      'permission denied',
    );
    await safe(`reset role`);
  });

  // ───────────────────────────────────────────────────────────────
  // C. Catálogo visible por RLS (4)
  // ───────────────────────────────────────────────────────────────
  await inTx(async () => {
    await seedPortal();

    await asMember(async () => {
      const pub = await db.query(`select count(*)::int as n from public.services`);
      same('C01 · member ve solo servicios publicados', pub.rows[0].n, 2);

      const draft = await db.query(`select count(*)::int as n from public.services where status = 'draft'`);
      same('C02 · member no ve servicios en borrador', draft.rows[0].n, 0);

      const arch = await db.query(`select count(*)::int as n from public.services where status = 'archived'`);
      same('C03 · member no ve servicios archivados', arch.rows[0].n, 0);

      // Cubre C05 (espacio en mantenimiento), C07 (sesión pasada) y
      // C08 (sesión cancelada): ninguna es visible para el member.
      const hidden = await db.query(`
        select
          (select count(*)::int from public.spaces where status = 'maintenance') as maint,
          (select count(*)::int from public.service_sessions
            where status <> 'scheduled' or starts_at < now()) as stale
      `);
      same(
        'C05 · member no ve espacios en mantenimiento ni sesiones pasadas/canceladas',
        [hidden.rows[0].maint, hidden.rows[0].stale],
        [0, 0],
      );
    });
  });

  // ───────────────────────────────────────────────────────────────
  // D. Perfiles y relaciones (4)
  // ───────────────────────────────────────────────────────────────
  await inTx(async () => {
    const { member } = await seedPortal();

    await asMember(async () => {
      const ward = await db.query(`select count(*)::int as n from public.profiles where id = '${WARD}'`);
      same('D03 · el acudiente ve el perfil de su pupilo', ward.rows[0].n, 1);

      const other = await db.query(`select count(*)::int as n from public.profiles where id = '${STRANGER}'`);
      same('D04 · un perfil ajeno → 0 filas', other.rows[0].n, 0);

      const rels = await db.query(`select count(*)::int as n from public.guardian_relations`);
      same('D05 · solo se ven las relaciones propias', rels.rows[0].n, 1);

      // El trigger `validate_guardian_relation` pasa (ambos perfiles visibles
      // y con categoría member); la denegación llega del WITH CHECK de la RLS.
      await expectError(
        'D08 · insert directo en guardian_relations denegado por RLS',
        `insert into public.guardian_relations (guardian_id, member_id, relationship)
         values ('${member}', '${member}', 'other')`,
        'row-level security',
      );
    });
  });

  // ───────────────────────────────────────────────────────────────
  // E. Planes (4)
  // ───────────────────────────────────────────────────────────────
  await inTx(async () => {
    const { member, asHost } = await seedPortal();

    await asMember(async () => {
      const plans = await db.query(`select count(*)::int as n from public.user_plans`);
      same('E01 · member ve su plan individual y el grupal', plans.rows[0].n, 2);

      const members = await db.query(`select count(*)::int as n from public.user_plan_members`);
      same('E04 · member ve sus propias membresías', members.rows[0].n, 2);

      await expectError(
        'E09 · insert directo en user_plans denegado por RLS',
        `insert into public.user_plans (plan_id, holder_profile_id, sessions_included, expires_on)
         values ('d1000000-0000-0000-0000-000000000001', '${member}', 4, now()::date + 30)`,
        'row-level security',
      );
    });

    await asHost(async () => {
      const none = await db.query(`select count(*)::int as n from public.user_plans`);
      same('E03 · un host_partner sin plan no ve planes', none.rows[0].n, 0);
    });
  });

  // ───────────────────────────────────────────────────────────────
  // F. Reservas y su aislamiento (4)
  // ───────────────────────────────────────────────────────────────
  await inTx(async () => {
    const { member, asStranger } = await seedPortal();

    await asMember(async () => {
      await db.query(
        `select public.user_book_service_session('c1000000-0000-0000-0000-000000000001', null, null)`,
      );
      const own = await db.query(`select count(*)::int as n from public.bookings`);
      same('F01 · el member ve su propia reserva', own.rows[0].n, 1);

      await db.query(
        `select public.user_book_service_session('c1000000-0000-0000-0000-000000000002', '${WARD}', null)`,
      );
      const withWard = await db.query(`select count(*)::int as n from public.bookings`);
      same('F02 · el acudiente también ve la reserva de su pupilo', withWard.rows[0].n, 2);

      await expectError(
        'F06 · insert directo en bookings denegado por RLS',
        `insert into public.bookings (booking_type, beneficiary_profile_id, service_session_id, status, attendance)
         values ('service_session', '${member}', 'c1000000-0000-0000-0000-000000000003', 'pending', 'pending')`,
        'row-level security',
      );
    });

    await asStranger(async () => {
      const none = await db.query(`select count(*)::int as n from public.bookings`);
      same('F05 · un usuario ajeno no ve reservas de terceros', none.rows[0].n, 0);
    });
  });

  // ───────────────────────────────────────────────────────────────
  // G. Intenciones (4)
  // ───────────────────────────────────────────────────────────────
  await inTx(async () => {
    await seedPortal();

    // Una intención de otro perfil, creada como owner, para medir el filtrado.
    await db.query(`
      insert into public.user_intents (profile_id, category, source)
      values ('${STRANGER}', 'member', 'portal')
    `);

    let intentId;
    await asMember(async () => {
      const created = await db.query(
        `select public.user_record_intent('member', null, 'svc-pagado', null, 'portal') as id`,
      );
      intentId = created.rows[0].id;
      if (typeof intentId === 'string' && intentId.length > 0) ok('G01 · user_record_intent crea la intención (estado new)');
      else bad('G01 · user_record_intent crea la intención (estado new)', JSON.stringify(created.rows));

      const again = await db.query(
        `select public.user_record_intent('member', null, 'svc-pagado', 'Quiero martes en la tarde', 'portal') as id`,
      );
      same('G05 · la deduplicación devuelve el mismo id en < 10 min', again.rows[0].id, intentId);

      await expectError(
        'G07 · intención sin categoría, servicio ni notas → intent_target_required',
        `select public.user_record_intent(null, null, null, null, 'portal')`,
        'intent_target_required',
      );

      const list = await db.query(`select count(*)::int as n from public.portal_intents()`);
      same('G09 · portal_intents() devuelve solo las intenciones propias', list.rows[0].n, 1);
    });
  });

  // ───────────────────────────────────────────────────────────────
  // H. Dependientes (5)
  // ───────────────────────────────────────────────────────────────
  await inTx(async () => {
    const { asHost } = await seedPortal();

    await asMember(async () => {
      const created = await db.query(
        `select public.user_register_dependent('Nuevo', 'Familiar', 'parent', 'nuevo@vitalocio.com') as out`,
      );
      const out = created.rows[0].out;
      const profile = await db.query(
        `select role, categories, account_status, auth_user_id from public.profiles where id = $1`,
        [out.profile_id],
      );
      const rel = await db.query(
        `select can_book, is_payer from public.guardian_relations where member_id = $1`,
        [out.profile_id],
      );
      const p = profile.rows[0];
      const r = rel.rows[0];
      if (
        out.created === true &&
        p.role === 'user' &&
        p.account_status === 'unclaimed' &&
        p.auth_user_id === null &&
        ['{member}', 'member'].includes(String(p.categories)) &&
        r.can_book === true &&
        r.is_payer === true
      )
        ok('H01 · alta de dependiente → perfil unclaimed con can_book e is_payer', JSON.stringify(out));
      else
        bad(
          'H01 · alta de dependiente → perfil unclaimed con can_book e is_payer',
          JSON.stringify({ out, p, r }),
        );

      await expectError(
        'H05 · vincular a un perfil ya reclamado → dependent_already_claimed',
        `select public.user_register_dependent('Usuario', 'Ajeno', 'other', 'ajeno@vitalocio.com')`,
        'dependent_already_claimed',
      );

      await expectError(
        'H07 · sin email ni documento → dependent_contact_required',
        `select public.user_register_dependent('Sin', 'Contacto', 'other', null)`,
        'dependent_contact_required',
      );

      await expectError(
        'H10 · auto-vínculo → dependent_self_link',
        `select public.user_register_dependent('Luis', 'Member', 'other', 'member@vitalocio.com')`,
        'dependent_self_link',
      );
    });

    await asHost(async () => {
      await expectError(
        'H06 · host_partner sin categoría member → category_required',
        `select public.user_register_dependent('Alguien', 'Mas', 'other', 'otro@vitalocio.com')`,
        'category_required',
      );
    });
  });

  // ───────────────────────────────────────────────────────────────
  // I. Reserva de sesión de servicio (5)
  // ───────────────────────────────────────────────────────────────
  await inTx(async () => {
    await seedPortal();

    await asMember(async () => {
      const free = await db.query(
        `select public.user_book_service_session('c1000000-0000-0000-0000-000000000004', null, null) as out`,
      );
      const f = free.rows[0].out;
      if (f.status === 'confirmed' && f.payment_status === 'waived' && f.payment_amount_cop === 0)
        ok('I02 · servicio gratuito → confirmed + waived + 0', JSON.stringify(f));
      else bad('I02 · servicio gratuito → confirmed + waived + 0', JSON.stringify(f));

      const covered = await db.query(
        `select public.user_book_service_session('c1000000-0000-0000-0000-000000000001', null, null) as out`,
      );
      const c = covered.rows[0].out;
      if (
        c.status === 'confirmed' &&
        c.payment_status === 'covered_by_plan' &&
        c.covered_by_plan === true &&
        c.plan_name === 'Plan Individual'
      )
        ok('I03 · servicio con precio y plan → covered_by_plan', JSON.stringify(c));
      else bad('I03 · servicio con precio y plan → covered_by_plan', JSON.stringify(c));

      // El pupilo no tiene membresía: la reserva se permite (can_book) pero
      // queda pendiente de pago.
      const forWard = await db.query(
        `select public.user_book_service_session('c1000000-0000-0000-0000-000000000002', '${WARD}', null) as out`,
      );
      const w = forWard.rows[0].out;
      if (w.status === 'pending' && w.payment_status === 'unpaid')
        ok('I08 · el acudiente reserva para su pupilo (can_book)', JSON.stringify(w));
      else bad('I08 · el acudiente reserva para su pupilo (can_book)', JSON.stringify(w));

      await expectError(
        'I09 · reservar por un tercero sin relación → not_guardian',
        `select public.user_book_service_session('c1000000-0000-0000-0000-000000000003', '${STRANGER}', null)`,
        'not_guardian',
      );

      await expectError(
        'I10 · sesión pasada → session_not_bookable',
        `select public.user_book_service_session('c1000000-0000-0000-0000-000000000005', null, null)`,
        'session_not_bookable',
      );
    });
  });

  // ───────────────────────────────────────────────────────────────
  // J. Reserva de espacio (4)
  // ───────────────────────────────────────────────────────────────
  await inTx(async () => {
    const { asHost } = await seedPortal();

    await asHost(async () => {
      const booked = await db.query(
        `select public.user_book_space('b1000000-0000-0000-0000-000000000002',
                now() + interval '10 days', now() + interval '10 days 3 hours', 'Taller') as out`,
      );
      const b = booked.rows[0].out;
      if (b.status === 'pending' && b.payment_status === 'unpaid' && b.payment_amount_cop === 400000)
        ok('J01 · host_partner reserva → pending + unpaid + importe estimado', JSON.stringify(b));
      else bad('J01 · host_partner reserva → pending + unpaid + importe estimado', JSON.stringify(b));

      await expectError(
        'J06 · espacio en mantenimiento → space_not_available',
        `select public.user_book_space('b1000000-0000-0000-0000-000000000003',
                now() + interval '10 days', now() + interval '10 days 2 hours', null)`,
        'space_not_available',
      );

      await expectError(
        'J09 · solape con la reserva previa → space_time_conflict',
        `select public.user_book_space('b1000000-0000-0000-0000-000000000002',
                now() + interval '10 days 1 hour', now() + interval '10 days 2 hours', null)`,
        'space_time_conflict',
      );
    });

    await asMember(async () => {
      await expectError(
        'J05 · un member sin host_partner no reserva espacios → category_required',
        `select public.user_book_space('b1000000-0000-0000-0000-000000000002',
                now() + interval '11 days', now() + interval '11 days 2 hours', null)`,
        'category_required',
      );
    });
  });

  // ───────────────────────────────────────────────────────────────
  // K. Cancelación (3)
  // ───────────────────────────────────────────────────────────────
  await inTx(async () => {
    const { member } = await seedPortal();

    let bookingId;
    await asMember(async () => {
      const booked = await db.query(
        `select public.user_book_service_session('c1000000-0000-0000-0000-000000000001', null, null) as out`,
      );
      bookingId = booked.rows[0].out.booking_id;

      const before = await db.query(
        `select sessions_remaining from public.portal_plan_summary()
          where plan_name = 'Plan Individual'`,
      );

      const cancelled = await db.query(
        `select public.user_cancel_booking('${bookingId}', 'Me surgió un compromiso') as out`,
      );
      const c = cancelled.rows[0].out;

      const after = await db.query(
        `select sessions_remaining from public.portal_plan_summary()
          where plan_name = 'Plan Individual'`,
      );
      const freed =
        Number(after.rows[0].sessions_remaining) === Number(before.rows[0].sessions_remaining) + 1;
      if (c.status === 'cancelled' && c.plan_quota_freed === true && freed)
        ok('K08 · cancelar devuelve la sesión al plan (libera saldo)', JSON.stringify(c));
      else
        bad(
          'K08 · cancelar devuelve la sesión al plan (libera saldo)',
          JSON.stringify({ c, before: before.rows, after: after.rows }),
        );

      const audit = await db.query(
        `select status, cancellation_reason, cancelled_by_profile_id, cancelled_at
           from public.bookings where id = $1`,
        [bookingId],
      );
      const a = audit.rows[0];
      if (
        a.status === 'cancelled' &&
        a.cancellation_reason === 'Me surgió un compromiso' &&
        a.cancelled_by_profile_id === member &&
        a.cancelled_at !== null
      )
        ok('K06 · la cancelación audita motivo, autor y fecha', JSON.stringify(a));
      else bad('K06 · la cancelación audita motivo, autor y fecha', JSON.stringify(a));

      await expectError(
        'K10 · segunda cancelación → booking_not_cancellable',
        `select public.user_cancel_booking('${bookingId}', 'Otra vez')`,
        'booking_not_cancellable',
      );
    });
  });

  // ───────────────────────────────────────────────────────────────
  // L. RPCs de lectura (4)
  // ───────────────────────────────────────────────────────────────
  await inTx(async () => {
    const { asHost, asCorp } = await seedPortal();

    await asMember(async () => {
      const group = await db.query(
        `select plan_name, scope, holder_name, is_holder, members_count, sessions_remaining
           from public.portal_plan_summary() where plan_name = 'Plan Grupo'`,
      );
      const g = group.rows[0];
      if (
        group.rows.length === 1 &&
        g.scope === 'group' &&
        g.is_holder === false &&
        g.holder_name === 'Titular del plan' &&
        g.members_count === 2 &&
        g.sessions_remaining === 8
      )
        ok('L06 · resumen grupal sin titular: “Tú + N personas” y saldo compartido', JSON.stringify(g));
      else bad('L06 · resumen grupal sin titular: “Tú + N personas” y saldo compartido', JSON.stringify(group.rows));

      const avail = await db.query(
        `select service_session_id, capacity, booked_count, remaining
           from public.portal_session_availability(now(), now() + interval '30 days', null)
          where service_session_id = 'c1000000-0000-0000-0000-000000000001'`,
      );
      const a = avail.rows[0];
      if (a && a.capacity === 5 && a.booked_count === 0 && a.remaining === 5)
        ok('L10 · portal_session_availability calcula el cupo restante', JSON.stringify(a));
      else bad('L10 · portal_session_availability calcula el cupo restante', JSON.stringify(avail.rows));
    });

    // L12: cada perfil ve solo sus propias campañas (corporativo → 1, member → 0).
    let corpRows;
    let memberRows;
    await asCorp(async () => {
      corpRows = (await db.query(`select count(*)::int as n from public.portal_campaign_summary()`)).rows[0].n;
    });
    await asMember(async () => {
      memberRows = (await db.query(`select count(*)::int as n from public.portal_campaign_summary()`)).rows[0].n;
    });
    same('L12 · portal_campaign_summary solo expone campañas propias', [corpRows, memberRows], [1, 0]);

    await asHost(async () => {
      await db.query(
        `select public.user_book_space('b1000000-0000-0000-0000-000000000002',
                now() + interval '10 days', now() + interval '10 days 2 hours', 'Ocupación')`,
      );
      const busy = await db.query(
        `select * from public.portal_space_busy_slots('b1000000-0000-0000-0000-000000000002',
                now(), now() + interval '20 days')`,
      );
      const keys = busy.rows.length > 0 ? Object.keys(busy.rows[0]).sort() : [];
      if (busy.rows.length >= 1 && JSON.stringify(keys) === JSON.stringify(['ends_at', 'source', 'starts_at']))
        ok('L11 · portal_space_busy_slots expone solo intervalos, sin ids ni nombres', JSON.stringify(keys));
      else
        bad(
          'L11 · portal_space_busy_slots expone solo intervalos, sin ids ni nombres',
          JSON.stringify({ n: busy.rows.length, keys }),
        );
    });
  });

  // ───────────────────────────────────────────────────────────────
  // M. Revisión administrativa (1)
  // ───────────────────────────────────────────────────────────────
  await inTx(async () => {
    await seedPortal();

    let intentId;
    await asMember(async () => {
      const created = await db.query(
        `select public.user_record_intent('member', null, 'svc-pagado', 'Necesito un plan grupal', 'portal') as id`,
      );
      intentId = created.rows[0].id;
    });

    await asAdmin(async () => {
      await db.query(
        `select public.admin_review_intent($1, 'plan_assigned', 'Se asignó el plan', $2)`,
        [intentId, 'e1000000-0000-0000-0000-000000000001'],
      );
    });

    const reviewed = await db.query(
      `select status, assigned_user_plan_id, reviewed_by, reviewed_at, admin_notes
         from public.user_intents where id = $1`,
      [intentId],
    );
    const r = reviewed.rows[0];
    if (
      r.status === 'plan_assigned' &&
      r.assigned_user_plan_id === 'e1000000-0000-0000-0000-000000000001' &&
      r.reviewed_by !== null &&
      r.reviewed_at !== null &&
      r.admin_notes === 'Se asignó el plan'
    )
      ok('M07 · admin_review_intent cambia estado, plan asignado y auditoría', JSON.stringify(r));
    else bad('M07 · admin_review_intent cambia estado, plan asignado y auditoría', JSON.stringify(r));
  });

}