-- Mina ärenden (2026-12-03, Cloud): the app's own copy of the issues signed-in people send through Rapportera fel eller
-- förslag, and the answers on them (ee/reports/issue-sync.ts keeps them in step with the private issue repository). Additive
-- only: two new tables with their indexes and CHECKs; the old app never reads them.

BEGIN;

CREATE TABLE IF NOT EXISTS "IssueReport" (
    "id" TEXT NOT NULL,
    "repo" TEXT NOT NULL,
    "issueNumber" INTEGER NOT NULL,
    "organizationId" TEXT,
    "reportedById" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'received',
    "solvedVersion" TEXT,
    "closeReason" TEXT,
    "githubUpdatedAt" TIMESTAMP(3),
    "lastSyncedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "noticeSeq" INTEGER NOT NULL DEFAULT 0,
    "noticeAt" TIMESTAMP(3),
    "noticeText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "IssueReport_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "IssueReport_issueNumber_check" CHECK ("issueNumber" > 0),
    CONSTRAINT "IssueReport_title_check" CHECK (length("title") BETWEEN 1 AND 200),
    CONSTRAINT "IssueReport_kind_check" CHECK ("kind" IN ('fel', 'forbattring', 'rapport')),
    CONSTRAINT "IssueReport_status_check" CHECK ("status" IN ('received', 'sorted', 'in_progress', 'released', 'solved', 'closed')),
    CONSTRAINT "IssueReport_solvedVersion_check" CHECK ("solvedVersion" IS NULL OR "solvedVersion" ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'),
    CONSTRAINT "IssueReport_noticeSeq_check" CHECK ("noticeSeq" >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS "IssueReport_repo_issueNumber_key" ON "IssueReport"("repo", "issueNumber");
CREATE INDEX IF NOT EXISTS "IssueReport_organizationId_createdAt_idx" ON "IssueReport"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "IssueReport_reportedById_createdAt_idx" ON "IssueReport"("reportedById", "createdAt");
CREATE INDEX IF NOT EXISTS "IssueReport_repo_closedAt_idx" ON "IssueReport"("repo", "closedAt");

CREATE TABLE IF NOT EXISTS "IssueReportComment" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "githubId" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "images" INTEGER NOT NULL DEFAULT 0,
    "postedAt" TIMESTAMP(3) NOT NULL,
    "editedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "IssueReportComment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "IssueReportComment_author_check" CHECK ("author" IN ('team', 'reporter')),
    CONSTRAINT "IssueReportComment_body_check" CHECK (length("body") <= 5000),
    CONSTRAINT "IssueReportComment_images_check" CHECK ("images" >= 0)
);
DO $$ BEGIN
  ALTER TABLE "IssueReportComment" ADD CONSTRAINT "IssueReportComment_reportId_fkey"
    FOREIGN KEY ("reportId") REFERENCES "IssueReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS "IssueReportComment_reportId_githubId_key" ON "IssueReportComment"("reportId", "githubId");
CREATE INDEX IF NOT EXISTS "IssueReportComment_reportId_postedAt_idx" ON "IssueReportComment"("reportId", "postedAt");

COMMIT;
