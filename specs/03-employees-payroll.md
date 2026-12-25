# Spec 03 - Employee Management and Payroll

Source: SDD Sections 4.2, 5, 6, 13, 14 (Phase 3), Appendix A3.

## Goal

Employee master, effective-dated salary history, separately recorded advances, configurable deduction allocation, payroll calculation and salary payment records.

## Employee profile

Fields: employee code, full name, father/guardian name (if required), contact, CNIC (if required), designation, department, joining date, employment status, basic salary, payment preference, photograph, document attachments. Sensitive identity fields are access-restricted.

- Create, view, edit, deactivate and search profiles.
- Deactivation preserves historical payroll and advance records.

## Salary history

- Effective-dated (`effective_from`, `effective_to`, `basic_salary`).
- Changing a salary must not rewrite prior months.

## Advances

- Each advance is a separate dated transaction: amount, issuing cash holder/account, method, notes, optional proof.
- Outstanding balance = advance principal - allocations/repayments recorded against that advance.
- Prevent double deduction of the same advance. Keep allocation history.
- Deduction policy (OPEN DECISION OD-01): full deduction in current payroll, installments across months, or manual allocation. Must be confirmed by client.

## Payroll

- Monthly statement: basic salary + approved additions - deductions - advance allocations = net payable.
- Example only: salary Rs. 40,000; advances Rs. 5,000 and Rs. 3,000; both allocated this month -> net payable Rs. 32,000.
- Record salary payment separately from calculation: payment date, amount, method, reference, proof.
- Employee-wise and month-wise salary/advance history; printable/downloadable salary slips.
- Payroll finalization records salary liability/payment per approved policy and prevents duplicate allocation.

## Tables

`employees`, `salary_history`, `salary_periods`, `salary_items`, `employee_advances`, `advance_allocations`.

## Salary advance workflow

1. HR/accounts records employee advance and source cash account.
2. System records the advance and corresponding cash-out ledger entry.
3. Payroll calculation lists the outstanding advance.
4. Authorized payroll user allocates all or part of the advance to a payroll period.
5. Payroll finalization records salary liability/payment per approved policy and prevents duplicate allocation.

## Tracer bullet

1. Create employee with effective salary.
2. Record an advance linked to a cash account; cash ledger shows the outflow.
3. Run payroll for a month; allocate part of the advance; net payable is correct; re-run cannot allocate the same amount twice.
4. Change salary with a later effective date; prior month statement is unchanged.
5. Generate salary slip PDF and advance ledger report.

## Acceptance criteria covered

- AC-05 advances recorded separately and allocated to payroll once only.
- AC-06 payroll history unchanged when salary changes for a later effective date.

## Tests

- Unit tests for salary calculation, advance allocation, outstanding balance.
- Integration test for payroll finalization and duplicate-allocation prevention.
- RLS tests: HR sees employee data; other roles do not see restricted fields.

## Done when

- Employee master, salary history, advances, allocations, payroll periods, salary payments and slips work end to end.
- Payroll and advance reports reconcile with transactions.
