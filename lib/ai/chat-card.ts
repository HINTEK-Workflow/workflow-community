/**
 * Flerstegskortet (#69, beslut 2026-12-11): ONE card with several linked steps – for example plats → maskin → del → underhållsplan –
 * and ONE Godkänn for the whole card. A later step may point at the record an earlier step of the same card creates ("@1", "@2" …
 * where an id goes); the server puts the real id in when the earlier step has run. Nothing is saved before Godkänn, the narrow block
 * list holds for every step, a step never removes anything, and a step that fails stops the card: the card says which step, and what
 * the earlier steps created stays, visible and linked.
 *
 * Pure: the checks of the references, the order the steps run in, the stop at a failure, the interval's marking as the AI's own
 * proposal, the wording guard and the choice of the larger model. No database, no provider.
 */
import { intervalText as planIntervalText, PLAN_UNITS, type PlanUnit } from "@/lib/maintenance/plan-model";
import { AI_NAME } from "@/lib/ai/assistant-name";

type Row = Record<string, unknown>;

export const CARD_KIND = "CARD";
export const CARD_TOOL = "propose_card";
/** Eight (#71, 2026-12-14; before 6): a project with its work orders, or a place with several machines, fits in one card. */
export const CARD_MAX_STEPS = 8;
/** The tool loop's time for an answer that builds a card: several reads and one larger proposal, on the larger model. */
export const CARD_LOOP_BUDGET_MS = 75_000;
/**
 * How hard the model thinks when it builds a card (2026-12-23, kostnad). The card keeps the larger model's route, but with low
 * effort: at medium the model's own reasoning was more than half of what a card cost (about 5 000 output tokens for a card of two
 * steps, against 500–700 at low). Measured on Azure with the same request: three cards of three were laid at low, two of them on
 * the right place and one without the place (as one of two was at medium). The server checks every step whatever the effort, and
 * the card names what each step is put on, so a missing place is seen before Godkänn. Raise it again if cards get worse.
 */
export const CARD_REASONING_EFFORT = "low" as const;
/** The loop's time for an answer that searches the web. */
export const WEB_LOOP_BUDGET_MS = 45_000;

const REF = /^@([1-9])$/;
const isIdKey = (key: string) => /Id$/.test(key);
/** The step number a value points at ("@2" → 2), or null when it is an ordinary value. */
export const cardRefOf = (value: unknown): number | null => { const match = typeof value === "string" ? REF.exec(value.trim()) : null; return match ? Number(match[1]) : null; };

export type CardStepShape = { tool: string; effect: string; input: Row };

/**
 * The references of one step (field → the step it points at, 1-based), or what is wrong. A reference may stand only where an id
 * goes, and only point at an earlier step that creates something.
 */
export function cardStepRefs(steps: readonly CardStepShape[], index: number): { refs: Record<string, number> } | { error: string } {
  const refs: Record<string, number> = {};
  for (const [key, value] of Object.entries(steps[index]!.input)) {
    const ref = cardRefOf(value);
    if (typeof value === "string" && value.trim().startsWith("@") && ref === null) return { error: `Steg ${index + 1}: ”${value.slice(0, 20)}” är ingen giltig hänvisning. Skriv @1, @2 … för det ett tidigare steg skapar.` };
    if (ref === null) continue;
    if (!isIdKey(key)) return { error: `Steg ${index + 1}: en hänvisning (@${ref}) får bara stå där ett id ska stå.` };
    if (ref > index) return { error: `Steg ${index + 1}: @${ref} pekar på samma eller ett senare steg. Ett steg kan bara peka på ett tidigare steg.` };
    if (steps[ref - 1]!.effect !== "create") return { error: `Steg ${index + 1}: @${ref} pekar på ett steg som inte skapar något.` };
    if (key === "parentId" && steps[index]!.tool === "create_maintenance_part" && steps[ref - 1]!.tool === "create_maintenance_place") return { error: `Steg ${index + 1}: steg ${ref} skapar en plats. Skriv @${ref} i placeId i stället för parentId.` };
    refs[key] = ref;
  }
  return { refs };
}

