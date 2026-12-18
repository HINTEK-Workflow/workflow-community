"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/features/kfid/api";
import { useWorkspaceData } from "@/features/kfid/use-workspace-data";
import { appendPage, keepPagedItems, withCursor, type PagedList } from "@/lib/paged-list";

/**
 * Visa fler (2026-12-05, lib/paged-list.ts): the one hook for a long list read a page at a time. The first page goes
 * through the workspace's memory (useWorkspaceData: shown at once on Bakåt, read again meanwhile, the pages Visa fler added
 * kept), `more()` reads the next page and adds the rows not already shown. `url` is the list's address with every choice
 * that decides the answer (filter, search, sort) – a new choice is a new list from its first page; null reads nothing.
 * Display only: the server checks every page as it did the whole list.
 */
export type PagedListState<T, A extends PagedList<T>> = {
  /** The whole latest answer (the list's own extra fields too), undefined until the first page has come. */
  data: A | undefined;
  /** The rows shown so far; null until the first page has come (the view draws its skeleton). */
  items: T[] | null;
  /** The server's count of the whole list, when it gives one. */
  total: number | undefined;
  /** The server has a further page. */
  hasMore: boolean;
  /** The first page is on its way and nothing is shown yet. */
  loading: boolean;
  /** A page is on its way (aria-busy, the button says Hämtar…). */
  busy: boolean;
  /** Visa fler is on its way – not the quiet read of what is kept, so the button does not flicker on every visit. */
  moreBusy: boolean;
  error: string;
  /** Reads the next page and adds it under the rows. */
  more: () => Promise<void>;
  /** Reads the list again from its first page. */
  reload: () => Promise<void>;
  /** Changes what is shown (a row saved or removed in place). */
  mutate: (update: (current: A | undefined) => A) => void;
};

export function usePagedList<T, A extends PagedList<T> = PagedList<T>>(url: string | null, options: {
  /** A row's key (its id when not given), so a row is never shown twice when the list moved between two pages. */
  keyOf?: (item: T) => string;
  /** Keep the rows of the previous choice while the new one is read (a filter or a search). */
  keepPrevious?: boolean;
  /** Wait this long before reading (a search typed letter by letter). */
  delayMs?: number;
  /** How a page is read (default: the shared api() as a read); a list may turn an answer into its own here. */
  fetcher?: (url: string, signal?: AbortSignal) => Promise<A>;
} = {}): PagedListState<T, A> {
  const latest = useRef(options);
  useEffect(() => { latest.current = options; });
  const read = useCallback((target: string, signal?: AbortSignal) => {
    const fetcher = latest.current.fetcher;
    return fetcher ? fetcher(target, signal) : api<A>(target, { cache: "no-store", signal }, { change: false });
  }, []);
  const keyOf = useCallback((item: T) => {
    const own = latest.current.keyOf;
    return own ? own(item) : String((item as { id?: unknown }).id ?? "");
  }, []);
  const merge = useCallback((fresh: A, shown: A) => keepPagedItems<A, T>(fresh, shown, keyOf), [keyOf]);
  const list = useWorkspaceData<A>(url, (signal) => read(url!, signal), { keepPrevious: options.keepPrevious ?? true, delayMs: options.delayMs ?? 0, merge });
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreError, setMoreError] = useState("");
  const next = list.data?.next ?? null;
  const { mutate } = list;
  const more = useCallback(async () => {
    if (!url || !next) return;
    setMoreBusy(true);
    try {
      const page = await read(withCursor(url, next));
      mutate((current) => appendPage<A, T>(current, page, keyOf));
      setMoreError("");
    } catch (cause) {
      setMoreError(cause instanceof Error ? cause.message : "Det gick inte att läsa fler.");
    } finally {
      setMoreBusy(false);
    }
  }, [url, next, read, mutate, keyOf]);
  return {
    data: list.data,
    items: list.data?.items ?? (list.error ? [] : null),
    total: list.data?.total,
    hasMore: Boolean(next),
    loading: list.loading,
    busy: list.fetching || moreBusy,
    moreBusy,
    error: moreError || list.error,
    more,
    reload: list.reload,
    mutate,
  };
}
