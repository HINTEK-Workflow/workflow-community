import { z } from "zod";

/**
 * Riskfrågor (2026-11-30): the questions of the short risk assessment are the company's own. A bank holds up to
 * RISK_BANK_MAX questions; each time a risk step is shown a few are drawn from it (the mandatory ones always, the rest at
 * random), and the questions actually asked are stored with the answers, so an old check is always shown as it was answered.
 * The company has one default bank (Workflow's starting questions until it saves its own) and each task type (form) may have
 * its own. Pure: Cloud's routes, Local, the demo, the page and the tests share it. Every text is Workflow's own wording; nothing
 * is taken from standards, manuals or publishers.
 */

export const RISK_BANK_MAX = 20;
export const RISK_DRAW_DEFAULT = 5;
export const RISK_OUTCOMES = ["ok", "action", "stop"] as const;
export type RiskOutcome = (typeof RISK_OUTCOMES)[number];
export const RISK_OUTCOME_LABELS: Record<RiskOutcome, string> = { ok: "Går vidare", action: "Kräver åtgärd", stop: "Stoppar arbetet" };

export const RISK_QUESTION_TYPES = ["yesnounsure", "yesno", "choice", "number", "text"] as const;
export type RiskQuestionType = (typeof RISK_QUESTION_TYPES)[number];
export const RISK_QUESTION_TYPE_LABELS: Record<RiskQuestionType, string> = {
  yesnounsure: "Ja, Nej eller Osäker", yesno: "Ja eller Nej", choice: "Val mellan alternativ", number: "Tal", text: "Kort text",
};
export const RISK_YES_NO_LABELS = { yes: "Ja", no: "Nej", unsure: "Osäker" } as const;

const outcome = z.enum(RISK_OUTCOMES);
const id = z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, "Ogiltigt id.");
const optionalNumber = z.number().finite().nullable().optional();

export const riskQuestionSchema = z.object({
  id,
  text: z.string().trim().min(1, "Skriv frågan.").max(300, "Frågan får vara högst 300 tecken."),
  short: z.string().trim().max(80, "Det korta namnet får vara högst 80 tecken.").default(""),
  type: z.enum(RISK_QUESTION_TYPES).default("yesnounsure"),
  mandatory: z.boolean().default(false),
  /** Ja/Nej/Osäker: what each answer leads to. */
  outcomes: z.object({ yes: outcome.default("ok"), no: outcome.default("action"), unsure: outcome.default("action") }).optional(),
  /** Val mellan alternativ: 2–8 options, each with what it leads to. */
  options: z.array(z.object({ id, label: z.string().trim().min(1, "Skriv alternativet.").max(80), outcome: outcome.default("ok") })).max(8).optional(),
  /** Tal: the unit and the range that is fine; outside it leads to `outside`. */
  unit: z.string().trim().max(20).optional(),
  min: optionalNumber,
  max: optionalNumber,
  outside: outcome.optional(),
}).superRefine((question, issue) => {
  if (question.type === "choice") {
    const options = question.options ?? [];
    if (options.length < 2) issue.addIssue({ code: "custom", message: "Ett val behöver minst två alternativ.", path: ["options"] });
    if (new Set(options.map((option) => option.id)).size !== options.length) issue.addIssue({ code: "custom", message: "Två alternativ har samma id.", path: ["options"] });
  }
  if (question.type === "number" && typeof question.min === "number" && typeof question.max === "number" && question.min > question.max)
    issue.addIssue({ code: "custom", message: "Lägsta värdet är större än högsta.", path: ["min"] });
});
export type RiskQuestion = z.output<typeof riskQuestionSchema>;
export type RiskAnswerValue = string | number;

export const riskBankSchema = z.array(riskQuestionSchema).max(RISK_BANK_MAX, `En bank får ha högst ${RISK_BANK_MAX} frågor.`)
  .refine((questions) => new Set(questions.map((question) => question.id)).size === questions.length, "Två frågor har samma id.");

/** Ja/Nej/Osäker with Nej stopping the work and Osäker asking for an action, or Nej only asking for one. */
const yesNoUnsure = (no: RiskOutcome = "action"): Pick<RiskQuestion, "type" | "outcomes"> => ({ type: "yesnounsure", outcomes: { yes: "ok", no, unsure: "action" } });
const q = (questionId: string, text: string, short: string, mandatory = false, no: RiskOutcome = "action"): RiskQuestion => ({ id: questionId, text, short, mandatory, ...yesNoUnsure(no) });

/**
 * The questions of the risk step before 2026-11-30 – always the same five, written for electrical work. A stored check
 * without its own list of questions was asked these, so it is shown and judged with them (Nej or Osäker requires the
 * extended assessment).
 */
