-- Integrationsmotorn, del 2: the run log, a third permission per company and connection, and the sealed tokens of a connection
-- that signs in with OAuth 2. Only additions: two columns and one table; no existing column or row is changed.
--
-- mcpUse:        the company's own AI apps (MCP) may use the connection. Off from the start and set by the company's admin,
--                separately from the assistant's two permissions: an answer then leaves Workflow for the person's own app.
-- oauth:         the tokens of an OAuth 2 sign-in, each sealed with the company's data key, and a sign-in in progress.
-- ConnectorRun:  one row per call – when, which connection and call, through what, the status and the time. Never content,
--                never an input value, never a key. Removed with the company; the app keeps a limited time and number of rows.
BEGIN;

ALTER TABLE "ConnectorActivation" ADD COLUMN "mcpUse" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ConnectorActivation" ADD COLUMN "oauth" JSONB;
ALTER TABLE "ConnectorActivation" ADD CONSTRAINT "ConnectorActivation_oauth_check" CHECK ("oauth" IS NULL OR (jsonb_typeof("oauth") = 'object' AND octet_length("oauth"::text) <= 32768));

CREATE TABLE "ConnectorRun" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'call',
    "via" TEXT NOT NULL DEFAULT 'person',
    "ok" BOOLEAN NOT NULL,
    "status" INTEGER,
    "outcome" TEXT NOT NULL DEFAULT 'ok',
    "durationMs" INTEGER NOT NULL,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConnectorRun_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ConnectorRun_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConnectorRun_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ConnectorTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConnectorRun_operation_check" CHECK (char_length("operationId") BETWEEN 1 AND 40),
    CONSTRAINT "ConnectorRun_kind_check" CHECK ("kind" IN ('call', 'test', 'token')),
    CONSTRAINT "ConnectorRun_via_check" CHECK ("via" IN ('person', 'ai', 'mcp', 'system')),
    CONSTRAINT "ConnectorRun_outcome_check" CHECK ("outcome" IN ('ok', 'http', 'blocked', 'dns', 'timeout', 'too-large', 'network', 'request')),
    CONSTRAINT "ConnectorRun_status_check" CHECK ("status" IS NULL OR "status" BETWEEN 100 AND 599),
    CONSTRAINT "ConnectorRun_duration_check" CHECK ("durationMs" >= 0)
);
CREATE INDEX "ConnectorRun_organizationId_createdAt_idx" ON "ConnectorRun"("organizationId", "createdAt");
CREATE INDEX "ConnectorRun_organizationId_templateId_createdAt_idx" ON "ConnectorRun"("organizationId", "templateId", "createdAt");

COMMIT;