/** The ordinary ids of a step (not its references): each must be one the server has read, as for propose_action. */
export const cardStepIds = (input: Row) => Object.entries(input).filter(([key, value]) => isIdKey(key) && typeof value === "string" && cardRefOf(value) === null).map(([, value]) => String(value));

/** A step's input with the ids of the earlier steps' records put in. `created[n]` is what step n + 1 made (its id), or null. */
export function resolveCardInput(input: Row, refs: Readonly<Record<string, number>>, created: readonly (Row | null)[]): Row {
  const out: Row = { ...input };
  for (const [key, step] of Object.entries(refs)) {
    const id = created[step - 1]?.id;
    if (typeof id !== "string" || !id) throw new CardStepError(`Steg ${step} gav inget id att bygga vidare på.`);
    out[key] = id;
  }
  return out;
}
/** A step that cannot run because of the card itself (its message is shown to the person). */
export class CardStepError extends Error {}
/**
 * A step that was started by an earlier Godkänn that never finished, and that nobody can tell whether it was saved
 * (lib/ai/card-steps.ts): it is not run again. The card stops at it – also when it is the first step.
 */
export class CardStepUnclear extends Error {}

export type CardStepResult =
  | { status: "done"; tool: string; created: Row; before: Row | null; url: string; input: Row }
  | { status: "failed"; tool: string; message: string }
  | { status: "skipped"; tool: string }
  /** Ångra took the step back. */
  | { status: "undone"; tool: string };
export type CardResult = { steps: CardStepResult[]; failedAt: number | null };

/**
 * Runs the card's steps in order. A step that fails stops the card: the steps before it stay as they are (done), the failed one
 * carries the reason and the rest are skipped. When the very first step fails nothing has been made, and the error is thrown as it
 * came – the card then stays as it was and the person can try again. A step that may already be saved (CardStepUnclear) stops the
 * card wherever it stands, so it is never tried again.
 */
export async function runCardSteps(
  steps: readonly { tool: string; input: Row; refs: Readonly<Record<string, number>> }[],
  run: (step: { tool: string; input: Row }, index: number) => Promise<{ created: Row; before: Row | null; url: string }>,
  messageOf: (error: unknown) => string,
): Promise<CardResult> {
  const results: CardStepResult[] = [];
  const created: (Row | null)[] = [];
  let failedAt: number | null = null;
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index]!;
    if (failedAt !== null) { results.push({ status: "skipped", tool: step.tool }); continue; }
    try {
      const input = resolveCardInput(step.input, step.refs, created);
      const made = await run({ tool: step.tool, input }, index);
      results.push({ status: "done", tool: step.tool, created: made.created, before: made.before, url: made.url, input });
      created.push(made.created);
    } catch (error) {
      if (index === 0 && !(error instanceof CardStepUnclear)) throw error;
      failedAt = index;
      results.push({ status: "failed", tool: step.tool, message: messageOf(error) });
      created.push(null);
    }
  }
  return { steps: results, failedAt };
}

/** Read back once per distinct part. Never repeat a write after an uncertain read. */
export async function verifyCardPlans(result: CardResult, read: (partId: string) => Promise<{ plans?: Row[] }>) {
  const targets = result.steps.filter((step): step is Extract<CardStepResult, { status: "done" }> =>
    step.status === "done" && step.tool === "create_maintenance_plan");
  if (!targets.length) return "";
  const parts = new Map<string, Row[]>();
  for (const step of targets) {
    const partId = step.input.partId;
    if (typeof partId !== "string" || typeof step.created.id !== "string") return PLAN_UNVERIFIED;
    if (!parts.has(partId)) {
      try {
        const detail = await read(partId);
        parts.set(partId, detail.plans ?? []);
      } catch {
        return PLAN_UNVERIFIED;
      }
    }
    const plan = parts.get(partId)?.find((item) => item.id === step.created.id);
    if (!plan || plan.intervalText !== intervalText(step.input.every, step.input.unit)) return PLAN_UNVERIFIED;
  }
  return "Kopplingen till maskin eller del och intervallet har kontrollerats.";
}