export const LEGACY_RISK_QUESTIONS: readonly RiskQuestion[] = [
  q("deenergized", "Det jag ska arbeta i är spänningsfritt och säkrat mot påslag – eller så berör arbetet ingen el.", "Spänningsfritt och säkrat"),
  q("competence", "Jag har behörighet, kunskap och rätt utrustning för arbetet.", "Behörighet och utrustning"),
  q("height", "Arbetet kräver inget arbete på höjd eller i trånga utrymmen.", "Inget arbete på höjd eller i trånga utrymmen"),
  q("others", "Andra som finns på platsen vet om arbetet, och området är avgränsat där det behövs.", "Andra på platsen är informerade"),
  q("special", "Jag ser inga andra särskilda risker på platsen, till exempel trafik, tunga lyft, kemikalier eller brandrisk.", "Inga särskilda risker på platsen"),
];

/**
 * Workflow's starting bank (2026-11-30): twenty general questions in our own words, for every kind of work – the five
 * earlier ones among them, widened beyond electrical work. Three are mandatory and so asked every time.
 */
export const DEFAULT_RISK_QUESTIONS: readonly RiskQuestion[] = [
  q("deenergized", "Det jag ska arbeta i är frånkopplat och säkrat mot oavsiktlig start – el, tryck, rörelse eller värme – eller så berör arbetet ingen sådan energi.", "Energi frånkopplad och säkrad", true, "stop"),
  q("competence", "Jag har behörighet, kunskap och rätt utrustning för arbetet.", "Behörighet och utrustning", true, "stop"),
  q("special", "Jag ser inga andra särskilda risker på platsen, till exempel trafik, tunga lyft, kemikalier eller brandrisk.", "Inga särskilda risker på platsen", true),
  q("height", "Arbetet kräver inget arbete på höjd eller i trånga utrymmen – eller så finns rätt skydd ordnat för det.", "Höjd och trånga utrymmen under kontroll"),
  q("others", "Andra som finns på platsen vet om arbetet, och området är avgränsat där det behövs.", "Andra på platsen är informerade"),
  q("ppe", "Jag har den personliga skyddsutrustning som arbetet kräver, och den är hel.", "Personlig skyddsutrustning"),
  q("tools", "Verktyg, stegar och lyfthjälpmedel som jag ska använda är kontrollerade och i gott skick.", "Verktyg och hjälpmedel i gott skick"),
  q("plan", "Jag vet vad som ska göras och i vilken ordning.", "Vet vad som ska göras"),
  q("alone", "Jag arbetar inte ensam där ingen kan larma om något händer – eller så är kontakt under arbetet överenskommen.", "Ensamarbete med kontakt"),
  q("emergency", "Jag vet var närmaste utrymningsväg, brandsläckare och första hjälpen finns.", "Utrymning och första hjälpen"),
  q("weather", "Väder, ljus och underlag gör det säkert att utföra arbetet nu.", "Väder, ljus och underlag"),
  q("hotwork", "Arbetet innebär inga heta arbeten som svetsning, lödning eller slipning – eller så är tillstånd och brandvakt ordnade.", "Heta arbeten under kontroll", false, "stop"),
  q("chemicals", "Jag vet vilka kemikalier eller farliga ämnen som finns på platsen och hur jag skyddar mig.", "Kemikalier och farliga ämnen"),
  q("lifting", "Tunga eller otympliga lyft kan göras med hjälpmedel eller av två personer.", "Tunga lyft med hjälp"),
  q("machines", "Maskiner, rörliga delar och fordon i närheten är stoppade eller avskärmade.", "Maskiner och fordon i närheten"),
  q("fit", "Jag är utvilad och i form att utföra arbetet säkert.", "Utvilad och i form"),
  q("access", "Det är ordning på platsen och fri väg in och ut.", "Ordning och fri väg"),
  q("informed", "Kunden eller den som ansvarar för platsen vet att arbetet startar och vad det kan påverka.", "Kunden informerad"),
  q("exposure", "Buller, damm och vibrationer är under kontroll, eller så har jag skydd mot dem.", "Buller, damm och vibrationer"),
  q("contact", "Jag vet vem jag kontaktar om något oväntat händer under arbetet.", "Vet vem jag kontaktar"),
];

export type RiskDrawSettings = { on: boolean; size: number };
export const DEFAULT_RISK_DRAW: RiskDrawSettings = { on: true, size: RISK_DRAW_DEFAULT };
export type RiskBankEntry = { name: string; questions: RiskQuestion[] };
/**
 * The company's settings as stored (WorkspaceSettings.profile.riskQuestions): the draw, its own default bank (null = Workflow's
 * starting questions) and the banks of task types keyed by the form's family (the Workflow original's id also for the company's version).
 */
