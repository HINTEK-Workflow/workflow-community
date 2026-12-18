-- Ändringshistorikens kanal (#62, 2026-12-09): a change made through HINTEK AI, MCP, an API key or an agent says so
-- ("via HINTEK AI"). Null: the person did it in Workflow. The channel is part of the row's link in the change chain, but only
-- when it is set, so every row written before has the same canonical text and hash as before (lib/traceability/chain.ts).
BEGIN;
ALTER TABLE "RecordChange" ADD COLUMN "via" TEXT;

CREATE OR REPLACE FUNCTION audit_chain_canonical_change_v2(p_id TEXT, p_org TEXT, p_type TEXT, p_entity TEXT, p_action TEXT, p_actor TEXT, p_changes TEXT, p_at TIMESTAMP, p_via TEXT) RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT audit_chain_canonical_change(p_id, p_org, p_type, p_entity, p_action, p_actor, p_changes, p_at)
    || CASE WHEN p_via IS NULL THEN '' ELSE E'\nvia=' || audit_chain_field(p_via) END
$$;

CREATE OR REPLACE FUNCTION audit_chain_change_append() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE r RECORD;
BEGIN
  NEW."createdAt" := date_trunc('milliseconds', NEW."createdAt");
  SELECT * INTO r FROM audit_chain_next('change', NEW."organizationId",
    audit_chain_canonical_change_v2(NEW."id", NEW."organizationId", NEW."entityType", NEW."entityId", NEW."action", NEW."actorId", NEW."changes", NEW."createdAt", NEW."via"));
  NEW."chainSeq" := r.o_seq; NEW."prevHash" := r.o_prev; NEW."rowHash" := r.o_hash;
  RETURN NEW;
END
$$;

COMMIT;
