-- 0012_portal_write_rpcs.sql
-- RPCs de escritura del portal y revisión administrativa
-- Fuente: docs/specs/03-portales-usuario.md §6.2–§6.7 · §10
-- ARCHIVO GENERADO desde la especificación. Si cambia la spec, regenerar.

-- ─────────────────────────────────────────────────────────────
-- 1. Registrar intención
-- ─────────────────────────────────────────────────────────────

create or replace function public.user_record_intent(
  p_category public.user_category default null,
  p_service_id uuid default null,
  p_service_slug text default null,
  p_notes text default null,
  p_source public.intent_source default 'login'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile uuid := private.current_profile_id();
  v_service_id uuid;
  v_service_slug text;
  v_intent_id uuid;
begin
  if v_profile is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_profile and p.account_status = 'active'
  ) then
    raise exception 'profile_not_active' using errcode = '42501';
  end if;

  if p_source = 'admin' and not private.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_notes is not null and length(btrim(p_notes)) > 2000 then
    raise exception 'notes_too_long' using errcode = '23514';
  end if;

  if p_service_id is not null then
    select s.id, s.slug
      into v_service_id, v_service_slug
    from public.services s
    where s.id = p_service_id
      and s.status = 'published';

    if v_service_id is null then
      raise exception 'service_not_found' using errcode = '23503';
    end if;
  elsif p_service_slug is not null then
    select s.id, s.slug
      into v_service_id, v_service_slug
    from public.services s
    where s.slug = btrim(p_service_slug)
      and s.status = 'published';

    -- Si el servicio aún no existe o está en borrador, se conserva el slug.
    if v_service_id is null then
      v_service_slug := btrim(p_service_slug);
    end if;
  end if;

  if p_category is null
     and v_service_id is null
     and v_service_slug is null
     and (p_notes is null or length(btrim(p_notes)) = 0) then
    raise exception 'intent_target_required' using errcode = '23514';
  end if;

  -- Deduplicación: misma intención nueva en los últimos 10 minutos.
  select i.id into v_intent_id
  from public.user_intents i
  where i.profile_id = v_profile
    and i.status = 'new'
    and i.category is not distinct from p_category
    and i.service_id is not distinct from v_service_id
    and i.service_slug is not distinct from v_service_slug
    and i.created_at > now() - interval '10 minutes'
  order by i.created_at desc
  limit 1;

  if v_intent_id is not null then
    update public.user_intents
       set notes = coalesce(nullif(btrim(p_notes), ''), notes),
           updated_at = now()
     where id = v_intent_id;
    return v_intent_id;
  end if;

  insert into public.user_intents (
    profile_id, category, service_id, service_slug, notes, source
  )
  values (
    v_profile, p_category, v_service_id, v_service_slug,
    nullif(btrim(p_notes), ''), p_source
  )
  returning id into v_intent_id;

  return v_intent_id;
end;
$$;

revoke all on function public.user_record_intent(
  public.user_category, uuid, text, text, public.intent_source
) from public;
grant execute on function public.user_record_intent(
  public.user_category, uuid, text, text, public.intent_source
) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 2. Registrar o vincular dependiente
-- ─────────────────────────────────────────────────────────────

