-- Mellanskillnad (2026-12-06): a change upwards (a larger price step, or more extra users) is paid at once, as Stripe's
-- proration invoice. The amendment order keeps Stripe's preview of that invoice and the moment it was calculated for, so the
-- webhook can check the invoice against it. Additive for the old app: three nullable columns that it never reads.
BEGIN;

-- AlterTable
ALTER TABLE "BillingOrder" ADD COLUMN "prorationSubtotalOre" INTEGER,
ADD COLUMN "prorationTaxOre" INTEGER,
ADD COLUMN "prorationDate" TIMESTAMP(3);

COMMIT;
