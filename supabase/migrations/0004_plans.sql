-- 0004_plans.sql
-- plans, user_plans y user_plan_members
-- Fuente: docs/specs/02-datos-auth-y-admin.md §5.7 plans, user_plans y user_plan_members
-- ARCHIVO GENERADO desde la especificación. Si cambia la spec, regenerar.
-- Idempotencia relativa: `create or replace` / `if not exists` donde aplica
-- (los `create type` y los `create trigger` requieren base limpia: supabase db reset).

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 3 and 160),
  description text check (description is null or length(description) <= 4000),
  scope public.plan_scope not null default 'individual',
  sessions_included integer not null check (sessions_included between 1 and 1000),
  validity_days integer not null check (validity_days between 1 and 1095),
  price_cop integer not null default 0 check (price_cop >= 0),
  service_id uuid references public.services (id) on delete set null,
  max_members integer not null default 1 check (max_members between 1 and 50),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint plans_scope_members_check check (
    (scope = 'individual' and max_members = 1)
    or (scope = 'group' and max_members >= 2)
  )
);

create index plans_active_idx on public.plans (is_active);
create index plans_service_idx on public.plans (service_id);

create table public.user_plans (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans (id) on delete restrict,
  holder_profile_id uuid not null references public.profiles (id) on delete restrict,
  sessions_included integer not null check (sessions_included between 1 and 1000),
  price_cop integer not null default 0 check (price_cop >= 0),
  starts_on date not null default ((now() at time zone 'America/Bogota')::date),
  expires_on date not null,
  status public.plan_assignment_status not null default 'active',
  assigned_by uuid references public.profiles (id) on delete set null,
  notes text check (notes is null or length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint user_plans_dates_check check (expires_on >= starts_on),
  constraint user_plans_expiry_check check (expires_on <= starts_on + 1095)
);

create index user_plans_holder_idx on public.user_plans (holder_profile_id);
create index user_plans_plan_idx on public.user_plans (plan_id);
create index user_plans_active_idx on public.user_plans (status, expires_on)
  where status = 'active';

create table public.user_plan_members (
  id uuid primary key default gen_random_uuid(),
  user_plan_id uuid not null references public.user_plans (id) on delete cascade,
  member_id uuid not null references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now(),

  constraint user_plan_members_unique unique (user_plan_id, member_id)
);

create index user_plan_members_member_idx on public.user_plan_members (member_id);
