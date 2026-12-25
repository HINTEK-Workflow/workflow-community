/**
 * HINTEGO öppnar sidor (ärende #71, 2026-12-14): "öppna Övre stationen", "gå till offerterna", "visa mina försenade jobb". The
 * person asks, and the app opens the page while the chat stays.
 *
 * What is opened is never the model's choice: the words are read here by rules, from the person's own message only – not from an
 * answer, a record's text, a document or a web page – and the address is built here from Workflow's own views and the ids the server
 * has read with the person's rights (lib/ai/open-request-server.ts). Pure: no database, no provider.
 */
import { VIEW_LABEL, type ViewKey } from "@/lib/workflow/navigation";
import { commandCandidates, type SearchAccess } from "@/lib/search/commands";
import { parseSearchQuery } from "@/lib/search/query";
import { rankCandidates } from "@/lib/search/score";

export type OpenTarget = { href: string; label: string };
export type OpenRequest =
  /** A list or page of Workflow's own. `answer`: the words ("visa …") also ask for the answer itself, so it is given besides. */
  | { kind: "view"; view: ViewKey; target: OpenTarget; answer: boolean }
  /** A record by name; `only`: the person said what it is ("projektet …"). */
  | { kind: "record"; query: string; only: RecordKind | null };
export const RECORD_KINDS = ["place", "machine", "project", "customer", "task"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

const page = (view: ViewKey, query = "", label: string = VIEW_LABEL[view]) => ({ view, target: { href: `/?view=${view}${query}`, label } });
type Page = ReturnType<typeof page>;
/** The words a person uses for a page → the page. Whole phrases only, so "öppna projektet Nybygget" is a record, not the list. */
const PAGES: [RegExp, Page][] = [
  [/^(mina |de |alla mina )?(försenade|förfallna) arbetsordrar(na)?$/, page("tasks", "&type=work_orders&filter=overdue&scope=mine", "Förfallna arbetsordrar")],
  [/^(mina |de |alla mina )?(försenade|förfallna) (jobb(en)?|uppgifter(na)?)$/, page("tasks", "&type=all&filter=overdue&scope=mine", "Förfallna uppgifter")],
  [/^(översikt(en)?|startsidan|hem)$/, page("stats")],
  [/^(mina |alla )?(arbetsordrar(na)?|ao)$/, page("work_orders")],
  [/^(mina |alla )?(uppgifter(na)?|jobb(en)?)$/, page("tasks")],
  [/^(mina |alla )?projekt(en)?$/, page("projects")],
  [/^(mina |alla )?offerter(na)?$/, page("quotes")],
  [/^((mina |alla )?kunder(na)?|kundregistret)$/, page("customers")],
  [/^(planering(en)?|kalender(n)?|min kalender)$/, page("planning")],
  [/^(tid(en)?|tidrapport(en|er|erna)?|min tid|mina tider)$/, page("time")],
  [/^(underhåll(et)?|maskiner(na)?|anläggningsträdet)$/, page("maintenance")],
  [/^(drift)?rond(er|erna)$|^intervall(en|erna)?$/, page("rounds")],
  [/^avvikelser(na)?$/, page("deviations")], [/^(mina )?notiser(na)?$/, page("notifications")], [/^tavlor(na)?$/, page("boards")],
  [/^(mina )?inköp(en)?$/, page("purchases")], [/^artiklar(na)?$/, page("articles")], [/^fakturaunderlag(en)?$/, page("invoice_bases")], [/^fakturor(na)?$/, page("customer_invoices")],
  [/^(mät)?instrument(en)?$/, page("instruments")], [/^rapportarkiv(et)?$/, page("report_archive")], [/^kalkylator(n|er|erna)?$/, page("calculators")], [/^nyheter(na)?$/, page("news")],
  [/^dokument(en)?$/, page("documents")], [/^egenkontroll(en)?$/, page("self_inspection")], [/^agenter(na)?$/, page("agents")], [/^(mina )?ärenden(a)?$/, page("issues")],
  [/^platser(na)?$/, page("facilities")], [/^hjälp(en)?$/, page("help")], [/^inställningar(na)?$/, page("settings")], [/^formulär(en)?$/, page("forms")],
];

const KIND_WORDS: [RegExp, RecordKind][] = [
  [/^(projektet|projekt)\s+/i, "project"], [/^(kunden|kund)\s+/i, "customer"], [/^(platsen|plats|anläggningen)\s+/i, "place"], [/^(maskinen|maskin|delen|del)\s+/i, "machine"],
  [/^(arbetsordern|arbetsorder|uppgiften|uppgift|jobbet|protokollet)\s+/i, "task"],
];
const ASK = /^(?:(?:hej|hintego)[,!]?\s+)?(?:(?:kan|kunde|vill|skulle)\s+du\s+)?(?:snälla\s+)?(öppna|öppnar|gå till|ta mig till|visa(?:r)?(?:\s+mig)?)\s+(?:upp\s+)?(.{2,90})$/i;

/** What the person asks to have opened, or null. One line and one request: a longer message is for the chat, not for the address bar. */
export function readOpenRequest(message: string): OpenRequest | null {
  const text = message.trim().replace(/[\s.!?]+$/, "").replace(/\s+/g, " ");
  if (!text || /[\r\n]/.test(message.trim())) return null;
  const match = ASK.exec(text);
  if (!match) return null;
  const shows = /^visa/i.test(match[1]!);
  let wanted = match[2]!.replace(/\s+(tack|åt mig|för mig)$/i, "").replace(/^(sidan|listan|vyn)\s+(med\s+|för\s+)?/i, "").trim();
  const named = PAGES.find(([pattern]) => pattern.test(wanted.toLocaleLowerCase("sv")));
  if (named) return { kind: "view", ...named[1], answer: shows };
  // "Visa Björkgatan" is answered in the chat with the record's details and its link, as before; only "öppna" goes to a record.
  if (shows) return null;
  // Two requests in one ("öppna kunden och skapa en offert") is work for the assistant.
  if (/\b(och|sedan|därefter)\s+(skapa|lägg|fyll|ändra|boka|planera|skriv|ta)\b/i.test(wanted)) return null;
  const kind = KIND_WORDS.find(([pattern]) => pattern.test(wanted));
  if (kind) wanted = wanted.replace(kind[0], "");
  wanted = wanted.replace(/^["”“'](.+)["”“']$/, "$1").trim();
  // "Den här", "den" and "kortet" name nothing to look for.
  return wanted.length < 2 || /^(den|det|dem|den här|det här|kortet|länken|sidan)$/i.test(wanted) ? null : { kind: "record", query: wanted.slice(0, 100), only: kind?.[1] ?? null };
}

export type FoundRecord = { kind: RecordKind; id: string; name: string; about?: string; /** A task's kind, for its address. */ taskKind?: string };
const id = encodeURIComponent;
/** A record's own address in Workflow. */
export function recordHref(record: FoundRecord): string {
  if (record.kind === "project") return `/?view=project&projectId=${id(record.id)}`;
  if (record.kind === "customer") return `/?view=customers&customerId=${id(record.id)}`;
  if (record.kind === "place") return `/?view=maintenance&place=${id(record.id)}`;
  if (record.kind === "machine") return `/?view=maintenance&part=${id(record.id)}`;
  return `/?view=workflow_task&taskId=${id(record.id)}${record.taskKind ? `&taskType=${id(record.taskKind)}` : ""}`;
}
export const RECORD_LABEL: Record<RecordKind, string> = { place: "Plats", machine: "Maskin eller del", project: "Projekt", customer: "Kund", task: "Uppgift" };

const plain = (text: string) => text.toLocaleLowerCase("sv").replace(/[^a-z0-9åäö]+/g, " ").trim();
/**
 * The one record that is meant: the only one with exactly that name, else the only one whose name holds the words. Several that fit
 * equally well are given back for the person to choose among; nothing is guessed.
 */
export function chooseRecord(query: string, found: readonly FoundRecord[]): { one: FoundRecord } | { several: FoundRecord[] } | null {
  const wanted = plain(query);
  const unique = [...new Map(found.map((record) => [`${record.kind}:${record.id}`, record])).values()];
  const exact = unique.filter((record) => plain(record.name) === wanted);
  const fits = exact.length ? exact : unique.filter((record) => plain(record.name).includes(wanted));
  return fits.length === 1 ? { one: fits[0]! } : fits.length ? { several: fits.slice(0, 8) } : null;
}

/** A page that fits well enough to be opened or offered: one of its own words as written, or its name with a typing error. */
const PAGE_FITS = 38, PAGE_CLEAR = 85, PAGE_AHEAD = 15;
/**
 * A page by its name or an everyday word for it, for what the phrases above do not name ("öppna beteendeanalysen", "gå till
 * statistiken"; 2026-12-24): Sök's own pages, words and ranking (lib/search/commands.ts), so one list for both and only pages
 * the person is offered. One page that clearly fits is opened; several are given to choose among; a guess – a typing error – is
 * only ever a choice. Used when no record has the name (lib/ai/open-request-server.ts).
 */
export function choosePage(query: string, access: SearchAccess): { one: OpenTarget } | { several: OpenTarget[] } | null {
  const hits = (rankCandidates(parseSearchQuery(query), commandCandidates(access), { perGroup: 4 }).groups.find((group) => group.type === "command")?.hits ?? []).filter((hit) => hit.score >= PAGE_FITS);
  if (!hits.length) return null;
  const targets = hits.map((hit): OpenTarget => ({ href: hit.href, label: hit.title }));
  const clear = !hits[0]!.fuzzy && hits[0]!.score >= PAGE_CLEAR && (hits.length === 1 || hits[0]!.score - hits[1]!.score >= PAGE_AHEAD);
  return clear ? { one: targets[0]! } : { several: targets };
}
