-- Begär support (2026-12-19): READ is the read-only grant every existing row keeps; ADMIN opens the company as its admin. Additive only.
BEGIN;

ALTER TABLE "SupportAccessGrant" ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'READ';

COMMIT;
