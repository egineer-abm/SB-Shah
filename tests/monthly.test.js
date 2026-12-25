const test = require('node:test');
const assert = require('node:assert/strict');
const Monthly = require('../js/monthly.js');

function buildDays() {
  return [
    {
      id: 'd1',
      day_date: '2026-09-01',
      previous_balance: 1000,
      receipts: [
        { id: 'r1', amount: 400, source: 'SB Shah (Cash)', method: 'Cash', created_at: '2026-09-01T08:00:00Z' },
        { id: 'r2', amount: 100, source: 'Home', method: 'Bank transfer', created_at: '2026-09-01T09:00:00Z' }
      ],
      expenses: [
        { id: 'e1', sr_no: 1, particular: 'Diesel', site: 'Site A', amount: 200, paid_by: 'SB Shah' },
        { id: 'e2', sr_no: 2, particular: 'Tea', site: 'Site B', amount: 50, paid_by: 'Moazam' }
      ]
    },
    {
      id: 'd2',
      day_date: '2026-09-02',
      previous_balance: 1450,
      receipts: [],
      expenses: [
        { id: 'e3', sr_no: 1, particular: 'Steel', site: 'Site A', amount: 300, paid_by: 'SB Shah' }
      ]
    },
    {
      id: 'd3',
      day_date: '2026-10-01',
      previous_balance: 1450,
      receipts: [{ id: 'r3', amount: 10, source: 'Other', created_at: '2026-10-01T08:00:00Z' }],
      expenses: []
    }
  ];
}

test('totals for one month ignore other months', () => {
  const totals = Monthly.monthTotals(buildDays(), '2026-09');
  assert.equal(totals.opening, 1000);
  assert.equal(totals.receipts, 500);
  assert.equal(totals.funding, 500);
  assert.equal(totals.expenses, 550);
  assert.equal(totals.closing, 1450);
  assert.equal(totals.days, 2);
  assert.equal(totals.entries, 3);
});

test('expense-only rows match the reference layout and day running balance', () => {
  const rows = Monthly.monthRows(buildDays(), '2026-09', { includeReceipts: false });
  assert.deepEqual(rows.map((r) => r.particular), ['Diesel', 'Tea', 'Steel']);
  assert.deepEqual(rows.map((r) => r.balance), [1500, 1450, 1450]);
  assert.equal(rows.every((r) => r.date.slice(0, 7) === '2026-09'), true);
});

test('receipt and funding rows are added when requested', () => {
  const rows = Monthly.monthRows(buildDays(), '2026-09', { includeReceipts: true });
  assert.deepEqual(rows.map((r) => r.kind), ['receipt', 'receipt', 'funding', 'expense', 'expense', 'funding', 'expense']);
  assert.deepEqual(rows.map((r) => r.balance), [1400, 1500, 1700, 1500, 1450, 1750, 1450]);
  assert.equal(rows[0].particular, 'SB Shah (Cash) · Cash');
});

test('all days scope includes every month', () => {
  const totals = Monthly.monthTotals(buildDays(), 'all');
  assert.equal(totals.days, 3);
  assert.equal(totals.opening, 1000);
  assert.equal(totals.closing, 1460);
});

test('an empty scope returns zero totals and no rows', () => {
  assert.deepEqual(Monthly.monthTotals(buildDays(), '2025-01'), {
    opening: 0, receipts: 0, funding: 0, expenses: 0, closing: 0, days: 0, entries: 0
  });
  assert.deepEqual(Monthly.monthRows(buildDays(), '2025-01'), []);
});

test('month labels read like the reference workbook', () => {
  assert.equal(Monthly.monthLabel('2026-09'), 'September 2026');
  assert.equal(Monthly.monthLabel('all'), 'All days');
});
