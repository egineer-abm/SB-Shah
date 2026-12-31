# Ledger hardening migration

Apply `20261226_ledger_hardening.sql` in the Supabase SQL Editor after the existing base schema, cash receipt, attachment, and security scripts. It uses only the existing ledger tables and does not change rows during installation.

The migration stops before making changes if the required tables are missing or if one account has duplicate day dates. Resolve either condition first, then rerun the migration.

It adds a unique day per account and transaction functions for saving and deleting ledger rows. Expense and receipt writes include their proof metadata in one database transaction. Day, receipt, and expense deletion enqueue private file paths before deleting metadata; the app removes the Storage objects and clears queue rows. Pending cleanup is retried at the next sign-in.

Database triggers recalculate carried balances in the same transaction as expense, receipt, and day creation changes. Deleting the earliest day restores its opening balance to the next remaining day before recalculating the chain. Ordinary page loads no longer write balances.

The SQL functions require an authenticated Supabase request and operate on rows owned by `auth.uid()`. Apply this migration before deploying the matching frontend changes.
