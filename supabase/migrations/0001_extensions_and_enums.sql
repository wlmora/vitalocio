-- 0001_extensions_and_enums.sql
-- Extensiones, esquema privado y tipos enumerados
-- Fuente: docs/specs/02-datos-auth-y-admin.md §5.1 Extensiones y esquema privado · §5.2 Tipos enumerados
-- ARCHIVO GENERADO desde la especificación. Si cambia la spec, regenerar.
-- Idempotencia relativa: `create or replace` / `if not exists` donde aplica
-- (los `create type` y los `create trigger` requieren base limpia: supabase db reset).

-- 0001_init.sql
create extension if not exists btree_gist;
create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create type public.user_role as enum ('admin', 'user');
create type public.user_category as enum ('member', 'host_partner', 'corporate_client');
create type public.account_status as enum ('unclaimed', 'active', 'suspended');

create type public.document_type as enum ('CC', 'CE', 'PA', 'TI', 'NIT', 'PPT', 'other');
create type public.guardian_relationship as enum
  ('parent', 'legal_guardian', 'caregiver', 'relative', 'payer', 'other');

create type public.service_kind as enum ('experience', 'program', 'service');
create type public.service_status as enum ('draft', 'published', 'archived');
create type public.session_status as enum ('scheduled', 'completed', 'cancelled');

create type public.space_kind as enum ('consulting_room', 'terrace', 'event_space', 'other');
create type public.space_status as enum ('available', 'maintenance', 'inactive');

create type public.plan_scope as enum ('individual', 'group');
create type public.plan_assignment_status as enum ('active', 'cancelled');

create type public.campaign_status as enum ('draft', 'active', 'completed', 'cancelled');
create type public.activity_status as enum ('scheduled', 'completed', 'cancelled');

create type public.booking_type as enum ('service_session', 'space', 'campaign_activity');
create type public.booking_status as enum
  ('pending', 'confirmed', 'cancelled', 'completed', 'no_show');
create type public.attendance_status as enum
  ('pending', 'attended', 'late', 'absent', 'excused', 'not_applicable');
create type public.payment_status as enum
  ('unpaid', 'partial', 'paid', 'covered_by_plan', 'refunded', 'waived');
