/** Flerval i listor och papperskorgar: rena regler som både skärmen och servern delar. */
export const BULK_LIMIT = 100;
export type BulkAction = "delete" | "restore" | "purge";
export type BulkFailure = { id: string; reason: string };
export type BulkOutcome = { ok: number; failed: BulkFailure[] };

/** none / some / all of the rows on the page are marked (a checkbox shows "some" as indeterminate). */
export function selectionState(selected: readonly string[], pageIds: readonly string[]): "none" | "some" | "all" {
  if (!pageIds.length) return "none";
  const marked = pageIds.filter((id) => selected.includes(id)).length;
  return marked === 0 ? "none" : marked === pageIds.length ? "all" : "some";
}

/** Markera alla på sidan adds the page's rows (never above the limit); off removes them. Marks on other pages stay. */
export function toggleAllOnPage(selected: readonly string[], pageIds: readonly string[], on: boolean): string[] {
  if (!on) return selected.filter((id) => !pageIds.includes(id));
  return limitIds([...new Set([...selected, ...pageIds])]);
}

export function toggleOne(selected: readonly string[], id: string, on: boolean): string[] {
  if (!on) return selected.filter((value) => value !== id);
  return selected.includes(id) ? [...selected] : limitIds([...selected, id]);
}

export function limitIds(ids: readonly string[]): string[] {
  return ids.slice(0, BULK_LIMIT);
}

/** "1 vald" / "3 valda". */
export function selectedLabel(count: number): string {
  return count === 1 ? "1 vald" : `${count} valda`;
}

/** The marked rows in the list's own head (0.99.27): the text keeps its place, so nothing moves when a row is marked. */
export function markedLabel(count: number): string {
  return count === 0 ? "Inget markerat" : count === 1 ? "1 markerad" : `${count} markerade`;
}

/** What an outcome is of: the papperskorg's actions, or a removal for good that has no papperskorg ("borttagen"). */
export type BulkWord = BulkAction | "remove";
/** What was done, for one and for several ("kopierad", "kopierade"): an action that is no removal says its own words, in the noun's own gender. */
export type BulkDone = [one: string, many: string];
const DONE: Record<BulkWord, BulkDone> = {
  remove: ["borttagen", "borttagna"],
  delete: ["flyttad till papperskorgen", "flyttade till papperskorgen"],
  restore: ["återställd", "återställda"],
  purge: ["raderad", "raderade"],
};

/** The one line shown after a bulk action. A partial result says how many went through and how many did not. */
export function bulkOutcomeMessage(action: BulkWord | BulkDone, outcome: BulkOutcome, noun: [string, string] = ["post", "poster"], gender: "en" | "ett" = "en"): { text: string; error: boolean } {
  const { ok, failed } = outcome;
  const total = ok + failed.length;
  const [common, many] = typeof action === "string" ? DONE[action] : action;
  // "1 dokument borttaget", "Inget dokument blev borttaget": an ett-word has its own ending.
  const one = gender === "ett" && typeof action === "string" ? common.replace(/^borttagen/, "borttaget").replace(/^(flytta|återställ|radera)d/, "$1t") : common;
  if (!failed.length) return { text: ok === 1 ? `1 ${noun[0]} ${one}.` : `${ok} ${noun[1]} ${many}.`, error: false };
  if (!ok) return { text: `${gender === "ett" ? "Inget" : "Ingen"} ${noun[0]} blev ${one}. ${failed[0]?.reason ?? ""}`.trim(), error: true };
  return { text: `${ok} av ${total} ${noun[1]} ${many}. ${failed.length} gick inte. ${failed[0]?.reason ?? ""}`.trim(), error: true };
}

/** Without a session or a connection every following call fails the same way, so the rest is not tried; nor when the person closed Bekräfta att det är du, which would ask again for every one of them. */
const stopsAll = (cause: unknown) => { const { status, details } = (cause ?? {}) as { status?: number; details?: { reauth?: boolean } }; return status === 0 || status === 401 || details?.reauth === true; };
const reasonOf = (cause: unknown) => (cause instanceof Error && cause.message) || "Det gick inte.";

/**
 * Ta bort markerade (0.99.27): the marked records one at a time through the same call that removes a single one, so the server decides
 * each of them on its own – session, organisation, right, lock, log – and one that is refused never stops the others. At most
 * BULK_LIMIT; what was not tried is reported too.
 */
export async function removeEach(ids: readonly string[], remove: (id: string) => Promise<unknown>): Promise<BulkOutcome> {
  const outcome: BulkOutcome = { ok: 0, failed: [] };
  const unique = [...new Set(ids)];
  let stopped = "";
  for (const id of limitIds(unique)) {
    if (stopped) { outcome.failed.push({ id, reason: stopped }); continue; }
    try { await remove(id); outcome.ok += 1; }
    catch (cause) { const reason = reasonOf(cause); outcome.failed.push({ id, reason }); if (stopsAll(cause)) stopped = reason; }
  }
  for (const id of unique.slice(BULK_LIMIT)) outcome.failed.push({ id, reason: `Högst ${BULK_LIMIT} åt gången.` });
  return outcome;
}

/** The same for a Local file: every removal is made on the file the one before it left, and the caller saves the file once. */
export async function foldEach<T>(start: T, ids: readonly string[], step: (state: T, id: string) => T | Promise<T>): Promise<{ state: T; outcome: BulkOutcome }> {
  let state = start;
  const outcome = await removeEach(ids, async (id) => { state = await step(state, id); });
  return { state, outcome };
}

