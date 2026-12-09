-- 0010_portal_intents_and_settings.sql
-- Intenciones, ajustes operativos y auditoría de cancelación
-- Fuente: docs/specs/03-portales-usuario.md §5.2 · §5.3 · §5.4
-- ARCHIVO GENERADO desde la especificación. Si cambia la spec, regenerar.

create type public.intent_status as enum
  ('new', 'reviewing', 'plan_assigned', 'closed', 'withdrawn');

create type public.intent_source as enum
  ('login', 'portal', 'admin');

create table public.user_intents (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  category public.user_category,
  service_id uuid references public.services (id) on delete set null,
  service_slug text check (
    service_slug is null or service_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  ),
  notes text check (notes is null or length(notes) <= 2000),
  source public.intent_source not null default 'login',
  status public.intent_status not null default 'new',
  admin_notes text check (admin_notes is null or length(admin_notes) <= 2000),
  assigned_user_plan_id uuid references public.user_plans (id) on delete set null,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint user_intents_target_check check (
    category is not null
    or service_id is not null
    or service_slug is not null
    or notes is not null
  ),
  constraint user_intents_review_check check (
    status in ('new', 'reviewing')
    or (status in ('plan_assigned', 'closed', 'withdrawn') and reviewed_at is not null)
  )
);

comment on table public.user_intents is
  'Interés declarado por un usuario. Se revisa en /admin/solicitudes y puede terminar en un plan asignado.';

create index user_intents_status_created_idx
  on public.user_intents (status, created_at desc);
create index user_intents_profile_created_idx
  on public.user_intents (profile_id, created_at desc);
create index user_intents_category_idx
  on public.user_intents (category);
create index user_intents_assigned_plan_idx
  on public.user_intents (assigned_user_plan_id)
  where assigned_user_plan_id is not null;
create index user_intents_service_idx
  on public.user_intents (service_id)
  where service_id is not null;

create table public.app_settings (
  key text primary key check (key ~ '^[a-z0-9_]+$'),
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

comment on table public.app_settings is
  'Ajustes operativos clave/valor. En 1C se gestionan por SQL; la UI llega en 1D.';

insert into public.app_settings (key, value) values
  ('booking_cancellation_cutoff_minutes', '1440'::jsonb),
  ('space_cancellation_cutoff_minutes',   '1440'::jsonb),
  ('space_booking_min_lead_minutes',      '60'::jsonb)
on conflict (key) do nothing;

alter table public.bookings
  add column if not exists cancelled_by_profile_id uuid
    references public.profiles (id) on delete set null,
  add column if not exists cancelled_at timestamptz;

create index bookings_cancelled_by_idx
  on public.bookings (cancelled_by_profile_id)
  where cancelled_by_profile_id is not null;

create trigger set_user_intents_updated_at
  before update on public.user_intents
  for each row execute function private.set_updated_at();

create trigger set_app_settings_updated_at
  before update on public.app_settings
  for each row execute function private.set_updated_at();
