-- Kundföretag på startsidan (2026-12-19, ärende #86): the companies shown in the carousel between Kontakta oss and the footer, and
-- each company's consent to be shown - who at the company gave it and when, how, where it is kept, the statement it covered, who
-- recorded it, and when and by whom it was revoked. A company is shown only while a consent is in force. Additive only: two new tables.
BEGIN;

CREATE TABLE "LandingCustomer" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "line" TEXT NOT NULL DEFAULT '',
    "logoSrc" TEXT NOT NULL DEFAULT '',
    "logoAlt" TEXT NOT NULL DEFAULT '',
    "shown" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LandingCustomer_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LandingCustomer_name_check" CHECK (length(btrim("name")) > 0),
    CONSTRAINT "LandingCustomer_logo_check" CHECK ("logoSrc" = '' OR "logoSrc" ~ '^/landing-images/[a-f0-9-]{36}\.(webp|png|jpg)$')
);
CREATE INDEX "LandingCustomer_position_idx" ON "LandingCustomer"("position");

CREATE TABLE "LandingCustomerConsent" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "givenBy" TEXT NOT NULL,
    "givenOn" DATE NOT NULL,
    "how" TEXT NOT NULL,
    "reference" TEXT NOT NULL DEFAULT '',
    "statement" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,
    "revokedNote" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "LandingCustomerConsent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LandingCustomerConsent_how_check" CHECK ("how" IN ('email', 'agreement', 'form', 'other')),
    CONSTRAINT "LandingCustomerConsent_given_check" CHECK (length(btrim("givenBy")) > 0 AND length(btrim("statement")) > 0),
    CONSTRAINT "LandingCustomerConsent_revoked_check" CHECK (("revokedAt" IS NULL) = ("revokedById" IS NULL))
);
CREATE INDEX "LandingCustomerConsent_customerId_recordedAt_idx" ON "LandingCustomerConsent"("customerId", "recordedAt");
-- At most one consent in force per company.
CREATE UNIQUE INDEX "LandingCustomerConsent_one_in_force" ON "LandingCustomerConsent"("customerId") WHERE "revokedAt" IS NULL;

ALTER TABLE "LandingCustomerConsent" ADD CONSTRAINT "LandingCustomerConsent_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "LandingCustomer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
