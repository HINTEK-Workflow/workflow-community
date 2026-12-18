-- Grupper (ägaren 2026-12-04, lib/workflow/work-groups.ts): the company's groups (Snickare, Elektriker …) with an optional
-- Gruppansvarig, and the group a job is for – work orders and tasks, driftronder, underhållsplaner, avvikelser and bookings.
-- Additive only: two new tables and new nullable columns; no row changes except the new column maintenanceNoticeAt, which is
-- set for the plan work orders that already exist and are due, so the new "Tilldelad dig" for a plan's occurrence is sent only
-- for occurrences that come due from now on (no backlog of old notices). The old app never reads any of it.

BEGIN;

CREATE TABLE IF NOT EXISTS "WorkGroup" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "leadUserId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WorkGroup_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WorkGroup_name_check" CHECK (char_length(btrim("name")) BETWEEN 1 AND 80)
);
CREATE UNIQUE INDEX IF NOT EXISTS "WorkGroup_id_organizationId_key" ON "WorkGroup"("id", "organizationId");
CREATE UNIQUE INDEX IF NOT EXISTS "WorkGroup_organizationId_name_key" ON "WorkGroup"("organizationId", "name");
ALTER TABLE "WorkGroup" ADD CONSTRAINT "WorkGroup_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "WorkGroupMember" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WorkGroupMember_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "WorkGroupMember_organizationId_userId_idx" ON "WorkGroupMember"("organizationId", "userId");
CREATE UNIQUE INDEX IF NOT EXISTS "WorkGroupMember_groupId_userId_key" ON "WorkGroupMember"("groupId", "userId");
-- The group and the membership are both the company's (composite keys); leaving the company leaves its groups too.
ALTER TABLE "WorkGroupMember" ADD CONSTRAINT "WorkGroupMember_groupId_organizationId_fkey" FOREIGN KEY ("groupId", "organizationId") REFERENCES "WorkGroup"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkGroupMember" ADD CONSTRAINT "WorkGroupMember_organizationId_userId_fkey" FOREIGN KEY ("organizationId", "userId") REFERENCES "OrganizationMember"("organizationId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- The group of a job: only a group of the same company (composite keys). A group is removed only after the app has let go of it
-- (NO ACTION), so a job never points at a group that is gone.
ALTER TABLE "WorkflowTask" ADD COLUMN IF NOT EXISTS "assignedGroupId" TEXT;
ALTER TABLE "WorkflowTask" ADD COLUMN IF NOT EXISTS "maintenanceNoticeAt" TIMESTAMP(3);
ALTER TABLE "PlannedActivity" ADD COLUMN IF NOT EXISTS "assignedGroupId" TEXT;
ALTER TABLE "FormSchedule" ADD COLUMN IF NOT EXISTS "assignedGroupId" TEXT;
ALTER TABLE "SelfInspectionDeviation" ADD COLUMN IF NOT EXISTS "responsibleGroupId" TEXT;
ALTER TABLE "MaintenancePlan" ADD COLUMN IF NOT EXISTS "assignedGroupId" TEXT;
CREATE INDEX IF NOT EXISTS "WorkflowTask_organizationId_assignedGroupId_idx" ON "WorkflowTask"("organizationId", "assignedGroupId");
ALTER TABLE "WorkflowTask" ADD CONSTRAINT "WorkflowTask_assignedGroupId_organizationId_fkey" FOREIGN KEY ("assignedGroupId", "organizationId") REFERENCES "WorkGroup"("id", "organizationId") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "PlannedActivity" ADD CONSTRAINT "PlannedActivity_assignedGroupId_organizationId_fkey" FOREIGN KEY ("assignedGroupId", "organizationId") REFERENCES "WorkGroup"("id", "organizationId") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "FormSchedule" ADD CONSTRAINT "FormSchedule_assignedGroupId_organizationId_fkey" FOREIGN KEY ("assignedGroupId", "organizationId") REFERENCES "WorkGroup"("id", "organizationId") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "SelfInspectionDeviation" ADD CONSTRAINT "SelfInspectionDeviation_responsibleGroupId_organizationId_fkey" FOREIGN KEY ("responsibleGroupId", "organizationId") REFERENCES "WorkGroup"("id", "organizationId") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "MaintenancePlan" ADD CONSTRAINT "MaintenancePlan_assignedGroupId_organizationId_fkey" FOREIGN KEY ("assignedGroupId", "organizationId") REFERENCES "WorkGroup"("id", "organizationId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- The plan work orders that are already due (their day has come, or they were activated) count as told.
UPDATE "WorkflowTask" SET "maintenanceNoticeAt" = CURRENT_TIMESTAMP
WHERE "maintenancePlanId" IS NOT NULL AND "maintenanceNoticeAt" IS NULL
  AND ("maintenanceActivatedAt" IS NOT NULL OR "status" <> 'PLANNED' OR "maintenanceDue" <= to_char(CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm', 'YYYY-MM-DD'));

COMMIT;
