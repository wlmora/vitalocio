-- 0013_portal_views_and_read_rpcs.sql
-- RPCs de lectura enriquecida y vista de intenciones
-- Fuente: docs/specs/03-portales-usuario.md §8 · §9
-- ARCHIVO GENERADO desde la especificación. Si cambia la spec, regenerar.

-- ─────────────────────────────────────────────────────────────
-- 1. Historial y próximas reservas
-- ─────────────────────────────────────────────────────────────

create or replace function public.portal_bookings(
  p_scope text default 'upcoming',
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  booking_id uuid,
  booking_type public.booking_type,
  status public.booking_status,
  attendance public.attendance_status,
  payment_status public.payment_status,
  payment_amount_cop integer,
  beneficiary_profile_id uuid,
  beneficiary_name text,
  is_beneficiary boolean,
  created_by_name text,
  service_title text,
  session_starts_at timestamptz,
  session_ends_at timestamptz,
  activity_title text,
  activity_starts_at timestamptz,
  activity_ends_at timestamptz,
  space_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  plan_name text,
  cancellation_reason text,
  cancelled_at timestamptz,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
  v_limit integer;
  v_offset integer;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_scope not in ('upcoming', 'history', 'space', 'all') then
    raise exception 'invalid_scope' using errcode = '23514';
  end if;

  v_limit := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset := greatest(coalesce(p_offset, 0), 0);

  return query
  with base as (
    select
      b.id as booking_id,
      b.booking_type,
      b.status,
      b.attendance,
      b.payment_status,
      b.payment_amount_cop,
      b.beneficiary_profile_id,
      btrim(bp.first_name || ' ' || bp.last_name) as beneficiary_name,
      b.beneficiary_profile_id = v_me as is_beneficiary,
      case
        when cb.id is null then null
        else btrim(cb.first_name || ' ' || cb.last_name)
      end as created_by_name,
      s.title as service_title,
      ss.starts_at as session_starts_at,
      ss.ends_at as session_ends_at,
      ca.title as activity_title,
      ca.starts_at as activity_starts_at,
      ca.ends_at as activity_ends_at,
      sp.name as space_name,
      coalesce(ss.starts_at, ca.starts_at, b.starts_at) as effective_starts_at,
      coalesce(ss.ends_at, ca.ends_at, b.ends_at) as effective_ends_at,
      pl.name as plan_name,
      b.cancellation_reason,
      b.cancelled_at,
      b.created_at
    from public.bookings b
    join public.profiles bp on bp.id = b.beneficiary_profile_id
    left join public.service_sessions ss on ss.id = b.service_session_id
    left join public.services s on s.id = ss.service_id
    left join public.campaign_activities ca on ca.id = b.campaign_activity_id
    left join public.spaces sp on sp.id = coalesce(b.space_id, ss.space_id, ca.space_id)
    left join public.user_plan_members upm on upm.id = b.user_plan_member_id
    left join public.user_plans up on up.id = upm.user_plan_id
    left join public.plans pl on pl.id = up.plan_id
    left join public.profiles cb on cb.id = b.created_by
    where (
      b.beneficiary_profile_id = v_me
      or b.created_by = v_me
      or private.can_book_for(b.beneficiary_profile_id)
    )
    and (
      p_scope = 'all'
      or (
        p_scope = 'upcoming'
        and b.status in ('pending', 'confirmed')
        and coalesce(ss.starts_at, ca.starts_at, b.starts_at) >= now()
      )
      or (
        p_scope = 'history'
        and (
          b.status in ('completed', 'no_show', 'cancelled')
          or coalesce(ss.starts_at, ca.starts_at, b.starts_at) < now()
        )
      )
      or (p_scope = 'space' and b.booking_type = 'space')
    )
  )
  select
    base.booking_id,
    base.booking_type,
    base.status,
    base.attendance,
    base.payment_status,
    base.payment_amount_cop,
    base.beneficiary_profile_id,
    base.beneficiary_name,
    base.is_beneficiary,
    base.created_by_name,
    base.service_title,
    base.session_starts_at,
    base.session_ends_at,
    base.activity_title,
    base.activity_starts_at,
    base.activity_ends_at,
    base.space_name,
    base.effective_starts_at as starts_at,
    base.effective_ends_at as ends_at,
    base.plan_name,
    base.cancellation_reason,
    base.cancelled_at,
    base.created_at
  from base
  order by
    case when p_scope = 'upcoming' then base.effective_starts_at end asc nulls last,
    case when p_scope <> 'upcoming' then base.effective_starts_at end desc nulls last
  limit v_limit
  offset v_offset;
end;
$$;

revoke all on function public.portal_bookings(text, integer, integer) from public;
grant execute on function public.portal_bookings(text, integer, integer) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 2. Resumen de planes
-- ─────────────────────────────────────────────────────────────

create or replace function public.portal_plan_summary()
returns table (
  user_plan_id uuid,
  plan_name text,
  scope public.plan_scope,
  holder_name text,
  is_holder boolean,
  sessions_included integer,
  sessions_used integer,
  sessions_remaining integer,
  starts_on date,
  expires_on date,
  plan_status public.plan_assignment_status,
  effective_status text,
  members_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  return query
  select
    up.id,
    pl.name,
    pl.scope,
    case
      when private.can_view_profile(up.holder_profile_id)
        then btrim(h.first_name || ' ' || h.last_name)
      else 'Titular del plan'
    end,
    up.holder_profile_id = v_me,
    up.sessions_included,
    coalesce(u.sessions_used, 0)::integer,
    (up.sessions_included - coalesce(u.sessions_used, 0))::integer,
    up.starts_on,
    up.expires_on,
    up.status,
    case
      when up.status = 'cancelled' then 'cancelled'
      when up.expires_on < (now() at time zone 'America/Bogota')::date then 'expired'
      when coalesce(u.sessions_used, 0) >= up.sessions_included then 'exhausted'
      else 'active'
    end,
    coalesce(u.members_count, 0)::integer
  from public.user_plans up
  join public.plans pl on pl.id = up.plan_id
  join public.profiles h on h.id = up.holder_profile_id
  left join lateral (
    select
      (
        select count(*)
        from public.bookings b
        join public.user_plan_members m on m.id = b.user_plan_member_id
        where m.user_plan_id = up.id
          and b.status <> 'cancelled'
      ) as sessions_used,
      (
        select count(*)
        from public.user_plan_members m
        where m.user_plan_id = up.id
      ) as members_count
  ) u on true
  where up.holder_profile_id = v_me
     or exists (
       select 1
       from public.user_plan_members m
       where m.user_plan_id = up.id
         and (
           m.member_id = v_me
           or private.can_book_for(m.member_id)
         )
     )
  order by up.expires_on asc, up.created_at asc;
end;
$$;

revoke all on function public.portal_plan_summary() from public;
grant execute on function public.portal_plan_summary() to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 3. Opciones de plan para un beneficiario
-- ─────────────────────────────────────────────────────────────

create or replace function public.portal_plan_options(
  p_beneficiary_profile_id uuid default null,
  p_service_id uuid default null
)
returns table (
  user_plan_member_id uuid,
  user_plan_id uuid,
  plan_name text,
  scope public.plan_scope,
  sessions_included integer,
  sessions_used integer,
  sessions_remaining integer,
  expires_on date
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
  v_beneficiary uuid;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  v_beneficiary := coalesce(p_beneficiary_profile_id, v_me);

  if v_beneficiary <> v_me and not private.can_book_for(v_beneficiary) then
    raise exception 'not_guardian' using errcode = '42501';
  end if;

  return query
  select
    m.id,
    up.id,
    pl.name,
    pl.scope,
    up.sessions_included,
    coalesce(u.sessions_used, 0)::integer,
    (up.sessions_included - coalesce(u.sessions_used, 0))::integer,
    up.expires_on
  from public.user_plan_members m
  join public.user_plans up on up.id = m.user_plan_id
  join public.plans pl on pl.id = up.plan_id
  left join lateral (
    select count(*) as sessions_used
    from public.bookings b
    join public.user_plan_members m2 on m2.id = b.user_plan_member_id
    where m2.user_plan_id = up.id
      and b.status <> 'cancelled'
  ) u on true
  where m.member_id = v_beneficiary
    and up.status = 'active'
    and up.expires_on >= (now() at time zone 'America/Bogota')::date
    and pl.is_active
    and (p_service_id is null or pl.service_id is null or pl.service_id = p_service_id)
    and up.sessions_included > coalesce(u.sessions_used, 0)
  order by up.expires_on asc, up.starts_on asc, up.created_at asc;
end;
$$;

revoke all on function public.portal_plan_options(uuid, uuid) from public;
grant execute on function public.portal_plan_options(uuid, uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 4. Disponibilidad de sesiones
-- ─────────────────────────────────────────────────────────────

create or replace function public.portal_session_availability(
  p_from timestamptz default now(),
  p_to timestamptz default now() + interval '90 days',
  p_service_id uuid default null
)
returns table (
  service_session_id uuid,
  service_id uuid,
  service_title text,
  service_kind public.service_kind,
  starts_at timestamptz,
  ends_at timestamptz,
  space_name text,
  capacity integer,
  booked_count integer,
  remaining integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_to <= p_from then
    raise exception 'invalid_range' using errcode = '23514';
  end if;

  if p_to - p_from > interval '90 days' then
    raise exception 'range_too_large' using errcode = '23514';
  end if;

  return query
  select
    ss.id,
    s.id,
    s.title,
    s.kind,
    ss.starts_at,
    ss.ends_at,
    sp.name,
    coalesce(ss.capacity_override, s.capacity),
    coalesce(b.booked_count, 0)::integer,
    case
      when coalesce(ss.capacity_override, s.capacity) is null then null
      else greatest(
        coalesce(ss.capacity_override, s.capacity) - coalesce(b.booked_count, 0),
        0
      )::integer
    end
  from public.service_sessions ss
  join public.services s on s.id = ss.service_id
  left join public.spaces sp on sp.id = ss.space_id
  left join lateral (
    select count(*) as booked_count
    from public.bookings b
    where b.service_session_id = ss.id
      and b.status <> 'cancelled'
  ) b on true
  where ss.status = 'scheduled'
    and ss.starts_at >= p_from
    and ss.starts_at < p_to
    and s.status = 'published'
    and (p_service_id is null or s.id = p_service_id)
  order by ss.starts_at asc;
end;
$$;

revoke all on function public.portal_session_availability(timestamptz, timestamptz, uuid) from public;
grant execute on function public.portal_session_availability(timestamptz, timestamptz, uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 5. Franjas ocupadas de un espacio
-- ─────────────────────────────────────────────────────────────

create or replace function public.portal_space_busy_slots(
  p_space_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
returns table (
  source text,
  starts_at timestamptz,
  ends_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
  v_status public.space_status;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_to <= p_from then
    raise exception 'invalid_range' using errcode = '23514';
  end if;

  if p_to - p_from > interval '31 days' then
    raise exception 'range_too_large' using errcode = '23514';
  end if;

  select s.status into v_status
  from public.spaces s
  where s.id = p_space_id;

  if v_status is null then
    raise exception 'space_not_found' using errcode = '23503';
  end if;

  if v_status <> 'available' then
    raise exception 'space_not_available' using errcode = '23514';
  end if;

  return query
  select 'service_session'::text, ss.starts_at, ss.ends_at
  from public.service_sessions ss
  where ss.space_id = p_space_id
    and ss.status = 'scheduled'
    and ss.starts_at < p_to
    and ss.ends_at > p_from
  union all
  select 'campaign_activity'::text, ca.starts_at, ca.ends_at
  from public.campaign_activities ca
  where ca.space_id = p_space_id
    and ca.status = 'scheduled'
    and ca.starts_at < p_to
    and ca.ends_at > p_from
  union all
  select 'booking'::text, b.starts_at, b.ends_at
  from public.bookings b
  where b.space_id = p_space_id
    and b.booking_type = 'space'
    and b.status in ('pending', 'confirmed')
    and b.starts_at < p_to
    and b.ends_at > p_from
  order by starts_at asc;
end;
$$;

revoke all on function public.portal_space_busy_slots(uuid, timestamptz, timestamptz) from public;
grant execute on function public.portal_space_busy_slots(uuid, timestamptz, timestamptz) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 6. Resumen corporativo
-- ─────────────────────────────────────────────────────────────

create or replace function public.portal_campaign_summary()
returns table (
  campaign_id uuid,
  campaign_name text,
  campaign_status public.campaign_status,
  campaign_starts_on date,
  campaign_ends_on date,
  campaign_description text,
  activity_id uuid,
  activity_title text,
  activity_status public.activity_status,
  activity_starts_at timestamptz,
  activity_ends_at timestamptz,
  location_name text,
  service_title text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_me
      and p.account_status = 'active'
      and 'corporate_client' = any (p.categories)
  ) then
    return;
  end if;

  return query
  select
    c.id,
    c.name,
    c.status,
    c.starts_on,
    c.ends_on,
    c.description,
    ca.id,
    ca.title,
    ca.status,
    ca.starts_at,
    ca.ends_at,
    coalesce(sp.name, ca.location_text),
    s.title
  from public.corporate_campaigns c
  left join public.campaign_activities ca on ca.campaign_id = c.id
  left join public.spaces sp on sp.id = ca.space_id
  left join public.services s on s.id = ca.service_id
  where c.corporate_profile_id = v_me
  order by c.starts_on desc, ca.starts_at asc;
end;
$$;

revoke all on function public.portal_campaign_summary() from public;
grant execute on function public.portal_campaign_summary() to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 7. Intenciones propias
-- ─────────────────────────────────────────────────────────────

create or replace function public.portal_intents()
returns table (
  intent_id uuid,
  category public.user_category,
  service_title text,
  service_slug text,
  notes text,
  status public.intent_status,
  source public.intent_source,
  assigned_plan_name text,
  reviewed_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  return query
  select
    i.id,
    i.category,
    s.title,
    coalesce(s.slug, i.service_slug),
    i.notes,
    i.status,
    i.source,
    pl.name,
    i.reviewed_at,
    i.created_at,
    i.updated_at
  from public.user_intents i
  left join public.services s on s.id = i.service_id
  left join public.user_plans up on up.id = i.assigned_user_plan_id
  left join public.plans pl on pl.id = up.plan_id
  where i.profile_id = v_me
  order by i.created_at desc;
end;
$$;

revoke all on function public.portal_intents() from public;
grant execute on function public.portal_intents() to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 8. Vista de intenciones para administración
-- ─────────────────────────────────────────────────────────────

create or replace view public.v_intent_detail
with (security_invoker = on)
as
select
  i.id,
  i.profile_id,
  btrim(p.first_name || ' ' || p.last_name) as profile_name,
  p.email as profile_email,
  i.category,
  i.service_id,
  s.title as service_title,
  coalesce(s.slug, i.service_slug) as service_slug,
  i.notes,
  i.source,
  i.status,
  i.admin_notes,
  i.assigned_user_plan_id,
  pl.name as assigned_plan_name,
  i.reviewed_by,
  case
    when rb.id is null then null
    else btrim(rb.first_name || ' ' || rb.last_name)
  end as reviewed_by_name,
  i.reviewed_at,
  i.created_at,
  i.updated_at
from public.user_intents i
join public.profiles p on p.id = i.profile_id
left join public.services s on s.id = i.service_id
left join public.user_plans up on up.id = i.assigned_user_plan_id
left join public.plans pl on pl.id = up.plan_id
left join public.profiles rb on rb.id = i.reviewed_by;

grant select on public.v_intent_detail to authenticated;
revoke all on public.v_intent_detail from anon;
