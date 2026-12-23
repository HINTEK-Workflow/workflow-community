-- Grupper av filmer: films scheduled together by a group's rhythm (weekdays and a clock time), in an order set by dragging,
-- as the posts' groups. Only additions: one new table and two new columns with defaults (a loose film: no group, place 0), so
-- every film and every scheduled publication stays exactly as it is, and the old app never reads the new columns.
BEGIN;

-- AlterTable
ALTER TABLE "YouTubeVideo" ADD COLUMN     "groupId" TEXT,
ADD COLUMN     "groupPosition" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "YouTubeVideoGroup" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "weekdays" INTEGER[],
    "time" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "YouTubeVideoGroup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "YouTubeVideoGroup_organizationId_createdAt_idx" ON "YouTubeVideoGroup"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "YouTubeVideoGroup_id_organizationId_key" ON "YouTubeVideoGroup"("id", "organizationId");

-- CreateIndex
CREATE INDEX "YouTubeVideo_organizationId_groupId_groupPosition_idx" ON "YouTubeVideo"("organizationId", "groupId", "groupPosition");

-- AddForeignKey
ALTER TABLE "YouTubeVideo" ADD CONSTRAINT "YouTubeVideo_groupId_organizationId_fkey" FOREIGN KEY ("groupId", "organizationId") REFERENCES "YouTubeVideoGroup"("id", "organizationId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "YouTubeVideoGroup" ADD CONSTRAINT "YouTubeVideoGroup_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


COMMIT;
