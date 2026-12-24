/** What an Idempotency-Key is refused with, apart from the rules (lib/security/idempotency.ts uses node:crypto) so the page can read it too. */
export const IDEMPOTENCY_TEXT = {
  invalid: "Idempotency-Key ska vara 8–100 tecken: bokstäver a–z, siffror, - och _.",
  reused: "Idempotency-Key har redan använts för en annan begäran. Skapa en ny nyckel för varje ny post.",
  busy: "Samma begäran behandlas redan. Försök igen om en stund.",
} as const;
