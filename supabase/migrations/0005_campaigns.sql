-- 0005_campaigns.sql
-- corporate_campaigns y campaign_activities
-- Fuente: docs/specs/02-datos-auth-y-admin.md §5.8 corporate_campaigns y campaign_activities
-- ARCHIVO GENERADO desde la especificación. Si cambia la spec, regenerar.
-- Idempotencia relativa: `create or replace` / `if not exists` donde aplica
-- (los `create type` y los `create trigger` requieren base limpia: supabase db reset).

create table public.corporate_campaigns (
  id uuid primary key default gen_random_uuid(),
  corporate_profile_id uuid not null references public.profiles (id) on delete restrict,
  name text not null check (length(btrim(name)) between 3 and 200),
  description text check (description is null or length(description) <= 8000),
  status public.campaign_status not null default 'draft',
  starts_on date not null,
  ends_on date not null,
  budget_cop integer check (budget_cop is null or budget_cop >= 0),
  space_id uuid references public.spaces (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint corporate_campaigns_dates_check check (ends_on >= starts_on)
);

create index corporate_campaigns_profile_idx on public.corporate_campaigns (corporate_profile_id);
create index corporate_campaigns_status_idx on public.corporate_campaigns (status);

create table public.campaign_activities (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.corporate_campaigns (id) on delete cascade,
  title text not null check (length(btrim(title)) between 3 and 200),
  description text check (description is null or length(description) <= 4000),
  service_id uuid references public.services (id) on delete set null,
  space_id uuid references public.spaces (id) on delete set null,
  location_text text check (location_text is null or length(btrim(location_text)) between 3 and 300),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity integer check (capacity is null or capacity > 0),
  status public.activity_status not null default 'scheduled',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint campaign_activities_time_check check (ends_at > starts_at),
  constraint campaign_activities_location_check check (space_id is not null or location_text is not null)
);

create index campaign_activities_campaign_idx on public.campaign_activities (campaign_id, starts_at);
create index campaign_activities_start_idx on public.campaign_activities (starts_at)
  where status = 'scheduled';

alter table public.campaign_activities
  add constraint campaign_activities_no_space_overlap
  exclude using gist (
    space_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  )
  where (space_id is not null and status = 'scheduled');
