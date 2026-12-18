-- Stänga en offertlänk (ägaren 2026-12-04): the seller can close a link that was sent; the customer is then told calmly that the
-- link no longer applies, and the seller can open it again or send a new one (lib/quotes/customer-link-server.ts). Additive: two
-- nullable columns, no row changes.
BEGIN;
ALTER TABLE "QuoteLink" ADD COLUMN IF NOT EXISTS "closedAt" TIMESTAMP(3);
ALTER TABLE "QuoteLink" ADD COLUMN IF NOT EXISTS "closedById" TEXT;
COMMIT;
