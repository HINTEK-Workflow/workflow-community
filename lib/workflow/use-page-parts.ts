"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { confirmLeave, hasLeaveGuards } from "./leave-guard";

/**
 * A page in parts with an address each, under the shared tab row (InPageTabs; the open project and Lön och export, 2026-12-14).
 * The address decides which part is open, so back, forward, a reload and a copied link work. A part that has been opened stays
 * mounted and is only hidden, so what is read and what is typed in it are still there when the person comes back.
 *
 * Changing part is a way out like any other (Spara-regeln): with unsaved changes the same question is asked, and after Kasta the
 * parts are drawn anew (`round`, the key of what holds them), so nothing that was thrown away comes back.
 *
 * The tab that was pressed stays where it is on the screen: a shorter part keeps the height the window needs (`panel`).
 */
export function usePageParts<K extends string>({ current, hrefOf, always = [] }: { current: K; hrefOf: (part: K) => string; /** Parts that are drawn from the start, also when another is open. */ always?: readonly K[] }) {
  const router = useRouter();
  const panel = useRef<HTMLDivElement | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<K>>(() => new Set([...always, current]));
  if (!opened.has(current)) setOpened(new Set([...opened, current]));
  const [round, setRound] = useState(0);
  const select = useCallback(async (next: K) => {
    if (next === current) return true;
    const asked = hasLeaveGuards();
    if (!(await confirmLeave())) return false;
    if (asked) setRound((value) => value + 1);
    const element = panel.current;
    if (element) element.style.minHeight = window.scrollY > 0 ? `${Math.max(0, Math.ceil(window.innerHeight - element.getBoundingClientRect().top))}px` : "";
    router.push(hrefOf(next), { scroll: false });
    return true;
  }, [current, hrefOf, router]);
  return { panel, round, select, isOpened: (part: K) => part === current || opened.has(part) };
}
