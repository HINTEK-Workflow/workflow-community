"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ListPreviewProvider, useListPreviewChoice } from "@/components/list-preview";
import { clearPanes, openPanes } from "@/components/page-shell";
import { splitAddress, splitDetailHref, splitOpenFromAddress } from "@/lib/workflow/app-feel";
import { splitRowsFor, WORK_SPLIT_MIN_WIDTH, workSplitPaneWidth } from "@/lib/workflow/work-split";
import { ListSplitProvider } from "./list-split-context";
import { EmptyPreviewPane } from "./list-preview-pane";
import "./list-split.css";

// The list column's own margins beside the pane: the page's on the left and the room before the pane's line.
const GAP = 48;
/** Room under a short list, so its pressed row can keep its place when the lines above it take more height in the narrower column. */
const SPARE = "--work-split-spare";
const SIZES = ["--work-split-h", "--work-split-left", "--work-split-right", "--work-split-down"] as const;

/** What the frame hands the pane: the address that is open, the number that changes when it was opened with the keyboard, and the way out. */
export type ListSplitPane = { href: string; focusKey: number; onClose: () => void };

function PaneSlot({ draw, ...open }: ListSplitPane & { draw: (open: ListSplitPane) => ReactNode }) { return <>{draw(open)}</>; }

/**
 * Lista med förhandsvisning (beslut 2026-12-11 for Arbetsordrar, every list since 2026-12-13): where the list has room
 * (WORK_SPLIT_MIN_WIDTH), a press on one of its things – a row, a card, a card on the board or a bar on the time line – shows it in a
 * pane to the right instead of leaving the list. Which addresses are the list's own is lib/workflow/app-feel.ts's (splitDetailHref).
 * The list is the same component as before the press, so its filters, search, view and loaded pages stay, and the pressed row
 * keeps its place on the screen. While the pane is open the list and the pane each scroll inside themselves (the thin line)
 * and together fill the window, so the window itself has nothing to scroll. The open thing is kept in the list's address the
 * way the tablet's app view keeps it (`oppnat`, lib/workflow/app-feel.ts; replaced, never a new history entry), so a reload or
 * a copied link shows the same thing beside the list. On a narrower screen, with Ctrl/Shift/middle button, and for every
 * other link, the link is followed as before; the thing's own address opens its page as always.
 */
