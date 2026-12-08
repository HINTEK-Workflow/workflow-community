-- Egna symboler på bildkartan (2026-12-07, lib/maintenance/map-symbols.ts): a company's own map symbols – drawings made with
-- an external AI or the company's own AI – kept with the company's settings as one JSON object { version, symbols }. Additive: a new
-- column with a default, so every company starts with none and the old app never reads it.
BEGIN;
ALTER TABLE "WorkspaceSettings" ADD COLUMN "mapSymbols" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "WorkspaceSettings" ADD CONSTRAINT "WorkspaceSettings_mapSymbols_check" CHECK (jsonb_typeof("mapSymbols") = 'object');
COMMIT;
