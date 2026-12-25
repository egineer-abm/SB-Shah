# Spec 01 - Foundation: Auth, RBAC, RLS, Audit

Source: SDD Sections 1, 3, 7, 8, 9, 11, 14 (Phase 1).

## Goal

Set up repo, environments, design system, authentication, profiles, RBAC, RLS and audit foundation.

## Users and roles

RBAC backed by database-enforced Row Level Security. UI hiding alone is not security.

| Role | Proposed access |
| --- | --- |
| CEO | Company-wide dashboard, reports, review/approval, view financial records and audit logs. Approval policy configurable. |
| Super Admin | User setup, role assignment, configuration and operational administration. No silent alteration/deletion of audit history. |
| Accounts Officer | Cash receipts, expenses, cash balances, financial reports and supporting documents. |
| HR Officer | Employee profiles, salary setup, advances, payroll calculations and salary reports. |
| Manager | Create/view permitted receipts and expenses, upload proof, view own/assigned cash account and relevant operational records. |
| Viewer | Read-only access to specifically permitted modules and reports. |

Permissions are configurable by module and action: view, create, edit, submit, approve, cancel/void, export, administer.

## Open decisions affecting this phase

- OD-06: confirm roles, named users and permission boundaries.
- OD-02 / OD-11: approval policy and limits.
- OD-03: cash accounts and who transfers cash.

## Tracer bullet

1. Sign up / sign in with Supabase Auth; create `profiles` row; app shell renders as authenticated user.
2. Role + permission check denies an action server-side and in RLS, proven by a test.
3. An admin action writes an `audit_logs` row that authenticated users cannot update or delete.
4. Deploy to staging with only publishable key exposed to the browser.

## Security rules

- Enable RLS on every table exposed through Supabase APIs. Test SELECT, INSERT, UPDATE, DELETE policies separately.
- Private Storage bucket; policies check user permission and linked record access.
- Service-role and DB credentials only in server env secrets.
- Restrict CNIC, salary and employee documents to HR/authorized management.
- Audit role changes and sensitive data access where practical.
- Validate file type, size and name; do not trust client MIME type alone.
- Add rate limiting or abuse controls on auth and sensitive endpoints.
- Establish retention, privacy, backup and incident response procedures.

## Audit trail requirements

- Log create, update, approve, reject, void/delete, attachment upload/replacement, role changes, sensitive config changes.
- Capture actor user ID, action, module/table, record ID, timestamp, reason, request/correlation ID, before/after values where appropriate.
- Append-only for application users: no delete/update permissions on audit tables.
- Use DB triggers for row-level changes; explicit server/DB functions for business actions and reason capture.
- Searchable by user, date, module, action, record reference.
- Never log passwords, access tokens, service-role keys or unnecessary sensitive personal data.
- Schema: `audit_logs`, `app_settings`, `profiles`, `roles`, `permissions`, `user_roles`.

## Tests

- RLS tests prove each role can access only permitted records and actions.
- Audit trigger tests for create, update and delete attempts.
- Backup restoration test before production handover.

## Done when

- Auth, profiles, RBAC, RLS, audit foundation and staging deployment work end to end.
- RLS and audit tests pass.
- Permission/RLS matrix documented.
