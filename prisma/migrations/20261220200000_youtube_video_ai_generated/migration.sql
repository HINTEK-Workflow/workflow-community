-- Filmer: whether the film contains AI-made sound or picture. Sent to YouTube as status.containsSyntheticMedia with the
-- upload and every change of a published film. Off for every film from the start. Only an addition.
BEGIN;

ALTER TABLE "YouTubeVideo" ADD COLUMN "aiGenerated" BOOLEAN NOT NULL DEFAULT false;

COMMIT;
