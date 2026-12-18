import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/errors";
import { publishTaskChange } from "@/lib/workflow/live-bus";
import { maintenanceAccess, type MaintenanceCaller } from "./model";
import { answerInputSchema, answerLine, ARTICLES_UNANSWERED, parsePlanArticles, parseUsed, PlanArticleProblem, type OrderArticleView } from "./plan-articles";
import { decimal } from "./server";
import { withdrawInTransaction } from "./store-server";

/**
 * Förrådsartiklar on the server (ärende #25; the rules: ./plan-articles.ts). Every read and write is bound to the caller's company;
 * the database checks the plan, the work order and the article again (composite keys). A store place is checked here (it may be
 * removed later, and is then left out).
 */

type Db = Prisma.TransactionClient | typeof prisma;

/** The plan's articles replaced by `raw`, inside the plan's save. The articles and places must be the company's. */
export async function savePlanArticles(tx: Prisma.TransactionClient, organizationId: string, planId: string, raw: unknown) {
  let rows: ReturnType<typeof parsePlanArticles>;
  try { rows = parsePlanArticles(raw); } catch (error) { if (error instanceof PlanArticleProblem) throw new ApiError(422, error.message); throw error; }
  const itemIds = rows.map((row) => row.itemId);
  const locationIds = [...new Set(rows.flatMap((row) => row.locationId ? [row.locationId] : []))];
  const [items, locations] = await Promise.all([
    itemIds.length ? tx.storeItem.findMany({ where: { organizationId, id: { in: itemIds } }, select: { id: true } }) : [],
    locationIds.length ? tx.storeLocation.findMany({ where: { organizationId, id: { in: locationIds } }, select: { id: true } }) : [],
  ]);
  if (items.length !== itemIds.length) throw new ApiError(404, "Artikeln hittades inte i förrådet.");
  if (locations.length !== locationIds.length) throw new ApiError(404, "Förrådsplatsen hittades inte.");
  await tx.maintenancePlanArticle.deleteMany({ where: { organizationId, planId } });
  if (rows.length) await tx.maintenancePlanArticle.createMany({ data: rows.map((row, position) => ({ organizationId, planId, itemId: row.itemId, quantity: row.quantity, locationId: row.locationId, position })) });
}

/** The plans' articles for the plan views (name, unit, quantity, place). */
export async function planArticlesOf(organizationId: string, planIds: string[], db: Db = prisma) {
  if (!planIds.length) return new Map<string, { itemId: string; name: string; unit: string; quantity: number; locationId: string | null }[]>();
  const rows = await db.maintenancePlanArticle.findMany({ where: { organizationId, planId: { in: planIds } }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], take: 2000,
    select: { planId: true, itemId: true, quantity: true, locationId: true, item: { select: { name: true, unit: true } } } });
  const map = new Map<string, { itemId: string; name: string; unit: string; quantity: number; locationId: string | null }[]>();
  for (const row of rows) map.set(row.planId, [...(map.get(row.planId) ?? []), { itemId: row.itemId, name: row.item.name, unit: row.item.unit, quantity: decimal(row.quantity) ?? 0, locationId: row.locationId }]);
  return map;
}

/** A new occurrence's work order gets the plan's suggestion (nothing is drawn). */
export async function copyPlanArticles(tx: Prisma.TransactionClient, organizationId: string, planId: string, workOrderId: string) {
  const rows = await tx.maintenancePlanArticle.findMany({ where: { organizationId, planId }, orderBy: { position: "asc" }, take: 50 });
  if (!rows.length) return;
  await tx.workOrderArticle.createMany({ data: rows.map((row) => ({ organizationId, workOrderId, itemId: row.itemId, suggestedQuantity: row.quantity, locationId: row.locationId, position: row.position })), skipDuplicates: true });
}

/**
 * The plan changed its articles: the work orders nobody has started on (the vilande ones) take the new suggestion. An answered
 * article is never touched; an order that is started keeps what it had.
 */
export async function refreshDormantArticles(tx: Prisma.TransactionClient, organizationId: string, planId: string, orderIds: string[]) {
  if (!orderIds.length) return;
  await tx.workOrderArticle.deleteMany({ where: { organizationId, workOrderId: { in: orderIds }, answeredAt: null } });
  for (const orderId of orderIds) await copyPlanArticles(tx, organizationId, planId, orderId);
}

async function readOrder(caller: MaintenanceCaller, workOrderId: string) {
  const access = maintenanceAccess(caller);
  if (!access.cloud || !(access.workOrderRead || access.read)) throw new ApiError(404, "Arbetsordern hittades inte.");
  const order = await prisma.workflowTask.findFirst({ where: { id: workOrderId, organizationId: caller.organizationId, kind: "WORK_ORDER" }, select: { id: true, status: true, title: true, version: true } });
  if (!order) throw new ApiError(404, "Arbetsordern hittades inte.");
  return { order, access };
}

