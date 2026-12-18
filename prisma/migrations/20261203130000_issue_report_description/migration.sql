-- Ärenden (2026-12-03): the person's own text is kept with the issue as a comment row whose author is 'description'
-- (ee/reports/my-issues.ts DESCRIPTION_AUTHOR). The first migration's CHECK only allowed 'team' and 'reporter', so the row was
-- refused. Additive: the CHECK is widened; no row changes.
BEGIN;
ALTER TABLE "IssueReportComment" DROP CONSTRAINT IF EXISTS "IssueReportComment_author_check";
ALTER TABLE "IssueReportComment" ADD CONSTRAINT "IssueReportComment_author_check" CHECK ("author" IN ('team', 'reporter', 'description'));
COMMIT;
