-- Grupper av inlägg (2026-12-01): a group of posts with its own rhythm and default sending settings, in the same list as
-- the posts on Inlägg. Every content series (Ny serie, I tur och ordning) becomes a group with the same id, and its posts join it in
-- the series' order. The automatic approval of API assignments moves onto each key (keyRules) and counts its caps per key
-- (autoApprovedKeyId). Additive: new columns with defaults and one new table; the old tables stay until a later round, and the
-- old app never reads the new columns.
BEGIN;

-- AlterTable
ALTER TABLE "SocialPost" ADD COLUMN "groupId" TEXT,
ADD COLUMN "groupPosition" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ContentAssignment" ADD COLUMN "autoApprovedKeyId" TEXT;

-- AlterTable
ALTER TABLE "AutoPublishSetting" ADD COLUMN "keyRules" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "PostGroup" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "weekdays" INTEGER[],
    "time" TEXT NOT NULL,
    "toFacebook" BOOLEAN NOT NULL DEFAULT true,
    "toInstagram" BOOLEAN NOT NULL DEFAULT true,
    "toLinkedIn" BOOLEAN NOT NULL DEFAULT false,
    "hashtags" TEXT NOT NULL DEFAULT '',
    "link" TEXT,
    "campaignLinks" BOOLEAN NOT NULL DEFAULT true,
    "aiGenerated" BOOLEAN NOT NULL DEFAULT false,
    "template" TEXT,
    "logoVariant" TEXT,
    "logoSize" TEXT,
    "logoPlate" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PostGroup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PostGroup_organizationId_createdAt_idx" ON "PostGroup"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PostGroup_id_organizationId_key" ON "PostGroup"("id", "organizationId");

-- CreateIndex
CREATE INDEX "SocialPost_organizationId_groupId_groupPosition_idx" ON "SocialPost"("organizationId", "groupId", "groupPosition");

-- AddForeignKey
ALTER TABLE "SocialPost" ADD CONSTRAINT "SocialPost_groupId_organizationId_fkey" FOREIGN KEY ("groupId", "organizationId") REFERENCES "PostGroup"("id", "organizationId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostGroup" ADD CONSTRAINT "PostGroup_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Data: every content series becomes a group (same id, name, rhythm and channels); the look and the hashtags come from the series'
-- first post that still exists. A series without weekdays or time gets Monday, Wednesday and Friday at 08:00.
INSERT INTO "PostGroup" ("id", "organizationId", "name", "weekdays", "time", "toFacebook", "toInstagram", "toLinkedIn", "hashtags",
  "template", "logoVariant", "logoSize", "logoPlate", "createdById", "createdAt", "updatedAt")
SELECT s."id", s."organizationId", LEFT(COALESCE(NULLIF(BTRIM(s."name"), ''), 'Grupp'), 80),
  CASE WHEN COALESCE(array_length(s."weekdays", 1), 0) > 0 THEN s."weekdays" ELSE ARRAY[0, 2, 4] END,
  CASE WHEN s."time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN s."time" ELSE '08:00' END,
  'facebook' = ANY (s."channels"), 'instagram' = ANY (s."channels"), 'linkedin' = ANY (s."channels"),
  COALESCE(f."hashtags", ''), f."template", f."logoVariant", f."logoSize", f."logoPlate",
  s."createdById", s."createdAt", CURRENT_TIMESTAMP
FROM "ContentSeries" s
LEFT JOIN LATERAL (
  SELECT p."hashtags", p."template", p."logoVariant", p."logoSize", p."logoPlate"
  FROM "ContentSeriesItem" i
  JOIN "SocialPost" p ON p."id" = i."postId" AND p."organizationId" = s."organizationId"
  WHERE i."seriesId" = s."id"
  ORDER BY i."position" ASC
  LIMIT 1
) f ON TRUE
ON CONFLICT ("id") DO NOTHING;

-- The series' posts join their group in the series' order (a post of the same company only).
UPDATE "SocialPost" p
SET "groupId" = i."seriesId", "groupPosition" = i."position"
FROM "ContentSeriesItem" i
JOIN "ContentSeries" s ON s."id" = i."seriesId"
WHERE p."id" = i."postId" AND p."organizationId" = s."organizationId";

-- The automatic approval per key: every key the company rule named keeps the rule's channels and caps as its own.
UPDATE "AutoPublishSetting" a
SET "keyRules" = COALESCE((
  SELECT jsonb_object_agg(k, jsonb_build_object('channels', to_jsonb(a."channels"), 'caps', a."caps"))
  FROM unnest(a."keyIds") AS k
), '{}'::jsonb)
WHERE COALESCE(array_length(a."keyIds", 1), 0) > 0;

COMMIT;
