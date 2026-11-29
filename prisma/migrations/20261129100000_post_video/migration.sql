-- Film i inlägg (0.93.0, lib/meta/video.ts): ett inlägg kan ha en film (mp4) i stället för bilder – reel på Instagram och
-- Facebook, video på LinkedIn. Filen ligger i filmlagringen (företagets egen mapp); raden håller nyckeln, namnet, storleken,
-- det som lästes ur filen (videoMeta), varifrån den kom, en pågående uppladdning och den korta publika adressens hash.
--
-- Bara additivt: nya kolumner som tillåter NULL, utan DEFAULT, och ett unikt index på en kolumn där alla befintliga rader får
-- NULL. Ingen befintlig rad skrivs om; den gamla appen läser och skriver aldrig kolumnerna.

BEGIN;

-- AlterTable
ALTER TABLE "SocialPost" ADD COLUMN "videoKey" TEXT;
ALTER TABLE "SocialPost" ADD COLUMN "videoName" TEXT;
ALTER TABLE "SocialPost" ADD COLUMN "videoSize" INTEGER;
ALTER TABLE "SocialPost" ADD COLUMN "videoMeta" JSONB;
ALTER TABLE "SocialPost" ADD COLUMN "videoSource" TEXT;
ALTER TABLE "SocialPost" ADD COLUMN "videoUpload" TEXT;
ALTER TABLE "SocialPost" ADD COLUMN "videoKeyHash" TEXT;
ALTER TABLE "SocialPost" ADD COLUMN "videoKeyExpiresAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "SocialPost_videoKeyHash_key" ON "SocialPost"("videoKeyHash");

COMMIT;
