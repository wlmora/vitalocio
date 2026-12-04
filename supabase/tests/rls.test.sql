-- supabase/tests/rls.test.sql
-- Fuente: docs/specs/02-datos-auth-y-admin.md §10.7 Pruebas RLS obligatorias
-- Ejecutar con: npm run test db  (supabase test db)
begin;
set local role authenticated;
set local request.jwt.claims =
  '{"sub":"<uuid-user>","role":"authenticated","email":"user@example.com"}';

select count(*) from public.profiles;        -- 1 (solo el propio)
select count(*) from public.services;        -- 0
select count(*) from public.bookings;        -- 0
update public.profiles set role = 'admin';   -- 0 filas
rollback;