create or replace function public.user_register_dependent(
  p_first_name text,
  p_last_name text,
  p_relationship public.guardian_relationship,
  p_email text default null,
  p_phone text default null,
  p_document_type public.document_type default null,
  p_document_number text default null,
  p_birth_date date default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guardian uuid := private.current_profile_id();
  v_profile public.profiles%rowtype;
  v_by_email public.profiles%rowtype;
  v_by_document public.profiles%rowtype;
  v_relation_id uuid;
  v_created boolean := false;
  v_linked_existing boolean := false;
begin
  if v_guardian is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_guardian
      and p.account_status = 'active'
      and 'member' = any (p.categories)
  ) then
    raise exception 'category_required' using errcode = '42501';
  end if;

  if p_first_name is null or length(btrim(p_first_name)) not between 1 and 120
     or p_last_name is null or length(btrim(p_last_name)) not between 1 and 120 then
    raise exception 'dependent_name_required' using errcode = '23514';
  end if;

  if p_email is null and p_document_number is null then
    raise exception 'dependent_contact_required' using errcode = '23514';
  end if;

  if (p_document_type is null) <> (p_document_number is null) then
    raise exception 'dependent_document_pair_required' using errcode = '23514';
  end if;

  if p_email is not null then
    select * into v_by_email
    from public.profiles p
    where lower(p.email) = lower(btrim(p_email))
    order by p.created_at asc
    limit 1;
  end if;

  if p_document_number is not null then
    select * into v_by_document
    from public.profiles p
    where p.document_type = p_document_type
      and p.document_number = btrim(p_document_number)
    limit 1;
  end if;

  if v_by_email.id is not null
     and v_by_document.id is not null
     and v_by_email.id <> v_by_document.id then
    raise exception 'dependent_identity_conflict' using errcode = '23505';
  end if;

  if v_by_email.id is not null then
    v_profile := v_by_email;
  elsif v_by_document.id is not null then
    v_profile := v_by_document;
  end if;

  if v_profile.id is not null then
    if v_profile.id = v_guardian then
      raise exception 'dependent_self_link' using errcode = '23514';
    end if;

    if v_profile.account_status <> 'unclaimed'
       or v_profile.auth_user_id is not null then
      raise exception 'dependent_already_claimed' using errcode = '23505';
    end if;

    update public.profiles p
       set email = coalesce(p.email, nullif(btrim(p_email), '')),
           phone = coalesce(p.phone, nullif(btrim(p_phone), '')),
           birth_date = coalesce(p.birth_date, p_birth_date),
           notes = coalesce(p.notes, nullif(btrim(p_notes), '')),
           updated_at = now()
     where p.id = v_profile.id
     returning * into v_profile;

    v_linked_existing := true;
  else
    insert into public.profiles (
      role, categories, account_status,
      first_name, last_name, email, phone,
      document_type, document_number, birth_date, notes
    )
    values (
      'user',
      array['member']::public.user_category[],
      'unclaimed',
      btrim(p_first_name), btrim(p_last_name),
      nullif(btrim(p_email), ''), nullif(btrim(p_phone), ''),
      p_document_type, nullif(btrim(p_document_number), ''),
      p_birth_date, nullif(btrim(p_notes), '')
    )
    returning * into v_profile;

    v_created := true;
  end if;

  insert into public.guardian_relations (
    guardian_id, member_id, relationship, can_book, is_payer
  )
  values (
    v_guardian, v_profile.id, coalesce(p_relationship, 'other'), true, true
  )
  on conflict (guardian_id, member_id) do nothing
  returning id into v_relation_id;

  if v_relation_id is null then
    select g.id into v_relation_id
    from public.guardian_relations g
    where g.guardian_id = v_guardian
      and g.member_id = v_profile.id;
  end if;

  return jsonb_build_object(
    'profile_id', v_profile.id,
    'relation_id', v_relation_id,
    'created', v_created,
    'linked_existing', v_linked_existing
  );
end;
$$;

revoke all on function public.user_register_dependent(
  text, text, public.guardian_relationship, text, text,
  public.document_type, text, date, text
) from public;
grant execute on function public.user_register_dependent(
  text, text, public.guardian_relationship, text, text,
  public.document_type, text, date, text
) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 3. Reservar sesión de servicio
-- ─────────────────────────────────────────────────────────────

