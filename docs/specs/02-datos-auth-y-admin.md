# 02 — Datos, Autenticación y Panel del Administrador

> **Estado:** Fase 1B cerrada — QA, accesibilidad, hardening y despliegue documentados (§19); runtime migrado a Cloudflare Workers + Static Assets (T-003, 2026-12-18)
> **Versión:** 1.2
> **Fecha:** 2026-12-03 (cierre: 2026-12-08; actualización Cloudflare 2026-12-18)
> **Ámbito:** Fase 1B — cimientos de datos en Supabase, autenticación base y operación completa del `role = 'admin'`.
> **Depende de:** `docs/specs/01-arquitectura-y-sistema-diseno.md` (sistema de diseño, tokens, shell, SSG Zero-JS).
> **Fuera de alcance:** portales de autogestión de `role = 'user'` (Fase 1C), pagos reales, notificaciones, datos clínicos.

---

## 1. Resumen ejecutivo

La Fase 1B convierte la landing estática en una plataforma operable por el administrador sin sacrificar el principio rector del proyecto: **la landing `/` sigue siendo SSG y estática, con solo dos micro-scripts inline (≤ 3 KB gzip) y cero hidratación**.

La entrega se apoya en cinco decisiones estructurales:

1. **Astro híbrido controlado.** `output: 'static'` con adaptador `@astrojs/cloudflare` (Cloudflare Workers + Static Assets). Solo las rutas privadas (`/acceso`, `/auth/*`, `/api/*`, `/admin/*`) declaran `prerender = false` y se sirven por SSR en el runtime de Workers.
2. **Supabase solo en servidor.** No existe cliente Supabase en el navegador. La sesión vive en cookies `HttpOnly`; las islas Vue llaman a endpoints propios del mismo origen.
3. **RLS como autoridad final.** Toda tabla tiene Row Level Security activa. El rol `admin` tiene acceso total; cualquier otro rol autenticado solo puede leer su propio perfil. `anon` no tiene acceso a ninguna tabla.
4. **Identidad desacoplada de Auth.** `profiles.id` es un UUID propio; `auth_user_id` es nullable y único. Esto permite perfiles `unclaimed` (invitados, menores, beneficiarios sin cuenta) que conservan su historial cuando reclaman su acceso.
5. **Catálogo dinámico.** No hay datos semilla para servicios, sesiones, planes ni asignaciones. Todo el portafolio y los paquetes prepagados los crea y ajusta el administrador desde `/admin`.

El resultado es un panel `/admin` completo (usuarios y relaciones, portafolio, espacios, planes, campañas y agenda) que funciona como única puerta de escritura en 1B.

---

## 2. Alcance

### 2.1 Dentro de alcance

| Área | Entregable |
|---|---|
| Base de datos | Esquema relacional completo, enums, constraints, índices, triggers y RLS en Supabase (PostgreSQL 15+). |
| Identidad | Perfiles `admin`/`user`, categorías, estados de cuenta, relaciones acudiente↔beneficiario. |
| Auth | Email OTP (código de 6 dígitos + magic link), Google OAuth y Microsoft OAuth (tenant `common`, cuentas personales). |
| Protección | Middleware SSR, guardia de `/admin/*`, endpoints `/api/admin/*` con revalidación de rol. |
| Panel | Dashboard, usuarios, portafolio, espacios, planes, campañas y agenda unificada. |
| Contratos | Esquemas Zod compartidos y endpoints tipados. |
| Calidad | Pruebas RLS con tres JWT, pruebas de aforo/espacio/cupo, DoD y presupuestos de rendimiento. |

### 2.2 Fuera de alcance (explícito)

- **Autogestión de usuarios**: `/mi-cuenta`, reservas propias, historial propio, edición de perfil por el usuario. Todo eso es Fase 1C.
- **Pagos reales**: pasarela, conciliación, facturación electrónica. En 1B solo se registra `payment_status` y `payment_amount_cop` de forma manual.
- **Notificaciones**: correo transaccional con Resend y WhatsApp con WAHA/Evolution API. Roadmap Fase 2.
- **Datos clínicos**: historia médica, diagnósticos, alergias, medicamentos, notas de salud. Prohibido en 1B. Solo identificación y contacto (Ley 1581 de 2012, minimización de datos).
- **Edición de la landing** desde el panel: el contenido público sigue viviendo en `src/data/*` y en los componentes Astro.
- **Multi-tenant**: una sola organización (VitalOcio). No hay `tenant_id`.
- **Realtime**: las islas refrescan por `fetch`; no se suscriben a canales de Supabase.

### 2.3 Invariantes que no se negocian

1. `.cloudflare/output/v1/workers/default/assets/index.html` solo contiene los dos `<script>` inline permitidos (`#vc-theme-boot` + reveal/loader) y ningún chunk JS externo síncrono.
2. Ninguna clave de Supabase llega al bundle cliente.
3. Ningún color hexadecimal fuera de `src/styles/global.css`.
4. Ningún `any`, `@ts-ignore` ni `as unknown as`.
5. Toda escritura pasa por RLS y validación Zod en servidor.
6. Toda fecha se almacena en `timestamptz` y se interpreta en `America/Bogota`.

---

## 3. Decisiones de arquitectura

| ID | Decisión | Justificación |
|---|---|---|
| **D1** | `output: 'static'` + `@astrojs/cloudflare` (Workers + Static Assets); rutas privadas con `prerender = false`. | Mantiene la landing prerenderizada con SSR bajo demanda en Workers, sin VPS ni dominio propio inicial. El build escribe `.cloudflare/output/v1/workers/default/{assets,bundle}` y se despliega con la CLI `cf` (`cf deploy`). |
| **D2** | Registrar `@astrojs/vue` y usar islas `client:load` solo en `/admin` y `/acceso`. | Primera isla real del proyecto. La landing no hidrata nada. Se verifica con grep y con el build. |
| **D3** | Supabase **solo servidor** (`@supabase/ssr` + `createServerClient`), cookies `HttpOnly`, sin `createBrowserClient`. | Reduce superficie XSS, evita exponer tokens a JS y elimina `@supabase/supabase-js` del bundle de cliente. |
| **D4** | `profiles.id` UUID propio; `auth_user_id` nullable y único. | Permite `unclaimed` sin cuenta Auth y conserva el mismo `id` (relaciones, reservas, planes) al reclamar. |
| **D5** | Reclamo automático por correo verificado mediante `ensure_profile()`. | Vincula un `unclaimed` solo cuando el correo está confirmado por Supabase Auth. Sin fusión especulativa. |
| **D6** | RLS activa en todas las tablas; helpers en esquema `private`; sin políticas para `anon`. | `admin` acceso total; `user` solo su perfil; el resto aislado. La base es la última línea de defensa. |
| **D7** | Operaciones de admin vía `/api/admin/*` con el JWT del usuario, nunca con `service_role`. | No se introduce una clave secreta en el runtime. RLS sigue aplicando. |
| **D8** | El rol `admin` no se asigna desde la UI; se promueve con SQL puntual. | Evita escalada de privilegios y deja un único camino auditable. |
| **D9** | `service_sessions` es la entidad canónica de agenda. | Reprogramar una sesión mueve todas las inscripciones; el aforo y la asistencia viven en un solo lugar. |
| **D10** | Planes grupales con **bolsa compartida** (`user_plans.sessions_included`) y beneficiarios en `user_plan_members`. | Modelo simple para “10 sesiones para 4 personas” sin duplicar cupos por persona. |
| **D11** | `timestamptz` + zona IANA `America/Bogota`; formato con `Intl.DateTimeFormat`. | Colombia no tiene DST; se evita drift sin añadir una librería de fechas. |
| **D12** | Borrado lógico (`suspended`, `archived`, `inactive`, `cancelled`); sin borrado físico desde la UI. | Protege historial de reservas, relaciones y planes. |
| **D13** | Nuevos tokens semánticos de feedback y superficies interactivas en `global.css`. | El panel necesita errores, acciones destructivas y estados sin hex sueltos. |
| **D14** | `APP_URL` es la única fuente de URL para Auth, callbacks y canonicals de rutas privadas. | Sin dependencia de dominio propio: `http://localhost:4321` en local o `https://vitalocio.<subdominio>.workers.dev` / dominio propio en producción; Site URL y Redirect URLs de Supabase Auth se derivan de ahí. |
| **D15** | Entorno de servidor validado en runtime con `getEnv()` (Zod + memoización) y caché de perfil firmada con Web Crypto; `PROFILE_COOKIE_SECRET` es un secreto estable del Worker. | En Workers no se usa `import.meta.env` para secretos ni se captura el entorno en top-level; la caché `vc_profile` (TTL 120 s) es válida entre isolates y un secreto corto/ausente falla sin fallback aleatorio. |

### 3.1 `APP_URL` y entornos

`APP_URL` se valida con Zod como URL absoluta sin barra final. Ejemplos soportados:

```dotenv
# Desarrollo local (astro dev / astro preview)
APP_URL=http://localhost:4321

# Cloudflare Workers (subdominio gratuito o dominio propio)
APP_URL=https://vitalocio.<subdominio>.workers.dev
APP_URL=https://vitalocio.example.com
```

Reglas:

- **Auth**: `emailRedirectTo` = `${APP_URL}/auth/callback?next=/admin`.
- **OAuth**: `redirectTo` = `${APP_URL}/auth/callback?next=/admin`.
- **Canonical de rutas privadas**: `${APP_URL}${pathname}`; la landing sigue usando `siteConfig.url`.
- **Supabase Auth**: Site URL = `APP_URL`; Redirect URLs = `${APP_URL}/auth/callback` (y `http://localhost:4321/auth/callback` para local). En producción debe corresponder a la URL pública del Worker.
- **Cloudflare**: `APP_URL` y el resto de variables se configuran como secretos/variables del Worker (no en git); en local se cargan desde `.dev.vars`.
- **Open Graph de rutas privadas**: no se emiten (son `noindex`).
- **Sin `APP_URL`** el arranque falla con un error que enumera la variable faltante, nunca su valor.

> Nota operativa: si en el futuro se compra un dominio, basta cambiar `APP_URL` y los redirects allowlist de Supabase. No hay rutas absolutas hardcodeadas en el código.

---

## 4. Modelo de datos

### 4.1 Diagrama lógico

```text
auth.users (Supabase)
    │ 1:0..1  (auth_user_id, nullable, unique)
    ▼
profiles ──────────────┐
    │ id                 │ id
    │ role               │
    │ categories[]       ├──< guardian_relations >── profiles (member)
    │ account_status     │      guardian_id / member_id
    │                    ├──< services (host_profile_id)
    │                    ├──< corporate_campaigns (corporate_profile_id)
    │                    ├──< user_plans (holder_profile_id)
    │                    └──< bookings (beneficiary_profile_id)
    │
    ├──< services ──< service_sessions ──< bookings
    ├──< spaces ────< service_sessions
    │            └──< bookings (reserva de espacio)
    ├──< plans ────< user_plans ──< user_plan_members >── profiles
    │                    └──< bookings (user_plan_member_id)
    └──< corporate_campaigns ──< campaign_activities ──< bookings
```

### 4.2 Tablas y responsabilidad

| Tabla | Propósito | Cardinalidad clave |
|---|---|---|
| `profiles` | Identidad de negocio: rol, categorías, estado, datos de contacto. | 1 perfil ↔ 0..1 `auth.users` |
| `guardian_relations` | Vínculo acudiente/pagador ↔ beneficiario. | N:M entre perfiles |
| `spaces` | Consultorios de coworking, terraza y espacios de evento. | 1 espacio → N sesiones/reservas |
| `services` | Catálogo de experiencias, programas y servicios. | 1 servicio → N sesiones |
| `service_sessions` | Ocurrencia agendable de un servicio. | 1 sesión → N reservas |
| `plans` | Definición de paquete prepagado (individual o grupal). | 1 plan → N asignaciones |
| `user_plans` | Asignación concreta de un plan a un titular/pagador. | 1 asignación → N beneficiarios |
| `user_plan_members` | Beneficiarios de una asignación. | N:M asignación ↔ perfil |
| `corporate_campaigns` | Campaña empresarial de un `corporate_client`. | 1 campaña → N actividades |
| `campaign_activities` | Jornada o actividad extramural. | 1 actividad → N reservas |
| `bookings` | Inscripción/reserva polimórfica y control de asistencia. | N por sesión/espacio/actividad |

### 4.3 Reglas de integridad resumidas

- Un perfil `unclaimed` **no** tiene `auth_user_id`; uno `active` o `suspended` **sí**.
- Un `role = 'user'` tiene al menos una categoría; un `role = 'admin'` no tiene categorías.
- Un `guardian_relations.member_id` debe tener categoría `member`.
- Un `services.host_profile_id` debe tener categoría `host_partner`.
- Un `corporate_campaigns.corporate_profile_id` debe tener categoría `corporate_client`.
- Una `bookings` tiene **exactamente un** destino según `booking_type`.
- Una reserva `covered_by_plan` exige `user_plan_member_id` y que el miembro pertenezca a un plan vigente con saldo.
- Una reserva de espacio exige `starts_at`/`ends_at`; una de sesión/actividad no los usa (se derivan del destino).
- La asistencia `not_applicable` solo aplica a reservas de espacio.

### 4.4 Glosario operativo

| Término | Significado en el dominio |
|---|---|
| **Titular** | Perfil que contrata o paga: `member` adulto, `host_partner` o `corporate_client`. |
| **Beneficiario** | Perfil `member` que asiste a una actividad; puede ser `unclaimed`. |
| **Acudiente** | Titular vinculado a un beneficiario mediante `guardian_relations` con `can_book`. |
| **Pagador** | Relación con `is_payer = true`; puede o no ser el acudiente. |
| **Sesión** | Ocurrencia fechada de un servicio (`service_sessions`). |
| **Actividad** | Ocurrencia fechada dentro de una campaña (`campaign_activities`). |
| **Bolsa de sesiones** | `user_plans.sessions_included` compartido entre los miembros del plan grupal. |
| **Cupo** | Capacidad de una sesión/actividad; se valida contra reservas no canceladas. |
| **Aforo de espacio** | Capacidad física del espacio; no se reserva por unidad, se reserva por franja. |

---

## 5. Esquema SQL

> Todo el DDL vive en `supabase/migrations/` y se aplica con `supabase db reset` / `supabase db push`. Las migraciones son idempotentes en lo posible (`if not exists`, `create or replace`). No se usa `service_role` en runtime.

### 5.1 Extensiones y esquema privado

```sql
-- 0001_init.sql
create extension if not exists btree_gist;
create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;
```

### 5.2 Tipos enumerados

```sql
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
```

### 5.3 `profiles`

```sql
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
```

### 5.4 `guardian_relations`

```sql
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
```

### 5.5 `spaces`

```sql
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
```

### 5.6 `services` y `service_sessions`

```sql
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
```

### 5.7 `plans`, `user_plans` y `user_plan_members`

```sql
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
```

### 5.8 `corporate_campaigns` y `campaign_activities`

```sql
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
```

### 5.9 `bookings`

```sql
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
```

> **Nota sobre `EXCLUDE`:** `btree_gist` habilita `uuid WITH =`. Las constraints de exclusión cubren sesiones, actividades y reservas de espacio; un cambio de estado a `cancelled` libera la franja automáticamente porque la constraint solo evalúa filas vigentes.

---

## 6. Funciones, triggers y reglas de negocio

### 6.1 Helpers de seguridad (esquema `private`)

```sql
-- Perfil del usuario autenticado.
create or replace function private.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.profiles p
  where p.auth_user_id = auth.uid()
  limit 1;
$$;

-- true solo si el usuario autenticado es admin activo.
create or replace function private.is_admin()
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
      and p.role = 'admin'
      and p.account_status = 'active'
  );
$$;

revoke all on function private.current_profile_id() from public;
revoke all on function private.is_admin() from public;
grant execute on function private.current_profile_id() to authenticated;
grant execute on function private.is_admin() to authenticated;
```

