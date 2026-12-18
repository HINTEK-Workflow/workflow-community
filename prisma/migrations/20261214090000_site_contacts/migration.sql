-- Kontakter (2026-12-14): the people who have asked to be contacted through the public site's form or question box. A row is written
-- only when the visitor presses Skicka; never an IP address and never an anonymous visitor's question. Rows are removed by the nightly
-- cleanup a chosen time after the last change. Additive only: one new table and one column with a default.
BEGIN;

CREATE TABLE "SiteContact" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "company" TEXT NOT NULL DEFAULT '',
    "message" TEXT NOT NULL DEFAULT '',
    "chatQuestions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "keywords" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "buyingSignal" BOOLEAN NOT NULL DEFAULT false,
    "laterConsent" BOOLEAN NOT NULL DEFAULT false,
    "laterConsentAt" TIMESTAMP(3),
    "laterConsentVersion" TEXT,
    "status" TEXT NOT NULL DEFAULT 'new',
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SiteContact_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SiteContact_status_check" CHECK ("status" IN ('new', 'contacted', 'done')),
    CONSTRAINT "SiteContact_reachable_check" CHECK ("email" <> '' OR "phone" <> ''),
    CONSTRAINT "SiteContact_consent_check" CHECK ("laterConsent" = ("laterConsentAt" IS NOT NULL AND "laterConsentVersion" IS NOT NULL))
);
CREATE INDEX "SiteContact_status_createdAt_idx" ON "SiteContact"("status", "createdAt");
CREATE INDEX "SiteContact_updatedAt_idx" ON "SiteContact"("updatedAt");

ALTER TABLE "SystemSettings" ADD COLUMN "siteContacts" JSONB NOT NULL DEFAULT '{}';

COMMIT;