/** Reads something about every marked record a few at a time, in the order given. */
export async function readEach<T>(ids: readonly string[], read: (id: string) => Promise<T>, together = 5): Promise<T[]> {
  const answers: T[] = [];
  for (let at = 0; at < ids.length; at += together) answers.push(...await Promise.all(ids.slice(at, at + together).map(read)));
  return answers;
}

/** What did not go through, a line for each: "Byt filter: Arbetsordern har …". */
export function failureLines(outcome: BulkOutcome, nameOf: (id: string) => string): string[] {
  return outcome.failed.map((failure) => `${nameOf(failure.id).trim() || "(utan namn)"}: ${failure.reason}`);
}

/**
 * Arkivera and Ta tillbaka (ärende #37): a customer in the papperskorg is neither; an archived one is not archived again, and only
 * an archived one is taken back. Nothing is skipped silently.
 */
export function planArchive(archive: boolean, ids: readonly string[], found: readonly { id: string; deletedAt: Date | null; archivedAt: Date | null }[]): { apply: string[]; failed: BulkFailure[] } {
  const byId = new Map(found.map((record) => [record.id, record]));
  const apply: string[] = [];
  const failed: BulkFailure[] = [];
  for (const id of new Set(ids)) {
    const record = byId.get(id);
    if (!record) failed.push({ id, reason: "Posten finns inte." });
    else if (record.deletedAt) failed.push({ id, reason: "Posten ligger i papperskorgen. Återställ den först." });
    else if (archive && record.archivedAt) failed.push({ id, reason: "Kunden är redan arkiverad." });
    else if (!archive && !record.archivedAt) failed.push({ id, reason: "Kunden är inte arkiverad." });
    else apply.push(id);
  }
  return { apply, failed };
}

/** The line after Arkivera or Ta tillbaka on several customers, as bulkOutcomeMessage says it for the papperskorg. */
export function archiveOutcomeMessage(action: "archive" | "unarchive", outcome: BulkOutcome): { text: string; error: boolean } {
  const { ok, failed } = outcome;
  const done = action === "archive" ? ["arkiverad", "arkiverade"] : ["tillbaka i kundlistan", "tillbaka i kundlistan"];
  if (!failed.length) return { text: ok === 1 ? `1 kund ${done[0]}.` : `${ok} kunder ${done[1]}.`, error: false };
  if (!ok) return { text: `Ingen kund blev ${done[0]}. ${failed[0]?.reason ?? ""}`.trim(), error: true };
  return { text: `${ok} av ${ok + failed.length} kunder ${done[1]}. ${failed.length} gick inte. ${failed[0]?.reason ?? ""}`.trim(), error: true };
}

/** Ta bort kund (ärende #37): the warning when customers that have invoices are about to be removed, or null when none has. */
export function customerRemovalWarning(action: "delete" | "purge", invoices: Readonly<Record<string, number>>, ids: readonly string[]) {
  const withInvoices = ids.filter((id) => (invoices[id] ?? 0) > 0);
  if (!withInvoices.length) return null;
  const total = withInvoices.reduce((sum, id) => sum + (invoices[id] ?? 0), 0);
  const many = ids.length > 1;
  const who = many ? `${withInvoices.length} av kunderna har` : "Kunden har";
  const count = `${total} ${total === 1 ? "faktura" : "fakturor"}`;
  const kept = "Fakturorna sparas enligt bokföringsreglerna och finns kvar under Fakturor vad du än gör med kunden.";
  if (action === "purge") return {
    title: `${who} ${count}`,
    message: `${kept} Tas kunden bort permanent försvinner kopplingen mellan kunden och fakturorna, men fakturorna står kvar med köparens namn. Vill du hellre behålla kunden kan du återställa den och arkivera den.`,
  };
  return {
    title: `${who} ${count}`,
    message: `${kept} Arkivera ${many ? "kunderna" : "kunden"} i stället om ${many ? "de" : "den"} inte ska användas mer: ${many ? "de" : "den"} försvinner ur kundlistan och när du väljer kund, men allt finns kvar och går att ta tillbaka under Arkiverade.`,
  };
}

/**
 * Decides per record what a bulk action may do. Nothing is skipped silently: a missing record or a purge outside the
 * papperskorg ends up in `failed` with a reason, and the rest goes through.
 */
export function planBulk(action: BulkAction, ids: readonly string[], found: readonly { id: string; deletedAt: Date | null }[]): { apply: string[]; failed: BulkFailure[] } {
  const byId = new Map(found.map((record) => [record.id, record]));
  const apply: string[] = [];
  const failed: BulkFailure[] = [];
  for (const id of new Set(ids)) {
    const record = byId.get(id);
    if (!record) failed.push({ id, reason: "Posten finns inte." });
    else if (action === "purge" && !record.deletedAt) failed.push({ id, reason: "Posten ligger inte i papperskorgen." });
    else if (action === "restore" && !record.deletedAt) failed.push({ id, reason: "Posten ligger inte i papperskorgen." });
    else if (action === "delete" && record.deletedAt) failed.push({ id, reason: "Posten ligger redan i papperskorgen." });
    else apply.push(id);
  }
  return { apply, failed };
}
