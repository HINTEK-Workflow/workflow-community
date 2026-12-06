-- Arkiverad kund (ärende #37, ägaren 2026-12-05): a customer that is no longer used keeps everything (invoices, quotes, projects,
-- places) but leaves the register's list and the customer pickers. Additive: one nullable column; no row changes.
BEGIN;
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);
COMMIT;