export type RiskQuestionSettings = { draw: RiskDrawSettings; defaultBank: RiskQuestion[] | null; banks: Record<string, RiskBankEntry>;
  /** Ingen riskbedömning: the form families whose protocols have no risk step (the company's own choice, like Krävd nivå). */
  off: string[] };
export const emptyRiskQuestionSettings = (): RiskQuestionSettings => ({ draw: { ...DEFAULT_RISK_DRAW }, defaultBank: null, banks: {}, off: [] });

export const riskDrawSchema = z.object({ on: z.boolean(), size: z.number().int().min(1, "Minst en fråga.").max(RISK_BANK_MAX, `Högst ${RISK_BANK_MAX} frågor.`) });
const bankKey = z.string().trim().min(1).max(100);

/** The settings from what is stored; anything malformed is dropped, never thrown, so a page always opens. */
export function riskQuestionSettingsOf(stored: unknown): RiskQuestionSettings {
  const source = stored && typeof stored === "object" && !Array.isArray(stored) ? stored as Record<string, unknown> : {};
  const draw = riskDrawSchema.safeParse(source.draw);
  const bank = (value: unknown) => { const parsed = riskBankSchema.safeParse(value); return parsed.success ? parsed.data : null; };
  const banks: Record<string, RiskBankEntry> = {};
  const rawBanks = source.banks && typeof source.banks === "object" && !Array.isArray(source.banks) ? source.banks as Record<string, unknown> : {};
  for (const [key, value] of Object.entries(rawBanks)) {
    if (!bankKey.safeParse(key).success || !value || typeof value !== "object") continue;
    const questions = bank((value as { questions?: unknown }).questions);
    const name = (value as { name?: unknown }).name;
    if (questions && questions.length) banks[key] = { name: typeof name === "string" ? name.slice(0, 200) : "", questions };
  }
  const defaultBank = bank(source.defaultBank);
  const off = Array.isArray(source.off) ? [...new Set(source.off.filter((family): family is string => bankKey.safeParse(family).success))].slice(0, 500) : [];
  return { draw: draw.success ? draw.data : { ...DEFAULT_RISK_DRAW }, defaultBank: defaultBank && defaultBank.length ? defaultBank : null, banks, off };
}

/** A question as JSON: no undefined fields, so it is stored as it is read back. */
type StoredRiskQuestion = { [key: string]: string | number | boolean | null | StoredRiskQuestion | StoredRiskQuestion[] };
export type StoredRiskQuestionSettings = { draw: { on: boolean; size: number }; defaultBank?: StoredRiskQuestion[]; banks: { [family: string]: { name: string; questions: StoredRiskQuestion[] } }; off?: string[] };
const storedQuestion = (question: RiskQuestion) => JSON.parse(JSON.stringify(question)) as StoredRiskQuestion;

/** The settings as they are stored in the profile JSON. */
export function storedRiskQuestionSettings(settings: RiskQuestionSettings): StoredRiskQuestionSettings {
  return {
    draw: { on: settings.draw.on, size: settings.draw.size },
    ...(settings.defaultBank ? { defaultBank: settings.defaultBank.map(storedQuestion) } : {}),
    banks: Object.fromEntries(Object.entries(settings.banks).map(([family, bank]) => [family, { name: bank.name, questions: bank.questions.map(storedQuestion) }])),
    ...(settings.off.length ? { off: [...settings.off] } : {}),
  };
}

/** Whether the company has turned the risk step off for a form family (Ingen riskbedömning). */
export const riskStepOffFor = (settings: RiskQuestionSettings, family: string | null | undefined) => Boolean(family && settings.off.includes(family));

/** The company's default bank: its own, or Workflow's starting questions. */
export const defaultRiskBank = (settings: RiskQuestionSettings): readonly RiskQuestion[] => settings.defaultBank ?? DEFAULT_RISK_QUESTIONS;

/** The bank for a task type: its own when it has one, else the company's default. `families` are tried in order. */
export function riskBankFor(settings: RiskQuestionSettings, families: readonly (string | null | undefined)[]): { questions: readonly RiskQuestion[]; family: string | null } {
  for (const family of families) if (family && settings.banks[family]?.questions.length) return { questions: settings.banks[family].questions, family };
  return { questions: defaultRiskBank(settings), family: null };
}

