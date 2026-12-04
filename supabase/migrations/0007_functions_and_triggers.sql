-- 0007_functions_and_triggers.sql
-- Funciones, triggers y reglas de negocio
-- Fuente: docs/specs/02-datos-auth-y-admin.md §6.1 Helpers private · §6.2 updated_at · §6.3 ensure_profile · §6.4 Validaciones de perfiles · §6.5 Portafolio y campañas · §6.6 Reservas, aforo y cupo · §6.7 Conflictos de espacio · §6.8 Sincronización con auth.users · §6.9 Asignación de triggers
-- ARCHIVO GENERADO desde la especificación. Si cambia la spec, regenerar.
-- Idempotencia relativa: `create or replace` / `if not exists` donde aplica
-- (los `create type` y los `create trigger` requieren base limpia: supabase db reset).

-- Perfil del usuario autenticado.
create or replace function private.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.profiles p
  where p.auth_user_id = auth.uid()
  limit 1;
$$;

-- true solo si el usuario autenticado es admin activo.
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.auth_user_id = auth.uid()
      and p.role = 'admin'
      and p.account_status = 'active'
  );
$$;

revoke all on function private.current_profile_id() from public;
revoke all on function private.is_admin() from public;
grant execute on function private.current_profile_id() to authenticated;
grant execute on function private.is_admin() to authenticated;

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.ensure_profile()
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
  v_meta jsonb;
  v_full_name text;
  v_first_name text;
  v_last_name text;
  v_profile public.profiles;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select u.email, u.email_confirmed_at, u.raw_user_meta_data
    into v_email, v_confirmed, v_meta
  from auth.users u
  where u.id = v_uid;

  if v_confirmed is null then
    raise exception 'email_not_confirmed' using errcode = '28000';
  end if;

  -- 1. Perfil ya vinculado.
  select * into v_profile
  from public.profiles p
  where p.auth_user_id = v_uid;

  if found then
    return v_profile;
  end if;

  -- 2. Reclamar un perfil unclaimed con el mismo correo verificado.
  if v_email is not null then
    update public.profiles p
       set auth_user_id = v_uid,
           account_status = 'active',
           email = coalesce(p.email, v_email),
           updated_at = now()
     where p.id = (
       select p2.id
       from public.profiles p2
       where p2.auth_user_id is null
         and p2.account_status = 'unclaimed'
         and lower(p2.email) = lower(v_email)
       order by p2.created_at asc
       limit 1
       for update
     )
     returning * into v_profile;

    if found then
      return v_profile;
    end if;
  end if;

  -- 3. Crear perfil nuevo activo.
  v_full_name := nullif(btrim(coalesce(v_meta ->> 'full_name', v_meta ->> 'name', '')), '');
  v_first_name := left(coalesce(
    nullif(split_part(v_full_name, ' ', 1), ''),
    nullif(split_part(v_email, '@', 1), ''),
    'Usuario'
  ), 120);
  v_last_name := left(coalesce(
    nullif(btrim(substr(v_full_name, length(split_part(v_full_name, ' ', 1)) + 1)), ''),
    'Pendiente'
  ), 120);

  insert into public.profiles (
    auth_user_id, role, categories, account_status, first_name, last_name, email
  )
  values (
    v_uid,
    'user',
    array['member']::public.user_category[],
    'active',
    v_first_name,
    v_last_name,
    v_email
  )
  returning * into v_profile;

  return v_profile;
end;
$$;

revoke all on function public.ensure_profile() from public;
grant execute on function public.ensure_profile() to authenticated;

-- PostgreSQL no permite subconsultas en CHECK; los duplicados se validan aquí.
create or replace function private.validate_profile_categories()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if cardinality(new.categories) <> cardinality(array(select distinct unnest(new.categories))) then
    raise exception 'profile_categories_duplicated' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function private.validate_guardian_relation()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_member_categories public.user_category[];
  v_member_status public.account_status;
  v_guardian_exists boolean;
begin
  select p.categories, p.account_status
    into v_member_categories, v_member_status
  from public.profiles p
  where p.id = new.member_id;

  if v_member_categories is null then
    raise exception 'guardian_member_not_found' using errcode = '23503';
  end if;

  if not ('member' = any (v_member_categories)) then
    raise exception 'guardian_member_category_required' using errcode = '23514';
  end if;

  if v_member_status = 'suspended' then
    raise exception 'guardian_member_suspended' using errcode = '23514';
  end if;

  select exists (select 1 from public.profiles p where p.id = new.guardian_id)
    into v_guardian_exists;

  if not v_guardian_exists then
    raise exception 'guardian_not_found' using errcode = '23503';
  end if;

  return new;
end;
$$;

