// Betatestare (2026-12-02): rules without the database, shared by the server, the pages and the tests.
//
// Since 0.98.0 the product administration invites a new customer company (Bjud in kundföretag, Cloud only, ee/invites) and
// ticks Betatestare when it is one; the invitation replaced the beta testers list. An invited address may create an account on
// the ordinary Skapa konto although "Tillåt nya konton" is off, and may sign in although the rule is Endast. A beta company
// follows the beta rules, each with its own switch: free, no payment, no trial end, and the beta terms instead of the terms.
// When the beta ends the ordinary rules apply from then on, with a new ordinary trial counted from the end so the company has
// time to choose. Nothing is erased automatically.
import { MODULE_KEYS, MODULE_REQUIRES, isModuleKey, type ModuleKey } from "@/lib/workflow/modules";
import { formatSwedish, swedishDate, swedishDayKey } from "@/lib/swedish-time";

// The trial's length is a setting since 0.99.3 (Installation › Kundföretag › Provperiod, ee/billing/trial-domain.ts); the
// company's own end is stored when it is created or its beta ends (Organization.trialEndsAt, lib/beta-server.ts setCompanyBeta).

export const BETA_TERMS_MISSING = "Betavillkoren är inte publicerade ännu. Försök igen senare, eller hör av dig till servern.";
/** An invited beta tester who accepted the ordinary terms (for example with Google before typing the address). */
export const BETA_NEEDS_BETA_TERMS = "Du är inbjuden som betatestare. Skriv din e-postadress i formuläret, så visas betavillkoren. Kryssa i rutan igen och försök på nytt.";
/** The beta terms accepted by an address that is not invited as a beta tester. */
export const BETA_NOT_INVITED = "Betavillkoren gäller bara inbjudna betatestare. Ladda om sidan och kryssa i rutan igen.";
/** The invitation was taken back or ran out while the person filled in Skapa konto. */
export const INVITE_GONE = "Inbjudan gäller inte längre. Hör av dig till den som bjöd in dig.";

/**
 * Where the ordinary trial starts: the end of the beta when the company was one, otherwise when the company was created.
 * While the company is a beta company there is no trial at all (null). Since 0.99.3 the end itself is stored on the company
 * (Organization.trialEndsAt) from this same start, so a changed trial length never moves a running trial.
 */
export function trialAnchor(organization: { createdAt: Date; betaSince?: Date | null; betaEndedAt?: Date | null }): Date | null {
  if (organization.betaSince) return null;
  return organization.betaEndedAt ?? organization.createdAt;
}

/** A beta company is billed for nothing: it may write without a subscription, and Stripe is never asked. */
export const isBetaCompany = (organization: { betaSince?: Date | null } | null | undefined) => Boolean(organization?.betaSince);

/**
 * Which acceptance a sign-up must carry: with the beta terms exactly when the address is invited as a beta tester and the beta
 * rule "betavillkor i stället för tjänstevillkor" is on (`betaTerms`). `acceptedBeta` is whether the beta terms were among the
 * accepted documents. Returns the refusal, or null when it matches.
 */
export function betaAcceptanceRefusal(input: { betaTerms: boolean; acceptedBeta: boolean }): string | null {
  if (input.betaTerms && !input.acceptedBeta) return BETA_NEEDS_BETA_TERMS;
  if (!input.betaTerms && input.acceptedBeta) return BETA_NOT_INVITED;
  return null;
}

/**
 * What Skapa konto says to an invited address (0.98.0): only the beta rules that are on, in plain words. `free`, `betaTerms` and
 * `orgNumberOptional` are the rules' switches.
 */
export function inviteNote(input: { beta: boolean; free: boolean; betaTerms: boolean; orgNumberOptional: boolean }): string {
  if (!input.beta) return "Du är inbjuden att skapa ett konto.";
  return ["Du är inbjuden som betatestare.",
    input.free ? "Betan är gratis och ingen betalning krävs." : "",
    input.betaTerms ? "Du godkänner betavillkoren i stället för tjänstevillkoren." : "",
    input.orgNumberOptional ? "Organisationsnummer och företagsnamn kan du lämna tomma och fylla i senare." : ""].filter(Boolean).join(" ");
}

/**
 * The organisation number is needed where money is involved (2026-12-02): a beta tester may sign up without it, so a purchase
 * and an invoice ask for it first instead of failing.
 */
export const ORG_NUMBER_NEEDED = "Fyll i organisationsnumret under Företagsuppgifter innan ni köper. Det behövs på fakturan.";
export function hasOrganizationNumber(profile: unknown) {
  const value = profile && typeof profile === "object" ? (profile as { organizationNumber?: unknown }).organizationNumber : null;
  return typeof value === "string" && value.replace(/[^0-9a-z]/gi, "").length >= 10;
}

/** Betaid (2026-12-02): "BETA-" and six characters without look-alikes (no 0/O, 1/I/L), given once per beta company. */
export const BETA_ID_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const isBetaId = (value: unknown): value is string => typeof value === "string" && new RegExp(`^BETA-[${BETA_ID_ALPHABET}]{6}$`).test(value);
export function newBetaId(pick: (size: number) => number) {
  let id = "BETA-";
  for (let index = 0; index < 6; index++) id += BETA_ID_ALPHABET[pick(BETA_ID_ALPHABET.length)];
  return id;
}

// ---------- Betans längd (0.98.0) ----------

