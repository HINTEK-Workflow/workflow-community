import { z } from "zod";
import { parseQuantity, quantityText } from "./model";

/**
 * Förrådsartiklar på underhållsplanen (ärende #25, 2026-12-04): "Var sjätte månad ska tre luftfilter kontrolleras och bytas
 * vid behov." A plan suggests one or more store articles with a quantity (and, if wanted, the store place). Each new work order of
 * the plan gets the suggestion – nothing is drawn when it is made or activated. When time is reported on the order, Workflow asks
 * how many were actually used; at the latest Färdigställ asks, even without new time. 0 is an answer (nothing drawn). The answer is
 * drawn once, on that work order, from the chosen place; more time reports never draw it again. The store's own Inleverans, Uttag,
 * Inventering and the log are unchanged. Pure: the input, the answer and the words.
 */

export const PLAN_ARTICLE_LIMIT = 20;
const id = z.string().trim().min(1).max(100);
const quantity = z.union([z.string().trim().max(20), z.number()]);

export const planArticlesInputSchema = z.array(z.object({ itemId: id, quantity, locationId: id.nullable().optional() })).max(PLAN_ARTICLE_LIMIT, `Högst ${PLAN_ARTICLE_LIMIT} artiklar per plan.`).default([]);
export type PlanArticleInput = z.infer<typeof planArticlesInputSchema>[number];

/** The plan's articles as stored: one row per article, the quantity more than 0. Throws the first problem in words. */
export function parsePlanArticles(raw: unknown): { itemId: string; quantity: number; locationId: string | null }[] {
  const rows = planArticlesInputSchema.parse(raw ?? []);
  const seen = new Set<string>();
  return rows.map((row) => {
    if (seen.has(row.itemId)) throw new PlanArticleProblem("Samma artikel står två gånger. Ange antalet på en rad.");
    seen.add(row.itemId);
    const value = parseQuantity(row.quantity);
    if (value === null) throw new PlanArticleProblem("Ange ett antal större än noll för varje artikel.");
    return { itemId: row.itemId, quantity: value, locationId: row.locationId ?? null };
  });
}
export class PlanArticleProblem extends Error {}

export const answerInputSchema = z.array(z.object({ id, used: quantity, locationId: id.nullable().optional() })).min(1).max(PLAN_ARTICLE_LIMIT);

/** "Hur många användes?": 0 or more (never empty). */
export function parseUsed(value: string | number): number | null {
  return parseQuantity(value, { allowZero: true });
}

export type OrderArticleView = {
  id: string; itemId: string; name: string; unit: string; suggested: number; locationId: string | null;
  /** The answer, or null while it is not given. */
  used: number | null; answeredAt: string | null; answeredByName: string;
  /** Where it can be taken from: the active places with their balances (most first). */
  places: { id: string; name: string; quantity: number }[];
};

export const unanswered = <T extends Pick<OrderArticleView, "used">>(rows: readonly T[]) => rows.filter((row) => row.used === null);

/** Färdigställ's refusal while an article has no answer. */
export const ARTICLES_UNANSWERED = "Ange hur många förrådsartiklar som användes innan du färdigställer arbetsordern. Skriv 0 om inget användes.";

/** One line per answer for the order's history and the toast. */
export const answerLine = (row: { name: string; unit: string; used: number }) => row.used > 0 ? `${quantityText(row.used)} ${row.unit} ${row.name}` : `Inga ${row.name}`;

/**
 * Uttagsdialogen (ärende #25): a work order's name in a choice, with its day when another order in the list has the same name (a
 * plan's occurrences are all called "Byt filter – Fläkt 2"), so the right one is easy to choose.
 */
export function workOrderChoiceLabels(orders: readonly { id: string; title: string; day?: string }[]): Record<string, string> {
  const count = new Map<string, number>();
  for (const order of orders) count.set(order.title, (count.get(order.title) ?? 0) + 1);
  return Object.fromEntries(orders.map((order) => [order.id, (count.get(order.title) ?? 0) > 1 && order.day ? `${order.title} · ${order.day}` : order.title]));
}

/** The plan's articles in one line ("3 st Luftfilter, 1 st Fettpatron"). */
export const planArticlesText = (rows: readonly { name: string; unit: string; quantity: number }[]) =>
  rows.map((row) => `${quantityText(row.quantity)} ${row.unit} ${row.name}`).join(", ");
