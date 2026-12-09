-- 0011_portal_rls.sql
-- Helpers private, RLS de usuario y grants del portal
-- Fuente: docs/specs/03-portales-usuario.md §6.1 · §7
-- ARCHIVO GENERADO desde la especificación. Si cambia la spec, regenerar.

-- ─────────────────────────────────────────────────────────────
-- Helpers de seguridad
-- ─────────────────────────────────────────────────────────────

create or replace function private.has_category(p_category public.user_category)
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
      and p.account_status = 'active'
      and p_category = any (p.categories)
  );
$$;

create or replace function private.can_view_profile(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_profile_id
      and (
        p.auth_user_id = auth.uid()
        or exists (
          select 1
          from public.guardian_relations g
          where g.guardian_id = private.current_profile_id()
            and g.member_id = p.id
        )
        or exists (
          select 1
          from public.guardian_relations g
          where g.member_id = private.current_profile_id()
            and g.guardian_id = p.id
        )
      )
  );
$$;

create or replace function private.can_book_for(p_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.guardian_relations g
    join public.profiles p on p.id = g.member_id
    where g.guardian_id = private.current_profile_id()
      and g.member_id = p_member_id
      and g.can_book = true
      and p.account_status <> 'suspended'
  );
$$;

create or replace function private.is_plan_participant(p_user_plan_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_plans up
    where up.id = p_user_plan_id
      and up.holder_profile_id = private.current_profile_id()
  ) or exists (
    select 1
    from public.user_plan_members m
    where m.user_plan_id = p_user_plan_id
      and (
        m.member_id = private.current_profile_id()
        or private.can_book_for(m.member_id)
      )
  );
$$;

create or replace function private.portal_can_view_booking(p_booking_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.bookings b
    where b.id = p_booking_id
      and (
        b.beneficiary_profile_id = private.current_profile_id()
        or b.created_by = private.current_profile_id()
        or private.can_book_for(b.beneficiary_profile_id)
      )
  );
$$;

create or replace function private.setting_int(p_key text, p_default integer)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select case
        when jsonb_typeof(s.value) = 'number' then (s.value #>> '{}')::integer
        else null
      end
      from public.app_settings s
      where s.key = p_key
    ),
    p_default
  );
$$;

revoke all on function private.has_category(public.user_category) from public;
revoke all on function private.can_view_profile(uuid) from public;
revoke all on function private.can_book_for(uuid) from public;
revoke all on function private.is_plan_participant(uuid) from public;
revoke all on function private.portal_can_view_booking(uuid) from public;
revoke all on function private.setting_int(text, integer) from public;

grant execute on function private.has_category(public.user_category) to authenticated;
grant execute on function private.can_view_profile(uuid) to authenticated;
grant execute on function private.can_book_for(uuid) to authenticated;
grant execute on function private.is_plan_participant(uuid) to authenticated;
grant execute on function private.portal_can_view_booking(uuid) to authenticated;
grant execute on function private.setting_int(text, integer) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- RLS: activación de tablas nuevas
-- ─────────────────────────────────────────────────────────────

alter table public.user_intents enable row level security;
alter table public.app_settings enable row level security;

-- ─────────────────────────────────────────────────────────────
-- profiles: reemplaza la política de “solo mi perfil” por una que
-- incluye acudientes y pupilos. La política admin se conserva.
-- ─────────────────────────────────────────────────────────────

drop policy if exists profiles_select_own on public.profiles;

create policy profiles_select_portal
  on public.profiles
  for select
  to authenticated
  using (private.can_view_profile(id));

-- ─────────────────────────────────────────────────────────────
-- guardian_relations: lectura en ambas direcciones; sin escritura
-- directa desde el portal (solo RPC o admin).
-- ─────────────────────────────────────────────────────────────

create policy guardian_relations_select_portal
  on public.guardian_relations
  for select
  to authenticated
  using (
    guardian_id = private.current_profile_id()
    or member_id = private.current_profile_id()
  );

-- ─────────────────────────────────────────────────────────────
-- Catálogo
-- ─────────────────────────────────────────────────────────────

create policy spaces_select_available
  on public.spaces
  for select
  to authenticated
  using (status = 'available');

create policy services_select_published
  on public.services
  for select
  to authenticated
  using (status = 'published');

create policy service_sessions_select_bookable
  on public.service_sessions
  for select
  to authenticated
  using (
    status = 'scheduled'
    and starts_at > now()
    and exists (
      select 1
      from public.services s
      where s.id = service_id
        and s.status = 'published'
    )
  );

-- ─────────────────────────────────────────────────────────────
-- Planes
-- ─────────────────────────────────────────────────────────────

create policy user_plans_select_portal
  on public.user_plans
  for select
  to authenticated
  using (private.is_plan_participant(id));

create policy user_plan_members_select_portal
  on public.user_plan_members
  for select
  to authenticated
  using (
    member_id = private.current_profile_id()
    or private.can_book_for(member_id)
    or exists (
      select 1
      from public.user_plans up
      where up.id = user_plan_id
        and up.holder_profile_id = private.current_profile_id()
    )
  );

-- ─────────────────────────────────────────────────────────────
-- Campañas corporativas
-- ─────────────────────────────────────────────────────────────

create policy corporate_campaigns_select_own
  on public.corporate_campaigns
  for select
  to authenticated
  using (corporate_profile_id = private.current_profile_id());

create policy campaign_activities_select_own
  on public.campaign_activities
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.corporate_campaigns c
      where c.id = campaign_id
        and c.corporate_profile_id = private.current_profile_id()
    )
  );

-- ─────────────────────────────────────────────────────────────
-- Reservas
-- ─────────────────────────────────────────────────────────────

create policy bookings_select_portal
  on public.bookings
  for select
  to authenticated
  using (private.portal_can_view_booking(id));

-- ─────────────────────────────────────────────────────────────
-- Intenciones y ajustes
-- ─────────────────────────────────────────────────────────────

create policy user_intents_admin_all
  on public.user_intents
  for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

create policy user_intents_select_own
  on public.user_intents
  for select
  to authenticated
  using (profile_id = private.current_profile_id());

create policy app_settings_admin_all
  on public.app_settings
  for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- ─────────────────────────────────────────────────────────────
-- Grants
-- ─────────────────────────────────────────────────────────────

revoke all on public.user_intents, public.app_settings from anon;

grant select, insert, update, delete on public.user_intents to authenticated;
grant select, insert, update, delete on public.app_settings to authenticated;