create or replace function public.user_book_service_session(
  p_service_session_id uuid,
  p_beneficiary_profile_id uuid default null,
  p_user_plan_member_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
  v_beneficiary uuid;
  v_session public.service_sessions%rowtype;
  v_service public.services%rowtype;
  v_member public.user_plan_members%rowtype;
  v_plan_member_id uuid;
  v_plan_name text;
  v_remaining integer;
  v_status public.booking_status;
  v_payment public.payment_status;
  v_amount integer;
  v_booking_id uuid;
  v_covered boolean := false;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_me
      and p.account_status = 'active'
      and 'member' = any (p.categories)
  ) then
    raise exception 'category_required' using errcode = '42501';
  end if;

  select * into v_session
  from public.service_sessions ss
  where ss.id = p_service_session_id;

  if not found then
    raise exception 'session_not_found' using errcode = '23503';
  end if;

  select * into v_service
  from public.services s
  where s.id = v_session.service_id;

  if v_service.status <> 'published' then
    raise exception 'service_not_published' using errcode = '23514';
  end if;

  if v_session.status <> 'scheduled' or v_session.starts_at <= now() then
    raise exception 'session_not_bookable' using errcode = '23514';
  end if;

  v_beneficiary := coalesce(p_beneficiary_profile_id, v_me);

  if v_beneficiary <> v_me and not private.can_book_for(v_beneficiary) then
    raise exception 'not_guardian' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_beneficiary
      and p.account_status <> 'suspended'
  ) then
    raise exception 'beneficiary_not_found' using errcode = '23503';
  end if;

  if p_user_plan_member_id is not null then
    select * into v_member
    from public.user_plan_members m
    where m.id = p_user_plan_member_id;

    if not found then
      raise exception 'plan_member_not_found' using errcode = '23503';
    end if;

    if v_member.member_id <> v_beneficiary then
      raise exception 'plan_member_mismatch' using errcode = '23514';
    end if;

    if v_service.price_cop = 0 or not v_service.plan_eligible then
      raise exception 'plan_not_eligible' using errcode = '23514';
    end if;

    if not exists (
      select 1
      from public.user_plan_members m
      join public.user_plans up on up.id = m.user_plan_id
      join public.plans pl on pl.id = up.plan_id
      where m.id = p_user_plan_member_id
        and up.status = 'active'
        and up.expires_on >= (now() at time zone 'America/Bogota')::date
        and pl.is_active
        and (pl.service_id is null or pl.service_id = v_service.id)
    ) then
      raise exception 'plan_not_eligible' using errcode = '23514';
    end if;

    select pl.name into v_plan_name
    from public.user_plan_members m
    join public.user_plans up on up.id = m.user_plan_id
    join public.plans pl on pl.id = up.plan_id
    where m.id = p_user_plan_member_id;

    v_plan_member_id := p_user_plan_member_id;
  elsif v_service.price_cop > 0 and v_service.plan_eligible then
    -- Selección automática: vence antes, luego inicio más antiguo.
    select m.id, pl.name
      into v_plan_member_id, v_plan_name
    from public.user_plan_members m
    join public.user_plans up on up.id = m.user_plan_id
    join public.plans pl on pl.id = up.plan_id
    where m.member_id = v_beneficiary
      and up.status = 'active'
      and up.expires_on >= (now() at time zone 'America/Bogota')::date
      and pl.is_active
      and (pl.service_id is null or pl.service_id = v_service.id)
      and up.sessions_included > (
        select count(*)
        from public.bookings b
        join public.user_plan_members m2 on m2.id = b.user_plan_member_id
        where m2.user_plan_id = up.id
          and b.status <> 'cancelled'
      )
    order by up.expires_on asc, up.starts_on asc, up.created_at asc
    limit 1;
  end if;

  if v_plan_member_id is not null then
    v_status := 'confirmed';
    v_payment := 'covered_by_plan';
    v_amount := null;
    v_covered := true;
  elsif v_service.price_cop = 0 then
    v_status := 'confirmed';
    v_payment := 'waived';
    v_amount := 0;
  else
    v_status := 'pending';
    v_payment := 'unpaid';
    v_amount := v_service.price_cop;
  end if;

  insert into public.bookings (
    booking_type, beneficiary_profile_id, service_session_id,
    status, attendance, payment_status, payment_amount_cop,
    user_plan_member_id, created_by
  )
  values (
    'service_session', v_beneficiary, p_service_session_id,
    v_status, 'pending', v_payment, v_amount,
    v_plan_member_id, v_me
  )
  returning id into v_booking_id;

  if v_plan_member_id is not null then
    select up.sessions_included - (
      select count(*)
      from public.bookings b
      join public.user_plan_members m2 on m2.id = b.user_plan_member_id
      where m2.user_plan_id = up.id
        and b.status <> 'cancelled'
    )
    into v_remaining
    from public.user_plan_members m
    join public.user_plans up on up.id = m.user_plan_id
    where m.id = v_plan_member_id;
  end if;

  return jsonb_build_object(
    'booking_id', v_booking_id,
    'status', v_status,
    'payment_status', v_payment,
    'payment_amount_cop', v_amount,
    'plan_name', v_plan_name,
    'plan_sessions_remaining', v_remaining,
    'covered_by_plan', v_covered
  );
end;
$$;

