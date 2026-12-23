-- Kalkylatorer (2026-12-18): "Dölj alla andra kalkylatorer till dessa verkligen är verifierade". The product owner's switch
-- { all } – whether the calculators that are not yet verified are shown; empty = only the verified ones. Additive only.
BEGIN;

ALTER TABLE "SystemSettings" ADD COLUMN "calculators" JSONB NOT NULL DEFAULT '{}';

COMMIT;
