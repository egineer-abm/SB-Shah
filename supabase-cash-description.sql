-- S.B. Shah Daily Expense Ledger: add the cash source description column
-- Run in the Supabase SQL Editor as the project database owner.
-- Safe to run more than once.

begin;

alter table public.expense_days
  add column if not exists cash_description text not null default '';

-- Allow signed-in users to write the description through the Data API.
grant update (cash_description) on table public.expense_days to authenticated;
grant insert (cash_description) on table public.expense_days to authenticated;

commit;