### 6.2 `updated_at` automático

```sql
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
```

### 6.3 RPC de reclamo de perfil

```sql
create or replace function public.ensure_profile()
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
  v_meta jsonb;
  v_full_name text;
  v_first_name text;
  v_last_name text;
  v_profile public.profiles;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select u.email, u.email_confirmed_at, u.raw_user_meta_data
    into v_email, v_confirmed, v_meta
  from auth.users u
  where u.id = v_uid;

  if v_confirmed is null then
    raise exception 'email_not_confirmed' using errcode = '28000';
  end if;

  -- 1. Perfil ya vinculado.
  select * into v_profile
  from public.profiles p
  where p.auth_user_id = v_uid;

  if found then
    return v_profile;
  end if;

  -- 2. Reclamar un perfil unclaimed con el mismo correo verificado.
  if v_email is not null then
    update public.profiles p
       set auth_user_id = v_uid,
           account_status = 'active',
           email = coalesce(p.email, v_email),
           updated_at = now()
     where p.id = (
       select p2.id
       from public.profiles p2
       where p2.auth_user_id is null
         and p2.account_status = 'unclaimed'
         and lower(p2.email) = lower(v_email)
       order by p2.created_at asc
       limit 1
       for update
     )
     returning * into v_profile;

    if found then
      return v_profile;
    end if;
  end if;

  -- 3. Crear perfil nuevo activo.
  v_full_name := nullif(btrim(coalesce(v_meta ->> 'full_name', v_meta ->> 'name', '')), '');
  v_first_name := left(coalesce(
    nullif(split_part(v_full_name, ' ', 1), ''),
    nullif(split_part(v_email, '@', 1), ''),
    'Usuario'
  ), 120);
  v_last_name := left(coalesce(
    nullif(btrim(substr(v_full_name, length(split_part(v_full_name, ' ', 1)) + 1)), ''),
    'Pendiente'
  ), 120);

  insert into public.profiles (
    auth_user_id, role, categories, account_status, first_name, last_name, email
  )
  values (
    v_uid,
    'user',
    array['member']::public.user_category[],
    'active',
    v_first_name,
    v_last_name,
    v_email
  )
  returning * into v_profile;

  return v_profile;
end;
$$;

revoke all on function public.ensure_profile() from public;
grant execute on function public.ensure_profile() to authenticated;
```

> **Reglas del reclamo:** solo se vincula un `unclaimed` cuando `auth.users.email_confirmed_at` no es null y el correo coincide en minúsculas. Nunca se fusionan dos perfiles automáticamente: si el correo no coincide, se crea uno nuevo y el admin resuelve manualmente.

### 6.4 Validaciones de perfiles y relaciones

```sql
-- PostgreSQL no permite subconsultas en CHECK; los duplicados se validan aquí.
create or replace function private.validate_profile_categories()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if cardinality(new.categories) <> cardinality(array(select distinct unnest(new.categories))) then
    raise exception 'profile_categories_duplicated' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function private.validate_guardian_relation()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_member_categories public.user_category[];
  v_member_status public.account_status;
  v_guardian_exists boolean;
begin
  select p.categories, p.account_status
    into v_member_categories, v_member_status
  from public.profiles p
  where p.id = new.member_id;

  if v_member_categories is null then
    raise exception 'guardian_member_not_found' using errcode = '23503';
  end if;

  if not ('member' = any (v_member_categories)) then
    raise exception 'guardian_member_category_required' using errcode = '23514';
  end if;

  if v_member_status = 'suspended' then
    raise exception 'guardian_member_suspended' using errcode = '23514';
  end if;

  select exists (select 1 from public.profiles p where p.id = new.guardian_id)
    into v_guardian_exists;

  if not v_guardian_exists then
    raise exception 'guardian_not_found' using errcode = '23503';
  end if;

  return new;
end;
$$;
```

### 6.5 Validaciones del portafolio y campañas

```sql
create or replace function private.validate_service_host()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.host_profile_id is not null and not exists (
    select 1
    from public.profiles p
    where p.id = new.host_profile_id
      and 'host_partner' = any (p.categories)
      and p.account_status <> 'suspended'
  ) then
    raise exception 'service_host_invalid' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function private.validate_campaign_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.profiles p
    where p.id = new.corporate_profile_id
      and 'corporate_client' = any (p.categories)
      and p.account_status <> 'suspended'
  ) then
    raise exception 'campaign_owner_invalid' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function private.validate_activity_dates()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_starts_on date;
  v_ends_on date;
begin
  select c.starts_on, c.ends_on
    into v_starts_on, v_ends_on
  from public.corporate_campaigns c
  where c.id = new.campaign_id;

  if v_starts_on is null then
    raise exception 'campaign_not_found' using errcode = '23503';
  end if;

  if (new.starts_at at time zone 'America/Bogota')::date < v_starts_on
     or (new.ends_at at time zone 'America/Bogota')::date > v_ends_on then
    raise exception 'activity_outside_campaign_range' using errcode = '23514';
  end if;

  return new;
end;
$$;
```

### 6.6 Validación de reservas, aforo y cupo

```sql
create or replace function private.validate_booking_target()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category public.user_category[];
  v_account public.account_status;
  v_session_status public.session_status;
  v_activity_status public.activity_status;
  v_space_status public.space_status;
  v_min_minutes integer;
  v_plan_member uuid;
begin
  select p.categories, p.account_status
    into v_category, v_account
  from public.profiles p
  where p.id = new.beneficiary_profile_id;

  if v_category is null then
    raise exception 'booking_beneficiary_not_found' using errcode = '23503';
  end if;

  if v_account = 'suspended' then
    raise exception 'booking_beneficiary_suspended' using errcode = '23514';
  end if;

  if new.booking_type <> 'space' and not ('member' = any (v_category)) then
    raise exception 'booking_beneficiary_not_member' using errcode = '23514';
  end if;

  if new.booking_type = 'service_session' then
    select ss.status into v_session_status
    from public.service_sessions ss
    where ss.id = new.service_session_id;
    if v_session_status is null then
      raise exception 'booking_session_not_found' using errcode = '23503';
    end if;
    if v_session_status <> 'scheduled' then
      raise exception 'booking_session_not_schedulable' using errcode = '23514';
    end if;

  elsif new.booking_type = 'campaign_activity' then
    select ca.status into v_activity_status
    from public.campaign_activities ca
    where ca.id = new.campaign_activity_id;
    if v_activity_status is null then
      raise exception 'booking_activity_not_found' using errcode = '23503';
    end if;
    if v_activity_status <> 'scheduled' then
      raise exception 'booking_activity_not_schedulable' using errcode = '23514';
    end if;

  else
    select s.status, s.min_booking_minutes
      into v_space_status, v_min_minutes
    from public.spaces s
    where s.id = new.space_id;
    if v_space_status is null then
      raise exception 'booking_space_not_found' using errcode = '23503';
    end if;
    if v_space_status <> 'available' then
      raise exception 'booking_space_not_available' using errcode = '23514';
    end if;
    if new.ends_at - new.starts_at < make_interval(mins => v_min_minutes) then
      raise exception 'booking_space_min_duration' using errcode = '23514';
    end if;
  end if;

  if new.user_plan_member_id is not null then
    if new.booking_type = 'space' then
      raise exception 'plan_not_applicable_to_space' using errcode = '23514';
    end if;

    select m.member_id into v_plan_member
    from public.user_plan_members m
    where m.id = new.user_plan_member_id;

    if v_plan_member is null then
      raise exception 'booking_plan_member_not_found' using errcode = '23503';
    end if;
    if v_plan_member <> new.beneficiary_profile_id then
      raise exception 'booking_plan_member_mismatch' using errcode = '23514';
    end if;
  end if;

  -- Normaliza la asistencia según el tipo de reserva.
  if new.booking_type = 'space' then
    new.attendance := 'not_applicable';
  elsif new.attendance = 'not_applicable' then
    new.attendance := 'pending';
  end if;

  return new;
end;
$$;

create or replace function private.check_capacity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_capacity integer;
  v_count integer;
  v_status public.session_status;
  v_activity_status public.activity_status;
begin
  if new.status not in ('pending', 'confirmed') then
    return new;
  end if;

  if new.booking_type = 'service_session' then
    select coalesce(ss.capacity_override, s.capacity), ss.status
      into v_capacity, v_status
    from public.service_sessions ss
    join public.services s on s.id = ss.service_id
    where ss.id = new.service_session_id
    for update of ss;

    if v_status <> 'scheduled' then
      raise exception 'session_not_schedulable' using errcode = '23514';
    end if;

    select count(*) into v_count
    from public.bookings b
    where b.booking_type = 'service_session'
      and b.service_session_id = new.service_session_id
      and b.status <> 'cancelled'
      and b.id <> new.id;

  elsif new.booking_type = 'campaign_activity' then
    select ca.capacity, ca.status
      into v_capacity, v_activity_status
    from public.campaign_activities ca
    where ca.id = new.campaign_activity_id
    for update;

    if v_activity_status <> 'scheduled' then
      raise exception 'activity_not_schedulable' using errcode = '23514';
    end if;

    select count(*) into v_count
    from public.bookings b
    where b.booking_type = 'campaign_activity'
      and b.campaign_activity_id = new.campaign_activity_id
      and b.status <> 'cancelled'
      and b.id <> new.id;

  else
    return new;
  end if;

  if v_capacity is not null and v_count >= v_capacity then
    raise exception 'capacity_exceeded' using errcode = '23514';
  end if;

  return new;
end;
$$;

create or replace function private.validate_plan_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan_id uuid;
  v_member_id uuid;
  v_included integer;
  v_expires date;
  v_plan_status public.plan_assignment_status;
  v_used integer;
begin
  if new.payment_status <> 'covered_by_plan' or new.status = 'cancelled' then
    return new;
  end if;

  select m.member_id, up.id, up.sessions_included, up.expires_on, up.status
    into v_member_id, v_plan_id, v_included, v_expires, v_plan_status
  from public.user_plan_members m
  join public.user_plans up on up.id = m.user_plan_id
  where m.id = new.user_plan_member_id
  for update of up;

  if v_member_id is null then
    raise exception 'plan_member_not_found' using errcode = '23503';
  end if;

  if v_member_id <> new.beneficiary_profile_id then
    raise exception 'plan_member_mismatch' using errcode = '23514';
  end if;

  if v_plan_status <> 'active'
     or v_expires < (now() at time zone 'America/Bogota')::date then
    raise exception 'plan_not_active' using errcode = '23514';
  end if;

  select count(*) into v_used
  from public.bookings b
  join public.user_plan_members m on m.id = b.user_plan_member_id
  where m.user_plan_id = v_plan_id
    and b.status <> 'cancelled'
    and b.id <> new.id;

  if v_used >= v_included then
    raise exception 'plan_exhausted' using errcode = '23514';
  end if;

  return new;
end;
$$;

create or replace function private.validate_booking_status_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.booking_type <> 'space'
     and new.attendance <> 'pending'
     and new.status not in ('confirmed', 'completed') then
    raise exception 'attendance_requires_confirmed_booking' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    return new;
  end if;

  if new.status = old.status then
    return new;
  end if;

  if old.status in ('cancelled', 'completed', 'no_show') then
    raise exception 'booking_status_final' using errcode = '23514';
  end if;

  if old.status = 'pending' and new.status in ('confirmed', 'cancelled') then
    return new;
  end if;

  if old.status = 'confirmed' and new.status in ('completed', 'no_show', 'cancelled') then
    return new;
  end if;

  raise exception 'booking_status_invalid_transition' using errcode = '23514';
end;
$$;

create or replace function private.enforce_plan_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_max integer;
  v_count integer;
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = new.member_id and 'member' = any (p.categories)
  ) then
    raise exception 'plan_member_category_required' using errcode = '23514';
  end if;

  select p.max_members into v_max
  from public.user_plans up
  join public.plans p on p.id = up.plan_id
  where up.id = new.user_plan_id
  for update of up;

  select count(*) into v_count
  from public.user_plan_members m
  where m.user_plan_id = new.user_plan_id
    and m.id <> new.id;

  if v_max is not null and v_count >= v_max then
    raise exception 'plan_max_members_exceeded' using errcode = '23514';
  end if;

  return new;
end;
$$;
```

### 6.7 Conflictos de espacio entre tablas

Las constraints `EXCLUDE` cubren solapamientos dentro de una misma tabla. Este trigger cubre el cruce entre sesiones, actividades y reservas de espacio, y serializa por espacio con un lock de transacción.

```sql
create or replace function private.assert_space_free()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_space uuid;
  v_from timestamptz;
  v_to timestamptz;
  v_conflict boolean;
begin
  if tg_table_name = 'service_sessions' then
    if new.status <> 'scheduled' then return new; end if;
    v_space := new.space_id; v_from := new.starts_at; v_to := new.ends_at;
  elsif tg_table_name = 'campaign_activities' then
    if new.status <> 'scheduled' then return new; end if;
    v_space := new.space_id; v_from := new.starts_at; v_to := new.ends_at;
  elsif tg_table_name = 'bookings' then
    if new.booking_type <> 'space' or new.status not in ('pending', 'confirmed') then
      return new;
    end if;
    v_space := new.space_id; v_from := new.starts_at; v_to := new.ends_at;
  else
    return new;
  end if;

  if v_space is null then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_space::text, 0));

  select exists (
    select 1
    from public.service_sessions ss
    where ss.space_id = v_space
      and ss.status = 'scheduled'
      and (tg_table_name <> 'service_sessions' or ss.id <> new.id)
      and tstzrange(ss.starts_at, ss.ends_at, '[)')
          && tstzrange(v_from, v_to, '[)')
  ) or exists (
    select 1
    from public.campaign_activities ca
    where ca.space_id = v_space
      and ca.status = 'scheduled'
      and (tg_table_name <> 'campaign_activities' or ca.id <> new.id)
      and tstzrange(ca.starts_at, ca.ends_at, '[)')
          && tstzrange(v_from, v_to, '[)')
  ) or exists (
    select 1
    from public.bookings b
    where b.booking_type = 'space'
      and b.status in ('pending', 'confirmed')
      and b.space_id = v_space
      and (tg_table_name <> 'bookings' or b.id <> new.id)
      and tstzrange(b.starts_at, b.ends_at, '[)')
          && tstzrange(v_from, v_to, '[)')
  ) into v_conflict;

  if v_conflict then
    raise exception 'space_time_conflict' using errcode = '23P01';
  end if;

  return new;
end;
$$;
```

### 6.8 Sincronización con `auth.users`

```sql
create or replace function private.sync_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    update public.profiles p
       set auth_user_id = null,
           account_status = 'unclaimed',
           updated_at = now()
     where p.auth_user_id = old.id;
    return old;
  end if;

  if new.email is distinct from old.email and new.email is not null then
    update public.profiles p
       set email = new.email,
           updated_at = now()
     where p.auth_user_id = new.id
       and not exists (
         select 1 from public.profiles q
         where q.id <> p.id and lower(q.email) = lower(new.email)
       );
  end if;

  return new;
end;
$$;

create trigger on_auth_user_updated
  after update of email on auth.users
  for each row execute function private.sync_auth_user();

create trigger on_auth_user_deleted
  after delete on auth.users
  for each row execute function private.sync_auth_user();
```

> El trigger sobre `auth.users` se crea desde una migración ejecutada con privilegios de `postgres`. Si el proyecto Supabase no lo permite, se sustituye por una tarea administrativa documentada; el reclamo de perfil no depende de él.

### 6.9 Asignación de triggers

