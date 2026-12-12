"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { splitAddress, splitOpenFromAddress } from "@/lib/workflow/app-feel";
import { WORK_SPLIT_MIN_WIDTH, workOrderIdOf, workSplitPaneWidth } from "@/lib/workflow/work-split";
import type { WorkBoardControl } from "./work-board";
import type { WorkListItem } from "./work-list";
import { WorkOrderPane } from "./work-order-pane";
import { splitRowsFor, WorkSplitProvider } from "./work-split-context";

const GAP = 16;
const LIST = "work_orders";

/**
 * Arbetsordern bredvid listan (beslut 2026-12-11): where the list has room (WORK_SPLIT_MIN_WIDTH), a press on an order – a
 * row, a card, a card on the board or a bar on the time line – shows it in a pane to the right instead of leaving the list.
 * The list is the same component as before the press, so its filters, search, view and loaded pages stay, and the pressed row
 * keeps its place on the screen. While the pane is open the list and the pane each scroll inside themselves (the thin line)
 * and together fill the window, so the window itself has nothing to scroll. The open order is kept in the list's address the
 * way the tablet's app view keeps it (`oppnat`, lib/workflow/app-feel.ts; replaced, never a new history entry), so a reload or
 * a copied link shows the same order beside the list. On a narrower screen, with Ctrl/Shift/middle button, and for every
 * other link, the link is followed as before; the order's own address opens its page as always.
 */
export function WorkOrderSplit({ enabled, items, control, refreshKey, children }: {
  /** Arbetsordrar on a computer or tablet, Cloud and the demo; otherwise the children are drawn as they are. */
  enabled: boolean;
  items: readonly WorkListItem[] | null;
  control?: WorkBoardControl;
  /** Changes when an order's status was changed, so the pane reads its order again. */
  refreshKey: number;
  children: ReactNode;
}) {
  const params = useSearchParams();
  const fromAddress = enabled ? splitOpenFromAddress(LIST, new URLSearchParams(params.toString())) : null;
  // undefined: nothing chosen on this visit yet, so the address decides.
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const wanted = chosen === undefined ? fromAddress : chosen;
  const root = useRef<HTMLDivElement | null>(null);
  const listPane = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element || !enabled) return;
    setRoom(element.clientWidth);
    const observer = new ResizeObserver(() => setRoom(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled]);
  const wide = enabled && room >= WORK_SPLIT_MIN_WIDTH;
  const openHref = wide && wanted && workOrderIdOf(wanted) ? wanted : null;
  const openId = workOrderIdOf(openHref);
  const open = openId !== null;
  // The list's column is narrower than the window says, so its rows take the layout of a narrower window (rowClasses).
  const rows = open ? splitRowsFor(room - workSplitPaneWidth(room) - GAP) : "wide";
  const [focusKey, setFocusKey] = useState(0);
  // The row that must not move when the layout changes: its key and where it stood on the screen.
  const anchor = useRef<{ key: string; top: number } | null>(null);
  const lastLink = useRef<HTMLElement | null>(null);
  const keep = (element: Element | null | undefined) => {
    const row = element?.closest<HTMLElement>("[data-work-key]");
    anchor.current = row ? { key: row.dataset.workKey ?? "", top: row.getBoundingClientRect().top } : null;
  };
  const anchored = () => {
    const key = anchor.current?.key;
    return key ? [...(listPane.current?.querySelectorAll<HTMLElement>("[data-work-key]") ?? [])].find((row) => row.dataset.workKey === key) ?? null : null;
  };
  const show = useCallback((href: string | null) => {
    setChosen(href);
    // The entry's own state goes along (the step back, the list's kept filters) – without the router's own mark, so the router
    // takes the new address as the page's (with the mark it reads the call as its own, and its next update puts the old address back).
    const kept = { ...((window.history.state ?? {}) as Record<string, unknown>) };
    delete kept.__NA;
    delete kept._N;
    window.history.replaceState(kept, "", splitAddress(window.location.pathname, window.location.search, href));
  }, []);
  const close = useCallback(() => {
    // The open order's row keeps its place; without it in the list, the first row in sight.
    const pane = listPane.current;
    const rows = [...(pane?.querySelectorAll<HTMLElement>("[data-work-key]") ?? [])];
    const top = pane?.getBoundingClientRect().top ?? 0;
    keep(rows.find((row) => row.hasAttribute("data-open-beside")) ?? rows.find((row) => row.getBoundingClientRect().bottom > top));
    show(null);
    lastLink.current?.focus({ preventScroll: true });
  }, [show]);
  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (!wide || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (!link || (link.target && link.target !== "_self")) return;
    const href = link.getAttribute("href");
    if (!workOrderIdOf(href)) return;
    // The list stays; Next's own link never hears of the press.
    event.preventDefault();
    lastLink.current = link;
    if (!open) keep(link);
    // event.detail is 0 for a press made with the keyboard (Enter on the link).
    if (event.detail === 0) setFocusKey((value) => value + 1);
    show(href);
  };
  // The two columns fill the window from the list's top to the foot of the page, measured: what stands above (the top bar, a
  // notice) and below (the page's own margin) is the page's, so the window gets nothing to scroll.
  const fit = useCallback(() => {
    const element = root.current;
    if (!element) return;
    element.style.setProperty("--work-split-h", "200vh");
    const rect = element.getBoundingClientRect();
    const top = rect.top + window.scrollY;
    const below = Math.max(0, document.documentElement.scrollHeight - (top + rect.height));
    element.style.setProperty("--work-split-h", `${Math.max(320, Math.floor(window.innerHeight - top - below) - 1)}px`);
  }, []);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    if (!open) {
      element.style.removeProperty("--work-split-h");
      // Closed: the page scrolls as a whole again; the kept row is put back where it stood.
      const row = anchored();
      if (row && anchor.current) window.scrollBy(0, row.getBoundingClientRect().top - anchor.current.top);
      anchor.current = null;
      return;
    }
    window.scrollTo(0, 0);
    fit();
    const row = anchored();
    if (row && anchor.current && listPane.current) listPane.current.scrollTop += row.getBoundingClientRect().top - anchor.current.top;
    anchor.current = null;
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open, fit]);
  const state = useMemo(() => ({ openHref, rows }), [openHref, rows]);
  if (!enabled) return <>{children}</>;
  const item = openHref ? items?.find((candidate) => candidate.href === openHref) ?? null : null;
  return <div ref={root} className="work-split" data-open={open || undefined} data-rows={rows} data-testid="work-order-split">
    <div ref={listPane} className="work-split-list work-scroll-line" data-work-split-list="" onClickCapture={onClickCapture}>
      <WorkSplitProvider value={state}>{children}</WorkSplitProvider>
    </div>
    {open && openHref ? <WorkOrderPane id={openId} href={openHref} item={item} control={control} refreshKey={refreshKey} focusKey={focusKey} onClose={close} /> : null}
  </div>;
}
