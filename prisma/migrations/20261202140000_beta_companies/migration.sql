-- Betatestare (2026-12-02): a beta company tests Workflow for free under short beta terms until HINTEK ends the beta.
-- Organization.betaSince (null = not a beta company), betaEndedAt (the ordinary trial counts from here), betaId (a
-- pseudonymous id that marks the company's issue reports; unique), and the legal
-- document type BETA, and the table of pictures attached to issue reports (IssueReportImage). The list of beta testers is a login setting (SystemSettings.loginAccess, no new column). Additive
-- only: nullable columns; the old app never reads them. The new enum value is not used in this migration.

BEGIN;

ALTER TYPE "LegalDocumentType" ADD VALUE IF NOT EXISTS 'BETA';

ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "betaSince" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "betaEndedAt" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "betaId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Organization_betaId_key" ON "Organization"("betaId");

-- Bilder i Rapportera fel eller förslag: the pictures of a report, on the own storage only, scanned before anyone sees them.
CREATE TABLE IF NOT EXISTS "IssueReportImage" (
    "id" TEXT NOT NULL,
    "issueNumber" INTEGER,
    "organizationId" TEXT,
    "uploadedById" TEXT NOT NULL,
    "storagePath" TEXT,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "scanStatus" TEXT NOT NULL DEFAULT 'pending',
    "scanSignature" TEXT,
    "scanError" TEXT,
    "scanAttempts" INTEGER NOT NULL DEFAULT 0,
    "scannedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "IssueReportImage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "IssueReportImage_issueNumber_idx" ON "IssueReportImage"("issueNumber");
CREATE INDEX IF NOT EXISTS "IssueReportImage_uploadedById_createdAt_idx" ON "IssueReportImage"("uploadedById", "createdAt");
CREATE INDEX IF NOT EXISTS "IssueReportImage_createdAt_idx" ON "IssueReportImage"("createdAt");

COMMIT;