/** A small, fast generator from a seed (mulberry32 over a string hash), so the same step always draws the same questions. */
export function seededRandom(seed: string): () => number {
  let hash = 1779033703 ^ seed.length;
  for (let index = 0; index < seed.length; index++) { hash = Math.imul(hash ^ seed.charCodeAt(index), 3432918353); hash = (hash << 13) | (hash >>> 19); }
  let state = hash >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The draw: with the draw off, or a bank no larger than the size, every question. Otherwise the mandatory ones (they count
 * toward the size; all of them even when they are more) and the rest at random, shown in the bank's own order.
 */
export function drawRiskQuestions(bank: readonly RiskQuestion[], draw: RiskDrawSettings, random: () => number = Math.random): RiskQuestion[] {
  if (!draw.on || bank.length <= draw.size) return [...bank];
  const mandatory = bank.filter((question) => question.mandatory);
  const pool = bank.filter((question) => !question.mandatory);
  const chosen = new Set(mandatory.map((question) => question.id));
  const wanted = Math.max(0, draw.size - mandatory.length);
  for (let left = pool.length, picks = 0; picks < wanted && left > 0; picks++, left--) {
    const at = Math.min(left - 1, Math.floor(random() * left));
    const [picked] = pool.splice(at, 1);
    chosen.add(picked!.id);
  }
  return bank.filter((question) => chosen.has(question.id));
}

/** The draw for one risk step, the same every time for the same step (its id) and bank. */
export const drawForStep = (bank: readonly RiskQuestion[], draw: RiskDrawSettings, seed: string) => drawRiskQuestions(bank, draw, seededRandom(seed));

/** Whether a stored value is an answer to the question (a number for Tal, one of the options, a written text). */
export function riskAnswerValid(question: RiskQuestion, value: unknown): value is RiskAnswerValue {
  switch (question.type) {
    case "yesno": return value === "yes" || value === "no";
    case "yesnounsure": return value === "yes" || value === "no" || value === "unsure";
    case "choice": return typeof value === "string" && (question.options ?? []).some((option) => option.id === value);
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "text": return typeof value === "string" && value.trim().length > 0 && value.length <= 300;
  }
}

/** What an answer leads to, or null while it is not answered. A text never stops the work. */
export function riskAnswerOutcome(question: RiskQuestion, value: unknown): RiskOutcome | null {
  if (!riskAnswerValid(question, value)) return null;
  switch (question.type) {
    case "yesno": case "yesnounsure": {
      const outcomes = { yes: "ok" as RiskOutcome, no: "action" as RiskOutcome, unsure: "action" as RiskOutcome, ...question.outcomes };
      return outcomes[value as "yes" | "no" | "unsure"];
    }
    case "choice": return question.options?.find((option) => option.id === value)?.outcome ?? "ok";
    case "number": {
      const below = typeof question.min === "number" && (value as number) < question.min;
      const above = typeof question.max === "number" && (value as number) > question.max;
      return below || above ? question.outside ?? "action" : "ok";
    }
    case "text": return "ok";
  }
}

const numberText = (value: number) => String(value).replace(".", ",");
/** The answer as a person reads it: Ja, the option's name, the number with its unit, the text. */
export function riskAnswerLabel(question: RiskQuestion, value: unknown): string {
  if (!riskAnswerValid(question, value)) return "Inte besvarad";
  switch (question.type) {
    case "yesno": case "yesnounsure": return RISK_YES_NO_LABELS[value as "yes" | "no" | "unsure"];
    case "choice": return question.options?.find((option) => option.id === value)?.label ?? String(value);
    case "number": return `${numberText(value as number)}${question.unit ? ` ${question.unit}` : ""}`;
    case "text": return String(value).trim();
  }
}

/** The answers a person may give to a question with buttons (Ja/Nej/Osäker or the options), or null for Tal and Kort text. */
export function riskAnswerChoices(question: RiskQuestion): { value: string; label: string; outcome: RiskOutcome }[] | null {
  if (question.type === "yesno" || question.type === "yesnounsure") {
    const values = question.type === "yesno" ? ["yes", "no"] as const : ["yes", "no", "unsure"] as const;
    return values.map((value) => ({ value, label: RISK_YES_NO_LABELS[value], outcome: riskAnswerOutcome(question, value) ?? "ok" }));
  }
  if (question.type === "choice") return (question.options ?? []).map((option) => ({ value: option.id, label: option.label, outcome: option.outcome }));
  return null;
}

/** The rule in a few words, for the settings page and the report: "Nej stoppar arbetet, Osäker kräver åtgärd". */
export function riskRuleText(question: RiskQuestion): string {
  if (question.type === "text") return "Svaret stoppar aldrig arbetet.";
  if (question.type === "number") {
    const range = [typeof question.min === "number" ? `under ${numberText(question.min)}` : "", typeof question.max === "number" ? `över ${numberText(question.max)}` : ""].filter(Boolean).join(" eller ");
    return range ? `Ett värde ${range}${question.unit ? ` ${question.unit}` : ""} ${(question.outside ?? "action") === "stop" ? "stoppar arbetet" : "kräver åtgärd"}.` : "Alla värden går vidare.";
  }
  const parts = (riskAnswerChoices(question) ?? []).filter((choice) => choice.outcome !== "ok").map((choice) => `${choice.label} ${choice.outcome === "stop" ? "stoppar arbetet" : "kräver åtgärd"}`);
  return parts.length ? `${parts.join(", ")}.` : "Alla svar går vidare.";
}

/** The question's name in lists and the report: its short name, or the question itself. */
export const riskQuestionLabel = (question: RiskQuestion) => question.short || question.text;

/** Only the answers to the questions asked, and only valid ones (a number for Tal, a known option …). */
export function cleanRiskAnswers(questions: readonly RiskQuestion[], answers: Record<string, unknown>): Record<string, RiskAnswerValue> {
  const result: Record<string, RiskAnswerValue> = {};
  for (const question of questions) { const value = answers[question.id]; if (riskAnswerValid(question, value)) result[question.id] = typeof value === "string" ? value.trim() : value; }
  return result;
}

/**
 * The questions a client says it asked, checked against the questions the company knows (its banks and Workflow's): unknown ones
 * are dropped and the known ones take the bank's own wording, type and rule, so a check can never carry questions of its own.
 */
export function vetAskedQuestions(sent: readonly RiskQuestion[], known: ReadonlyMap<string, readonly RiskQuestion[]>): RiskQuestion[] {
  const seen = new Set<string>();
  return sent.flatMap((question) => {
    const candidates = known.get(question.id) ?? [];
    // The same id can stand in several banks (a copy of the default bank); the one with the same wording is the one asked.
    const found = candidates.find((candidate) => candidate.text === question.text && candidate.type === question.type) ?? candidates[0];
    if (!found || seen.has(found.id)) return [];
    seen.add(found.id);
    return [found];
  });
}

/** Every question the company knows, by id: the task types' banks, the company's default bank and Workflow's questions. */
export function knownRiskQuestions(settings: RiskQuestionSettings): Map<string, RiskQuestion[]> {
  const known = new Map<string, RiskQuestion[]>();
  const add = (question: RiskQuestion) => known.set(question.id, [...(known.get(question.id) ?? []), question]);
  for (const bank of Object.values(settings.banks)) bank.questions.forEach(add);
  (settings.defaultBank ?? []).forEach(add);
  DEFAULT_RISK_QUESTIONS.forEach(add);
  LEGACY_RISK_QUESTIONS.forEach(add);
  return known;
}

export type RiskQuestionsView = {
  canEdit: boolean; draw: RiskDrawSettings; defaultBank: RiskQuestion[] | null;
  banks: { family: string; name: string; questions: RiskQuestion[] }[]; forms: { family: string; name: string }[];
  /** The task types with Ingen riskbedömning. */
  off: { family: string; name: string }[];
};
/** What the settings page shows: the draw, the default bank (null = Workflow's questions), the task types with their own bank and the forms to choose from. */
export function riskQuestionsView(settings: RiskQuestionSettings, forms: readonly { family: string; name: string }[], canEdit: boolean): RiskQuestionsView {
  const names = new Map(forms.map((form) => [form.family, form.name]));
  return {
    canEdit, draw: settings.draw, defaultBank: settings.defaultBank,
    banks: Object.entries(settings.banks).map(([family, bank]) => ({ family, name: names.get(family) ?? (bank.name || "Borttaget formulär"), questions: bank.questions }))
      .sort((a, b) => a.name.localeCompare(b.name, "sv")),
    forms: [...forms].sort((a, b) => a.name.localeCompare(b.name, "sv")),
    off: settings.off.map((family) => ({ family, name: names.get(family) ?? "Borttaget formulär" })).sort((a, b) => a.name.localeCompare(b.name, "sv")),
  };
}

/** The settings page, on a task type's own questions when a form family is given. */
export const riskQuestionsHref = (family?: string | null) => `/?view=risk_questions${family ? `&form=${encodeURIComponent(family)}` : ""}`;

/** A new question for the editor, with a fresh id. */
export const newRiskQuestion = (makeId: () => string): RiskQuestion => ({ id: makeId(), text: "", short: "", type: "yesnounsure", mandatory: false, outcomes: { yes: "ok", no: "action", unsure: "action" } });
