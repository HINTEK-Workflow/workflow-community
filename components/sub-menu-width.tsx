"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { MAIN_MENU_WIDTH, MENU_WIDTH, clampMainMenuWidth, clampMenuWidth, foldsAt, grownMenuWidth, parseMenuWidth } from "@/lib/workflow/sub-menu-width";

/**
 * Undermenyns bredd (2026-12-14: "jag kan inte själv bestämma bredden, låt även bredden anpassa sig efter texten"): the sub-menu
 * is as wide as its names need, up to a limit; a longer name ends in … (the whole name is the row's title). The person can drag
 * the edge to a width of their own, kept on this device; a double click on the edge gives it back to the text. The width by itself
 * only grows while the menu is open on a page, so folding a branch together never moves the page back and forth.
 */
const storageKey = (key: string) => `hintek.menu-width.v1.${key}`;
const readOwn = (key: string) => { try { return parseMenuWidth(window.localStorage.getItem(storageKey(key))); } catch { return null; } };
/** The width the text got last time, so the next page with the same menu is drawn right at once. */
const grown = new Map<string, number>();

export function useSubMenuWidth(key: string) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [own, setOwn] = useState<number | null>(null);
  const [auto, setAuto] = useState(() => grown.get(key) ?? MENU_WIDTH.start);
  useLayoutEffect(() => { const remembered = readOwn(key); if (remembered !== null) queueMicrotask(() => setOwn(remembered)); }, [key]);
  useEffect(() => {
    if (!element || own !== null) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      // Narrowed for a list's pane (components/list-split.tsx) the text is cut on purpose: the menu does not grow from it.
      if (!element.getClientRects().length || document.documentElement.dataset.splitSqueeze !== undefined) return;
      let missing = 0;
      for (const text of element.querySelectorAll<HTMLElement>(".place-name, .place-meta, [data-menu-text]")) missing = Math.max(missing, text.scrollWidth - text.clientWidth);
      setAuto((current) => { const next = grownMenuWidth(current, missing, window.innerWidth); grown.set(key, next); return next; });
    };
    const later = () => { if (!frame) frame = window.requestAnimationFrame(measure); };
    later();
    const observer = new MutationObserver(later);
    observer.observe(element, { childList: true, subtree: true, characterData: true });
    void document.fonts?.ready.then(later);
    return () => { observer.disconnect(); if (frame) window.cancelAnimationFrame(frame); };
  }, [element, key, own, auto]);
  const width = own ?? auto;
  const choose = useCallback((next: number | null, keep = true) => {
    const value = next === null ? null : clampMenuWidth(next, window.innerWidth);
    setOwn(value);
    if (!keep) return;
    try { if (value === null) window.localStorage.removeItem(storageKey(key)); else window.localStorage.setItem(storageKey(key), String(value)); } catch { /* not kept: the width still holds on this page */ }
  }, [key]);
  return { column: setElement, width, choose };
}

/** The main menu's own width (components/menu-fold.tsx), kept on this device; null is the standard 16 rem. */
export function useMainMenuWidth() {
  const [own, setOwn] = useState<number | null>(null);
  useLayoutEffect(() => {
    let remembered: number | null = null;
    try { remembered = parseMenuWidth(window.localStorage.getItem(storageKey("main")), MAIN_MENU_WIDTH); } catch { /* no choice kept */ }
    if (remembered !== null) queueMicrotask(() => setOwn(remembered));
  }, []);
  const choose = useCallback((next: number | null, keep = true) => {
    const value = next === null ? null : clampMainMenuWidth(next, window.innerWidth);
    setOwn(value);
    if (!keep) return;
    try { if (value === null) window.localStorage.removeItem(storageKey("main")); else window.localStorage.setItem(storageKey("main"), String(value)); } catch { /* not kept */ }
  }, []);
  return { own, choose };
}

/**
 * The edge between a menu and the page: drag it, or use the arrow keys; a double click or Home lets the text decide again. Let go
 * narrower than FOLD_AT, the menu folds to its rail (`onFold`); from the rail, dragged out past it, it opens (`onUnfold`) and
 * follows the pointer (2026-12-15: "minimera och expandera större omgång").
 */
export function SubMenuWidthHandle({ width, choose, label, limits = MENU_WIDTH, folded = false, railWidth = 56, onFold, onUnfold, className = "sub-menu-width", testId = "sub-menu-width" }: {
  width: number; choose: (next: number | null, keep?: boolean) => void; label: string;
  limits?: { min: number; max: number }; folded?: boolean; railWidth?: number; onFold?: () => void; onUnfold?: () => void; className?: string; testId?: string;
}) {
  const drag = useRef<{ x: number; width: number; now: number; folded: boolean; opened: boolean } | null>(null);
  return <div role="separator" aria-orientation="vertical" aria-label={label} aria-valuenow={folded ? railWidth : width} aria-valuemin={onFold ? railWidth : limits.min} aria-valuemax={limits.max} tabIndex={0}
    title={folded ? "Dra för att visa menyn igen." : "Dra för att ändra bredden, eller hela vägen in för att fälla in. Dubbelklicka för att anpassa den efter texten."} className={className} data-testid={testId} data-folded={folded || undefined}
    onPointerDown={(event) => { if (event.button !== 0) return; event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); const from = folded ? railWidth : width; drag.current = { x: event.clientX, width: from, now: from, folded, opened: false }; }}
    onPointerMove={(event) => {
      const start = drag.current; if (!start || event.clientX === start.x) return;
      start.now = start.width + event.clientX - start.x;
      if (start.folded && !start.opened) { if (foldsAt(start.now) || !onUnfold) return; start.opened = true; onUnfold(); }
      choose(start.now, false);
    }}
    onPointerUp={() => {
      const start = drag.current; drag.current = null;
      if (!start || start.now === start.width) return;
      if (start.folded && !start.opened) return;
      if (!start.folded && onFold && foldsAt(start.now)) { choose(null); onFold(); return; }
      choose(start.now);
    }}
    onPointerCancel={() => { drag.current = null; }}
    onDoubleClick={() => { if (folded) onUnfold?.(); else choose(null); }}
    onKeyDown={(event) => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        if (folded) { if (event.key === "ArrowRight") onUnfold?.(); return; }
        if (event.key === "ArrowLeft" && onFold && width <= limits.min) { choose(null); onFold(); return; }
        choose(width + (event.key === "ArrowRight" ? 16 : -16));
      }
      else if (event.key === "Home") { event.preventDefault(); if (folded) onUnfold?.(); else choose(null); }
    }} />;
}
