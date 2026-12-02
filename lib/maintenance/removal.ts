import { plural } from "@/lib/plural";
import type { PartStatus } from "./model";

/**
 * Ta bort i Underhåll säger det före, inte efter (2026-12-01): a part, a plan or a store place that cannot be removed is
 * never offered a red Ta bort that fails after the click. The page asks the server first (`?part=removal`); the answer is one of
 * - null: nothing hangs on it, the ordinary question with a red Ta bort;
 * - "blocked": something must be done first (parts under it, a balance); the reason as a toast, no question;
 * - "history": it has history and stays; the question offers the right thing instead (Avveckla a part, Pausa a plan or a store place).
 * The server's delete keeps the same rule and the same words. Pure and shared by the server, the demo, the pages and the tests.
 */
export type RemovalKind = "blocked" | "history";
export type Removal = { kind: RemovalKind; text: string } | null;
export const REMOVAL_SUBJECTS = ["part", "plan", "location", "store_item"] as const;
export type RemovalSubject = (typeof REMOVAL_SUBJECTS)[number];

export type PartHistoryCounts = { items: number; moves: number; orders: number };

/** "2 underhållsposter, 1 uttag ur förrådet och 1 arbetsorder", only what is there. */
export function partHistoryList(counts: PartHistoryCounts): string {
  const parts = [
    counts.items ? plural(counts.items, "underhållspost", "underhållsposter") : "",
    counts.moves ? `${plural(counts.moves, "uttag", "uttag")} ur förrådet` : "",
    counts.orders ? plural(counts.orders, "arbetsorder", "arbetsordrar") : "",
  ].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} och ${parts.at(-1)}` : parts[0] ?? "";
}

export const PART_CHILDREN_REFUSAL = "Ta bort eller flytta delarna under först.";

/** A part's rule: parts under it block; history means Avveckla instead. */
export function partRemoval(input: { children: number } & PartHistoryCounts): Removal {
  if (input.children) return { kind: "blocked", text: PART_CHILDREN_REFUSAL };
  const list = partHistoryList(input);
  return list ? { kind: "history", text: `Delen har historik (${list}). Avveckla den i stället.` } : null;
}

export const PLAN_ORDERS_REFUSAL = "Planen har arbetsordrar med historik. Pausa den i stället.";
export const PLAN_ROUND_REFUSAL = "Planen har tillfällen med historik i driftronden. Pausa den i stället.";

export const LOCATION_CHILDREN_REFUSAL = "Ta bort eller flytta platserna under först.";
export const LOCATION_HOME_REFUSAL = "Artiklar har fått sina nummer från förrådet. Pausa det i stället.";
export const LOCATION_LOG_REFUSAL = "Platsen har en logg. Pausa den i stället.";
export const LOCATION_BALANCE_REFUSAL = "Platsen har saldo. Inventera den till noll först.";
/** A store place: places under it and a balance block; numbers or a log mean Pausa instead. */
export function locationRemoval(input: { children: number; homeItems: number; log: number; balances: number }): Removal {
  if (input.children) return { kind: "blocked", text: LOCATION_CHILDREN_REFUSAL };
  if (input.homeItems) return { kind: "history", text: LOCATION_HOME_REFUSAL };
  if (input.log) return { kind: "history", text: LOCATION_LOG_REFUSAL };
  if (input.balances) return { kind: "blocked", text: LOCATION_BALANCE_REFUSAL };
  return null;
}

export const STORE_ITEM_LOG_REFUSAL = "Artikeln har en logg i förrådet och kan inte tas bort.";
export const storeItemRemoval = (log: number): Removal => log ? { kind: "blocked", text: STORE_ITEM_LOG_REFUSAL } : null;

export type RemovalStep =
  | { act: "blocked"; reason: string }
  | { act: "keep"; title: string; message: string; confirmLabel: string }
  | { act: "delete"; title: string; message: string };

/**
 * What Ta bort does on a part: the reason (blocked, or already Avvecklad with history), the question that offers Avveckla, or the
 * ordinary red question.
 */
export function partRemovalStep(part: { name: string; status: PartStatus }, removal: Removal): RemovalStep {
  if (removal?.kind === "blocked") return { act: "blocked", reason: removal.text };
  if (removal?.kind === "history") {
    if (part.status === "DECOMMISSIONED") return { act: "blocked", reason: `${part.name} är redan avvecklad. Den har historik och ligger kvar.` };
    return { act: "keep", title: `${part.name} kan inte tas bort`, confirmLabel: "Avveckla",
      message: `${removal.text.replace(/^Delen/, part.name)} Den ligger kvar med sin historik, syns som Avvecklad och kan filtreras bort.` };
  }
  return { act: "delete", title: `Ta bort ${part.name}?`, message: "Den tas bort med sina bilder. Det går inte att ångra." };
}

/** The same for a plan or a store place, where the thing kept is Pausad. */
export function pauseRemovalStep(row: { name: string; isActive: boolean }, removal: Removal, deleteMessage: string): RemovalStep {
  if (removal?.kind === "blocked") return { act: "blocked", reason: removal.text };
  if (removal?.kind === "history") {
    if (!row.isActive) return { act: "blocked", reason: `${row.name} är redan pausad. Den har historik och ligger kvar.` };
    return { act: "keep", title: `${row.name} kan inte tas bort`, confirmLabel: "Pausa",
      message: `${removal.text.replace(/ Pausa (den|det) i stället\.$/, "")} Pausa i stället: historiken ligger kvar och inget nytt skapas.` };
  }
  return { act: "delete", title: `Ta bort ${row.name}?`, message: deleteMessage };
}
