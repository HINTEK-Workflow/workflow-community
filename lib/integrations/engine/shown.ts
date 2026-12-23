import { AsyncLocalStorage } from "node:async_hooks";
import type { ValueType } from "./definition";

/**
 * What a connection's tools show THE PERSON, beside what they answer the model (2026-12-19: the two permissions). An answer
 * from another system is shown to the person in the chat whether or not its content may be sent to the AI provider; the model gets
 * the content only with the company's second permission (./register-server.ts decides, in one place). The chat opens a collection
 * around its answer and hands what was collected to the page with the answer. Nothing here is stored: an answer from a connection is
 * fetched from its source when it is needed and never copied into a conversation, a memory or a log.
 *
 * Outside a chat answer (a run in the background) there is no collection, and so no way to show the person anything: a read whose
 * content may not go to the model is then refused before the call is made.
 */
export type ShownAnswer = {
  kind: "answer";
  /** The connection's and the call's names, as the company sees them. */
  connector: string;
  title: string;
  columns: { path: string; label: string; type: ValueType }[];
  rows: Record<string, string | number | boolean>[];
  more: number;
  /** Whether the content also went to the AI provider (the company's second permission). */
  shared: boolean;
};
/** A try of a connection's Kontrollera: the status line and where a person goes on. */
export type ShownTest = { kind: "test"; key: string; name: string; tried: boolean; ok: boolean; message: string; href: string };
export type Shown = ShownAnswer | ShownTest;

/** What one answer may show at most; more than this is dropped, never queued. */
export const SHOWN_MAX = 6;

const storage = new AsyncLocalStorage<Shown[]>();

/** Runs the work with a collection open and returns what the tools showed the person along with the work's own result. */
export async function collectShown<T>(work: () => Promise<T>): Promise<{ result: T; shown: Shown[] }> {
  const shown: Shown[] = [];
  const result = await storage.run(shown, work);
  return { result, shown };
}

/**
 * A collection that stays open over several pieces of work: the chat opens one for its answer and runs each tool call inside it,
 * then hands `shown` to the page with the answer.
 */
export function openShown(): { shown: Shown[]; run<T>(work: () => Promise<T>): Promise<T> } {
  const shown: Shown[] = [];
  return { shown, run: (work) => storage.run(shown, work) };
}

/** Whether something can be shown to the person right now (a chat answer is being written). */
export const canShow = () => Boolean(storage.getStore());

/** Shows something to the person with the answer. False when nothing can be shown here or the answer is full. */
export function showToPerson(item: Shown): boolean {
  const shown = storage.getStore();
  if (!shown || shown.length >= SHOWN_MAX) return false;
  shown.push(item);
  return true;
}
