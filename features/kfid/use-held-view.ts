"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { hasLeaveGuards } from "@/lib/workflow/leave-guard";
import { createReadIntent, loadViewReads, viewReadsReady, type AnyViewRead, type ViewRead } from "@/lib/workflow/view-reads";
import { useWorkspaceData, useWorkspaceDataScope, type WorkspaceData } from "./use-workspace-data";

/**
 * Innehållet ligger kvar tills det nya är klart (2026-12-14: "bara det som behöver laddas in"): the choice in the address or in
 * a tab row is `key`; what is drawn is `shown`, the latest choice whose reads (`reads`) are all in the workspace's memory. Something
 * already opened is therefore shown in the same frame as the press, and its own reads refresh it quietly. Something new leaves what
 * one looks at where it is until everything has come, and is then put in its place in one go.
 *
 * The page draws the heading, the buttons and the content from `shown`, so they always belong together, and makes them `inert` while
 * `waiting`: nothing can be changed on what one is leaving. `slow` (after SLOW_AFTER_MS) is for a small sign that does not move
 * anything. Only the latest choice counts; the reads of one that was passed by are ended.
 */
export const SLOW_AFTER_MS = 300;

export type HeldView = { shown: string; value: string; waiting: boolean; slow: boolean };

export function useHeldView({ key, group = "", value = "", reads, hold = true }: {
  key: string;
  /** Only choices in the same group wait for each other (a tab of one machine never stays under another machine's name). */
  group?: string;
  /** What else in the address belongs to the choice (the tab it opens on): follows along while the choice is the same. */
  value?: string;
  /** What the choice reads; used only when the key is new. */
  reads: readonly AnyViewRead[];
  /** False: the new choice is drawn at once (a step back to a list on a phone). */
  hold?: boolean;
}): HeldView {
  const scope = useWorkspaceDataScope();
  const [held, setHeld] = useState({ key, group, value });
  const [slowKey, setSlowKey] = useState<string | null>(null);
  let shown = held;
  if (held.key === key ? held.value !== value || held.group !== group
    // An editor one leaves is never held: its changes are thrown away or saved, and it must not be asked about again.
    : !hold || held.group !== group || hasLeaveGuards() || viewReadsReady(scope, reads)) {
    shown = { key, group, value };
    setHeld(shown);
  }
  const waiting = shown.key !== key;
  const latest = useRef({ reads, group, value });
  useEffect(() => { latest.current = { reads, group, value }; });
  useEffect(() => {
    if (!waiting) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => setSlowKey(key), SLOW_AFTER_MS);
    void loadViewReads(scope, latest.current.reads, abort.signal).then(() => {
      if (!abort.signal.aborted) setHeld({ key, group: latest.current.group, value: latest.current.value });
    });
    return () => { window.clearTimeout(timer); abort.abort(); setSlowKey(null); };
  }, [waiting, key, scope]);
  return { shown: shown.key, value: shown.value, waiting, slow: waiting && slowKey === key };
}

/** A read with a name (ViewRead) as a view's own: the kept answer in the first frame, refreshed quietly. */
export function useViewRead<T>(item: ViewRead<T> | null, options?: Parameters<typeof useWorkspaceData<T>>[2]): WorkspaceData<T> {
  return useWorkspaceData<T>(item?.key ?? null, (signal) => item!.read(signal), { dropGone: true, ...options });
}

/** Reads a row's view while the pointer rests on it or the focus stands there (createReadIntent); ended when the page is left. */
export function useReadIntent(readsOf: (key: string) => readonly AnyViewRead[]): (key: string | null) => void {
  const scope = useWorkspaceDataScope();
  const latest = useRef({ scope, readsOf });
  useEffect(() => { latest.current = { scope, readsOf }; });
  const intent = useRef<ReturnType<typeof createReadIntent> | null>(null);
  useEffect(() => () => { intent.current?.stop(); intent.current = null; }, []);
  return useCallback((key: string | null) => {
    intent.current ??= createReadIntent(() => latest.current.scope);
    intent.current.point(key, () => latest.current.readsOf(key!));
  }, []);
}
