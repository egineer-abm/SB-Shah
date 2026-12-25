# Spec 00 - SB Shah Company Management System (Overview)

Source: `SB_Shah_Company_Management_System_SDD_Draft_1.pdf` (Draft 1.0, 22 December 2026, Borlo Labs).

## Document control

- **Project:** SB Shah Company Management System - Sujawal Head Office.
- **Prepared for:** SB Shah Construction / Company Management. **Prepared by:** Borlo Labs.
- **Target platform:** Responsive web application (desktop, tablet, mobile).
- **Initial deployment scope:** Sujawal Head Office only.
- **Target architecture:** Next.js + TypeScript + Supabase + PostgreSQL + Vercel.
- **Status:** Implementation baseline. Items marked OPEN DECISION (Spec 05) need client confirmation. Do not invent financial policies.

## Problem

SB Shah keeps operational and financial records in Excel sheets and manual documents.

## Goal

Centralize those workflows in a secure web app while preserving the useful logic and reporting of the existing Daily Expense application.

## Objectives

- Centralize employee, salary, advance, expense, cash receipt, material, fuel and vehicle records.
- Support multiple cash receipts and multiple expenses on the same date.
- Provide daily, monthly and date-range reports with search and filters.
- Allow authorized users to correct records while keeping a full audit trail.
- Attach bills, fuel slips, receipts and employee documents to records.
- Give management a consolidated dashboard without exposing confidential data.
- Keep a path for future multi-office expansion.

## Out of scope for initial release

- Operational deployment to other offices (existing website references to other cities are not part of this rollout).
- Full statutory accounting, tax filing, payroll bank integration, or a complete double-entry general ledger unless separately approved.
- Biometric hardware, GPS tracking, automatic fuel sensor/telematics.
- AI/OCR auto-posting of receipts (OCR may come later; extracted values need review before posting).
- Customer-facing portal or native mobile apps (responsive web/PWA is enough).

## Existing workflow references

- Existing Daily Expense app: daily sheet by date with previous balance, cash received, description/source, expense ledger, closing balance. Ledger has particulars, site/location, paid amount, paid by, balance, signature/proof. Needs multiple receipts per day, edit/delete, better search.
- September 2026 daily expense workbook: daily sheets + monthly summary with the same fields. App must generate equivalent daily and monthly summaries from database transactions.
- Material bill workbook (stone/material) and fuel receipt photo: configurable materials, units, suppliers, vehicles, categories.
- Preserve existing daily records and Excel export/import where feasible. Regression-test balance calculations before migration.

## Target architecture

| Layer | Technology / responsibility |
| --- | --- |
| Web application | Next.js (App Router), React, TypeScript, responsive UI |
| UI styling | Tailwind CSS and a consistent accessible component library |
| Authentication | Supabase Auth with secure server-side checks |
| Database | Supabase PostgreSQL with constraints, indexes, views, functions |
| Authorization | PostgreSQL RLS plus application permission checks |
| Files | Supabase Storage private buckets with signed access |
| Server operations | Next.js Server Actions/Route Handlers; PostgreSQL functions for atomic financial writes |
| Hosting | Vercel + Supabase managed backend |
| Exports | ExcelJS or equivalent for XLSX; jsPDF or server-side PDF |

Architecture rules:

- Never put the Supabase service-role key in the frontend. Use only the publishable key with RLS.
- Run sensitive operations server-side or in permissioned PostgreSQL functions (posting/voiding, payroll finalization, transfers, approvals, role changes).
- Use database transactions for multi-row ledger writes. Validate on server and in DB constraints.
- Migrations in source control. Separate dev, staging and production credentials and databases.
- Do not rely on free-tier limits for production financial data without reviewing capacity, backup, recovery and support.
- Modular monolith first. No microservices or separate FastAPI backend without a demonstrated need.
- Single canonical cash ledger. Expense, receipt, advance, salary and transfer records link to ledger entries.
- Financial writes are idempotent and auditable. Use status transitions, not destructive deletion.
- Build the Daily Expense module first. Do not migrate real financial data until mapping, duplicate handling, opening-balance reconciliation and client sign-off are complete.

## Business rules and calculations

| Rule | Definition |
| --- | --- |
| Daily cash closing | Opening cash + valid receipts + transfers received - valid expenses - other cash-out - transfers sent |
| Cash receipt total | Sum of non-voided receipts for selected date/account/source |
| Expense total | Sum of non-voided posted expenses for selected date/account/category |
| Material line amount | Quantity x rate, plus/minus approved adjustments |
| Material payable | Invoice total - linked payments/credits |
| Payroll net payable | Basic salary + approved additions - approved deductions - advance allocations |
| Advance outstanding | Advance principal - allocations/repayments |
| Internal transfer | Equal cash-out and cash-in entries; no change to total company cash |
| Void/correction | Original transaction stays in history; reversal/correction is a separate traceable event |