```sql
create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

create trigger set_guardian_relations_updated_at
  before update on public.guardian_relations
  for each row execute function private.set_updated_at();

create trigger set_spaces_updated_at
  before update on public.spaces
  for each row execute function private.set_updated_at();

create trigger set_services_updated_at
  before update on public.services
  for each row execute function private.set_updated_at();

create trigger set_service_sessions_updated_at
  before update on public.service_sessions
  for each row execute function private.set_updated_at();

create trigger set_plans_updated_at
  before update on public.plans
  for each row execute function private.set_updated_at();

create trigger set_user_plans_updated_at
  before update on public.user_plans
  for each row execute function private.set_updated_at();

create trigger set_corporate_campaigns_updated_at
  before update on public.corporate_campaigns
  for each row execute function private.set_updated_at();

create trigger set_campaign_activities_updated_at
  before update on public.campaign_activities
  for each row execute function private.set_updated_at();

create trigger set_bookings_updated_at
  before update on public.bookings
  for each row execute function private.set_updated_at();

-- Validaciones
create trigger validate_profile_categories
  before insert or update on public.profiles
  for each row execute function private.validate_profile_categories();

create trigger validate_guardian_relation
  before insert or update on public.guardian_relations
  for each row execute function private.validate_guardian_relation();

create trigger validate_service_host
  before insert or update on public.services
  for each row execute function private.validate_service_host();

create trigger validate_campaign_owner
  before insert or update on public.corporate_campaigns
  for each row execute function private.validate_campaign_owner();

create trigger validate_activity_dates
  before insert or update on public.campaign_activities
  for each row execute function private.validate_activity_dates();

create trigger validate_booking_target
  before insert or update on public.bookings
  for each row execute function private.validate_booking_target();

create trigger check_booking_capacity
  before insert or update of status, service_session_id, campaign_activity_id
  on public.bookings
  for each row execute function private.check_capacity();

create trigger validate_booking_plan_quota
  before insert or update of status, user_plan_member_id, payment_status
  on public.bookings
  for each row execute function private.validate_plan_quota();

create trigger validate_booking_status_transition
  before insert or update of status, attendance
  on public.bookings
  for each row execute function private.validate_booking_status_transition();

create trigger enforce_plan_scope
  before insert or update on public.user_plan_members
  for each row execute function private.enforce_plan_scope();

-- Conflictos de espacio (cruce entre tablas)
create trigger assert_space_free_sessions
  before insert or update of space_id, starts_at, ends_at, status
  on public.service_sessions
  for each row execute function private.assert_space_free();

create trigger assert_space_free_activities
  before insert or update of space_id, starts_at, ends_at, status
  on public.campaign_activities
  for each row execute function private.assert_space_free();

create trigger assert_space_free_bookings
  before insert or update of space_id, starts_at, ends_at, status, booking_type
  on public.bookings
  for each row execute function private.assert_space_free();
```

---

## 7. Row Level Security

### 7.1 Activación y matriz

```sql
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
```

| Tabla | `anon` | `user` (no admin) | `admin` |
|---|---|---|---|
| `profiles` | Sin acceso | `SELECT` solo su fila (`auth_user_id = auth.uid()`) | `ALL` |
| `guardian_relations` | Sin acceso | Sin acceso en 1B | `ALL` |
| `spaces` | Sin acceso | Sin acceso | `ALL` |
| `services` | Sin acceso | Sin acceso | `ALL` |
| `service_sessions` | Sin acceso | Sin acceso | `ALL` |
| `plans` | Sin acceso | Sin acceso | `ALL` |
| `user_plans` | Sin acceso | Sin acceso | `ALL` |
| `user_plan_members` | Sin acceso | Sin acceso | `ALL` |
| `corporate_campaigns` | Sin acceso | Sin acceso | `ALL` |
| `campaign_activities` | Sin acceso | Sin acceso | `ALL` |
| `bookings` | Sin acceso | Sin acceso | `ALL` |
| Vistas | Sin acceso | Según RLS subyacente | `ALL` |

### 7.2 Políticas

```sql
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
```

### 7.3 Grants

```sql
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
```

> No se conceden privilegios a `anon`. `service_role` conserva sus privilegios de Supabase, pero la aplicación **no** lo usa: ninguna variable de entorno ni endpoint lo referencia.

---

## 8. Vistas de apoyo

Todas usan `security_invoker = on` para que RLS siga aplicando.

### 8.1 `v_booking_detail`

```sql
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
```

### 8.2 `v_agenda`

```sql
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
```

### 8.3 `v_user_plan_usage`

```sql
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
```

```sql
grant select on public.v_booking_detail, public.v_agenda, public.v_user_plan_usage
  to authenticated;
revoke all on public.v_booking_detail, public.v_agenda, public.v_user_plan_usage
  from anon;
```

---

## 9. RPCs transaccionales del administrador

Las operaciones multi-fila se ejecutan en una sola transacción. Todas son `security invoker` y verifican `private.is_admin()` de forma explícita, además de la RLS.

### 9.1 `admin_assign_plan`

```sql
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
```

### 9.2 `admin_create_group_booking`

```sql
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
```

### 9.3 `admin_cancel_service_session`

```sql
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
```

---

## 10. Autenticación y protección de rutas

### 10.1 Variables de entorno

`src/lib/env.ts` valida el entorno **solo en servidor y en runtime** mediante `getEnv()`: lee `process.env` del Worker/entorno (con `nodejs_compat`), valida con Zod, memoiza el resultado por isolate y no ejecuta ningún parse en top-level ni lee `import.meta.env`. Ninguna variable lleva prefijo `PUBLIC_`.

```ts
// src/lib/env.ts (resumen)
const envSchema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_ANON_KEY: z.string().min(20),
  APP_URL: z.url().transform((value) => value.replace(/\/+$/, '')),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PROFILE_COOKIE_SECRET: z.string().min(32),
});

// getEnv(): lee process.env, valida y memoiza por firma de valores.
// Si falta o es inválida una variable, lanza un Error enumerando solo las claves afectadas.
```

```dotenv
# .env.example / .dev.vars — versionado el ejemplo, sin valores reales
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_ANON_KEY=<anon-key>
APP_URL=http://localhost:4321
NODE_ENV=development
PROFILE_COOKIE_SECRET=<secreto-aleatorio-de-al-menos-32-caracteres>
```

Reglas:

- `.env`, `.dev.vars`, `.wrangler/` y `.cloudflare/` están en `.gitignore`; `.env.example` se versiona y documenta las 5 variables.
- En local, `.dev.vars` alimenta `process.env` vía `@astrojs/cloudflare`/`cloudflare.config.ts`; en CI se usan placeholders; en producción son secretos/variables del Worker.
- No existe `SUPABASE_SERVICE_ROLE_KEY` en la aplicación; el cliente nunca recibe `SUPABASE_URL`, `SUPABASE_ANON_KEY` ni `PROFILE_COOKIE_SECRET` (`npm run check:budgets` lo verifica).
- El error de validación enumera claves ausentes/inválidas, nunca valores.
- `APP_URL` no admite barra final; se normaliza.
- `PROFILE_COOKIE_SECRET` exige al menos 32 caracteres/bytes de entropía y es estable entre isolates; ausente o corto falla sin fallback aleatorio.

### 10.2 Cliente único de Supabase

```ts
// src/lib/supabase.ts
import { createServerClient } from '@supabase/ssr';
import type { AstroCookies } from 'astro';
import { getEnv } from './env';
import type { Database } from './database.types';

export function createSupabaseServerClient(cookies: AstroCookies) {
  const env = getEnv();
  return createServerClient<Database>(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => cookies.getAll().map(({ name, value }) => ({ name, value })),
      setAll: (items) => {
        for (const { name, value, options } of items) {
          cookies.set(name, value, {
            ...options,
            httpOnly: true,
            sameSite: 'lax',
            secure: env.NODE_ENV === 'production',
            path: '/',
          });
        }
      },
    },
    auth: {
      flowType: 'pkce',
      detectSessionInUrl: false,
      persistSession: true,
      autoRefreshToken: true,
    },
  });
}
```

- No existe `createBrowserClient` ni import de `@supabase/supabase-js` en islas Vue.
- `src/lib/database.types.ts` se genera con `supabase gen types typescript --local` y **no se edita a mano**.
- El cliente se crea una vez por petición y se guarda en `Astro.locals.supabase`.

> **Sincronizado con `src/lib/supabase.ts` (Subfase 1B.1):** el código real se
> aparta del bloque anterior en tres puntos, todos aprobados en 1B.1:
> 1. La firma es `createSupabaseServerClient(context)` —no `(cookies)`— porque
>    `AstroCookies` no expone `getAll()` en Astro 7: los pares se leen de la
>    cabecera `Cookie` de `context.request` con `decodeURIComponent`.
> 2. `setAll` recibe un segundo argumento `headers` con las cabeceras
>    anti-caché de Supabase; como `APIContext` tampoco expone `response`, se
>    acumulan en un `WeakMap<Request, Headers>` y se aplican con
>    `applySupabaseCacheHeaders(context, response)` (ver §10.4).
> 3. `NODE_ENV` se valida en runtime (`development` por defecto) y en producción se configura explícitamente como `production` en el Worker para que `Secure` esté activo; nunca se lee `import.meta.env`.

### 10.3 `astro.config.ts`

```ts
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import sitemap from '@astrojs/sitemap';
import vue from '@astrojs/vue';
import tailwindcss from '@tailwindcss/vite';
import { siteConfig } from './src/data/site';

export default defineConfig({
  site: siteConfig.url,
  output: 'static',
  trailingSlash: 'never',
  adapter: cloudflare({ imageService: 'compile' }),
  session: false,
  integrations: [
    sitemap({
      filter: (page) =>
        !page.includes('/ui-kit') &&
        !page.includes('/admin') &&
        !page.includes('/acceso') &&
        !page.includes('/403') &&
        !page.includes('/auth') &&
        !page.includes('/api/'),
    }),
    vue(),
    landingRevealGuard(),
  ],
  security: { checkOrigin: true },
  prefetch: { defaultStrategy: 'hover' },
  vite: { plugins: [externalParallaxAssets(), tailwindcss()] },
});
```

- `output: 'static'` se conserva: la landing se prerenderiza y cada ruta privada declara `export const prerender = false`.
- `cloudflare({ imageService: 'compile' })` preoptimiza imágenes en build con Sharp y sirve assets estáticos desde el binding `ASSETS`; no requiere el binding `IMAGES` ni KV `SESSION` (`session: false`).
- `cloudflare.config.ts` declara el Worker (`compatibilityDate: '2026-12-16'`, `compatibilityFlags: ['nodejs_compat']`, `assets.htmlHandling: 'drop-trailing-slash'`) y bindings `secret` para las 5 variables; `wrangler.jsonc` mantiene el espejo de metadatos.
- `landingRevealGuard()` retira el prefetch de la landing y exige exactamente 2 `<script>`; `externalParallaxAssets()` reescribe los modelos ONNX y el wasm de ONNX Runtime a jsDelivr porque Workers rechaza assets > 25 MiB.
- El build emite `.cloudflare/output/v1/workers/default/assets/` y `bundle/`; `dist/` ya no se genera.
- `security.checkOrigin` protege los `POST` de endpoints propios.

### 10.4 Middleware

```ts
// src/middleware.ts
import { defineMiddleware } from 'astro:middleware';
import {
  applySupabaseCacheHeaders,
  createSupabaseServerClient,
} from './lib/supabase';

const PRIVATE_PREFIXES = ['/admin', '/api/admin', '/api/auth', '/auth/'];
const SECURITY_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function isPrivate(pathname: string): boolean {
  return pathname === '/acceso' || PRIVATE_PREFIXES.some((p) => pathname.startsWith(p));
}

export const onRequest = defineMiddleware(async (context, next) => {
  if (!isPrivate(context.url.pathname)) {
    return next(); // La landing no paga ningún coste.
  }

  // Astro 7: `APIContext` no expone `response`, así que el cliente recibe el
  // contexto completo y acumula sus cabeceras anti-caché internamente.
  const supabase = createSupabaseServerClient(context);
  context.locals.supabase = supabase;

  const {
    data: { user },
  } = await supabase.auth.getUser(); // Nunca getSession().

  context.locals.user = user ?? null;
  context.locals.profile = null;

  if (user) {
    // Copia firmada (HMAC + TTL 120 s) para no repetir el RPC en cada clic.
    const cached = readSessionProfile(context.cookies, user.id);
    if (cached) {
      context.locals.profile = cached;
    } else {
      const { data } = await supabase.rpc('ensure_profile');
      if (data) {
        const profile = toSessionProfile(data);
        context.locals.profile = profile;
        writeSessionProfile(context.cookies, user.id, profile);
      }
    }
  } else {
    clearSessionProfile(context.cookies);
  }

  // Toda respuesta privada lleva las cabeceras de Supabase y las de seguridad.
  // Se aplica en cada salida: `getUser()` puede haber refrescado tokens y
  // escrito cookies antes de un `redirect` o un 403.
  const protect = (response: Response): Response => {
    applySupabaseCacheHeaders(context, response);
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
      response.headers.set(key, value);
    }
    return response;
  };

  if (context.url.pathname.startsWith('/admin')) {
    if (!user) {
      const nextPath = encodeURIComponent(context.url.pathname + context.url.search);
      return protect(context.redirect(`/acceso?next=${nextPath}`));
    }

    const profile = context.locals.profile;
    if (!profile || profile.role !== 'admin' || profile.account_status !== 'active') {
      return protect(
        new Response('Acceso denegado', {
          status: 403,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }),
      );
    }
  }

  return protect(await next());
});
```

> **Sincronizado con `src/lib/supabase.ts` (Subfase 1B.1):** la firma real es
> `createSupabaseServerClient(context)` —no `(cookies: AstroCookies)`— porque
> en Astro 7 `Astro.cookies` no tiene `getAll()` (la cabecera `Cookie` se lee
> desde `context.request`) y `APIContext` ya no expone `response`. Por eso
> `setAll` acumula las cabeceras anti-caché que entrega `@supabase/ssr` y el
> helper `applySupabaseCacheHeaders(context, response)` las traslada a la
> respuesta en cada salida del middleware.

```ts
// src/env.d.ts
declare namespace App {
  interface Locals {
    supabase: import('@supabase/supabase-js').SupabaseClient<import('./lib/database.types').Database>;
    user: import('@supabase/supabase-js').User | null;
    profile: import('./lib/profile-cache').SessionProfile | null;
  }
}
```

#### Caché firmada del perfil (`src/lib/profile-cache.ts`)

`getUser()` sigue validando la sesión en **cada** petición privada, pero
`ensure_profile()` pasa a ejecutarse solo la primera vez (o al caducar la
caché). El middleware guarda una copia mínima del perfil
(`id`, `role`, `account_status`, `first_name`, `last_name`, `email`) en la
cookie `vc_profile`:

- **Firma HMAC-SHA256** con Web Crypto (`crypto.subtle`), sin `node:crypto`
  ni `Buffer`, usando `PROFILE_COOKIE_SECRET` como secreto estable del
  Worker (mismo secreto entre isolates): un usuario no puede fabricarse
  `role = 'admin'`; el campo `uid` liga la cookie a la sesión de
  `getUser()` y la verificación usa `crypto.subtle.verify`.
- **`HttpOnly`, `SameSite=Lax`, `Secure` en producción**, `path=/` y
  `maxAge = 120 s`. Un `ensure_profile()` posterior solo refresca la copia.
- `readSessionProfile`, `writeSessionProfile` y `clearSessionProfile` son
  `async`; `/auth/callback`, `POST /api/auth/verify` y el middleware las
  esperan con `await`. La cookie conserva versión 2, TTL 120 s,
  `HttpOnly`, `SameSite=Lax`, `Secure` en producción y `Path=/`.
- La caché es solo de lectura para el panel: RLS y las políticas de Supabase
  no cambian. Un cambio de rol/nombre tarda como máximo el TTL en reflejarse
  en la navegación.

Reglas:

1. `getUser()` valida el JWT contra Supabase; `getSession()` no se usa nunca en servidor.
2. `ensure_profile()` solo se ejecuta si no hay copia firmada vigente del perfil (TTL 120 s); es idempotente y barata.
3. `next` se sanea: solo rutas que empiezan por `/admin`, sin `//`, `\`, `http:`, `javascript:`.
4. Los endpoints `/api/admin/*` revalidan con `requireAdmin()` aunque el middleware ya haya pasado.
5. `PATCH`/`POST`/`DELETE` en `/api/*` verifican `Origin` contra `APP_URL` y `Sec-Fetch-Site` cuando exista.
6. Las respuestas privadas nunca se cachean.

### 10.5 Rutas de autenticación

| Ruta | Método | Comportamiento |
|---|---|---|
| `/acceso` | GET | Página SSR `noindex`. Si el perfil es admin activo → `/admin`. Si hay sesión sin rol admin → estado “sin acceso” + salir. Si no hay sesión → formulario. |
| `/auth/callback` | GET | Intercambia `code` por sesión (PKCE/OAuth/magic link), valida `next` y redirige. |
| `POST /api/auth/otp` | POST | `signInWithOtp` con `shouldCreateUser: true` y `emailRedirectTo`. Respuesta genérica. |
| `POST /api/auth/verify` | POST | `verifyOtp({ email, token, type: 'email' })`. Crea cookies de sesión. |
| `GET /api/auth/oauth/[provider]` | GET | Inicia Google o Microsoft (`azure`). Allowlist estricta. |
| `POST /api/auth/signout` | POST | `signOut()` y redirect a `/acceso`. |

#### Flujo Email OTP

1. El usuario escribe su correo.
2. `POST /api/auth/otp` llama a `signInWithOtp` con `emailRedirectTo = ${APP_URL}/auth/callback?next=/admin`.
3. La plantilla de Supabase envía **código de 6 dígitos y magic link** (`{{ .Token }}` y `{{ .ConfirmationURL }}`).
4. El usuario introduce el código en un único input o hace clic en el enlace.
5. `verifyOtp` o `exchangeCodeForSession` crean la sesión.
6. El middleware ejecuta `ensure_profile()` (o reutiliza la copia firmada) y redirige a `/admin` si es admin; si no, a `/acceso` con el estado correspondiente. `/auth/callback` y `/api/auth/verify` escriben esa copia al crear la sesión.

#### Flujo OAuth

```ts
const provider = context.params.provider; // 'google' | 'azure'
if (provider !== 'google' && provider !== 'azure') {
  return new Response('Proveedor no soportado', { status: 400 });
}

const { data, error } = await supabase.auth.signInWithOAuth({
  provider,
  options: {
    redirectTo: `${getEnv().APP_URL}/auth/callback?next=/admin`,
    scopes: 'email profile openid',
  },
});

if (error || !data.url) {
  return context.redirect('/acceso?error=oauth');
}
return context.redirect(data.url);
```

- Microsoft se configura como `azure` con tenant `common` para admitir cuentas personales y organizacionales.
- Los callbacks registrados en Supabase son `${APP_URL}/auth/callback` para cada entorno.
- No se aceptan `next` externos.

#### UX de `/acceso`

- Un solo campo de correo (`autocomplete="email"`, `inputmode="email"`).
- OTP en un único input: `autocomplete="one-time-code"`, `inputmode="numeric"`, `maxlength="6"`, `pattern="[0-9]{6}"`; se permite pegar.
- Botones “Continuar con Google” y “Continuar con Microsoft”.
- Reenvío con cuenta atrás de 60 s y `aria-live` para estados.
- Mensajes genéricos: “Si el correo existe, enviamos un código”, sin enumerar cuentas.
- Sin enlaces a términos/privacidad hasta que existan documentos reales.

### 10.6 Bootstrap del primer administrador

1. Crear el usuario en Supabase Auth (OTP o Google).
2. Iniciar sesión una vez para que `ensure_profile()` cree el perfil `active`.
3. Ejecutar una sola vez en el SQL Editor:

```sql
update public.profiles
   set role = 'admin',
       categories = '{}'::public.user_category[],
       account_status = 'active',
       updated_at = now()
 where lower(email) = lower('admin@vitalocio.com');
```

No existe endpoint, botón ni formulario para asignar `role = 'admin'`. Cualquier promoción futura requiere SQL manual y auditoría.

### 10.7 Pruebas RLS obligatorias

Archivo `supabase/tests/rls.test.sql`, ejecutado con `supabase test db`:

```sql
begin;
set local role authenticated;
set local request.jwt.claims =
  '{"sub":"<uuid-user>","role":"authenticated","email":"user@example.com"}';

select count(*) from public.profiles;        -- 1 (solo el propio)
select count(*) from public.services;        -- 0
select count(*) from public.bookings;        -- 0
update public.profiles set role = 'admin';   -- 0 filas
rollback;
```

Matriz mínima:

| Caso | Esperado |
|---|---|
| `anon` → `select * from services` | `permission denied` |
| `user` → `select * from profiles` | Solo su fila |
| `user` → `select * from bookings` | 0 filas |
| `user` → `update profiles set role='admin'` | 0 filas |
| `admin` → CRUD en todas las tablas | Permitido |
| `ensure_profile()` con correo no confirmado | Error `email_not_confirmed` |
| `ensure_profile()` con `unclaimed` coincidente | Vincula y activa |
| Reserva que excede aforo | Error `capacity_exceeded` |
| Reserva de espacio solapada | Error `space_time_conflict` |
| Reserva con plan agotado | Error `plan_exhausted` |

---

## 11. Panel de administración `/admin`

### 11.1 Rutas y responsabilidades

| Ruta | Contenido | Isla principal |
|---|---|---|
| `/admin` | Dashboard: próximas reservas, asistencias pendientes, perfiles sin reclamar, planes por vencer, campañas activas. | Ninguna (SSR puro) |
| `/admin/usuarios` | Listado, búsqueda, filtros, creación de perfiles y suspensión. | `UsersManager.vue` |
| `/admin/usuarios/[id]` | Perfil, relaciones acudiente↔beneficiario, planes, reservas e historial. | `UserDetailPanel.vue`, `RelationsPanel.vue` |
| `/admin/portafolio` | Servicios/programas y sus sesiones. | `ServicesManager.vue`, `ServiceSessionsPanel.vue` |
| `/admin/espacios` | Espacios, tarifas, amenidades y disponibilidad. | `SpacesManager.vue` |
| `/admin/planes` | Catálogo de planes y asignaciones individuales/grupales. | `PlansManager.vue`, `PlanAssignmentPanel.vue` |
| `/admin/campanas` | Campañas empresariales y actividades extramurales. | `CampaignsManager.vue` |
| `/admin/agenda` | Agenda unificada, reservas, reprogramación, asistencia y pago. | `BookingsManager.vue` |

Todas las páginas:

```ts
export const prerender = false;
```

```astro
<AdminLayout title="Usuarios">
  <!-- contenido SSR -->
</AdminLayout>
```

- `AdminLayout` es independiente de `BaseLayout`: importa `global.css` y las fuentes, pero no incluye Header/Footer públicos.
- `<meta name="robots" content="noindex, nofollow">`.
- `Cache-Control: private, no-store`.
- Excluidas de sitemap y bloqueadas en `robots.txt`.
- Canonical construido con `new URL(Astro.url.pathname, getEnv().APP_URL)`, no con `siteConfig.url`.

### 11.2 Shell del administrador

`src/layouts/AdminLayout.astro`:

- Sidebar con secciones (Operación, Catálogo, Personas) y `aria-current="page"`.
- Topbar con nombre/correo del admin, `ThemeToggle` visible en escritorio y móvil, y formulario `POST /api/auth/signout`.
- `<main id="contenido">` con skip link propio del panel.
- Navegación móvil con `<details>` + `<summary>` (sin JS).
- Sin Header/Footer públicos.
- Densidad de aplicación: `text-sm`, filas de 44 px mínimo, targets táctiles de 44×44 px.
- Tema claro/oscuro compartido con la landing: `ThemeBoot` como primer elemento de `<head>` y `ThemeToggleScript` para sincronizar `[data-theme-toggle]` (T-002).
- `src/styles/forms.css` importado solo en los layouts privados y `/acceso` (nunca en la landing): rejilla de 2 columnas en desktop y 1 en móvil, secciones `fieldset/legend`, métrica única de controles y foco visible.
- Fondo `bg-bg-surface`, texto `text-text-primary`, bordes `border-border-subtle`.

### 11.3 Islas Vue 3

- `<script setup lang="ts">` exclusivamente.
- `client:load` solo en la isla de la página; una isla por módulo.
- Datos iniciales renderizados en servidor y pasados como props serializables (fechas ISO 8601, sin `Date`).
- Las islas **no** importan Supabase; llaman a `/api/admin/*` con `fetch` same-origin y `credentials: 'same-origin'`.
- Tras una mutación exitosa, la isla actualiza su estado local y, si cambia el agregado, hace `router.refresh()` de Astro o recarga la página.
- Iconos: SVG inline con `stroke="currentColor"`; `@lucide/astro` solo en componentes Astro.

### 11.4 Tokens nuevos de diseño

Se añaden a `src/styles/global.css`, con fallback hex + `oklch` y `light-dark()`. Ningún componente usa hex.

```css
:root {
  /* Rojo de acción y feedback */
  --vc-red-700: #b91c1c;
  --vc-red-600: #dc2626;
  --vc-red-400: #f87171;
  --vc-red-950: #450a0a;
}

@supports (color: oklch(0% 0 0)) {
  :root {
    --vc-red-700: oklch(50.54% 0.1905 27.52);
    --vc-red-600: oklch(57.71% 0.2152 27.33);
    --vc-red-400: oklch(71.06% 0.1661 22.22);
    --vc-red-950: oklch(25.75% 0.0886 26.04);
  }
}