create or replace function private.validate_service_host()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.host_profile_id is not null and not exists (
    select 1
    from public.profiles p
    where p.id = new.host_profile_id
      and 'host_partner' = any (p.categories)
      and p.account_status <> 'suspended'
  ) then
    raise exception 'service_host_invalid' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function private.validate_campaign_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.profiles p
    where p.id = new.corporate_profile_id
      and 'corporate_client' = any (p.categories)
      and p.account_status <> 'suspended'
  ) then
    raise exception 'campaign_owner_invalid' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function private.validate_activity_dates()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_starts_on date;
  v_ends_on date;
begin
  select c.starts_on, c.ends_on
    into v_starts_on, v_ends_on
  from public.corporate_campaigns c
  where c.id = new.campaign_id;

  if v_starts_on is null then
    raise exception 'campaign_not_found' using errcode = '23503';
  end if;

  if (new.starts_at at time zone 'America/Bogota')::date < v_starts_on
     or (new.ends_at at time zone 'America/Bogota')::date > v_ends_on then
    raise exception 'activity_outside_campaign_range' using errcode = '23514';
  end if;

  return new;
end;
$$;

create or replace function private.validate_booking_target()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category public.user_category[];
  v_account public.account_status;
  v_session_status public.session_status;
  v_activity_status public.activity_status;
  v_space_status public.space_status;
  v_min_minutes integer;
  v_plan_member uuid;
begin
  select p.categories, p.account_status
    into v_category, v_account
  from public.profiles p
  where p.id = new.beneficiary_profile_id;

  if v_category is null then
    raise exception 'booking_beneficiary_not_found' using errcode = '23503';
  end if;

  if v_account = 'suspended' then
    raise exception 'booking_beneficiary_suspended' using errcode = '23514';
  end if;

  if new.booking_type <> 'space' and not ('member' = any (v_category)) then
    raise exception 'booking_beneficiary_not_member' using errcode = '23514';
  end if;

  if new.booking_type = 'service_session' then
    select ss.status into v_session_status
    from public.service_sessions ss
    where ss.id = new.service_session_id;
    if v_session_status is null then
      raise exception 'booking_session_not_found' using errcode = '23503';
    end if;
    if v_session_status <> 'scheduled' then
      raise exception 'booking_session_not_schedulable' using errcode = '23514';
    end if;

  elsif new.booking_type = 'campaign_activity' then
    select ca.status into v_activity_status
    from public.campaign_activities ca
    where ca.id = new.campaign_activity_id;
    if v_activity_status is null then
      raise exception 'booking_activity_not_found' using errcode = '23503';
    end if;
    if v_activity_status <> 'scheduled' then
      raise exception 'booking_activity_not_schedulable' using errcode = '23514';
    end if;

  else
    select s.status, s.min_booking_minutes
      into v_space_status, v_min_minutes
    from public.spaces s
    where s.id = new.space_id;
    if v_space_status is null then
      raise exception 'booking_space_not_found' using errcode = '23503';
    end if;
    if v_space_status <> 'available' then
      raise exception 'booking_space_not_available' using errcode = '23514';
    end if;
    if new.ends_at - new.starts_at < make_interval(mins => v_min_minutes) then
      raise exception 'booking_space_min_duration' using errcode = '23514';
    end if;
  end if;

  if new.user_plan_member_id is not null then
    if new.booking_type = 'space' then
      raise exception 'plan_not_applicable_to_space' using errcode = '23514';
    end if;

    select m.member_id into v_plan_member
    from public.user_plan_members m
    where m.id = new.user_plan_member_id;

    if v_plan_member is null then
      raise exception 'booking_plan_member_not_found' using errcode = '23503';
    end if;
    if v_plan_member <> new.beneficiary_profile_id then
      raise exception 'booking_plan_member_mismatch' using errcode = '23514';
    end if;
  end if;

  -- Normaliza la asistencia según el tipo de reserva.
  if new.booking_type = 'space' then
    new.attendance := 'not_applicable';
  elsif new.attendance = 'not_applicable' then
    new.attendance := 'pending';
  end if;

  return new;
end;
$$;

create or replace function private.check_capacity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_capacity integer;
  v_count integer;
  v_status public.session_status;
  v_activity_status public.activity_status;
