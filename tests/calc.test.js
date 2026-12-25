const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('../js/calc.js');

function day(overrides) {
  return {
    previous_balance: 0,
    receipts: [],
    expenses: [],
    ...overrides
  };
}

test('calculates a day with several receipts', () => {
  const result = Calc.calc(day({
    previous_balance: 1000,
    receipts: [
      { id: 'a', amount: 200, created_at: '2026-09-01T08:00:00Z' },
      { id: 'b', amount: 300, created_at: '2026-09-01T09:00:00Z' }
    ],
    expenses: [
      { id: 'e1', sr_no: 1, amount: 150, paid_by: 'SB Shah' },
      { id: 'e2', sr_no: 2, amount: 50, paid_by: 'Moazam' }
    ]
  }));

  assert.equal(result.received, 500);
  assert.equal(result.sb, 150);
  assert.equal(result.mo, 50);
  assert.equal(result.avail, 1650);
  assert.equal(result.paid, 200);
  assert.equal(result.closing, 1450);
  assert.deepEqual(result.running, [1500, 1450]);
});

test('a day with no receipts keeps the previous balance', () => {
  const result = Calc.calc(day({ previous_balance: 500, expenses: [{ sr_no: 1, amount: 100, paid_by: 'SB Shah' }] }));
  assert.equal(result.received, 0);
  assert.equal(result.avail, 600);
  assert.equal(result.closing, 500);
});

test('legacy day without receipt rows uses cash_received', () => {
  const result = Calc.calc({ previous_balance: 100, cash_received: 900, expenses: [] });
  assert.equal(result.received, 900);
  assert.equal(result.avail, 1000);
  assert.equal(result.closing, 1000);
});

test('receipts are ordered by created_at', () => {
  const result = Calc.calc(day({
    receipts: [
      { id: 'late', amount: 20, created_at: '2026-09-01T10:00:00Z' },
      { id: 'early', amount: 10, created_at: '2026-09-01T08:00:00Z' }
    ]
  }));
  assert.deepEqual(result.receipts.map((r) => r.id), ['early', 'late']);
  assert.equal(result.received, 30);
});

test('expenses are ordered by sr_no and amounts arrive as text', () => {
  const result = Calc.calc(day({
    previous_balance: '1000',
    expenses: [
      { sr_no: 2, amount: '250.50', paid_by: 'SB Shah' },
      { sr_no: 1, amount: '100', paid_by: 'SB Shah' }
    ]
  }));
  assert.deepEqual(result.ex.map((e) => e.sr_no), [1, 2]);
  assert.equal(result.sb, 350.5);
  assert.equal(result.paid, 350.5);
  assert.equal(result.avail, 1350.5);
  assert.equal(result.closing, 1000);
});
