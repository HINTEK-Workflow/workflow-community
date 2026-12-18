-- Bildkartans planritning och skala (2026-12-07, lib/maintenance/floor-plan.ts): a map may hold a drawn floor plan – walls,
-- doors, gates and room names in mm – and the scale of its sheet, as one JSON object, drawn alone (backgroundKind 'plan') or on top of
-- a picture. Additive: a new nullable column (every saved map keeps null and opens as before) and the background check widened with
-- 'plan'; every stored row already passes the wider check. The old app never reads the column or writes 'plan'.
BEGIN;
ALTER TABLE "MaintenanceImageMap" ADD COLUMN "plan" JSONB;
ALTER TABLE "MaintenanceImageMap" ADD CONSTRAINT "MaintenanceImageMap_plan_check" CHECK ("plan" IS NULL OR jsonb_typeof("plan") = 'object');
ALTER TABLE "MaintenanceImageMap" DROP CONSTRAINT IF EXISTS "MaintenanceImageMap_background_check";
ALTER TABLE "MaintenanceImageMap" ADD CONSTRAINT "MaintenanceImageMap_background_check" CHECK (
    ("backgroundKind" IN ('sample', 'site', 'plan') AND "partImageId" IS NULL AND "mapImageId" IS NULL)
    OR ("backgroundKind" = 'part_image' AND "partImageId" IS NOT NULL AND "mapImageId" IS NULL)
    OR ("backgroundKind" = 'upload' AND "mapImageId" IS NOT NULL AND "partImageId" IS NULL));
COMMIT;