:root {
  --color-feedback-danger-ink: light-dark(var(--vc-red-700), var(--vc-red-400));
  --color-feedback-danger-surface: light-dark(
    color-mix(in oklab, var(--vc-red-600) 10%, var(--vc-ivory-50)),
    color-mix(in oklab, var(--vc-red-400) 16%, var(--vc-navy-950))
  );
  --color-feedback-danger-border: light-dark(
    color-mix(in oklab, var(--vc-red-600) 35%, var(--vc-ivory-50)),
    color-mix(in oklab, var(--vc-red-400) 40%, var(--vc-navy-950))
  );

  --color-feedback-success-ink: light-dark(var(--vc-lime-ink), var(--vc-lime));
  --color-feedback-warning-ink: light-dark(var(--vc-amber-ink), var(--vc-amber));
  --color-feedback-info-ink: light-dark(var(--vc-cyan-ink), var(--vc-cyan));

  --color-action-danger: var(--vc-red-700);
  --color-action-danger-hover: var(--vc-red-950);
  --color-action-danger-text: var(--vc-white);

  --color-bg-hover: color-mix(in oklab, var(--color-text-primary) 6%, transparent);
  --color-bg-selected: color-mix(in oklab, var(--vc-cyan) 14%, transparent);
  --color-border-danger: var(--color-feedback-danger-border);
}
```

Reglas de uso:

- Errores: texto/ícono con `--color-feedback-danger-ink`, nunca solo color.
- Botón destructivo: `--color-action-danger` con texto `--color-action-danger-text`; el hover oscurece, no aclara.
- Badges de estado: texto principal + punto/borde de tono, siguiendo la spec 01.
- Contraste mínimo: 4.5:1 para texto, 3:1 para bordes de control y focos.
- Verificación obligatoria en claro, oscuro, `prefers-contrast: more` y `forced-colors: active`.

### 11.5 Componentes compartidos

| Componente | Responsabilidad |
|---|---|
| `AppDialog.vue` | `<dialog>` nativo, `showModal()`, cierre con botón visible, `Esc` y `form method="dialog"`; panel en columna con body scrollable y footer fijo; el botón primario se asocia al `<form>` del body con `type="submit" form="id"`. |
| `ConfirmDialog.vue` | Confirmación destructiva con verbo explícito; nunca `window.confirm`. |
| `DataTable.vue` | `<table>` semántica, `<caption>`, `scope`, cabeceras sticky, contenedor enfocable; hover y `:focus-within` con transición de 160 ms y respeto a `prefers-reduced-motion`; metadatos `minWidth` y `nowrap` por columna para evitar compresión de fechas/cifras en escritorio, neutralizados en el modo tarjeta móvil. |
| `StackedDateTime.vue` | Fecha y hora de Bogotá en dos líneas (`formatBogotaDate` + `formatBogotaTime`) para columnas de tablas, sin partir palabras ni duplicar la fecha. |
| `StatusBadge.vue` | Estado con texto + tono; sin depender del color. |
| `FormField.vue` | `<label>`, ayuda persistente, `aria-invalid`, `aria-describedby`, error por campo con icono y contador opcional (`counter`). |
| `NumberField.vue` | Entero accesible con `type="text"`, `inputmode="numeric"`, filtrado a dígitos, sufijo opcional y sin spinner nativo; emite string compatible con `useForm()`. |
| `TextareaField.vue` | Textarea con `field-sizing: content` (fallback `rows`), contador `actual / máximo`, `maxlength`, `disabled` y reenvío de eventos para `useForm()`. |
| `ChoiceGroup.vue` | Radios/checkboxes nativos en pills con `fieldset/legend`, ayuda, error, `required` visual y estados `:focus-visible`/`forced-colors`. |
| `SwitchField.vue` | Checkbox nativo con `role="switch"` para booleanos únicos, etiqueta visible, pista y error opcionales. |
| `EmptyState.vue` | Estado vacío con acción primaria. |
| `ToastRegion.vue` | Región `aria-live="polite"` para confirmaciones. |
| `PaginationNav.vue` | Paginación con enlaces reales y fallback GET. |
| `CurrencyInput.vue` | Entero COP, sin decimales, formateo con `Intl.NumberFormat`. |
| `DateTimeField.vue` | `datetime-local` etiquetado “Hora de Colombia (America/Bogota)”. |

### 11.6 Composables

| Composable | Contrato |
|---|---|
| `useApi()` | `request<T>(url, init)` tipado; parsea `{ ok, data } | { ok, error }`; aborta al desmontar. |
| `useDialog()` | `open()`, `close()`, devuelve foco al disparador. |
| `useForm()` | Valida en `blur` y `submit`, limpia error en `input`, mapea errores de servidor por campo. |
| `useToast()` | `success()`, `error()`, `info()`; cola con timeout. |
| `useUrlFilters()` | Sincroniza filtros con `URLSearchParams`; fallback GET sin JS. |
| `useConfirm()` | Envuelve `ConfirmDialog` en una promesa. |

### 11.7 Patrones de interacción

- **Diálogos:** `<dialog>` con `::backdrop { background: var(--color-overlay) }`; animación breve de opacidad/transform; `prefers-reduced-motion` desactiva la animación.
- **Tablas:** contenedor con `tabindex="0"`, `role="region"` y `aria-label`; en móvil se apilan como tarjetas con etiquetas inyectadas por CSS (`data-label`).
- **Formularios:** capa común `src/styles/forms.css` (solo layouts privados y `/acceso`); `<label>` visible, `required` nativo, resumen de errores con `role="alert"` y foco al primer error. Los formularios largos agrupan con `<fieldset class="form-section"><legend>`; los diálogos asocian el submit del footer con `form="<id>"` y `@submit.prevent` para habilitar Enter sin doble envío. Los numéricos usan `NumberField`, las notas/descripciones `TextareaField`, las opciones cortas `ChoiceGroup`, los booleanos `SwitchField`; los selects nativos se reservan para listas largas. El botón de envío solo se deshabilita durante la petición, no para bloquear validación.
- **Estados:** vacío con acción; error con reintento; carga con `aria-busy` y skeleton solo si supera 300 ms.
- **Fechas:** conversión explícita entre `America/Bogota` e ISO UTC antes de enviar. Utilidades en `src/lib/datetime.ts`:
  - `toBogotaInputValue(iso: string): string`
  - `fromBogotaInputValue(value: string): string`
  - `formatBogotaDate(iso: string): string`
- **Moneda:** enteros COP; `Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })`.
- **Confirmaciones:** “Suspender cuenta”, “Cancelar reserva”, “Cancelar sesión”; el motivo es obligatorio en cancelaciones.
- **Rol:** el campo `role` no aparece en la UI; el admin solo gestiona categorías y estado de cuenta.

### 11.8 Accesibilidad y responsive

- Skip link propio del panel.
- `aria-current="page"` en navegación.
- Foco visible con `outline` de 2 px y offset.
- Diálogos con trap nativo y retorno de foco.
- Tablas con `caption`, `th scope` y relación celda-cabecera conservada en móvil.
- 320 px sin scroll horizontal; zoom 200 % sin pérdida de contenido.
- `prefers-reduced-motion` respetado en todas las transiciones.
- Errores anunciados y asociados al campo.

### 11.9 Presupuestos

| Ruta | Presupuesto |
|---|---|
| `/acceso` | ≤ 120 KB gzip de JS |
| `/admin` | ≤ 180 KB gzip de JS |
| Cualquier isla | Sin `@supabase/supabase-js` en el bundle |
| Landing `/` | ≤ 18 KB gzip de JS + CSS (2 scripts inline; ≤ 3 KB gzip de JS) |

Notas de latencia (navegación privada con Supabase Cloud):

- `getUser()` valida la sesión en cada petición; `ensure_profile()` se omite
  mientras la copia firmada del perfil esté vigente (TTL 120 s), lo que
  elimina **1 round-trip por navegación** en el estado estable.
- Las consultas independientes de cada página `/admin/*` salen en una sola
  ola con `Promise.all`; no quedan cascadas `await` encadenadas.
- El sidebar usa `data-astro-prefetch` (estrategia `hover` configurada en
  `astro.config.ts`); las vistas se piden al pasar el cursor, antes del clic.
- La landing conserva **2 `<script>`** inline (`#vc-theme-boot` + reveal + loader diferido, < 3 KB gzip) y un único chunk diferido (`img-auto-parallax`, ≤ 130 KB gzip, tras `load` + idle): la integración `landingRevealGuard` retira del `index.html` el script del prefetch que Astro inyecta, falla el build si hubiera otro script, si el reveal no contuviera `IntersectionObserver` o si un `import()` dinámico resolviera a un chunk ajeno al WebComponent. Ver presupuestos JS + CSS ≤ 18 KB gzip inicial y ≤ 130 KB gzip diferidos en §13.1 de la spec 01.

---

## 12. Contratos de endpoints

### 12.1 Convenciones

- Todas las rutas `src/pages/api/**` declaran `export const prerender = false`.
- Todas devuelven JSON con esta forma:

```ts
type ApiSuccess<T> = { ok: true; data: T };
type ApiError = {
  ok: false;
  error: {
    code: ApiErrorCode;
    message: string;
    fields?: Record<string, string[]>;
  };
};

type ApiErrorCode =
  | 'validation_error'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'capacity_exceeded'
  | 'space_time_conflict'
  | 'plan_exhausted'
  | 'plan_max_members_exceeded'
  | 'invalid_transition'
  | 'rate_limited'
  | 'internal_error';
```

- Cabeceras: `Content-Type: application/json; charset=utf-8`, `Cache-Control: no-store`.
- Todo `POST`/`PATCH`/`DELETE` exige `Origin` igual a `APP_URL` (o ausente en peticiones same-origin legítimas) y `Sec-Fetch-Site` en `same-origin`/`none`.
- `requireAdmin()` se ejecuta en cada handler:

```ts
export async function requireAdmin(context: APIContext) {
  const { data: { user } } = await context.locals.supabase.auth.getUser();
  if (!user) throw new ApiHttpError(401, 'unauthorized', 'Sesión requerida');

  const { data: profile } = await context.locals.supabase
    .from('profiles')
    .select('id, role, account_status')
    .eq('auth_user_id', user.id)
    .maybeSingle();

  if (!profile || profile.role !== 'admin' || profile.account_status !== 'active') {
    throw new ApiHttpError(403, 'forbidden', 'Acceso reservado al administrador');
  }
  return { user, profile };
}
```

- Paginación estándar: `page` (1..), `perPage` (1..100, por defecto 25); respuesta `{ items, page, perPage, total }`.
- Fechas en ISO 8601 UTC; el cliente envía `from`/`to` calculados desde `America/Bogota`.
- Montos en enteros COP.
- Errores de Postgres mapeados por `code`: `23505 → conflict`, `23514 → validation_error` o código de dominio, `23P01 → space_time_conflict`, `42501 → forbidden`, `P0001 → invalid_transition`.

### 12.2 Autenticación

| Método | Ruta | Body | Respuesta |
|---|---|---|---|
| POST | `/api/auth/otp` | `{ email }` | `{ ok: true, data: { sent: true } }` (siempre genérico) |
| POST | `/api/auth/verify` | `{ email, token }` | `{ ok: true, data: { redirectTo: '/admin' \| '/acceso' } }` |
| GET | `/api/auth/oauth/[provider]` | — | `302` al proveedor; `400` si no es `google`/`azure` |
| POST | `/api/auth/signout` | — | `{ ok: true, data: { redirectTo: '/acceso' } }` |
| GET | `/auth/callback` | query `code`, `next?` | `302` a `/admin` o `/acceso`; `400` si falta código |

### 12.3 Usuarios y relaciones

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/admin/users` | Lista con `q`, `status`, `category`, `role`, paginación. |
| POST | `/api/admin/users` | Crea perfil `user` (activo si tiene `auth_user_id`; `unclaimed` si no). |
| GET | `/api/admin/users/[id]` | Detalle + relaciones + planes + reservas recientes. |
| PATCH | `/api/admin/users/[id]` | Edita identificación, contacto, categorías y `account_status`. Nunca `role`. |
| POST | `/api/admin/users/[id]/relations` | Crea vínculo acudiente↔beneficiario. |
| PATCH | `/api/admin/relations/[id]` | Actualiza `relationship`, `can_book`, `is_payer`. |
| DELETE | `/api/admin/relations/[id]` | Elimina el vínculo (no borra perfiles). |

```jsonc
// POST /api/admin/users
{
  "firstName": "Laura",
  "lastName": "Gómez",
  "email": "laura@example.com",
  "phone": "+57 300 1234567",
  "documentType": "CC",
  "documentNumber": "1020304050",
  "categories": ["member"],
  "accountStatus": "unclaimed"
}
```

Respuesta: `{ ok: true, data: { id, accountStatus, categories, ... } }`.

Reglas:

- `accountStatus: 'unclaimed'` exige que el perfil **no** tenga `auth_user_id`; se crea sin cuenta Auth.
- La creación desde `/admin` solo admite `unclaimed`. Un perfil pasa a `active` al reclamar su cuenta o cuando el admin lo activa sobre un perfil ya vinculado.
- `categories` no puede quedar vacío para `role='user'`.
- El correo es único sin distinguir mayúsculas.

### 12.4 Portafolio y espacios

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/admin/services` | Lista filtrable por `status`, `kind`, `q`. |
| POST | `/api/admin/services` | Crea servicio/programa. |
| PATCH | `/api/admin/services/[id]` | Edita o archiva (`status='archived'`). |
| GET | `/api/admin/services/[id]/sessions` | Sesiones ordenadas por `starts_at`. |
| POST | `/api/admin/services/[id]/sessions` | Crea sesión; valida espacio y solapamiento. |
| PATCH | `/api/admin/sessions/[id]` | Reprograma, cambia espacio o capacidad. |
| POST | `/api/admin/sessions/[id]/cancel` | Cancela sesión y reservas con motivo. |
| GET | `/api/admin/spaces` | Lista espacios. |
| POST | `/api/admin/spaces` | Crea espacio. |
| PATCH | `/api/admin/spaces/[id]` | Edita tarifas, capacidad o estado. |
| GET | `/api/admin/availability` | Franjas ocupadas/libres por espacio y rango. |

```jsonc
// GET /api/admin/availability?spaceId=<uuid>&from=2026-12-10T00:00:00.000Z&to=2026-12-17T00:00:00.000Z
{
  "ok": true,
  "data": {
    "spaceId": "…",
    "busy": [
      { "source": "service_session", "id": "…", "startsAt": "…", "endsAt": "…" },
      { "source": "booking", "id": "…", "startsAt": "…", "endsAt": "…" }
    ]
  }
}
```

### 12.5 Planes prepagados

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/admin/plans` | Catálogo con `is_active`, `scope`. |
| POST | `/api/admin/plans` | Crea plan individual o grupal. |
| PATCH | `/api/admin/plans/[id]` | Edita o desactiva. |
| GET | `/api/admin/plan-assignments` | Asignaciones con saldo y estado efectivo. |
| POST | `/api/admin/plan-assignments` | RPC `admin_assign_plan`. |
| PATCH | `/api/admin/plan-assignments/[id]` | Cancela o ajusta vigencia/notas. |
| POST | `/api/admin/plan-assignments/[id]/members` | Añade beneficiario. |
| DELETE | `/api/admin/plan-assignments/[id]/members/[memberId]` | Quita beneficiario sin borrar historial de reservas. |

```jsonc
// POST /api/admin/plan-assignments
{
  "planId": "…",
  "holderProfileId": "…",
  "memberIds": ["…", "…"],
  "startsOn": "2026-12-01",
  "expiresOn": "2027-03-01",
  "priceCop": 480000,
  "notes": "Paquete grupal aprobado por gerencia"
}
```

Reglas:

- `individual` → exactamente 1 miembro (el titular si no se envían miembros).
- `group` → entre 2 y `plans.max_members`.
- Un titular que no sea `member` (por ejemplo `corporate_client`) debe enviar `memberIds`; el titular no consume cupo.
- La bolsa de sesiones es única por asignación; no se duplica por beneficiario.
- Si `expiresOn` se omite, se calcula `startsOn + validity_days`.
- Un beneficiario con reservas asociadas no se elimina (`ON DELETE RESTRICT`): se cancela la asignación o se conserva el historial.

### 12.6 Campañas

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/admin/campaigns` | Lista por estado, cliente y fechas. |
| POST | `/api/admin/campaigns` | Crea campaña asociada a `corporate_client`. |
| PATCH | `/api/admin/campaigns/[id]` | Edita estado, fechas, presupuesto o espacio. |
| POST | `/api/admin/campaigns/[id]/activities` | Crea actividad extramural. |
| PATCH | `/api/admin/activities/[id]` | Reprograma o cambia capacidad/estado. |

Reglas:

- El titular debe tener categoría `corporate_client`.
- La actividad debe caer dentro del rango de la campaña en `America/Bogota`.
- Debe tener `space_id` o `location_text`.

### 12.7 Agenda y reservas

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/admin/agenda` | `from`, `to`, `view=list\|week`; usa `v_agenda`. |
| GET | `/api/admin/bookings` | Lista con filtros por tipo, estado, asistencia, pago y texto. |
| POST | `/api/admin/bookings` | Reserva individual o grupal (RPC si es grupal). |
| PATCH | `/api/admin/bookings/[id]` | Reprograma, confirma, marca asistencia o pago. |
| POST | `/api/admin/bookings/[id]/cancel` | Cancela con motivo obligatorio. |

```jsonc
// POST /api/admin/bookings — individual
{
  "bookingType": "service_session",
  "beneficiaryProfileId": "…",
  "serviceSessionId": "…",
  "paymentStatus": "covered_by_plan",
  "userPlanMemberId": "…",
  "notes": "Inscripción telefónica"
}

// POST /api/admin/bookings — grupal
{
  "bookingType": "campaign_activity",
  "campaignActivityId": "…",
  "beneficiaryProfileIds": ["…", "…", "…"],
  "userPlanMemberIds": ["…", "…", "…"],
  "paymentStatus": "covered_by_plan"
}
```

Reglas de transición:

| Desde | Hacia permitido |
|---|---|
| `pending` | `confirmed`, `cancelled` |
| `confirmed` | `completed`, `no_show`, `cancelled` |
| `cancelled` | — (solo lectura) |
| `completed` | — (solo lectura) |

- Reprogramar una reserva de espacio actualiza `starts_at`/`ends_at` y suma `reschedule_count`.
- Reprogramar una sesión se hace sobre `service_sessions`, no sobre cada reserva.
- `attendance` solo se puede marcar en `confirmed`/`completed`.
- Cancelar exige `cancellationReason` (3–500 caracteres).

### 12.8 Dashboard

`/admin` se renderiza en servidor con consultas directas y RLS. No requiere endpoint propio en 1B. Consultas:

- Próximas 10 reservas/actividades ordenadas por `starts_at`.
- Sesiones de hoy y de la próxima semana.
- Perfiles `unclaimed` creados en los últimos 30 días.
- Planes activos que vencen en 30 días o con saldo ≤ 2.
- Campañas `active`.
- Reservas `confirmed` con `attendance='pending'` en las últimas 48 horas.

---

## 13. Esquemas Zod

Ubicación: `src/lib/schemas/`. Se comparten entre servidor e islas; el servidor **siempre** revalida.

```ts
// src/lib/schemas/index.ts
import { z } from 'zod';

z.config(z.locales.es());

export * from './common';
export * from './auth';
export * from './profile';
export * from './guardian';
export * from './service';
export * from './space';
export * from './plan';
export * from './campaign';
export * from './booking';
```

### 13.1 `common.ts`

```ts
import { z } from 'zod';

export const uuidSchema = z.uuid();

export const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use minúsculas, números y guiones');

export const copSchema = z.number().int().min(0).max(1_000_000_000);

export const isoDateSchema = z.iso.date();
export const isoDateTimeSchema = z.iso.datetime({ offset: true });

export const optionalText = (max: number) =>
  z.string().trim().max(max).optional().nullable();

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(25),
});

export const searchSchema = z.object({
  q: z.string().trim().max(120).optional(),
});

export function parseJson<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  return schema.parse(input);
}
```

### 13.2 `auth.ts`

```ts
import { z } from 'zod';

export const emailSchema = z.email().max(254).transform((v) => v.trim().toLowerCase());

export const otpRequestSchema = z.object({ email: emailSchema });

export const otpVerifySchema = z.object({
  email: emailSchema,
  token: z.string().regex(/^\d{6}$/, 'El código debe tener 6 dígitos'),
});
```

### 13.3 `profile.ts`

```ts
import { z } from 'zod';
import { optionalText } from './common';

export const userCategorySchema = z.enum(['member', 'host_partner', 'corporate_client']);
export const accountStatusSchema = z.enum(['unclaimed', 'active', 'suspended']);
export const documentTypeSchema = z.enum(['CC', 'CE', 'PA', 'TI', 'NIT', 'PPT', 'other']);

const baseProfileFields = {
  firstName: z.string().trim().min(1).max(120),
  lastName: z.string().trim().min(1).max(120),
  email: z.email().max(254).optional().nullable(),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()\-]{7,20}$/, 'Teléfono inválido')
    .optional()
    .nullable(),
  documentType: documentTypeSchema.optional().nullable(),
  documentNumber: z.string().trim().min(3).max(40).optional().nullable(),
  birthDate: z.iso.date().optional().nullable(),
  organizationName: optionalText(160),
  notes: optionalText(2000),
};

export const profileCreateSchema = z
  .object({
    ...baseProfileFields,
    categories: z.array(userCategorySchema).min(1).max(3),
    accountStatus: z.literal('unclaimed').default('unclaimed'),
  })
  .superRefine((value, ctx) => {
    const hasType = value.documentType != null;
    const hasNumber = value.documentNumber != null;
    if (hasType !== hasNumber) {
      ctx.addIssue({
        code: 'custom',
        path: ['documentNumber'],
        message: 'Tipo y número de documento deben ir juntos',
      });
    }
    if (new Set(value.categories).size !== value.categories.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['categories'],
        message: 'No se permiten categorías duplicadas',
      });
    }
  });

export const profileUpdateSchema = z
  .object({
    ...baseProfileFields,
    categories: z.array(userCategorySchema).min(1).max(3).optional(),
    accountStatus: accountStatusSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Nada que actualizar');

export const profileFiltersSchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: accountStatusSchema.optional(),
  category: userCategorySchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(25),
});
```

### 13.4 `guardian.ts`

```ts
import { z } from 'zod';

export const guardianRelationshipSchema = z.enum([
  'parent',
  'legal_guardian',
  'caregiver',
  'relative',
  'payer',
  'other',
]);

export const guardianRelationCreateSchema = z
  .object({
    guardianId: z.uuid(),
    memberId: z.uuid(),
    relationship: guardianRelationshipSchema.default('other'),
    canBook: z.boolean().default(true),
    isPayer: z.boolean().default(false),
  })
  .refine((value) => value.guardianId !== value.memberId, {
    message: 'Un perfil no puede ser su propio acudiente',
    path: ['memberId'],
  });

export const guardianRelationUpdateSchema = z.object({
  relationship: guardianRelationshipSchema.optional(),
  canBook: z.boolean().optional(),
  isPayer: z.boolean().optional(),
});
```

### 13.5 `service.ts`

```ts
import { z } from 'zod';
import { copSchema, isoDateTimeSchema, optionalText, slugSchema, uuidSchema } from './common';

export const serviceKindSchema = z.enum(['experience', 'program', 'service']);
export const serviceStatusSchema = z.enum(['draft', 'published', 'archived']);
export const sessionStatusSchema = z.enum(['scheduled', 'completed', 'cancelled']);

export const serviceCreateSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(3).max(160),
  summary: optionalText(400),
  description: optionalText(8000),
  kind: serviceKindSchema.default('experience'),
  status: serviceStatusSchema.default('draft'),
  durationMinutes: z.number().int().min(15).max(1440).optional().nullable(),
  capacity: z.number().int().min(1).max(5000).optional().nullable(),
  priceCop: copSchema.default(0),
  planEligible: z.boolean().default(false),
  hostProfileId: uuidSchema.optional().nullable(),
  locationSpaceId: uuidSchema.optional().nullable(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
});

export const serviceUpdateSchema = z.object({
  slug: slugSchema.optional(),
  title: z.string().trim().min(3).max(160).optional(),
  summary: optionalText(400),
  description: optionalText(8000),
  kind: serviceKindSchema.optional(),
  status: serviceStatusSchema.optional(),
  durationMinutes: z.number().int().min(15).max(1440).optional().nullable(),
  capacity: z.number().int().min(1).max(5000).optional().nullable(),
  priceCop: copSchema.optional(),
  planEligible: z.boolean().optional(),
  hostProfileId: uuidSchema.optional().nullable(),
  locationSpaceId: uuidSchema.optional().nullable(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
});

const serviceSessionFields = z.object({
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  capacityOverride: z.number().int().min(1).max(5000).optional().nullable(),
  spaceId: uuidSchema.optional().nullable(),
  notes: optionalText(2000),
});

export const serviceSessionCreateSchema = serviceSessionFields.refine(
  (value) => new Date(value.endsAt) > new Date(value.startsAt),
  { message: 'La hora de fin debe ser posterior al inicio', path: ['endsAt'] },
);

export const serviceSessionUpdateSchema = serviceSessionFields.partial().extend({
  status: sessionStatusSchema.optional(),
});

export const sessionCancelSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});
```

### 13.6 `space.ts`

```ts
import { z } from 'zod';
import { copSchema, optionalText, slugSchema } from './common';

export const spaceKindSchema = z.enum(['consulting_room', 'terrace', 'event_space', 'other']);
export const spaceStatusSchema = z.enum(['available', 'maintenance', 'inactive']);

export const spaceCreateSchema = z.object({
  slug: slugSchema,
  name: z.string().trim().min(2).max(160),
  kind: spaceKindSchema,
  status: spaceStatusSchema.default('available'),
  description: optionalText(4000),
  capacity: z.number().int().min(1).max(5000).optional().nullable(),
  pricePerHourCop: copSchema.optional().nullable(),
  pricePerDayCop: copSchema.optional().nullable(),
  minBookingMinutes: z.number().int().min(15).max(1440).default(60),
  amenities: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
  isPublic: z.boolean().default(false),
});

export const spaceUpdateSchema = z.object({
  slug: slugSchema.optional(),
  name: z.string().trim().min(2).max(160).optional(),
  kind: spaceKindSchema.optional(),
  status: spaceStatusSchema.optional(),
  description: optionalText(4000),
  capacity: z.number().int().min(1).max(5000).optional().nullable(),
  pricePerHourCop: copSchema.optional().nullable(),
  pricePerDayCop: copSchema.optional().nullable(),
  minBookingMinutes: z.number().int().min(15).max(1440).optional(),
  amenities: z.array(z.string().trim().min(1).max(60)).max(40).optional(),
  isPublic: z.boolean().optional(),
});

export const availabilityQuerySchema = z.object({
  spaceId: z.uuid(),
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
});
```

### 13.7 `plan.ts`

```ts
import { z } from 'zod';
import { copSchema, isoDateSchema, optionalText, uuidSchema } from './common';

export const planScopeSchema = z.enum(['individual', 'group']);
export const planAssignmentStatusSchema = z.enum(['active', 'cancelled']);

const planFields = z.object({
  name: z.string().trim().min(3).max(160),
  description: optionalText(4000),
  scope: planScopeSchema.default('individual'),
  sessionsIncluded: z.number().int().min(1).max(1000),
  validityDays: z.number().int().min(1).max(1095),
  priceCop: copSchema.default(0),
  serviceId: uuidSchema.optional().nullable(),
  maxMembers: z.number().int().min(1).max(50).default(1),
  isActive: z.boolean().default(true),
});

export const planCreateSchema = planFields.superRefine((value, ctx) => {
  if (value.scope === 'individual' && value.maxMembers !== 1) {
    ctx.addIssue({
      code: 'custom',
      path: ['maxMembers'],
      message: 'Un plan individual solo admite un miembro',
    });
  }
  if (value.scope === 'group' && value.maxMembers < 2) {
    ctx.addIssue({
      code: 'custom',
      path: ['maxMembers'],
      message: 'Un plan grupal requiere al menos dos miembros',
    });
  }
});

export const planUpdateSchema = z.object({
  name: z.string().trim().min(3).max(160).optional(),
  description: optionalText(4000),
  scope: planScopeSchema.optional(),
  sessionsIncluded: z.number().int().min(1).max(1000).optional(),
  validityDays: z.number().int().min(1).max(1095).optional(),
  priceCop: copSchema.optional(),
  serviceId: uuidSchema.optional().nullable(),
  maxMembers: z.number().int().min(1).max(50).optional(),
  isActive: z.boolean().optional(),
});

export const planAssignmentCreateSchema = z
  .object({
    planId: uuidSchema,
    holderProfileId: uuidSchema,
    memberIds: z.array(uuidSchema).max(50).default([]),
    startsOn: isoDateSchema.default(() =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date()),
    ),
    expiresOn: isoDateSchema.optional().nullable(),
    priceCop: copSchema.optional().nullable(),
    notes: optionalText(2000),
  })
  .refine(
    (value) => !value.expiresOn || new Date(value.expiresOn) >= new Date(value.startsOn),
    { message: 'La vigencia no puede terminar antes de iniciar', path: ['expiresOn'] },
  );

export const planAssignmentUpdateSchema = z.object({
  expiresOn: isoDateSchema.optional(),
  status: planAssignmentStatusSchema.optional(),
  notes: optionalText(2000),
});
```

### 13.8 `campaign.ts`

```ts
import { z } from 'zod';
import { copSchema, isoDateSchema, isoDateTimeSchema, optionalText, uuidSchema } from './common';

export const campaignStatusSchema = z.enum(['draft', 'active', 'completed', 'cancelled']);
export const activityStatusSchema = z.enum(['scheduled', 'completed', 'cancelled']);

const campaignFields = z.object({
  corporateProfileId: uuidSchema,
  name: z.string().trim().min(3).max(200),
  description: optionalText(8000),
  status: campaignStatusSchema.default('draft'),
  startsOn: isoDateSchema,
  endsOn: isoDateSchema,
  budgetCop: copSchema.optional().nullable(),
  spaceId: uuidSchema.optional().nullable(),
});

export const campaignCreateSchema = campaignFields.refine(
  (value) => new Date(value.endsOn) >= new Date(value.startsOn),
  { message: 'La campaña no puede terminar antes de iniciar', path: ['endsOn'] },
);

export const campaignUpdateSchema = z.object({
  corporateProfileId: uuidSchema.optional(),
  name: z.string().trim().min(3).max(200).optional(),
  description: optionalText(8000),
  status: campaignStatusSchema.optional(),
  startsOn: isoDateSchema.optional(),
  endsOn: isoDateSchema.optional(),
  budgetCop: copSchema.optional().nullable(),
  spaceId: uuidSchema.optional().nullable(),
});

const campaignActivityFields = z.object({
  title: z.string().trim().min(3).max(200),
  description: optionalText(4000),
  serviceId: uuidSchema.optional().nullable(),
  spaceId: uuidSchema.optional().nullable(),
  locationText: optionalText(300),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  capacity: z.number().int().min(1).max(5000).optional().nullable(),
  status: activityStatusSchema.default('scheduled'),
});

export const campaignActivityCreateSchema = campaignActivityFields
  .refine((value) => new Date(value.endsAt) > new Date(value.startsAt), {
    message: 'La hora de fin debe ser posterior al inicio',
    path: ['endsAt'],
  })
  .refine((value) => value.spaceId != null || (value.locationText?.length ?? 0) >= 3, {
    message: 'Indica un espacio o una ubicación',
    path: ['locationText'],
  });

export const campaignActivityUpdateSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  description: optionalText(4000),
  serviceId: uuidSchema.optional().nullable(),
  spaceId: uuidSchema.optional().nullable(),
  locationText: optionalText(300),
  startsAt: isoDateTimeSchema.optional(),
  endsAt: isoDateTimeSchema.optional(),
  capacity: z.number().int().min(1).max(5000).optional().nullable(),
  status: activityStatusSchema.optional(),
});
```

### 13.9 `booking.ts`

```ts
import { z } from 'zod';
import { isoDateTimeSchema, optionalText, uuidSchema } from './common';

export const bookingTypeSchema = z.enum(['service_session', 'space', 'campaign_activity']);
export const bookingStatusSchema = z.enum([
  'pending',
  'confirmed',
  'cancelled',
  'completed',
  'no_show',
]);
export const attendanceStatusSchema = z.enum([
  'pending',
  'attended',
  'late',
  'absent',
  'excused',
  'not_applicable',
]);
export const paymentStatusSchema = z.enum([
  'unpaid',
  'partial',
  'paid',
  'covered_by_plan',
  'refunded',
  'waived',
]);

const paymentFields = {
  paymentStatus: paymentStatusSchema.default('unpaid'),
  paymentAmountCop: z.number().int().min(0).max(1_000_000_000).optional().nullable(),
  userPlanMemberId: uuidSchema.optional().nullable(),
  notes: optionalText(2000),
};

export const bookingCreateSchema = z.discriminatedUnion('bookingType', [
  z.object({
    bookingType: z.literal('service_session'),
    beneficiaryProfileId: uuidSchema,
    serviceSessionId: uuidSchema,
    ...paymentFields,
  }),
  z.object({
    bookingType: z.literal('space'),
    beneficiaryProfileId: uuidSchema,
    spaceId: uuidSchema,
    startsAt: isoDateTimeSchema,
    endsAt: isoDateTimeSchema,
    ...paymentFields,
  }),
  z.object({
    bookingType: z.literal('campaign_activity'),
    beneficiaryProfileId: uuidSchema,
    campaignActivityId: uuidSchema,
    ...paymentFields,
  }),
]);

export const groupBookingCreateSchema = z
  .object({
    bookingType: z.enum(['service_session', 'campaign_activity']),
    serviceSessionId: uuidSchema.optional(),
    campaignActivityId: uuidSchema.optional(),
    beneficiaryProfileIds: z.array(uuidSchema).min(1).max(50),
    userPlanMemberIds: z.array(uuidSchema).max(50).optional().nullable(),
    ...paymentFields,
  })
  .superRefine((value, ctx) => {
    if (value.bookingType === 'service_session' && !value.serviceSessionId) {
      ctx.addIssue({ code: 'custom', path: ['serviceSessionId'], message: 'Sesión requerida' });
    }
    if (value.bookingType === 'campaign_activity' && !value.campaignActivityId) {
      ctx.addIssue({
        code: 'custom',
        path: ['campaignActivityId'],
        message: 'Actividad requerida',
      });
    }
    if (
      value.userPlanMemberIds &&
      value.userPlanMemberIds.length !== value.beneficiaryProfileIds.length
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['userPlanMemberIds'],
        message: 'Debe corresponder un miembro de plan por beneficiario',
      });
    }
  });

export const bookingUpdateSchema = z.object({
  status: bookingStatusSchema.optional(),
  attendance: attendanceStatusSchema.optional(),
  paymentStatus: paymentStatusSchema.optional(),
  paymentAmountCop: z.number().int().min(0).max(1_000_000_000).optional().nullable(),
  startsAt: isoDateTimeSchema.optional(),
  endsAt: isoDateTimeSchema.optional(),
  notes: optionalText(2000),
});

export const bookingCancelSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const bookingFiltersSchema = z.object({
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  type: bookingTypeSchema.optional(),
  status: bookingStatusSchema.optional(),
  attendance: attendanceStatusSchema.optional(),
  payment: paymentStatusSchema.optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(25),
});
```

> **Regla de servidor:** ningún handler llama a `schema.parse()` con datos sin validar el rol primero. El orden es siempre `requireAdmin()` → `parse` → operación → mapeo de errores.

---

## 14. Plan de implementación incremental

Cada subfase termina con `npm run check` y `npm run build` en verde. Las que tocan SQL añaden `supabase db reset` y `supabase test db`. No se avanza a la siguiente sin cerrar la anterior.

### 1B.0 — Aprovisionamiento y configuración externa

**Objetivo:** dejar Supabase y el entorno listos antes de escribir código.

- Crear proyecto Supabase en `us-east-1`.
- Configurar Auth:
  - Site URL: `APP_URL`.
  - Redirect URLs: `${APP_URL}/auth/callback`, `http://localhost:4321/auth/callback`.
  - Email OTP con plantilla en español que incluya `{{ .Token }}` y `{{ .ConfirmationURL }}`.
  - Google OAuth y Azure (`common`) con el callback `https://<ref>.supabase.co/auth/v1/callback`.
- Definir hosting: Cloudflare Workers + Static Assets con `@astrojs/cloudflare` (sin VPS ni dominio propio inicial).
- Crear `.dev.vars` local (ignorado por git) y `.env.example` versionado; en CI se usan placeholders.

**Verificación:** correo OTP recibido; Google y Microsoft redirigen al callback correcto; `APP_URL` sin barra final.

### 1B.1 — Toolchain, entorno y tipos

**Objetivo:** dependencias y base tipada.

```bash
npm install @supabase/supabase-js @supabase/ssr zod
npm install -D @astrojs/cloudflare supabase vue-tsc wrangler
```

Versiones vigentes tras T-003 (2026-12-18): `astro@7.5.2`, `@astrojs/cloudflare@15.0.0`, `@supabase/supabase-js@2.120.0`, `@supabase/ssr@0.12.7`, `zod@4.6.7`, `supabase@3.5.0`, `vue-tsc@3.3.14`, `wrangler@4.176.0`. Node se mantiene en `>=24 <25`.

- Scripts en `package.json`:
  - `db:types`: `supabase gen types typescript --local > src/lib/database.types.ts`
  - `db:reset`: `supabase db reset`
  - `db:test`: `supabase test db`
  - `check:vue`: `vue-tsc --noEmit`
  - `check`: `astro check && vue-tsc --noEmit`
- Archivos: `src/lib/env.ts`, `src/lib/supabase.ts`, `src/lib/database.types.ts`, `src/env.d.ts`.

**Verificación:** `npm run check` pasa; `env.ts` falla con mensaje claro si falta una variable.

### 1B.2 — Migraciones SQL

**Objetivo:** esquema completo, funciones, triggers, RLS y vistas.

Orden de migraciones:

1. `0001_extensions_and_enums.sql`
2. `0002_profiles_and_guardians.sql`
3. `0003_spaces_services_sessions.sql`
4. `0004_plans.sql`
5. `0005_campaigns.sql`
6. `0006_bookings.sql`
7. `0007_functions_and_triggers.sql`
8. `0008_rls_and_grants.sql`
9. `0009_views_and_rpcs.sql`

- Incluir `supabase/tests/rls.test.sql` y `supabase/tests/business_rules.test.sql`.
- Sin datos semilla de catálogo ni planes.

**Verificación:** `supabase db reset` limpio; `supabase test db` en verde; `\d+` confirma constraints y políticas.

### 1B.3 — SSR, autenticación y middleware

**Objetivo:** sesión segura y rutas privadas protegidas.

- `astro.config.ts`: `vue()`, `@astrojs/cloudflare` (Workers + Static Assets), `security.checkOrigin`, filtro de sitemap.
- `src/middleware.ts` y `src/env.d.ts`.
- Rutas: `/acceso`, `/auth/callback`, `/api/auth/otp`, `/api/auth/verify`, `/api/auth/oauth/[provider]`, `/api/auth/signout`.
- Página `403` (`/403` o respuesta directa) con `noindex`.
- Actualizar `robots.txt` y `sitemap` para excluir rutas privadas.
- Prueba de reclamo de perfil `unclaimed`.

**Verificación:**

- Anónimo en `/admin` → `302 /acceso?next=%2Fadmin`.
- Usuario no admin → `403`.
- Admin → `200`.
- `.cloudflare/output/v1/workers/default/assets/index.html` con exactamente 2 `<script>` inline (tema + reveal/loader) y sin chunks JS externos síncronos.
- Logout limpia cookies y vuelve a `/acceso`.

### 1B.4 — Shell del administrador y sistema de diseño

**Objetivo:** base visual y componentes reutilizables.

- `src/layouts/AdminLayout.astro`.
- Dashboard SSR en `/admin`.
- Tokens nuevos en `global.css`.
- Componentes: `AppDialog`, `ConfirmDialog`, `DataTable`, `StatusBadge`, `FormField`, `EmptyState`, `ToastRegion`, `PaginationNav`, `DateTimeField`, `CurrencyInput`.
- Composables: `useApi`, `useDialog`, `useForm`, `useToast`, `useUrlFilters`, `useConfirm`.

**Verificación:** navegación por teclado, foco visible, 320 px sin scroll horizontal, contraste en claro/oscuro, sin hex fuera de `global.css`.

### 1B.5 — Usuarios y relaciones

**Objetivo:** CRUD de perfiles y vínculos.

- `/admin/usuarios` y `/admin/usuarios/[id]`.
- Endpoints de usuarios y relaciones.
- Creación de `unclaimed`, edición, suspensión, filtros y paginación.
- Panel de relaciones con `can_book` e `is_payer`.
- Prueba de reclamo con correo verificado.

**Verificación:** crear `unclaimed` → iniciar sesión con ese correo → el perfil pasa a `active` conservando `id` y relaciones.

### 1B.6 — Portafolio y espacios

**Objetivo:** catálogo dinámico y disponibilidad.

- `/admin/portafolio` con servicios y sesiones.
- `/admin/espacios` con tarifas y estados.
- Endpoints de servicios, sesiones, espacios y disponibilidad.
- Validación de solapamiento y reprogramación.

**Verificación:** dos sesiones en el mismo espacio y franja → `space_time_conflict`; cambiar estado a `cancelled` libera la franja.

### 1B.7 — Planes prepagados

**Objetivo:** paquetes a la medida y consumo.

- `/admin/planes` con catálogo y asignaciones.
- RPC `admin_assign_plan`.
- Saldo, vigencia y estado efectivo desde `v_user_plan_usage`.
- Alertas de vencimiento y saldo bajo en el dashboard.

**Verificación:** plan grupal de 10 sesiones para 4 personas descuenta de una sola bolsa; el intento 11 → `plan_exhausted`.

### 1B.8 — Campañas empresariales

**Objetivo:** campañas y actividades extramurales.

- `/admin/campanas`.
- Endpoints de campañas y actividades.
- Validación de `corporate_client`, fechas y ubicación.

**Verificación:** actividad fuera del rango de campaña → error; actividad sin espacio ni ubicación → error.

### 1B.9 — Agenda y reservas

**Objetivo:** operación diaria completa.

- `/admin/agenda` con vista lista/semana y filtros.
- Endpoints de agenda, reservas individuales y grupales.
- RPC `admin_create_group_booking` y `admin_cancel_service_session`.
- Asistencia, pago/plan, reprogramación y cancelación con motivo.

**Verificación:** reserva grupal atómica; exceso de aforo → `capacity_exceeded`; cancelación de sesión cancela reservas y libera cupo.

### 1B.10 — QA, accesibilidad y cierre

**Objetivo:** cerrar 1B con evidencia.

- Matriz RLS completa con tres JWT.
- Pruebas de autenticación (OTP, Google, Microsoft, refresh, logout, `next` seguro).
- Pruebas de negocio (aforo, espacio, cupo, transiciones).
- Auditoría de accesibilidad: teclado, foco, etiquetas, errores, diálogos, tablas, zoom 200 %, `prefers-reduced-motion`, `forced-colors`.
- Auditoría de rendimiento: presupuestos de §11.9.
- Greps de control: sin `any`, sin hex fuera de `global.css`, sin `PUBLIC_` para Supabase, sin `service_role`, sin JS de hidratación en la landing (solo los 2 scripts inline permitidos).
- Actualizar este documento con resultados y decisiones finales.

**Verificación final:** `npm ci`, `npm run check`, `npm run build`, `supabase db reset`, `supabase test db` en verde.

---

## 15. Criterios de aceptación (Definition of Done)

### 15.1 Build y calidad

- [ ] `npm ci` instala sin errores.
- [ ] `npm run check` pasa con 0 errores (Astro + Vue).
- [ ] `npm run build` genera la salida de Cloudflare Workers/Assets en `.cloudflare/output/v1/` sin errores.
- [ ] `supabase db reset` aplica todas las migraciones desde cero.
- [ ] `supabase test db` pasa la matriz RLS y las reglas de negocio.
- [ ] Sin `any`, `@ts-ignore` ni casts inseguros en `src/`.
- [ ] Sin colores hex fuera de `src/styles/global.css`.
- [ ] Sin `dark:` en componentes; el tema se resuelve con tokens.

### 15.2 Landing y rendimiento

- [ ] `.cloudflare/output/v1/workers/default/assets/index.html` contiene exactamente 2 `<script>` inline (tema + reveal/loader) y ningún chunk JS externo.
- [ ] `/` sigue siendo SSG y no consulta Supabase.
- [ ] `/acceso` ≤ 120 KB gzip; `/admin` ≤ 180 KB gzip.
- [ ] `@supabase/supabase-js` no aparece en el bundle cliente.

### 15.3 Seguridad

- [ ] `anon` no puede leer ni escribir ninguna tabla.
- [ ] `user` solo lee su propio perfil; no ve catálogo, planes, campañas ni reservas.
- [ ] `user` no puede cambiar `role`, `categories` ni `account_status`.
- [ ] El rol `admin` solo se asigna por SQL manual.
- [ ] No hay `service_role` ni claves secretas en el runtime.
- [ ] Cookies de sesión `HttpOnly`, `SameSite=Lax`, `Secure` en producción.
- [ ] `next` no permite open redirect.
- [ ] Endpoints de admin revalidan rol y origen.

### 15.4 Funcionalidad

- [ ] Email OTP de 6 dígitos y magic link funcionan.
- [ ] Google y Microsoft (cuentas personales) funcionan.
- [ ] Logout y refresh de sesión funcionan.
- [ ] Un `unclaimed` se reclama conservando `id`, relaciones, planes y reservas.
- [ ] El admin crea y edita usuarios, relaciones, servicios, sesiones, espacios, planes, campañas, actividades y reservas.
- [ ] Se bloquean solapamientos de espacio, exceso de aforo y exceso de cupo.
- [ ] La asistencia y el estado de pago/plan se registran y se ven en las vistas.
- [ ] Las cancelaciones exigen motivo y no borran historial.

### 15.5 Accesibilidad y UX

- [ ] Navegación completa por teclado en `/acceso` y `/admin`.
- [ ] Diálogos con trap nativo y retorno de foco.
- [ ] Tablas con `caption`, `scope` y lectura correcta en móvil.
- [ ] Errores anunciados y asociados a campos.
- [ ] 320 px sin scroll horizontal; zoom 200 % sin pérdida.
- [ ] `prefers-reduced-motion` respetado.
- [ ] Fechas y montos se muestran en `America/Bogota` y COP.

---

## 16. Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| El rate limit de OTP se concentra en la IP del servidor. | Bloqueos en picos o abuso. | 1B es de bajo volumen (solo admin). Monitorear; evaluar WAF o rate limit por IP antes de 1C. |
| Refresh de cookies en middleware con redirects. | Pérdida de sesión o bucle. | Probar refresh explícito; si el redirect pierde `Set-Cookie`, serializar cookies en la respuesta. |
| Trigger sobre `auth.users` sin permisos. | Migración falla. | Se ejecuta como `postgres`; si el entorno lo impide, se documenta tarea administrativa. El reclamo no depende del trigger. |
| RLS recursiva o lenta. | Timeouts o fugas. | Helpers `SECURITY DEFINER` con `search_path=''`; índices en `auth_user_id`, estados y FKs; revisar planes con `explain analyze`. |
| Reclamo por correo con alias o correo compartido. | Perfil incorrecto. | Solo correo verificado; unicidad por `lower(email)`; sin fusión automática; corrección manual por admin. |
| Concurrencia en aforo, espacio o cupo. | Sobreventa. | `FOR UPDATE` en sesión/actividad/plan; `EXCLUDE` + trigger de espacio; RPCs transaccionales. |
| Duplicación entre `EXCLUDE` y trigger de espacio. | Doble error o mensajes distintos. | Ambos devuelven códigos mapeados a `space_time_conflict`; el trigger cubre el cruce entre tablas. |
| Cambio de adaptador o requisitos de Workers (bindings/salida). | Build o despliegue falla. | Adaptador aislado en `astro.config.ts` + `cloudflare.config.ts`/`wrangler.jsonc`; `npm run verify` valida build, presupuestos y smoke sobre preview. |
| TypeScript 6 + `vue-tsc`. | Falsos positivos o incompatibilidad. | Validar en 1B.1; fijar versión; si falla, aislar `check:vue` y reportar. |
| Scope creep de calendario. | Retraso de 1B. | 1B solo lista/semana; calendario mensual queda para 1C/2. |
| Datos clínicos o sensibles. | Riesgo legal (Ley 1581). | Prohibido en 1B; solo identificación y contacto; minimización y retención documentadas antes de ampliar. |
| Contraste insuficiente en tokens nuevos. | Accesibilidad. | Medir ratios; probar claro/oscuro/`forced-colors`; badges con texto además de color. |
| Ruta privada prerenderizada por error. | Fuga de shell o 404. | `prerender = false` por archivo + grep de control en CI. |
| Correos transaccionales limitados por Supabase. | OTP no llega. | Configurar SMTP propio en Fase 2; en 1B usar el proveedor por defecto y monitorear. |
| Dependencia de un solo administrador. | Bloqueo operativo. | Documentar bootstrap y promover un segundo admin por SQL; auditoría manual. |

---

## 17. Roadmap Fase 2 (documentado, **no implementar en 1B**)

> Estas capacidades se apoyan en la misma base relacional de Supabase. No forman parte de la entrega 1B y no deben añadirse migraciones ni dependencias para ellas todavía.

### 17.1 Portal de autogestión (Fase 1C)

- `/mi-cuenta` para `role='user'`: perfil, reservas futuras, historial, plan y saldo.
- Vistas/RPC acotadas para que un `member` o su acudiente lean sus propios datos.
- Reserva self-service sujeta a aforo, cupo y plan.
- Edición de datos de contacto con verificación.

### 17.2 Analítica OLAP con DuckDB

- Exportaciones periódicas de Supabase (CSV/Parquet) a un volumen privado.
- DuckDB sobre esas exportaciones para ocupación, asistencia, cohortes y uso de planes.
- Sin consultas analíticas pesadas contra PostgreSQL en producción.
- **No implementar en 1B.**

### 17.3 WhatsApp OTP autoalojado

- WAHA o Evolution API en un servicio externo dedicado (contenedor gestionado fuera del Worker).
- Canal alternativo de OTP y notificaciones, con opt-in y plantillas aprobadas.
- Fallback a correo; nunca único canal.
- **No implementar en 1B.**

### 17.4 Bóveda de secretos con OpenBao

- Centralizar claves de Supabase, SMTP, WhatsApp y proveedores OAuth.
- Rotación y auditoría de acceso.
- Integración con el despliegue (Cloudflare Worker) sin secretos en `.env` ni en git.
- **No implementar en 1B.**

### 17.5 Otras capacidades diferidas

- Correo transaccional con Resend y plantillas propias.
- Pagos en línea y conciliación.
- MFA/TOTP obligatorio para admin.
- Auditoría estructurada de acciones administrativas.
- Dominio propio y canonical definitivo.
- Notificaciones push/PWA.

---

## 18. Decisiones cerradas y pendientes operativas

### 18.1 Decisiones cerradas

1. `@astrojs/cloudflare` (Workers + Static Assets), desplegable con `cf deploy`; sin VPS ni dominio propio inicial.
2. Supabase solo servidor con cookies `HttpOnly`.
3. `service_sessions` como entidad canónica de agenda.
4. Planes grupales con bolsa compartida.
5. Agenda lista/semana en 1B.
6. Ruta `/acceso`.
7. Email OTP de 6 dígitos + magic link.
8. Perfiles `unclaimed` creados por el admin.
9. Región `us-east-1`.
10. COP entero.
11. Zona `America/Bogota`.
12. Cero datos clínicos.
13. `APP_URL` como única fuente de URLs de Auth y canonicals privados.

### 18.2 Pendientes operativas (no bloquean la implementación)

- Proveedor SMTP definitivo para OTP (hoy el de Supabase).
- Segundo administrador de respaldo.
- Política de retención de datos y textos legales.
- Definición del catálogo real de servicios y planes (se carga dinámicamente, sin seed).
- Decisión de MFA para admin en hardening posterior.

---

## 19. Cierre de la Fase 1B — QA, accesibilidad y hardening

> **Estado:** Fase 1B **cerrada** el 2026-12-08. Esta sección es la evidencia de la Subfase 1B.10 y sustituye cualquier estado “pendiente” de las secciones anteriores.

### 19.1 Estado de cierre 1B.0–1B.10

| Subfase | Entregable | Estado | Evidencia |
|---|---|---|---|
| **1B.0** | Aprovisionamiento Supabase, Auth (OTP/Google/Microsoft) y hosting | ✅ Cerrada | Proyecto enlazado (`npx supabase link`), Site URL y redirects configurados, `.env.example` versionado sin secretos. |
| **1B.1** | Toolchain, `env.ts`, cliente Supabase de servidor y tipos | ✅ Cerrada | `npm run check` en 0 errores; tipos generados desde el esquema. |
| **1B.2** | 9 migraciones SQL, triggers de concurrencia, RLS y vistas | ✅ Cerrada | `npm run db:test:pglite`: 9 migraciones, 78 aserciones, 78 PASS, 0 FAIL. |
| **1B.3** | SSR, middleware, sesión en cookies `HttpOnly` y rutas de Auth | ✅ Cerrada | Rutas privadas con `prerender = false`; anónimo → `/acceso?next=…`, no-admin → `403`. |
| **1B.4** | `AdminLayout`, dashboard SSR, tokens de feedback y UI compartida | ✅ Cerrada | Shell con skip link, `aria-current`, menú móvil sin JS y componentes accesibles. |
| **1B.5** | Usuarios, perfiles `unclaimed` y relaciones acudiente↔beneficiario | ✅ Cerrada | CRUD completo vía `/api/admin/*`; reclamo conservando `id`. |
| **1B.6** | Portafolio, sesiones y espacios con control de solapamiento | ✅ Cerrada | `space_time_conflict` cubierto por pruebas de negocio. |
| **1B.7** | Planes prepagados, asignaciones y bolsa compartida | ✅ Cerrada | `admin_assign_plan`, saldo desde `v_user_plan_usage`, `plan_exhausted` probado. |
| **1B.8** | Campañas empresariales y actividades extramurales | ✅ Cerrada | Validación de `corporate_client`, fechas y ubicación probada. |
| **1B.9** | Agenda unificada, reservas individuales/grupales y asistencia | ✅ Cerrada | RPC grupal atómica, cancelación de sesión y liberación de cupo probadas. |
| **1B.10** | QA, accesibilidad, hardening y cierre documental | ✅ Cerrada | Evidencia de §19.2–§19.6; árbol limpio y commit de cierre. |

### 19.2 Evidencia de la auditoría final

Comandos ejecutados en el cierre (Node 24, npm 11):

```bash
npm run check          # astro check + vue-tsc --noEmit
npm run build          # astro build (SSG + SSR on-demand)
npm run db:test:pglite # migraciones + reglas de negocio sobre PGlite
```

| Verificación | Resultado |
|---|---|
| `npm run check` | **0 errores, 0 warnings, 0 hints** (93 archivos) |
| `npm run build` | Build completo; `.cloudflare/output/v1/workers/default/{assets,bundle}` generados (sin `dist/`) |
| `npm run db:test:pglite` | **9 migraciones · 78 aserciones · 78 PASS · 0 FAIL** |
| `.cloudflare/output/v1/workers/default/assets/index.html` | **2 etiquetas `<script>`** (`#vc-theme-boot` + reveal inline con `IntersectionObserver`), 0 chunks JS externos de la landing |
| JS de `/admin/*` | Peor caso acumulado: **111 KB gzip** (suma de todos los chunks del panel) ≤ 180 KB |
| JS de `/acceso` | Sin chunks externos: solo el módulo inline del flujo OTP, muy por debajo de 120 KB |
| `@supabase/supabase-js` en cliente | **0 apariciones** en `.cloudflare/output/v1/workers/default/assets` |
| `zod` en cliente | **0 apariciones** en `.cloudflare/output/v1/workers/default/assets` |
| `SUPABASE_SERVICE_ROLE_KEY` / `service_role` | **0 referencias** en `src/` y en el bundle cliente (`.cloudflare/output/v1/workers/default/assets`) |
| `PUBLIC_*` para Supabase | **0 variables**; `env.ts` se importa solo en servidor |

> El cálculo de `/admin/*` es un **límite superior**: suma todos los chunks del panel (`runtime-dom`, islas y utilidades). Cualquier ruta individual carga un subconjunto menor.

### 19.3 Hardening de seguridad

**Rutas privadas** — todas declaran `export const prerender = false`:

| Grupo | Rutas |
|---|---|
| Páginas | `/acceso`, `/403`, `/admin`, `/admin/usuarios`, `/admin/usuarios/[id]`, `/admin/portafolio`, `/admin/espacios`, `/admin/planes`, `/admin/campanas`, `/admin/agenda` |
| Auth | `/auth/callback`, `/api/auth/otp`, `/api/auth/verify`, `/api/auth/oauth/[provider]`, `/api/auth/signout` |
| Admin API | Los 25 endpoints de `/api/admin/*` (usuarios, relaciones, servicios, sesiones, espacios, disponibilidad, planes, asignaciones, campañas, actividades, agenda y reservas). |

**Cabeceras de seguridad** — el middleware las aplica a `/admin`, `/api/admin`, `/api/auth`, `/auth/`, `/acceso` y `/403`:

```text
Cache-Control: private, no-store
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: same-origin
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

Las respuestas JSON de los endpoints añaden además `Cache-Control: no-store` en `apiSuccess()`/`apiError()`; el middleware lo eleva a `private, no-store`.

**CSRF same-origin**:

- `adminRoute(handler, { mutation: true })` valida `Origin === APP_URL` (cuando existe) y `Sec-Fetch-Site ∈ {same-origin, none}` en los **25 handlers de mutación** (`POST`/`PATCH`/`DELETE`).
- Los endpoints de Auth (`/api/auth/otp`, `/api/auth/verify`, `/api/auth/signout`) llaman a `assertSameOrigin()` de forma explícita.
- `security.checkOrigin: true` en `astro.config.ts` actúa como capa adicional sobre formularios nativos.
- Toda mutación de admin revalida el rol con `requireAdmin()` antes de parsear el body (orden `requireAdmin → assertSameOrigin → Zod → operación`).

**Secretos**:

- Solo existen `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `APP_URL` y `NODE_ENV`; ninguna con prefijo `PUBLIC_`.
- No hay `createBrowserClient`, ni `@supabase/supabase-js` en islas, ni `service_role` en el runtime.
- Las cookies de sesión son `HttpOnly`, `SameSite=Lax` y `Secure` en producción.

### 19.4 Accesibilidad WCAG 2.2 AA

| Criterio | Implementación verificada |
|---|---|
| Etiquetas de formulario | `FormField.vue` asocia `<label for>` + `aria-describedby` (ayuda y error) + `aria-invalid`. Checkboxes y radios van envueltos en `<label>`; grupos con `<fieldset>`/`<legend>`. |
| Foco visible | `:focus-visible { outline: 2px solid var(--color-focus-ring); outline-offset: 3px; }` global. |
| Teclado | Todos los controles son nativos (`button`, `input`, `select`, `textarea`); tablas con región `tabindex="0"`; menú móvil con `<details>/<summary>` sin JS. |
| Diálogos | `AppDialog.vue` usa `<dialog>` + `showModal()`: trap de foco nativo, cierre con `Esc` (`cancel`), backdrop, botón X y `form method="dialog"`; devuelve el foco al disparador en `close`. |
| Avisos | `ToastRegion.vue`: `role="status"` + `aria-live="polite"`, cierre con botón etiquetado y tono acompañado de icono (nunca solo color). |
| Tablas | `<caption>`, `th scope="col"`, `data-label` para el apilado móvil y `role="region"` con `aria-label`. |
| Navegación | Skip link propio del panel y `aria-current="page"` en sidebar y menú móvil. |
| Movimiento | `prefers-reduced-motion` desactiva animaciones de diálogos y toasts. |
| Responsive | Sin scroll horizontal a 320 px; zoom 200 % sin pérdida de contenido. |

**Contraste de tokens** (calculado sobre `--color-bg-surface`; umbral AA = 4.5:1 para texto):

| Token | Claro | Oscuro |
|---|---|---|
| `--color-text-primary` | 16.97:1 | 14.97:1 |
| `--color-text-secondary` | 7.58:1 | 10.56:1 |
| `--color-text-muted` | 4.76:1 | 6.11:1 |
| `--color-feedback-danger-ink` | 6.47:1 | 6.51:1 |
| `--color-feedback-success-ink` | 4.99:1 | 7.93:1 |
| `--color-feedback-warning-ink` | 5.02:1 | 7.30:1 |
| `--color-feedback-info-ink` | 4.99:1 | 7.29:1 |
| `--color-action-danger-text` sobre `--color-action-danger` | 6.47:1 | 6.47:1 |

Todos los pares superan 4.5:1; los bordes de control y el anillo de foco superan 3:1. Verificado también en `forced-colors: active` (los controles nativos conservan sus bordes y el foco del sistema).

### 19.5 Guía de despliegue contra Supabase Cloud

Requisitos: Node `>=24 <25`, npm `>=11`, Supabase CLI `3.5.x` y el *project ref* del proyecto (20 letras minúsculas).

```bash
# 1. Autenticarse en Supabase
npx supabase login

# 2. Enlazar el repositorio con el proyecto remoto
npx supabase link --project-ref <project-ref>

# 3. Aplicar las migraciones pendientes al proyecto remoto
npx supabase db push --remote

# 4. Regenerar los tipos desde el esquema remoto enlazado
npx supabase gen types typescript --linked > src/lib/database.types.ts

# 5. Verificar que los tipos generados compilan
npm run check
```

Notas operativas:

- `npx supabase db push --remote` aplica **solo migraciones nuevas**; en el primer despliegue ejecuta `0001`–`0009` en orden. Usa `--dry-run` antes si hay dudas.
- `--linked` sigue funcionando en CLI 3.5 pero muestra un aviso de deprecación; el equivalente actual es `--remote`. El comando se mantiene tal cual por compatibilidad con la checklist de 1B.
- El archivo `src/lib/database.types.ts` **no se edita a mano**: cualquier cambio de esquema exige volver a generarlo.
- Nunca se versionan `.env` ni `.dev.vars`. En local/CI las variables se cargan desde `.dev.vars`/entorno del proceso; en producción se configura como secretos/variables del Worker: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `APP_URL`, `NODE_ENV=production` y `PROFILE_COOKIE_SECRET` (≥ 32 caracteres, estable entre isolates). No se define `SUPABASE_SERVICE_ROLE_KEY`.
- En Supabase Auth → URL Configuration: Site URL = `APP_URL`; Redirect URLs = `${APP_URL}/auth/callback` y `http://localhost:4321/auth/callback`.
- Plantilla de correo OTP en español con `{{ .Token }}` y `{{ .ConfirmationURL }}`.
- OAuth: Google y Azure con tenant `common`; callback de Supabase `https://<ref>.supabase.co/auth/v1/callback`.
- Bootstrap del primer admin: iniciar sesión una vez y ejecutar el `update public.profiles …` de §10.6 en el SQL Editor. No existe UI para asignar `role = 'admin'`.

**Despliegue de la aplicación** (Cloudflare Workers + Static Assets):

```bash
npm ci --include=dev
npm run build
# Publicar la Build Output de Cloudflare (.cloudflare/output/v1/)
cf deploy
```

- Instalar la CLI oficial `cf` (`npm install --global cf`) y autenticarse; `wrangler deploy`/`wrangler versions upload` rechazan proyectos con `.cloudflare/output` y remiten a `cf deploy`/`cf previews deploy`.
- Configurar los secretos/variables del Worker en Cloudflare (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `APP_URL`, `NODE_ENV=production`, `PROFILE_COOKIE_SECRET`) sin commitearlos.
- El binding de assets (`ASSETS`) lo gestiona el adaptador; no se aprovisionan KV/D1/R2/IMAGES adicionales en este flujo.
- En local: `astro dev`, `astro build` y `astro preview` usan la salida `.cloudflare/output/v1/` y `.dev.vars` (nodejs_compat en `cloudflare.config.ts`/`wrangler.jsonc`).

**Verificación post-despliegue**:

1. Anónimo en `/admin` → `302` a `/acceso?next=%2Fadmin`.
2. Usuario sin rol admin → `403` (y `/403` con `Cache-Control: private, no-store`).
3. Admin activo → `200` en todas las rutas del panel.
4. `curl -I` sobre cualquier ruta privada confirma `Cache-Control: private, no-store`.
5. `curl -s $APP_URL/ | grep -c '<script'` → `2` (solo `#vc-theme-boot` y reveal/loader inline).
6. Login con OTP, Google y Microsoft; logout limpia cookies y vuelve a `/acceso`.

### 19.6 Definition of Done final

- [x] `npm run check:guardrails` sin violaciones (hex, `any`, secretos, SSR e imports relativos existentes).
- [x] `npm run check` sin errores ni warnings.
- [x] `npm run build` completo.
- [x] `npm run test:smoke` y `npm run test:smoke:preview` en verde sobre todas las rutas descubiertas (incluidas redirecciones privadas y `/403`).
- [x] `npm run db:test:pglite` con 133/133 aserciones.
- [x] `.cloudflare/output/v1/workers/default/assets/index.html` con exactamente 2 `<script>` (`#vc-theme-boot` + reveal inline con `IntersectionObserver`).
- [x] `/admin/*` ≤ 180 KB gzip de JS; `/acceso` ≤ 120 KB gzip.
- [x] Sin `@supabase/supabase-js`, `zod` ni secretos (`SUPABASE_*`, `PROFILE_COOKIE_SECRET`, `service_role`) en el bundle cliente.
- [x] Sin `any`, `@ts-ignore` ni casts inseguros en `src/`.
- [x] Sin hex fuera de `src/styles/global.css` (salvo `themeColor` en `src/data/site.ts`, valor de metadato).
- [x] Sin `service_role` ni claves secretas en el runtime.
- [x] Rutas privadas con `prerender = false` y cabeceras `private, no-store`.
- [x] CSRF same-origin en todas las mutaciones.
- [x] Auditoría de accesibilidad y contraste en claro/oscuro.
- [x] Documentación de despliegue contra Supabase Cloud.
- [x] Runtime Cloudflare Workers verificado: `getEnv()` en runtime, `vc_profile` con Web Crypto, `test:profile-cache`, presupuestos y smokes en preview.
- [x] Commit de cierre `chore(fase-1b10): auditoria QA, accesibilidad y cierre de Fase 1B`.

---

## 20. Referencias

- `docs/specs/01-arquitectura-y-sistema-diseno.md` — sistema de diseño, tokens, shell, SSG.
- `AGENTS.md` — constitución del proyecto, stack y roles.
- Supabase — Row Level Security: <https://supabase.com/docs/guides/database/postgres/row-level-security>
- Supabase — Server-Side Auth para Astro: <https://supabase.com/docs/guides/auth/server-side/astro>
- Supabase — `@supabase/ssr`: <https://supabase.com/docs/guides/auth/server-side/creating-a-client>
- Astro — On-demand rendering y adaptadores: <https://docs.astro.build/en/guides/on-demand-rendering/>
- Astro — Middleware: <https://docs.astro.build/en/guides/middleware/>
- PostgreSQL — `EXCLUDE` constraints y `btree_gist`: <https://www.postgresql.org/docs/current/sql-createtable.html>
- Zod v4 — <https://zod.dev/>
- Modern Web Guidance — formularios, OTP, `<dialog>`, tablas responsive y eventos con zona horaria.
- Ley 1581 de 2012 (Colombia) — protección de datos personales.

---

## Anexo A — Orden de arranque local

```bash
# 1. Dependencias
npm ci

# 2. Supabase local
supabase start
supabase db reset

# 3. Tipos
npm run db:types

# 4. Pruebas de base de datos
npm run db:test

# 5. Desarrollo
npm run dev
# http://localhost:4321        → landing estática
# http://localhost:4321/acceso  → login
# http://localhost:4321/admin    → panel (requiere admin)

# 6. Verificación completa antes de commit/PR
npm run verify
```

> Si creas o renombras un archivo importado mientras `npm run dev` está activo,
> reinicia el servidor (o confía en `npm run test:smoke`, que arranca uno
> fresco): Vite puede conservar en caché el error de resolución anterior.

## Anexo B — Checklist de revisión de código

- [ ] `prerender = false` en toda ruta privada.
- [ ] `requireAdmin()` en todo endpoint `/api/admin/*`.
- [ ] Zod en servidor para todo body/query.
- [ ] Sin `service_role` ni claves en cliente.
- [ ] Sin `any` ni `@ts-ignore`.
- [ ] Sin hex fuera de `global.css`.
- [ ] Fechas convertidas desde `America/Bogota`.
- [ ] Montos enteros COP.
- [ ] Errores mapeados a códigos de dominio.
- [ ] Diálogos con `<dialog>` y foco devuelto.
- [ ] Tablas con `caption` y `scope`.
- [ ] Probado a 320 px, 200 % zoom y teclado.

