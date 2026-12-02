-- Ingen nivå (2026-12-01): a company may choose that a task type requires no level (stored as 0). Additive: only
-- the check widens from 1–3 to 0–3; every stored class is kept as it is, and the old app never writes a 0.
BEGIN;
ALTER TABLE "TaskRiskClass" DROP CONSTRAINT IF EXISTS "TaskRiskClass_riskClass_check";
ALTER TABLE "TaskRiskClass" ADD CONSTRAINT "TaskRiskClass_riskClass_check" CHECK ("riskClass" BETWEEN 0 AND 3);
COMMIT;
