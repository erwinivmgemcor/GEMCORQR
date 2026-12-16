-- =====================================================================
-- GEMCOR ERP — MRIF Material Budget Lock
-- Run once in the Supabase SQL Editor. Safe to run again.
--
-- Rule:   Material budget of a SOF = SOF Amount x (1 - target GP%) x material %
--         e.g. PO 100,000 -> 80,000 allowable cost -> 59,200 material budget (74%)
--         90% of the budget  = warning to Production and the Plant Manager
--         100% of the budget = new MRIF requests for that SOF are locked until approved
-- =====================================================================

-- 1) Settings (ratios + who can approve)
create table if not exists public.erp_mrif_budget_settings (
  key         text primary key,
  value       text,
  updated_by  text,
  updated_at  timestamptz default now()
);
insert into public.erp_mrif_budget_settings (key, value) values
  ('gp_pct',                '20'),
  ('material_pct',          '74'),
  ('warn_pct',              '90'),
  ('lock_pct',              '100'),
  ('approvers',             'YHET'),
  ('management_can_approve','no')
on conflict (key) do nothing;

-- 2) Approval requests (one row per "please open this SOF again")
create table if not exists public.erp_mrif_budget_requests (
  id             bigserial primary key,
  sof_no         text not null,
  jo_no          text,
  requested_by   text,
  requested_role text,
  department     text,
  reason         text,
  budget         numeric,
  used           numeric,
  request_value  numeric,
  pct            numeric,
  items          jsonb,
  status         text not null default 'PENDING',   -- PENDING | APPROVED | REJECTED | REVOKED
  decided_by     text,
  decided_at     timestamptz,
  decision_note  text,
  created_at     timestamptz default now()
);
create index if not exists erp_mrif_budget_requests_sof_idx    on public.erp_mrif_budget_requests (sof_no, status);
create index if not exists erp_mrif_budget_requests_status_idx on public.erp_mrif_budget_requests (status, created_at desc);

-- 3) Log (warnings, locks, requests, approvals, requests made under an approval)
create table if not exists public.erp_mrif_budget_log (
  id         bigserial primary key,
  event      text not null,       -- WARNING | LOCKED | REQUESTED | APPROVED | REJECTED | REVOKED | SUBMITTED_OVER_BUDGET
  sof_no     text,
  jo_no      text,
  doc_no     text,
  by_user    text,
  by_role    text,
  pct        numeric,
  budget     numeric,
  used       numeric,
  note       text,
  created_at timestamptz default now()
);
create index if not exists erp_mrif_budget_log_created_idx on public.erp_mrif_budget_log (created_at desc);
create index if not exists erp_mrif_budget_log_sof_idx     on public.erp_mrif_budget_log (sof_no, created_at desc);

-- 4) Access (same open policy pattern as the other ERP tables)
alter table public.erp_mrif_budget_settings enable row level security;
alter table public.erp_mrif_budget_requests enable row level security;
alter table public.erp_mrif_budget_log      enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'erp_mrif_budget_settings' and policyname = 'erp_mrif_budget_settings_all') then
    create policy erp_mrif_budget_settings_all on public.erp_mrif_budget_settings for all using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'erp_mrif_budget_requests' and policyname = 'erp_mrif_budget_requests_all') then
    create policy erp_mrif_budget_requests_all on public.erp_mrif_budget_requests for all using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'erp_mrif_budget_log' and policyname = 'erp_mrif_budget_log_all') then
    create policy erp_mrif_budget_log_all on public.erp_mrif_budget_log for all using (true) with check (true);
  end if;
end $$;

grant select, insert, update on public.erp_mrif_budget_settings to anon, authenticated;
grant select, insert, update on public.erp_mrif_budget_requests to anon, authenticated;
grant select, insert         on public.erp_mrif_budget_log      to anon, authenticated;
grant usage, select on sequence public.erp_mrif_budget_requests_id_seq to anon, authenticated;
grant usage, select on sequence public.erp_mrif_budget_log_id_seq      to anon, authenticated;

notify pgrst, 'reload schema';
