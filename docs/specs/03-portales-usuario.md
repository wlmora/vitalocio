# 03 — Portales de Usuario y Autogestión

> **Estado:** Fase 1C — implementada y verificada (133/133 PASS PGlite, presupuestos en verde)
> **Versión:** 1.1
> **Fecha:** 2026-12-08 (actualización runtime Cloudflare T-003: 2026-12-18)
> **Ámbito:** Fase 1C — portales de autogestión para `role = 'user'`, captura de intención desde el ingreso, RLS y RPCs de autogestión, y portal `/mi-espacio`.
> **Depende de:** `docs/specs/01-arquitectura-y-sistema-diseno.md` (tokens, temas, shell, presupuestos Zero-JS) y `docs/specs/02-datos-auth-y-admin.md` (esquema 1B, RLS, auth, middleware, contratos y plan incremental).
> **Fuera de alcance:** pagos reales, pasarela, facturación electrónica, notificaciones por correo/WhatsApp, historia clínica, edición de la landing desde el panel, multi-tenant y tiempo real.

---

## 1. Resumen ejecutivo

La Fase 1B dejó una landing estática impecable y un panel administrativo completo. La Fase 1C abre la puerta al otro lado del producto: que un `member`, un `host_partner` o un `corporate_client` puedan entrar a su propio espacio, ver su historial, reservar, cancelar y solicitar un plan a la medida **sin que el administrador sea el único camino de escritura**.

La entrega se apoya en seis decisiones estructurales:

1. **La landing no cambia de modelo.** Sigue siendo SSG, estática y con **2 `<script>`** inline (`#vc-theme-boot` + reveal con loader diferido, < 3 KB gzip; ver spec 01 §13.1). El catálogo “público” vive en el portal autenticado; la landing enlaza a `/acceso?intent=...` y no consulta Supabase en runtime.
2. **`anon` sigue sin acceso a Supabase.** No se crean políticas para `anon` ni se expone la clave en el navegador. Todo dato de negocio exige sesión.
3. **RLS sigue siendo la autoridad de las filas base**, pero el portal necesita dos proyecciones que `security_invoker` no puede resolver bien: historial enriquecido con servicios/espacios archivados y saldo agregado de un plan grupal. Para eso se añaden **RPCs `SECURITY DEFINER` acotadas**, no políticas amplias.
4. **Las escrituras del usuario pasan solo por RPCs.** No hay `INSERT/UPDATE/DELETE` directo sobre `bookings`, `profiles`, `guardian_relations` ni `user_plans` desde el portal. Cada RPC revalida identidad, categoría, relación de acudiente y estado.
5. **La intención viaja en `next`.** Sobrevive a magic link y OAuth en otro dispositivo, sin cookies efímeras ni estado en memoria. Se registra después de `ensure_profile()`, sin bloquear el inicio de sesión si falla.
6. **El portal se diseña en modo Operate.** Precisión, densidad de aplicación, navegación predecible y calidez de marca; no es una segunda landing. Reutiliza tokens, tipografías y componentes del panel, con un shell propio y navegación por categorías.

El resultado es un portal `/mi-espacio` con módulos por categoría, reservas de autoservicio, cancelación con ventana configurable, registro de dependientes, lectura corporativa y una bandeja `/admin/solicitudes` para que el administrador revise intenciones y asigne planes.

---

## 2. Alcance

### 2.1 Dentro de alcance

| Área | Entregable |
|---|---|
| Base de datos | Migraciones `0010`–`0013`: intenciones, ajustes, auditoría de cancelación, helpers `private.*`, RLS de usuario, RPCs de escritura y lectura. |
| Identidad | `SessionProfile` con `categories`, cookie `vc_profile` v2, guardia de `/mi-espacio` y `/api/portal/*`. |
| Ingreso | `/acceso` con parámetros `intent`/`service`, banner contextual, propagación de `next` por OTP/OAuth/magic link y registro de intención. |
| Portal | `/mi-espacio`, `/mi-espacio/salud`, `/mi-espacio/espacios`, `/mi-espacio/empresa`, `/mi-espacio/solicitudes`. |
| Autoservicio | Reserva de sesión de servicio, reserva de espacio, cancelación, registro y vinculación de dependientes. |
| Corporativo | Lectura de campañas y actividades propias + CTA para solicitar una actividad. |
| Administración | `/admin/solicitudes`, `GET/PATCH /api/admin/intents`, tarjeta de dashboard y entrada de menú. |
| Contratos | Esquemas Zod en `src/lib/schemas/portal.ts`, endpoints tipados y `portalRoute()`. |
| Calidad | Matriz PGlite de **133 aserciones**, regresión del panel, accesibilidad y presupuestos de bundle. |

### 2.2 Fuera de alcance (explícito)

- **Pagos reales**: pasarela, conciliación, facturación electrónica, devoluciones automáticas. En 1C se registra `payment_status` y el admin gestiona el cobro/devolución offline.
- **Notificaciones**: correo transaccional con Resend y WhatsApp con WAHA/Evolution API. Roadmap Fase 2.
- **Datos clínicos**: diagnósticos, alergias, medicamentos, notas de salud. Solo identificación, contacto y relación de acudiente.
- **Edición de perfil por el usuario**: nombre, documento, correo y teléfono siguen gestionándose desde `/admin` en 1C. El portal solo registra dependientes nuevos y solicita cambios por el formulario de intención.
- **Desvinculación de dependientes**: solo el admin en 1C.
- **Selector manual de tema**: ~~`/mi-espacio` sigue `prefers-color-scheme` sin toggle en 1C.~~ **Superado por T-002:** layout, `/acceso` y `/403` comparten `ThemeBoot` y `ThemeToggle`; el tema claro/oscuro es persistente también en el portal y el acceso.
- **Gestión de `app_settings` desde UI**: se cambia por SQL en 1C. La UI administrativa de ajustes queda para 1D.
- **Realtime**: las islas refrescan por `fetch`; no hay suscripciones a canales de Supabase.
- **Catálogo anónimo**: no se sirven páginas públicas que consulten Supabase. La landing conoce el catálogo por contenido estático y enlaces de intención.

### 2.3 Invariantes que no se negocian

1. `.cloudflare/output/v1/workers/default/assets/index.html` solo contiene los dos `<script>` inline permitidos (`#vc-theme-boot` + reveal/loader) y ningún chunk JS externo síncrono.
2. Ninguna clave de Supabase llega al bundle cliente.
3. Ningún color hexadecimal fuera de `src/styles/global.css`.
4. Ningún `any`, `@ts-ignore`, `as unknown as` ni `@ts-expect-error`.
5. Toda escritura del portal pasa por una RPC y validación Zod en servidor.
6. Toda fecha se almacena en `timestamptz` y se interpreta en `America/Bogota`.
7. `anon` no tiene `SELECT`, `INSERT`, `UPDATE`, `DELETE` ni `EXECUTE` sobre objetos del portal.
8. El panel `/admin` conserva sus políticas y RPCs sin regresiones.
9. Los módulos del portal no exponen datos de terceros: ni nombres de coparticipantes de un plan, ni reservas ajenas, ni asistentes de una campaña.
10. La intención no se pierde entre dispositivos: viaja en `next`, no en una cookie de corta vida.

---

## 3. Decisiones de arquitectura

| ID | Decisión | Justificación |
|---|---|---|
| **D1** | `anon` sin acceso directo a Supabase; catálogo visible solo para `authenticated`. | Mantiene el invariante “Supabase solo servidor” y la landing SSG con sus dos `<script>` inline (tema + reveal). |
| **D2** | RLS como autoridad de filas base; proyecciones enriquecidas y agregados vía RPCs `SECURITY DEFINER` acotadas. | Evita abrir políticas amplias sobre `bookings` o `services` y resuelve historial archivado y saldo grupal. |
| **D3** | Escrituras del usuario solo por RPCs; sin políticas directas de `INSERT/UPDATE/DELETE`. | Un único camino auditable, con validaciones de dominio y errores mapeables. |
| **D4** | Vincular dependientes solo a perfiles `unclaimed`. | Nunca se secuestra una cuenta activa; el invitado conserva su historial al reclamar. |
| **D5** | La intención viaja en `next` y se registra tras `ensure_profile()`. | Sobrevive a magic link/OAuth y a cambios de dispositivo. |
| **D6** | El portal aterriza siempre en `/mi-espacio`; los módulos por categoría se abren desde ahí. | Navegación predecible y una sola puerta de entrada. Si hay `next` válido, se respeta. |
| **D7** | ~~`/mi-espacio` sigue el tema del sistema, sin toggle manual en 1C.~~ **Superado por T-002:** `PortalLayout` usa `ThemeBoot` + `ThemeToggle` + `ThemeToggleScript` compartidos y `forms.css` para sus formularios. | Un solo contrato de tema (`vc-theme`) y de formularios entre landing, acceso, admin y portal. |
| **D8** | Un plan grupal se muestra como “Tú + N personas”; no se exponen nombres de coparticipantes salvo relación de acudiente. | Privacidad por defecto. |
| **D9** | Reserva de espacio = `pending` con importe estimado; el admin confirma y ajusta. | No se cobra automáticamente ni se promete disponibilidad definitiva. |
| **D10** | Servicios gratuitos = `waived` + `confirmed`; con precio y sin plan = `pending`/`unpaid`. | Refleja la realidad operativa sin pasarela. |
| **D11** | Cancelación por defecto: 24 h para sesiones y espacios, configurable en `app_settings`. | Da margen operativo y permite ajustar por temporada. |
| **D12** | Ruta `/admin/solicitudes` para revisar intenciones. | Cierra el ciclo entre “quiero algo” y “plan asignado”. |
| **D13** | Reutilizar `src/components/admin/shared/` sin moverlo en 1C. | No se rompe el panel; la promoción a `src/components/app/` se difiere a un refactor posterior. |
| **D14** | Sin nuevas dependencias de calendario, fechas o UI. | Se reutilizan Vue, Zod, Lucide, `datetime.ts` y los componentes existentes. |

### 3.1 Presupuestos de bundle

| Superficie | Presupuesto | Verificación |
|---|---|---|
| `/` | **2 `<script>`** (`#vc-theme-boot` + reveal + loader inline, < 3 KB gzip) + JS + CSS ≤ 18 KB gzip; chunk diferido `img-auto-parallax` ≤ 130 KB gzip | `npm run check:budgets`. |
| `/acceso` | ≤ **120 KB gzip** | `gzip -c .cloudflare/output/v1/workers/default/assets/_astro/.../acceso*.js | wc -c` + CSS. |
| `/mi-espacio` (inicio) | ≤ **120 KB gzip** | SSR sin isla o isla mínima. |
| Módulos `/mi-espacio/*` | ≤ **180 KB gzip** | Una isla por página como máximo. |
| Bundle cliente | Sin `@supabase/supabase-js` | `grep -R "@supabase/supabase-js" .cloudflare/output/v1/workers/default/assets`. |
| `/admin/solicitudes` | ≤ **180 KB gzip** | `IntentsManager` + CSS de la ruta. |

Todo lo anterior se automatiza con `npm run build && npm run check:budgets`
(`scripts/check-budgets.mjs`; detalles en §17.1 y §17.4).

---

## 4. Modelo de datos

### 4.1 Diagrama lógico

```text
auth.users (Supabase)
    │ 1:0..1 (auth_user_id, nullable, unique)
    ▼
profiles ──────────────────────────────────────────────┐
    │ id                                                 │
    │ role, categories[], account_status                 │
    │                                                    │
    ├──< guardian_relations >── profiles (member)        │
    │        guardian_id, member_id, can_book, is_payer  │
    │                                                    │
    ├──< user_plans >── plans                            │
    │        holder_profile_id                           │
    │        └──< user_plan_members >── profiles         │
    │                                                    │
    ├──< bookings >── service_sessions / spaces /        │
    │        beneficiary_profile_id   campaign_activities│
    │        created_by                                   │
    │        cancelled_by_profile_id (nuevo)              │
    │                                                    │
    ├──< user_intents >── services (opcional)            │
    │        profile_id, status, source, assigned_plan   │
    │                                                    │
    └──< corporate_campaigns >── campaign_activities     │
             corporate_profile_id                        │
```

### 4.2 Tablas y responsabilidad

| Tabla | Responsabilidad en 1C |
|---|---|
| `profiles` | Identidad y categorías. El portal lee el propio perfil, acudientes y pupilos; no edita. |
| `guardian_relations` | Permiso de acudiente. El portal lee ambas direcciones; el alta pasa por `user_register_dependent`. |
| `spaces` | Catálogo reservable. El portal lee `available`; la reserva pasa por `user_book_space`. |
| `services` | Catálogo de experiencias. El portal lee `published`; el historial usa RPC enriquecida. |
| `service_sessions` | Agenda canónica. El portal lee sesiones `scheduled` futuras de servicios publicados. |
| `plans` | Definición del paquete. Sin acceso directo del usuario; se resume por RPC. |
| `user_plans` | Paquete asignado. El usuario ve los suyos o los de un pupilo. |
| `user_plan_members` | Beneficiarios del paquete. El usuario ve su membresía, la de sus pupilos o las de un plan que titula. |
| `corporate_campaigns` | Campañas de la empresa. El `corporate_client` solo ve las propias. |
| `campaign_activities` | Actividades extramurales. Lectura de campañas propias. |
| `bookings` | Reservas. Lectura propia/de pupilo; escritura solo por RPC. |
| `user_intents` | **Nueva.** Intención de servicio, programa o modalidad. |
| `app_settings` | **Nueva.** Ajustes operativos clave/valor JSONB. |

### 4.3 Reglas de integridad resumidas

1. `user_intents` exige al menos uno de: `category`, `service_id`, `service_slug`, `notes`.
2. `user_intents.service_id` es `on delete set null`; el slug se conserva aunque el servicio se archive.
3. `app_settings.key` cumple `^[a-z0-9_]+$`; el valor es JSONB y los enteros se leen con fallback.
4. `bookings.cancelled_by_profile_id` y `cancelled_at` son aditivos; no rompen la constraint de cancelación existente.
5. Un dependiente nuevo se crea como `profiles.role='user'`, `categories=['member']`, `account_status='unclaimed'`, `auth_user_id=null`.
6. Un dependiente existente solo se vincula si está `unclaimed` y sin `auth_user_id`.
7. La reserva de sesión con plan asigna `user_plan_member_id` del beneficiario; el trigger `validate_plan_quota` valida el saldo.
8. La reserva de espacio usa `booking_type='space'`, `status='pending'`, `attendance='not_applicable'` y un importe estimado.
9. La cancelación exige motivo, respeta el corte configurable y rellena `cancelled_by_profile_id`/`cancelled_at`.
10. El saldo del plan se libera por conteo de reservas no canceladas; no se muta `sessions_included`.

### 4.4 Glosario operativo

| Término | Significado |
|---|---|
| **Intención** | Manifestación de interés de un usuario por un servicio, programa o modalidad. No es una reserva. |
| **Plan a la medida** | `user_plan` asignado por el admin tras revisar una intención. |
| **Titular** | `user_plans.holder_profile_id`; quien contrata o encabeza el paquete. |
| **Miembro** | Fila de `user_plan_members`; beneficiario de la bolsa compartida. |
| **Acudiente** | Perfil con `guardian_relations.guardian_id` hacia un `member`. |
| **Pupilo** | Perfil `member` vinculado por una relación de acudiente. |
| **Corte de cancelación** | Antelación mínima para cancelar sin intervención del admin. |
| **Cupo** | `capacity` o `capacity_override` de una sesión/actividad. |
| **Franja ocupada** | Intervalo de un espacio usado por sesión, actividad o reserva activa. |

---

## 5. Esquema SQL

### 5.1 Resumen de migraciones

| Archivo | Contenido |
|---|---|
| `0010_portal_intents_and_settings.sql` | Enums `intent_status`/`intent_source`, tablas `user_intents` y `app_settings`, columnas de auditoría de cancelación, índices y triggers. |
| `0011_portal_rls.sql` | Helpers `private.*`, políticas RLS de usuario, políticas admin de las tablas nuevas y grants. |
| `0012_portal_write_rpcs.sql` | RPCs `user_record_intent`, `user_register_dependent`, `user_book_service_session`, `user_book_space`, `user_cancel_booking` y `admin_review_intent`. |
| `0013_portal_views_and_read_rpcs.sql` | RPCs de lectura del portal y vista `v_intent_detail`. |

> Los archivos se generan desde esta especificación. Igual que en 1B, la cabecera de cada migración indica la fuente y que una base limpia se reconstruye con `supabase db reset`.

### 5.2 `0010_portal_intents_and_settings.sql`

```sql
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
```

#### 5.2.1 Notas de diseño

- `category` puede ser `null` cuando la intención es “quiero este servicio” sin declarar modalidad.
- `service_id` se guarda si el servicio existe y está publicado; si el slug viene de la landing pero el servicio aún no existe o está en borrador, se guarda `service_slug` y `service_id = null`. Así el admin no pierde la referencia.
- `user_intents_review_check` exige `reviewed_at` al pasar a `plan_assigned`, `closed` o `withdrawn`; `new` y `reviewing` pueden tenerlo nulo o con la fecha en que inició la revisión.
- Los valores iniciales de `app_settings` son idempotentes; si un operador ya cambió el corte, no se sobrescribe.

### 5.3 `0011_portal_rls.sql`

```sql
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
```

#### 5.3.1 Matriz RLS resultante

| Tabla | `anon` | `user` (`member` / `host_partner` / `corporate_client`) | `admin` |
|---|---|---|---|
| `profiles` | Sin acceso | `SELECT` propio, acudiente y pupilos | `ALL` |
| `guardian_relations` | Sin acceso | `SELECT` ambas direcciones; sin `INSERT/UPDATE/DELETE` | `ALL` |
| `spaces` | Sin acceso | `SELECT` con `status='available'` | `ALL` |
| `services` | Sin acceso | `SELECT` con `status='published'` | `ALL` |
| `service_sessions` | Sin acceso | `SELECT` futuras `scheduled` de servicio publicado | `ALL` |
| `plans` | Sin acceso | Sin acceso directo | `ALL` |
| `user_plans` | Sin acceso | `SELECT` donde es titular, miembro o acudiente de miembro | `ALL` |
| `user_plan_members` | Sin acceso | `SELECT` su membresía, la de sus pupilos o las de un plan que titula | `ALL` |
| `corporate_campaigns` | Sin acceso | `SELECT` donde `corporate_profile_id = yo` | `ALL` |
| `campaign_activities` | Sin acceso | `SELECT` de campañas propias | `ALL` |
| `bookings` | Sin acceso | `SELECT` propia, creada por mí o de mi pupilo con `can_book` | `ALL` |
| `user_intents` | Sin acceso | `SELECT` propias; escritura solo por RPC | `ALL` |
| `app_settings` | Sin acceso | Sin acceso directo; lectura vía helper | `ALL` |

> Las políticas admin de 1B no se tocan. Las políticas por comando se suman con OR; por eso `user_intents_admin_all` y `user_intents_select_own` conviven sin conflicto.

### 5.4 `0012_portal_write_rpcs.sql`

