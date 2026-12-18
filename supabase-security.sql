-- S.B. Shah Daily Expense Ledger: least-privilege Supabase security setup
-- Run in the Supabase SQL Editor as the project database owner.
-- This script changes permissions/policies/triggers only; it inserts or deletes no data.
-- Read SUPABASE_SECURITY_GUIDE.md before running, especially the policy replacement note.

begin;

-- Fail early with a clear message if this script is run against the wrong project/schema.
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

-- Remove all existing policies from these app-owned tables. PostgreSQL combines
-- permissive policies with OR, so leaving an older broad policy could bypass the
-- owner-only rules below. See the guide before running if other apps use these tables.
do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('expense_days', 'expenses')
  loop
    execute format(
      'drop policy %I on %I.%I',
      existing_policy.policyname,
      existing_policy.schemaname,
      existing_policy.tablename
    );
  end loop;
end;
$$;

alter table public.expense_days enable row level security;
alter table public.expenses enable row level security;

-- Remove previous table-level grants. Also clear column-level grants, which are
-- separate PostgreSQL privileges and are not necessarily removed by table revokes.
revoke all privileges on table public.expense_days from public, anon, authenticated;
revoke all privileges on table public.expenses from public, anon, authenticated;

do $$
declare
  target_table text;
  target_column text;
  grantee_name text;
begin
  foreach target_table in array array['expense_days', 'expenses'] loop
    for target_column in
      select column_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = target_table
    loop
      foreach grantee_name in array array['PUBLIC', 'anon', 'authenticated'] loop
        if grantee_name = 'PUBLIC' then
          execute format(
            'revoke all privileges (%I) on table public.%I from PUBLIC',
            target_column,
            target_table
          );
        else
          execute format(
            'revoke all privileges (%I) on table public.%I from %I',
            target_column,
            target_table,
            grantee_name
          );
        end if;
      end loop;
    end loop;
  end loop;
end;
$$;

grant usage on schema public to authenticated;

-- The app reads both tables, creates expense days, and edits their opening values.
-- It has no day-delete UI, so no DELETE grant or policy is given for expense_days.
grant select on table public.expense_days to authenticated;
grant insert (user_id, day_date, previous_balance, cash_received, cash_description)
  on table public.expense_days to authenticated;
grant update (previous_balance, cash_received, cash_description)
  on table public.expense_days to authenticated;

-- The app reads, creates, edits, and removes expense rows. Ownership, day linkage,
-- and sequence numbers cannot be changed after insertion through the public API.
grant select, delete on table public.expenses to authenticated;
grant insert (user_id, day_id, sr_no, particular, site, amount, paid_by, signature)
  on table public.expenses to authenticated;
grant update (particular, site, amount, paid_by, signature)
  on table public.expenses to authenticated;

-- Each signed-in user can only see, create, and update their own daily rows.
create policy expense_days_select_own on public.expense_days
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy expense_days_insert_own on public.expense_days
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy expense_days_update_own on public.expense_days
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Expense rows have their own owner policy for every operation the app supports.
create policy expenses_select_own on public.expenses
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy expenses_insert_own on public.expenses
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy expenses_update_own on public.expenses
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy expenses_delete_own on public.expenses
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Prevent an authenticated user from linking their expense to another user's day.
-- This trigger runs as the caller, and its SELECT sees only days allowed by the
-- owner-only expense_days policy. Service-role/admin data jobs should be reviewed
-- separately; this trigger intentionally requires a signed-in Supabase user.
create or replace function public.enforce_expense_day_owner()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
     or new.user_id is distinct from (select auth.uid()) then
    raise exception 'Expense owner must match the authenticated user';
  end if;

  if not exists (
    select 1
    from public.expense_days as d
    where d.id = new.day_id
      and d.user_id = new.user_id
  ) then
    raise exception 'Expense day must belong to the authenticated user';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_expense_day_owner on public.expenses;
create trigger trg_expense_day_owner
  before insert or update of user_id, day_id on public.expenses
  for each row
  execute function public.enforce_expense_day_owner();

commit;
