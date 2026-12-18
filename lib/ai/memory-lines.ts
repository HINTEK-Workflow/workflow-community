/**
 * Minnesförslag (agenten steg 5, 2026-12-13; docs/agent-plan.md avsnitt G). The assistant may propose ONE short line
 * to remember – for the person, or for the company when the person is its admin. The line is added last in the memory that is
 * already there (lib/ai/memory.ts: one text per company and per person, at most 2 000 characters), only when the person clicks
 * Godkänn, and Ångra takes back exactly that line. Nothing is ever cut to make room: a memory that is full says so.
 *
 * Pure: the line as it is saved, what may not be in it, and the memory with the line added or taken back. No database.
 */
export const MEMORY_KIND = "MEMORY";
export const MEMORY_SCOPES = ["USER", "COMPANY"] as const;
export type MemoryScope = (typeof MEMORY_SCOPES)[number];
/** One proposed line: short, as the memory itself is short. */
export const MEMORY_LINE_MAX = 200;

/** The line as it is saved: one line, single spaces, no list mark of its own. */
export function memoryLine(text: unknown): string {
  return typeof text === "string" ? text.replace(/\s+/g, " ").trim().replace(/^[-•*]\s+/, "").slice(0, MEMORY_LINE_MAX).trim() : "";
}

// What a memory never holds. The memory goes with every later question to the AI provider, so a secret or a person's details kept
// here would be sent again and again.
const PLACEHOLDER = /\[(Projekt|Kund|Person|Anläggning|Plats|Adress|E-post|Telefon|Nummer|Postnummer|Uppgift) \d+\]/;
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/u;
const PERSONAL_NUMBER = /(?<![\p{L}\p{N}])(?:\d{2})?\d{6}[-+ ]?\d{4}(?![\p{L}\p{N}])/u;
const PHONE = /(?:\+46[\s-]?|(?<![\p{L}\p{N}])0)\d{1,3}[\s-]?\d{2,3}[\s-]?\d{2}[\s-]?\d{2,3}(?![\p{L}\p{N}])/u;
const SECRET_WORD = /lösenord|losenord|password|passord|pinkod|pin-kod|\bpin\b|portkod|larmkod|kod till|koden är|inloggning(suppgift)?|api[- ]?nyckel|api[- ]?key|\btoken\b|hemlig|bank-?id|kortnummer|kontonummer|clearing/i;
/** A long run of letters and digits mixed: a key, a token or a password rather than a word. */
const KEY_LIKE = /(?=[A-Za-z0-9+/_=-]*\d)(?=[A-Za-z0-9+/_=-]*[A-Za-z])[A-Za-z0-9+/_=-]{20,}/;
const LINK = /https?:\/\/|www\./i;

/**
 * Why a line may not be remembered, in words the model can pass on, or null. Checked when the proposal is laid AND again at
 * Godkänn. `raw` is the text as the model wrote it, before placeholders were turned back into names: a placeholder there means
 * the line names a customer, a person or a place.
 */
export function memoryLineProblem(text: string, raw: string = text): string | null {
  const line = memoryLine(text);
  if (line.length < 5) return "Minnesraden är för kort. Skriv en hel mening om hur personen eller företaget vill ha det.";
  if (PLACEHOLDER.test(raw) || PLACEHOLDER.test(line)) return "Minnet får inte innehålla namn på personer, kunder, projekt eller platser, och inga adresser. Skriv raden utan dem, eller låt bli.";
  if (EMAIL.test(line) || PERSONAL_NUMBER.test(line) || PHONE.test(line)) return "Minnet får inte innehålla personuppgifter som e-postadresser, telefonnummer eller personnummer.";
  if (SECRET_WORD.test(line) || KEY_LIKE.test(line)) return "Minnet får aldrig innehålla lösenord, koder, nycklar eller andra hemligheter.";
  if (LINK.test(line)) return "Minnet får inte innehålla länkar.";
  return null;
}

/**
 * Whether a notice to a colleague names a password, a code or a key, or holds something key-like. Narrower than the memory's own
 * rule: a notice is read once by one colleague, and may well be about a login that does not work.
 */
const NOTE_SECRET = /lösenord|losenord|password|pin-?kod|portkod|larmkod|api[- ]?nyckel|api[- ]?key|\btoken\b/i;
export const noteSecretProblem = (text: string) => NOTE_SECRET.test(text) || KEY_LIKE.test(text);

const sameLine = (a: string, b: string) => a.trim().toLocaleLowerCase("sv") === b.trim().toLocaleLowerCase("sv");

/**
 * The memory with the line added last, on a line of its own. Never cut: when the line does not fit, or already stands there, the
 * memory is left as it is and the reason is said.
 */
export function appendMemoryLine(current: string, text: string, max: number): { ok: true; content: string; line: string } | { ok: false; reason: "empty" | "duplicate" | "full" } {
  const line = memoryLine(text);
  if (!line) return { ok: false, reason: "empty" };
  const before = current.replace(/\s+$/, "");
  if (before.split(/\r?\n/).some((existing) => sameLine(existing, line))) return { ok: false, reason: "duplicate" };
  const content = before ? `${before}\n${line}` : line;
  if (content.length > max) return { ok: false, reason: "full" };
  return { ok: true, content, line };
}

/**
 * The memory with exactly that line taken away (the last one that reads so), every other line as it was. Null when the line is
 * no longer there – the person has changed or removed it since – and then nothing is touched.
 */
export function removeMemoryLine(current: string, line: string): string | null {
  const lines = current.split(/\r?\n/);
  let at = -1;
  for (let index = lines.length - 1; index >= 0; index -= 1) if (lines[index]!.trim() === line.trim()) { at = index; break; }
  if (at < 0 || !line.trim()) return null;
  return [...lines.slice(0, at), ...lines.slice(at + 1)].join("\n").trim();
}

/** Where the person sees and changes the memory, in the chat's own words. */
export const MEMORY_PLACE = "AI-status och minne i chattens meny";
export const memoryScopeText = (scope: unknown) => (scope === "COMPANY" ? "företagets minne" : "ditt minne");
