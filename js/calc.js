// S.B. Shah expense math. One source of truth for the browser and the tests.
// Loads as a plain script (window.SBShahCalc) or with require() in Node.
//
//  SB Shah total   = SUM(amount where paid_by = 'SB Shah')
//  Receipts total  = SUM(cash_receipts.amount for the day)
//  Total available = previous_balance + receipts total + SB Shah total
//  Running (i)     = Total available - SUM(amount up to i)
//  Total paid      = SUM(amount)
//  Closing         = Total available - Total paid
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SBShahCalc = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function num(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function sortedExpenses(day) {
    return [...((day && day.expenses) || [])].sort((a, b) => num(a.sr_no) - num(b.sr_no));
  }

  function sortedReceipts(day) {
    const list = (day && day.receipts) || [];
    return [...list].sort((a, b) => {
      const left = String(a.created_at || a.id || '');
      const right = String(b.created_at || b.id || '');
      return left.localeCompare(right);
    });
  }

  function receiptsTotal(day) {
    if (day && Array.isArray(day.receipts)) {
      return day.receipts.reduce((sum, receipt) => sum + num(receipt.amount), 0);
    }
    // Legacy day: the receipts table was not migrated or is not reachable.
    return num(day && day.cash_received);
  }

  function calc(day) {
    const source = day || {};
    const ex = sortedExpenses(source);
    const receipts = sortedReceipts(source);
    const received = receiptsTotal(source);
    const sb = ex.filter((item) => item.paid_by === 'SB Shah').reduce((sum, item) => sum + num(item.amount), 0);
    const mo = ex.filter((item) => item.paid_by === 'Moazam').reduce((sum, item) => sum + num(item.amount), 0);
    const previous = num(source.previous_balance);
    const avail = previous + received + sb;
    const paid = ex.reduce((sum, item) => sum + num(item.amount), 0);
    const closing = avail - paid;
    let runningTotal = 0;
    const running = ex.map((item) => {
      runningTotal += num(item.amount);
      return avail - runningTotal;
    });
    return { ex, receipts, received, sb, mo, previous, avail, paid, closing, running };
  }

  return { num, sortedExpenses, sortedReceipts, receiptsTotal, calc };
});