/** The work order's suggested articles with the answers so far and where each can be taken from. */
export async function workOrderArticles(caller: MaintenanceCaller, workOrderId: string): Promise<{ articles: OrderArticleView[]; canAnswer: boolean }> {
  const { order, access } = await readOrder(caller, workOrderId);
  const rows = await prisma.workOrderArticle.findMany({
    where: { organizationId: caller.organizationId, workOrderId: order.id }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], take: 50,
    select: { id: true, itemId: true, suggestedQuantity: true, locationId: true, usedQuantity: true, answeredAt: true, answeredById: true,
      item: { select: { name: true, unit: true, balances: { select: { locationId: true, quantity: true, location: { select: { name: true, isActive: true } } } } } } },
  });
  const who = rows.some((row) => row.answeredById) ? await prisma.user.findMany({ where: { id: { in: rows.flatMap((row) => row.answeredById ? [row.answeredById] : []) } }, select: { id: true, name: true, email: true } }) : [];
  const names = new Map(who.map((user) => [user.id, user.name || user.email]));
  return {
    articles: rows.map((row) => ({
      id: row.id, itemId: row.itemId, name: row.item.name, unit: row.item.unit, suggested: decimal(row.suggestedQuantity) ?? 0, locationId: row.locationId,
      used: row.answeredAt ? decimal(row.usedQuantity) ?? 0 : null, answeredAt: row.answeredAt?.toISOString() ?? null, answeredByName: row.answeredById ? names.get(row.answeredById) ?? "" : "",
      places: row.item.balances.filter((balance) => balance.location.isActive).map((balance) => ({ id: balance.locationId, name: balance.location.name, quantity: decimal(balance.quantity) ?? 0 })).sort((a, b) => b.quantity - a.quantity),
    })),
    canAnswer: access.workOrderEdit && order.status !== "COMPLETED" && order.status !== "CANCELLED",
  };
}

/**
 * "Hur många användes?" answered: each article once. In one transaction per article: the answer is stored only while none is (so two
 * time reports at once never draw twice), and the used quantity is drawn on this work order from the chosen place (else the plan's,
 * else the one with enough). 0 draws nothing. Whoever may change work orders answers; the article must be the plan's suggestion on
 * this order. Returns the lines of what was recorded.
 */
export async function answerArticles(caller: MaintenanceCaller, workOrderId: string, raw: unknown) {
  const { order, access } = await readOrder(caller, workOrderId);
  if (!access.workOrderEdit) throw new ApiError(403, "Du saknar behörighet att ändra arbetsordern.");
  if (order.status === "COMPLETED" || order.status === "CANCELLED") throw new ApiError(409, "Arbetsordern är avslutad. Öppna den igen först.");
  const answers = answerInputSchema.parse(raw);
  const rows = await prisma.workOrderArticle.findMany({ where: { organizationId: caller.organizationId, workOrderId: order.id, id: { in: answers.map((answer) => answer.id) } }, select: { id: true, itemId: true, locationId: true, answeredAt: true, item: { select: { name: true, unit: true } } } });
  if (rows.length !== new Set(answers.map((answer) => answer.id)).size) throw new ApiError(404, "Artikeln hör inte till arbetsordern.");
  const parsed = answers.map((answer) => {
    const used = parseUsed(answer.used);
    if (used === null) throw new ApiError(422, "Ange hur många som användes (0 eller fler).");
    return { ...answer, used };
  });
  const lines: string[] = [];
  let version: number | null = null;
  for (const answer of parsed) {
    const row = rows.find((item) => item.id === answer.id)!;
    if (row.answeredAt) continue;
    const done = await prisma.$transaction(async (tx) => {
      const claimed = await tx.workOrderArticle.updateMany({ where: { id: row.id, organizationId: caller.organizationId, answeredAt: null }, data: { answeredAt: new Date(), answeredById: caller.userId, usedQuantity: answer.used } });
      if (!claimed.count) return null;
      if (answer.used <= 0) return { version: null };
      const locationId = answer.locationId ?? row.locationId ?? undefined;
      const moved = await withdrawInTransaction(tx, caller, { itemId: row.itemId, locationId, quantity: answer.used, workOrderId: order.id, note: "Förrådsartikel från underhållsplanen" });
      await tx.workOrderArticle.updateMany({ where: { id: row.id, organizationId: caller.organizationId }, data: { transactionId: moved.id } });
      return { version: moved.version };
    });
    if (!done) continue;
    if (done.version) version = done.version;
    lines.push(answerLine({ name: row.item.name, unit: row.item.unit, used: answer.used }));
  }
  if (version !== null) {
    const user = await prisma.user.findUnique({ where: { id: caller.userId }, select: { name: true, email: true } }).catch(() => null);
    publishTaskChange(order.id, { version, byUserId: caller.userId, byName: user?.name || user?.email || "", reason: "save" });
  }
  return { ok: true, recorded: lines };
}

/** Färdigställ is refused while a suggested article has no answer (ärende #25: "senast vid avslut"). */
export async function requireArticlesAnswered(organizationId: string, workOrderId: string, db: Db = prisma) {
  const open = await db.workOrderArticle.count({ where: { organizationId, workOrderId, answeredAt: null } });
  if (open) throw new ApiError(422, ARTICLES_UNANSWERED);
}
