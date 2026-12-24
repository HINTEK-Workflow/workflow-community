/**
 * Vilket väntande förslag ett nytt tar platsen av (2026-12-23: "Ersätt bara vid ändring"). "Ändra den till måndag i stället" gives
 * a new proposal in the place of the one that waits, so the same thing is never made twice. "Skapa en arbetsorder för ventilen också"
 * asks for something else, and both wait. The server decides from the person's own words and from what the proposals hold; the model is
 * only told what became of it. Pure: no database, no provider.
 */
type Row = Record<string, unknown>;

export type WaitingProposal = { id: string; payload: unknown; resourceId: string; createdAt: Date };

/** The person corrects what was proposed. ([^a-zåäö] instead of \b, which does not see å, ä and ö as letters.) */
const CHANGES = /(^|[^a-zåäö])(ändra|ändras|rätta|justera|korrigera|i stället|istället|hellre|skrev fel|blev fel|är fel|det skulle|den skulle|skulle (vara|stå|ha|heta)|ska heta|byt (ut )?(den|det|datum\w*|dag\w*|rubrik\w*|titel\w*|namn\w*|kund\w*))(?![a-zåäö])/i;
/** The person asks for one more, beside what was proposed. */
const ADDS = /(^|[^a-zåäö])(en till|ett till|också|även|ytterligare|dessutom|samma|likadan|likadant|en annan|ett annat|en ny|ett nytt|ännu (en|ett))(?![a-zåäö])|(skapa|lägg upp|gör|boka|skriv|planera) (en|ett)\s|^\s*(och |plus )?(en|ett) (för|till|på|hos|åt)\s|^\s*(och|plus)\s+(kl\.?\s*)?\d{1,2}([:.]\d{2})?\s*(-|–|till)\s*\d/i;

export const asksForChange = (text: string) => CHANGES.test(text);
export const asksForAnother = (text: string) => !CHANGES.test(text) && ADDS.test(text);

const plain = (value: unknown) => String(value ?? "").toLocaleLowerCase("sv").replace(/[^a-zåäöéü0-9]+/g, " ").trim();

/** What a proposal makes or changes: a line per thing, with its name and the records it is tied to. */
function things(kind: string, payload: unknown): { name: string; key: string }[] {
  const row = (payload ?? {}) as Row;
  const parts = kind === "CARD" ? (Array.isArray(row.steps) ? row.steps as Row[] : []).map((step) => ({ tool: String(step.tool ?? ""), input: (step.input ?? {}) as Row }))
    : kind === "ACTION" ? [{ tool: String(row.tool ?? ""), input: (row.input ?? {}) as Row }]
      : [{ tool: kind, input: (kind === "QUOTE" ? row.quote ?? {} : row) as Row }];
  return parts.map(({ tool, input }) => {
    const name = plain(input.title ?? input.name);
    // "@1" points at an earlier step of the same card, not at a record.
    const ids = Object.entries(input).filter(([key, value]) => /Id$/.test(key) && typeof value === "string" && !value.startsWith("@")).map(([key, value]) => `${key}=${String(value)}`).sort();
    return { name, key: [tool, name, ...ids].join("|") };
  });
}

/** The new proposal holds everything the old one held, by name and record: the same thing proposed again. */
export function coversProposal(kind: string, next: unknown, old: unknown): boolean {
  const before = things(kind, old);
  const now = new Set(things(kind, next).map((item) => item.key));
  return before.length > 0 && before.every((item) => (item.name || item.key.includes("=")) && now.has(item.key));
}

const overlaps = (a: Row, b: Row) => {
  const [aStart, aEnd, bStart, bEnd] = [a.startedAt, a.endedAt, b.startedAt, b.endedAt].map((value) => Date.parse(String(value ?? "")));
  return aStart! < bEnd! && bStart! < aEnd!;
};

/** How much two proposals' names have in common, 0–1. */
function likeness(kind: string, a: unknown, b: unknown): number {
  const words = (payload: unknown) => new Set(things(kind, payload).flatMap((item) => item.name.split(" ")).filter(Boolean));
  const [left, right] = [words(a), words(b)];
  const all = new Set([...left, ...right]).size;
  return all ? [...left].filter((word) => right.has(word)).length / all : 0;
}

/**
 * The ids of the waiting proposals (same person, conversation and kind; for a change of one record already only that record's) the new
 * one takes the place of. `texts`: the person's words in the assignment, the newest first. `since`: when the assignment the latest
 * message goes on with began; null when the message is a request of its own.
 *
 * 1. The same thing again – the same names and records, or time on the same work order that overlaps – is always replaced.
 * 2. A correction, or an answer that goes on with the same assignment, replaces ONE: the one with the most alike name, then the newest.
 * 3. Anything else is another thing: nothing is replaced.
 */
export function replacedProposals(input: { kind: string; payload: unknown; waiting: readonly WaitingProposal[]; texts: readonly string[]; since?: Date | null }): string[] {
  const { kind, payload, waiting, texts, since } = input;
  const same = waiting.filter((old) => kind === "TIME_ENTRY" ? overlaps(payload as Row, (old.payload ?? {}) as Row) : coversProposal(kind, payload, old.payload));
  if (same.length) return same.map((old) => old.id);
  const latest = texts[0] ?? "";
  if (asksForAnother(latest)) return [];
  const candidates = texts.some(asksForChange) ? waiting : since ? waiting.filter((old) => old.createdAt >= since) : [];
  const best = [...candidates].sort((a, b) => likeness(kind, payload, b.payload) - likeness(kind, payload, a.payload) || b.createdAt.getTime() - a.createdAt.getTime())[0];
  return best ? [best.id] : [];
}
