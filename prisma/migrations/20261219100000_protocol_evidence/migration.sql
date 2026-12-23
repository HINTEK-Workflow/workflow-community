-- Bevisningen kring protokoll (#83 B4–B6, 2026-12-19). Additive only: two columns, two tables, triggers.
--  B4: a task reimported from a .hwf file completed or signed is marked "Inläst från fil" (who and when).
--  B5: every version of a limit profile is kept by a trigger on FormLimitProfile, also the ones that exist today.
--  B6: the frozen PDF of a completed protocol and its SHA-256; the file and hash never change, and the row is not removed
--      before keepUntil unless the whole company is removed or erased.
BEGIN;

ALTER TABLE "WorkflowTask" ADD COLUMN "importedFromFileAt" TIMESTAMP(3);
ALTER TABLE "WorkflowTask" ADD COLUMN "importedFromFileBy" TEXT;

CREATE TABLE "FormLimitProfileRevision" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "facilityId" TEXT NOT NULL,
    "objectName" TEXT NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL,
    "values" JSONB NOT NULL,
    "changedBy" TEXT NOT NULL,
    "changedByName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FormLimitProfileRevision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FormLimitProfileRevision_organizationId_profileId_createdAt_idx" ON "FormLimitProfileRevision"("organizationId", "profileId", "createdAt");
ALTER TABLE "FormLimitProfileRevision" ADD CONSTRAINT "FormLimitProfileRevision_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One revision per insert, and per update that changes what the profile says.
CREATE OR REPLACE FUNCTION form_limit_profile_revision() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."values" IS NOT DISTINCT FROM OLD."values" AND NEW."objectName" IS NOT DISTINCT FROM OLD."objectName"
     AND NEW."version" IS NOT DISTINCT FROM OLD."version" THEN
    RETURN NEW;
  END IF;
  INSERT INTO "FormLimitProfileRevision" ("id", "organizationId", "profileId", "templateId", "facilityId", "objectName", "version", "values", "changedBy", "changedByName", "createdAt")
  VALUES ('flr_' || replace(gen_random_uuid()::text, '-', ''), NEW."organizationId", NEW."id", NEW."templateId", NEW."facilityId", NEW."objectName", NEW."version", NEW."values", NEW."updatedBy", NEW."updatedByName", CURRENT_TIMESTAMP);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "FormLimitProfile_revision"
  AFTER INSERT OR UPDATE ON "FormLimitProfile"
  FOR EACH ROW EXECUTE FUNCTION form_limit_profile_revision();

-- The profiles that exist today start their history as they are now.
INSERT INTO "FormLimitProfileRevision" ("id", "organizationId", "profileId", "templateId", "facilityId", "objectName", "version", "values", "changedBy", "changedByName", "createdAt")
SELECT 'flr_' || replace(gen_random_uuid()::text, '-', ''), "organizationId", "id", "templateId", "facilityId", "objectName", "version", "values", "updatedBy", "updatedByName", "updatedAt"
FROM "FormLimitProfile";

CREATE TABLE "FrozenProtocolReport" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "taskVersion" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL,
    "keepUntil" TIMESTAMP(3) NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FrozenProtocolReport_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FrozenProtocolReport_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX "FrozenProtocolReport_storagePath_key" ON "FrozenProtocolReport"("storagePath");
CREATE UNIQUE INDEX "FrozenProtocolReport_organizationId_taskId_taskVersion_key" ON "FrozenProtocolReport"("organizationId", "taskId", "taskVersion");
CREATE INDEX "FrozenProtocolReport_organizationId_taskId_idx" ON "FrozenProtocolReport"("organizationId", "taskId");
ALTER TABLE "FrozenProtocolReport" ADD CONSTRAINT "FrozenProtocolReport_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The frozen document never changes, and it stays for its time. A company that is removed as a whole takes its rows with it
-- (the cascade runs after the company row is gone, so the check below no longer finds it).
CREATE OR REPLACE FUNCTION frozen_protocol_report_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId" OR NEW."taskId" IS DISTINCT FROM OLD."taskId" OR NEW."taskVersion" IS DISTINCT FROM OLD."taskVersion"
       OR NEW."storagePath" IS DISTINCT FROM OLD."storagePath" OR NEW."sha256" IS DISTINCT FROM OLD."sha256" OR NEW."size" IS DISTINCT FROM OLD."size"
       OR NEW."completedAt" IS DISTINCT FROM OLD."completedAt" OR NEW."keepUntil" < OLD."keepUntil" THEN
      RAISE EXCEPTION 'A frozen protocol report cannot be changed' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  -- Erasing a whole company (lib/auth/erasure.ts) sets this for its own transaction only.
  IF current_setting('hintek.allow_frozen_report_delete', true) = 'on' THEN
    RETURN OLD;
  END IF;
  IF OLD."keepUntil" > CURRENT_TIMESTAMP AND EXISTS (SELECT 1 FROM "Organization" WHERE "id" = OLD."organizationId") THEN
    RAISE EXCEPTION 'A frozen protocol report is kept until %', OLD."keepUntil" USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "FrozenProtocolReport_guard"
  BEFORE UPDATE OR DELETE ON "FrozenProtocolReport"
  FOR EACH ROW EXECUTE FUNCTION frozen_protocol_report_guard();

COMMIT;