const PLAN_UNVERIFIED = "Kontrollera planen i Underhåll. Det gick inte att bekräfta kopplingen och intervallet.";

/** What the card says when it is done, or where it stopped. `titles`: each step in Workflow's words. */
export function cardResultMessage(result: CardResult, titles: readonly string[]): string {
  const done = result.steps.filter((step) => step.status === "done").length;
  if (result.failedAt === null) return done === 1 ? "Steget är gjort." : `Alla ${done} steg är gjorda.`;
  const failed = result.steps[result.failedAt] as { message?: string };
  const left = result.steps.length - result.failedAt - 1;
  return `Kortet stannade vid steg ${result.failedAt + 1} (${titles[result.failedAt] ?? "steget"}): ${failed.message ?? "det gick inte."}${done === 0 ? "" : ` ${done === 1 ? "Steg 1 är sparat" : `Steg 1–${done} är sparade`} och ligger kvar.`}${left ? ` ${left === 1 ? "Det sista steget" : `De ${left} sista stegen`} gjordes inte.` : ""}`;
}

// ---------- Intervall ur AI:ns allmänna kunskap (beslut 2026-12-11, punkt 6) ----------
export const PLAN_TOOLS = ["create_maintenance_plan", "update_maintenance_plan"] as const;
export const isPlanTool = (tool: string) => (PLAN_TOOLS as readonly string[]).includes(tool);
/** The interval in the plans' own words (lib/maintenance/plan-model.ts): "Varje månad", "Var 6:e månad". Empty when it cannot be read. */
export function intervalText(every: unknown, unit: unknown): string {
  const n = Number(every);
  if (!(PLAN_UNITS as readonly string[]).includes(String(unit)) || !Number.isInteger(n) || n < 1) return "";
  return planIntervalText(unit as PlanUnit, n);
}

const NUMBER_WORDS: Record<string, number> = { en: 1, ett: 1, två: 2, tre: 3, fyra: 4, fem: 5, sex: 6, sju: 7, åtta: 8, nio: 9, tio: 10, elva: 11, tolv: 12, annan: 2, annat: 2, varannan: 2, vartannat: 2, tredje: 3, fjärde: 4, femte: 5, sjätte: 6, sjunde: 7, åttonde: 8, nionde: 9, tionde: 10, tolfte: 12 };
const UNIT_WORDS: [RegExp, string, number][] = [
  [/^(dag|dagar|dagen|dygn)$/, "DAY", 1], [/^(vecka|veckor|veckan)$/, "WEEK", 1], [/^(månad|månader|månaden|mån)$/, "MONTH", 1],
  [/^(år|året|års)$/, "MONTH", 12], [/^(kvartal|kvartalet)$/, "MONTH", 3], [/^(halvår|halvåret)$/, "MONTH", 6],
  [/^(drifttimme|drifttimmar|drifttimmen|timmar|timme|h)$/, "RUN_HOURS", 1],
];
const DAYS: Record<string, number> = { DAY: 1, WEEK: 7 };
/** The intervals a person's own words name: "var 6:e månad", "varje vecka", "en gång om året", "årlig", "500 drifttimmar", "kvartalsvis". */
export function intervalsInText(text: string): { every: number; unit: string }[] {
  const t = text.toLocaleLowerCase("sv").replace(/(\d+)\s*:\s*(e|a|de)\b/g, "$1").replace(/[^a-zåäö0-9]+/g, " ");
  const words = t.split(" ").filter(Boolean);
  const found: { every: number; unit: string }[] = [];
  const unitOf = (word: string | undefined) => UNIT_WORDS.find(([pattern]) => pattern.test(word ?? ""));
  words.forEach((word, index) => {
    const unit = unitOf(word);
    if (unit) {
      const before = words[index - 1] ?? "";
      // "varje vecka", "per månad", "en gång om året" – but not "i år" or "om en vecka".
      const count = /^\d{1,6}$/.test(before) ? Number(before) : NUMBER_WORDS[before] ?? (/^(varje|var|per)$/.test(before) || (/^(om|i)$/.test(before) && /^gång(en)?$/.test(words[index - 2] ?? "")) ? 1 : null);
      if (count) found.push({ every: count * unit[2], unit: unit[1] });
    }
    if (/^(årlig|årligen|årliga|årsvis)$/.test(word)) found.push({ every: 12, unit: "MONTH" });
    if (/^(månadsvis|månatlig|månatligen)$/.test(word)) found.push({ every: 1, unit: "MONTH" });
    if (/^(veckovis|veckolig)$/.test(word)) found.push({ every: 1, unit: "WEEK" });
    if (/^(dagligen|daglig|dagliga)$/.test(word)) found.push({ every: 1, unit: "DAY" });
    if (/^(kvartalsvis)$/.test(word)) found.push({ every: 3, unit: "MONTH" });
    if (/^(halvårsvis)$/.test(word)) found.push({ every: 6, unit: "MONTH" });
  });
  return found;
}

