import { createHash } from "node:crypto";

/**
 * Fryst protokoll (#83 B6, 2026-12-19): how long the frozen PDF of a completed protocol is kept, and its hash. The time follows
 * the ten years a product liability claim can be made in (SFS 2026:1969); the database refuses removal before it.
 */
export const FROZEN_REPORT_YEARS = 10;

export const sha256Hex = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** The day the frozen document may be removed: the completion plus FROZEN_REPORT_YEARS. */
export function frozenKeepUntil(completedAt: Date) {
  const until = new Date(completedAt);
  until.setUTCFullYear(until.getUTCFullYear() + FROZEN_REPORT_YEARS);
  return until;
}
