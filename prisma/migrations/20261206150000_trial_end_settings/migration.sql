-- Provperiodens slut (0.99.3, Cloud): the trial length and the time a company that never ordered Cloud is kept in read mode
-- become settings (SystemSettings.trial, empty = 30 and 60 days), each new Cloud company gets its own trial end
-- (Organization.trialEndsAt), the reminders before the end get their own rows (TrialNotice, the bell and the billing e-mail
-- queue), and a closure countdown remembers that it began with an ended trial (CompanyClosure.trial). Additive for the old app:
-- new nullable columns and columns with defaults, and a new table. Every existing company keeps trialEndsAt NULL, which means
-- never locked, so nobody is locked by this migration.
BEGIN;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN "trialEndsAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "SystemSettings" ADD COLUMN "trial" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "CompanyClosure" ADD COLUMN "trial" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "TrialNotice" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "emailStatus" "BillingNoticeEmailStatus" NOT NULL DEFAULT 'QUEUED',
    "emailSentAt" TIMESTAMP(3),
    "emailLastAttemptAt" TIMESTAMP(3),
    "emailAttemptCount" INTEGER NOT NULL DEFAULT 0,
    "emailFailure" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrialNotice_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TrialNotice_stage_check" CHECK ("stage" IN ('DAY_7', 'DAY_1', 'DAY_0'))
);

-- CreateIndex
CREATE UNIQUE INDEX "TrialNotice_organizationId_stage_endsAt_key" ON "TrialNotice"("organizationId", "stage", "endsAt");

-- CreateIndex
CREATE INDEX "TrialNotice_organizationId_resolvedAt_idx" ON "TrialNotice"("organizationId", "resolvedAt");

-- CreateIndex
CREATE INDEX "TrialNotice_emailStatus_createdAt_idx" ON "TrialNotice"("emailStatus", "createdAt");

-- AddForeignKey
ALTER TABLE "TrialNotice" ADD CONSTRAINT "TrialNotice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
