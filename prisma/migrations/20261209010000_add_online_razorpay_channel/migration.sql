-- AlterEnum
-- Isolated in its own migration so PostgreSQL commits the new enum value
-- before any subsequent DDL/DML can reference it.
ALTER TYPE "BranchLedgerChannel" ADD VALUE IF NOT EXISTS 'ONLINE_RAZORPAY';
