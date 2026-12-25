# Spec 02 - Daily Expense, Cash Receipts and Cash Management

Source: SDD Sections 2.1, 2.2, 4.3, 4.4, 4.5, 5, 13, 17, Appendix A1/A2.
Current status: the app implements a single-user daily expense ledger with **many cash receipts per day**, a required proof (file or note) on every money entry, a monthly summary view, and Excel/PDF exports of both the day sheet and the month. Opening/closing balance chain unchanged. See `Agent.md` for the current implementation.

## Implemented in the current app (1.1)

| Requirement | State |
| --- | --- |
| Multiple receipts per date, each a DB row | Done: `cash_receipts` (amount, source, method, reference, description) |
| Receipt edit and delete | Done from the day view |
| Total receipts for the selected day | Done, shown beside the receipts list |
| Proof attachment on receipts and expenses | Done: private Storage bucket `proofs` + `attachments` table. A file or a text note is required. |
| Daily ledger with opening, available, paid, closing | Done |
| Sheet preview, Excel export, PDF export (day) | Done; opening block grows with the number of receipts |
| Monthly summary on screen | Done, with optional receipt and funding rows |
| Monthly Excel (Monthly Summary + Daily Totals + Proof Index) and PDF | Done |
| Month filter on the day tabs | Done |
| Void / audit history, roles, multiple cash accounts, server-side totals | Not done (see below) |

Monthly Summary rows follow the reference workbook: one row per expense, the running balance of that day. The extra receipt and funding rows are shown on screen by default so the balance jumps can be explained, and are left out of the Excel export to match the reference.

Note: the reference workbook has no proof column. Proofs stay in the app and in the `Proof Index` sheet.

## Goal

Keep the existing daily expense workflow and improve it: multiple receipts per day, edit/void actions, search, daily/monthly reports and exports. Use a single canonical cash ledger.

## Daily expense requirements

- Multiple expense entries per date; each has a unique reference number.
- Fields: transaction date, particular/payee, site/location, project (optional initially), category, amount, paid-by/cash-holder, payment method, description, attachment(s), entered by, status.
- States when approval is enabled: draft, submitted, approved/posted, rejected, voided.
- Authorized edits store before/after values, editor, timestamp, reason in audit history.
- No hard delete of posted financial transactions. Use void/cancel or soft-delete with reason, permission and preserved history.
- Filters: date, payee/particular, site, category, amount range, paid-by, status.
- Daily ledger, monthly summary and Excel/PDF exports.
- Keep report concepts: opening balance, cash received, total available, total paid, closing balance.

## Cash receipts requirements

- Any number of receipt records on the same date, same or different sources.
- Fields: receipt reference, date/time, received-from/source (SB Shah, client, other), amount, payment method (cash, cheque, bank transfer), receiving cash holder/account, reference/cheque number, description, attachment.
- Independently searchable, editable and voidable with audit history.
- Total receipts for selected day/period, grouped by source and receiving cash holder.
- Transfers between company cash holders are internal transfers, not new income.

## Cash and balance requirements

- Transaction-ledger accounting; a manually editable single balance field is not the source of truth.
- One or more cash accounts/custodians (OPEN DECISION OD-03).
- Controlled opening-balance entries: date, amount, description, authorized user.
- Cash in: receipts and transfers received. Cash out: expenses, advances, salary payments, transfers sent.
- Balance = opening + cash-in - cash-out per account and period.
- Transfers have matching debit and credit entries; no change to total company cash.
- Cash-holder-wise, source-wise and date-wise statements with reconciliation and discrepancy reporting.
- Prevent negative balances unless an authorized exception policy is approved.

## Calculations

- Daily cash closing = opening cash + valid receipts + transfers received - valid expenses - other cash-out - transfers sent.
- Cash receipt total = sum of non-voided receipts for date/account/source.
- Expense total = sum of non-voided posted expenses for date/account/category.
- Internal transfer = equal cash-out and cash-in entries; no change to total company cash.
- Void/correction: original stays visible; reversal is a separate traceable event.

## Workflows

**Receipt:** select date -> enter source, amount, method, receiving cash account, optional proof -> server validates and creates receipt + cash-in ledger entry atomically -> appears in daily position and reports -> later corrections through audited edit or void/reversal.

**Expense:** create expense with date, particular, site, amount, paid-by cash account, proof -> system validates -> pending if approval enabled, else posted per policy -> posting creates linked cash-out ledger entry and updates balances -> edits/voids create audit events and ledger corrections.

## Tracer bullet

1. Create two receipts and two expenses on one date; closing balance equals opening + receipts + transfers - expenses - out.
2. Edit an expense with a reason; audit log shows before/after, actor, timestamp.
3. Void a receipt; totals exclude it while history keeps it.
4. Excel/PDF export matches on-screen values and filters.

## Acceptance criteria covered

- AC-01 multiple receipts per date, listed and searchable.
- AC-02 closing balance correct without double counting transfers.
- AC-03 audited edit with old/new values, actor, timestamp, reason.
- AC-04 no silent hard delete of financial transactions.
- AC-10 exports match filters and DB totals.

## Tests

- Unit tests for cash balance calculations.
- Integration tests for receipt/expense posting, transfers, voids and audit triggers.
- Regression tests comparing daily/monthly totals with known Excel examples.
- Concurrency test: two users post to the same cash account.
- Export tests: filters, totals, dates match on-screen reports.

## Still open in this spec

- Void/cancel instead of hard delete, with reason and audit history (AC-03, AC-04).
- Approval states and roles (spec 01).
- Cash accounts/custodians and transfers between them (OD-03).
- Server-side validation of money math.
- Receipt totals grouped by source and cash holder.
- Negative-balance guard.

## Legacy considerations

- Preserve existing daily records and Excel export/import where feasible.
- Regression-test existing balance calculations before migration.
- Migrate real data only after mapping, duplicate handling, opening-balance reconciliation and client sign-off (OD-10).
