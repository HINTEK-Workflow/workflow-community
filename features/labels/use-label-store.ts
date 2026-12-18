"use client";

import { useCallback, useSyncExternalStore } from "react";
import { LABEL_STORE_KEY, emptyStore, parseStore, serializeStore, type LabelStore } from "@/lib/labels/settings";

/**
 * QR-etiketter (2026-12-10): the label settings, profiles and own formats on this device, under one key in the browser's
 * store (lib/labels/settings.ts). Read as an external store, so the server's frame draws the defaults and every open label
 * page follows a change; storage blocked (a private window) only means nothing is remembered.
 */

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cached: LabelStore = emptyStore();
const serverStore = emptyStore();

function read(): LabelStore {
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(LABEL_STORE_KEY); } catch { raw = null; }
  if (raw !== cachedRaw) { cachedRaw = raw; cached = parseStore(raw); }
  return cached;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => { if (event.key === LABEL_STORE_KEY) listener(); };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(listener); window.removeEventListener("storage", onStorage); };
}

export function writeLabelStore(next: LabelStore) {
  const raw = serializeStore(next);
  try { window.localStorage.setItem(LABEL_STORE_KEY, raw); cachedRaw = raw; cached = next; } catch { cachedRaw = undefined; cached = next; }
  for (const listener of listeners) listener();
}

export function useLabelStore(): [LabelStore, (change: (store: LabelStore) => LabelStore) => void] {
  const store = useSyncExternalStore(subscribe, read, () => serverStore);
  const update = useCallback((change: (store: LabelStore) => LabelStore) => writeLabelStore(change(read())), []);
  return [store, update];
}
