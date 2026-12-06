/**
 * Visa fler (2026-09-26, igen 2026-12-05): "hämta inte data i onödan, ska vara snabbt och effektivt" and "när det blir
 * jättemånga rader bör det vara en Visa mer-knapp, detta gäller överallt på Workflow där det finns risk för långa listor".
 *
 * The one shape of a long list between the server and the page: the server reads a page with `take: size + 1` (the extra row
 * only tells that there is more), answers `{ items, next, total? }` and the page asks for the next with `&cursor=<next>`.
 * `next` is the offset of the next page as text – the browser only hands it back. Counts and sums are counted in the database
 * (count/groupBy/aggregate), never by reading the whole list. The browser's side: features/kfid/use-paged-list.ts and the
 * shared ShowMore (features/kfid/ui.tsx). Pure, so the server, the demo and the tests read the same.
 */

/** Rows on one page: 20–25 (the list template); a list may ask for its own size within the bounds. */
export const LIST_PAGE_SIZE = 20;
export const LIST_PAGE_MIN = 5;
export const LIST_PAGE_MAX = 50;
/** No deeper than this is paged with an offset (a list this long is searched or filtered, not scrolled). */
export const LIST_OFFSET_MAX = 100_000;

export type PagedList<T> = {
  items: T[];
  /** The cursor of the next page, null when this was the last. */
  next: string | null;
  /** How many there are in all (counted in the database), when the list says it. */
  total?: number;
};

export type PageRequest = {
  /** Rows before this page. */
  skip: number;
  /** Rows to read: one more than the page, so the extra one tells that there is more. */
  take: number;
  /** Rows on the page. */
  size: number;
};

type Params = { get(name: string): string | null };

/** The page asked for by `&cursor=` (the previous answer's `next`) and, if the list allows it, `&size=`. */
export function pageRequest(params: Params | null | undefined, size: number = LIST_PAGE_SIZE): PageRequest {
  const raw = params?.get("cursor") ?? "";
  const skip = /^\d{1,6}$/.test(raw) ? Math.min(Number(raw), LIST_OFFSET_MAX) : 0;
  const asked = Number(params?.get("size") ?? "");
  const rows = Number.isInteger(asked) && asked >= LIST_PAGE_MIN && asked <= LIST_PAGE_MAX ? asked : Math.min(Math.max(Math.trunc(size), LIST_PAGE_MIN), LIST_PAGE_MAX);
  return { skip, take: rows + 1, size: rows };
}

/** The answer from rows read with `skip` and `take` of the request (one row more than the page). */
export function pageAnswer<T>(rows: readonly T[], page: PageRequest, total?: number): PagedList<T> {
  return {
    items: rows.slice(0, page.size),
    next: rows.length > page.size ? String(page.skip + page.size) : null,
    ...(total === undefined ? {} : { total }),
  };
}

/**
 * A page of a list already held in memory (the demo, a list built from several sources that was read only as deep as the
 * page needs): the same answer as from the database. `total` is the list's length unless told otherwise.
 */
export function pageOf<T>(all: readonly T[], page: PageRequest, total: number | null = all.length): PagedList<T> {
  return pageAnswer(all.slice(page.skip, page.skip + page.take), page, total === null ? undefined : total);
}

/** The address of the next page: the same address with `cursor=` set. */
export function withCursor(url: string, cursor: string): string {
  const [path, query = ""] = url.split("?", 2);
  const params = new URLSearchParams(query);
  params.set("cursor", cursor);
  return `${path}?${params}`;
}

const idOf = (item: unknown) => String((item as { id?: unknown } | null)?.id ?? "");

/** A further page added under what is shown: the rows not already there, and the new page's `next` and `total`. */
export function appendPage<P extends PagedList<T>, T>(current: P | undefined, page: P, keyOf: (item: T) => string = idOf): P {
  if (!current) return page;
  const seen = new Set(current.items.map(keyOf));
  return { ...current, items: [...current.items, ...page.items.filter((item) => !seen.has(keyOf(item)))], next: page.next, ...(page.total === undefined ? {} : { total: page.total }) };
}

/**
 * The first page read again (Bakåt, a change elsewhere): the fresh page, then the rows Visa fler had added that the fresh
 * page does not already hold, so the list keeps its length and the scroll position its row (steg 7, keepLoadedPages).
 */
export function keepPagedItems<P extends PagedList<T>, T>(fresh: P, shown: P, keyOf: (item: T) => string = idOf): P {
  if (shown.items.length <= fresh.items.length || !fresh.next) return fresh;
  const seen = new Set(fresh.items.map(keyOf));
  return { ...fresh, items: [...fresh.items, ...shown.items.slice(fresh.items.length).filter((item) => !seen.has(keyOf(item)))], next: shown.next };
}

/** Whether a further page can be asked for: the server said there is one. */
export const hasMorePages = (list: PagedList<unknown> | null | undefined): boolean => Boolean(list?.next);
