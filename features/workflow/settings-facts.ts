"use client";

import { useSyncExternalStore } from "react";
import type { SettingsFacts } from "@/lib/workflow/settings-structure";

/**
 * Det som inställningskorten redan har läst (beslut 2026-12-11, Inställningar som lista): a settings card that has read
 * something the list's status line can use – two-step verification on or off, SMS on or off, the number of users – says so
 * here, and the list shows it. Never a request of its own: an area nobody has opened yet shows what it is for instead. Kept in
 * memory for the visit and forgotten when the company changes.
 */
let scope = "";
let facts: SettingsFacts = {};
const EMPTY: SettingsFacts = {};
const listeners = new Set<() => void>();
const tell = () => { for (const listener of listeners) listener(); };

export function reportSettingsFacts(patch: SettingsFacts) {
  const keys = Object.keys(patch) as (keyof SettingsFacts)[];
  if (keys.every((key) => JSON.stringify(facts[key]) === JSON.stringify(patch[key]))) return;
  facts = { ...facts, ...patch };
  tell();
}

/** The facts belong to one company and person: another one starts empty. */
export function settingsFactsScope(next: string) {
  if (next === scope) return;
  scope = next;
  facts = {};
  tell();
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useSettingsFacts = () => useSyncExternalStore(subscribe, () => facts, () => EMPTY);
