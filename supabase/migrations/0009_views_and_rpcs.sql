-- 0009_views_and_rpcs.sql
-- Vistas de apoyo y RPCs transaccionales del administrador
-- Fuente: docs/specs/02-datos-auth-y-admin.md §8.1 v_booking_detail · §8.2 v_agenda · §8.3 v_user_plan_usage (+ grants) · §9.1 admin_assign_plan · §9.2 admin_create_group_booking · §9.3 admin_cancel_service_session
-- ARCHIVO GENERADO desde la especificación. Si cambia la spec, regenerar.
-- Idempotencia relativa: `create or replace` / `if not exists` donde aplica
-- (los `create type` y los `create trigger` requieren base limpia: supabase db reset).

create or replace view public.v_booking_detail
with (security_invoker = on)
as
select
  b.id,
  b.booking_type,
  b.status,
  b.attendance,
  b.payment_status,
  b.payment_amount_cop,
  b.notes,
  b.cancellation_reason,
  b.reschedule_count,
  b.created_at,
  b.updated_at,
  p.id            as beneficiary_id,
  btrim(p.first_name || ' ' || p.last_name) as beneficiary_name,
  p.email         as beneficiary_email,
  s.id            as service_id,
  s.title         as service_title,
  ss.id           as service_session_id,
  ss.starts_at    as session_starts_at,
  ss.ends_at      as session_ends_at,
  ca.id           as campaign_activity_id,
  ca.title        as activity_title,
  ca.starts_at    as activity_starts_at,
  ca.ends_at      as activity_ends_at,
  camp.id         as campaign_id,
  camp.name       as campaign_name,
  sp.id           as space_id,
  sp.name         as space_name,
  coalesce(ss.starts_at, ca.starts_at, b.starts_at) as starts_at,
  coalesce(ss.ends_at, ca.ends_at, b.ends_at)     as ends_at,
  up.id           as user_plan_id,
  pl.name         as plan_name
from public.bookings b
join public.profiles p on p.id = b.beneficiary_profile_id
left join public.service_sessions ss on ss.id = b.service_session_id
left join public.services s on s.id = ss.service_id
left join public.campaign_activities ca on ca.id = b.campaign_activity_id
left join public.corporate_campaigns camp on camp.id = ca.campaign_id
left join public.spaces sp on sp.id = coalesce(b.space_id, ss.space_id, ca.space_id)
left join public.user_plan_members upm on upm.id = b.user_plan_member_id
left join public.user_plans up on up.id = upm.user_plan_id
left join public.plans pl on pl.id = up.plan_id;

create or replace view public.v_agenda
with (security_invoker = on)
as
select
  'service_session'::text as item_type,
  ss.id                    as item_id,
  ss.starts_at,
  ss.ends_at,
  ss.status::text          as status,
  s.title                  as title,
  sp.name                  as space_name,
  ss.space_id,
  ss.id                    as service_session_id,
  null::uuid               as campaign_activity_id,
  null::uuid               as booking_id
from public.service_sessions ss
join public.services s on s.id = ss.service_id
left join public.spaces sp on sp.id = ss.space_id

union all

select
  'campaign_activity'::text,
  ca.id,
  ca.starts_at,
  ca.ends_at,
  ca.status::text,
  ca.title,
  sp.name,
  ca.space_id,
  null::uuid,
  ca.id,
  null::uuid
from public.campaign_activities ca
left join public.spaces sp on sp.id = ca.space_id

union all

select
  'space_booking'::text,
  b.id,
  b.starts_at,
  b.ends_at,
  b.status::text,
  'Reserva de espacio'::text,
  sp.name,
  b.space_id,
  null::uuid,
  null::uuid,
  b.id
from public.bookings b
join public.spaces sp on sp.id = b.space_id
where b.booking_type = 'space'
  and b.status in ('pending', 'confirmed');

create or replace view public.v_user_plan_usage
with (security_invoker = on)
as
select
  up.id,
  up.plan_id,
  pl.name        as plan_name,
  pl.scope,
  up.holder_profile_id,
  btrim(h.first_name || ' ' || h.last_name) as holder_name,
  up.sessions_included,
  up.starts_on,
  up.expires_on,
  up.status,
  coalesce(u.members_count, 0)  as members_count,
  coalesce(u.sessions_used, 0)  as sessions_used,
  up.sessions_included - coalesce(u.sessions_used, 0) as sessions_remaining,
  case
    when up.status = 'cancelled' then 'cancelled'
    when up.expires_on < (now() at time zone 'America/Bogota')::date then 'expired'
    when coalesce(u.sessions_used, 0) >= up.sessions_included then 'exhausted'
    else 'active'
  end as effective_status
from public.user_plans up
join public.plans pl on pl.id = up.plan_id
join public.profiles h on h.id = up.holder_profile_id
left join lateral (
  select
    (select count(*) from public.user_plan_members m where m.user_plan_id = up.id) as members_count,
    (select count(*)
       from public.bookings b
       join public.user_plan_members m on m.id = b.user_plan_member_id
      where m.user_plan_id = up.id
        and b.status <> 'cancelled') as sessions_used
) u on true;

grant select on public.v_booking_detail, public.v_agenda, public.v_user_plan_usage
  to authenticated;
revoke all on public.v_booking_detail, public.v_agenda, public.v_user_plan_usage
  from anon;