const LAST_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The instant a beta with this last day (YYYY-MM-DD) ends: the start of the next day in Swedish time. */
export function betaEndInstant(lastDay: string): Date {
  const match = LAST_DAY.exec(lastDay);
  if (!match) throw new Error("Ogiltig dag.");
  return swedishDate(Number(match[1]), Number(match[2]), Number(match[3]) + 1);
}

/** The last day (YYYY-MM-DD, Swedish time) of a beta that ends at `endsAt`. */
export const betaLastDay = (endsAt: Date) => swedishDayKey(new Date(endsAt.getTime() - 1));

/** When the company's beta ends: its own date first, otherwise the common one in the beta rules; null = no end. */
export function betaEndFor(company: { betaEndsAt?: Date | null }, rules: { endsOn: string | null }): Date | null {
  if (company.betaEndsAt) return company.betaEndsAt;
  return rules.endsOn && LAST_DAY.test(rules.endsOn) ? betaEndInstant(rules.endsOn) : null;
}

// ---------- Betaregler per företag (2026-12-04) ----------

/**
 * The beta rules are one common template; a beta company may have its own last day (betaEndsAt) and its own early functions
 * (betaEarlyOwn + betaEarlyModules). What the company has in fact: its own choice where it has one, otherwise the template's –
 * so a change of the template reaches every company without its own choice.
 */
export function betaEarlyFor(company: { betaEarlyOwn?: boolean | null; betaEarlyModules?: readonly string[] | null }, rules: { earlyModules: readonly string[] }): string[] {
  return company.betaEarlyOwn ? [...(company.betaEarlyModules ?? [])] : [...rules.earlyModules];
}

/** Where the company's end of the beta comes from: its own last day, the beta rules' common one, or none at all. */
export function betaEndSource(company: { betaEndsAt?: Date | null }, rules: { endsOn: string | null }): "own" | "common" | "none" {
  if (company.betaEndsAt) return "own";
  return rules.endsOn && LAST_DAY.test(rules.endsOn) ? "common" : "none";
}

/** "15 januari 2027": the last day in words, as the company sees it. */
export const betaLastDayText = (endsAt: Date | string) => formatSwedish(new Date(new Date(endsAt).getTime() - 1), { day: "numeric", month: "long", year: "numeric" });

/** The warnings before the end (0.98.0): seven days before and the day before, each told once. */
export const BETA_END_WARNINGS = [7, 1] as const;
const DAY_MS = 86_400_000;

/**
 * Which warning applies now: 7 from seven days before the end, 1 from the day before (the last 24 hours); null outside the last
 * week or after the end. Only the latest is told when the job comes late, never an older one after it.
 */
export function betaEndWarning(endsAt: Date | null, now: Date): 7 | 1 | null {
  if (!endsAt || now >= endsAt) return null;
  const left = endsAt.getTime() - now.getTime();
  if (left <= DAY_MS) return 1;
  if (left <= 7 * DAY_MS) return 7;
  return null;
}

// ---------- Tidiga funktioner (0.98.0) ----------

/**
 * The beta rule's early modules on one beta company, through the company's own module switches (lib/workflow/modules.ts; no flag
 * system of its own). `applied` is what the beta rule itself turned on before (Organization.betaModulesOn), so only that is ever
 * turned off again: a module the company had on by its own choice is left on, and one the company turned off itself stays off.
 * A module's requirements come with it (Kunder for Offerter), and a module the rule turned on stays on while a module that stays
 * on needs it. `early` is empty when the beta ends. Pure: returns the company's list and the new `applied`.
 */
export function betaModulePlan(input: { disabled: readonly string[]; applied: readonly string[]; early: readonly string[] }) {
  const wanted = new Set<ModuleKey>();
  const want = (key: string) => {
    if (!isModuleKey(key) || wanted.has(key)) return;
    wanted.add(key);
    for (const needed of MODULE_REQUIRES[key] ?? []) want(needed);
  };
  input.early.forEach(want);
  const off = new Set<ModuleKey>(input.disabled.filter(isModuleKey));
  const applied = new Set<ModuleKey>(input.applied.filter(isModuleKey));
  // Off: what the rule turned on and no longer wants, unless a module that stays on needs it (it then becomes the company's own).
  const leaving = new Set<ModuleKey>([...applied].filter((key) => !wanted.has(key) && !off.has(key)));
  for (const key of [...applied]) if (!wanted.has(key)) applied.delete(key);
  for (let changed = true; changed;) {
    changed = false;
    for (const key of [...leaving]) {
      const stillNeeded = MODULE_KEYS.some((other) => !off.has(other) && !leaving.has(other) && (MODULE_REQUIRES[other] ?? []).includes(key));
      if (stillNeeded) { leaving.delete(key); changed = true; }
    }
  }
  for (const key of leaving) off.add(key);
  // On: what the rule wants and the company has off now; a module the company already has on stays the company's own.
  const turnedOn: ModuleKey[] = [];
  for (const key of wanted) if (off.has(key) && !applied.has(key)) { off.delete(key); applied.add(key); turnedOn.push(key); }
  return {
    disabled: MODULE_KEYS.filter((key) => off.has(key)),
    applied: MODULE_KEYS.filter((key) => applied.has(key)),
    turnedOn: MODULE_KEYS.filter((key) => turnedOn.includes(key)),
    turnedOff: MODULE_KEYS.filter((key) => leaving.has(key)),
  };
}