begin
  if new.status not in ('pending', 'confirmed') then
    return new;
  end if;

  if new.booking_type = 'service_session' then
    select coalesce(ss.capacity_override, s.capacity), ss.status
      into v_capacity, v_status
    from public.service_sessions ss
    join public.services s on s.id = ss.service_id
    where ss.id = new.service_session_id
    for update of ss;

    if v_status <> 'scheduled' then
      raise exception 'session_not_schedulable' using errcode = '23514';
    end if;

    select count(*) into v_count
    from public.bookings b
    where b.booking_type = 'service_session'
      and b.service_session_id = new.service_session_id
      and b.status <> 'cancelled'
      and b.id <> new.id;

  elsif new.booking_type = 'campaign_activity' then
    select ca.capacity, ca.status
      into v_capacity, v_activity_status
    from public.campaign_activities ca
    where ca.id = new.campaign_activity_id
    for update;

    if v_activity_status <> 'scheduled' then
      raise exception 'activity_not_schedulable' using errcode = '23514';
    end if;

    select count(*) into v_count
    from public.bookings b
    where b.booking_type = 'campaign_activity'
      and b.campaign_activity_id = new.campaign_activity_id
      and b.status <> 'cancelled'
      and b.id <> new.id;

  else
    return new;
  end if;

  if v_capacity is not null and v_count >= v_capacity then
    raise exception 'capacity_exceeded' using errcode = '23514';
  end if;

  return new;
end;
$$;

create or replace function private.validate_plan_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan_id uuid;
  v_member_id uuid;
  v_included integer;
  v_expires date;
  v_plan_status public.plan_assignment_status;
  v_used integer;
begin
  if new.payment_status <> 'covered_by_plan' or new.status = 'cancelled' then
    return new;
  end if;

  select m.member_id, up.id, up.sessions_included, up.expires_on, up.status
    into v_member_id, v_plan_id, v_included, v_expires, v_plan_status
  from public.user_plan_members m
  join public.user_plans up on up.id = m.user_plan_id
  where m.id = new.user_plan_member_id
  for update of up;

  if v_member_id is null then
    raise exception 'plan_member_not_found' using errcode = '23503';
  end if;

  if v_member_id <> new.beneficiary_profile_id then
    raise exception 'plan_member_mismatch' using errcode = '23514';
  end if;

  if v_plan_status <> 'active'
     or v_expires < (now() at time zone 'America/Bogota')::date then
    raise exception 'plan_not_active' using errcode = '23514';
  end if;

  select count(*) into v_used
  from public.bookings b
  join public.user_plan_members m on m.id = b.user_plan_member_id
  where m.user_plan_id = v_plan_id
    and b.status <> 'cancelled'
    and b.id <> new.id;

  if v_used >= v_included then
    raise exception 'plan_exhausted' using errcode = '23514';
  end if;

  return new;
end;
$$;

create or replace function private.validate_booking_status_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.booking_type <> 'space'
     and new.attendance <> 'pending'
     and new.status not in ('confirmed', 'completed') then
    raise exception 'attendance_requires_confirmed_booking' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    return new;
  end if;

  if new.status = old.status then
    return new;
  end if;

  if old.status in ('cancelled', 'completed', 'no_show') then
    raise exception 'booking_status_final' using errcode = '23514';
  end if;

  if old.status = 'pending' and new.status in ('confirmed', 'cancelled') then
    return new;
  end if;

  if old.status = 'confirmed' and new.status in ('completed', 'no_show', 'cancelled') then
    return new;
  end if;

  raise exception 'booking_status_invalid_transition' using errcode = '23514';
end;
$$;

create or replace function private.enforce_plan_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_max integer;
  v_count integer;
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = new.member_id and 'member' = any (p.categories)
  ) then
    raise exception 'plan_member_category_required' using errcode = '23514';
  end if;

  select p.max_members into v_max
  from public.user_plans up
  join public.plans p on p.id = up.plan_id
  where up.id = new.user_plan_id
  for update of up;

  select count(*) into v_count
  from public.user_plan_members m
  where m.user_plan_id = new.user_plan_id
    and m.id <> new.id;

  if v_max is not null and v_count >= v_max then
    raise exception 'plan_max_members_exceeded' using errcode = '23514';
  end if;

  return new;
end;
$$;

create or replace function private.assert_space_free()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_space uuid;
  v_from timestamptz;
  v_to timestamptz;
  v_conflict boolean;