create or replace function public.admin_assign_plan(
  p_plan_id uuid,
  p_holder_profile_id uuid,
  p_member_ids uuid[] default '{}',
  p_starts_on date default ((now() at time zone 'America/Bogota')::date),
  p_expires_on date default null,
  p_price_cop integer default null,
  p_notes text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_plan public.plans;
  v_user_plan_id uuid;
  v_member uuid;
  v_members uuid[];
begin
  if not private.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_plan
  from public.plans
  where id = p_plan_id and is_active = true;

  if not found then
    raise exception 'plan_not_found' using errcode = '23503';
  end if;

  if not exists (select 1 from public.profiles p where p.id = p_holder_profile_id) then
    raise exception 'holder_not_found' using errcode = '23503';
  end if;

  v_members := coalesce(p_member_ids, '{}'::uuid[]);
  if cardinality(v_members) = 0 then
    if exists (
      select 1 from public.profiles p
      where p.id = p_holder_profile_id
        and 'member' = any (p.categories)
    ) then
      v_members := array[p_holder_profile_id];
    else
      raise exception 'plan_members_required' using errcode = '23514';
    end if;
  end if;

  if cardinality(v_members) > v_plan.max_members then
    raise exception 'plan_max_members_exceeded' using errcode = '23514';
  end if;

  insert into public.user_plans (
    plan_id, holder_profile_id, sessions_included, price_cop,
    starts_on, expires_on, assigned_by, notes
  )
  values (
    p_plan_id,
    p_holder_profile_id,
    v_plan.sessions_included,
    coalesce(p_price_cop, v_plan.price_cop),
    p_starts_on,
    coalesce(p_expires_on, p_starts_on + v_plan.validity_days),
    private.current_profile_id(),
    p_notes
  )
  returning id into v_user_plan_id;

  foreach v_member in array v_members loop
    insert into public.user_plan_members (user_plan_id, member_id)
    values (v_user_plan_id, v_member);
  end loop;

  return v_user_plan_id;
end;
$$;

revoke all on function public.admin_assign_plan(uuid, uuid, uuid[], date, date, integer, text)
  from public;
grant execute on function public.admin_assign_plan(uuid, uuid, uuid[], date, date, integer, text)
  to authenticated;

create or replace function public.admin_create_group_booking(
  p_booking_type public.booking_type,
  p_target_id uuid,
  p_beneficiary_ids uuid[],
  p_plan_member_ids uuid[] default null,
  p_payment_status public.payment_status default 'unpaid',
  p_payment_amount_cop integer default null,
  p_notes text default null
)
returns uuid[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ids uuid[] := '{}';
  v_id uuid;
  v_index integer;
  v_beneficiary uuid;
  v_plan_member uuid;
  v_count integer;
begin
  if not private.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_booking_type = 'space' then
    raise exception 'space_booking_not_groupable' using errcode = '23514';
  end if;

  v_count := cardinality(p_beneficiary_ids);
  if v_count is null or v_count = 0 then
    raise exception 'beneficiaries_required' using errcode = '23514';
  end if;

  if p_plan_member_ids is not null and cardinality(p_plan_member_ids) <> v_count then
    raise exception 'plan_members_length_mismatch' using errcode = '23514';
  end if;

  for v_index in 1..v_count loop
    v_beneficiary := p_beneficiary_ids[v_index];
    v_plan_member := case
      when p_plan_member_ids is null then null
      else p_plan_member_ids[v_index]
    end;

    insert into public.bookings (
      booking_type, beneficiary_profile_id,
      service_session_id, campaign_activity_id,
      status, attendance, payment_status, payment_amount_cop,
      user_plan_member_id, notes, created_by
    )
    values (
      p_booking_type,
      v_beneficiary,
      case when p_booking_type = 'service_session' then p_target_id else null end,
      case when p_booking_type = 'campaign_activity' then p_target_id else null end,
      'confirmed',
      'pending',
      p_payment_status,
      p_payment_amount_cop,
      v_plan_member,
      p_notes,
      private.current_profile_id()
    )
    returning id into v_id;

    v_ids := v_ids || v_id;
  end loop;

  return v_ids;
end;
$$;

revoke all on function public.admin_create_group_booking(
  public.booking_type, uuid, uuid[], uuid[], public.payment_status, integer, text
) from public;
grant execute on function public.admin_create_group_booking(
  public.booking_type, uuid, uuid[], uuid[], public.payment_status, integer, text
) to authenticated;

create or replace function public.admin_cancel_service_session(
  p_session_id uuid,
  p_reason text
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not private.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'cancellation_reason_required' using errcode = '23514';
  end if;

  -- Orden importa: `validate_booking_target` (§6.6) exige, en todo UPDATE de
  -- `bookings`, que la sesión apuntada siga `scheduled`. Si se cancela la
  -- sesión primero, actualizar cada reserva activa fallaría con
  -- `booking_session_not_schedulable`. Con una sesión inexistente este
  -- UPDATE afecta 0 filas y el `session_not_found` de abajo sigue saliendo.
  -- `attendance_requires_confirmed_booking` (§6.6) exige asistencia
  -- `pending` fuera de `confirmed`/`completed`: si alguna reserva activa ya
  -- fue marcada (`attended`, `late`, `absent`, `excused`), cancelar la sesión
  -- fallaría en bloque. Al cancelar la asistencia deja de corresponder, así
  -- que se reinicia en la misma escritura. El trigger
  -- `validate_booking_target` (§6.6) vuelve a normalizar el `not_applicable`
  -- de las reservas de espacio.
  update public.bookings
     set status = 'cancelled',
         cancellation_reason = p_reason,
         attendance = 'pending'
   where service_session_id = p_session_id
     and status in ('pending', 'confirmed');

  get diagnostics v_count = row_count;

  update public.service_sessions
     set status = 'cancelled'
   where id = p_session_id;

  if not found then
    raise exception 'session_not_found' using errcode = '23503';
  end if;

  return v_count;
end;
$$;

revoke all on function public.admin_cancel_service_session(uuid, text) from public;
grant execute on function public.admin_cancel_service_session(uuid, text) to authenticated;