export function ListSplit({ list, enabled = true, listAway = false, personId, accepts, pane, children, testId = "list-split" }: {
  /** The list's view, as in its address (`?view=quotes`). */
  list: string;
  /** A computer or a tablet, Cloud and the demo; otherwise the children are drawn as they are. */
  enabled?: boolean;
  /**
   * The list is not on the screen now – another part of its settings page is (Användare › Administrationshistorik, 2026-12-16): no
   * pane and no Förhandsvisning beside the other part, without drawing the page anew (what is typed in its parts stays).
   */
  listAway?: boolean;
  /** Whose choice between the list and the list with preview this is. */
  personId: string;
  /** A narrower choice among the list's addresses (Arbetsordrar opens work orders only). */
  accepts?: (href: string) => boolean;
  /** Draws the pane: a ListPreviewPane with what is open. */
  pane: (open: ListSplitPane) => ReactNode;
  children: ReactNode;
  testId?: string;
}) {
  const opens = (href: string | null | undefined) => { const own = splitDetailHref(list, href); return own && (!accepts || accepts(own)) ? own : null; };
  const params = useSearchParams();
  const fromAddress = enabled ? splitOpenFromAddress(list, new URLSearchParams(params.toString())) : null;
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
  const wide = enabled && !listAway && room >= WORK_SPLIT_MIN_WIDTH;
  // Lista or Lista med förhandsvisning (2026-12-13): turned off, a press opens the order's page as on a narrow screen.
  const [preview, setPreview] = useListPreviewChoice(list, personId);
  const openHref = wide && preview ? opens(wanted) : null;
  const open = openHref !== null;
  // Förhandsvisning on and nothing chosen: the pane stands with one sentence (2026-12-15), the list already beside it.
  const waiting = wide && preview && !open;
  const shown = open || waiting;
  // The list's column is narrower than the window says, so its rows take the layout of a narrower window (rowClasses).
  const rows = shown ? splitRowsFor(room - workSplitPaneWidth(room) - GAP) : "wide";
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
    if (!wide || !preview || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (!link || (link.target && link.target !== "_self")) return;
    const href = link.getAttribute("href");
    if (!opens(href)) return;
    // The list stays; Next's own link never hears of the press.
    event.preventDefault();
    lastLink.current = link;
    if (!open) keep(link);
    // event.detail is 0 for a press made with the keyboard (Enter on the link).
    if (event.detail === 0) setFocusKey((value) => value + 1);
    show(href);
  };
  // The two columns fill the page, measured: from the top bar to the window's foot, from the menu to the window's right edge. The
  // page's own margins are counted off, and what stands above (a notice) keeps its room, so the window gets nothing to scroll.
  const fit = useCallback(() => {
    const element = root.current;
    if (!element) return;
    for (const name of SIZES) element.style.removeProperty(name);
    let below = 0;
    for (let node = element.parentElement; node && node !== document.documentElement; node = node.parentElement) {
      const style = window.getComputedStyle(node);
      below += (parseFloat(style.paddingBottom) || 0) + (parseFloat(style.borderBottomWidth) || 0) + (parseFloat(style.marginBottom) || 0);
    }
    const rect = element.getBoundingClientRect();
    const shell = element.closest<HTMLElement>(".workspace-shell-pad");
    const left = shell ? rect.left - shell.getBoundingClientRect().left - (parseFloat(window.getComputedStyle(shell).paddingLeft) || 0) : 0;
    const set = (name: (typeof SIZES)[number], value: number) => element.style.setProperty(name, `${Math.max(0, value)}px`);
    set("--work-split-left", Math.round(left));
    set("--work-split-right", Math.round(document.documentElement.clientWidth - rect.right));
    set("--work-split-down", Math.round(below));
    set("--work-split-h", Math.max(320, Math.floor(window.innerHeight - rect.top - window.scrollY)));
  }, []);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    if (!shown) {
      for (const name of SIZES) element.style.removeProperty(name);
      listPane.current?.style.removeProperty(SPARE);
      // Closed: the page scrolls as a whole again; the kept row is put back where it stood.
      const row = anchored();
      if (row && anchor.current) window.scrollBy(0, row.getBoundingClientRect().top - anchor.current.top);
      anchor.current = null;
      return;
    }
    window.scrollTo(0, 0);
    openPanes();
    fit();
    const row = anchored();
    const pane = listPane.current;
    if (row && anchor.current && pane) {
      const top = anchor.current.top;
      const moved = () => Math.round(row.getBoundingClientRect().top - top);
      pane.scrollTop += moved();
      const left = moved();
      if (left > 0) {
        // A list shorter than its column has empty room under it already, which a scroll must pass first.
        const last = pane.lastElementChild?.getBoundingClientRect().bottom ?? 0;
        const empty = Math.max(0, pane.getBoundingClientRect().bottom - last);
        pane.style.setProperty(SPARE, `${Math.ceil(empty + left)}px`);
        pane.scrollTop += left;
      }
    }
    anchor.current = null;
    window.addEventListener("resize", fit);
    return () => { window.removeEventListener("resize", fit); clearPanes(); };
  }, [shown, fit]);
  const state = useMemo(() => ({ openHref, rows }), [openHref, rows]);
  const choice = useMemo(() => ({ available: wide, on: preview, setOn: (on: boolean) => { if (!on && open) close(); setPreview(on); } }), [wide, preview, open, close, setPreview]);
  if (!enabled) return <>{children}</>;
  return <div ref={root} className="work-split" data-open={shown || undefined} data-rows={rows} data-testid={testId}>
    <div ref={listPane} className="work-split-list work-scroll-line" data-work-split-list="" onClickCapture={onClickCapture}>
      <ListPreviewProvider value={choice}><ListSplitProvider value={state}>{children}</ListSplitProvider></ListPreviewProvider>
    </div>
    {openHref ? <PaneSlot draw={pane} href={openHref} focusKey={focusKey} onClose={close} /> : waiting ? <EmptyPreviewPane onClose={() => setPreview(false)} testId={`${testId}-empty`} /> : null}
  </div>;
}
