-- ============================================================
-- GEMCOR ERP — PAPERLESS PRF APPROVAL  (CL-014 · release 1.5.0)
-- Requestor e-signature  ->  Head (Noted By)  ->  Plant Manager (Approved By)
--
-- Patakbuhin ISANG BESES sa Supabase SQL Editor. Ligtas ulitin ang lahat
-- maliban sa "legacy backfill" na kusang tumatakbo lang sa unang run.
-- Gumagana ito kasama ang kasalukuyang erp_create_prf (hindi ito binabago):
-- ang bagong PRF ay kusang nagiging PENDING_HEAD dahil sa default ng column.
-- ============================================================

-- 1) Mga column sa prf_documents + backfill ng mga lumang PRF ---------------------------
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'prf_documents' and column_name = 'approval_status') then

    alter table public.prf_documents
      add column approval_status text not null default 'PENDING_HEAD',
      add column approval_legacy boolean not null default false;

    -- Lahat ng PRF na umiiral ngayon ay pinirmahan pa sa papel -> ituring na APPROVED (legacy).
    -- Hindi sila hihingan ng e-signature at hindi mahaharang ang kasalukuyan nilang proseso.
    update public.prf_documents
       set approval_status = 'APPROVED', approval_legacy = true;
  end if;
end $$;

alter table public.prf_documents
  add column if not exists requester_signature text,
  add column if not exists requester_signed_at timestamptz,
  add column if not exists head_signature text,
  add column if not exists head_approved_at timestamptz,
  add column if not exists head_approved_by text,
  add column if not exists pm_signature text,
  add column if not exists pm_approved_at timestamptz,
  add column if not exists pm_approved_by text,
  add column if not exists approval_note text,
  add column if not exists rejected_stage text,
  add column if not exists approval_decided_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'prf_documents_approval_status_chk') then
    alter table public.prf_documents
      add constraint prf_documents_approval_status_chk
      check (approval_status in ('PENDING_HEAD', 'PENDING_PM', 'APPROVED', 'REJECTED'));
  end if;
end $$;

create index if not exists prf_documents_approval_status_idx on public.prf_documents (approval_status);

-- 2) Mga approver (usernames, puwedeng higit sa isa, pinaghiwalay ng comma) --------------
create table if not exists public.erp_prf_settings (
  key         text primary key,
  value       text,
  updated_by  text,
  updated_at  timestamptz default now()
);
insert into public.erp_prf_settings (key, value) values ('head', ''), ('plant_manager', '')
  on conflict (key) do nothing;

-- 3) Log ng bawat desisyon (approve / reject / reset) -------------------------------------
create table if not exists public.erp_prf_approvals (
  id          bigserial primary key,
  prf_id      bigint,
  prf_no      text,
  stage       text,          -- REQUESTER | HEAD | PM
  decision    text,          -- SIGNED | APPROVED | REJECTED | RESET
  by_user     text,
  by_name     text,
  signature   text,
  note        text,
  created_at  timestamptz default now()
);
create index if not exists erp_prf_approvals_prf_idx on public.erp_prf_approvals (prf_id);

-- 4) Access: kapareho ng ibang ERP table (anon key ang gamit ng app) -----------------------
alter table public.erp_prf_settings  enable row level security;
alter table public.erp_prf_approvals enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'erp_prf_settings' and policyname = 'erp_prf_settings_all') then
    create policy erp_prf_settings_all on public.erp_prf_settings for all to anon, authenticated using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'erp_prf_approvals' and policyname = 'erp_prf_approvals_all') then
    create policy erp_prf_approvals_all on public.erp_prf_approvals for all to anon, authenticated using (true) with check (true);
  end if;
end $$;

grant select, insert, update, delete on public.erp_prf_settings  to anon, authenticated;
grant select, insert, update, delete on public.erp_prf_approvals to anon, authenticated;
grant usage, select on sequence public.erp_prf_approvals_id_seq to anon, authenticated;

-- 5) Database rule: sumusunod ang approval sa tamang ayos ---------------------------------
--    Requestor pirma  ->  Head  ->  Plant Manager. Hindi puwedeng laktawan kahit may gumamit ng ibang paraan.
create or replace function public.erp_prf_approval_guard()
returns trigger
language plpgsql
as $$
begin
  -- Head: kailangan munang may pirma ang requestor
  if new.head_approved_at is not null and old.head_approved_at is null then
    if new.requester_signature is null or length(new.requester_signature) < 50 then
      raise exception 'PRF %: the requestor must sign before the Head can approve.', new.prf_no;
    end if;
  end if;

  -- Plant Manager: kailangan munang mag-approve ang Head
  if new.pm_approved_at is not null and old.pm_approved_at is null then
    if new.head_approved_at is null or new.head_signature is null then
      raise exception 'PRF %: the Head must approve before the Plant Manager.', new.prf_no;
    end if;
  end if;

  -- Hindi puwedeng gawing APPROVED kung kulang ang pirma (maliban sa legacy)
  if new.approval_status = 'APPROVED' and old.approval_status is distinct from 'APPROVED' and coalesce(new.approval_legacy, false) = false then
    if new.pm_approved_at is null or new.pm_signature is null or new.head_approved_at is null then
      raise exception 'PRF %: cannot be APPROVED without the Head and Plant Manager signatures.', new.prf_no;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_erp_prf_approval_guard on public.prf_documents;
create trigger trg_erp_prf_approval_guard
  before update on public.prf_documents
  for each row execute function public.erp_prf_approval_guard();

-- ============================================================
-- Pagkatapos: i-upload ang mga file (tingnan ang CHANGELOG CL-014),
-- tapos sa PRF Monitor -> "Approvers" ilagay ang username ng Head at ng Plant Manager.
-- ============================================================
