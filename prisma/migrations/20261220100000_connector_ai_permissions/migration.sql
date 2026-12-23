-- HINTEGO ai och kopplingarna: two permissions per company and connection, both off from the start and set by
-- the company's admin. Only additions.
--
-- aiUse:   HINTEGO ai may use the connection inside Workflow. Off also when the admin has switched the connection itself on: the
--          assistant's access is switched on separately. The answer stays in Workflow (shown to the person).
-- aiShare: information from the connection may be sent to the AI provider. Needs aiUse. Without it nothing of an answer goes
--          with a model call: the model is only told that the answer was shown and how many rows it had.
BEGIN;

ALTER TABLE "ConnectorActivation" ADD COLUMN "aiUse" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ConnectorActivation" ADD COLUMN "aiShare" BOOLEAN NOT NULL DEFAULT false;
-- The second permission never stands without the first, whatever code writes the row.
ALTER TABLE "ConnectorActivation" ADD CONSTRAINT "ConnectorActivation_ai_share_check" CHECK (NOT "aiShare" OR "aiUse");

COMMIT;
