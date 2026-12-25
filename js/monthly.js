// S.B. Shah monthly summary rows and totals. Pure functions, no DOM.
// Loads as a plain script (window.SBShahMonthly) or with require() in Node.
//
// The reference workbook ("Monthly Summary" sheet) lists one row per expense,
// with the running balance of that day. At the start of a new day the balance
// jumps by that day's cash received and SB Shah funding, but those rows are
// missing. This module can add them back (includeReceipts) so every movement
// is visible.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./calc.js'));
  else root.SBShahMonthly = factory(root.SBShahCalc);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Calc) {
  'use strict';

  const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  function num(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function monthKeyOf(isoDate) {
    return String(isoDate || '').slice(0, 7);
  }

  function inScope(day, scope) {
    if (!scope || scope === 'all') return true;
    return monthKeyOf(day.day_date) === scope;
  }

  function scopedDays(days, scope) {
    return (days || [])
      .filter((day) => inScope(day, scope))
      .slice()
      .sort((a, b) => String(a.day_date).localeCompare(String(b.day_date)));
  }

  function monthLabel(scope) {
    if (!scope || scope === 'all') return 'All days';
    const [year, month] = scope.split('-');
    const name = MONTH_NAMES[Number(month) - 1];
    return name ? `${name} ${year}` : scope;
  }

  function receiptLabel(receipt) {
    const parts = [receipt.source || 'Cash received'];
    if (receipt.method) parts.push(receipt.method);
    if (receipt.reference) parts.push(receipt.reference);
    return parts.join(' · ');
  }

  function monthRows(days, scope, options) {
    const includeReceipts = !options || options.includeReceipts !== false;
    const rows = [];
    for (const day of scopedDays(days, scope)) {
      const c = Calc.calc(day);
      if (includeReceipts) {
        let balance = c.previous;
        for (const receipt of c.receipts) {
          balance += num(receipt.amount);
          rows.push({
            date: day.day_date,
            kind: 'receipt',
            sr_no: '',
            particular: receiptLabel(receipt),
            site: '',
            amount: num(receipt.amount),
            paid_by: 'Receipt',
            balance,
            note: receipt.description || ''
          });
        }
        if (c.sb) {
          balance += c.sb;
          rows.push({
            date: day.day_date,
            kind: 'funding',
            sr_no: '',
            particular: 'Paid by SB Shah',
            site: '',
            amount: c.sb,
            paid_by: 'SB Shah',
            balance,
            note: ''
          });
        }
      }
      let cumulative = 0;
      for (const expense of c.ex) {
        cumulative += num(expense.amount);
        rows.push({
          date: day.day_date,
          kind: 'expense',
          sr_no: expense.sr_no,
          particular: expense.particular,
          site: expense.site,
          amount: num(expense.amount),
          paid_by: expense.paid_by,
          balance: c.avail - cumulative,
          note: expense.proof_note || ''
        });
      }
    }
    return rows;
  }

  function monthTotals(days, scope) {
    const list = scopedDays(days, scope);
    const totals = { opening: 0, receipts: 0, funding: 0, expenses: 0, closing: 0, days: list.length, entries: 0 };
    if (!list.length) return totals;
    totals.opening = num(list[0].previous_balance);
    for (const day of list) {
      const c = Calc.calc(day);
      totals.receipts += c.received;
      totals.funding += c.sb;
      totals.expenses += c.paid;
      totals.entries += c.ex.length;
      totals.closing = c.closing;
    }
    return totals;
  }

  return { monthKeyOf, scopedDays, monthLabel, monthRows, monthTotals, receiptLabel };
});
