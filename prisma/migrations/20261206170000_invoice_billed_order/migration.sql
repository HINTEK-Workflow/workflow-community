-- Varje periods faktura (2026-12-06): a Cloud subscription gets one invoice per period, and each is verified against the order the
-- subscription points at when Stripe makes it. BillingInvoice.orderId is unique (the order's first invoice) and stays so; every
-- invoice now also records the order it was verified against in "billedOrderId", which is not unique, so a later period's invoice
-- is linked without moving or overwriting an earlier one. The pair (billedOrderId, organizationId) refers to the order within the
-- same company. Additive for the old app: one nullable column that it never reads, an index and a foreign key; the existing
-- invoices get their own order copied, so the new code reads the same link for them.
BEGIN;

-- AlterTable
ALTER TABLE "BillingInvoice" ADD COLUMN "billedOrderId" TEXT;

-- The invoices recorded before: the order they already point at (always the same company's).
UPDATE "BillingInvoice" AS invoice SET "billedOrderId" = invoice."orderId"
FROM "BillingOrder" AS ord
WHERE invoice."orderId" IS NOT NULL AND ord."id" = invoice."orderId" AND ord."organizationId" = invoice."organizationId";

-- CreateIndex
CREATE INDEX "BillingInvoice_billedOrderId_idx" ON "BillingInvoice"("billedOrderId");

-- AddForeignKey
ALTER TABLE "BillingInvoice" ADD CONSTRAINT "BillingInvoice_billedOrderId_organizationId_fkey" FOREIGN KEY ("billedOrderId", "organizationId") REFERENCES "BillingOrder"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