All monetary values use fixed precision numeric (e.g. `NUMERIC(14,2)`), never floating point. Currency PKR. Timestamps stored in UTC, displayed in Pakistan time zone.

## Proposed database schema

Use UUID primary keys, `created_at`/`updated_at`, `created_by`/`updated_by`, and indexes on common filters. Produce reviewed SQL migrations and an ERD before implementation.

Tables: `profiles`, `roles`, `permissions`, `user_roles`, `employees`, `salary_history`, `salary_periods`, `salary_items`, `employee_advances`, `advance_allocations`, `cash_accounts`, `cash_transactions` (immutable ledger), `cash_transfers`, `expense_records`, `receipt_records`, `suppliers`, `materials`, `material_purchases`, `material_purchase_items`, `material_payments`, `inventory_movements` (optional), `vehicles`, `fuel_records`, `attachments`, `approvals`, `audit_logs` (append-only), `app_settings`.

Use foreign keys and check constraints. For polymorphic attachments/audit references, use a controlled record-type registry or module-specific link tables. Index `transaction_date`, `employee_id`, `supplier_id`, `vehicle_id`, `status`, `reference_no` and search columns.

## API / server operation outline

| Area | Required capabilities |
| --- | --- |
| Employees | GET/POST employees; update profile; deactivate; search |
| Payroll | Draft period; calculate payroll; allocate advances; approve/finalize; record payment; export slip |
| Expenses | Create/update; submit; approve/reject; void with reason; list/filter/export |
| Receipts | Create/update; void with reason; list/filter/export |
| Cash | Get balance; list ledger; controlled opening balance; transfer; reconcile |
| Materials | Create purchase; add lines; record payment; supplier balance; optional stock movements |
| Fuel | Create/update fuel record; attach receipt; vehicle-wise report |
| Audit | Search events; record history; authorized export |
| Administration | Users, roles, permissions, categories, units, settings |

All writes return a stable record ID/reference, validation errors and current status. Use idempotency keys for duplicate-risk operations.

## Navigation and pages

Dashboard, Employees, Daily Expenses, Cash Receipts, Cash Management, Materials, Fuel & Vehicles, Reports, Audit Logs, Settings.

Retain the current Daily Expense page as a module inside the new app: multiple receipt rows, transaction actions, familiar daily summary layout.

## Non-functional requirements

- **Security:** HTTPS, RLS, least privilege, secure secrets, input validation, private files, session controls.
- **Integrity:** atomic financial writes, constraints, decimal money, no silent deletion, duplicate prevention.
- **Performance:** common list/search/report pages under 2 seconds at agreed volume; paginate large datasets.
- **Availability:** define target with client/hosting plan.
- **Backup & recovery:** automated backups/PITR where supported; document frequency, retention, tested restore.
- **Usability:** responsive, clear validation, accessible forms, confirm destructive actions, consistent date/currency format.
- **Auditability:** all sensitive changes record actor and timestamp.
- **Maintainability:** TypeScript, reusable components, linting, tests, migrations, env config.
- **Localization:** PKR and Asia/Karachi display timezone; English first unless Urdu/Sindhi requested.

## Implementation phases

| Phase | Deliverables |
| --- | --- |
| 0. Discovery & confirmation | Confirm open decisions, review all workbooks, map processes, approve SRS/SDD |
| 1. Foundation | Repo, environments, design system, auth, profiles, RBAC, RLS, audit foundation |
| 2. Existing expense app integration | Migrate/retain daily records, multiple receipts, expense CRUD/void, search, daily/monthly reports, exports |
| 3. Employee & payroll | Employee master, salary history, advances, deduction allocation, payroll, salary slips |
| 4. Materials & fuel | Suppliers, purchases, payments, optional inventory, vehicles, fuel receipts |
| 5. Management reporting | Dashboard, global search, report catalogue, exports, audit viewer |
| 6. QA and production | Security tests, data reconciliation, UAT, backup/restore, deployment, training, handover |

Indicative timeline: about 10-14 weeks for a small experienced team, subject to confirmed scope. Not a fixed contractual commitment.

## Handover requirements

- Source repo with documented setup and env template (no secrets).
- Schema and ordered SQL migrations; ERD and permission/RLS matrix.
- API documentation and sample request/response contracts.
- Automated tests and run instructions.
- Vercel and Supabase deployment guide; backup, restore and incident response instructions.
- Admin/user guide and short training session.
- Data migration scripts, reconciliation report and sign-off.
- Known issues, limitations and post-launch support terms.

## Definition of done

- Feature matches approved requirements and UI flow.
- Server-side validation and RLS are implemented and tested.
- Audit history is generated for sensitive actions.
- Automated tests pass and regression tests are updated.
- Exports and calculations reconcile with test cases.
- Documentation and deployment instructions are updated.
- Client representative completes UAT and signs off.
