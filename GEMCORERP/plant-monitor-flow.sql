-- =====================================================================
-- GEMCOR ERP — Catmon Plant Monitoring: STATUS bawat department + COMMENTS ng lahat ng user
-- Patakbuhin sa Supabase SQL Editor (pagkatapos ng plant-monitor-table.sql). Ligtas patakbuhin nang paulit-ulit.
--
-- 1) st_<dept>  = status ng department sa isang line:  NA (hindi kasama) / PENDING / WIP / DONE
--    Kapag blangko, kinukuha ng system ang status mula sa dating data (petsa / remarks) — walang nasisira.
-- 2) erp_plant_comments = usapan sa bawat line (makikita ng lahat ng user)
-- =====================================================================

alter table public.erp_plant_lines add column if not exists st_prog text;
alter table public.erp_plant_lines add column if not exists st_mach text;
alter table public.erp_plant_lines add column if not exists st_fab  text;
alter table public.erp_plant_lines add column if not exists st_bus  text;
alter table public.erp_plant_lines add column if not exists st_pc   text;
alter table public.erp_plant_lines add column if not exists st_fa   text;
alter table public.erp_plant_lines add column if not exists st_wir  text;
alter table public.erp_plant_lines add column if not exists st_qc   text;
alter table public.erp_plant_lines add column if not exists st_done text;
alter table public.erp_plant_lines add column if not exists st_logi text;

create table if not exists public.erp_plant_comments (
  id           bigserial primary key,
  line_key     text not null,
  sof_no       text,
  jo_no        text,
  body         text not null,
  author       text,
  author_role  text,
  author_dept  text,
  for_dept     text,            -- para kaninong department (optional): Production, Engineering, QC, Logistics ...
  created_at   timestamptz not null default now()
);
create index if not exists erp_plant_comments_line_idx on public.erp_plant_comments (line_key, created_at desc);
create index if not exists erp_plant_comments_at_idx   on public.erp_plant_comments (created_at desc);

alter table public.erp_plant_comments enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'erp_plant_comments' and policyname = 'erp_plant_comments_all') then
    create policy erp_plant_comments_all on public.erp_plant_comments
      for all to anon, authenticated using (true) with check (true);
  end if;
end $$;
grant select, insert, delete on public.erp_plant_comments to anon, authenticated;
grant usage, select on sequence public.erp_plant_comments_id_seq to anon, authenticated;

notify pgrst, 'reload schema';
