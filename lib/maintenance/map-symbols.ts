import { z } from "zod";
import { CUSTOM_SYMBOL_PREFIX, SYMBOL, SYMBOLS, type CustomSymbolKey, type SymbolKind } from "./image-map";
export { CUSTOM_SYMBOL_PREFIX, isCustomSymbol, type CustomSymbolKey } from "./image-map";

/**
 * Egna symboler på bildkartan (2026-12-07: "skapa på samma sätt som vi gjorde med formulär"): a company's own symbols, made
 * with an external AI (the package below, then Importera) or with the company's own AI inside Workflow (an AI proposal of the kind
 * MAP_SYMBOL, lib/api-handlers/ai-proposals.ts). Each is one filled drawing in the company symbols' own grid (SYMBOL_VIEWBOX, the grid
 * every saved company symbol is drawn in); it is added as a symbol of its own or replaces a built-in symbol's picture for that company
 * only. The built-in symbols are line icons (features/maintenance/image-map/symbols.tsx); the style rules below ask for drawings
 * that look like them.
 *
 * Nothing but path data is ever kept or drawn: sanitizeSymbolPath reads the text token by token – the commands M L H V C S Q T A Z
 * (and their small forms) and plain numbers, the right number of numbers per command, within a length and a size – and writes it
 * anew. Anything else (SVG markup, script, entities, words) is refused. The same checks run in the browser for the preview and on the
 * server before anything is saved. Pure: no database, no provider; tested in tests/map-symbols.test.ts.
 */
export const SYMBOL_VIEWBOX = "0 -960 960 960";
/** A drawing's longest path text. */
export const SYMBOL_PATH_MAX = 12_000;
/** What the company's own AI may write per drawing: simple shapes, which also keeps the answer small. */
export const AI_SYMBOL_PATH_MAX = 1_500;
export const MAX_COMPANY_SYMBOLS = 60;
export const MAX_IMPORT_SYMBOLS = 40;
export const SYMBOL_NAME_MAX = 40;
const NUMBER_LIMIT = 10_000;
const MAX_COMMANDS = 4_000;
const ARGUMENTS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

