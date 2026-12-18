"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** From this width the calendar keeps its seven columns readable with the list beside it: 68 rem, of which the list takes 18. */
export const CALENDAR_BESIDE_MIN = 1088;

/**
 * Planering's calendar with Att boka (2026-12-14): the list stands beside the calendar when the room allows and folded under it
 * otherwise. The room is the block's own – the menu and a chat panel beside the page count – never the window's. The same two parts in
 * the same order either way, so nothing is read again or forgotten when the room changes.
 */
export function CalendarBeside({ calendar, list }: { calendar: ReactNode; list: ((beside: boolean) => ReactNode) | null }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [beside, setBeside] = useState(false);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setBeside(element.clientWidth >= CALENDAR_BESIDE_MIN);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const split = beside && Boolean(list);
  return <div ref={box} data-testid="planning-calendar-area" data-beside={split || undefined} className={split ? "grid grid-cols-[minmax(0,1fr)_18rem] items-start gap-6" : "space-y-6"}>
    {calendar}
    {list?.(split)}
  </div>;
}
