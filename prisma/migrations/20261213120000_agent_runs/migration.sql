-- Körningar från chatten (2026-12-13): a run a person starts with a message is kept in "AgentRun" beside the missions' runs, so it
-- can go on after the request has ended, wait for the person and be taken up again after an interruption (lib/agent-runs).
-- Additive only: the new columns are nullable or have a default, and the two columns that lose NOT NULL keep every value they have.
-- The change history gets the run and the step a change was made in; they are part of a row's link in the chain only when they are
-- set, so every row written before has the same canonical text and hash as before (lib/traceability/chain.ts).
BEGIN;

-- A run from a message has no mission; it has the person it works as and the conversation instead.
ALTER TABLE "AgentRun" ALTER COLUMN "missionId" DROP NOT NULL;
ALTER TABLE "AgentRun"
  ADD COLUMN "ownerId" TEXT,
  ADD COLUMN "conversationId" TEXT,
  ADD COLUMN "startMessageId" TEXT,
  ADD COLUMN "goal" TEXT,
  ADD COLUMN "plan" JSONB,
  ADD COLUMN "waitingFor" JSONB,
  ADD COLUMN "loopState" JSONB,
  ADD COLUMN "activeMs" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "toolCalls" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "creditCap" INTEGER,
  ADD COLUMN "stopRequestedAt" TIMESTAMP(3),
  ADD COLUMN "lastSeenAt" TIMESTAMP(3),
  ADD COLUMN "draftText" TEXT;
-- The missions' runs work as the mission's owner.
UPDATE "AgentRun" r SET "ownerId" = m."ownerId" FROM "AgentMission" m WHERE m."id" = r."missionId" AND r."ownerId" IS NULL;
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_origin_check" CHECK ("missionId" IS NOT NULL OR ("ownerId" IS NOT NULL AND "conversationId" IS NOT NULL));
CREATE INDEX "AgentRun_ownerId_status_idx" ON "AgentRun"("ownerId", "status");
CREATE INDEX "AgentRun_conversationId_createdAt_idx" ON "AgentRun"("conversationId", "createdAt");

-- A run's steps are rows in the AI log, numbered within the run (the panel asks for "everything after step 17"). A step written
-- between two rounds belongs to no ledger run.
ALTER TABLE "AiRunEvent" ALTER COLUMN "runId" DROP NOT NULL;
ALTER TABLE "AiRunEvent" ADD COLUMN "agentRunId" TEXT, ADD COLUMN "seq" INTEGER;
ALTER TABLE "AiRunEvent" ADD CONSTRAINT "AiRunEvent_owner_check" CHECK ("runId" IS NOT NULL OR ("agentRunId" IS NOT NULL AND "seq" IS NOT NULL));
CREATE UNIQUE INDEX "AiRunEvent_agentRunId_seq_key" ON "AiRunEvent"("agentRunId", "seq");

-- A proposal a run lays has the step's key: the same step made twice gives one proposal.
ALTER TABLE "AiProposal" ADD COLUMN "agentRunId" TEXT, ADD COLUMN "stepKey" TEXT;
CREATE UNIQUE INDEX "AiProposal_agentRunId_stepKey_key" ON "AiProposal"("agentRunId", "stepKey");

-- The change history: which run and which step made the change.
ALTER TABLE "RecordChange" ADD COLUMN "runId" TEXT, ADD COLUMN "stepKey" TEXT;
CREATE INDEX "RecordChange_runId_stepKey_idx" ON "RecordChange"("runId", "stepKey");

CREATE OR REPLACE FUNCTION audit_chain_canonical_change_v3(p_id TEXT, p_org TEXT, p_type TEXT, p_entity TEXT, p_action TEXT, p_actor TEXT, p_changes TEXT, p_at TIMESTAMP, p_via TEXT, p_run TEXT, p_step TEXT) RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT audit_chain_canonical_change_v2(p_id, p_org, p_type, p_entity, p_action, p_actor, p_changes, p_at, p_via)
    || CASE WHEN p_run IS NULL THEN '' ELSE E'\nrunId=' || audit_chain_field(p_run) END
    || CASE WHEN p_step IS NULL THEN '' ELSE E'\nstepKey=' || audit_chain_field(p_step) END
$$;

CREATE OR REPLACE FUNCTION audit_chain_change_append() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE r RECORD;
BEGIN
  NEW."createdAt" := date_trunc('milliseconds', NEW."createdAt");
  SELECT * INTO r FROM audit_chain_next('change', NEW."organizationId",
    audit_chain_canonical_change_v3(NEW."id", NEW."organizationId", NEW."entityType", NEW."entityId", NEW."action", NEW."actorId", NEW."changes", NEW."createdAt", NEW."via", NEW."runId", NEW."stepKey"));
  NEW."chainSeq" := r.o_seq; NEW."prevHash" := r.o_prev; NEW."rowHash" := r.o_hash;
  RETURN NEW;
END
$$;

-- What an AI run may be about: a round of a run from a message (AGENT_RUN). The check had not followed the code since 2026-10-02 –
-- a post's draft, a mission's run and a map symbol were refused by it – so it is widened to every subject the ledger writes
-- (lib/ai/run-ledger.ts, AiRunSubject). Nothing else changes.
ALTER TABLE "AiRun" DROP CONSTRAINT "AiRun_subject_shape";
ALTER TABLE "AiRun"
  ADD CONSTRAINT "AiRun_subject_shape" CHECK (
    (
      "subjectType" = 'KFID_CONTROL' AND
      "controlId" IS NOT NULL AND
      "subjectId" = "controlId"
    ) OR (
      "subjectType" IN ('WORKFLOW_ASSISTANT', 'DOCUMENT', 'WORKFLOW_TASK', 'PROJECT', 'ORGANIZATION_DAY', 'SOCIAL_POST', 'AGENT_MISSION', 'MAP_SYMBOL', 'AGENT_RUN') AND
      "controlId" IS NULL
    )
  );

COMMIT;
