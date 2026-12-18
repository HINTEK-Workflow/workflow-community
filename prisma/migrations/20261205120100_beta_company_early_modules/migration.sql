-- Betaregler per företag (ägaren 2026-12-04): the beta rules stay one common template; a beta company may have its own last day
-- (betaEndsAt, already there) and now its own early functions. false = the company follows the rules' early functions. Additive:
-- two columns with defaults, no row changes.
BEGIN;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "betaEarlyOwn" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "betaEarlyModules" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
COMMIT;
