-- S.B. Shah Daily Expense Ledger: many cash receipts per day
-- Run in the Supabase SQL Editor as the project database owner.
-- Safe to run more than once.
--
-- Adds public.cash_receipts (one row per amount received) and copies each
-- existing single cash amount into it. The old expense_days.cash_received and
-- cash_description columns stay in place as legacy columns for one release.

begin;

-- Fail early if the base tables are missing.
do $$
begin
  if to_regclass('public.expense_days') is null then
    raise exception 'Required table public.expense_days does not exist';
  end if;
  if to_regclass('public.expenses') is null then
    raise exception 'Required table public.expenses does not exist';
  end if;
end;
$$;

create table if not exists public.cash_receipts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  day_id uuid not null references public.expense_days (id) on delete cascade,
  amount numeric(14, 2) not null check (amount > 0),
  source text not null default '',
  method text not null default 'Cash',
  reference text not null default '',
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists cash_receipts_day_idx on public.cash_receipts (day_id);
create index if not exists cash_receipts_user_idx on public.cash_receipts (user_id);

alter table public.cash_receipts enable row level security;

-- Least privilege: drop everything first, then grant only what the app uses.
revoke all privileges on table public.cash_receipts from public, anon, authenticated;

do $$
declare
  target_column text;
  grantee_name text;
begin
  for target_column in
    select column_name
    from information_schema.columns
    where table_schema = 'public' and table_name = 'cash_receipts'
  loop
    foreach grantee_name in array array['PUBLIC', 'anon', 'authenticated'] loop
      if grantee_name = 'PUBLIC' then
        execute format('revoke all privileges (%I) on table public.cash_receipts from PUBLIC', target_column);
      else
        execute format('revoke all privileges (%I) on table public.cash_receipts from %I', target_column, grantee_name);
      end if;
    end loop;
  end loop;
end;
$$;

grant usage on schema public to authenticated;
grant select on table public.cash_receipts to authenticated;
grant insert (user_id, day_id, amount, source, method, reference, description)
  on table public.cash_receipts to authenticated;
grant update (amount, source, method, reference, description)
  on table public.cash_receipts to authenticated;
grant delete on table public.cash_receipts to authenticated;

drop policy if exists cash_receipts_select_own on public.cash_receipts;
create policy cash_receipts_select_own on public.cash_receipts
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists cash_receipts_insert_own on public.cash_receipts;
create policy cash_receipts_insert_own on public.cash_receipts
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists cash_receipts_update_own on public.cash_receipts;
create policy cash_receipts_update_own on public.cash_receipts
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists cash_receipts_delete_own on public.cash_receipts;
create policy cash_receipts_delete_own on public.cash_receipts
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Same rule as expenses: a receipt may only point at your own day.
create or replace function public.enforce_receipt_day_owner()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
     or new.user_id is distinct from (select auth.uid()) then
    raise exception 'Receipt owner must match the authenticated user';
  end if;

  if not exists (
    select 1
    from public.expense_days as d
    where d.id = new.day_id
      and d.user_id = new.user_id
  ) then
    raise exception 'Receipt day must belong to the authenticated user';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_receipt_day_owner on public.cash_receipts;
create trigger trg_receipt_day_owner
  before insert or update of user_id, day_id on public.cash_receipts
  for each row
  execute function public.enforce_receipt_day_owner();

-- One-time copy of the legacy single amount. Runs only for days with no
-- receipt rows yet, so a second run changes nothing.
-- The owner trigger is switched off for this copy only, because the SQL Editor
-- has no logged-in user (auth.uid() is null). It is switched on again below.
alter table public.cash_receipts disable trigger trg_receipt_day_owner;

insert into public.cash_receipts (user_id, day_id, amount, source, method, reference, description)
select d.user_id,
       d.id,
       d.cash_received,
       coalesce(nullif(d.cash_description, ''), 'Migrated entry'),
       'Cash',
       '',
       d.cash_description
from public.expense_days as d
where d.cash_received > 0
  and not exists (
    select 1 from public.cash_receipts as r where r.day_id = d.id
  );

alter table public.cash_receipts enable trigger trg_receipt_day_owner;

commit;
