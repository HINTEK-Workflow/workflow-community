-- Förrådsartiklar på underhållsplanen (ärende #25, ägaren 2026-12-04, lib/maintenance/plan-articles.ts): a plan suggests store
-- articles with a quantity; each new work order of the plan gets the suggestion, and the use is asked at time reporting (at the
-- latest at Färdigställ). The withdrawal is made once, with the answer. Additive only: two new tables; no row changes.

BEGIN;

CREATE TABLE IF NOT EXISTS "MaintenancePlanArticle" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" DECIMAL(14,4) NOT NULL,
    "locationId" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MaintenancePlanArticle_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MaintenancePlanArticle_quantity_check" CHECK ("quantity" > 0)
);
CREATE INDEX IF NOT EXISTS "MaintenancePlanArticle_organizationId_itemId_idx" ON "MaintenancePlanArticle"("organizationId", "itemId");
CREATE UNIQUE INDEX IF NOT EXISTS "MaintenancePlanArticle_planId_itemId_key" ON "MaintenancePlanArticle"("planId", "itemId");
ALTER TABLE "MaintenancePlanArticle" ADD CONSTRAINT "MaintenancePlanArticle_planId_organizationId_fkey" FOREIGN KEY ("planId", "organizationId") REFERENCES "MaintenancePlan"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MaintenancePlanArticle" ADD CONSTRAINT "MaintenancePlanArticle_itemId_organizationId_fkey" FOREIGN KEY ("itemId", "organizationId") REFERENCES "StoreItem"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "WorkOrderArticle" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "suggestedQuantity" DECIMAL(14,4) NOT NULL,
    "locationId" TEXT,
    "usedQuantity" DECIMAL(14,4),
    "answeredAt" TIMESTAMP(3),
    "answeredById" TEXT,
    "transactionId" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WorkOrderArticle_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WorkOrderArticle_quantity_check" CHECK ("suggestedQuantity" >= 0 AND ("usedQuantity" IS NULL OR "usedQuantity" >= 0)),
    -- An answer has its quantity and when; an unanswered row has neither.
    CONSTRAINT "WorkOrderArticle_answer_check" CHECK (("answeredAt" IS NULL) = ("usedQuantity" IS NULL))
);
CREATE INDEX IF NOT EXISTS "WorkOrderArticle_organizationId_itemId_idx" ON "WorkOrderArticle"("organizationId", "itemId");
CREATE UNIQUE INDEX IF NOT EXISTS "WorkOrderArticle_workOrderId_itemId_key" ON "WorkOrderArticle"("workOrderId", "itemId");
ALTER TABLE "WorkOrderArticle" ADD CONSTRAINT "WorkOrderArticle_workOrderId_organizationId_fkey" FOREIGN KEY ("workOrderId", "organizationId") REFERENCES "WorkflowTask"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkOrderArticle" ADD CONSTRAINT "WorkOrderArticle_itemId_organizationId_fkey" FOREIGN KEY ("itemId", "organizationId") REFERENCES "StoreItem"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