```sql
-- 0012_portal_write_rpcs.sql
-- RPCs de escritura del portal y revisión administrativa
-- Fuente: docs/specs/03-portales-usuario.md §6.2–§6.7 · §10
-- ARCHIVO GENERADO desde la especificación. Si cambia la spec, regenerar.

-- ─────────────────────────────────────────────────────────────
-- 1. Registrar intención
-- ─────────────────────────────────────────────────────────────

create or replace function public.user_record_intent(
  p_category public.user_category default null,
  p_service_id uuid default null,
  p_service_slug text default null,
  p_notes text default null,
  p_source public.intent_source default 'login'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile uuid := private.current_profile_id();
  v_service_id uuid;
  v_service_slug text;
  v_intent_id uuid;
begin
  if v_profile is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_profile and p.account_status = 'active'
  ) then
    raise exception 'profile_not_active' using errcode = '42501';
  end if;

  if p_source = 'admin' and not private.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_notes is not null and length(btrim(p_notes)) > 2000 then
    raise exception 'notes_too_long' using errcode = '23514';
  end if;

  if p_service_id is not null then
    select s.id, s.slug
      into v_service_id, v_service_slug
    from public.services s
    where s.id = p_service_id
      and s.status = 'published';

    if v_service_id is null then
      raise exception 'service_not_found' using errcode = '23503';
    end if;
  elsif p_service_slug is not null then
    select s.id, s.slug
      into v_service_id, v_service_slug
    from public.services s
    where s.slug = btrim(p_service_slug)
      and s.status = 'published';

    -- Si el servicio aún no existe o está en borrador, se conserva el slug.
    if v_service_id is null then
      v_service_slug := btrim(p_service_slug);
    end if;
  end if;

  if p_category is null
     and v_service_id is null
     and v_service_slug is null
     and (p_notes is null or length(btrim(p_notes)) = 0) then
    raise exception 'intent_target_required' using errcode = '23514';
  end if;

  -- Deduplicación: misma intención nueva en los últimos 10 minutos.
  select i.id into v_intent_id
  from public.user_intents i
  where i.profile_id = v_profile
    and i.status = 'new'
    and i.category is not distinct from p_category
    and i.service_id is not distinct from v_service_id
    and i.service_slug is not distinct from v_service_slug
    and i.created_at > now() - interval '10 minutes'
  order by i.created_at desc
  limit 1;

  if v_intent_id is not null then
    update public.user_intents
       set notes = coalesce(nullif(btrim(p_notes), ''), notes),
           updated_at = now()
     where id = v_intent_id;
    return v_intent_id;
  end if;

  insert into public.user_intents (
    profile_id, category, service_id, service_slug, notes, source
  )
  values (
    v_profile, p_category, v_service_id, v_service_slug,
    nullif(btrim(p_notes), ''), p_source
  )
  returning id into v_intent_id;

  return v_intent_id;
end;
$$;

revoke all on function public.user_record_intent(
  public.user_category, uuid, text, text, public.intent_source
) from public;
grant execute on function public.user_record_intent(
  public.user_category, uuid, text, text, public.intent_source
) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 2. Registrar o vincular dependiente
-- ─────────────────────────────────────────────────────────────

create or replace function public.user_register_dependent(
  p_first_name text,
  p_last_name text,
  p_relationship public.guardian_relationship,
  p_email text default null,
  p_phone text default null,
  p_document_type public.document_type default null,
  p_document_number text default null,
  p_birth_date date default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guardian uuid := private.current_profile_id();
  v_profile public.profiles%rowtype;
  v_by_email public.profiles%rowtype;
  v_by_document public.profiles%rowtype;
  v_relation_id uuid;
  v_created boolean := false;
  v_linked_existing boolean := false;
begin
  if v_guardian is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_guardian
      and p.account_status = 'active'
      and 'member' = any (p.categories)
  ) then
    raise exception 'category_required' using errcode = '42501';
  end if;

  if p_first_name is null or length(btrim(p_first_name)) not between 1 and 120
     or p_last_name is null or length(btrim(p_last_name)) not between 1 and 120 then
    raise exception 'dependent_name_required' using errcode = '23514';
  end if;

  if p_email is null and p_document_number is null then
    raise exception 'dependent_contact_required' using errcode = '23514';
  end if;

  if (p_document_type is null) <> (p_document_number is null) then
    raise exception 'dependent_document_pair_required' using errcode = '23514';
  end if;

  if p_email is not null then
    select * into v_by_email
    from public.profiles p
    where lower(p.email) = lower(btrim(p_email))
    order by p.created_at asc
    limit 1;
  end if;

  if p_document_number is not null then
    select * into v_by_document
    from public.profiles p
    where p.document_type = p_document_type
      and p.document_number = btrim(p_document_number)
    limit 1;
  end if;

  if v_by_email.id is not null
     and v_by_document.id is not null
     and v_by_email.id <> v_by_document.id then
    raise exception 'dependent_identity_conflict' using errcode = '23505';
  end if;

  if v_by_email.id is not null then
    v_profile := v_by_email;
  elsif v_by_document.id is not null then
    v_profile := v_by_document;
  end if;

  if v_profile.id is not null then
    if v_profile.id = v_guardian then
      raise exception 'dependent_self_link' using errcode = '23514';
    end if;

    if v_profile.account_status <> 'unclaimed'
       or v_profile.auth_user_id is not null then
      raise exception 'dependent_already_claimed' using errcode = '23505';
    end if;

    update public.profiles p
       set email = coalesce(p.email, nullif(btrim(p_email), '')),
           phone = coalesce(p.phone, nullif(btrim(p_phone), '')),
           birth_date = coalesce(p.birth_date, p_birth_date),
           notes = coalesce(p.notes, nullif(btrim(p_notes), '')),
           updated_at = now()
     where p.id = v_profile.id
     returning * into v_profile;

    v_linked_existing := true;
  else
    insert into public.profiles (
      role, categories, account_status,
      first_name, last_name, email, phone,
      document_type, document_number, birth_date, notes
    )
    values (
      'user',
      array['member']::public.user_category[],
      'unclaimed',
      btrim(p_first_name), btrim(p_last_name),
      nullif(btrim(p_email), ''), nullif(btrim(p_phone), ''),
      p_document_type, nullif(btrim(p_document_number), ''),
      p_birth_date, nullif(btrim(p_notes), '')
    )
    returning * into v_profile;

    v_created := true;
  end if;

  insert into public.guardian_relations (
    guardian_id, member_id, relationship, can_book, is_payer
  )
  values (
    v_guardian, v_profile.id, coalesce(p_relationship, 'other'), true, true
  )
  on conflict (guardian_id, member_id) do nothing
  returning id into v_relation_id;

  if v_relation_id is null then
    select g.id into v_relation_id
    from public.guardian_relations g
    where g.guardian_id = v_guardian
      and g.member_id = v_profile.id;
  end if;

  return jsonb_build_object(
    'profile_id', v_profile.id,
    'relation_id', v_relation_id,
    'created', v_created,
    'linked_existing', v_linked_existing
  );
end;
$$;

revoke all on function public.user_register_dependent(
  text, text, public.guardian_relationship, text, text,
  public.document_type, text, date, text
) from public;
grant execute on function public.user_register_dependent(
  text, text, public.guardian_relationship, text, text,
  public.document_type, text, date, text
) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 3. Reservar sesión de servicio
-- ─────────────────────────────────────────────────────────────

create or replace function public.user_book_service_session(
  p_service_session_id uuid,
  p_beneficiary_profile_id uuid default null,
  p_user_plan_member_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
  v_beneficiary uuid;
  v_session public.service_sessions%rowtype;
  v_service public.services%rowtype;
  v_member public.user_plan_members%rowtype;
  v_plan_member_id uuid;
  v_plan_name text;
  v_remaining integer;
  v_status public.booking_status;
  v_payment public.payment_status;
  v_amount integer;
  v_booking_id uuid;
  v_covered boolean := false;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_me
      and p.account_status = 'active'
      and 'member' = any (p.categories)
  ) then
    raise exception 'category_required' using errcode = '42501';
  end if;

  select * into v_session
  from public.service_sessions ss
  where ss.id = p_service_session_id;

  if not found then
    raise exception 'session_not_found' using errcode = '23503';
  end if;

  select * into v_service
  from public.services s
  where s.id = v_session.service_id;

  if v_service.status <> 'published' then
    raise exception 'service_not_published' using errcode = '23514';
  end if;

  if v_session.status <> 'scheduled' or v_session.starts_at <= now() then
    raise exception 'session_not_bookable' using errcode = '23514';
  end if;

  v_beneficiary := coalesce(p_beneficiary_profile_id, v_me);

  if v_beneficiary <> v_me and not private.can_book_for(v_beneficiary) then
    raise exception 'not_guardian' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_beneficiary
      and p.account_status <> 'suspended'
  ) then
    raise exception 'beneficiary_not_found' using errcode = '23503';
  end if;

  if p_user_plan_member_id is not null then
    select * into v_member
    from public.user_plan_members m
    where m.id = p_user_plan_member_id;

    if not found then
      raise exception 'plan_member_not_found' using errcode = '23503';
    end if;

    if v_member.member_id <> v_beneficiary then
      raise exception 'plan_member_mismatch' using errcode = '23514';
    end if;

    if v_service.price_cop = 0 or not v_service.plan_eligible then
      raise exception 'plan_not_eligible' using errcode = '23514';
    end if;

    if not exists (
      select 1
      from public.user_plan_members m
      join public.user_plans up on up.id = m.user_plan_id
      join public.plans pl on pl.id = up.plan_id
      where m.id = p_user_plan_member_id
        and up.status = 'active'
        and up.expires_on >= (now() at time zone 'America/Bogota')::date
        and pl.is_active
        and (pl.service_id is null or pl.service_id = v_service.id)
    ) then
      raise exception 'plan_not_eligible' using errcode = '23514';
    end if;

    select pl.name into v_plan_name
    from public.user_plan_members m
    join public.user_plans up on up.id = m.user_plan_id
    join public.plans pl on pl.id = up.plan_id
    where m.id = p_user_plan_member_id;

    v_plan_member_id := p_user_plan_member_id;
  elsif v_service.price_cop > 0 and v_service.plan_eligible then
    -- Selección automática: vence antes, luego inicio más antiguo.
    select m.id, pl.name
      into v_plan_member_id, v_plan_name
    from public.user_plan_members m
    join public.user_plans up on up.id = m.user_plan_id
    join public.plans pl on pl.id = up.plan_id
    where m.member_id = v_beneficiary
      and up.status = 'active'
      and up.expires_on >= (now() at time zone 'America/Bogota')::date
      and pl.is_active
      and (pl.service_id is null or pl.service_id = v_service.id)
      and up.sessions_included > (
        select count(*)
        from public.bookings b
        join public.user_plan_members m2 on m2.id = b.user_plan_member_id
        where m2.user_plan_id = up.id
          and b.status <> 'cancelled'
      )
    order by up.expires_on asc, up.starts_on asc, up.created_at asc
    limit 1;
  end if;

  if v_plan_member_id is not null then
    v_status := 'confirmed';
    v_payment := 'covered_by_plan';
    v_amount := null;
    v_covered := true;
  elsif v_service.price_cop = 0 then
    v_status := 'confirmed';
    v_payment := 'waived';
    v_amount := 0;
  else
    v_status := 'pending';
    v_payment := 'unpaid';
    v_amount := v_service.price_cop;
  end if;

  insert into public.bookings (
    booking_type, beneficiary_profile_id, service_session_id,
    status, attendance, payment_status, payment_amount_cop,
    user_plan_member_id, created_by
  )
  values (
    'service_session', v_beneficiary, p_service_session_id,
    v_status, 'pending', v_payment, v_amount,
    v_plan_member_id, v_me
  )
  returning id into v_booking_id;

  if v_plan_member_id is not null then
    select up.sessions_included - (
      select count(*)
      from public.bookings b
      join public.user_plan_members m2 on m2.id = b.user_plan_member_id
      where m2.user_plan_id = up.id
        and b.status <> 'cancelled'
    )
    into v_remaining
    from public.user_plan_members m
    join public.user_plans up on up.id = m.user_plan_id
    where m.id = v_plan_member_id;
  end if;

  return jsonb_build_object(
    'booking_id', v_booking_id,
    'status', v_status,
    'payment_status', v_payment,
    'payment_amount_cop', v_amount,
    'plan_name', v_plan_name,
    'plan_sessions_remaining', v_remaining,
    'covered_by_plan', v_covered
  );
end;
$$;

revoke all on function public.user_book_service_session(uuid, uuid, uuid) from public;
grant execute on function public.user_book_service_session(uuid, uuid, uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 4. Reservar espacio
-- ─────────────────────────────────────────────────────────────

create or replace function public.user_book_space(
  p_space_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
  v_space public.spaces%rowtype;
  v_lead integer;
  v_minutes numeric;
  v_amount integer;
  v_booking_id uuid;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_me
      and p.account_status = 'active'
      and 'host_partner' = any (p.categories)
  ) then
    raise exception 'category_required' using errcode = '42501';
  end if;

  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'space_time_invalid' using errcode = '23514';
  end if;

  select * into v_space from public.spaces s where s.id = p_space_id;

  if not found then
    raise exception 'space_not_found' using errcode = '23503';
  end if;

  if v_space.status <> 'available' then
    raise exception 'space_not_available' using errcode = '23514';
  end if;

  v_lead := private.setting_int('space_booking_min_lead_minutes', 60);
  if p_starts_at < now() + make_interval(mins => v_lead) then
    raise exception 'space_lead_time' using errcode = '23514';
  end if;

  v_minutes := extract(epoch from (p_ends_at - p_starts_at)) / 60;

  if v_minutes < v_space.min_booking_minutes then
    raise exception 'space_min_duration' using errcode = '23514';
  end if;

  if v_minutes > 10080 then
    raise exception 'space_max_duration' using errcode = '23514';
  end if;

  if v_space.price_per_hour_cop is not null then
    v_amount := ceil(v_minutes / 60.0)::integer * v_space.price_per_hour_cop;
  elsif v_space.price_per_day_cop is not null then
    v_amount := ceil(v_minutes / 1440.0)::integer * v_space.price_per_day_cop;
  end if;

  insert into public.bookings (
    booking_type, beneficiary_profile_id, space_id, starts_at, ends_at,
    status, attendance, payment_status, payment_amount_cop, notes, created_by
  )
  values (
    'space', v_me, p_space_id, p_starts_at, p_ends_at,
    'pending', 'not_applicable', 'unpaid', v_amount,
    nullif(btrim(p_notes), ''), v_me
  )
  returning id into v_booking_id;

  return jsonb_build_object(
    'booking_id', v_booking_id,
    'status', 'pending',
    'payment_status', 'unpaid',
    'payment_amount_cop', v_amount
  );
end;
$$;

revoke all on function public.user_book_space(uuid, timestamptz, timestamptz, text) from public;
grant execute on function public.user_book_space(uuid, timestamptz, timestamptz, text) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 5. Cancelar reserva
-- ─────────────────────────────────────────────────────────────

create or replace function public.user_cancel_booking(
  p_booking_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
  v_booking public.bookings%rowtype;
  v_target_start timestamptz;
  v_cutoff integer;
  v_freed boolean;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'cancellation_reason_required' using errcode = '23514';
  end if;

  select b.* into v_booking
  from public.bookings b
  where b.id = p_booking_id;

  if not found then
    raise exception 'booking_not_found' using errcode = '23503';
  end if;

  if v_booking.service_session_id is not null then
    select ss.starts_at into v_target_start
    from public.service_sessions ss
    where ss.id = v_booking.service_session_id;
  elsif v_booking.campaign_activity_id is not null then
    select ca.starts_at into v_target_start
    from public.campaign_activities ca
    where ca.id = v_booking.campaign_activity_id;
  else
    v_target_start := v_booking.starts_at;
  end if;

  if v_booking.beneficiary_profile_id <> v_me
     and v_booking.created_by is distinct from v_me
     and not private.can_book_for(v_booking.beneficiary_profile_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if v_booking.status not in ('pending', 'confirmed') then
    raise exception 'booking_not_cancellable' using errcode = '23514';
  end if;

  v_cutoff := private.setting_int(
    case
      when v_booking.booking_type = 'space'
        then 'space_cancellation_cutoff_minutes'
      else 'booking_cancellation_cutoff_minutes'
    end,
    1440
  );

  if v_target_start - now() < make_interval(mins => v_cutoff) then
    raise exception 'cancellation_window_closed' using errcode = '23514';
  end if;

  -- No se toca `attendance` aquí: el trigger `validate_booking_target`
  -- ya la normaliza (`not_applicable` para espacios, `pending` para el resto)
  -- en cualquier UPDATE de la fila.
  update public.bookings
     set status = 'cancelled',
         cancellation_reason = btrim(p_reason),
         cancelled_by_profile_id = v_me,
         cancelled_at = now()
   where id = p_booking_id;

  v_freed := v_booking.payment_status = 'covered_by_plan'
    and v_booking.user_plan_member_id is not null;

  return jsonb_build_object(
    'booking_id', p_booking_id,
    'status', 'cancelled',
    'plan_quota_freed', v_freed,
    'cutoff_minutes', v_cutoff
  );
end;
$$;

revoke all on function public.user_cancel_booking(uuid, text) from public;
grant execute on function public.user_cancel_booking(uuid, text) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 6. Revisión administrativa de intenciones
-- ─────────────────────────────────────────────────────────────

create or replace function public.admin_review_intent(
  p_intent_id uuid,
  p_status public.intent_status,
  p_admin_notes text default null,
  p_assigned_user_plan_id uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_intent public.user_intents%rowtype;
begin
  if not private.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_intent
  from public.user_intents i
  where i.id = p_intent_id
  for update;

  if not found then
    raise exception 'intent_not_found' using errcode = '23503';
  end if;

  if p_assigned_user_plan_id is not null
     and not exists (
       select 1 from public.user_plans up
       where up.id = p_assigned_user_plan_id
     ) then
    raise exception 'plan_not_found' using errcode = '23503';
  end if;

  update public.user_intents
     set status = p_status,
         admin_notes = coalesce(nullif(btrim(p_admin_notes), ''), admin_notes),
         assigned_user_plan_id = coalesce(p_assigned_user_plan_id, assigned_user_plan_id),
         reviewed_by = private.current_profile_id(),
         reviewed_at = now(),
         updated_at = now()
   where id = p_intent_id;

  return p_intent_id;
end;
$$;

revoke all on function public.admin_review_intent(
  uuid, public.intent_status, text, uuid
) from public;
grant execute on function public.admin_review_intent(
  uuid, public.intent_status, text, uuid
) to authenticated;
```

#### 5.4.1 Orden de validaciones en las RPCs

Todas las RPCs siguen el mismo orden para que el error sea predecible:

1. `auth.uid()` y perfil activo.
2. Categoría requerida (`member` o `host_partner`).
3. Existencia y estado del recurso (servicio, sesión, espacio, reserva).
4. Autorización sobre el beneficiario (`can_book_for`).
5. Reglas de negocio (ventana, duración, plan, saldo).
6. Escritura y retorno mínimo.

Esto permite que `portalRoute()` traduzca tokens sin ambigüedad y que los tests PGlite comparen el mensaje exacto.

### 5.5 `0013_portal_views_and_read_rpcs.sql`

