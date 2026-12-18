import { createHash } from "node:crypto";
import { AI_NAME } from "@/lib/ai/assistant-name";

/**
 * The AI log's idempotency key (lib/ai/run-ledger.ts): letters, digits, colon, underscore and hyphen, 8–150 characters. Pure, so the
 * rule and the keys built from it can be tested without a database.
 */
export const AI_REQUEST_KEY = /^[a-zA-Z0-9:_-]{8,150}$/;
export const validAiRequestKey = (key: string) => AI_REQUEST_KEY.test(key);

/**
 * A key built from something the ledger would refuse as it is: an agent's run key has "@", "." and up to 120 characters of an event id
 * (lib/agents/model.ts). The same raw value always gives the same key, so a run is still reserved only once.
 */
export function aiRequestKey(prefix: string, raw: string) {
  return `${prefix}:${createHash("sha256").update(raw).digest("hex").slice(0, 40)}`;
}

/** How many times the same work may be tried with a fresh key after the earlier try failed (an agent's run is retried up to four times). */
export const AI_RETRY_ATTEMPTS = 5;

/** The key of the n:th try of the same work: the first is the key itself. */
export const retryRequestKey = (key: string, attempt: number) => attempt <= 1 ? key : `${key}:a${attempt}`;

/** Whether an earlier run under the key ended without an answer, so the same work may be tried again under a new key. */
export const aiRunMayRetry = (status: string) => status === "FAILED" || status === "CANCELED";

/** Why no new run was made under the key: it is already done, still going, or has failed on every try. */
export function aiRunNotCreatedReason(status: string) {
  if (status === "COMPLETED") return "AI-körningen är redan gjord.";
  if (aiRunMayRetry(status)) return `${AI_NAME} har inte kunnat svara på flera försök. Försök igen senare.`;
  return "AI-körningen pågår redan.";
}

/** The reason when the run could not be started (the ledger refused, or marking it started failed); the cause goes to the log only. */
export const AI_START_FAILED_REASON = `${AI_NAME} kunde inte starta körningen just nu. Försök igen om en stund.`;
