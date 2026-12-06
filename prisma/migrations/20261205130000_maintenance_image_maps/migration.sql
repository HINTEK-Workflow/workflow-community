-- Bildkarta (2026-12-05, lib/maintenance/image-map-server.ts): a picture of the plant with buttons, areas, lines and symbols that
-- point into Underhåll's tree, one optional map per node – Alla platser (the main map), a place, or a machine or part – and the pictures
-- uploaded as their backgrounds. Only additions: two new tables with their indexes, CHECKs and foreign keys. The owner is reached through
-- [placeId, organizationId] or [partId, organizationId] and an uploaded background through [mapImageId, organizationId], so a map can
-- never belong to, or show a picture of, another company. The old app never reads the tables.
BEGIN;

-- CreateTable
CREATE TABLE "MaintenanceImageMap" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "placeId" TEXT,
    "partId" TEXT,
    "backgroundKind" TEXT NOT NULL DEFAULT 'sample',
    "partImageId" TEXT,
    "mapImageId" TEXT,
    "aspect" DOUBLE PRECISION NOT NULL DEFAULT 1.6,
    "elements" JSONB NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaintenanceImageMap_pkey" PRIMARY KEY ("id"),
    -- Exactly the owner its scope names: the main map none, a place its place, a machine or part its part.
    CONSTRAINT "MaintenanceImageMap_scope_check" CHECK (
        ("scope" = 'ALL' AND "placeId" IS NULL AND "partId" IS NULL)
        OR ("scope" = 'PLACE' AND "placeId" IS NOT NULL AND "partId" IS NULL)
        OR ("scope" = 'PART' AND "partId" IS NOT NULL AND "placeId" IS NULL)),
    -- The background: one of the two example drawings, one of the company's part pictures, or an uploaded picture – never an address.
    CONSTRAINT "MaintenanceImageMap_background_check" CHECK (
        ("backgroundKind" IN ('sample', 'site') AND "partImageId" IS NULL AND "mapImageId" IS NULL)
        OR ("backgroundKind" = 'part_image' AND "partImageId" IS NOT NULL AND "mapImageId" IS NULL)
        OR ("backgroundKind" = 'upload' AND "mapImageId" IS NOT NULL AND "partImageId" IS NULL)),
    CONSTRAINT "MaintenanceImageMap_aspect_check" CHECK ("aspect" > 0.1 AND "aspect" < 10),
    CONSTRAINT "MaintenanceImageMap_elements_check" CHECK (jsonb_typeof("elements") = 'array')
);

-- CreateTable
CREATE TABLE "MaintenanceMapImage" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MaintenanceMapImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MaintenanceImageMap_organizationId_mapImageId_idx" ON "MaintenanceImageMap"("organizationId", "mapImageId");

-- CreateIndex
CREATE UNIQUE INDEX "MaintenanceImageMap_id_organizationId_key" ON "MaintenanceImageMap"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "MaintenanceImageMap_organizationId_placeId_key" ON "MaintenanceImageMap"("organizationId", "placeId");

-- CreateIndex
CREATE UNIQUE INDEX "MaintenanceImageMap_organizationId_partId_key" ON "MaintenanceImageMap"("organizationId", "partId");

-- One main map per company (Alla platser).
CREATE UNIQUE INDEX "MaintenanceImageMap_organizationId_all_key" ON "MaintenanceImageMap"("organizationId") WHERE "scope" = 'ALL';

-- CreateIndex
CREATE UNIQUE INDEX "MaintenanceMapImage_storagePath_key" ON "MaintenanceMapImage"("storagePath");

-- CreateIndex
CREATE INDEX "MaintenanceMapImage_organizationId_createdAt_idx" ON "MaintenanceMapImage"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MaintenanceMapImage_id_organizationId_key" ON "MaintenanceMapImage"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "MaintenanceImageMap" ADD CONSTRAINT "MaintenanceImageMap_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceImageMap" ADD CONSTRAINT "MaintenanceImageMap_placeId_organizationId_fkey" FOREIGN KEY ("placeId", "organizationId") REFERENCES "MaintenancePlace"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceImageMap" ADD CONSTRAINT "MaintenanceImageMap_partId_organizationId_fkey" FOREIGN KEY ("partId", "organizationId") REFERENCES "MachinePart"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceImageMap" ADD CONSTRAINT "MaintenanceImageMap_mapImageId_organizationId_fkey" FOREIGN KEY ("mapImageId", "organizationId") REFERENCES "MaintenanceMapImage"("id", "organizationId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceMapImage" ADD CONSTRAINT "MaintenanceMapImage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
