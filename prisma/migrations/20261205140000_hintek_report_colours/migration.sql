-- Färgregeln (2026-12-05): the report colours a new company starts with are the code's own defaults
-- (lib/kfid/report-branding.ts, since 2026-11-03): navy #113351, clear blue #0B65C2 and the soft tint #E9EFF5. Only the column
-- defaults change, and a company that still has exactly the OLD three defaults together (#174C72, #2E7EAA, #EDF5F9 – never
-- chosen by anyone) is moved to the new ones. A company that changed any of its three colours keeps all of them. Additive for the
-- old app: the same columns and types, only other values.
BEGIN;

-- AlterTable
ALTER TABLE "WorkspaceSettings" ALTER COLUMN "reportPrimary" SET DEFAULT '#113351',
ALTER COLUMN "reportAccent" SET DEFAULT '#0B65C2',
ALTER COLUMN "reportSoft" SET DEFAULT '#E9EFF5';

-- The untouched old defaults only.
UPDATE "WorkspaceSettings"
SET "reportPrimary" = '#113351', "reportAccent" = '#0B65C2', "reportSoft" = '#E9EFF5'
WHERE upper("reportPrimary") = '#174C72' AND upper("reportAccent") = '#2E7EAA' AND upper("reportSoft") = '#EDF5F9';

COMMIT;
