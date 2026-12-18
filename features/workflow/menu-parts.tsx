"use client";

import { createContext, useContext, useLayoutEffect, useRef } from "react";

/**
 * En sidas delar i undermenyn (2026-12-15: "alla sidor behandlas lika så det inte finns list meny utan allt ligger i
 * undermenyer i submenyn"): a page under Mer or Installation whose parts were a row of tabs (AI-kostnad, Kalkylator,
 * Kontakter, Beteendeanalys) hands them to the sub-menu, which shows them under the open page. The page's own row stays as the
 * way between the parts only where the sub-menu's list is not in sight – folded, or on a narrow screen (`.menu-mirrored`).
 */
export type MenuParts = { label: string; items: readonly { key: string; label: string; testId?: string }[]; current: string; select: (key: string) => void };
export const MenuPartsContext = createContext<((parts: MenuParts | null) => void) | null>(null);

/** Hands `parts` to the sub-menu while the page is drawn; returns whether a sub-menu took them. */
export function useMenuParts(parts: Omit<MenuParts, "select"> | null, select: (key: string) => void): boolean {
  const publish = useContext(MenuPartsContext);
  const chosen = useRef(select);
  useLayoutEffect(() => { chosen.current = select; });
  const key = parts ? JSON.stringify(parts) : "";
  useLayoutEffect(() => {
    if (!publish || !key) return;
    publish({ ...(JSON.parse(key) as Omit<MenuParts, "select">), select: (next) => chosen.current(next) });
    return () => publish(null);
  }, [publish, key]);
  return Boolean(publish && parts);
}

/** The class of a tab row whose parts the sub-menu also shows: hidden while the sub-menu's list is in sight (app/globals.css). */
export const MENU_MIRRORED = "menu-mirrored";
