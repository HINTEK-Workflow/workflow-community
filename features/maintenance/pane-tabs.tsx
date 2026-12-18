"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { tabsFitHeading } from "@/features/workflow/heading-tabs-fit";

/**
 * The tab row of a pane beside the sub-menu (Underhåll). Where the pane's heading is one row (a grid, app/globals.css), the tabs
 * stand on that row, between the name and the buttons, like every page's tabs in the white band (2026-12-15: "flytta upp
 * menyraden en våning"): they are drawn into the heading (`.pane-tabs-head`). Narrower, they stand under it (`.pane-tabs`) and stay
 * there from the start (2026-12-14): where the row rests is where it sticks, right under the heading row – as high as that
 * row really is, so the heading's height is measured here.
 * Flikar i rubrikraden (2026-12-16): also where the name and the buttons leave the tabs too little room on the row (an article
 * in Förråd has six buttons, and Mer lay under them), they stand under it. Measured at the things' own widths, with a margin before
 * they move back up, so the row never jumps back and forth (features/workflow/heading-tabs-fit.ts).
 */
export function PaneTabs({ busy = false, className, children }: { /** What was chosen next is on its way: its tabs cannot be pressed yet. */ busy?: boolean; className?: string; children: ReactNode }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [head, setHead] = useState<HTMLElement | null>(null);
  const [inHead, setInHead] = useState(false);
  const placed = useRef(false);
  useLayoutEffect(() => {
    setHead(anchor.current?.closest(".split-pane-content")?.querySelector<HTMLElement>(".page-header") ?? null);
  }, []);
  useLayoutEffect(() => {
    if (!head) return;
    const measure = () => {
      const grid = getComputedStyle(head).display === "grid";
      const next = grid && (!row.current || tabsFitHeading(head, row.current, placed.current, true));
      placed.current = next;
      setInHead(next);
      if (!next) row.current?.style.setProperty("--pane-head-h", `${head.getBoundingClientRect().height}px`);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(head);
    const actions = head.querySelector(":scope > .page-actions");
    if (actions) observer?.observe(actions);
    return () => observer?.disconnect();
  }, [head]);
  // Where the row was just moved, the heading's height is read again (it is lower without the tabs).
  useLayoutEffect(() => {
    if (head && !inHead) row.current?.style.setProperty("--pane-head-h", `${head.getBoundingClientRect().height}px`);
  }, [head, inHead]);
  return <>
    <span ref={anchor} hidden />
    {head && inHead
      ? createPortal(<div ref={row} className={cn("pane-tabs-head", className)} inert={busy}>{children}</div>, head)
      : <div ref={row} className={cn("pane-tabs", className)} inert={busy}>{children}</div>}
  </>;
}
