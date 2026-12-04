-- 0002_profiles_and_guardians.sql
-- profiles y guardian_relations
-- Fuente: docs/specs/02-datos-auth-y-admin.md §5.3 profiles · §5.4 guardian_relations
-- ARCHIVO GENERADO desde la especificación. Si cambia la spec, regenerar.
-- Idempotencia relativa: `create or replace` / `if not exists` donde aplica
-- (los `create type` y los `create trigger` requieren base limpia: supabase db reset).

create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users (id) on delete set null,
  role public.user_role not null default 'user',
  categories public.user_category[] not null default '{}'::public.user_category[],
  account_status public.account_status not null default 'unclaimed',

  first_name text not null check (length(btrim(first_name)) between 1 and 120),
  last_name text not null check (length(btrim(last_name)) between 1 and 120),
  email text check (email is null or email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  phone text check (phone is null or phone ~ '^\+?[0-9 ()\-]{7,20}$'),
  document_type public.document_type,
  document_number text check (document_number is null or length(btrim(document_number)) between 3 and 40),
  birth_date date check (birth_date is null or birth_date > date '1900-01-01'),
  organization_name text check (organization_name is null or length(btrim(organization_name)) between 2 and 160),
  notes text check (notes is null or length(notes) <= 2000),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint profiles_auth_status_check check (
    (account_status = 'unclaimed' and auth_user_id is null)
    or (account_status in ('active', 'suspended') and auth_user_id is not null)
  ),
  constraint profiles_role_categories_check check (
    (role = 'admin' and cardinality(categories) = 0)
    or (role = 'user' and cardinality(categories) >= 1)
  ),
  constraint profiles_document_check check (
    (document_type is null and document_number is null)
    or (document_type is not null and document_number is not null)
  )
);

comment on table public.profiles is
  'Identidad de negocio. Un perfil unclaimed no tiene cuenta Auth; al reclamarla conserva su id.';

create unique index profiles_email_unique_idx
  on public.profiles (lower(email))
  where email is not null;

create unique index profiles_document_unique_idx
  on public.profiles (document_type, document_number)
  where document_number is not null;

create index profiles_auth_user_id_idx on public.profiles (auth_user_id);
create index profiles_account_status_idx on public.profiles (account_status);
create index profiles_categories_gin_idx on public.profiles using gin (categories);
create index profiles_full_name_search_idx
  on public.profiles using gin (to_tsvector('spanish', first_name || ' ' || last_name));
create index profiles_organization_idx
  on public.profiles (lower(organization_name))
  where organization_name is not null;

create table public.guardian_relations (
  id uuid primary key default gen_random_uuid(),
  guardian_id uuid not null references public.profiles (id) on delete cascade,
  member_id uuid not null references public.profiles (id) on delete cascade,
  relationship public.guardian_relationship not null default 'other',
  can_book boolean not null default true,
  is_payer boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint guardian_relations_distinct_check check (guardian_id <> member_id),
  constraint guardian_relations_unique_pair unique (guardian_id, member_id)
);

create index guardian_relations_guardian_idx on public.guardian_relations (guardian_id);
create index guardian_relations_member_idx on public.guardian_relations (member_id);
