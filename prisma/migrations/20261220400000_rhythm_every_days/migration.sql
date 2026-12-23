-- Varannan dag: a rhythm may be every N:th day (2–14) counted from a start day, instead of weekdays. Only additions: two nullable
-- columns on the company's rhythm and on the posts' and the films' groups. Null is the weekday rhythm as before, so every rhythm,
-- group and scheduled publication stays exactly as it is, and the old app never reads the new columns.
BEGIN;

-- AlterTable
ALTER TABLE "PostingRhythm" ADD COLUMN     "everyDays" INTEGER,
ADD COLUMN     "startDay" TEXT;

-- AlterTable
ALTER TABLE "PostGroup" ADD COLUMN     "everyDays" INTEGER,
ADD COLUMN     "startDay" TEXT;

-- AlterTable
ALTER TABLE "YouTubeVideoGroup" ADD COLUMN     "everyDays" INTEGER,
ADD COLUMN     "startDay" TEXT;


COMMIT;