revoke all on function public.user_book_service_session(uuid, uuid, uuid) from public;
grant execute on function public.user_book_service_session(uuid, uuid, uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 4. Reservar espacio
-- ─────────────────────────────────────────────────────────────

create or replace function public.user_book_space(
  p_space_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
  v_space public.spaces%rowtype;
  v_lead integer;
  v_minutes numeric;
  v_amount integer;
  v_booking_id uuid;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_me
      and p.account_status = 'active'
      and 'host_partner' = any (p.categories)
  ) then
    raise exception 'category_required' using errcode = '42501';
  end if;

  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'space_time_invalid' using errcode = '23514';
  end if;

  select * into v_space from public.spaces s where s.id = p_space_id;

  if not found then
    raise exception 'space_not_found' using errcode = '23503';
  end if;

  if v_space.status <> 'available' then
    raise exception 'space_not_available' using errcode = '23514';
  end if;

  v_lead := private.setting_int('space_booking_min_lead_minutes', 60);
  if p_starts_at < now() + make_interval(mins => v_lead) then
    raise exception 'space_lead_time' using errcode = '23514';
  end if;

  v_minutes := extract(epoch from (p_ends_at - p_starts_at)) / 60;

  if v_minutes < v_space.min_booking_minutes then
    raise exception 'space_min_duration' using errcode = '23514';
  end if;

  if v_minutes > 10080 then
    raise exception 'space_max_duration' using errcode = '23514';
  end if;

  if v_space.price_per_hour_cop is not null then
    v_amount := ceil(v_minutes / 60.0)::integer * v_space.price_per_hour_cop;
  elsif v_space.price_per_day_cop is not null then
    v_amount := ceil(v_minutes / 1440.0)::integer * v_space.price_per_day_cop;
  end if;

  insert into public.bookings (
    booking_type, beneficiary_profile_id, space_id, starts_at, ends_at,
    status, attendance, payment_status, payment_amount_cop, notes, created_by
  )
  values (
    'space', v_me, p_space_id, p_starts_at, p_ends_at,
    'pending', 'not_applicable', 'unpaid', v_amount,
    nullif(btrim(p_notes), ''), v_me
  )
  returning id into v_booking_id;

  return jsonb_build_object(
    'booking_id', v_booking_id,
    'status', 'pending',
    'payment_status', 'unpaid',
    'payment_amount_cop', v_amount
  );
end;
$$;

revoke all on function public.user_book_space(uuid, timestamptz, timestamptz, text) from public;
grant execute on function public.user_book_space(uuid, timestamptz, timestamptz, text) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 5. Cancelar reserva
-- ─────────────────────────────────────────────────────────────

create or replace function public.user_cancel_booking(
  p_booking_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
  v_booking public.bookings%rowtype;
  v_target_start timestamptz;
  v_cutoff integer;
  v_freed boolean;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'cancellation_reason_required' using errcode = '23514';
  end if;

  select b.* into v_booking
  from public.bookings b
  where b.id = p_booking_id;

  if not found then
    raise exception 'booking_not_found' using errcode = '23503';
  end if;

  if v_booking.service_session_id is not null then
    select ss.starts_at into v_target_start
    from public.service_sessions ss
    where ss.id = v_booking.service_session_id;
  elsif v_booking.campaign_activity_id is not null then
    select ca.starts_at into v_target_start
    from public.campaign_activities ca
    where ca.id = v_booking.campaign_activity_id;
  else
    v_target_start := v_booking.starts_at;
  end if;

  if v_booking.beneficiary_profile_id <> v_me
     and v_booking.created_by is distinct from v_me
     and not private.can_book_for(v_booking.beneficiary_profile_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if v_booking.status not in ('pending', 'confirmed') then
    raise exception 'booking_not_cancellable' using errcode = '23514';
  end if;

  v_cutoff := private.setting_int(
    case
      when v_booking.booking_type = 'space'
        then 'space_cancellation_cutoff_minutes'
      else 'booking_cancellation_cutoff_minutes'
    end,
    1440
  );

  if v_target_start - now() < make_interval(mins => v_cutoff) then
    raise exception 'cancellation_window_closed' using errcode = '23514';
  end if;

  -- No se toca `attendance` aquí: el trigger `validate_booking_target`
  -- ya la normaliza (`not_applicable` para espacios, `pending` para el resto)
  -- en cualquier UPDATE de la fila.
  update public.bookings
     set status = 'cancelled',
         cancellation_reason = btrim(p_reason),
         cancelled_by_profile_id = v_me,
         cancelled_at = now()
   where id = p_booking_id;

  v_freed := v_booking.payment_status = 'covered_by_plan'
    and v_booking.user_plan_member_id is not null;

  return jsonb_build_object(
    'booking_id', p_booking_id,
    'status', 'cancelled',
    'plan_quota_freed', v_freed,
    'cutoff_minutes', v_cutoff
  );
end;
$$;

revoke all on function public.user_cancel_booking(uuid, text) from public;
grant execute on function public.user_cancel_booking(uuid, text) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 6. Revisión administrativa de intenciones
-- ─────────────────────────────────────────────────────────────

create or replace function public.admin_review_intent(
  p_intent_id uuid,
  p_status public.intent_status,
  p_admin_notes text default null,
  p_assigned_user_plan_id uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_intent public.user_intents%rowtype;
begin
  if not private.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_intent
  from public.user_intents i
  where i.id = p_intent_id
  for update;

  if not found then
    raise exception 'intent_not_found' using errcode = '23503';
  end if;

  if p_assigned_user_plan_id is not null
     and not exists (
       select 1 from public.user_plans up
       where up.id = p_assigned_user_plan_id
     ) then
    raise exception 'plan_not_found' using errcode = '23503';
  end if;

  update public.user_intents
     set status = p_status,
         admin_notes = coalesce(nullif(btrim(p_admin_notes), ''), admin_notes),
         assigned_user_plan_id = coalesce(p_assigned_user_plan_id, assigned_user_plan_id),
         reviewed_by = private.current_profile_id(),
         reviewed_at = now(),
         updated_at = now()
   where id = p_intent_id;

  return p_intent_id;
end;
$$;

revoke all on function public.admin_review_intent(
  uuid, public.intent_status, text, uuid
) from public;
grant execute on function public.admin_review_intent(
  uuid, public.intent_status, text, uuid
) to authenticated;