```sql
-- 0013_portal_views_and_read_rpcs.sql
-- RPCs de lectura enriquecida y vista de intenciones
-- Fuente: docs/specs/03-portales-usuario.md §8 · §9
-- ARCHIVO GENERADO desde la especificación. Si cambia la spec, regenerar.

-- ─────────────────────────────────────────────────────────────
-- 1. Historial y próximas reservas
-- ─────────────────────────────────────────────────────────────

create or replace function public.portal_bookings(
  p_scope text default 'upcoming',
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  booking_id uuid,
  booking_type public.booking_type,
  status public.booking_status,
  attendance public.attendance_status,
  payment_status public.payment_status,
  payment_amount_cop integer,
  beneficiary_profile_id uuid,
  beneficiary_name text,
  is_beneficiary boolean,
  created_by_name text,
  service_title text,
  session_starts_at timestamptz,
  session_ends_at timestamptz,
  activity_title text,
  activity_starts_at timestamptz,
  activity_ends_at timestamptz,
  space_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  plan_name text,
  cancellation_reason text,
  cancelled_at timestamptz,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
  v_limit integer;
  v_offset integer;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_scope not in ('upcoming', 'history', 'space', 'all') then
    raise exception 'invalid_scope' using errcode = '23514';
  end if;

  v_limit := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset := greatest(coalesce(p_offset, 0), 0);

  return query
  with base as (
    select
      b.id as booking_id,
      b.booking_type,
      b.status,
      b.attendance,
      b.payment_status,
      b.payment_amount_cop,
      b.beneficiary_profile_id,
      btrim(bp.first_name || ' ' || bp.last_name) as beneficiary_name,
      b.beneficiary_profile_id = v_me as is_beneficiary,
      case
        when cb.id is null then null
        else btrim(cb.first_name || ' ' || cb.last_name)
      end as created_by_name,
      s.title as service_title,
      ss.starts_at as session_starts_at,
      ss.ends_at as session_ends_at,
      ca.title as activity_title,
      ca.starts_at as activity_starts_at,
      ca.ends_at as activity_ends_at,
      sp.name as space_name,
      coalesce(ss.starts_at, ca.starts_at, b.starts_at) as effective_starts_at,
      coalesce(ss.ends_at, ca.ends_at, b.ends_at) as effective_ends_at,
      pl.name as plan_name,
      b.cancellation_reason,
      b.cancelled_at,
      b.created_at
    from public.bookings b
    join public.profiles bp on bp.id = b.beneficiary_profile_id
    left join public.service_sessions ss on ss.id = b.service_session_id
    left join public.services s on s.id = ss.service_id
    left join public.campaign_activities ca on ca.id = b.campaign_activity_id
    left join public.spaces sp on sp.id = coalesce(b.space_id, ss.space_id, ca.space_id)
    left join public.user_plan_members upm on upm.id = b.user_plan_member_id
    left join public.user_plans up on up.id = upm.user_plan_id
    left join public.plans pl on pl.id = up.plan_id
    left join public.profiles cb on cb.id = b.created_by
    where (
      b.beneficiary_profile_id = v_me
      or b.created_by = v_me
      or private.can_book_for(b.beneficiary_profile_id)
    )
    and (
      p_scope = 'all'
      or (
        p_scope = 'upcoming'
        and b.status in ('pending', 'confirmed')
        and coalesce(ss.starts_at, ca.starts_at, b.starts_at) >= now()
      )
      or (
        p_scope = 'history'
        and (
          b.status in ('completed', 'no_show', 'cancelled')
          or coalesce(ss.starts_at, ca.starts_at, b.starts_at) < now()
        )
      )
      or (p_scope = 'space' and b.booking_type = 'space')
    )
  )
  select
    base.booking_id,
    base.booking_type,
    base.status,
    base.attendance,
    base.payment_status,
    base.payment_amount_cop,
    base.beneficiary_profile_id,
    base.beneficiary_name,
    base.is_beneficiary,
    base.created_by_name,
    base.service_title,
    base.session_starts_at,
    base.session_ends_at,
    base.activity_title,
    base.activity_starts_at,
    base.activity_ends_at,
    base.space_name,
    base.effective_starts_at as starts_at,
    base.effective_ends_at as ends_at,
    base.plan_name,
    base.cancellation_reason,
    base.cancelled_at,
    base.created_at
  from base
  order by
    case when p_scope = 'upcoming' then base.effective_starts_at end asc nulls last,
    case when p_scope <> 'upcoming' then base.effective_starts_at end desc nulls last
  limit v_limit
  offset v_offset;
end;
$$;

revoke all on function public.portal_bookings(text, integer, integer) from public;
grant execute on function public.portal_bookings(text, integer, integer) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 2. Resumen de planes
-- ─────────────────────────────────────────────────────────────

create or replace function public.portal_plan_summary()
returns table (
  user_plan_id uuid,
  plan_name text,
  scope public.plan_scope,
  holder_name text,
  is_holder boolean,
  sessions_included integer,
  sessions_used integer,
  sessions_remaining integer,
  starts_on date,
  expires_on date,
  plan_status public.plan_assignment_status,
  effective_status text,
  members_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  return query
  select
    up.id,
    pl.name,
    pl.scope,
    case
      when private.can_view_profile(up.holder_profile_id)
        then btrim(h.first_name || ' ' || h.last_name)
      else 'Titular del plan'
    end,
    up.holder_profile_id = v_me,
    up.sessions_included,
    coalesce(u.sessions_used, 0)::integer,
    (up.sessions_included - coalesce(u.sessions_used, 0))::integer,
    up.starts_on,
    up.expires_on,
    up.status,
    case
      when up.status = 'cancelled' then 'cancelled'
      when up.expires_on < (now() at time zone 'America/Bogota')::date then 'expired'
      when coalesce(u.sessions_used, 0) >= up.sessions_included then 'exhausted'
      else 'active'
    end,
    coalesce(u.members_count, 0)::integer
  from public.user_plans up
  join public.plans pl on pl.id = up.plan_id
  join public.profiles h on h.id = up.holder_profile_id
  left join lateral (
    select
      (
        select count(*)
        from public.bookings b
        join public.user_plan_members m on m.id = b.user_plan_member_id
        where m.user_plan_id = up.id
          and b.status <> 'cancelled'
      ) as sessions_used,
      (
        select count(*)
        from public.user_plan_members m
        where m.user_plan_id = up.id
      ) as members_count
  ) u on true
  where up.holder_profile_id = v_me
     or exists (
       select 1
       from public.user_plan_members m
       where m.user_plan_id = up.id
         and (
           m.member_id = v_me
           or private.can_book_for(m.member_id)
         )
     )
  order by up.expires_on asc, up.created_at asc;
end;
$$;

revoke all on function public.portal_plan_summary() from public;
grant execute on function public.portal_plan_summary() to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 3. Opciones de plan para un beneficiario
-- ─────────────────────────────────────────────────────────────

create or replace function public.portal_plan_options(
  p_beneficiary_profile_id uuid default null,
  p_service_id uuid default null
)
returns table (
  user_plan_member_id uuid,
  user_plan_id uuid,
  plan_name text,
  scope public.plan_scope,
  sessions_included integer,
  sessions_used integer,
  sessions_remaining integer,
  expires_on date
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
  v_beneficiary uuid;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  v_beneficiary := coalesce(p_beneficiary_profile_id, v_me);

  if v_beneficiary <> v_me and not private.can_book_for(v_beneficiary) then
    raise exception 'not_guardian' using errcode = '42501';
  end if;

  return query
  select
    m.id,
    up.id,
    pl.name,
    pl.scope,
    up.sessions_included,
    coalesce(u.sessions_used, 0)::integer,
    (up.sessions_included - coalesce(u.sessions_used, 0))::integer,
    up.expires_on
  from public.user_plan_members m
  join public.user_plans up on up.id = m.user_plan_id
  join public.plans pl on pl.id = up.plan_id
  left join lateral (
    select count(*) as sessions_used
    from public.bookings b
    join public.user_plan_members m2 on m2.id = b.user_plan_member_id
    where m2.user_plan_id = up.id
      and b.status <> 'cancelled'
  ) u on true
  where m.member_id = v_beneficiary
    and up.status = 'active'
    and up.expires_on >= (now() at time zone 'America/Bogota')::date
    and pl.is_active
    and (p_service_id is null or pl.service_id is null or pl.service_id = p_service_id)
    and up.sessions_included > coalesce(u.sessions_used, 0)
  order by up.expires_on asc, up.starts_on asc, up.created_at asc;
end;
$$;

revoke all on function public.portal_plan_options(uuid, uuid) from public;
grant execute on function public.portal_plan_options(uuid, uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 4. Disponibilidad de sesiones
-- ─────────────────────────────────────────────────────────────

create or replace function public.portal_session_availability(
  p_from timestamptz default now(),
  p_to timestamptz default now() + interval '90 days',
  p_service_id uuid default null
)
returns table (
  service_session_id uuid,
  service_id uuid,
  service_title text,
  service_kind public.service_kind,
  starts_at timestamptz,
  ends_at timestamptz,
  space_name text,
  capacity integer,
  booked_count integer,
  remaining integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_to <= p_from then
    raise exception 'invalid_range' using errcode = '23514';
  end if;

  if p_to - p_from > interval '90 days' then
    raise exception 'range_too_large' using errcode = '23514';
  end if;

  return query
  select
    ss.id,
    s.id,
    s.title,
    s.kind,
    ss.starts_at,
    ss.ends_at,
    sp.name,
    coalesce(ss.capacity_override, s.capacity),
    coalesce(b.booked_count, 0)::integer,
    case
      when coalesce(ss.capacity_override, s.capacity) is null then null
      else greatest(
        coalesce(ss.capacity_override, s.capacity) - coalesce(b.booked_count, 0),
        0
      )::integer
    end
  from public.service_sessions ss
  join public.services s on s.id = ss.service_id
  left join public.spaces sp on sp.id = ss.space_id
  left join lateral (
    select count(*) as booked_count
    from public.bookings b
    where b.service_session_id = ss.id
      and b.status <> 'cancelled'
  ) b on true
  where ss.status = 'scheduled'
    and ss.starts_at >= p_from
    and ss.starts_at < p_to
    and s.status = 'published'
    and (p_service_id is null or s.id = p_service_id)
  order by ss.starts_at asc;
end;
$$;

revoke all on function public.portal_session_availability(timestamptz, timestamptz, uuid) from public;
grant execute on function public.portal_session_availability(timestamptz, timestamptz, uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 5. Franjas ocupadas de un espacio
-- ─────────────────────────────────────────────────────────────

create or replace function public.portal_space_busy_slots(
  p_space_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
returns table (
  source text,
  starts_at timestamptz,
  ends_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
  v_status public.space_status;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_to <= p_from then
    raise exception 'invalid_range' using errcode = '23514';
  end if;

  if p_to - p_from > interval '31 days' then
    raise exception 'range_too_large' using errcode = '23514';
  end if;

  select s.status into v_status
  from public.spaces s
  where s.id = p_space_id;

  if v_status is null then
    raise exception 'space_not_found' using errcode = '23503';
  end if;

  if v_status <> 'available' then
    raise exception 'space_not_available' using errcode = '23514';
  end if;

  return query
  select 'service_session'::text, ss.starts_at, ss.ends_at
  from public.service_sessions ss
  where ss.space_id = p_space_id
    and ss.status = 'scheduled'
    and ss.starts_at < p_to
    and ss.ends_at > p_from
  union all
  select 'campaign_activity'::text, ca.starts_at, ca.ends_at
  from public.campaign_activities ca
  where ca.space_id = p_space_id
    and ca.status = 'scheduled'
    and ca.starts_at < p_to
    and ca.ends_at > p_from
  union all
  select 'booking'::text, b.starts_at, b.ends_at
  from public.bookings b
  where b.space_id = p_space_id
    and b.booking_type = 'space'
    and b.status in ('pending', 'confirmed')
    and b.starts_at < p_to
    and b.ends_at > p_from
  order by starts_at asc;
end;
$$;

revoke all on function public.portal_space_busy_slots(uuid, timestamptz, timestamptz) from public;
grant execute on function public.portal_space_busy_slots(uuid, timestamptz, timestamptz) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 6. Resumen corporativo
-- ─────────────────────────────────────────────────────────────

create or replace function public.portal_campaign_summary()
returns table (
  campaign_id uuid,
  campaign_name text,
  campaign_status public.campaign_status,
  campaign_starts_on date,
  campaign_ends_on date,
  campaign_description text,
  activity_id uuid,
  activity_title text,
  activity_status public.activity_status,
  activity_starts_at timestamptz,
  activity_ends_at timestamptz,
  location_name text,
  service_title text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_me
      and p.account_status = 'active'
      and 'corporate_client' = any (p.categories)
  ) then
    return;
  end if;

  return query
  select
    c.id,
    c.name,
    c.status,
    c.starts_on,
    c.ends_on,
    c.description,
    ca.id,
    ca.title,
    ca.status,
    ca.starts_at,
    ca.ends_at,
    coalesce(sp.name, ca.location_text),
    s.title
  from public.corporate_campaigns c
  left join public.campaign_activities ca on ca.campaign_id = c.id
  left join public.spaces sp on sp.id = ca.space_id
  left join public.services s on s.id = ca.service_id
  where c.corporate_profile_id = v_me
  order by c.starts_on desc, ca.starts_at asc;
end;
$$;

revoke all on function public.portal_campaign_summary() from public;
grant execute on function public.portal_campaign_summary() to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 7. Intenciones propias
-- ─────────────────────────────────────────────────────────────

create or replace function public.portal_intents()
returns table (
  intent_id uuid,
  category public.user_category,
  service_title text,
  service_slug text,
  notes text,
  status public.intent_status,
  source public.intent_source,
  assigned_plan_name text,
  reviewed_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_profile_id();
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  return query
  select
    i.id,
    i.category,
    s.title,
    coalesce(s.slug, i.service_slug),
    i.notes,
    i.status,
    i.source,
    pl.name,
    i.reviewed_at,
    i.created_at,
    i.updated_at
  from public.user_intents i
  left join public.services s on s.id = i.service_id
  left join public.user_plans up on up.id = i.assigned_user_plan_id
  left join public.plans pl on pl.id = up.plan_id
  where i.profile_id = v_me
  order by i.created_at desc;
end;
$$;

revoke all on function public.portal_intents() from public;
grant execute on function public.portal_intents() to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 8. Vista de intenciones para administración
-- ─────────────────────────────────────────────────────────────

create or replace view public.v_intent_detail
with (security_invoker = on)
as
select
  i.id,
  i.profile_id,
  btrim(p.first_name || ' ' || p.last_name) as profile_name,
  p.email as profile_email,
  i.category,
  i.service_id,
  s.title as service_title,
  coalesce(s.slug, i.service_slug) as service_slug,
  i.notes,
  i.source,
  i.status,
  i.admin_notes,
  i.assigned_user_plan_id,
  pl.name as assigned_plan_name,
  i.reviewed_by,
  case
    when rb.id is null then null
    else btrim(rb.first_name || ' ' || rb.last_name)
  end as reviewed_by_name,
  i.reviewed_at,
  i.created_at,
  i.updated_at
from public.user_intents i
join public.profiles p on p.id = i.profile_id
left join public.services s on s.id = i.service_id
left join public.user_plans up on up.id = i.assigned_user_plan_id
left join public.plans pl on pl.id = up.plan_id
left join public.profiles rb on rb.id = i.reviewed_by;

grant select on public.v_intent_detail to authenticated;
revoke all on public.v_intent_detail from anon;
```

### 5.6 Orden de ejecución y dependencias

```text
0009 (vistas y RPCs admin)
  │
  ├── 0010: enums + user_intents + app_settings + columnas de bookings
  │
  ├── 0011: helpers private + RLS + grants
  │
  ├── 0012: RPCs de escritura (dependen de helpers y tablas)
  │
  └── 0013: RPCs de lectura + v_intent_detail (dependen de todo lo anterior)
```

Reglas:

- Ninguna migración de 1C modifica una política admin existente.
- `0011` reemplaza solo `profiles_select_own`, que queda cubierta por `profiles_select_portal`.
- `0012` y `0013` no crean políticas; su autoridad es `SECURITY DEFINER` + `auth.uid()` + validaciones explícitas.
- Los grants a `authenticated` no sustituyen RLS: una tabla con `GRANT ALL` y sin política sigue denegando.

---

## 6. Funciones, triggers y reglas de negocio

### 6.1 Helpers de seguridad

| Helper | Firma | Devuelve | Uso |
|---|---|---|---|
| `private.current_profile_id()` | `() → uuid` | Perfil del `auth.uid()` | Ya existe en 1B; base de todos los helpers. |
| `private.has_category()` | `(public.user_category) → boolean` | `true` si el perfil está activo y tiene la categoría | Gating de módulos y validaciones. |
| `private.can_view_profile()` | `(uuid) → boolean` | Yo, mi acudiente o mi pupilo | Política `profiles_select_portal`. |
| `private.can_book_for()` | `(uuid) → boolean` | Existe relación con `can_book=true` y el pupilo no está suspendido | Reservas y cancelaciones de terceros. |
| `private.is_plan_participant()` | `(uuid) → boolean` | Titular, miembro o acudiente de un miembro | Política de `user_plans`. |
| `private.portal_can_view_booking()` | `(uuid) → boolean` | Beneficiario, creador o acudiente con permiso | Política de `bookings`. |
| `private.setting_int()` | `(text, integer) → integer` | Valor entero de `app_settings` con fallback | Cortes y antelaciones. |

**Reglas de los helpers:**

- Todos son `stable`, `security definer` y `set search_path = ''`.
- `revoke all from public`; `grant execute to authenticated`. Nunca a `anon`.
- No aceptan identificadores sin validar: `can_view_profile` y `can_book_for` solo comparan contra el perfil actual.
- `can_view_profile` no debe usarse para decidir escrituras; para eso está `can_book_for`.
- `setting_int` devuelve el fallback si la clave no existe, el valor no es numérico o el JSONB es nulo.

### 6.2 Registro de intención

`user_record_intent` implementa:

1. **Identidad**: exige `auth.uid()` y perfil `active`. Un `suspended` no registra intenciones.
2. **Resolución del servicio**:
   - Con `p_service_id`: debe existir y estar `published`; si no, `service_not_found`.
   - Con `p_service_slug`: si existe y está publicado, se guarda `service_id` y `slug`; si no existe o está en borrador, se guarda solo `service_slug`.
3. **Objetivo mínimo**: al menos `category`, `service_id`, `service_slug` o `notes` no vacío. Si no, `intent_target_required`.
4. **Deduplicación**: misma combinación (`profile_id`, `category`, `service_id`, `service_slug`) con estado `new` y `created_at > now() - 10 minutes`. Si existe, actualiza `notes` (si viene) y devuelve el mismo `id`.
5. **Fuente**: `login`, `portal` o `admin`. El flujo de ingreso usa `login`; el formulario usa `portal`; el admin puede crear una intención manual con `admin`.
6. **No restringe la categoría** a las que ya tiene el usuario: una intención puede ser “quiero ser host partner” o “mi empresa necesita actividades”. La categoría es una aspiración, no un permiso.

**Por qué deduplicar 10 minutos:** evita filas duplicadas cuando el usuario recarga el callback, vuelve a entrar con otro proveedor o hace doble clic en el formulario, sin impedir una nueva solicitud legítima más adelante.

### 6.3 Registro y vinculación de dependientes

`user_register_dependent` implementa:

1. **Solo un `member` activo** puede registrar dependientes. Un `host_partner` o `corporate_client` sin categoría `member` recibe `category_required`.
2. **Datos mínimos**: nombre y apellido; al menos email o documento; tipo y número de documento juntos.
3. **Búsqueda de identidad**:
   - Primero por email (`lower(email)`).
   - Luego por `(document_type, document_number)`.
   - Si ambos encuentran perfiles distintos → `dependent_identity_conflict`.
4. **Perfil existente**:
   - Solo se vincula si `account_status='unclaimed'` y `auth_user_id is null`.
   - Si está activo, suspendido o ya tiene cuenta → `dependent_already_claimed`; nunca se secuestra una cuenta.
   - Se completan campos vacíos de contacto y notas; no se sobrescriben datos existentes.
5. **Perfil nuevo**: `role='user'`, `categories=['member']`, `account_status='unclaimed'`, sin `auth_user_id`.
6. **Relación**: se inserta con `can_book=true` e `is_payer=true`. Si ya existe, es idempotente y devuelve `created=false` / `linked_existing=true` según el caso.
7. **Auto-vínculo**: `dependent_self_link` si el perfil encontrado es el propio acudiente.
8. **Sin desvinculación** desde el portal en 1C: la eliminación o edición de la relación queda al admin.

**Reclamo posterior:** cuando el dependiente reciba un magic link con su correo verificado, `ensure_profile()` lo reclamará automáticamente (misma lógica de 1B) y conservará su `id`, su historial y su relación de acudiente.

### 6.4 Reserva de sesión de servicio

`user_book_service_session` implementa:

1. **Identidad**: perfil activo con categoría `member`.
2. **Sesión**:
   - Debe existir.
   - Servicio `published`.
   - Sesión `scheduled` y `starts_at > now()`.
3. **Beneficiario**:
   - Por defecto, el propio usuario.
   - Si es otro, debe ser un pupilo con `can_book=true`; si no, `not_guardian`.
   - No puede estar suspendido.
4. **Plan**:
   - **Override explícito** (`p_user_plan_member_id`): la membresía debe pertenecer al beneficiario, el plan debe estar activo, vigente, `plans.is_active`, el servicio debe ser `plan_eligible` y el plan debe ser global o del mismo servicio.
   - **Selección automática**: entre las membresías del beneficiario, planes activos y vigentes, servicios elegibles, con saldo disponible; ordena por `expires_on asc`, `starts_on asc`, `created_at asc`.
   - El trigger `validate_plan_quota` es la última palabra: si el saldo se agotó entre la lectura y la escritura, lanza `plan_exhausted`.
5. **Estado y pago**:
   - Con plan → `confirmed` / `covered_by_plan` / `payment_amount_cop = null`.
   - Servicio gratuito (`price_cop = 0`) → `confirmed` / `waived` / `0`. **Nunca consume plan**: si se envía un plan explícito para un servicio gratuito, la RPC responde `plan_not_eligible`.
   - Servicio con precio y sin plan → `pending` / `unpaid` / `price_cop`.
6. **Auditoría**: `created_by = current_profile_id()`.
7. **Aforo y duplicados**: los validan `check_capacity` y los índices únicos parciales de 1B; la RPC no los duplica.
8. **Respuesta**: `booking_id`, `status`, `payment_status`, `payment_amount_cop`, `plan_name`, `plan_sessions_remaining`, `covered_by_plan`.

**Regla de negocio:** un plan grupal es una **bolsa compartida**. El saldo se calcula sobre todas las reservas no canceladas de todos los miembros; no se divide por persona.

### 6.5 Reserva de espacio

`user_book_space` implementa:

1. **Identidad**: perfil activo con categoría `host_partner`.
2. **Espacio**: debe existir y estar `available`; `maintenance` e `inactive` se rechazan.
3. **Tiempo**:
   - `ends_at > starts_at`.
   - Inicio futuro con antelación mínima `space_booking_min_lead_minutes` (60 por defecto).
   - Duración mínima `spaces.min_booking_minutes`.
   - Duración máxima 7 días (coherente con `bookings_space_time_check`).
4. **Importe estimado**:
   - Si hay `price_per_hour_cop`: `ceil(minutos / 60) × precio_hora`.
   - Si no, si hay `price_per_day_cop`: `ceil(minutos / 1440) × precio_día`.
   - Si no hay tarifa: `null`.
5. **Estado**: `pending` / `unpaid`; el admin confirma el pago y puede ajustar el importe.
6. **Conflictos**: `assert_space_free` y la constraint `EXCLUDE` lanzan `space_time_conflict`.
7. **Beneficiario**: el propio `host_partner`; no se reserva “para un tercero” en 1C.

**Por qué `pending`:** reservar una terraza o un salón puede requerir confirmación manual de disponibilidad operativa, limpieza o cobro. El portal no promete la reserva hasta que el admin la confirme.

### 6.6 Cancelación

`user_cancel_booking` implementa:

1. **Autorización**: beneficiario, creador de la reserva o acudiente con `can_book=true`.
2. **Estado**: solo `pending` o `confirmed`; `completed`, `no_show` y `cancelled` no se pueden cancelar.
3. **Corte**:
   - Sesiones y actividades: `booking_cancellation_cutoff_minutes` (1440 por defecto).
   - Espacios: `space_cancellation_cutoff_minutes` (1440 por defecto).
   - Se compara `starts_at - now()` contra el corte; si es menor, `cancellation_window_closed`.
4. **Escritura**:
   - `status='cancelled'`.
   - `cancellation_reason` con el motivo (mínimo 3 caracteres).
   - `cancelled_by_profile_id` y `cancelled_at`.
   - `attendance='pending'` en sesiones/actividades; `not_applicable` en espacios.
5. **Liberación de cupo**: automática, porque `check_capacity` cuenta reservas no canceladas.
6. **Liberación de saldo**: automática, porque `validate_plan_quota` y `v_user_plan_usage` cuentan reservas no canceladas. No se muta `user_plans.sessions_included`.
7. **Dinero**: no hay devolución automática en 1C. Si `payment_status` era `paid` o `partial`, el admin gestiona la devolución offline; la reserva queda cancelada y auditada.
8. **Respuesta**: `booking_id`, `status`, `plan_quota_freed`, `cutoff_minutes`.

**Override administrativo:** el admin conserva `admin_cancel_service_session` y la edición directa de `bookings` desde el panel. El corte solo aplica al autoservicio.

### 6.7 Ajustes operativos

`app_settings` se lee con `private.setting_int`. Claves iniciales:

| Clave | Valor | Uso |
|---|---|---|
| `booking_cancellation_cutoff_minutes` | `1440` | Corte de cancelación de sesiones y actividades. |
| `space_cancellation_cutoff_minutes` | `1440` | Corte de cancelación de espacios. |
| `space_booking_min_lead_minutes` | `60` | Antelación mínima para reservar un espacio. |

