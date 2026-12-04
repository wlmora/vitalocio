-- 0006_bookings.sql
-- bookings
-- Fuente: docs/specs/02-datos-auth-y-admin.md §5.9 bookings
-- ARCHIVO GENERADO desde la especificación. Si cambia la spec, regenerar.
-- Idempotencia relativa: `create or replace` / `if not exists` donde aplica
-- (los `create type` y los `create trigger` requieren base limpia: supabase db reset).

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  booking_type public.booking_type not null,
  beneficiary_profile_id uuid not null references public.profiles (id) on delete restrict,

  service_session_id uuid references public.service_sessions (id) on delete restrict,
  space_id uuid references public.spaces (id) on delete restrict,
  campaign_activity_id uuid references public.campaign_activities (id) on delete restrict,

  -- Solo para reservas de espacio; en sesiones/actividades se derivan del destino.
  starts_at timestamptz,
  ends_at timestamptz,

  status public.booking_status not null default 'pending',
  attendance public.attendance_status not null default 'pending',
  payment_status public.payment_status not null default 'unpaid',
  payment_amount_cop integer check (payment_amount_cop is null or payment_amount_cop >= 0),

  user_plan_member_id uuid references public.user_plan_members (id) on delete restrict,

  notes text check (notes is null or length(notes) <= 2000),
  cancellation_reason text check (cancellation_reason is null or length(cancellation_reason) <= 500),
  reschedule_count integer not null default 0 check (reschedule_count >= 0),

  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint bookings_target_check check (
    (booking_type = 'service_session'
      and service_session_id is not null
      and space_id is null
      and campaign_activity_id is null
      and starts_at is null
      and ends_at is null)
    or (booking_type = 'space'
      and service_session_id is null
      and space_id is not null
      and campaign_activity_id is null
      and starts_at is not null
      and ends_at is not null)
    or (booking_type = 'campaign_activity'
      and service_session_id is null
      and space_id is null
      and campaign_activity_id is not null
      and starts_at is null
      and ends_at is null)
  ),
  constraint bookings_space_time_check check (
    booking_type <> 'space'
    or (ends_at > starts_at and ends_at - starts_at between interval '15 minutes' and interval '7 days')
  ),
  constraint bookings_attendance_check check (
    (booking_type = 'space' and attendance = 'not_applicable')
    or (booking_type <> 'space' and attendance <> 'not_applicable')
  ),
  constraint bookings_plan_check check (
    (payment_status = 'covered_by_plan' and user_plan_member_id is not null)
    or (payment_status <> 'covered_by_plan')
  ),
  constraint bookings_cancellation_check check (
    (status = 'cancelled' and cancellation_reason is not null)
    or (status <> 'cancelled')
  )
);

create index bookings_beneficiary_idx on public.bookings (beneficiary_profile_id, created_at desc);
create index bookings_session_idx on public.bookings (service_session_id)
  where service_session_id is not null;
create index bookings_activity_idx on public.bookings (campaign_activity_id)
  where campaign_activity_id is not null;
create index bookings_space_idx on public.bookings (space_id, starts_at)
  where space_id is not null;
create index bookings_status_idx on public.bookings (status);
create index bookings_payment_idx on public.bookings (payment_status);
create index bookings_plan_member_idx on public.bookings (user_plan_member_id)
  where user_plan_member_id is not null;

-- Evita duplicar la misma persona en la misma sesión/actividad mientras esté vigente.
create unique index bookings_unique_active_session_idx
  on public.bookings (beneficiary_profile_id, service_session_id)
  where booking_type = 'service_session' and status in ('pending', 'confirmed');

create unique index bookings_unique_active_activity_idx
  on public.bookings (beneficiary_profile_id, campaign_activity_id)
  where booking_type = 'campaign_activity' and status in ('pending', 'confirmed');

-- Un espacio no puede tener dos reservas vigentes solapadas.
alter table public.bookings
  add constraint bookings_no_space_overlap
  exclude using gist (
    space_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  )
  where (booking_type = 'space' and status in ('pending', 'confirmed'));
