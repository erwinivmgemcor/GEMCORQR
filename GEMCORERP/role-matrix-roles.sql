-- =====================================================================
-- GEMCOR ERP — Bagong login roles (Engineering, Logistics, QC, QCAS, HR, GPI-IVM)
-- Patakbuhin sa Supabase SQL Editor. Ligtas patakbuhin nang paulit-ulit.
--
-- PART A  — tingnan kung may rule sa database na pumipigil sa bagong role (walang binabago)
-- PART B  — tanggalin ang CHECK constraint sa users.roles kung meron (para tanggapin ang bagong role)
-- =====================================================================

-- ---------- PART A: DIAGNOSTIC (read-only) ----------
-- A1. CHECK constraints sa users table na nakakabit sa roles
select conname as constraint_name, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.users'::regclass and contype = 'c'
  and pg_get_constraintdef(oid) ilike '%role%';

-- A2. Mga function na may naka-hardcode na role names (kung may lumabas dito, ipadala ang laman)
select p.proname as function_name
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('verify_user', 'admin_upsert_user')
  and (p.prosrc ilike '%''procurement''%' or p.prosrc ilike '%''finance''%');

-- ---------- PART B: tanggalin ang role CHECK constraint (kung meron) ----------
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.users'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.users drop constraint %I', c.conname);
    raise notice 'Dropped role check constraint: %', c.conname;
  end loop;
end $$;

notify pgrst, 'reload schema';