**Gestión en 1C:** por SQL. Ejemplo:

```sql
update public.app_settings
   set value = '2880'::jsonb,
       updated_by = (select id from public.profiles where role = 'admin' order by created_at limit 1)
 where key = 'booking_cancellation_cutoff_minutes';
```

La UI de ajustes queda para 1D. Cualquier cambio debe registrarse en el runbook operativo.

### 6.8 Interacción con triggers existentes

| Trigger | Efecto en el portal |
|---|---|
| `validate_booking_target` | Normaliza `attendance` y valida sesión/actividad/espacio y membresía de plan. |
| `check_capacity` | Rechaza `capacity_exceeded`; cuenta reservas no canceladas. |
| `validate_plan_quota` | Rechaza `plan_exhausted` y `plan_not_active`; bloquea el plan durante la escritura. |
| `validate_booking_status_transition` | Permite `pending → cancelled` y `confirmed → cancelled`. |
| `assert_space_free` | Rechaza solapes entre sesiones, actividades y reservas. |
| `enforce_plan_scope` | Impide superar `max_members` al asignar planes (admin). |
| `set_updated_at` | Actualiza `updated_at` en `user_intents` y `app_settings`. |

**No se crean triggers nuevos sobre `bookings`.** La lógica de negocio del portal vive en las RPCs y en los triggers de 1B; duplicarla en triggers adicionales haría que el admin y el usuario tuvieran reglas distintas.

---

## 7. Row Level Security

### 7.1 Principios

1. **Deny by default**: toda tabla nueva nace con RLS activa y sin políticas para `anon`.
2. **Admin conserva `ALL`**: las políticas de 1B no se tocan.
3. **Usuario lee lo suyo**: el portal no necesita `SELECT` global sobre `bookings`, `profiles` ni `user_plans`.
4. **Usuario escribe por RPC**: no hay políticas de `INSERT/UPDATE/DELETE` para `role='user'` en las tablas sensibles.
5. **Las RPCs `SECURITY DEFINER` no son una puerta abierta**: filtran explícitamente por `auth.uid()` y devuelven solo columnas necesarias.
6. **Sin recursión**: `profiles` y `guardian_relations` se resuelven con helpers `SECURITY DEFINER` que consultan las tablas sin volver a pasar por sus políticas.

### 7.2 Políticas nuevas, una por una

| Política | Tabla | Comando | Expresión |
|---|---|---|---|
| `profiles_select_portal` | `profiles` | `SELECT` | `private.can_view_profile(id)` |
| `guardian_relations_select_portal` | `guardian_relations` | `SELECT` | `guardian_id = current_profile_id()` o `member_id = current_profile_id()` |
| `spaces_select_available` | `spaces` | `SELECT` | `status = 'available'` |
| `services_select_published` | `services` | `SELECT` | `status = 'published'` |
| `service_sessions_select_bookable` | `service_sessions` | `SELECT` | `scheduled`, futura y servicio publicado |
| `user_plans_select_portal` | `user_plans` | `SELECT` | `private.is_plan_participant(id)` |
| `user_plan_members_select_portal` | `user_plan_members` | `SELECT` | Mi membresía, la de mis pupilos o las de un plan que titulo |
| `corporate_campaigns_select_own` | `corporate_campaigns` | `SELECT` | `corporate_profile_id = current_profile_id()` |
| `campaign_activities_select_own` | `campaign_activities` | `SELECT` | Campaña propia |
| `bookings_select_portal` | `bookings` | `SELECT` | `private.portal_can_view_booking(id)` |
| `user_intents_select_own` | `user_intents` | `SELECT` | `profile_id = current_profile_id()` |
| `user_intents_admin_all` | `user_intents` | `ALL` | `private.is_admin()` |
| `app_settings_admin_all` | `app_settings` | `ALL` | `private.is_admin()` |

### 7.3 Grants

```sql
-- Nuevas tablas
revoke all on public.user_intents, public.app_settings from anon;
grant select, insert, update, delete on public.user_intents to authenticated;
grant select, insert, update, delete on public.app_settings to authenticated;

-- Funciones
revoke all on function public.user_record_intent(...) from public;
grant execute on function public.user_record_intent(...) to authenticated;

-- Vistas
grant select on public.v_intent_detail to authenticated;
revoke all on public.v_intent_detail from anon;
```

**Regla:** `GRANT` no es autorización. `user_intents` tiene `GRANT INSERT` para que el admin pueda crear intenciones desde el panel, pero un `user` no tiene política de `INSERT`, así que su escritura directa falla. La RPC es `SECURITY DEFINER` y no depende del `GRANT` del invocador.

### 7.4 Pruebas de recursión y rendimiento

- `EXPLAIN (ANALYZE, BUFFERS)` sobre `select * from public.profiles` como usuario debe mostrar un `Index Scan` por `auth_user_id` y no un `Seq Scan` con subconsultas repetidas.
- `private.current_profile_id()` se evalúa una vez por consulta en la mayoría de planes; si el planner lo repite, se materializa en la RPC.
- Las políticas de `bookings` usan un helper `stable`; no se permite una subconsulta directa a `guardian_relations` en la política para evitar el coste por fila.
- `user_plan_members_select_portal` es la política más costosa: se prueba con 50 miembros y 1.000 reservas; el objetivo es < 20 ms en PGlite y < 50 ms en Supabase.

### 7.5 Matriz de acceso resumida

| Escenario | Resultado esperado |
|---|---|
| `anon` consulta `services` | `permission denied` |
| `anon` ejecuta `portal_bookings` | `permission denied` |
| `member` consulta servicios | Solo `published` |
| `member` consulta espacios | Solo `available` |
| `member` consulta sesiones | Solo futuras `scheduled` de servicios publicados |
| `member` consulta su perfil | 1 fila |
| `member` consulta perfil ajeno | 0 filas |
| `member` consulta reserva ajena | 0 filas |
| `guardian` con `can_book` consulta reserva del pupilo | 1 fila |
| `guardian` sin `can_book` consulta reserva del pupilo | 0 filas |
| `member` intenta `insert` directo en `bookings` | `new row violates row-level security policy` |
| `member` intenta `update` directo en `bookings` | 0 filas / política denegada |
| `corporate_client` consulta campaña ajena | 0 filas |
| `corporate_client` consulta su campaña | 1 fila |
| `admin` consulta todo | Todas las filas |
| `admin` ejecuta RPCs del portal | Permitido; las RPCs no distinguen rol, pero las validaciones de categoría pueden rechazarlo |

---

## 8. Vistas de apoyo

### 8.1 `v_intent_detail`

Vista `security_invoker` para administración:

- Une `user_intents` con `profiles`, `services`, `user_plans` y `plans`.
- Expone `profile_name`, `profile_email`, `service_title`, `service_slug`, `admin_notes`, `assigned_plan_name`, `reviewed_by_name`, `reviewed_at`.
- El admin la usa en `/admin/solicitudes` y en `GET /api/admin/intents`.
- Un usuario con `SELECT` propio también podría consultarla, pero vería solo su intención y los joins filtrados por RLS (servicio archivado → `service_title` nulo). Por eso el portal usa `portal_intents()`, que es `SECURITY DEFINER` y conserva el título.

**Corrección aplicada en la migración final:**

```sql
create or replace view public.v_intent_detail
with (security_invoker = on)
as
select
  i.id,
  i.profile_id,
  btrim(p.first_name || ' ' || p.last_name) as profile_name,
  p.email as profile_email,
  i.category,
  i.service_id,
  s.title as service_title,
  coalesce(s.slug, i.service_slug) as service_slug,
  i.notes,
  i.source,
  i.status,
  i.admin_notes,
  i.assigned_user_plan_id,
  pl.name as assigned_plan_name,
  i.reviewed_by,
  case
    when rb.id is null then null
    else btrim(rb.first_name || ' ' || rb.last_name)
  end as reviewed_by_name,
  i.reviewed_at,
  i.created_at,
  i.updated_at
from public.user_intents i
join public.profiles p on p.id = i.profile_id
left join public.services s on s.id = i.service_id
left join public.user_plans up on up.id = i.assigned_user_plan_id
left join public.plans pl on pl.id = up.plan_id
left join public.profiles rb on rb.id = i.reviewed_by;
```

### 8.2 Por qué no se reutilizan las vistas de 1B

| Vista | Problema para el portal | Solución |
|---|---|---|
| `v_booking_detail` | `security_invoker`; un servicio archivado o una sesión pasada pueden quedar fuera por RLS de `services`. | `portal_bookings()` lee enriquecido con autorización explícita. |
| `v_user_plan_usage` | `security_invoker`; un miembro no titular no ve las reservas de los demás y el saldo sale inflado. | `portal_plan_summary()` cuenta todas las reservas del plan. |
| `v_agenda` | Expone toda la agenda a quien tenga `SELECT`; no es una vista de usuario. | El portal usa `portal_session_availability()` y `portal_space_busy_slots()` con datos mínimos. |

### 8.3 Vistas que no se crean en 1C

- `v_portal_booking`: se evita porque una vista `security_invoker` no resuelve el problema de archivos y una `security_definer` sería una RPC disfrazada. Mejor una RPC explícita.
- `v_portal_plan`: mismo argumento; el agregado grupal requiere contar filas no visibles por RLS.
- `v_portal_catalog`: el catálogo se resuelve con RLS directa sobre `services`, `spaces` y `service_sessions`.

---

## 9. RPCs de lectura

### 9.1 `portal_bookings(p_scope, p_limit, p_offset)`

**Propósito:** próximas reservas e historial enriquecido, incluyendo servicios/espacios archivados y sesiones pasadas.

| Parámetro | Tipo | Default | Reglas |
|---|---|---|---|
| `p_scope` | `text` | `'upcoming'` | `upcoming`, `history`, `space`, `all`. |
| `p_limit` | `integer` | `20` | Se acota a `1..50`. |
| `p_offset` | `integer` | `0` | `>= 0`. |

**Salida:** `booking_id`, `booking_type`, `status`, `attendance`, `payment_status`, `payment_amount_cop`, `beneficiary_profile_id`, `beneficiary_name`, `is_beneficiary`, `created_by_name`, `service_title`, `session_starts_at`, `session_ends_at`, `activity_title`, `activity_starts_at`, `activity_ends_at`, `space_name`, `starts_at`, `ends_at`, `plan_name`, `cancellation_reason`, `cancelled_at`, `created_at`.

**Reglas de filtrado:**

- `upcoming`: `status in ('pending','confirmed')` y `starts_at >= now()`.
- `history`: `status in ('completed','no_show','cancelled')` o `starts_at < now()`.
- `space`: `booking_type='space'` (incluye historial y próximas).
- `all`: sin filtro adicional.
- Autorización por fila: beneficiario, creador o acudiente con `can_book`.
- Orden: próximas ascendente; historial y espacio descendente.

**Ejemplo de respuesta JSON (endpoint):**

```json
{
  "ok": true,
  "data": {
    "items": [
      {
        "bookingId": "7f1c...",
        "bookingType": "service_session",
        "status": "confirmed",
        "attendance": "pending",
        "paymentStatus": "covered_by_plan",
        "paymentAmountCop": null,
        "beneficiaryProfileId": "a2b3...",
        "beneficiaryName": "Luis Member",
        "isBeneficiary": true,
        "createdByName": "Luis Member",
        "serviceTitle": "Meditación guiada",
        "sessionStartsAt": "2026-12-15T13:00:00+00:00",
        "sessionEndsAt": "2026-12-15T14:00:00+00:00",
        "activityTitle": null,
        "activityStartsAt": null,
        "activityEndsAt": null,
        "spaceName": "Sala Lua",
        "startsAt": "2026-12-15T13:00:00+00:00",
        "endsAt": "2026-12-15T14:00:00+00:00",
        "planName": "Plan Vital 8",
        "cancellationReason": null,
        "cancelledAt": null,
        "createdAt": "2026-12-01T15:20:00+00:00"
      }
    ],
    "limit": 20,
    "offset": 0
  }
}
```

### 9.2 `portal_plan_summary()`

**Propósito:** resumen de planes donde el usuario es titular, miembro o acudiente de un miembro.

**Salida:** `user_plan_id`, `plan_name`, `scope`, `holder_name`, `is_holder`, `sessions_included`, `sessions_used`, `sessions_remaining`, `starts_on`, `expires_on`, `plan_status`, `effective_status`, `members_count`.

**Reglas:**

- `sessions_used` cuenta **todas** las reservas no canceladas de **todos** los miembros del plan.
- `effective_status`: `cancelled`, `expired`, `exhausted` o `active`.
- `holder_name` solo se muestra si el titular es visible por relación de acudiente; si no, `'Titular del plan'`.
- `members_count` es el número de filas de `user_plan_members`; la UI muestra “Tú + N personas” (N = `members_count - 1`).
- No se devuelven IDs ni nombres de otros miembros.

**Ejemplo:**

```json
{
  "userPlanId": "c1d2...",
  "planName": "Plan Familia 12",
  "scope": "group",
  "holderName": "Titular del plan",
  "isHolder": false,
  "sessionsIncluded": 12,
  "sessionsUsed": 5,
  "sessionsRemaining": 7,
  "startsOn": "2026-11-01",
  "expiresOn": "2027-01-30",
  "planStatus": "active",
  "effectiveStatus": "active",
  "membersCount": 4
}
```

### 9.3 `portal_plan_options(p_beneficiary_profile_id, p_service_id)`

**Propósito:** opciones de plan para el selector opcional del `BookingDialog`.

**Salida:** `user_plan_member_id`, `user_plan_id`, `plan_name`, `scope`, `sessions_included`, `sessions_used`, `sessions_remaining`, `expires_on`.

**Reglas:**

- Beneficiario por defecto: el usuario actual.
- Si es un tercero, exige `can_book_for`.
- Solo planes activos, vigentes, `plans.is_active`, con saldo y compatibles con el servicio (`plans.service_id is null` o igual a `p_service_id`).
- Orden: vence antes, luego inicio más antiguo.

### 9.4 `portal_session_availability(p_from, p_to, p_service_id)`

**Propósito:** explorador de experiencias con cupos.

**Salida:** `service_session_id`, `service_id`, `service_title`, `service_kind`, `starts_at`, `ends_at`, `space_name`, `capacity`, `booked_count`, `remaining`.

**Reglas:**

- Rango máximo 90 días; `p_to > p_from`.
- Solo `services.status='published'`, `service_sessions.status='scheduled'` y `starts_at` en el rango.
- `capacity = coalesce(capacity_override, services.capacity)`.
- `booked_count` cuenta reservas no canceladas de todos los usuarios.
- `remaining = capacity - booked_count`; si `capacity` es `null`, `remaining` es `null` y la UI muestra “Cupo disponible” sin número.
- No devuelve nombres ni IDs de otros asistentes.

### 9.5 `portal_space_busy_slots(p_space_id, p_from, p_to)`

**Propósito:** rejilla de disponibilidad de un espacio.

**Salida:** `source` (`service_session`, `campaign_activity`, `booking`), `starts_at`, `ends_at`.

**Reglas:**

- Rango máximo 31 días.
- Espacio debe existir y estar `available`.
- Incluye sesiones `scheduled`, actividades `scheduled` y reservas de espacio `pending`/`confirmed`.
- Solape semabierto: `starts_at < p_to AND ends_at > p_from`.
- **No devuelve IDs ni datos personales**; la UI solo muestra “Ocupado”.

### 9.6 `portal_campaign_summary()`

**Propósito:** lectura corporativa.

**Salida:** `campaign_id`, `campaign_name`, `campaign_status`, `campaign_starts_on`, `campaign_ends_on`, `campaign_description`, `activity_id`, `activity_title`, `activity_status`, `activity_starts_at`, `activity_ends_at`, `location_name`, `service_title`.

**Reglas:**

- Solo si el perfil tiene `corporate_client` activo; si no, devuelve 0 filas.
- Solo campañas con `corporate_profile_id = current_profile_id()`.
- Incluye campañas y actividades pasadas.
- `location_name = coalesce(spaces.name, campaign_activities.location_text)`.
- No devuelve asistentes, reservas ni datos de otras empresas.

### 9.7 `portal_intents()`

**Propósito:** listar las solicitudes propias con servicio enriquecido.

**Salida:** `intent_id`, `category`, `service_title`, `service_slug`, `notes`, `status`, `source`, `assigned_plan_name`, `reviewed_at`, `created_at`, `updated_at`.

**Reglas:**

- Solo `profile_id = current_profile_id()`.
- `service_title` se conserva aunque el servicio esté archivado.
- No expone `admin_notes` ni `reviewed_by`.
- Orden descendente por `created_at`.

---

## 10. RPCs de escritura: contratos y errores

### 10.1 `user_record_intent`

| Aspecto | Contrato |
|---|---|
| Entrada | `p_category`, `p_service_id`, `p_service_slug`, `p_notes`, `p_source` |
| Salida | `uuid` de la intención |
| Efecto | Inserta o actualiza una intención `new` |
| Idempotencia | Dedupe de 10 minutos por combinación |
| Errores | `not_authenticated`, `profile_not_active`, `service_not_found`, `intent_target_required`, `notes_too_long` |

### 10.2 `user_register_dependent`

| Aspecto | Contrato |
|---|---|
| Entrada | Nombre, apellido, relación, email, teléfono, tipo/número de documento, fecha de nacimiento, notas |
| Salida | `jsonb { profile_id, relation_id, created, linked_existing }` |
| Efecto | Crea un `unclaimed` o vincula uno existente; inserta relación con `can_book/is_payer` |
| Idempotencia | Relación única `(guardian_id, member_id)` |
| Errores | `category_required`, `dependent_name_required`, `dependent_contact_required`, `dependent_document_pair_required`, `dependent_identity_conflict`, `dependent_already_claimed`, `dependent_self_link` |

### 10.3 `user_book_service_session`

| Aspecto | Contrato |
|---|---|
| Entrada | `p_service_session_id`, `p_beneficiary_profile_id`, `p_user_plan_member_id` |
| Salida | `jsonb { booking_id, status, payment_status, payment_amount_cop, plan_name, plan_sessions_remaining, covered_by_plan }` |
| Efecto | Inserta una reserva `service_session` |
| Errores | `category_required`, `session_not_found`, `service_not_published`, `session_not_bookable`, `not_guardian`, `beneficiary_not_found`, `plan_member_not_found`, `plan_member_mismatch`, `plan_not_eligible`, `capacity_exceeded`, `plan_exhausted`, `conflict` por índice único |

### 10.4 `user_book_space`

| Aspecto | Contrato |
|---|---|
| Entrada | `p_space_id`, `p_starts_at`, `p_ends_at`, `p_notes` |
| Salida | `jsonb { booking_id, status, payment_status, payment_amount_cop }` |
| Efecto | Inserta una reserva `space` en `pending` con importe estimado |
| Errores | `category_required`, `space_not_found`, `space_not_available`, `space_time_invalid`, `space_lead_time`, `space_min_duration`, `space_max_duration`, `space_time_conflict` |

### 10.5 `user_cancel_booking`

| Aspecto | Contrato |
|---|---|
| Entrada | `p_booking_id`, `p_reason` |
| Salida | `jsonb { booking_id, status, plan_quota_freed, cutoff_minutes }` |
| Efecto | Cancela, audita y libera cupo/saldo |
| Errores | `booking_not_found`, `forbidden`, `booking_not_cancellable`, `cancellation_reason_required`, `cancellation_window_closed` |

### 10.6 `admin_review_intent`

| Aspecto | Contrato |
|---|---|
| Entrada | `p_intent_id`, `p_status`, `p_admin_notes`, `p_assigned_user_plan_id` |
| Salida | `uuid` de la intención |
| Efecto | Actualiza estado, notas, plan asignado y auditoría de revisión |
| Autorización | `private.is_admin()` |
| Errores | `forbidden`, `intent_not_found`, `plan_not_found` |

### 10.7 Mapa de errores SQL → contrato HTTP

| Token / SQLSTATE | Código HTTP | Código de contrato | Mensaje en español |
|---|---|---|---|
| `not_authenticated` / `28000` | 401 | `unauthorized` | “Inicia sesión para continuar” |
| `profile_not_active` / `42501` | 403 | `forbidden` | “Tu cuenta no está activa” |
| `category_required` / `42501` | 403 | `forbidden` | “Este módulo no está disponible para tu perfil” |
| `not_guardian` / `42501` | 403 | `forbidden` | “No tienes permiso para actuar por este beneficiario” |
| `forbidden` / `42501` | 403 | `forbidden` | “No tienes permiso para esta acción” |
| `*_not_found` / `23503` | 404 | `not_found` | “No encontramos el recurso solicitado” |
| `dependent_already_claimed` / `23505` | 409 | `conflict` | “Ese familiar ya tiene una cuenta activa” |
| `dependent_identity_conflict` / `23505` | 409 | `conflict` | “El correo y el documento pertenecen a perfiles distintos” |
| `session_not_bookable` / `23514` | 409 | `conflict` | “Esta sesión ya no está disponible” |
| `space_not_available` / `23514` | 409 | `conflict` | “Este espacio no está disponible” |
| `cancellation_window_closed` / `23514` | 409 | `conflict` | “Ya pasó el plazo para cancelar; escríbenos” |
| `booking_not_cancellable` / `23514` | 409 | `conflict` | “Esta reserva ya no se puede cancelar” |
| `capacity_exceeded` / `23514` | 409 | `capacity_exceeded` | “Se agotaron los cupos de esta sesión” |
| `plan_exhausted` / `23514` | 409 | `plan_exhausted` | “El plan no tiene sesiones disponibles” |
| `space_time_conflict` / `23P01` | 409 | `space_time_conflict` | “Ese horario ya está ocupado” |
| `plan_not_eligible` / `23514` | 400 | `validation_error` | “El plan seleccionado no aplica a este servicio” |
| `*_required`, `*_invalid`, `*_too_long` / `23514` | 400 | `validation_error` | Mensaje específico por campo |
| `23505` genérico | 409 | `conflict` | “Ya existe un registro con esos datos” |
| Cualquier otro | 500 | `internal_error` | “Error interno del servidor” |

