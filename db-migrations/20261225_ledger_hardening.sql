begin;

do $$
begin
  if to_regclass('public.expense_days') is null
     or to_regclass('public.expenses') is null
     or to_regclass('public.cash_receipts') is null
     or to_regclass('public.attachments') is null then
    raise exception 'Run the base, cash receipt, and attachment SQL scripts before this migration';
  end if;

  if exists (
    select 1
    from public.expense_days
    group by user_id, day_date
    having count(*) > 1
  ) then
    raise exception 'Duplicate ledger dates exist for a user; resolve them before applying this migration';
  end if;
end;
$$;

create unique index if not exists expense_days_user_date_unique
  on public.expense_days (user_id, day_date);

create table if not exists public.proof_cleanup_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  storage_path text not null unique,
  created_at timestamptz not null default now()
);

alter table public.proof_cleanup_queue enable row level security;
revoke all privileges on table public.proof_cleanup_queue from public, anon, authenticated;
grant select, delete on table public.proof_cleanup_queue to authenticated;

drop policy if exists proof_cleanup_queue_select_own on public.proof_cleanup_queue;
create policy proof_cleanup_queue_select_own on public.proof_cleanup_queue
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists proof_cleanup_queue_delete_own on public.proof_cleanup_queue;
create policy proof_cleanup_queue_delete_own on public.proof_cleanup_queue
  for delete to authenticated using ((select auth.uid()) = user_id);

create or replace function public.recalculate_expense_day_balances()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  ledger_day record;
  carry_balance numeric(14, 2);
  first_day boolean := true;
  changed_count integer := 0;
begin
  if actor_id is null then
    raise exception 'A signed-in user is required';
  end if;

  for ledger_day in
    select d.id,
           d.previous_balance,
           coalesce((
             select sum(r.amount)
             from public.cash_receipts as r
             where r.day_id = d.id and r.user_id = actor_id
           ), 0) as receipts,
           coalesce((
             select sum(e.amount)
             from public.expenses as e
             where e.day_id = d.id and e.user_id = actor_id and e.paid_by = 'SB Shah'
           ), 0) as funding,
           coalesce((
             select sum(e.amount)
             from public.expenses as e
             where e.day_id = d.id and e.user_id = actor_id
           ), 0) as paid
    from public.expense_days as d
    where d.user_id = actor_id
    order by d.day_date, d.id
  loop
    if first_day then
      update public.expense_days
      set cash_received = ledger_day.receipts
      where id = ledger_day.id and user_id = actor_id
        and abs(coalesce(cash_received, 0) - ledger_day.receipts) >= 0.005;
      if found then changed_count := changed_count + 1; end if;
      carry_balance := ledger_day.previous_balance;
      first_day := false;
    else
      update public.expense_days
      set previous_balance = carry_balance,
          cash_received = ledger_day.receipts
      where id = ledger_day.id and user_id = actor_id
        and (abs(previous_balance - carry_balance) >= 0.005
          or abs(coalesce(cash_received, 0) - ledger_day.receipts) >= 0.005);
      if found then changed_count := changed_count + 1; end if;
    end if;
    carry_balance := carry_balance + ledger_day.receipts + ledger_day.funding - ledger_day.paid;
  end loop;

  return changed_count;
end;
$$;

create or replace function public.recalculate_after_ledger_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    perform public.recalculate_expense_day_balances();
  end if;
  return null;
end;
$$;

drop trigger if exists trg_recalculate_after_expense_change on public.expenses;
create trigger trg_recalculate_after_expense_change
  after insert or update or delete on public.expenses
  for each statement execute function public.recalculate_after_ledger_change();

drop trigger if exists trg_recalculate_after_receipt_change on public.cash_receipts;
create trigger trg_recalculate_after_receipt_change
  after insert or update or delete on public.cash_receipts
  for each statement execute function public.recalculate_after_ledger_change();

drop trigger if exists trg_recalculate_after_day_insert on public.expense_days;
create trigger trg_recalculate_after_day_insert
  after insert on public.expense_days
  for each statement execute function public.recalculate_after_ledger_change();