/**
 * Where a plan's interval comes from: the person's own words ("user") or Workflow AI's general knowledge ("ai"). The server decides
 * it, never the model: the interval counts as the person's only when their own messages name it – as written, as years, quarters or
 * half years for months, or as the same number of days in days and weeks (14 dagar = varannan vecka).
 */
export function planIntervalSource(userTexts: readonly string[], plan: { every?: unknown; unit?: unknown }): "user" | "ai" {
  const every = Number(plan.every);
  const unit = String(plan.unit ?? "");
  if (!Number.isFinite(every) || !unit) return "user";
  const named = userTexts.flatMap(intervalsInText);
  const same = (a: { every: number; unit: string }) => (a.unit === unit && a.every === every) || (a.unit in DAYS && unit in DAYS && DAYS[a.unit]! * a.every === DAYS[unit]! * every);
  return named.some(same) ? "user" : "ai";
}

/** What the card says about an interval the AI proposed itself. */
export const AI_INTERVAL_NOTE = `${AI_NAME}:s förslag ur allmän kunskap. Ändra intervallet eller godkänn det.`;

/**
 * Försiktighetsprincipen: a plan the AI words never leans on a manufacturer or a manual. What is wrong
 * with the plan's own texts (name, instruction, checklist), or null. A fabrikat the company itself has saved on the machine is the
 * company's own data; this only stops the AI's words about where an interval or an instruction comes from.
 */
const SOURCE_CLAIM = /enligt (tillverkar|leverantör|fabrikant|manual|handbok|instruktionsbok|bruksanvisning|servicemanual|underhållsmanual|drift- och underhållsinstruktion|standard|ss[- ]?en|iso|iec)|tillverkarens (rekommendation|anvisning|instruktion|intervall|föreskrift|manual|schema)|leverantörens (rekommendation|anvisning|instruktion|intervall)|fabrikantens|\b(ur|från|i) (manualen|handboken|instruktionsboken|bruksanvisningen|servicemanualen|databladet)\b|servicemanual|instruktionsbok|bruksanvisning|datablad|rekommenderat av tillverkaren/i;
export function planWordingProblem(input: Row): string | null {
  const texts = [input.name, input.description, ...(Array.isArray(input.checklist) ? input.checklist : [])].filter((value): value is string => typeof value === "string");
  const hit = texts.find((text) => SOURCE_CLAIM.test(text));
  return hit ? `Underhållsplanens text får inte hänvisa till en tillverkare, en manual eller en standard, och inte återge text därifrån. Skriv med egna, allmänna ord vad som ska göras; intervallet märks som ${AI_NAME}:s förslag på kortet.` : null;
}

