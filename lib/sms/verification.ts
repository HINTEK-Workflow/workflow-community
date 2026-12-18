import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

/**
 * Verifiera mobilnumret (2026-12-01): a six-digit one-time code sent by SMS through the company's own provider. The code
 * is kept only as HMAC-SHA-256 with a random salt, is valid 10 minutes, five wrong tries void it, at most one code a minute and
 * five codes a day per person and company. Pure apart from the random code, so the rules are tested without a database.
 */
export const CODE_TTL_MS = 10 * 60_000;
export const CODE_MAX_ATTEMPTS = 5;
export const CODE_MIN_INTERVAL_MS = 60_000;
export const CODE_WINDOW_MS = 24 * 3_600_000;
export const CODE_MAX_PER_WINDOW = 5;

export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
export const hashCode = (code: string, salt: string) => createHmac("sha256", salt).update(code, "utf8").digest("hex");

export type CodeState = {
  codeHash: string | null; codeSalt: string | null; codeExpiresAt: Date | null; codeAttempts: number;
  codesSent: number; codeWindowAt: Date | null; pendingE164: string | null;
};

/** Whether a new code may be sent now, and the window's count after it. */
export function codeSendAllowed(state: Pick<CodeState, "codesSent" | "codeWindowAt" | "codeExpiresAt">, now: Date):
  { ok: true; codesSent: number; codeWindowAt: Date } | { ok: false; reason: string } {
  const windowOpen = state.codeWindowAt && now.getTime() - state.codeWindowAt.getTime() < CODE_WINDOW_MS;
  const sent = windowOpen ? state.codesSent : 0;
  const lastSentAt = state.codeExpiresAt ? state.codeExpiresAt.getTime() - CODE_TTL_MS : null;
  if (lastSentAt !== null && now.getTime() - lastSentAt < CODE_MIN_INTERVAL_MS) return { ok: false, reason: "Vänta en minut innan du begär en ny kod." };
  if (sent >= CODE_MAX_PER_WINDOW) return { ok: false, reason: "Du har begärt för många koder. Försök igen i morgon." };
  return { ok: true, codesSent: sent + 1, codeWindowAt: windowOpen ? state.codeWindowAt! : now };
}

export type VerifyResult = "ok" | "none" | "expired" | "wrong" | "locked";
/** The code against the stored hash: in time, not too many tries, and the same in constant time. */
export function verifyCode(state: CodeState, code: string, now: Date): VerifyResult {
  if (!state.codeHash || !state.codeSalt || !state.codeExpiresAt || !state.pendingE164) return "none";
  if (state.codeAttempts >= CODE_MAX_ATTEMPTS) return "locked";
  if (now.getTime() > state.codeExpiresAt.getTime()) return "expired";
  const given = Buffer.from(hashCode(code.trim(), state.codeSalt), "hex");
  const stored = Buffer.from(state.codeHash, "hex");
  if (given.length !== stored.length || !timingSafeEqual(given, stored)) return state.codeAttempts + 1 >= CODE_MAX_ATTEMPTS ? "locked" : "wrong";
  return "ok";
}

export const VERIFY_MESSAGE: Record<Exclude<VerifyResult, "ok">, string> = {
  none: "Begär en kod först.",
  expired: "Koden har gått ut. Begär en ny kod.",
  wrong: "Koden stämmer inte. Försök igen.",
  locked: "För många fel försök. Begär en ny kod.",
};
