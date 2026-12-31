const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const sql = fs.readFileSync(path.join(root, 'db-migrations', '20261225_ledger_hardening.sql'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

test('frontend RPC calls are defined by the ledger hardening migration', () => {
  const functions = [
    'save_expense',
    'save_cash_receipt',
    'save_expense_day_opening_balance',
    'delete_ledger_entry',
    'delete_proof_attachment',
    'delete_expense_day',
    'queue_unlinked_proof_cleanup'
  ];
  for (const name of functions) {
    assert.match(app, new RegExp(`rpc\\([\"']${name}[\"']`), `app should call ${name}`);
    assert.match(sql, new RegExp(`create or replace function public\\.${name}\\(`), `migration should define ${name}`);
  }
});

test('migration protects per-user dates and restores the opening balance after deleting the first day', () => {
  assert.match(sql, /create unique index if not exists expense_days_user_date_unique[\s\S]*on public\.expense_days \(user_id, day_date\)/i);
  assert.match(sql, /if was_first_day then[\s\S]*set previous_balance = opening_balance[\s\S]*perform public\.recalculate_expense_day_balances\(\)/i);
});
