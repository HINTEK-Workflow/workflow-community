-- Pausad (ärende #39, 2026-12-06): a round keeps the days it was paused ([{ from, to }], to null while it is paused), so its
-- occurrences then are never counted as missed once it is turned on again. Engångspåfyllnad: one row per data fill that has run to
-- the end, so it never runs again (the log entries of brister in protocols färdigställda before Avvikelser got them).
-- Additive for the old app: a column with a default it never reads, and a new table it never reads.
BEGIN;

-- AlterTable
ALTER TABLE "FormSchedule" ADD COLUMN "pauses" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "DataFill" (
    "key" TEXT NOT NULL,
    "doneAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "summary" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "DataFill_pkey" PRIMARY KEY ("key")
);

COMMIT;
