// Betatestare (2026-12-02): rules without the database, shared by the server, the pages and the tests.
//
// The product administration keeps a list of beta testers under Installation › Inloggning (a setting, beside "Vem får
// logga in"). An address on the list may create an account on the ordinary Skapa konto although "Tillåt nya konton" is off,
// and may sign in although the rule is Endast. The company it creates is a beta company: free, no payment, no trial end, and
// the beta terms instead of the terms. When Workflow ends the beta the ordinary rules apply from then on, with a new ordinary
// trial counted from the end so the company has time to choose. Nothing is erased automatically.

export const BETA_TRIAL_DAYS = 30;

export const BETA_TERMS_MISSING = "Betavillkoren är inte publicerade ännu. Försök igen senare, eller hör av dig till servern.";
/** A beta tester who accepted the ordinary terms (for example with Google before typing the address). */
export const BETA_NEEDS_BETA_TERMS = "Din e-postadress finns på listan över betatestare. Skriv din e-postadress i formuläret, så visas betavillkoren. Kryssa i rutan igen och försök på nytt.";
/** The beta terms accepted by an address that is not on the list. */
export const BETA_NOT_LISTED = "Betavillkoren gäller bara inbjudna betatestare. Ladda om sidan och kryssa i rutan igen.";

/**
 * Where the ordinary trial starts: the end of the beta when the company was one, otherwise when the company was created.
 * While the company is a beta company there is no trial at all (null).
 */
export function trialAnchor(organization: { createdAt: Date; betaSince?: Date | null; betaEndedAt?: Date | null }): Date | null {
  if (organization.betaSince) return null;
  return organization.betaEndedAt ?? organization.createdAt;
}

/** A beta company is billed for nothing: it may write without a subscription, and Stripe is never asked. */
export const isBetaCompany = (organization: { betaSince?: Date | null } | null | undefined) => Boolean(organization?.betaSince);

/**
 * Which acceptance a sign-up must carry: with the beta terms exactly when the address is a beta tester. `acceptedBeta` is
 * whether the beta terms were among the accepted documents. Returns the refusal, or null when it matches.
 */
export function betaAcceptanceRefusal(input: { listed: boolean; acceptedBeta: boolean }): string | null {
  if (input.listed && !input.acceptedBeta) return BETA_NEEDS_BETA_TERMS;
  if (!input.listed && input.acceptedBeta) return BETA_NOT_LISTED;
  return null;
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