create or replace function public.insert_ledger_attachments(
  p_day_id uuid,
  p_parent_type text,
  p_parent_id uuid,
  p_files jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  file_row jsonb;
  file_path text;
  file_type text;
  file_size bigint;
begin
  if actor_id is null then raise exception 'A signed-in user is required'; end if;
  if p_files is null or p_files = 'null'::jsonb then return; end if;
  if jsonb_typeof(p_files) <> 'array' then raise exception 'Proof files must be an array'; end if;
  if p_parent_type is null or p_parent_type not in ('expense', 'receipt') then raise exception 'Unsupported proof owner'; end if;

  for file_row in select value from jsonb_array_elements(p_files)
  loop
    file_path := file_row->>'storage_path';
    file_type := file_row->>'mime_type';
    file_size := (file_row->>'size_bytes')::bigint;
    if file_path is null or file_type is null or file_size is null
       or split_part(file_path, '/', 1) <> actor_id::text
       or split_part(file_path, '/', 2) <> p_day_id::text then
      raise exception 'Proof file path does not belong to this user and day';
    end if;
    if file_type not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
       or file_size <= 0 or file_size > 5242880 then
      raise exception 'Proof file type or size is not allowed';
    end if;

    insert into public.attachments (
      user_id, day_id, parent_type, parent_id, storage_path, file_name, mime_type, size_bytes
    ) values (
      actor_id, p_day_id, p_parent_type, p_parent_id, file_path,
      file_row->>'file_name', file_type, file_size
    );
  end loop;
end;
$$;

create or replace function public.queue_unlinked_proof_cleanup(p_files jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  file_row jsonb;
  queued_count integer := 0;
  file_path text;
begin
  if actor_id is null then raise exception 'A signed-in user is required'; end if;
  if p_files is null or jsonb_typeof(p_files) <> 'array' then raise exception 'Proof files must be an array'; end if;
  for file_row in select value from jsonb_array_elements(p_files)
  loop
    file_path := file_row->>'storage_path';
    if split_part(file_path, '/', 1) <> actor_id::text then
      raise exception 'Proof file path does not belong to this user';
    end if;
    insert into public.proof_cleanup_queue (user_id, storage_path)
    values (actor_id, file_path) on conflict (storage_path) do nothing;
    queued_count := queued_count + 1;
  end loop;
  return queued_count;
end;
$$;

create or replace function public.save_expense(
  p_expense_id uuid,
  p_day_id uuid,
  p_particular text,
  p_site text,
  p_amount numeric,
  p_paid_by text,
  p_signature text,
  p_proof_note text,
  p_files jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  expense_id uuid := p_expense_id;
  sequence_number integer;
  current_day_id uuid;
begin
  if actor_id is null then raise exception 'A signed-in user is required'; end if;
  if nullif(btrim(p_particular), '') is null then raise exception 'Particular is required'; end if;
  if nullif(btrim(p_site), '') is null then raise exception 'Site is required'; end if;
  if p_amount is null or p_amount <= 0 or p_amount::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'Amount must be a finite value greater than zero';
  end if;
  if p_paid_by is null or p_paid_by not in ('Moazam', 'SB Shah') then raise exception 'Paid by value is invalid'; end if;
  if p_signature is null or p_signature not in ('Signed', 'Pending') then raise exception 'Signature value is invalid'; end if;
  perform 1 from public.expense_days as d where d.id = p_day_id and d.user_id = actor_id for update;
  if not found then raise exception 'Day was not found in this account'; end if;

  if expense_id is null then
    select coalesce(max(e.sr_no), 0) + 1 into sequence_number
    from public.expenses as e where e.day_id = p_day_id and e.user_id = actor_id;
    insert into public.expenses (
      user_id, day_id, sr_no, particular, site, amount, paid_by, signature, proof_note
    ) values (
      actor_id, p_day_id, sequence_number, btrim(p_particular), btrim(p_site),
      p_amount, p_paid_by, p_signature, coalesce(btrim(p_proof_note), '')
    ) returning id into expense_id;
  else
    select e.day_id into current_day_id
    from public.expenses as e where e.id = expense_id and e.user_id = actor_id for update;
    if not found or current_day_id <> p_day_id then raise exception 'Expense was not found in this day'; end if;
    update public.expenses
    set particular = btrim(p_particular), site = btrim(p_site), amount = p_amount,
        paid_by = p_paid_by, signature = p_signature, proof_note = coalesce(btrim(p_proof_note), '')
    where id = expense_id and user_id = actor_id;
  end if;

  perform public.insert_ledger_attachments(p_day_id, 'expense', expense_id, p_files);
  if length(btrim(coalesce(p_proof_note, ''))) < 3 and not exists (
    select 1 from public.attachments as a
    where a.user_id = actor_id and a.parent_type = 'expense' and a.parent_id = expense_id
  ) then raise exception 'An expense needs a proof file or a note of at least three characters'; end if;
  return expense_id;
end;
$$;

create or replace function public.save_cash_receipt(
  p_receipt_id uuid,
  p_day_id uuid,
  p_amount numeric,
  p_source text,
  p_method text,
  p_reference text,
  p_description text,
  p_files jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  receipt_id uuid := p_receipt_id;
  current_day_id uuid;
begin
  if actor_id is null then raise exception 'A signed-in user is required'; end if;
  if p_amount is null or p_amount <= 0 or p_amount::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'Amount must be a finite value greater than zero';
  end if;
  if nullif(btrim(p_source), '') is null then raise exception 'Received from is required'; end if;
  perform 1 from public.expense_days as d where d.id = p_day_id and d.user_id = actor_id for update;
  if not found then raise exception 'Day was not found in this account'; end if;

  if receipt_id is null then
    insert into public.cash_receipts (
      user_id, day_id, amount, source, method, reference, description
    ) values (
      actor_id, p_day_id, p_amount, btrim(p_source), coalesce(nullif(btrim(p_method), ''), 'Cash'),
      coalesce(btrim(p_reference), ''), coalesce(btrim(p_description), '')
    ) returning id into receipt_id;
  else
    select r.day_id into current_day_id
    from public.cash_receipts as r where r.id = receipt_id and r.user_id = actor_id for update;
    if not found or current_day_id <> p_day_id then raise exception 'Receipt was not found in this day'; end if;
    update public.cash_receipts
    set amount = p_amount, source = btrim(p_source), method = coalesce(nullif(btrim(p_method), ''), 'Cash'),
        reference = coalesce(btrim(p_reference), ''), description = coalesce(btrim(p_description), '')
    where id = receipt_id and user_id = actor_id;
  end if;

  perform public.insert_ledger_attachments(p_day_id, 'receipt', receipt_id, p_files);
  if length(btrim(coalesce(p_description, ''))) < 3 and not exists (
    select 1 from public.attachments as a
    where a.user_id = actor_id and a.parent_type = 'receipt' and a.parent_id = receipt_id
  ) then raise exception 'A receipt needs a proof file or a note of at least three characters'; end if;
  return receipt_id;
end;
$$;

create or replace function public.save_expense_day_opening_balance(p_day_id uuid, p_balance numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
begin
  if actor_id is null then raise exception 'A signed-in user is required'; end if;
  if p_balance is null or p_balance < 0 or p_balance::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'Opening balance must be a finite value of zero or greater';
  end if;
  if exists (
    select 1 from public.expense_days as d
    where d.user_id = actor_id and d.day_date < (
      select target.day_date from public.expense_days as target
      where target.id = p_day_id and target.user_id = actor_id
    )
  ) then raise exception 'Only the earliest ledger day can set the opening balance'; end if;
  update public.expense_days set previous_balance = p_balance
  where id = p_day_id and user_id = actor_id;
  if not found then raise exception 'Day was not found in this account'; end if;
  perform public.recalculate_expense_day_balances();
end;
$$;

create or replace function public.delete_ledger_entry(p_entry_type text, p_entry_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  entry_day_id uuid;
begin
  if actor_id is null then raise exception 'A signed-in user is required'; end if;
  if p_entry_type not in ('expense', 'receipt') then raise exception 'Unsupported ledger entry type'; end if;

  if p_entry_type = 'expense' then
    select e.day_id into entry_day_id from public.expenses as e
    where e.id = p_entry_id and e.user_id = actor_id;
  else
    select r.day_id into entry_day_id from public.cash_receipts as r
    where r.id = p_entry_id and r.user_id = actor_id;
  end if;
  if entry_day_id is null then return jsonb_build_object('deleted', false); end if;
  perform 1 from public.expense_days as d where d.id = entry_day_id and d.user_id = actor_id for update;
  if not found then return jsonb_build_object('deleted', false); end if;
  if p_entry_type = 'expense' then
    perform 1 from public.expenses as e where e.id = p_entry_id and e.user_id = actor_id for update;
  else
    perform 1 from public.cash_receipts as r where r.id = p_entry_id and r.user_id = actor_id for update;
  end if;
  if not found then return jsonb_build_object('deleted', false); end if;

  insert into public.proof_cleanup_queue (user_id, storage_path)
  select actor_id, a.storage_path
  from public.attachments as a
  where a.user_id = actor_id and a.parent_type = p_entry_type and a.parent_id = p_entry_id
  on conflict (storage_path) do nothing;
  delete from public.attachments
  where user_id = actor_id and parent_type = p_entry_type and parent_id = p_entry_id;

  if p_entry_type = 'expense' then
    delete from public.expenses where id = p_entry_id and user_id = actor_id;
  else
    delete from public.cash_receipts where id = p_entry_id and user_id = actor_id;
  end if;
  return jsonb_build_object('deleted', true);
end;
$$;

create or replace function public.delete_proof_attachment(p_attachment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  parent_day_id uuid;
  storage_path_value text;
  removed_id uuid;
begin
  if actor_id is null then raise exception 'A signed-in user is required'; end if;
  select a.day_id into parent_day_id from public.attachments as a
  where a.id = p_attachment_id and a.user_id = actor_id;
  if parent_day_id is null then return jsonb_build_object('deleted', false); end if;
  perform 1 from public.expense_days as d where d.id = parent_day_id and d.user_id = actor_id for update;
  if not found then return jsonb_build_object('deleted', false); end if;
  select a.storage_path into storage_path_value from public.attachments as a
  where a.id = p_attachment_id and a.user_id = actor_id for update;
  if storage_path_value is null then return jsonb_build_object('deleted', false); end if;
  insert into public.proof_cleanup_queue (user_id, storage_path)
  values (actor_id, storage_path_value)
  on conflict (storage_path) do nothing;
  delete from public.attachments where id = p_attachment_id and user_id = actor_id returning id into removed_id;
  return jsonb_build_object('deleted', removed_id is not null);
end;
$$;

revoke all on function public.recalculate_expense_day_balances() from public, anon;
grant execute on function public.recalculate_expense_day_balances() to authenticated;
revoke all on function public.recalculate_after_ledger_change() from public, anon, authenticated;
revoke all on function public.insert_ledger_attachments(uuid, text, uuid, jsonb) from public, anon;
grant execute on function public.insert_ledger_attachments(uuid, text, uuid, jsonb) to authenticated;
revoke all on function public.queue_unlinked_proof_cleanup(jsonb) from public, anon;
grant execute on function public.queue_unlinked_proof_cleanup(jsonb) to authenticated;
revoke all on function public.save_expense(uuid, uuid, text, text, numeric, text, text, text, jsonb) from public, anon;
grant execute on function public.save_expense(uuid, uuid, text, text, numeric, text, text, text, jsonb) to authenticated;
revoke all on function public.save_cash_receipt(uuid, uuid, numeric, text, text, text, text, jsonb) from public, anon;
grant execute on function public.save_cash_receipt(uuid, uuid, numeric, text, text, text, text, jsonb) to authenticated;
revoke all on function public.save_expense_day_opening_balance(uuid, numeric) from public, anon;
grant execute on function public.save_expense_day_opening_balance(uuid, numeric) to authenticated;
revoke all on function public.delete_ledger_entry(text, uuid) from public, anon;
grant execute on function public.delete_ledger_entry(text, uuid) to authenticated;
revoke all on function public.delete_proof_attachment(uuid) from public, anon;
grant execute on function public.delete_proof_attachment(uuid) to authenticated;
revoke delete on table public.expenses, public.cash_receipts, public.attachments from authenticated;

create or replace function public.delete_expense_day(p_day_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  opening_balance numeric(14, 2);
  was_first_day boolean;
  next_day_id uuid;
  removed_day_id uuid;
begin
  if actor_id is null then
    raise exception 'A signed-in user is required';
  end if;

  select d.previous_balance,
         not exists (
           select 1 from public.expense_days as earlier
           where earlier.user_id = actor_id and earlier.day_date < d.day_date
         )
  into opening_balance, was_first_day
  from public.expense_days as d
  where d.id = p_day_id and d.user_id = actor_id
  for update;

  if not found then
    return jsonb_build_object('deleted', false);
  end if;

  insert into public.proof_cleanup_queue (user_id, storage_path)
  select actor_id, a.storage_path
  from public.attachments as a
  where a.day_id = p_day_id and a.user_id = actor_id
  on conflict (storage_path) do nothing;

  delete from public.attachments where day_id = p_day_id and user_id = actor_id;
  delete from public.cash_receipts where day_id = p_day_id and user_id = actor_id;
  delete from public.expenses where day_id = p_day_id and user_id = actor_id;
  delete from public.expense_days where id = p_day_id and user_id = actor_id returning id into removed_day_id;

  if removed_day_id is null then
    raise exception 'The selected day could not be deleted';
  end if;

  if was_first_day then
    select id into next_day_id
    from public.expense_days
    where user_id = actor_id
    order by day_date, id
    limit 1;

    if next_day_id is not null then
      update public.expense_days
      set previous_balance = opening_balance
      where id = next_day_id and user_id = actor_id;
    end if;
  end if;

  perform public.recalculate_expense_day_balances();
  return jsonb_build_object('deleted', true);
end;
$$;

revoke all on function public.delete_expense_day(uuid) from public, anon;
grant execute on function public.delete_expense_day(uuid) to authenticated;

commit;
