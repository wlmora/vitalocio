-- 0003_spaces_and_services.sql
-- spaces, services y service_sessions
-- Fuente: docs/specs/02-datos-auth-y-admin.md §5.5 spaces · §5.6 services y service_sessions
-- ARCHIVO GENERADO desde la especificación. Si cambia la spec, regenerar.
-- Idempotencia relativa: `create or replace` / `if not exists` donde aplica
-- (los `create type` y los `create trigger` requieren base limpia: supabase db reset).

create table public.spaces (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(btrim(name)) between 2 and 160),
  kind public.space_kind not null,
  status public.space_status not null default 'available',
  description text check (description is null or length(description) <= 4000),
  capacity integer check (capacity is null or capacity > 0),
  price_per_hour_cop integer check (price_per_hour_cop is null or price_per_hour_cop >= 0),
  price_per_day_cop integer check (price_per_day_cop is null or price_per_day_cop >= 0),
  min_booking_minutes integer not null default 60
    check (min_booking_minutes between 15 and 1440),
  amenities text[] not null default '{}'::text[],
  is_public boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index spaces_kind_status_idx on public.spaces (kind, status);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (length(btrim(title)) between 3 and 160),
  summary text check (summary is null or length(summary) <= 400),
  description text check (description is null or length(description) <= 8000),
  kind public.service_kind not null default 'experience',
  status public.service_status not null default 'draft',
  duration_minutes integer check (duration_minutes is null or duration_minutes between 15 and 1440),
  capacity integer check (capacity is null or capacity > 0),
  price_cop integer not null default 0 check (price_cop >= 0),
  plan_eligible boolean not null default false,
  host_profile_id uuid references public.profiles (id) on delete set null,
  location_space_id uuid references public.spaces (id) on delete set null,
  tags text[] not null default '{}'::text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index services_status_idx on public.services (status);
create index services_host_idx on public.services (host_profile_id);
create index services_kind_idx on public.services (kind);

create table public.service_sessions (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services (id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity_override integer check (capacity_override is null or capacity_override > 0),
  space_id uuid references public.spaces (id) on delete set null,
  status public.session_status not null default 'scheduled',
  notes text check (notes is null or length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint service_sessions_time_check check (ends_at > starts_at),
  constraint service_sessions_duration_check check (ends_at - starts_at <= interval '48 hours')
);

create index service_sessions_service_start_idx
  on public.service_sessions (service_id, starts_at);
create index service_sessions_start_idx
  on public.service_sessions (starts_at)
  where status = 'scheduled';
create index service_sessions_space_idx
  on public.service_sessions (space_id)
  where space_id is not null;

-- Un espacio no puede alojar dos sesiones simultáneas.
alter table public.service_sessions
  add constraint service_sessions_no_space_overlap
  exclude using gist (
    space_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  )
  where (space_id is not null and status = 'scheduled');