**Implementación:** `mapPortalError(error: PostgrestError): ApiHttpError` vive en **`src/lib/portal.ts`** (decisión 1C.3: wrapper, mappers y errores del portal en un solo archivo; no hay `src/lib/portal-errors.ts`). El orden es: buscar el token en `error.message`; si no, mapear por `error.code`; si no, `internal_error`. Los detalles solo van al log del servidor.

---

## 11. Autenticación, intención y enrutamiento

### 11.1 `/acceso` con parámetros

La landing enlaza con:

```text
/acceso?intent=member&service=meditacion
/acceso?intent=host_partner
/acceso?intent=corporate_client&service=programa-empresas
```

Reglas:

- `intent` ∈ `member | host_partner | corporate_client`. Un valor inválido se ignora.
- `service` cumple `^[a-z0-9]+(-[a-z0-9]+)*$`, máximo 80. Un valor inválido se ignora.
- La página muestra un banner contextual:
  - `member` + servicio: “Quieres agendar «Meditación guiada»”.
  - `host_partner`: “Quieres reservar un espacio para tu práctica”.
  - `corporate_client`: “Quieres actividades para tu empresa”.
- **Título del servicio (decisión 1C.2):** el visitante de `/acceso` es `anon` y la
  matriz §7.5 prohíbe leer `services` sin sesión, así que **no hay lookup del
  título en la base**: el banner humaniza el slug (`meditacion-guiada` →
  «Meditacion guiada»). Sin `service`, `member` usa copy genérico (“Quieres
  agendar experiencias de VitalOcio”).
- El banner tiene un botón “Quitar” que oculta el contexto en la página (sin borrar la URL; es una mejora progresiva con un `<details>` o un formulario GET). No crea la intención todavía.
- La página construye un `next` interno:

```ts
const next = buildPortalNext({ intent, service, path: '/mi-espacio' });
// → '/mi-espacio?intent=member&service=meditacion'
```

```ts
// src/lib/urls.ts
export function buildPortalNext({
  intent,
  service,
  path = '/mi-espacio',
}: {
  intent?: string | null;
  service?: string | null;
  path?: '/mi-espacio' | '/mi-espacio/solicitudes';
}): string {
  const params = new URLSearchParams();
  if (intent) params.set('intent', intent);
  if (service) params.set('service', service);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}
```

- Ese `next` viaja como campo oculto del formulario OTP y como query en los enlaces OAuth.

### 11.2 `sanitizeNext` ampliado

`src/lib/urls.ts` pasa de aceptar solo `/admin` a aceptar `/admin` y `/mi-espacio`:

```ts
const ALLOWED_PREFIXES = ['/admin', '/mi-espacio'] as const;

function isAllowedPath(raw: string): boolean {
  return ALLOWED_PREFIXES.some(
    (prefix) =>
      raw === prefix ||
      raw.startsWith(`${prefix}/`) ||
      raw.startsWith(`${prefix}?`) ||
      raw.startsWith(`${prefix}#`),
  );
}

export function sanitizeNext(raw: string | null | undefined): string {
  if (!raw) return LOGIN_PATH;
  if (!isAllowedPath(raw)) return LOGIN_PATH;
  if (raw.includes('\\') || raw.includes(':') || raw.includes('//') || raw.includes('..')) {
    return LOGIN_PATH;
  }
  if (hasControlChars(raw)) return LOGIN_PATH;
  return raw;
}
```

**Casos de prueba:**

| Entrada | Salida |
|---|---|
| `/mi-espacio` | `/mi-espacio` |
| `/mi-espacio/salud?intent=member` | Igual |
| `/admin/usuarios` | Igual (luego el rol decide) |
| `//evil.com` | `/acceso` |
| `/mi-espacio//evil.com` | `/acceso` |
| `https://evil.com` | `/acceso` |
| `/mi-espacio/../admin` | `/acceso` |
| `javascript:alert(1)` | `/acceso` |

### 11.3 Propagación de la intención y del `next`

**OTP:**

1. `POST /api/auth/otp` recibe `{ email, next? }`.
2. Sanea `next` con `sanitizeNext`; si es inválido, usa `/mi-espacio`.
3. Construye `emailRedirectTo = `${APP_URL}/auth/callback?next=${encodeURIComponent(next)}``.
4. `POST /api/auth/verify` recibe `{ email, token, next? }`; tras `ensure_profile()` registra la intención y decide el destino.

**OAuth:**

1. `GET /api/auth/oauth/[provider]?next=...` sanea `next`.
2. `redirectTo = `${APP_URL}/auth/callback?next=${encodeURIComponent(next)}``.
3. El callback lee `next`, intercambia el código y registra la intención.

**Magic link:** el callback es el mismo; no hay una ruta adicional.

**Registro de la intención:**

```ts
// src/lib/portal-intents.ts
export type LoginIntent = {
  intent: UserCategory | null;
  service: string | null;
};

export function parseLoginIntent(next: string | null): LoginIntent | null {
  if (!next) return null;
  const url = new URL(next, 'https://placeholder.local');
  const intentRaw = url.searchParams.get('intent');
  const serviceRaw = url.searchParams.get('service');
  const intent = userCategorySchema.safeParse(intentRaw);
  const service = slugSchema.safeParse(serviceRaw);
  if (!intent.success && !service.success) return null;
  return {
    intent: intent.success ? intent.data : null,
    service: service.success ? service.data : null,
  };
}

export async function recordLoginIntent(
  supabase: SupabaseServerClient,
  next: string | null,
): Promise<void> {
  const parsed = parseLoginIntent(next);
  if (!parsed) return;
  const { error } = await supabase.rpc('user_record_intent', {
    p_category: parsed.intent,
    p_service_slug: parsed.service,
    p_notes: null,
    p_source: 'login',
  });
  if (error) console.warn('[portal-intents]', error.message);
}
```

**Regla de oro:** un fallo al registrar la intención **nunca** bloquea el inicio de sesión. Se registra en logs y la persona entra igual.

### 11.4 Destino después del login

```ts
function resolveLanding(profile: SessionProfile, next: string | null): string {
  if (profile.role === 'admin' && profile.account_status === 'active') {
    return '/admin';
  }
  if (profile.role === 'user' && profile.account_status === 'active') {
    return next && sanitizeNext(next).startsWith('/mi-espacio')
      ? sanitizeNext(next)
      : '/mi-espacio';
  }
  return '/acceso?error=suspended';
}
```

| Perfil | `next` | Destino |
|---|---|---|
| Admin activo | Cualquiera | `/admin` |
| User activo | `/mi-espacio/salud` | `/mi-espacio/salud` |
| User activo | `/admin` | `/mi-espacio` |
| User activo | Inválido | `/mi-espacio` |
| Suspendido | Cualquiera | `/acceso?error=suspended` |
| Sin perfil | Cualquiera | `/acceso?error=profile` |

### 11.5 `/acceso` como página de estado

La página deja de ser exclusiva de admin y pasa a tener cinco estados:

1. **Sin sesión:** formulario OTP + OAuth + banner de intención.
2. **Admin activo:** redirección inmediata a `/admin`.
3. **User activo:** redirección inmediata a `/mi-espacio` o al `next` válido.
4. **Suspendido:** mensaje “Tu cuenta está suspendida. Escríbenos para revisarla” + cerrar sesión.
5. **Error de callback/OAuth:** mensaje con reintento.

Copy base:

- Título: “Entra a tu espacio VitalOcio”.
- Subtítulo: “Agenda, revisa tus reservas y solicita un plan a la medida.”
- Botón: “Enviar código”.
- OAuth: “Continuar con Google” / “Continuar con Microsoft”.

**No se muestra** “Panel de administración” a un usuario normal. El título y el copy cambian según el contexto (`intent`).

### 11.6 `SessionProfile` y cookie `vc_profile` v2

```ts
export type SessionProfile = Pick<
  Database['public']['Tables']['profiles']['Row'],
  | 'id'
  | 'role'
  | 'categories'
  | 'account_status'
  | 'first_name'
  | 'last_name'
  | 'email'
>;
```

Cambios:

- `COOKIE_VERSION = 2`.
- `isSessionProfile()` valida:
  - `categories` es un array.
  - Cada valor pertenece a `member | host_partner | corporate_client`.
  - No hay duplicados.
  - Longitud `0..3`.
  - Un `admin` puede tener `categories=[]`; un `user` debe tener al menos una.
- `toSessionProfile()` copia `categories`.
- Las cookies v1 se descartan; la primera navegación hace un único `ensure_profile()` y escribe v2.
- `AdminLayout` no cambia: no usa `categories`.

**Sin round-trips extra:** `ensure_profile()` ya devuelve la fila completa de `profiles`, incluidas `categories`.

### 11.7 Middleware

```ts
const PRIVATE_PREFIXES = [
  '/admin',
  '/api/admin',
  '/api/auth',
  '/api/portal',
  '/auth/',
];

const isPrivate = (pathname: string): boolean =>
  pathname === '/acceso' ||
  pathname === '/403' ||
  pathname.startsWith('/mi-espacio') ||
  PRIVATE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
```

Guardia nueva:

```ts
if (context.url.pathname.startsWith('/mi-espacio')) {
  if (!user) {
    const nextPath = encodeURIComponent(
      context.url.pathname + context.url.search,
    );
    return protect(context.redirect(`/acceso?next=${nextPath}`));
  }

  const profile = context.locals.profile;

  if (!profile) {
    return protect(context.redirect('/acceso?error=profile'));
  }

  if (profile.role === 'admin') {
    return protect(context.redirect('/admin'));
  }

  if (profile.role !== 'user' || profile.account_status !== 'active') {
    return protect(context.redirect('/acceso?error=suspended'));
  }
}
```

Reglas:

- `/api/portal/*` **no redirige**: el middleware crea el cliente y carga el perfil, pero `portalRoute()` responde `401`/`403` JSON.
- `/mi-espacio/*` **sí redirige**: es una navegación, no una API.
- La categoría no se valida en el middleware: un `member` puede entrar a `/mi-espacio` y ver “Inicio” y “Solicitudes”, pero `/mi-espacio/espacios` redirige a `/mi-espacio?aviso=modulo` si no tiene `host_partner`.
- Las cabeceras `Cache-Control: private, no-store`, `X-Frame-Options: DENY`, `Referrer-Policy` y `Permissions-Policy` se mantienen.

### 11.8 `portalRoute()`

```ts
// src/lib/portal.ts
export async function requirePortalUser(
  context: APIContext,
  category?: UserCategory,
): Promise<{ user: User; profile: SessionProfile }> {
  const {
    data: { user },
  } = await context.locals.supabase.auth.getUser();

  if (!user) {
    throw new ApiHttpError('unauthorized', 'Inicia sesión para continuar');
  }

  const profile =
    context.locals.profile ??
    (await loadSessionProfile(context, user.id));

  if (!profile) {
    throw new ApiHttpError('forbidden', 'No encontramos tu perfil');
  }

  if (profile.role !== 'user' || profile.account_status !== 'active') {
    throw new ApiHttpError('forbidden', 'Tu cuenta no está activa');
  }

  if (category && !profile.categories.includes(category)) {
    throw new ApiHttpError(
      'forbidden',
      'Este módulo no está disponible para tu perfil',
    );
  }

  return { user, profile };
}

export function portalRoute(
  handler: (context: APIContext) => Response | Promise<Response>,
  options: { mutation?: boolean; category?: UserCategory } = {},
): APIRoute {
  return apiRoute(async (context) => {
    await requirePortalUser(context, options.category);
    if (options.mutation) assertSameOrigin(context.request);
    return handler(context);
  });
}
```

**Uso:**

```ts
export const POST: APIRoute = portalRoute(
  async (context) => {
    const input = portalServiceBookingSchema.parse(await readJson(context.request));
    const { data, error } = await context.locals.supabase.rpc(
      'user_book_service_session',
      {
        p_service_session_id: input.serviceSessionId,
        p_beneficiary_profile_id: input.beneficiaryProfileId ?? null,
        p_user_plan_member_id: input.userPlanMemberId ?? null,
      },
    );
    if (error) throw mapPortalError(error);
    return apiSuccess(data);
  },
  { mutation: true, category: 'member' },
);
```

---

## 12. Portal `/mi-espacio`

### 12.1 Rutas

| Ruta | Categoría | Render | Islas | Notas |
|---|---|---|---|---|
| `/mi-espacio` | todas | SSR | Ninguna | Inicio y accesos. |
| `/mi-espacio/salud` | `member` | SSR | `BookingDialog`, `DependentDialog`, `CancelDialog` | Próximas, historial, familia y planes. |
| `/mi-espacio/espacios` | `host_partner` | SSR | `SpaceBookingDialog`, `CancelDialog` | Rejilla de disponibilidad. |
| `/mi-espacio/empresa` | `corporate_client` | SSR | Ninguna | Campañas y actividades. |
| `/mi-espacio/solicitudes` | todas | SSR + Vue | `IntentForm` | Formulario y lista. |
| `/admin/solicitudes` | admin | SSR + Vue | `IntentsManager` | Bandeja de intenciones. |

Todas las páginas del portal:

```astro
---
export const prerender = false;
---
```

**No se crea `/mi-cuenta` en 1C.** El cierre de sesión vive en la topbar; la edición de contacto queda para una fase posterior.

### 12.2 `PortalLayout.astro`

Estructura:

```text
<html lang="es-CO">
  <head>
    ThemeBoot (#vc-theme-boot, primer elemento)
    meta, title, description, robots noindex, canonical APP_URL
    fuentes Lora + Plus Jakarta Sans
    global.css + forms.css
  </head>
  <body>
    <a class="skip-link" href="#contenido">Saltar al contenido</a>
    <header class="portal-topbar">
      BrandLogo · "Mi espacio" · ThemeToggle · Menú móvil · nombre · cerrar sesión
    </header>
    <div class="portal-shell">
      <nav class="portal-nav" aria-label="Módulos de mi espacio">
        Inicio
        [Mi salud y familia]      (si member)
        [Espacios y coworking]    (si host_partner)
        [Portal corporativo]      (si corporate_client)
        Solicitudes y planes
      </nav>
      <main id="contenido" tabindex="-1">
        <slot />
      </main>
    </div>
    <footer class="portal-footer">VitalOcio · Ocio creativo para la vitalidad</footer>
  </body>
</html>
```

Reglas de diseño:

- **Shell propio**, no reutiliza el header/footer de la landing ni el sidebar de `/admin`.
- `noindex, nofollow`; canonical `${APP_URL}${pathname}`.
- Topbar con `BrandLogo` y cierre de sesión (`POST /api/auth/signout`, igual que el panel).
- Navegación lateral generada desde `profile.categories`:
  - Siempre: “Inicio” (`/mi-espacio`) y “Solicitudes y planes” (`/mi-espacio/solicitudes`).
  - `member` → “Mi salud y familia” (`/mi-espacio/salud`).
  - `host_partner` → “Espacios y coworking” (`/mi-espacio/espacios`).
  - `corporate_client` → “Portal corporativo” (`/mi-espacio/empresa`).
- Si hay más de una categoría, se muestran todos los módulos; no hay dropdown con JS. Es una lista de enlaces con `aria-current="page"`.
- Móvil: `<details><summary>Módulos</summary>…</details>` nativo, igual que `AdminLayout`.
- Tema: `ThemeBoot` primero en `<head>`, `forms.css` compartido, `ThemeToggle` en la topbar (escritorio y móvil) y `ThemeToggleScript` antes de `</body>` (T-002).
- Tipografía: Lora para títulos, Plus Jakarta Sans para interfaz.
- Superficies: `--color-bg-surface`, `--color-bg-elevated`, `--color-border-subtle`.
- Acentos por categoría solo en iconos, bordes y eyebrows; nunca como texto de bajo contraste sobre tintes.
- Reutiliza `Button`, `Card`, `Badge`, `StatusBadge`, `EmptyState`, `AppDialog`, `FormField`, `NumberField`, `TextareaField`, `ChoiceGroup`, `SwitchField`, `DateTimeField`, `ToastRegion` desde `src/components/admin/shared/`.
- No se mueven componentes en 1C; se importan desde su ubicación actual. La promoción a `src/components/app/` se difiere.

### 12.3 `/mi-espacio` — Inicio

Contenido:

1. **Saludo:** “Hola, {first_name}”.
2. **Próxima cita:** la reserva futura más cercana (propia o de un pupilo), con servicio/espacio, fecha en Bogotá y estado.
3. **Plan activo:** tarjeta desde `portal_plan_summary()`:
   - Nombre del plan.
   - “Tú + N personas” si es grupal.
   - Sesiones restantes / incluidas.
   - Vencimiento.
   - Estado efectivo.
4. **Intención abierta:** si `portal_intents()` tiene una solicitud `new` o `reviewing`, tarjeta “Tu solicitud está en revisión” con fecha y CTA a `/mi-espacio/solicitudes`.
5. **Accesos directos:** tarjetas a los módulos de sus categorías.
6. **Empty state:** “Aún no tienes reservas” + CTA “Explorar experiencias” (member) o “Reservar un espacio” (host) o “Solicitar una actividad” (corporate).

**Consultas SSR:**

- `portal_bookings('upcoming', 1, 0)`.
- `portal_plan_summary()`.
- `portal_intents()`.
- No se consulta Supabase desde el navegador.

### 12.4 `/mi-espacio/salud` — Mi Salud y Familia

Secciones:

1. **Próximas citas**
   - Próximas 5, propias y de familiares.
   - Filtros: “Todas / Mías / Familia” (enlaces GET `?filtro=mias|familia`; sin JS obligatorio).
   - Cada fila: servicio, fecha/hora Bogotá, beneficiario, estado, pago/plan, acciones “Cancelar”.
2. **Historial de asistencias**
   - Últimas 20, paginadas por offset.
   - Columnas: servicio, fecha, beneficiario, asistencia (`attended`, `late`, `absent`, `excused`), pago/plan.
   - Empty state: “Todavía no tienes asistencias registradas”.
3. **Grupo familiar**
   - Lista de pupilos y acudientes con relación, `can_book`, `is_payer` y estado de cuenta.
   - Botón “Registrar familiar” → `DependentDialog`.
   - El diálogo permite:
     - Crear un perfil nuevo `unclaimed`.
     - Vincular uno existente por email o documento.
     - Mostrar el error `dependent_already_claimed` con copy claro.
4. **Planes**
   - Tarjetas desde `portal_plan_summary()`.
   - Barra de progreso `sessions_used / sessions_included`.
   - “Tú + N personas” para grupales.
   - CTA “Solicitar plan a la medida” → `/mi-espacio/solicitudes?intent=member`.
5. **Explorar experiencias**
   - Servicios `published` y sesiones futuras con cupo, renderizadas por la isla `SessionExplorer` (`client:load`), que llama a `GET /api/portal/availability/service-sessions`.
   - Cupo: `capacity`/`remaining` en `null` → “Cupo disponible” sin número; `remaining === 0` → “Sin cupo” y botón deshabilitado.
   - `BookingDialog` (hijo de `SessionExplorer`):
     - Selector de beneficiario (yo o un pupilo con `can_book` y cuenta activa).
     - Selector opcional de plan (desde `planOptions` de la misma respuesta; se recargan al cambiar beneficiario). Por defecto “Automático (recomendado)”: es el plan que aplica la base si no se envía `userPlanMemberId` (§10.3).
     - Resumen: servicio, fecha, espacio, cupo, plan aplicado, estado esperado.
     - Confirmación en línea (éxito dentro del diálogo + recarga para re-SSR las citas).
   - Si no hay cupo, el botón está deshabilitado y se muestra “Sin cupo”.
6. **Cancelar**
   - `CancelDialog` por fila (`client:visible`, botón “Cancelar” como raíz visible) con motivo obligatorio (3–500).
   - Muestra la anticipación mínima (“Puedes cancelar hasta 24 h antes”) y avisa de que el cupo del plan se libera automáticamente.
   - Si la ventana está cerrada, explica que debe escribir al equipo.

**Gating:** si el perfil no tiene `member`, la página redirige a `/mi-espacio?aviso=modulo`.

### 12.5 `/mi-espacio/espacios` — Espacios y Coworking

Contenido:

1. **Tarjetas de espacios `available`**
   - Tipo (`consulting_room`, `terrace`, `event_space`, `other`).
   - Capacidad, amenidades, tarifas y duración mínima.
   - Copy: “Consultorio”, “Terraza”, “Salón de eventos”.
2. **Selector de fecha y espacio**
   - `input type="date"` + `select` de espacios.
   - Render SSR de una rejilla horaria (07:00–20:00, bloques de 30/60 min).
   - Franjas ocupadas desde `portal_space_busy_slots`.
   - “Ocupado” con texto, no solo color.
   - Franja libre → `SpaceBookingDialog`.
