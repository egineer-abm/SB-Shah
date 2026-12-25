-- S.B. Shah Daily Expense Ledger: proof attachments (invoice / receipt / PDF)
-- Run in the Supabase SQL Editor as the project database owner.
-- Safe to run more than once.
--
-- Creates:
--   1. expenses.proof_note  (text reason when there is no file)
--   2. public.attachments   (metadata rows, owner-only)
--   3. storage bucket 'proofs' (private) and its owner-only policies

begin;

do $$
begin
  if to_regclass('public.expense_days') is null then
    raise exception 'Required table public.expense_days does not exist';
  end if;
  if to_regclass('public.expenses') is null then
    raise exception 'Required table public.expenses does not exist';
  end if;
  if to_regclass('public.cash_receipts') is null then
    raise exception 'Run supabase-cash-receipts.sql before this file';
  end if;
end;
$$;

-- ---------- 1. Proof note on expenses ----------
alter table public.expenses
  add column if not exists proof_note text not null default '';

grant insert (proof_note) on table public.expenses to authenticated;
grant update (proof_note) on table public.expenses to authenticated;

-- ---------- 2. Attachment metadata ----------
create table if not exists public.attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  day_id uuid not null references public.expense_days (id) on delete cascade,
  parent_type text not null check (parent_type in ('expense', 'receipt')),
  parent_id uuid not null,
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  created_at timestamptz not null default now()
);

create index if not exists attachments_day_idx on public.attachments (day_id);
create index if not exists attachments_parent_idx on public.attachments (parent_type, parent_id);

alter table public.attachments enable row level security;

revoke all privileges on table public.attachments from public, anon, authenticated;
do $$
declare
  target_column text;
  grantee_name text;
begin
  for target_column in
    select column_name
    from information_schema.columns
    where table_schema = 'public' and table_name = 'attachments'
  loop
    foreach grantee_name in array array['PUBLIC', 'anon', 'authenticated'] loop
      if grantee_name = 'PUBLIC' then
        execute format('revoke all privileges (%I) on table public.attachments from PUBLIC', target_column);
      else
        execute format('revoke all privileges (%I) on table public.attachments from %I', target_column, grantee_name);
      end if;
    end loop;
  end loop;
end;
$$;

grant select, delete on table public.attachments to authenticated;
grant insert (user_id, day_id, parent_type, parent_id, storage_path, file_name, mime_type, size_bytes)
  on table public.attachments to authenticated;

drop policy if exists attachments_select_own on public.attachments;
create policy attachments_select_own on public.attachments
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists attachments_insert_own on public.attachments;
create policy attachments_insert_own on public.attachments
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists attachments_delete_own on public.attachments;
create policy attachments_delete_own on public.attachments
  for delete to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.enforce_attachment_day_owner()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
     or new.user_id is distinct from (select auth.uid()) then
    raise exception 'Attachment owner must match the authenticated user';
  end if;

  if not exists (
    select 1
    from public.expense_days as d
    where d.id = new.day_id
      and d.user_id = new.user_id
  ) then
    raise exception 'Attachment day must belong to the authenticated user';
  end if;

  if new.parent_type = 'expense' and not exists (
    select 1 from public.expenses as e where e.id = new.parent_id and e.user_id = new.user_id
  ) then
    raise exception 'Attachment expense must belong to the authenticated user';
  end if;

  if new.parent_type = 'receipt' and not exists (
    select 1 from public.cash_receipts as r where r.id = new.parent_id and r.user_id = new.user_id
  ) then
    raise exception 'Attachment receipt must belong to the authenticated user';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_attachment_day_owner on public.attachments;
create trigger trg_attachment_day_owner
  before insert or update of user_id, day_id, parent_type, parent_id on public.attachments
  for each row
  execute function public.enforce_attachment_day_owner();

-- ---------- 3. Private storage bucket ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'proofs',
  'proofs',
  false,
  5242880,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists proofs_select_own on storage.objects;
create policy proofs_select_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'proofs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists proofs_insert_own on storage.objects;
create policy proofs_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'proofs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists proofs_delete_own on storage.objects;
create policy proofs_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'proofs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

commit;
