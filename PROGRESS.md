# PROGRESS

Tracks implementation of the SB Shah Company Management System specs in `specs/`.

Source: `SB_Shah_Company_Management_System_SDD_Draft_1.pdf` (Draft 1.0).

## Status

| Phase | Spec | Status | Notes |
| --- | --- | --- | --- |
| 0. Discovery & confirmation | specs/00-overview.md | Pending | Open decisions OD-01 to OD-12 need client sign-off |
| 1. Foundation | specs/01-foundation.md | Partial | Existing app has Supabase Auth, profiles-free single-user RLS on `expense_days`/`expenses`, no RBAC roles, no audit log |
| 2. Existing expense app integration | specs/02-daily-expense.md | Partial | Daily days, **multiple cash receipts per day**, proof file or note on every money entry, expense add/edit/delete, search/filter, day sheet preview, day Excel + PDF, **monthly summary view with Excel (Monthly Summary / Daily Totals / Proof Index) and PDF**, month filter. Missing: void/audit, true cash ledger, roles |
| 3. Employee & payroll | specs/03-employees-payroll.md | Not started | - |
| 4. Materials & fuel | specs/04-materials-fuel-attachments.md | Not started | - |
| 5. Management reporting | specs/05-reporting-release.md | Not started | - |
| 6. QA and production | specs/05-reporting-release.md | Partial | `npm test` covers the calc and monthly modules (11 tests). No e2e tests yet |

## Current code base (Phase 1 baseline)

- Static frontend: `index.html`, `app.js`, `styles.css`, `tokens.css`, `base.css`.
- Modules: `js/calc.js`, `js/monthly.js`, `js/proofs.js`, `js/export-monthly.js` (classic scripts, no build step).
- Config: `server.js`, `api/runtime-config.js`, `vercel.json`.
- Database security: `supabase-security.sql`, `supabase-cash-description.sql`, `supabase-cash-receipts.sql`, `supabase-attachments.sql`, `SUPABASE_SECURITY_GUIDE.md`.
- Tests: `tests/calc.test.js`, `tests/monthly.test.js` (`npm test`).

## Known gaps

- Money math runs in the browser; the database is not the source of financial truth.
- No void or audit trail; deletes are hard deletes (files are removed too).
- No roles or approval workflow.
- Proof files are private; a link is a 5-minute signed URL.
- `app.js` is about 1,000 lines and needs a split into view modules.

## Next steps

1. Get answers to open decisions in `specs/05-reporting-release.md`.
2. Split `app.js` into day view, sheet/export, and month view modules.
3. Add void with reason and an audit table before real production use.
4. Decide whether to continue on the static app or start the target Next.js + TypeScript implementation.
