-- Bjud in kundföretag (0.98.0): invitations of new customer companies, the beta rules, a beta end date per company and the
-- modules the beta rules turned on for a company. Additive only: a new table, new columns with defaults or null; the old app
-- never reads them.
--
-- The addresses of the former beta testers list (SystemSettings.loginAccess -> 'beta') become beta invitations here, once:
-- not sent (DRAFT) while the address has no account, so it can still register exactly as before; already used (ACCEPTED,
-- with the company it owns) when the account exists, so its owner keeps being let in. The old list is left in place, unread,
-- so an earlier version still finds it after a rollback.

BEGIN;

ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "betaRules" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "betaEndsAt" TIMESTAMP(3);
-- The modules the beta rules turned on for a beta company, so only those are ever turned off again.
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "betaModulesOn" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TABLE IF NOT EXISTS "CompanyInvitation" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "companyName" TEXT,
    "beta" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "sentAt" TIMESTAMP(3),
    "sendCount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "organizationId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CompanyInvitation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CompanyInvitation_status_check" CHECK ("status" IN ('DRAFT', 'SENT', 'ACCEPTED', 'REVOKED')),
    CONSTRAINT "CompanyInvitation_email_check" CHECK ("email" = lower("email") AND length("email") BETWEEN 3 AND 254),
    CONSTRAINT "CompanyInvitation_companyName_check" CHECK ("companyName" IS NULL OR length("companyName") <= 200),
    CONSTRAINT "CompanyInvitation_sendCount_check" CHECK ("sendCount" >= 0)
);

DO $$ BEGIN
  ALTER TABLE "CompanyInvitation" ADD CONSTRAINT "CompanyInvitation_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "CompanyInvitation_email_status_idx" ON "CompanyInvitation"("email", "status");
CREATE INDEX IF NOT EXISTS "CompanyInvitation_status_createdAt_idx" ON "CompanyInvitation"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "CompanyInvitation_organizationId_idx" ON "CompanyInvitation"("organizationId");
-- At most one open invitation (not sent, or sent) per address.
CREATE UNIQUE INDEX IF NOT EXISTS "CompanyInvitation_open_email_key" ON "CompanyInvitation"("email") WHERE "status" IN ('DRAFT', 'SENT');

-- The former list, one row per valid whole address (a domain was never accepted there).
INSERT INTO "CompanyInvitation" ("id", "email", "beta", "status", "acceptedAt", "organizationId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, listed.email, true,
       CASE WHEN account.id IS NULL THEN 'DRAFT' ELSE 'ACCEPTED' END,
       account."createdAt", owned."organizationId", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT lower(trim(item.value)) AS email
  FROM "SystemSettings" settings
  CROSS JOIN LATERAL jsonb_array_elements_text(
    CASE WHEN jsonb_typeof(settings."loginAccess" -> 'beta') = 'array' THEN settings."loginAccess" -> 'beta' ELSE '[]'::jsonb END
  ) AS item(value)
  WHERE settings."id" = 'global'
) AS listed
LEFT JOIN "User" account ON lower(account."email") = listed.email
LEFT JOIN LATERAL (
  SELECT member."organizationId"
  FROM "OrganizationMember" member
  JOIN "Organization" company ON company."id" = member."organizationId"
  WHERE member."userId" = account."id" AND member."role" = 'OWNER'
    AND (company."betaSince" IS NOT NULL OR company."betaEndedAt" IS NOT NULL)
  ORDER BY member."createdAt"
  LIMIT 1
) AS owned ON true
WHERE listed.email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  AND length(listed.email) <= 254
  AND NOT EXISTS (SELECT 1 FROM "CompanyInvitation" existing WHERE existing."email" = listed.email)
ON CONFLICT DO NOTHING;

COMMIT;