3. **`SpaceBookingDialog`**
   - Inicio y fin (`datetime-local` en hora Bogotá).
   - Notas.
   - Estimación de precio en COP.
   - Aviso: “La reserva queda pendiente hasta que el equipo confirme el pago y la disponibilidad”.
4. **Mis reservas de espacio**
   - Próximas e historial (`portal_bookings('space', 20, offset)`).
   - Estado, importe, fechas, cancelación.
5. **Sin espacio disponible**
   - Empty state: “No hay espacios publicados en este momento”.

**Gating:** solo `host_partner` activo. Un `member` que intente entrar recibe redirección con aviso, no 403.

### 12.6 `/mi-espacio/empresa` — Portal Corporativo

Contenido:

1. **Campañas de la empresa**
   - Nombre, estado, rango de fechas, descripción.
   - Orden: más recientes primero.
2. **Actividades extramurales**
   - Fecha/hora Bogotá, título, lugar, estado, servicio.
   - Incluye actividades pasadas.
3. **Solo lectura**
   - No se muestran asistentes, reservas individuales ni datos de otras empresas.
4. **CTA**
   - “Solicitar una actividad” → `/mi-espacio/solicitudes?intent=corporate_client`.

**Gating:** solo `corporate_client` activo. Si no hay campañas: “Tu empresa aún no tiene campañas registradas. Escríbenos para activar la primera”.

### 12.7 `/mi-espacio/solicitudes` — Intención y plan a la medida

Formulario `IntentForm`:

- **Categoría de interés:** `member`, `host_partner`, `corporate_client`; preseleccionada por `?intent=`.
- **Servicio/programa:** `select` de servicios publicados + opción “Otro / no estoy seguro”.
- **Notas:** modalidad, necesidades, número de personas, fechas tentativas.
- **Enviar:** `POST /api/portal/intents`.
- **Copy:** “Cuéntanos qué necesitas; el equipo revisará tu solicitud y te contactará”.

Lista de solicitudes:

- `portal_intents()`.
- Estado con `StatusBadge`: `new`, `reviewing`, `plan_assigned`, `closed`, `withdrawn`.
- Fecha, categoría, servicio, notas.
- Si `plan_assigned`, muestra el nombre del plan.
- Empty state: “Aún no has enviado solicitudes”.

**No se permite editar una intención enviada** en 1C. Si necesita corregir, envía una nueva; la deduplicación evita ruido excesivo.

### 12.8 `/admin/solicitudes` — Revisión administrativa

- Nueva entrada en el menú de `AdminLayout`, sección “Operación”, icono `Inbox`.
- Tabla filtrable por estado, categoría y texto.
- Columnas: fecha, persona, categoría, servicio, notas, estado, plan asignado.
- Acción “Revisar” abre el panel integrado en **`IntentsManager.vue`** (decisión 13, §20.1):
  - Cambiar estado entre `new`, `reviewing`, `plan_assigned` y `closed` (decisión 14); `withdrawn` solo se muestra si la fila ya lo tiene.
  - Añadir notas internas (`admin_notes`, ≤ 2000 caracteres).
  - Enlazar un `user_plan` existente del titular; en cliente se exige plan si el estado es `plan_assigned`.
  - Guardar con `PATCH /api/admin/intents/[id]`.
- Acción “Asignar plan” reutiliza `/admin/planes?holder=<profile_id>&intent=<intent_id>`: la página precarga el titular y, tras crear el paquete, vincula la intención (`plan_assigned` + `assigned_user_plan_id`).
- Tarjeta en `/admin` con “N solicitudes nuevas” (`user_intents.status = 'new'`).
- SSR con `listAdminIntents()` (mismo código que `GET /api/admin/intents`); si el SSR falla, la isla recarga al montar y ofrece reintento (patrón 1B.5).

**Permisos:** solo admin. El endpoint revalida rol con `adminRoute`.

### 12.9 Islas Vue

| Isla | Ruta | Hidratación | Responsabilidad |
|---|---|---|---|
| `HealthPortal.vue` | `/mi-espacio/salud` | `client:load` | Planes y grupo familiar; aloja `DependentDialog`. |
| `DependentDialog.vue` | dentro de `HealthPortal` | `client:load` (hijo) | Registrar/vincular familiar. |
| `SessionExplorer.vue` | `/mi-espacio/salud` | `client:load` | Explorar sesiones con cupo; aloja `BookingDialog`. |
| `BookingDialog.vue` | dentro de `SessionExplorer` | `client:load` (hijo) | Reservar sesión, elegir beneficiario/plan. |
| `CancelDialog.vue` | salud (por fila) | `client:visible` | Cancelar con motivo y corte. |
| `SpaceBookingDialog.vue` | `/mi-espacio/espacios` | `client:load` | Reservar espacio y estimar precio (base 1C.5). |
| `IntentForm.vue` | `/mi-espacio/solicitudes` | `client:load` | Enviar intención. |
| `IntentsManager.vue` | `/admin/solicitudes` | `client:load` | Listado + revisión y asignación de plan (una sola isla, decisión 13). |

Reglas:

- Una isla por página como máximo, salvo **salud**: allí conviven `HealthPortal` y `SessionExplorer` (`client:load`) más los diálogos bajo demanda (`client:visible`).
- `AppDialog` nativo; sin `role="dialog"` ni focus trap manual.
- `useForm()` para errores por campo; `ApiFormError` para 400.
- `ToastRegion` para éxito/error.
- Sin `@supabase/supabase-js` en el cliente: las islas llaman a `/api/portal/*`.
- Sin nuevas dependencias.

### 12.10 Accesibilidad y responsive

- Skip link y `<main id="contenido" tabindex="-1">`.
- Navegación con `aria-current="page"`.
- Todos los botones con texto o `aria-label`.
- Diálogos: `<dialog>`, `showModal()`, cierre con `Esc`, foco devuelto al disparador.
- Errores anunciados con `role="status"` / `aria-live="polite"`.
- Formularios con `<label>` visible, `autocomplete` correcto e `inputmode` cuando aplica; usan `forms.css` y los componentes compartidos (`NumberField`, `TextareaField`, `ChoiceGroup`, `SwitchField`, `FormField`), envío con Enter y `role="alert"` para resúmenes de error.
- Tablas con `<caption>`, `<th scope="col">` y responsive sin scroll horizontal a 320 px.
- Rejilla de disponibilidad: no depender solo del color; “Ocupado” textual.
- Zoom 200 % sin pérdida de contenido.
- `prefers-reduced-motion`: sin animaciones esenciales.
- `forced-colors`: bordes y estados visibles.
- Objetivos táctiles ≥ 44×44 px.
- Contraste WCAG 2.2 AA.

---

## 13. Contratos de endpoints

### 13.1 Convenciones

- Envolvente `{ ok: true, data }` / `{ ok: false, error }`.
- `Cache-Control: no-store`.
- `assertSameOrigin` en mutaciones.
- Zod en servidor; errores por campo en `fields`.
- `portalRoute()` revalida sesión, rol y categoría.
- `mapPortalError()` (mapeo de errores PostgreSQL al contrato) vive en `src/lib/portal.ts`, junto con `portalRoute()` y los mappers fila → DTO (decisión 1C.3; ver §10.7).
- `adminRoute()` para `/api/admin/intents`.
- Los DTO de las islas viven en `src/lib/portal-contract.ts` (neutral: sin `astro`, `zod` ni `env`) para no arrastrar código de servidor al bundle cliente.

### 13.2 `POST /api/portal/intents`

**Request:**

```json
{
  "category": "member",
  "serviceSlug": "meditacion",
  "notes": "Prefiero martes o jueves en la tarde"
}
```

**Response 200:**

```json
{
  "ok": true,
  "data": {
    "intentId": "9a1b...",
    "status": "new",
    "deduplicated": false
  }
}
```

**Errores:** `400 validation_error`, `401 unauthorized`, `403 forbidden`, `409 conflict` (dedupe no es error; devuelve el mismo id con `deduplicated: true`).

### 13.3 `GET /api/portal/intents`

**Response 200:**

```json
{
  "ok": true,
  "data": {
    "items": [
      {
        "intentId": "9a1b...",
        "category": "member",
        "serviceTitle": "Meditación guiada",
        "serviceSlug": "meditacion",
        "notes": "Prefiero martes o jueves",
        "status": "reviewing",
        "source": "portal",
        "assignedPlanName": null,
        "reviewedAt": null,
        "createdAt": "2026-12-08T15:00:00+00:00",
        "updatedAt": "2026-12-08T15:00:00+00:00"
      }
    ]
  }
}
```

### 13.4 `POST /api/portal/dependents`

**Request:**

```json
{
  "firstName": "Sofía",
  "lastName": "Member",
  "relationship": "parent",
  "email": "sofia@example.com",
  "phone": "+57 300 123 4567",
  "documentType": "TI",
  "documentNumber": "1234567890",
  "birthDate": "2015-04-12",
  "notes": "Alergia al polvo"
}
```

> Nota: `notes` es logística, no historia clínica. No se aceptan diagnósticos ni medicamentos.

**Response 200:**

```json
{
  "ok": true,
  "data": {
    "profileId": "b2c3...",
    "relationId": "d4e5...",
    "created": true,
    "linkedExisting": false
  }
}
```

**Errores:** `409 dependent_already_claimed`, `409 dependent_identity_conflict`, `400 validation_error`, `403 category_required`.

### 13.5 `POST /api/portal/bookings/service-session`

**Request:**

```json
{
  "serviceSessionId": "f6a7...",
  "beneficiaryProfileId": null,
  "userPlanMemberId": null
}
```

**Response 200:**

```json
{
  "ok": true,
  "data": {
    "bookingId": "7f1c...",
    "status": "confirmed",
    "paymentStatus": "covered_by_plan",
    "paymentAmountCop": null,
    "planName": "Plan Vital 8",
    "planSessionsRemaining": 6,
    "coveredByPlan": true
  }
}
```

**Errores:** `409 capacity_exceeded`, `409 plan_exhausted`, `409 conflict`, `409 session_not_bookable`, `404 session_not_found`, `403 not_guardian`, `400 plan_not_eligible`.

### 13.6 `POST /api/portal/bookings/space`

**Request:**

```json
{
  "spaceId": "a1b2...",
  "startsAt": "2026-12-20T14:00:00+00:00",
  "endsAt": "2026-12-20T17:00:00+00:00",
  "notes": "Taller de respiración para 8 personas"
}
```

**Response 200:**

```json
{
  "ok": true,
  "data": {
    "bookingId": "c3d4...",
    "status": "pending",
    "paymentStatus": "unpaid",
    "paymentAmountCop": 180000
  }
}
```

**Errores:** `409 space_time_conflict`, `409 space_not_available`, `400 space_lead_time`, `400 space_min_duration`, `400 space_max_duration`.

### 13.7 `POST /api/portal/bookings/[id]/cancel`

**Request:**

```json
{
  "reason": "Me surgió un compromiso familiar"
}
```

**Response 200:**

```json
{
  "ok": true,
  "data": {
    "bookingId": "7f1c...",
    "status": "cancelled",
    "planQuotaFreed": true,
    "cutoffMinutes": 1440
  }
}
```

**Errores:** `409 cancellation_window_closed`, `409 booking_not_cancellable`, `403 forbidden`, `404 booking_not_found`.

### 13.8 `GET /api/portal/availability/service-sessions`

**Query:** `from`, `to`, `serviceId?`, `beneficiaryProfileId?` (ISO 8601 con offset).

- `serviceId` filtra las sesiones **y** las opciones de plan elegibles para ese servicio (§9.3).
- `beneficiaryProfileId` (opcional) cambia el beneficiario de `portal_plan_options`; por defecto es el propio usuario. La RPC aplica `can_book_for` → `403 not_guardian`.

**Response 200:**

```json
{
  "ok": true,
  "data": {
    "items": [
      {
        "serviceSessionId": "f6a7...",
        "serviceId": "e5f6...",
        "serviceTitle": "Meditación guiada",
        "serviceKind": "experience",
        "startsAt": "2026-12-15T13:00:00+00:00",
        "endsAt": "2026-12-15T14:00:00+00:00",
        "spaceName": "Sala Lua",
        "capacity": 12,
        "bookedCount": 9,
        "remaining": 3
      }
    ],
    "planOptions": [
      {
        "userPlanMemberId": "b1c2...",
        "userPlanId": "a0f1...",
        "planName": "Plan Vital 8",
        "scope": "individual",
        "sessionsIncluded": 8,
        "sessionsUsed": 2,
        "sessionsRemaining": 6,
        "expiresOn": "2027-03-31"
      }
    ]
  }
}
```

- `capacity`/`remaining` pueden ser `null` (sesión sin cupo fijo): la UI muestra “Cupo disponible” sin número (§9.4).
- `planOptions` **siempre** viene en la respuesta (vacío si no hay planes elegibles); el primer elemento es el que aplicaría el plan automático (§10.3).

**Errores:** `400 range_too_large`, `400 invalid_range`, `403 not_guardian`.

### 13.9 `GET /api/portal/availability/spaces`

**Query:** `spaceId`, `from`, `to`.

**Response 200:**

```json
{
  "ok": true,
  "data": {
    "slots": [
      {
        "source": "service_session",
        "startsAt": "2026-12-20T13:00:00+00:00",
        "endsAt": "2026-12-20T14:00:00+00:00"
      },
      {
        "source": "booking",
        "startsAt": "2026-12-20T16:00:00+00:00",
        "endsAt": "2026-12-20T18:00:00+00:00"
      }
    ]
  }
}
```

**Errores:** `400 range_too_large`, `400 invalid_range`, `409 space_not_available`, `404 space_not_found`.

### 13.10 `GET /api/admin/intents`

**Query:** `status?`, `category?`, `q?`, `page?`, `perPage?`.

**Response 200:**

```json
{
  "ok": true,
  "data": {
    "items": [
      {
        "id": "9a1b...",
        "profileId": "a2b3...",
        "profileName": "Luis Member",
        "profileEmail": "luis@example.com",
        "category": "member",
        "serviceTitle": "Meditación guiada",
        "serviceSlug": "meditacion",
        "notes": "Prefiero martes o jueves",
        "source": "portal",
        "status": "reviewing",
        "adminNotes": "Llamar el viernes",
        "assignedUserPlanId": null,
        "assignedPlanName": null,
        "reviewedAt": "2026-12-08T16:00:00+00:00",
        "createdAt": "2026-12-08T15:00:00+00:00",
        "updatedAt": "2026-12-08T16:00:00+00:00"
      }
    ],
    "page": 1,
    "perPage": 25,
    "total": 1
  }
}
```

### 13.11 `PATCH /api/admin/intents/[id]`

**Request:**

```json
{
  "status": "plan_assigned",
  "adminNotes": "Se asignó Plan Vital 8",
  "assignedUserPlanId": "c1d2..."
}
```

**Response 200:**

```json
{
  "ok": true,
  "data": {
    "intentId": "9a1b...",
    "status": "plan_assigned"
  }
}
```

**Errores:** `400 validation_error`, `404 intent_not_found`, `404 plan_not_found`, `403 forbidden`.

---

## 14. Esquemas Zod

### 14.1 `src/lib/schemas/portal.ts`

```ts
import { z } from 'zod';
import { guardianRelationshipSchema } from './guardian';
import { userCategorySchema } from './profile';
import {
  isoDateTimeSchema,
  optionalText,
  slugSchema,
  uuidSchema,
} from './common';

/**
 * Esquemas del portal (spec 03 §14).
 *
 * - Los nombres viajan en camelCase; las RPCs reciben snake_case en el
 *   endpoint.
 * - Ningún esquema expone `role`, `auth_user_id` ni `account_status`.
 * - La validación de negocio (categoría, relación, plan, cupo) vive en la
 *   base; Zod solo valida forma y límites.
 */

export const intentStatusSchema = z.enum([
  'new',
  'reviewing',
  'plan_assigned',
  'closed',
  'withdrawn',
]);

export const intentSourceSchema = z.enum(['login', 'portal', 'admin']);

export const portalIntentCreateSchema = z
  .object({
    category: userCategorySchema.optional().nullable(),
    serviceId: uuidSchema.optional().nullable(),
    serviceSlug: slugSchema.optional().nullable(),
    notes: optionalText(2000),
  })
  .refine(
    (value) =>
      Boolean(
        value.category ||
          value.serviceId ||
          value.serviceSlug ||
          (value.notes && value.notes.trim().length > 0),
      ),
    {
      message: 'Cuéntanos qué servicio o modalidad te interesa',
      path: ['notes'],
    },
  );

export const portalDependentCreateSchema = z
  .object({
    firstName: z.string().trim().min(1).max(120),
    lastName: z.string().trim().min(1).max(120),
    relationship: guardianRelationshipSchema.default('other'),
    email: z.email().max(254).optional().nullable(),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9 ()\-]{7,20}$/, 'Teléfono inválido')
      .optional()
      .nullable(),
    documentType: z
      .enum(['CC', 'CE', 'PA', 'TI', 'NIT', 'PPT', 'other'])
      .optional()
      .nullable(),
    documentNumber: z.string().trim().min(3).max(40).optional().nullable(),
    birthDate: z.iso.date().optional().nullable(),
    notes: optionalText(2000),
  })
  .superRefine((value, ctx) => {
    if (!value.email && !value.documentNumber) {
      ctx.addIssue({
        code: 'custom',
        path: ['email'],
        message: 'Indica un correo o un documento para identificar al familiar',
      });
    }
    if ((value.documentType === null) !== (value.documentNumber === null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['documentNumber'],
        message: 'El tipo y el número de documento deben ir juntos',
      });
    }
  });

export const portalServiceBookingSchema = z.object({
  serviceSessionId: uuidSchema,
  beneficiaryProfileId: uuidSchema.optional().nullable(),
  userPlanMemberId: uuidSchema.optional().nullable(),
});

export const portalSpaceBookingSchema = z
  .object({
    spaceId: uuidSchema,
    startsAt: isoDateTimeSchema,
    endsAt: isoDateTimeSchema,
    notes: optionalText(2000),
  })
  .refine(
    (value) => new Date(value.endsAt).getTime() > new Date(value.startsAt).getTime(),
    {
      message: 'La hora de fin debe ser posterior a la de inicio',
      path: ['endsAt'],
    },
  );

export const portalBookingCancelSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Cuéntanos brevemente por qué cancelas')
    .max(500),
});

const availabilityRangeShape = {
  from: isoDateTimeSchema,
  to: isoDateTimeSchema,
};

function rangeIsOrdered(value: { from: string; to: string }): boolean {
  return new Date(value.to).getTime() > new Date(value.from).getTime();
}

function rangeWithinDays(
  value: { from: string; to: string },
  days: number,
): boolean {
  return (
    new Date(value.to).getTime() - new Date(value.from).getTime() <=
    days * 24 * 60 * 60 * 1000
  );
}

export const portalServiceAvailabilityQuerySchema = z
  .object({
    ...availabilityRangeShape,
    serviceId: uuidSchema.optional(),
    // Cambia el beneficiario de `portal_plan_options` (§9.3); por defecto,
    // el usuario actual. La RPC aplica `can_book_for` → `not_guardian`.
    beneficiaryProfileId: uuidSchema.optional(),
  })
  .refine(rangeIsOrdered, {
    message: 'El rango de fechas es inválido',
    path: ['to'],
  })
  .refine((value) => rangeWithinDays(value, 90), {
    message: 'El rango no puede superar 90 días',
    path: ['to'],
  });

export const portalSpaceAvailabilityQuerySchema = z
  .object({
    ...availabilityRangeShape,
    spaceId: uuidSchema,
  })
  .refine(rangeIsOrdered, {
    message: 'El rango de fechas es inválido',
    path: ['to'],
  })
  .refine((value) => rangeWithinDays(value, 31), {
    message: 'El rango no puede superar 31 días',
    path: ['to'],
  });

export const adminIntentFiltersSchema = z.object({
  status: intentStatusSchema.optional(),
  category: userCategorySchema.optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(25),
});

export const adminIntentUpdateSchema = z.object({
  status: intentStatusSchema,
  adminNotes: optionalText(2000),
  assignedUserPlanId: uuidSchema.optional().nullable(),
});

export const loginIntentSchema = z.object({
  intent: userCategorySchema.optional(),
  service: slugSchema.optional(),
});

export type PortalIntentCreateInput = z.infer<typeof portalIntentCreateSchema>;
export type PortalDependentCreateInput = z.infer<typeof portalDependentCreateSchema>;
export type PortalServiceBookingInput = z.infer<typeof portalServiceBookingSchema>;
export type PortalSpaceBookingInput = z.infer<typeof portalSpaceBookingSchema>;
export type PortalBookingCancelInput = z.infer<typeof portalBookingCancelSchema>;
export type PortalServiceAvailabilityQuery = z.infer<
  typeof portalServiceAvailabilityQuerySchema
>;
export type PortalSpaceAvailabilityQuery = z.infer<
  typeof portalSpaceAvailabilityQuerySchema
>;
```

### 14.2 Cambios en esquemas existentes

```ts
// src/lib/schemas/auth.ts
export const otpRequestSchema = z.object({
  email: emailSchema,
  next: z.string().max(500).optional(),
});

export const otpVerifySchema = z.object({
  email: emailSchema,
  token: z.string().regex(/^\d{6}$/, 'El código debe tener 6 dígitos'),
  next: z.string().max(500).optional(),
});
```

```ts
// src/lib/schemas/index.ts
export * from './portal';
```

