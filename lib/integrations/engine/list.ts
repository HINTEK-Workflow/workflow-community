import type { ConnectorOperation, ConnectorReturns, PageValue } from "./definition";
import { answerRowCount, answerValue, projectAnswer, type ProjectedAnswer } from "./register";
import type { RunResult } from "./run";

/**
 * Listor i sidor (Integrationsmotorn Del 2, 2026-12-20): reading a whole list from another system that hands it out a page
 * at a time. The definition says how the next page is asked for in one of three fixed forms (`returns.paging`: a page number, an
 * offset or a cursor); this reader follows it, and nothing in a definition can loop, branch or compute on its own.
 *
 * Bounded: at most LIST_LIMITS.pages calls and LIST_LIMITS.rows rows for one reading. When a limit stops the reading before the
 * other system's list ended, `complete` is false, so the caller never takes a part for the whole.
 *
 * Pure but for the call it is handed: the one who calls decides which company, which connection and how it is logged (./store.ts).
 */
export const LIST_LIMITS = { pages: 20, rows: 2_000 } as const;

type Paging = NonNullable<ConnectorReturns["paging"]>;

/** The first page's value; a cursor list is first asked without one. */
export function firstPage(paging: Paging | undefined): PageValue | undefined {
  if (!paging || paging.type === "cursor") return undefined;
  return { param: paging.param, in: paging.in, value: paging.type === "page" ? paging.start : 0 };
}

/** The next page's value, or null when the list has ended. `count`: the rows the page just read had. */
export function nextPage(paging: Paging, current: PageValue | undefined, json: unknown, count: number): PageValue | null {
  if (count === 0) return null;
  if (paging.type === "page") return { param: paging.param, in: paging.in, value: Number(current?.value ?? paging.start) + 1 };
  if (paging.type === "offset") return count < paging.size ? null : { param: paging.param, in: paging.in, value: Number(current?.value ?? 0) + paging.size };
  const cursor = answerValue(json, paging.next);
  if ((typeof cursor !== "string" && typeof cursor !== "number") || cursor === "" || String(cursor).length > 500 || /[\u0000-\u001f\u007f]/.test(String(cursor))) return null;
  // A cursor that does not move would ask for the same page for ever.
  return current && String(current.value) === String(cursor) ? null : { param: paging.param, in: paging.in, value: cursor };
}

export type ListReading = {
  ok: boolean;
  /** The last call's status and the engine's own line about it (why a page failed). Never the answer itself: only the declared fields below. */
  status: number | null;
  message: string;
  answer: ProjectedAnswer;
  pages: number;
  /** False when a limit or a failed page stopped the reading before the list ended. */
  complete: boolean;
};

/** Reads a list page by page through `call`. A call without paging in its definition is read once. */
export async function readList(op: ConnectorOperation & { returns: ConnectorReturns }, call: (page: PageValue | undefined) => Promise<RunResult>): Promise<ListReading> {
  const returns = op.returns;
  const paging = returns.kind === "list" ? returns.paging : undefined;
  const columns = returns.fields.map((item) => ({ path: item.path, label: item.label, type: item.type }));
  const rows: ProjectedAnswer["rows"] = [];
  let page = firstPage(paging);
  let pages = 0;
  let dropped = 0;
  for (;;) {
    const result = await call(page);
    pages += 1;
    const last = { status: result.status, message: result.message };
    if (!result.ok) return { ok: false, ...last, answer: { kind: returns.kind, columns, rows, more: dropped }, pages, complete: false };
    const got = projectAnswer(returns, result.json, LIST_LIMITS.rows - rows.length);
    rows.push(...got.rows);
    dropped += got.more;
    const next = paging ? nextPage(paging, page, result.json, answerRowCount(returns, result.json)) : null;
    if (!next) return { ok: true, ...last, answer: { kind: returns.kind, columns, rows, more: dropped }, pages, complete: dropped === 0 };
    if (rows.length >= LIST_LIMITS.rows || pages >= LIST_LIMITS.pages) return { ok: true, ...last, answer: { kind: returns.kind, columns, rows, more: dropped }, pages, complete: false };
    page = next;
  }
}