begin
  if tg_table_name = 'service_sessions' then
    if new.status <> 'scheduled' then return new; end if;
    v_space := new.space_id; v_from := new.starts_at; v_to := new.ends_at;
  elsif tg_table_name = 'campaign_activities' then
    if new.status <> 'scheduled' then return new; end if;
    v_space := new.space_id; v_from := new.starts_at; v_to := new.ends_at;
  elsif tg_table_name = 'bookings' then
    if new.booking_type <> 'space' or new.status not in ('pending', 'confirmed') then
      return new;
    end if;
    v_space := new.space_id; v_from := new.starts_at; v_to := new.ends_at;
  else
    return new;
  end if;

  if v_space is null then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_space::text, 0));

  select exists (
    select 1
    from public.service_sessions ss
    where ss.space_id = v_space
      and ss.status = 'scheduled'
      and (tg_table_name <> 'service_sessions' or ss.id <> new.id)
      and tstzrange(ss.starts_at, ss.ends_at, '[)')
          && tstzrange(v_from, v_to, '[)')
  ) or exists (
    select 1
    from public.campaign_activities ca
    where ca.space_id = v_space
      and ca.status = 'scheduled'
      and (tg_table_name <> 'campaign_activities' or ca.id <> new.id)
      and tstzrange(ca.starts_at, ca.ends_at, '[)')
          && tstzrange(v_from, v_to, '[)')
  ) or exists (
    select 1
    from public.bookings b
    where b.booking_type = 'space'
      and b.status in ('pending', 'confirmed')
      and b.space_id = v_space
      and (tg_table_name <> 'bookings' or b.id <> new.id)
      and tstzrange(b.starts_at, b.ends_at, '[)')
          && tstzrange(v_from, v_to, '[)')
  ) into v_conflict;

  if v_conflict then
    raise exception 'space_time_conflict' using errcode = '23P01';
  end if;

  return new;
end;
$$;

create or replace function private.sync_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    update public.profiles p
       set auth_user_id = null,
           account_status = 'unclaimed',
           updated_at = now()
     where p.auth_user_id = old.id;
    return old;
  end if;

  if new.email is distinct from old.email and new.email is not null then
    update public.profiles p
       set email = new.email,
           updated_at = now()
     where p.auth_user_id = new.id
       and not exists (
         select 1 from public.profiles q
         where q.id <> p.id and lower(q.email) = lower(new.email)
       );
  end if;

  return new;
end;
$$;

create trigger on_auth_user_updated
  after update of email on auth.users
  for each row execute function private.sync_auth_user();

create trigger on_auth_user_deleted
  after delete on auth.users
  for each row execute function private.sync_auth_user();

create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

create trigger set_guardian_relations_updated_at
  before update on public.guardian_relations
  for each row execute function private.set_updated_at();

create trigger set_spaces_updated_at
  before update on public.spaces
  for each row execute function private.set_updated_at();

create trigger set_services_updated_at
  before update on public.services
  for each row execute function private.set_updated_at();

create trigger set_service_sessions_updated_at
  before update on public.service_sessions
  for each row execute function private.set_updated_at();

create trigger set_plans_updated_at
  before update on public.plans
  for each row execute function private.set_updated_at();

create trigger set_user_plans_updated_at
  before update on public.user_plans
  for each row execute function private.set_updated_at();

create trigger set_corporate_campaigns_updated_at
  before update on public.corporate_campaigns
  for each row execute function private.set_updated_at();

create trigger set_campaign_activities_updated_at
  before update on public.campaign_activities
  for each row execute function private.set_updated_at();

create trigger set_bookings_updated_at
  before update on public.bookings
  for each row execute function private.set_updated_at();

-- Validaciones
create trigger validate_profile_categories
  before insert or update on public.profiles
  for each row execute function private.validate_profile_categories();

create trigger validate_guardian_relation
  before insert or update on public.guardian_relations
  for each row execute function private.validate_guardian_relation();

create trigger validate_service_host
  before insert or update on public.services
  for each row execute function private.validate_service_host();

create trigger validate_campaign_owner
  before insert or update on public.corporate_campaigns
  for each row execute function private.validate_campaign_owner();

create trigger validate_activity_dates
  before insert or update on public.campaign_activities
  for each row execute function private.validate_activity_dates();

create trigger validate_booking_target
  before insert or update on public.bookings
  for each row execute function private.validate_booking_target();

create trigger check_booking_capacity
  before insert or update of status, service_session_id, campaign_activity_id
  on public.bookings
  for each row execute function private.check_capacity();

create trigger validate_booking_plan_quota
  before insert or update of status, user_plan_member_id, payment_status
  on public.bookings
  for each row execute function private.validate_plan_quota();

create trigger validate_booking_status_transition
  before insert or update of status, attendance
  on public.bookings
  for each row execute function private.validate_booking_status_transition();

create trigger enforce_plan_scope
  before insert or update on public.user_plan_members
  for each row execute function private.enforce_plan_scope();

-- Conflictos de espacio (cruce entre tablas)
create trigger assert_space_free_sessions
  before insert or update of space_id, starts_at, ends_at, status
  on public.service_sessions
  for each row execute function private.assert_space_free();

create trigger assert_space_free_activities
  before insert or update of space_id, starts_at, ends_at, status
  on public.campaign_activities
  for each row execute function private.assert_space_free();

create trigger assert_space_free_bookings
  before insert or update of space_id, starts_at, ends_at, status, booking_type
  on public.bookings
  for each row execute function private.assert_space_free();
