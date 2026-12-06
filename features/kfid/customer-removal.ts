"use client";

import { api } from "./api";

/** Arkivera and Ta tillbaka (ärende #37, 2026-12-05): the customer is kept with everything; it only leaves or returns to the list. */
export type ArchiveAction = "archive" | "unarchive";

/**
 * How many invoices the customers about to be removed have (ärende #37), for the warning in the register and on the customer's
 * page. Read once before asking; an answer that cannot be read gives no warning, and the server keeps the invoices whatever
 * happens to the customer.
 */
export async function invoiceCountsOf(ids: readonly string[]): Promise<Record<string, number>> {
  try {
    return (await api<{ invoices?: Record<string, number> }>(`/api/records?usage=${ids.map(encodeURIComponent).join(",")}`, { cache: "no-store" }, { change: false })).invoices ?? {};
  } catch { return {}; }
}

/** Arkivera or Ta tillbaka one or more customers; the answer says how many went through and why the rest did not. */
export const changeArchive = (action: ArchiveAction, ids: readonly string[]) =>
  api<{ count: number; failed?: { id: string; reason: string }[] }>("/api/records", { method: "POST", body: JSON.stringify({ kind: "customers", action, ids }) });