### 14.3 Validación de `next` en el endpoint

```ts
const parsed = otpRequestSchema.parse(await readJson(context.request));
const next = sanitizeNext(parsed.next);
```

**No se valida `next` con Zod como URL absoluta**: se sanea con la allowlist de rutas. Un `next` inválido cae a `/mi-espacio`.

---

## 15. Plan de implementación incremental 1C.1–1C.6

Cada subfase cierra con `npm run check` y `npm run build`. Las que tocan SQL añaden `npm run db:test:pglite`. No se avanza a la siguiente sin la anterior en verde.

### 1C.1 — Base de datos del portal

**Entregables:**

- Migraciones `0010_portal_intents_and_settings.sql`, `0011_portal_rls.sql`, `0012_portal_write_rpcs.sql`, `0013_portal_views_and_read_rpcs.sql`.
- Helpers `private.*`, políticas RLS, grants, RPCs de lectura y escritura, `v_intent_detail`.
- Regeneración de `src/lib/database.types.ts` con `npm run db:types` o `npm run db:types:pglite`.
- Extracción del arnés PGlite:
  - `scripts/pglite/lib.mjs`: carga de migraciones, `inTx`, `asUser`, `expectError`, seeds.
  - `scripts/pglite/test-core.mjs`: las 78 aserciones actuales de 1B.
  - `scripts/pglite/test-portal.mjs`: las 55 aserciones nuevas de 1C.
  - `npm run db:test:pglite` ejecuta ambas suites y suma 133.
- Sin UI.

**Verificación:**

- Migraciones limpias desde base vacía.
- `npm run db:test:pglite` → **133 PASS, 0 FAIL**.
- Regresión admin: las 78 aserciones de 1B siguen en verde.
- `npm run check` y `npm run build` sin errores.

**Riesgo principal:** recursión de RLS en `profiles`/`guardian_relations`. Se prueba con `EXPLAIN` y con usuarios ajenos.

### 1C.2 — Autenticación, intención y enrutamiento

**Entregables:**

- `SessionProfile.categories` y cookie `vc_profile` v2.
- `sanitizeNext` ampliado a `/mi-espacio`.
- `buildPortalNext()` y `parseLoginIntent()`.
- `/acceso` con banner contextual y cinco estados.
- OTP/OAuth/callback/verify con `next` y registro de intención.
- Middleware de `/mi-espacio` y `/api/portal`.
- Página `/mi-espacio` placeholder (sin módulos).

**Verificación:**

- Admin activo → `/admin`.
- User activo → `/mi-espacio` o `next` válido.
- Suspendido → `/acceso?error=suspended`.
- Sin perfil → `/acceso?error=profile`.
- Intención visible en `user_intents` tras login con `?intent=`.
- `/` sigue con exactamente 2 `<script>` (`#vc-theme-boot` + reveal).
- `npm run check`, `npm run build`, `npm run db:test:pglite`.

### 1C.3 — Shell del portal y módulo `member` de lectura

**Entregables:**

- `src/layouts/PortalLayout.astro`.
- Navegación por categorías, selector de módulos sin JS, topbar y signout.
- `/mi-espacio` inicio.
- `/mi-espacio/salud`: próximas citas, historial, grupo familiar y planes (lectura).
- `DependentDialog.vue` y `POST /api/portal/dependents`.
- RPCs `portal_bookings`, `portal_plan_summary`, `portal_plan_options`.

**Verificación:**

- Un `member` no ve reservas ni perfiles ajenos.
- Un acudiente ve a sus pupilos y sus reservas.
- El saldo grupal es correcto para un miembro no titular.
- Registrar un dependiente crea `unclaimed` o vincula uno existente.
- `npm run check`, `npm run build`, `npm run db:test:pglite`.

### 1C.4 — Reservas de autoservicio y cancelación

**Entregables:**

- `portal_session_availability` y explorador de experiencias: isla `SessionExplorer.vue` (`client:load`) con `GET /api/portal/availability/service-sessions` (sesiones + `planOptions`).
- `BookingDialog.vue` y `POST /api/portal/bookings/service-session`.
- `portal_space_busy_slots` + `GET /api/portal/availability/spaces`.
- `SpaceBookingDialog.vue` (estimación COP y `datetime-local` en hora Bogotá) y `POST /api/portal/bookings/space`. **Base sin cablear para 1C.5**, donde entra la rejilla horaria de `/mi-espacio/espacios`.
- `CancelDialog.vue` (por fila, `client:visible`) y `POST /api/portal/bookings/[id]/cancel`.
- Plan automático, servicio gratuito, pendiente de pago y liberación de cupo/saldo.

**Verificación:**

- Reserva propia y de pupilo.
- Plan individual y grupal.
- Servicio gratuito → `waived`/`confirmed`.
- Servicio con precio sin plan → `pending`/`unpaid`.
- Solape de espacio → `space_time_conflict`.
- Cancelación antes/después del corte.
- `npm run check`, `npm run build`, `npm run db:test:pglite`.
- Presupuestos: `/mi-espacio/salud` ≤ 180 KB gzip (medido: ≈ 66 KB) y landing 2 `<script>` iniciales (`#vc-theme-boot` + reveal + loader) ≤ 18 KB gzip de JS + CSS, más ≤ 130 KB gzip diferidos (`img-auto-parallax`).

### 1C.5 — Host partner, corporativo, intenciones y admin

**Entregables:**

- `/mi-espacio/espacios` completo e historial.
- `/mi-espacio/empresa` con `portal_campaign_summary`.
- `/mi-espacio/solicitudes` con `IntentForm.vue`.
- `/admin/solicitudes`, `GET/PATCH /api/admin/intents`, `IntentsManager.vue` (listado + revisión en una isla).
- Entrada de menú “Operación → Solicitudes” y tarjeta en el dashboard.
- `/admin/planes?holder=&intent=`: titular precargado y vínculo automático de la intención al crear el paquete.
- `admin_review_intent` y `v_intent_detail`.

**Verificación:**

- Un `host_partner` no accede a salud.
- Un `corporate_client` solo ve sus campañas.
- Un `member` no ve campañas.
- El admin revisa una intención y la enlaza a un plan.
- `npm run check`, `npm run build`, `npm run db:test:pglite`.

**Estado (cierre 1C.6): completado.** `npm run check` 0 errores (114 archivos),
`npm run build` completo, `npm run db:test:pglite` 133 PASS / 0 FAIL.

### 1C.6 — QA, accesibilidad y cierre

**Entregables:**

- Matriz RLS completa con `anon`, `user`, `member`, `host_partner`, `corporate_client`, `admin`.
- Regresión de admin: CRUD, RPCs, agenda, planes y campañas.
- Auditoría de accesibilidad: teclado, foco, `dialog`, errores, tablas, 320 px, 200 %, `prefers-reduced-motion`, `forced-colors`.
- Presupuestos gzip y greps de seguridad.
- Actualización de este documento con resultados y estado.
- Notas de despliegue y migraciones.

**Verificación:**

- `npm ci`, `npm run check`, `npm run build`, `npm run db:test:pglite`.
- 133 aserciones en verde.
- Landing con exactamente 2 `<script>` (`#vc-theme-boot` + reveal).
- `/acceso` ≤ 120 KB; módulos ≤ 180 KB.
- Sin `any`, hex fuera de `global.css` ni `dark:` en componentes.
- Cierre documentado.

**Resultados (1C.6): completado.** Evidencia del 11/12/2026:

- **Comandos:** `npm run check` → 0 errores / 0 warnings / 0 hints (114 archivos,
  `astro check` + `vue-tsc --noEmit`); `npm run build` → completo; `npm run db:test:pglite`
  → **133 PASS, 0 FAIL** (78 core + 55 portal).
- **Presupuestos (`npm run check:budgets`, nuevo):** `/` 2 `<script>` (`#vc-theme-boot` + reveal + loader);
  `/acceso` 15.2 KB; `/mi-espacio` 13.6 KB; `/mi-espacio/salud` 67.0 KB;
  `/mi-espacio/espacios` 62.5 KB; `/mi-espacio/solicitudes` 55.0 KB;
  `/admin/solicitudes` 65.5 KB (presupuestos 120/120/180/180/150/180 KB).
- **Bundle cliente:** sin `@supabase/supabase-js`, sin `SUPABASE_SERVICE_ROLE_KEY`
  y sin `zod` en `.cloudflare/output/v1/workers/default/assets` (ruta actual; entonces `dist/client`, 54 archivos revisados).
- **Privacidad:** todas las páginas de `/mi-espacio/*` y `/admin/*` con
  `export const prerender = false`; `Cache-Control: private, no-store` aplicado
  por el middleware a `/admin`, `/api/admin`, `/api/auth`, `/api/portal`,
  `/auth/`, `/mi-espacio` y `/acceso`.
- **CSRF:** toda mutación pasa por `adminRoute()`/`portalRoute()`
  (`assertSameOrigin` en mutación) o llama `assertSameOrigin()` directamente
  (`otp`, `verify`, `signout`).
- **Greps §17.4:** 0 `any`, 0 hex fuera de `global.css`, 0 `dark:`, 0
  `@ts-ignore`/`@ts-expect-error`/`as unknown as` en `src`.
- **Accesibilidad de las vistas nuevas:** `IntentsManager` usa `FormField`
  (label + `aria-describedby` + `aria-invalid`), `DataTable` con `caption`,
  región enfocable y `aria-busy`, `StatusBadge` con texto (nunca solo color),
  `AppDialog` nativo (`<dialog>` + `showModal`), `ToastRegion` y errores con
  `role="alert"`; objetivos táctiles ≥ 44 px y `prefers-reduced-motion`
  respetado en los estilos propios.

---

## 16. Pruebas PGlite

### 16.1 Organización del arnés

```text
scripts/pglite/
  shim.sql            # roles, auth.users, auth.uid()
  lib.mjs             # runner, inTx, asUser, expectError, seeds
  test-core.mjs       # 78 aserciones de regresión 1B
  test-portal.mjs     # 55 aserciones nuevas de 1C
  test.mjs            # entrada: ejecuta core + portal y suma
```

`test.mjs` conserva el comando `npm run db:test:pglite` y suma los resultados: **78 (core) + 55 (portal) = 133 aserciones**. Cada aserción imprime `PASS`/`FAIL` y el proceso sale con código 1 si hay cualquier `FAIL`, o si el total no es exactamente 133.

Las aserciones de `test-portal.mjs` llevan el **ID de la matriz §16.2** que verifican (subconjunto de 55 IDs: `A01`–`A09`, `B05`–`B09`, `C01`–`C05`, `D03`–`D08`, `E01`–`E09`, `F01`–`F06`, `G01`–`G09`, `H01`–`H10`, `I02`–`I10`, `J01`–`J09`, `K06`–`K10`, `L06`–`L12`, `M07`); las de `test-core.mjs` conservan los nombres de la spec 02 §10.7. La cobertura de la matriz es **combinada**: una aserción puede verificar varios IDs (p. ej. `C05` cubre C05+C07+C08) y los casos de negocio de 1B (aforo, transiciones, RPCs admin) se cubren con la regresión del core.

### 16.2 Matriz de aserciones (133)

#### A. Esquema y migraciones

| ID | Caso | Esperado |
|---|---|---|
| A01 | `intent_status` e `intent_source` existen | Tipos con los valores aprobados. |
| A02 | `user_intents` existe | Tabla con `target_check` y `review_check`. |
| A03 | `app_settings` sembrado | 3 claves con `1440`, `1440`, `60`. |
| A04 | `bookings` ampliado | `cancelled_by_profile_id` y `cancelled_at` existen. |
| A05 | RLS activa | `user_intents` y `app_settings` con `relrowsecurity=true`. |
| A06 | `anon` sin grants | Sin `SELECT/INSERT/UPDATE/DELETE` en tablas nuevas. |
| A07 | `authenticated` con execute | Puede ejecutar `user_record_intent`. |
| A08 | `v_intent_detail` existe | Vista consultable por admin. |
| A09 | Triggers de `updated_at` | `user_intents` y `app_settings` actualizan la columna. |
| A10 | Migraciones desde vacío | `0010`–`0013` aplican sin error. |

#### B. `anon`

| ID | Caso | Esperado |
|---|---|---|
| B01 | `select from services` | `permission denied`. |
| B02 | `select from spaces` | `permission denied`. |
| B03 | `select from bookings` | `permission denied`. |
| B04 | `select from profiles` | `permission denied`. |
| B05 | `select from user_intents` | `permission denied`. |
| B06 | `select from app_settings` | `permission denied`. |
| B07 | `rpc portal_bookings` | `permission denied`. |
| B08 | `rpc user_record_intent` | `permission denied`. |
| B09 | `select from v_intent_detail` | `permission denied`. |
| B10 | `select from v_agenda` | `permission denied`. |

#### C. Catálogo (`member`)

| ID | Caso | Esperado |
|---|---|---|
| C01 | Servicio `published` | Visible. |
| C02 | Servicio `draft` | 0 filas. |
| C03 | Servicio `archived` | 0 filas. |
| C04 | Espacio `available` | Visible. |
| C05 | Espacio `maintenance` | 0 filas. |
| C06 | Sesión futura `scheduled` | Visible. |
| C07 | Sesión pasada | 0 filas. |
| C08 | Sesión `cancelled` | 0 filas. |
| C09 | Sesión de servicio `draft` | 0 filas. |
| C10 | Terraza y salón `available` | Visibles (no solo consultorios). |

#### D. Perfiles y relaciones

| ID | Caso | Esperado |
|---|---|---|
| D01 | Perfil propio | Visible. |
| D02 | Perfil del acudiente | Visible. |
| D03 | Perfil del pupilo | Visible. |
| D04 | Perfil ajeno | 0 filas. |
| D05 | `guardian_relations` salientes | Visibles. |
| D06 | `guardian_relations` entrantes | Visibles. |
| D07 | Relación ajena | 0 filas. |
| D08 | `insert` directo en `guardian_relations` | Denegado por RLS. |
| D09 | `update` directo en `guardian_relations` | Denegado por RLS. |
| D10 | `delete` directo en `guardian_relations` | Denegado por RLS. |

#### E. Planes

| ID | Caso | Esperado |
|---|---|---|
| E01 | Titular consulta `user_plans` | Ve su plan. |
| E02 | Miembro consulta `user_plans` | Ve el plan compartido. |
| E03 | Usuario ajeno | 0 filas. |
| E04 | Miembro consulta `user_plan_members` | Ve su membresía. |
| E05 | Acudiente consulta membresía del pupilo | La ve. |
| E06 | Miembro consulta membresía de otro coparticipante | 0 filas. |
| E07 | Usuario ajeno consulta membresías | 0 filas. |
| E08 | `select from plans` | 0 filas (sin acceso directo). |
| E09 | `insert` directo en `user_plans` | Denegado. |
| E10 | `update` directo en `user_plans` | Denegado. |

#### F. Reservas, intenciones y campañas (RLS)

| ID | Caso | Esperado |
|---|---|---|
| F01 | Reserva propia | Visible. |
| F02 | Reserva creada por mí para un pupilo | Visible. |
| F03 | Reserva del pupilo con `can_book=true` | Visible. |
| F04 | Reserva del pupilo con `can_book=false` | 0 filas. |
| F05 | Reserva ajena | 0 filas. |
| F06 | `insert` directo en `bookings` | Denegado. |
| F07 | `update` directo en `bookings` | Denegado. |
| F08 | Intención propia | Visible. |
| F09 | Intención ajena | 0 filas. |
| F10 | Campaña propia vs. ajena | Propia visible; ajena 0 filas. |

#### G. Intenciones (RPC)

| ID | Caso | Esperado |
|---|---|---|
| G01 | `user_record_intent` con categoría | Crea fila `new`. |
| G02 | Fuente `login` | `source='login'`. |
| G03 | Slug publicado | Resuelve `service_id` y guarda slug. |
| G04 | Slug en borrador | Guarda `service_slug`, `service_id=null`. |
| G05 | Doble envío en < 10 min | Devuelve el mismo `id`. |
| G06 | Dedupe con notas nuevas | Actualiza `notes`, no duplica. |
| G07 | Sin categoría/servicio/notas | `intent_target_required`. |
| G08 | Sin sesión | `not_authenticated`. |
| G09 | `portal_intents()` | Solo las propias. |
| G10 | Admin consulta intenciones | Ve todas vía `v_intent_detail`. |

#### H. Dependientes

| ID | Caso | Esperado |
|---|---|---|
| H01 | Alta nueva | Crea perfil `unclaimed`. |
| H02 | Rol y categorías | `role='user'`, `categories=['member']`. |
| H03 | Relación | `can_book=true`, `is_payer=true`. |
| H04 | Vincular existente `unclaimed` | Reutiliza el mismo `id`. |
| H05 | Perfil ya reclamado | `dependent_already_claimed`. |
| H06 | Acudiente sin `member` | `category_required`. |
| H07 | Sin email ni documento | `dependent_contact_required`. |
| H08 | Tipo sin número | `dependent_document_pair_required`. |
| H09 | Segunda llamada idempotente | Misma relación, sin duplicado. |
| H10 | Auto-vínculo | `dependent_self_link`. |

#### I. Reserva de sesión

| ID | Caso | Esperado |
|---|---|---|
| I01 | Sin plan, con precio | `pending` / `unpaid` / importe. |
| I02 | Servicio gratuito | `confirmed` / `waived` / `0`. |
| I03 | Con plan | `confirmed` / `covered_by_plan`. |
| I04 | Saldo tras reservar | `sessions_remaining` decrementado. |
| I05 | Dos planes elegibles | Aplica el de vencimiento más próximo. |
| I06 | Override explícito | Usa la membresía indicada. |
| I07 | Override de otro beneficiario | `plan_member_mismatch`. |
| I08 | Acudiente reserva para pupilo | Permitido con `can_book`. |
| I09 | Tercero sin relación | `not_guardian`. |
| I10 | Sesión pasada/cancelada/servicio draft | `session_not_bookable` / `service_not_published`. |

#### J. Reserva de espacio

| ID | Caso | Esperado |
|---|---|---|
| J01 | `host_partner` reserva | `pending` / `unpaid`. |
| J02 | Tarifa por hora | `ceil(minutos/60) × precio`. |
| J03 | Tarifa por día | `ceil(minutos/1440) × precio`. |
| J04 | Sin tarifas | `payment_amount_cop=null`. |
| J05 | `member` intenta reservar | `category_required`. |
| J06 | Espacio en mantenimiento | `space_not_available`. |
| J07 | Antelación insuficiente | `space_lead_time`. |
| J08 | Duración menor a la mínima | `space_min_duration`. |
| J09 | Solape con sesión/actividad/reserva | `space_time_conflict`. |
| J10 | Reserva propia en `portal_bookings('space')` | Visible con importe. |

#### K. Cancelación

| ID | Caso | Esperado |
|---|---|---|
| K01 | Dueño cancela fuera del corte | `cancelled`. |
| K02 | Acudiente cancela al pupilo | `cancelled`. |
| K03 | Usuario ajeno cancela | `forbidden`. |
| K04 | Dentro del corte | `cancellation_window_closed`. |
| K05 | Corte propio de espacios | Usa `space_cancellation_cutoff_minutes`. |
| K06 | Auditoría | `cancellation_reason`, `cancelled_by`, `cancelled_at`. |
| K07 | Libera cupo | Otra reserva ocupa la vacante. |
| K08 | Libera saldo | `sessions_remaining` vuelve a subir. |
| K09 | Reserva `completed` | `booking_not_cancellable`. |
| K10 | Doble cancelación | `booking_not_cancellable`. |

#### L. RPCs de lectura

| ID | Caso | Esperado |
|---|---|---|
| L01 | `portal_bookings('all')` | Solo propias/de pupilo. |
| L02 | Servicio archivado en historial | `service_title` se conserva. |
| L03 | `history` con sesión pasada | Aparece. |
| L04 | `upcoming` | Solo futuras `pending`/`confirmed`. |
| L05 | `space` | Solo `booking_type='space'`. |
| L06 | `portal_plan_summary()` grupal | Saldo correcto con reservas de varios miembros. |
| L07 | Miembro no titular | Ve el resumen sin ser titular. |
| L08 | Nombres de coparticipantes | No se exponen. |
| L09 | `portal_plan_options()` | Solo planes elegibles, vigentes y con saldo. |
| L10 | `portal_session_availability()` | `remaining` correcto; sin datos personales. |
| L11 | `portal_space_busy_slots()` | Solo intervalos, sin IDs ni nombres. |
| L12 | `portal_campaign_summary()` | Solo campañas propias. |
| L13 | `portal_intents()` con servicio archivado | Conserva `service_title`. |

#### M. Regresión admin

| ID | Caso | Esperado |
|---|---|---|
| M01 | Admin consulta perfiles | Ve todos. |
| M02 | Admin consulta reservas | Ve todas. |
| M03 | `admin_cancel_service_session` | Sigue cancelando y liberando. |
| M04 | `admin_assign_plan` | Sigue asignando planes. |
| M05 | `admin_create_group_booking` | Sigue creando reservas grupales. |
| M06 | Admin consulta `v_intent_detail` | Ve todas las intenciones. |
| M07 | `admin_review_intent` | Cambia estado y notas. |
| M08 | Enlazar plan a intención | `assigned_user_plan_id` actualizado. |
| M09 | Políticas admin de 1B | Sin regresiones. |
| M10 | Admin crea intención manual | `source='admin'`. |

