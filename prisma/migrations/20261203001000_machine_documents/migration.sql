-- Dokument på maskinen (0.98.0, 2026-12-02): a file filed directly on a machine in Underhåll (lib/documents/machine-server.ts),
-- also when the machine has no customer. Only additions: one new table with its indexes, its foreign keys (the machine through
-- [machinePartId, organizationId], so a document can never point into another company) and the same CHECKs on the scan as the
-- customers' documents. The old app never reads the table.
BEGIN;

-- CreateTable
CREATE TABLE "MachineDocument" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "machinePartId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "storagePath" TEXT,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "scanStatus" TEXT NOT NULL DEFAULT 'pending',
    "scanSignature" TEXT,
    "scanError" TEXT,
    "scanAttempts" INTEGER NOT NULL DEFAULT 0,
    "scannedAt" TIMESTAMP(3),
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MachineDocument_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MachineDocument_scanStatus_check" CHECK ("scanStatus" IN ('pending', 'clean', 'infected', 'unscanned')),
    -- An infected file keeps no bytes: its row is the record of what was found.
    CONSTRAINT "MachineDocument_infected_no_file_check" CHECK ("scanStatus" <> 'infected' OR "storagePath" IS NULL)
);

-- CreateIndex
CREATE UNIQUE INDEX "MachineDocument_storagePath_key" ON "MachineDocument"("storagePath");

-- CreateIndex
CREATE UNIQUE INDEX "MachineDocument_id_organizationId_key" ON "MachineDocument"("id", "organizationId");

-- CreateIndex
CREATE INDEX "MachineDocument_organizationId_machinePartId_createdAt_idx" ON "MachineDocument"("organizationId", "machinePartId", "createdAt");

-- CreateIndex
CREATE INDEX "MachineDocument_scanStatus_updatedAt_idx" ON "MachineDocument"("scanStatus", "updatedAt");

-- AddForeignKey
ALTER TABLE "MachineDocument" ADD CONSTRAINT "MachineDocument_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MachineDocument" ADD CONSTRAINT "MachineDocument_machinePartId_organizationId_fkey" FOREIGN KEY ("machinePartId", "organizationId") REFERENCES "MachinePart"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
