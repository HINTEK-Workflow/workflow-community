"use client";

import { useRef } from "react";
import { api } from "@/features/kfid/api";
import { IDEMPOTENCY_TEXT } from "@/lib/security/idempotency-text";

/**
 * Ett nytt dokument sparas en gång (granskningen 2026-12-23): when the answer to a create is lost, nobody knows whether the document was
 * made, and sending the changed draft as a new create made a second one with its own number. The first request is therefore kept with its
 * Idempotency-Key and sent again before anything else: the server answers with the document it made, or makes it now.
 * `repeated` tells that the saved content is the earlier one, so the caller saves what has been typed since.
 */
export type PendingCreate = { url: string; body: string; key: string };

/** Whether the server may have made the document although the request failed: no answer, a server error, or still at work on it. */
export function createMayHaveHappened(error: unknown) {
  const status = (error as { status?: number } | null)?.status ?? 0;
  return status === 0 || status >= 500 || (status === 409 && (error as Error).message === IDEMPOTENCY_TEXT.busy);
}

export async function createOnce<T>(slot: { current: PendingCreate | null }, url: string, body: unknown, send: (url: string, init: RequestInit) => Promise<T>): Promise<{ answer: T; repeated: boolean }> {
  const wanted = JSON.stringify(body);
  const pending = slot.current ??= { url, body: wanted, key: crypto.randomUUID() };
  try {
    const answer = await send(pending.url, { method: "POST", body: pending.body, headers: { "Idempotency-Key": pending.key } });
    slot.current = null;
    return { answer, repeated: pending.body !== wanted };
  } catch (error) {
    // Refused: nothing was made, and the next try is a new request with what is written then.
    if (!createMayHaveHappened(error)) slot.current = null;
    throw error;
  }
}

export function useCreateOnce() {
  const slot = useRef<PendingCreate | null>(null);
  return <T,>(url: string, body: unknown) => createOnce<T>(slot, url, body, (address, init) => api<T>(address, init));
}
