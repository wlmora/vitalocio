-- 0008_rls.sql
-- Row Level Security: activación, políticas y grants
-- Fuente: docs/specs/02-datos-auth-y-admin.md §7.1 Activación · §7.2 Políticas · §7.3 Grants
-- ARCHIVO GENERADO desde la especificación. Si cambia la spec, regenerar.
-- Idempotencia relativa: `create or replace` / `if not exists` donde aplica
-- (los `create type` y los `create trigger` requieren base limpia: supabase db reset).

alter table public.profiles enable row level security;
alter table public.guardian_relations enable row level security;
alter table public.spaces enable row level security;
alter table public.services enable row level security;
alter table public.service_sessions enable row level security;
alter table public.plans enable row level security;
alter table public.user_plans enable row level security;
alter table public.user_plan_members enable row level security;
alter table public.corporate_campaigns enable row level security;
alter table public.campaign_activities enable row level security;
alter table public.bookings enable row level security;

-- profiles: admin total + lectura del propio perfil
create policy profiles_admin_all
  on public.profiles
  for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

create policy profiles_select_own
  on public.profiles
  for select
  to authenticated
  using (auth_user_id = auth.uid());

-- Resto de tablas: solo admin en 1B
create policy guardian_relations_admin_all
  on public.guardian_relations for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

create policy spaces_admin_all
  on public.spaces for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

create policy services_admin_all
  on public.services for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

create policy service_sessions_admin_all
  on public.service_sessions for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

create policy plans_admin_all
  on public.plans for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

create policy user_plans_admin_all
  on public.user_plans for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

create policy user_plan_members_admin_all
  on public.user_plan_members for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

create policy corporate_campaigns_admin_all
  on public.corporate_campaigns for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

create policy campaign_activities_admin_all
  on public.campaign_activities for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

create policy bookings_admin_all
  on public.bookings for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

-- Sin acceso anónimo a nada del esquema público.
revoke all on public.profiles, public.guardian_relations, public.spaces,
  public.services, public.service_sessions, public.plans, public.user_plans,
  public.user_plan_members, public.corporate_campaigns,
  public.campaign_activities, public.bookings
  from anon;

grant select, insert, update, delete on
  public.profiles, public.guardian_relations, public.spaces,
  public.services, public.service_sessions, public.plans, public.user_plans,
  public.user_plan_members, public.corporate_campaigns,
  public.campaign_activities, public.bookings
  to authenticated;

-- Los triggers se ejecutan con el rol que provoca el cambio; sus funciones
-- necesitan EXECUTE explícito al no ser SECURITY DEFINER.
grant execute on function
  private.set_updated_at(),
  private.validate_profile_categories(),
  private.validate_guardian_relation(),
  private.validate_service_host(),
  private.validate_campaign_owner(),
  private.validate_activity_dates(),
  private.sync_auth_user()
  to authenticated;

grant execute on function
  private.validate_booking_target(),
  private.check_capacity(),
  private.validate_plan_quota(),
  private.validate_booking_status_transition(),
  private.enforce_plan_scope(),
  private.assert_space_free()
  to authenticated;