**Resumen:** 13 grupos × 10 aserciones + 3 adicionales en el grupo L = **133 aserciones**. De ellas, **78** son la regresión de 1B que ya vive en `test-core.mjs` y **55** son las nuevas de 1C que viven en `test-portal.mjs`. Objetivo: **133 PASS, 0 FAIL**.

### 16.3 Seeds mínimos

El arnés debe sembrar:

- 1 admin activo.
- 1 `member` activo con plan individual.
- 1 `member` activo con plan grupal compartido.
- 1 `member` con pupilo `unclaimed`.
- 1 `host_partner` activo.
- 1 `corporate_client` activo con campaña y actividad.
- 1 usuario ajeno sin relación.
- 2 servicios (`published`, `draft`), 1 archivado.
- 3 espacios (`available` consultorio, `available` terraza, `maintenance`).
- Sesiones futuras, pasadas y canceladas.
- Reservas propias, de pupilo, de plan grupal y ajenas.
- Intenciones propias y ajenas.

### 16.4 Comandos

```bash
npm run db:test:pglite
npm run check
npm run build
npm run check:budgets   # presupuestos gzip + greps del bundle (§17.1, §17.4)
npm run test:smoke      # HTTP real sobre servidor dev fresco
npm run test:smoke:preview # HTTP real sobre el build de producción
npm run verify          # encadena todos los gates
```

**Criterio de cierre:** los comandos en verde, el reporte de PGlite con 133 PASS y el smoke cubriendo todas las rutas de `src/pages/**`.

---

## 17. Presupuestos, rendimiento y seguridad

### 17.1 Bundle

| Superficie | Presupuesto | Cómo se mide |
|---|---|---|
| `/` | 2 `<script>` (`#vc-theme-boot` + reveal + loader inline, < 3 KB gzip); JS + CSS ≤ 18 KB gzip; diferido `img-auto-parallax` ≤ 130 KB gzip | `npm run check:budgets` (cuenta etiquetas y mide gzip inicial y diferido). |
| `/acceso` | ≤ 120 KB gzip | Suma de JS + CSS de la ruta. |
| `/mi-espacio` | ≤ 120 KB gzip | SSR; sin isla o isla mínima. |
| `/mi-espacio/salud` | ≤ 180 KB gzip | `HealthPortal` + `SessionExplorer` (con `BookingDialog`) + `CancelDialog` por fila. |
| `/mi-espacio/espacios` | ≤ 180 KB gzip | `SpaceBookingDialog` + `CancelDialog`. |
| `/mi-espacio/solicitudes` | ≤ 150 KB gzip | `IntentForm`. |
| `/admin/solicitudes` | ≤ 180 KB gzip | `IntentsManager` (decisión 13). |

**Reglas:**

- Sin `@supabase/supabase-js` en el bundle cliente (`.cloudflare/output/v1/workers/default/assets`).
- Sin nuevas dependencias de calendario, fechas o UI.
- `client:visible` para islas bajo el pliegue; `client:load` solo para la acción principal.
- Una isla por página, salvo salud (diálogos bajo demanda).
- Las consultas pesadas se resuelven en SSR; las islas solo piden datos al interactuar.

**Cómo se mide (automatizado):** `npm run build && npm run check:budgets`
(`scripts/check-budgets.mjs`) suma el gzip de `scripts`/`styles` de cada ruta en
el manifiesto de build + el cierre de imports de sus islas (más el renderer de
Vue), verifica que la landing tenga exactamente 2 `<script>` (`#vc-theme-boot` + reveal con
`IntersectionObserver`) y hace los greps de §17.3/§17.4 sobre
`.cloudflare/output/v1/workers/default/assets`. Sale con código 1 ante cualquier incumplimiento.

### 17.2 Rendimiento de base de datos

| Consulta | Objetivo |
|---|---|
| `portal_bookings` con 1.000 reservas | < 50 ms en Supabase. |
| `portal_plan_summary` con 50 miembros | < 50 ms. |
| `portal_session_availability` 90 días | < 80 ms. |
| `portal_space_busy_slots` 31 días | < 30 ms. |
| `portal_campaign_summary` 20 campañas | < 40 ms. |

Índices que sostienen el portal:

- `bookings_beneficiary_idx`, `bookings_session_idx`, `bookings_space_idx`, `bookings_status_idx`.
- `user_plan_members_member_idx`.
- `user_plans_holder_idx`, `user_plans_active_idx`.
- `user_intents_status_created_idx`, `user_intents_profile_created_idx`.
- `guardian_relations_guardian_idx`, `guardian_relations_member_idx`.
- `service_sessions_start_idx`, `campaign_activities_start_idx`.

### 17.3 Seguridad

- `anon` sin acceso a tablas, vistas ni RPCs.
- Sin `service_role` en el runtime.
- Sin claves de Supabase en el cliente.
- `assertSameOrigin` en todas las mutaciones.
- Zod en servidor; nunca confiar en el tipo del cliente.
- RPCs `SECURITY DEFINER` con `search_path=''` y filtros explícitos.
- `SECURITY DEFINER` no devuelve filas de terceros: cada salida se revisa contra `auth.uid()`.
- Rate limit de intenciones: dedupe de 10 min en 1C; límite por IP/perfil en hardening.
- Sin datos clínicos.
- Logs sin PII: solo `error.message` y tokens, nunca cuerpos completos.

### 17.4 Greps de control

```bash
# Sin any
grep -R "\bany\b" src --include='*.ts' --include='*.vue' \
  | grep -v '// spec' || true

# Sin hex fuera de global.css
grep -R "#[0-9a-fA-F]\{3,8\}" src --include='*.astro' --include='*.vue' \
  | grep -v 'global.css' || true

# Sin dark: en componentes
grep -R "dark:" src --include='*.astro' --include='*.vue' || true

# Sin Supabase en cliente
grep -R "@supabase/supabase-js" .cloudflare/output/v1/workers/default/assets || true

# Landing sin scripts
grep -c '<script' .cloudflare/output/v1/workers/default/assets/index.html
```

Estos greps del bundle y de presupuestos están automatizados en
`npm run check:budgets` (`scripts/check-budgets.mjs`); los greps de fuente
(`any`, hex, `dark:`) se ejecutan a mano o desde el CI.

---

## 18. Criterios de aceptación (Definition of Done)

> **Estado del cierre (1C.6, 11/12/2026):** todos los criterios de §18.1–§18.5
> en verde; evidencia en §15 «1C.6 — Resultados». §18.6 se cumple con la
> actualización de este documento.

### 18.1 Build y calidad

- `npm ci` sin errores.
- `npm run check:guardrails` sin violaciones (incluidos imports relativos existentes).
- `npm run check` sin errores.
- `npm run build` sin errores.
- `npm run db:test:pglite` con **133 PASS, 0 FAIL**.
- `npm run test:smoke` y `npm run test:smoke:preview` sin fallos en todas las rutas.
- `src/lib/database.types.ts` regenerado y compilando.

### 18.2 Landing y rendimiento

- `/` con exactamente 2 `<script>` iniciales (`#vc-theme-boot` + reveal + loader) y ≤ 18 KB gzip de JS + CSS, más ≤ 130 KB gzip diferidos (`img-auto-parallax`).
- `/acceso` ≤ 120 KB gzip.
- `/mi-espacio` ≤ 120 KB gzip.
- Módulos ≤ 180 KB gzip.
- Sin `@supabase/supabase-js` en el bundle cliente (`.cloudflare/output/v1/workers/default/assets`).
- Sin nuevas dependencias de calendario, fechas o UI.

### 18.3 Seguridad

- `anon` sin acceso a tablas, vistas ni RPCs.
- Sin `service_role` ni claves en el cliente.
- RLS probada con `anon`, `user`, `member`, `host_partner`, `corporate_client` y `admin`.
- Escrituras del portal solo por RPC.
- Sin `any`, `@ts-ignore`, `as unknown as` ni `@ts-expect-error`.
- Sin hex fuera de `global.css`.
- Sin `dark:` en componentes.

### 18.4 Funcionalidad

- `/acceso` captura intención y la registra tras login.
- Un `member` ve próximas, historial, familia y planes.
- Un `member` reserva para sí y para un pupilo con `can_book`.
- Un `host_partner` reserva cualquier espacio `available`.
- Un `corporate_client` ve solo sus campañas y actividades.
- Un usuario cancela antes del corte y libera cupo/saldo.
- El admin revisa intenciones y asigna planes.
- El panel `/admin` no tiene regresiones.

### 18.5 Accesibilidad y UX

- Teclado completo y foco visible.
- `<dialog>` nativo, sin `role="dialog"` ni focus trap manual.
- Errores anunciados y asociados a campos.
- 320 px sin scroll horizontal.
- Zoom 200 % sin pérdida de contenido.
- `prefers-reduced-motion` respetado.
- `forced-colors` con estados visibles.
- Contraste WCAG 2.2 AA.
- Fechas en `America/Bogota`; montos en COP.

### 18.6 Documentación

- Este documento actualizado con resultados de 1C.6.
- Runbook de `app_settings` y migraciones.
- Notas de despliegue contra Supabase Cloud.
- Checklist de revisión de código actualizado.

---

## 19. Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| RLS recursiva entre `profiles` y `guardian_relations`. | Bloqueo de consultas o bucles. | Helpers `SECURITY DEFINER` con `search_path=''`; pruebas PGlite y `EXPLAIN`. |
| Fuga de datos en RPCs `SECURITY DEFINER`. | Exposición de reservas o perfiles ajenos. | Filtros por `auth.uid()` en cada consulta; tests de usuarios ajenos. |
| Saldo grupal incorrecto por RLS. | El miembro ve más sesiones de las que hay. | `portal_plan_summary()` cuenta todas las reservas del plan. |
| Historial vacío por servicios/sesiones archivados. | El usuario pierde su historial. | `portal_bookings()` lee enriquecido con autorización explícita. |
| Disponibilidad filtra reservas ajenas. | Fuga de horarios y personas. | `portal_space_busy_slots()` devuelve solo intervalos, sin IDs. |
| Spam de intenciones. | Ruido en `/admin/solicitudes`. | Dedupe de 10 min; rate limit por IP/perfil en hardening. |
| Pérdida de intención entre dispositivos. | El usuario tiene que repetir el contexto. | Viaja en `next`, no en cookie efímera. |
| Regresión del panel admin. | Se rompe la operación diaria. | Políticas admin intactas + suite de regresión. |
| Bundle del portal se dispara. | Mala experiencia en móvil. | SSR primero; una isla por página; sin librerías nuevas. |
| Ambigüedad de pago de espacios. | Cobros incorrectos. | Reserva `pending` con importe estimado; el admin confirma y ajusta. |
| Cancelaciones fuera de política. | Pérdida de cupo o ingresos. | `app_settings` + validación en la RPC; el admin conserva override. |
| Dependiente vinculado a cuenta activa. | Secuestro de cuenta. | Solo `unclaimed` sin `auth_user_id`; error explícito. |
| Categoría equivocada. | Usuario ve módulos que no le corresponden. | RLS + gating de layout + validación de RPC. |
| Fechas mal interpretadas. | Reservas a la hora equivocada. | `timestamptz` + `America/Bogota` + `datetime.ts`. |
| Notas con datos clínicos. | Riesgo legal (Ley 1581). | Copy y validación de longitud; sin campos clínicos. |

---

## 20. Decisiones cerradas y pendientes

### 20.1 Decisiones cerradas (aprobadas)

1. **`anon` sigue sin acceso directo a Supabase.** El catálogo vive en el portal autenticado y la landing mantiene SSG + sus dos `<script>` inline (tema + reveal) enlazando vía `/acceso?intent=...`.
2. **Portal corporativo en solo lectura** de campañas/actividades + CTA hacia `/mi-espacio/solicitudes?intent=corporate_client`.
3. **`host_partner` puede reservar todos los espacios `available`** (consultorios, terraza, salones) en estado `pending` con importe estimado hasta confirmación del admin.
4. **Cancelación antes del corte (24 h en `app_settings`) devuelve automáticamente el saldo al plan**; selección automática del plan con vencimiento más próximo, con override opcional.
5. **Desvinculación de dependientes reservada al admin en 1C**; se exige al menos email o documento al registrar un dependiente.
6. **`/mi-espacio` y `/acceso` comparten el tema claro/oscuro de la landing** (T-002: `ThemeBoot` + `ThemeToggle` + `ThemeToggleScript`, sin FOUC); la intención se registra solo con parámetros `intent`/`service` o desde el formulario; `app_settings` se gestiona por SQL en 1C; se añaden `cancelled_by_profile_id` y `cancelled_at` a `bookings`.
7. **El portal aterriza siempre en `/mi-espacio`**; los módulos por categoría se abren desde ahí. Si hay `next` válido, se respeta.
8. **No se muestran nombres de coparticipantes de un plan grupal** salvo relación de acudiente; el resumen muestra “Tú + N personas”.
9. **Servicios gratuitos = `waived` + `confirmed`**; servicios con precio y sin plan = `pending`/`unpaid`.
10. **Las escrituras del usuario pasan solo por RPCs**; no hay políticas directas de `INSERT/UPDATE/DELETE` sobre `bookings`, `profiles`, `guardian_relations` ni `user_plans`.
11. **Lecturas enriquecidas y agregados mediante RPCs `SECURITY DEFINER` acotadas**, no ampliando RLS de `bookings`/`services`.
12. **Vincular dependientes solo a perfiles `unclaimed`.** Nunca se secuestra una cuenta activa.
13. **`/admin/solicitudes` usa una sola isla `IntentsManager.vue`** (listado + panel de revisión en el mismo componente) en lugar de un `AdminIntentReview.vue` aparte: respeta la regla «una isla por página» de §12.9 y evita un segundo *hydration boundary* con estado compartido.
14. **Estados que el admin puede fijar: `new`, `reviewing`, `plan_assigned`, `closed`.** `withdrawn` sigue en el enum y en filtros/etiquetas, pero el panel no lo ofrece para asignar: solo se conserva si la fila ya lo tiene. En cliente, fijar `plan_assigned` exige un `user_plan` vinculado.
15. **El alta de plan desde una solicitud viaja por query params:** `/admin/planes?holder=<profile_id>&intent=<intent_id>` precarga el titular y, tras crear el paquete, hace `PATCH /api/admin/intents/[id]` a `plan_assigned`. Si ese PATCH falla, el paquete sigue creado y se avisa al admin para completar el vínculo desde Solicitudes.

### 20.2 Pendientes operativas (no bloquean 1C)

| Tema | Fase | Nota |
|---|---|---|
| UI de `app_settings` | 1D | Por ahora SQL y runbook. |
| Edición de perfil por el usuario | 1D | Sigue en `/admin` en 1C. |
| Desvinculación de dependientes por el usuario | 1D | Solo admin en 1C. |
| Notificaciones por correo/WhatsApp | 2 | Resend + WAHA/Evolution. |
| Pagos reales y devoluciones | 2 | Pasarela y conciliación. |
| Promoción de componentes compartidos a `src/components/app/` | Refactor | No se mueven en 1C. |
| Rate limit por IP/perfil | Hardening | Dedupe de 10 min en 1C. |
| Realtime de agenda | 2 | Refresh por `fetch` en 1C. |

---

## 21. Referencias

- `AGENTS.md` — constitución del proyecto, stack, roles, flujo spec-driven.
- `docs/specs/01-arquitectura-y-sistema-diseno.md` — tokens, temas, shell, SSG Zero-JS, presupuestos.
- `docs/specs/02-datos-auth-y-admin.md` — esquema 1B, RLS, auth, middleware, contratos, plan 1B.
- `supabase/migrations/0001`–`0009` — esquema y reglas existentes.
- `src/middleware.ts` — guardia de rutas privadas.
- `src/lib/profile-cache.ts` — `SessionProfile` y cookie HMAC.
- `src/pages/acceso.astro` — flujo OTP actual.
- `src/pages/api/auth/otp.ts`, `verify.ts`, `src/pages/auth/callback.ts`, `src/pages/api/auth/oauth/[provider].ts` — autenticación.
- `src/lib/urls.ts` — `sanitizeNext`.
- `src/lib/api.ts` y `src/lib/api-contract.ts` — envolvente JSON, errores y CSRF.
- `src/lib/schemas/` — patrones Zod existentes.
- `src/layouts/AdminLayout.astro` — patrón de shell y navegación sin JS.
- `src/components/admin/shared/` — `AppDialog`, `EmptyState`, `StatusBadge`, `FormField`, `DateTimeField`, `ToastRegion`.
- `scripts/pglite/test.mjs` — arnés actual de 78 aserciones.
- Modern Web Guidance — guía `dialog`: `<dialog>` nativo, sin `role="dialog"` ni focus trap manual; `closedby` como mejora progresiva.
- Impeccable — modo Operate para el portal; la versión instalada es anterior a v4.13.2 y no se actualiza en este turno.

---

## Anexo A — Mapa de archivos nuevos y modificados

### Nuevos

```text
docs/specs/03-portales-usuario.md

supabase/migrations/0010_portal_intents_and_settings.sql
supabase/migrations/0011_portal_rls.sql
supabase/migrations/0012_portal_write_rpcs.sql
supabase/migrations/0013_portal_views_and_read_rpcs.sql

src/lib/schemas/portal.ts
src/lib/portal.ts
src/lib/portal-contract.ts
src/lib/portal-errors.ts
src/lib/portal-intents.ts

src/layouts/PortalLayout.astro

src/pages/mi-espacio/index.astro
src/pages/mi-espacio/salud/index.astro
src/pages/mi-espacio/espacios/index.astro
src/pages/mi-espacio/empresa/index.astro
src/pages/mi-espacio/solicitudes/index.astro

src/pages/api/portal/intents.ts
src/pages/api/portal/dependents.ts
src/pages/api/portal/bookings/service-session.ts
src/pages/api/portal/bookings/space.ts
src/pages/api/portal/bookings/[id]/cancel.ts
src/pages/api/portal/availability/service-sessions.ts
src/pages/api/portal/availability/spaces.ts

src/pages/admin/solicitudes/index.astro
src/pages/api/admin/intents/index.ts
src/pages/api/admin/intents/[id].ts

src/components/portal/DependentDialog.vue
src/components/portal/BookingDialog.vue
src/components/portal/SpaceBookingDialog.vue
src/components/portal/CancelDialog.vue
src/components/portal/IntentForm.vue
src/components/admin/intents/IntentsManager.vue

scripts/pglite/lib.mjs
scripts/pglite/test-core.mjs
scripts/pglite/test-portal.mjs
scripts/check-budgets.mjs
```

### Modificados

```text
src/lib/urls.ts                 # sanitizeNext + buildPortalNext
src/lib/profile-cache.ts        # SessionProfile.categories + v2
src/middleware.ts               # /mi-espacio + /api/portal
src/pages/acceso.astro          # estados + banner + next
src/pages/api/auth/otp.ts       # next
src/pages/api/auth/verify.ts    # next + intención
src/pages/auth/callback.ts      # next + intención
src/pages/api/auth/oauth/[provider].ts # next
src/lib/schemas/auth.ts         # next opcional
src/lib/schemas/index.ts        # export portal
src/layouts/AdminLayout.astro   # entrada /admin/solicitudes
src/pages/admin/index.astro     # tarjeta de solicitudes
src/pages/admin/planes/index.astro # ?holder= + ?intent=
src/components/admin/plans/PlanAssignmentPanel.vue # titular precargado y vínculo de intención
src/lib/api-contract.ts         # comentario sin la palabra reservada
src/lib/database.types.ts       # regenerado
package.json                    # db:test:pglite compuesto + check:budgets
```

## Anexo B — Checklist de revisión de código

> **Nota de cierre (1C.6):** los puntos de RLS y RPC de esta lista están
> cubiertos por la matriz de aserciones de §16.2 (`npm run db:test:pglite`,
> 133 PASS) y los de fuente/bundle por §17.4 y `npm run check:budgets`. Las
> casillas se marcan durante la revisión de código concreta de cada PR.

- [ ] `anon` no tiene acceso a ninguna tabla, vista ni RPC del portal.
- [ ] `user_intents` y `app_settings` tienen RLS activa.
- [ ] `profiles_select_own` fue reemplazada por `profiles_select_portal`, no duplicada.
- [ ] Las políticas admin de 1B siguen intactas.
- [ ] Ninguna RPC `SECURITY DEFINER` devuelve filas de terceros.
- [ ] `portal_bookings` conserva títulos de servicios archivados.
- [ ] `portal_plan_summary` cuenta todas las reservas del plan.
- [ ] `portal_space_busy_slots` no devuelve IDs ni nombres.
- [ ] `user_register_dependent` solo vincula `unclaimed`.
- [ ] `user_book_service_session` respeta plan, gratuito y pendiente.
- [ ] `user_book_space` calcula importe y valida antelación/duración.
- [ ] `user_cancel_booking` respeta el corte y audita.
- [ ] `next` se sanea y no permite `//`, `\`, `:`, `..` ni control.
- [ ] La intención no bloquea el login si falla.
- [ ] `SessionProfile` v2 valida `categories`.
- [ ] `/mi-espacio` redirige a `/acceso` sin sesión y a `/admin` si es admin.
- [ ] Las islas no importan Supabase.
- [ ] Sin `any`, hex fuera de `global.css` ni `dark:`.
- [ ] 133 aserciones PGlite en verde.
- [ ] Landing con exactamente 2 `<script>` iniciales (`#vc-theme-boot` + reveal + loader) y ≤ 18 KB gzip de JS + CSS (≤ 130 KB gzip diferidos).

---

**Fin de la especificación 03.**