// ---------- Modellval (beslut 2026-12-11, punkt 7) ----------
/**
 * Underhålls ord (2026-12-23). A machine, a part of one or its upkeep named in plain words: fläkt, pump, motor, filter, smörjning,
 * intervall. ONE list for the tools a question gets, what the server reads beforehand and the reads a card needs – before, each of
 * them had its own, and "lägg upp fläkten … byt filter var tredje månad" got none of Underhåll's tools: the answer spent eight turns
 * finding them and ran out of calls before it could propose anything.
 */
const MACHINERY = /underhåll|maskin|aggregat|turbin|pump|kompressor|fläkt|generator|växel|panna|utrustning|rensare|motor|komponent|ventil|givare|filter|smörj|intervall|\bservice|drifttim|reservdel|kraftstation|\bbyt\w* (olja|filter|rem)/i;
export const namesMachinery = (text: string) => MACHINERY.test(text);

/** The kinds of record a multi-step setup names. A question that names two or more of them asks for a card. */
const CARD_NOUNS: RegExp[] = [
  /\b(plats|platsen|byggnad|område|avdelning)|anläggning|station|vattenverk|reningsverk|undercentral/i,
  /\b(maskin|maskinen|aggregat|turbin|pump|pumpen|kompressor|fläkt|generator|växel|panna|utrustning)|rensare/i,
  /\b(del|delen|komponent|komponenten|lager|ventil|givare|kopplingen)\b|motor(n|er|erna)?\b/i,
  /underhållsplan|intervall|service var|var \d+\s*:?\s*[ea]?\s*(dag|vecka|månad|år|drifttim)|varje (dag|vecka|månad|år)|årlig|förebyggande underhåll|smörj|byt(a|e)? (olja|filter)/i,
];
/**
 * Several records outside Underhåll that hang together (#71): a customer with its project, quote, place or work order, and a project
 * with its work orders or quote – named in that order with "och", "med" or "samt" between. "En arbetsorder för kunden Berg" is one record.
 */
const RECORD_SETUP = /\b(kund(en|er)?|projekt(et)?)\b[^.?!]{0,120}?\b(och|med|samt|plus)\b[^.?!]{0,80}?(arbetsord|\bao\b|offert|projekt|\bjobb|\bplats|anläggning)/i;
export const multiRecordSetup = (text: string) => RECORD_SETUP.test(text);
const SETUP_WORDS = /lägg upp|lägga upp|lägg in|lägga in|skapa|registrera|sätt upp|sätta upp|bygg upp|lägg till/i;
/**
 * Whether the answer is likely to build a multi-step card, so that it – and only it – takes the larger model. Decided by rules
 * before the model is asked: the card tool must be offered, and the request (or, for a follow-up such as "ja, gör det", the offer it
 * answers) names a setup of two or more kinds of record, or comes with a photo and asks for something to be set up.
 */
export function multiStepLikely(input: { question: string; cardOffered: boolean; image?: boolean; followUp?: boolean; lastAnswer?: string }): boolean {
  if (!input.cardOffered) return false;
  const kinds = (text: string) => CARD_NOUNS.filter((pattern) => pattern.test(text)).length;
  if (SETUP_WORDS.test(input.question) && multiRecordSetup(input.question)) return true;
  if (SETUP_WORDS.test(input.question) && (kinds(input.question) >= 2 || (input.image && kinds(input.question) >= 1))) return true;
  if (input.followUp) {
    const offer = (input.lastAnswer ?? "").slice(-600);
    return kinds(`${offer}\n${input.question}`) >= 2 && /kort|steg|lägga upp|lägger upp|skapa|skapar|underhållsplan/i.test(offer);
  }
  return false;
}