export const customSymbolKey = (id: string): CustomSymbolKey => `${CUSTOM_SYMBOL_PREFIX}${id}`;
let idCount = 0;
export const newSymbolId = () => `${Date.now().toString(36)}-${(idCount++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** A company's own symbol: its name, its drawing, and the built-in symbol whose picture it replaces (or null: a symbol of its own). */
export type CompanySymbol = { id: string; name: string; path: string; replaces: SymbolKind | null };

/**
 * One drawing's path text, read token by token and written anew with single spaces; or the reason it is refused (Swedish, for the
 * person). Only commands and numbers: no letters, tags, quotes, brackets, entities or `e` exponents in odd places.
 */
export function sanitizeSymbolPath(raw: unknown, maxLength = SYMBOL_PATH_MAX): { path: string } | { error: string } {
  if (typeof raw !== "string") return { error: "Ritningen ska vara path-data som text." };
  const text = raw.trim();
  if (!text) return { error: "Ritningen är tom." };
  if (text.length > maxLength) return { error: `Ritningen är för lång (högst ${maxLength.toLocaleString("sv-SE")} tecken).` };
  if (!/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/.test(text)) return { error: "Ritningen får bara innehålla path-data: kommandona M, L, H, V, C, S, Q, T, A, Z och tal." };
  const tokens = text.match(/[MmLlHhVvCcSsQqTtAaZz]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) ?? [];
  // Everything between the tokens must be separators only.
  if (text.replace(/[MmLlHhVvCcSsQqTtAaZz]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g, "").replace(/[\s,]/g, "") !== "") return { error: "Ritningen har tecken som inte hör till path-data." };
  if (!tokens.length || !/^[Mm]$/.test(tokens[0] ?? "")) return { error: "Ritningen ska börja med M (flytta till)." };
  const out: string[] = [];
  let command = "";
  let numbers: number[] = [];
  let commands = 0;
  const flush = (): string | null => {
    const need = ARGUMENTS[command.toLowerCase()];
    if (need === 0) { if (numbers.length) return `Efter ${command} får inga tal stå.`; out.push(command); return null; }
    if (!numbers.length || numbers.length % need) return `${command} ska följas av ${need} tal (eller en multipel av ${need}).`;
    if (command.toLowerCase() === "a" && numbers.some((value, index) => (index % 7 === 3 || index % 7 === 4) && value !== 0 && value !== 1)) return "Bågens flaggor ska vara 0 eller 1.";
    out.push(`${command}${numbers.map((value) => Number(value.toFixed(3))).join(" ")}`);
    return null;
  };
  for (const token of tokens) {
    if (/^[A-Za-z]$/.test(token)) {
      if (command) { const problem = flush(); if (problem) return { error: problem }; }
      command = token;
      numbers = [];
      commands += 1;
      if (commands > MAX_COMMANDS) return { error: "Ritningen har för många delar." };
      continue;
    }
    const value = Number(token);
    if (!Number.isFinite(value) || Math.abs(value) > NUMBER_LIMIT) return { error: "Ritningen har ett tal som är för stort." };
    numbers.push(value);
  }
  const problem = flush();
  if (problem) return { error: problem };
  return { path: out.join(" ") };
}

const nameSchema = z.string().trim().min(1, "Symbolen behöver ett namn.").max(SYMBOL_NAME_MAX, `Namnet får vara högst ${SYMBOL_NAME_MAX} tecken.`)
  .refine((value) => !/[<>{}\\]/.test(value), "Namnet får inte innehålla < > { } eller \\.");
/** A company symbol as the server keeps it; the drawing is sanitised again on every save and read. */
export const companySymbolSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,32}$/),
  name: nameSchema,
  path: z.string().transform((value, context) => {
    const clean = sanitizeSymbolPath(value);
    if ("error" in clean) { context.addIssue({ code: "custom", message: clean.error }); return z.NEVER; }
    return clean.path;
  }),
  replaces: z.enum(SYMBOLS).nullable().default(null),
});
export const companySymbolsSchema = z.array(companySymbolSchema).max(MAX_COMPANY_SYMBOLS, `Högst ${MAX_COMPANY_SYMBOLS} egna symboler per företag.`).superRefine((list, context) => {
  const ids = new Set<string>();
  const replaced = new Set<string>();
  for (const symbol of list) {
    if (ids.has(symbol.id)) context.addIssue({ code: "custom", message: "Två egna symboler har samma id." });
    ids.add(symbol.id);
    if (symbol.replaces && replaced.has(symbol.replaces)) context.addIssue({ code: "custom", message: `Två egna symboler ersätter ${SYMBOL[symbol.replaces].label}.` });
    if (symbol.replaces) replaced.add(symbol.replaces);
  }
});
/** A stored list, read leniently: a symbol that no longer passes is left out, never the whole list. */
export function readCompanySymbols(raw: unknown): CompanySymbol[] {
  if (!Array.isArray(raw)) return [];
  const out: CompanySymbol[] = [];
  for (const item of raw.slice(0, MAX_COMPANY_SYMBOLS)) {
    const parsed = companySymbolSchema.safeParse(item);
    if (parsed.success && !out.some((known) => known.id === parsed.data.id)) out.push(parsed.data);
  }
  return out;
}

// ---------- Importera: the answer from an external AI ----------

/** One symbol from an answer: its key in the answer, its name, its drawing, and the built-in symbol the key names (if any). */
export type ImportedSymbol = { key: string; name: string; path: string; builtin: SymbolKind | null };
const KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/;

/**
 * The answer's JSON: an object of key → path text, or key → { path, name }. A built-in key (pump, panel …) may replace that symbol's
 * picture; any other key is a new symbol, its name from `name` or the key. Every drawing passes sanitizeSymbolPath. Returns what
 * can be imported and, per key, why the rest cannot.
 */
export function parseSymbolAnswer(text: string): { items: ImportedSymbol[]; errors: string[] } {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return { items: [], errors: ["Svaret gick inte att läsa som JSON. Klistra in bara JSON-objektet."] }; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return { items: [], errors: ["Svaret ska vara ett JSON-objekt: { \"nyckel\": \"path-data\" }."] };
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.length) return { items: [], errors: ["Svaret har inga symboler."] };
  if (entries.length > MAX_IMPORT_SYMBOLS) return { items: [], errors: [`Högst ${MAX_IMPORT_SYMBOLS} symboler åt gången.`] };
  const items: ImportedSymbol[] = [];
  const errors: string[] = [];
  for (const [key, entry] of entries) {
    if (key === "__proto__" || key === "constructor" || key === "prototype" || !KEY.test(key)) { errors.push(`${key.slice(0, 40)}: nyckeln ska vara små bokstäver, siffror, - eller _.`); continue; }
    const isObject = Boolean(entry) && typeof entry === "object" && !Array.isArray(entry);
    if (isObject && Object.keys(entry as object).some((field) => field !== "path" && field !== "name")) { errors.push(`${key}: bara path och name får stå i symbolen.`); continue; }
    const rawPath = isObject ? (entry as { path?: unknown }).path : entry;
    const clean = sanitizeSymbolPath(rawPath);
    if ("error" in clean) { errors.push(`${key}: ${clean.error}`); continue; }
    const builtin = (SYMBOLS as readonly string[]).includes(key) ? key as SymbolKind : null;
    const rawName = isObject ? (entry as { name?: unknown }).name : undefined;
    const name = nameSchema.safeParse(typeof rawName === "string" && rawName.trim() ? rawName : builtin ? SYMBOL[builtin].label : key.replace(/[-_]+/g, " "));
    if (!name.success) { errors.push(`${key}: ${name.error.issues[0]?.message ?? "namnet går inte att använda."}`); continue; }
    items.push({ key, name: name.data.charAt(0).toUpperCase() + name.data.slice(1), path: clean.path, builtin });
  }
  return { items, errors };
}

// ---------- The rules, the same for an external AI and the company's own ----------

/**
 * What a symbol must be (the owner's own prompt of 2026-12-07, prompt-till-annan-ai.md, as rules). Since 2026-12-11 the built-in
 * symbols are line icons, so the style asks for the same look, drawn as filled shapes: an even line about 80 units thick (a stroke of
 * 2 in a 24 grid), rounded where it can be. No icon set is named or sent.
 */
export const SYMBOL_STYLE_RULES = [
  "Symbolen visas som en rund bricka på 40 × 40 px: en fylld blå cirkel med symbolen i vitt i mitten, cirka 26 × 26 px. Den måste gå att känna igen när den är liten, vit och utan färger.",
  `Rita i rutnätet viewBox="${SYMBOL_VIEWBOX}" (x 0–960 åt höger, y -960–0 nedåt till 0). Håll ritningen inom ungefär x 80–880 och y -880 – -80.`,
  "En enda fylld form i en färg (currentColor): path-data med kommandona M, L, H, V, C, S, Q, T, A och Z och tal – inga stroke, ingen SVG-kod, ingen text, inga färger, gradienter eller skuggor.",
  "Stilen: som en linjeikon – enkla former ritade med jämn linjetjocklek (ungefär 80 enheter), gärna med rundade ändar och hörn, få detaljer, inga stora fyllda ytor och inga tunna delar som försvinner vid 26 px. Delar som överlappar slås ihop; ett hål ritas åt motsatt håll.",
  "Rita egna symboler. Kopiera inte symboler ur standarder (till exempel elschemasymboler), manualer eller tillverkares material, och inga varumärken eller logotyper.",
  "Symbolen ska tydligt säga vad den är för en tekniker som tittar snabbt.",
];

/** The symbols there are, key and name, for the package and the model. */
export const builtinSymbolList = () => SYMBOLS.map((kind) => ({ key: kind, name: SYMBOL[kind].label }));

/** The answer format, exactly as Importera reads it. */
export const SYMBOL_ANSWER_FORMAT = [
  "Svara med ETT JSON-objekt, inget annat runt omkring:",
  "{ \"<nyckel>\": \"<path-data>\", \"<ny-nyckel>\": { \"path\": \"<path-data>\", \"name\": \"<namn på svenska>\" } }",
  "- En befintlig nyckel (till exempel pump) ger en ny bild för den symbolen; företaget väljer om den ska ersätta den inbyggda eller läggas till.",
  "- En ny nyckel (små bokstäver, siffror, - eller _) blir en ny symbol; skriv då också name.",
  `- Högst ${MAX_IMPORT_SYMBOLS} symboler, högst ${SYMBOL_PATH_MAX.toLocaleString("sv-SE")} tecken path-data per symbol.`,
].join("\n");

/**
 * The package's example drawing, Workflow's own and written here by hand in the style the rules ask for: an Elcentral – a cabinet
 * (a frame 80 units thick, its inside drawn the other way round as a hole) with a flash in it.
 */
export const SYMBOL_AI_EXAMPLE = { key: "panel", name: "Elcentral", path: "M160-920H800V-40H160Z M240-840V-120H720V-840Z M540-700 380-440H470L420-260 580-520H490Z" } as const;

/**
 * Exportera AI-paket: the files an external AI is given – the instructions, the list of symbols, the answer format and an example.
 * Only these texts; nothing of the company and no one else's drawing. `example` is SYMBOL_AI_EXAMPLE.
 */
export function symbolAiPackageFiles(example: { key: string; path: string; name: string }) {
  const list = builtinSymbolList();
  const instructions = [
    "# Rita symboler för Workflows bildkarta",
    "",
    "Du ska rita symboler för en bildkarta i ett system för drift, underhåll och service (el, VVS, ventilation, fastighet och industri). Symbolerna placeras på en planritning eller ett foto och visar var en maskin, givare eller utrustning sitter.",
    "",
    "## Regler",
    ...SYMBOL_STYLE_RULES.map((rule) => `- ${rule}`),
    "",
    "## Symbolerna som finns",
    "Se symboler.json (nyckel och namn). Du kan rita nya bilder för dem eller helt nya symboler.",
    "",
    "## Svarsformat",
    SYMBOL_ANSWER_FORMAT,
    "",
    "Se exempel.json för ett komplett svar.",
  ].join("\n");
  const readme = [
    "# Så här gör du",
    "",
    "1. Ge alla filer i paketet till en AI (till exempel en chatt där du kan bifoga filer) och be den rita de symboler du behöver, enligt instruktioner.md.",
    "2. Kopiera AI:ns JSON-svar.",
    "3. I Workflow: Underhåll → Bildkarta → Redigera → välj en symbol → Egna symboler → Importera. Klistra in svaret, titta på förhandsvisningen och välj vad som ska läggas till eller ersätta en inbyggd symbol.",
    "",
    "Svaret kontrolleras innan något sparas: bara path-data tas emot, ingen SVG-kod eller text.",
  ].join("\n");
  return [
    { name: "LASMIG.md", content: readme },
    { name: "instruktioner.md", content: instructions },
    { name: "symboler.json", content: `${JSON.stringify({ viewBox: SYMBOL_VIEWBOX, symbols: list }, null, 2)}\n` },
    { name: "svarsformat.md", content: `${SYMBOL_ANSWER_FORMAT}\n` },
    { name: "exempel.json", content: `${JSON.stringify({ [example.key]: example.path, "pumpstation": { path: example.path, name: "Pumpstation" } }, null, 2)}\n` },
  ];
}
export const SYMBOL_AI_PACKAGE_NAME = "workflow-bildkarta-symboler";

// ---------- Skapa med AI: what the company's own AI answers ----------

export const SYMBOL_AI_DESCRIPTION_MAX = 200;
/** The model's answer: two to four candidates, each a name and a drawing. */
export const symbolAiOutputSchema = z.object({
  candidates: z.array(z.object({ name: z.string().trim().min(1).max(SYMBOL_NAME_MAX), path: z.string().min(1).max(AI_SYMBOL_PATH_MAX) })).min(1).max(4),
});
/** The task the writer is given for MAP_SYMBOL (after its base rules). */
export const SYMBOL_AI_TASK = [
  "Uppgift: rita symboler för Workflows bildkarta utifrån description (vad symbolen ska visa). Föreslå 3 olika bildidéer (inte små variationer) i candidates: name är ett kort svenskt namn, path är ritningen som path-data.",
  ...SYMBOL_STYLE_RULES,
  `Varje path högst ${AI_SYMBOL_PATH_MAX} tecken. Använd hela tal.`,
].join(" ");
/** The candidates that pass the sanitising, at most four; the rest are dropped (the person sees only drawings that can be kept). */
export function symbolAiCandidates(output: z.infer<typeof symbolAiOutputSchema>): { name: string; path: string }[] {
  const out: { name: string; path: string }[] = [];
  for (const candidate of output.candidates.slice(0, 4)) {
    const clean = sanitizeSymbolPath(candidate.path, AI_SYMBOL_PATH_MAX);
    const name = nameSchema.safeParse(candidate.name);
    if ("path" in clean && name.success) out.push({ name: name.data, path: clean.path });
  }
  return out;
}
