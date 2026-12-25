# Spec 05 - Dashboard, Search, Reports, Open Decisions and Release

Source: SDD Sections 4.1, 4.9, 4.10, 12, 13, 14 (Phases 5-6), 15, 16.

## Goal

Dashboard, global search, report catalogue, exports, audit viewer, QA, UAT, backup/restore, deployment and handover.

## Dashboard

- Company name/branding, current date, user profile, notifications, global search.
- Financial cards: total receipts, total expenses, current cash position, pending approvals (only when approval workflow is enabled).
- Module shortcuts: Employees, Daily Expenses, Cash Receipts, Materials, Fuel & Vehicles, Accounts, Reports, Documents, Audit Logs.
- Recent activity: date, reference, type, amount, actor, status.
- Date range selector: today, yesterday, this week, this month, previous month, custom range.
- Totals come only from valid posted transactions; no double counting of transfers or salary advance deductions.

## Global search

- One entry point across authorized employee, expense, receipt, material, supplier, vehicle and document metadata.
- Search by name, reference number, particular, site, vehicle registration, supplier, amount, relevant date.
- Filters and paginated results; test exact and partial match.
- Respect RLS; never reveal restricted employee or financial information.

## Reports and exports

| Report | Required filters / output |
| --- | --- |
| Daily expense sheet | Date, opening balance, receipts, expenses, total available, closing balance; Excel/PDF |
| Monthly expense summary | Month, daily totals, source/paid-by breakdown, closing balance |
| Cash receipt report | Date range, source, method, receiving cash holder |
| Cash account statement | Cash holder/account, date range, opening, inflow, outflow, closing |
| Employee payroll | Employee, month, salary, advances, deductions, net payable, paid status |
| Employee advance ledger | Employee, date range, advances, deductions, outstanding |
| Material purchase report | Material, supplier, vehicle, site, quantity, amount, payment balance |
| Fuel/vehicle report | Vehicle, fuel type, station, quantity, cost, date range |
| Supplier outstanding | Supplier, invoice, amount paid, balance due |
| Audit report | Actor, action, module, record, date range, reason |

- Exports respect user permissions and filters; include generation timestamp and selected period.
- Excel formulas are not the sole source of financial truth; values come from database records.

## Open decisions (confirm with SB Shah before finalizing behavior)

| ID | Decision | Options / question |
| --- | --- | --- |
| OD-01 | Salary advance deduction | Full same month; installments; manual allocation? Multiple outstanding advances? |
| OD-02 | Expense approvals | CEO approves all; manager approves under limits; or none? Different rules for receipts vs expenses? |
| OD-03 | Cash accounts | One company balance, per cash holder, or both? Who transfers? |
| OD-04 | Material scope | Purchase register only; purchase + stock; stock + issue/consumption? |
| OD-05 | Delete/correction policy | Void/cancel only, soft delete with reason, or both? Who restores a mistaken void? |
| OD-06 | Roles | Confirm CEO, Super Admin, Accounts, HR, Manager, Viewer; named users and boundaries |
| OD-07 | Attendance | Manual, mobile check-in/out, biometric, or excluded from initial release? |
| OD-08 | Projects/sites | Are project/site masters required now? Must every transaction be assigned to one? |
| OD-09 | Payment methods | Cash, cheque, bank transfer, others? Track bank accounts or just method/reference? |
| OD-10 | Legacy data | Which Excel files and date ranges to migrate? Who validates opening balances? |
| OD-11 | Approvals and limits | Limits by role, amount, category or transaction type? |
| OD-12 | Production operations | User count, monthly volume, backup retention, uptime and support expectations |

## Testing strategy

- Unit tests: salary, advance allocation, material totals, cash balances.
- Integration tests: receipt/expense posting, transfers, approvals, voids, audit triggers.
- RLS tests for each role.
- Regression tests vs known Excel examples.
- Concurrency tests for two users posting to the same cash account.
- Attachment, export and backup-restore tests.
- UAT with CEO/accounts/HR/manager using dummy or sanitized records.

## Acceptance criteria

| ID | Criterion |
| --- | --- |
| AC-01 | Multiple cash receipts on one date; independently listed and searchable |
| AC-02 | Closing balance reflects opening, receipts, expenses and transfers without double counting |
| AC-03 | Audited edit stores old/new values, actor, timestamp, reason |
| AC-04 | No silent hard delete of financial transactions through the app |
| AC-05 | Advances recorded separately and allocated once only |
| AC-06 | Payroll history unchanged when salary changes for a later date |
| AC-07 | Material totals and outstanding reconcile with invoice and payment records |
| AC-08 | Fuel records support receipt attachment and vehicle-wise reporting |
| AC-09 | Global search returns relevant authorized records only |
| AC-10 | Excel/PDF reports match selected filters and database totals |
| AC-11 | RLS tests prove unauthorized users cannot read or modify restricted data |
| AC-12 | Audit history for create, update, approval, void and attachment replacement |

## Phase 6 QA and production

Security tests, data reconciliation, UAT, backup/restore, deployment, training and handover.

## Tracer bullet

1. Dashboard cards and date filters read from posted transactions only.
2. Global search returns permitted records; an unpermitted user gets no restricted data.
3. Each report previews and exports with filters, timestamp and period.
4. Audit viewer filters by user, date, module, action, record reference.
5. Staging backup restored and verified before production handover.

## Done when

- All acceptance criteria pass with tests.
- Handover items listed in Spec 00 are complete and UAT is signed off.
