"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ListPreviewProvider, useListPreviewChoice } from "@/components/list-preview";
import { clearPanes, openPanes } from "@/components/page-shell";
import { splitAddress, splitDetailHref, splitOpenFromAddress, splitOpensOneOf } from "@/lib/workflow/app-feel";
import { LIST_REMOVED_EVENT } from "@/lib/workflow/shell-events";
import { listRowsFor, splitRowsFor, workSplitLayout, workSplitMenuSlack } from "@/lib/workflow/work-split";
import { ListSplitProvider } from "./list-split-context";
import "./list-split.css";

/** Room under a short list, so its pressed row can keep its place when the lines above it take more height in the narrower column. */
const SPARE = "--work-split-spare";
/** What says that the person moves the list by hand, so the pressed row is let go. */
const HANDS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
const SIZES = ["--work-split-h", "--work-split-left", "--work-split-right", "--work-split-down"] as const;
/** Said on <html> while the menus make room for the pane (app/globals.css narrows both; lib/workflow/work-split.ts). */
const SQUEEZE = "splitSqueeze";

/** The menus' own widths, as the person has them (their stylesheet's narrowing while squeezed does not count): what they can give. */
function menuSlack(element: HTMLElement) {
  const html = document.documentElement;
  const aside = document.querySelector<HTMLElement>(".workspace-aside");
  const main = aside && aside.offsetWidth > 0 && html.dataset.menu !== "rail" ? parseFloat(html.style.getPropertyValue("--menu-w")) || 256 : 0;
  const panes = element.closest<HTMLElement>(".split-panes");
  const column = panes?.querySelector<HTMLElement>(":scope > .split-pane-list");
  const sub = panes && column && column.offsetWidth > 100 && !panes.hasAttribute("data-folded") ? parseFloat(panes.style.getPropertyValue("--list-w")) || 320 : 0;
  return workSplitMenuSlack(main, sub);
}

/**
 * The pane beside a sub-menu that scrolls the page by itself (.split-pane-content while the two panes stand side by side), or null
 * where the window scrolls the page. Inside it the list and its preview stay in that pane's flow (2026-12-19, ärende #85).
 */
function paneScroller(element: HTMLElement) {
  const content = element.closest<HTMLElement>(".split-pane-content");
  return content && window.getComputedStyle(content).overflowY === "auto" ? content : null;
}

/** What the frame hands the pane: the address that is open, the number that changes when it was opened with the keyboard, and the way out. */
export type ListSplitPane = { href: string; focusKey: number; onClose: () => void };

function PaneSlot({ draw, ...open }: ListSplitPane & { draw: (open: ListSplitPane) => ReactNode }) { return <>{draw(open)}</>; }

/**
 * Lista med förhandsvisning (beslut 2026-12-11 for Arbetsordrar, every list since 2026-12-13): where the list has room
 * (workSplitLayout: the menus narrow first, then the pane), a press on one of its things – a row, a card, a card on the board or a bar on the time line – shows it in a
 * pane to the right instead of leaving the list. Which addresses are the list's own is lib/workflow/app-feel.ts's (splitDetailHref).
 * The list is the same component as before the press, so its filters, search, view and loaded pages stay, and the pressed row
 * keeps its place on the screen. While the pane is open the list and the pane each scroll inside themselves (the thin line)
 * and together fill the window, so the window itself has nothing to scroll. The open thing is kept in the list's address the
 * way the tablet's app view keeps it (`oppnat`, lib/workflow/app-feel.ts; replaced, never a new history entry), so a reload or
 * a copied link shows the same thing beside the list. On a narrower screen, with Ctrl/Shift/middle button, and for every
 * other link, the link is followed as before; the thing's own address opens its page as always.
 */
export function ListSplit({ list, enabled = true, listAway = false, paneOnly = false, onDemand = false, personId, accepts, pane, children, testId = "list-split" }: {
  /** The list's view, as in its address (`?view=quotes`). */
  list: string;
  /** A computer or a tablet, Cloud and the demo; otherwise the children are drawn as they are. */
  enabled?: boolean;
  /**
   * The list is not on the screen now – another part of its settings page is (Användare › Administrationshistorik, 2026-12-16): no
   * pane and no Förhandsvisning beside the other part, without drawing the page anew (what is typed in its parts stays).
   */
  listAway?: boolean;
  /**
   * The list's things have no page of their own (Tid › Lön och export: templates, runs, a person's hours): there is nothing else to
   * open, so a press shows the thing beside the list also when Förhandsvisning is off, and turns it on (2026-12-21).
   */
  paneOnly?: boolean;
  /**
   * Cards with links to several kinds of things, not a list to work through (the customer's Översikt, 2026-12-21): there is no
   * Förhandsvisning to turn on or off. A press shows the thing beside the cards, and closing it gives the room back.
   */
  onDemand?: boolean;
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
  // The list's own width (2026-12-18): its parent's, so the columns' stretch to the window's edge while open never counts,
  // and without what the menus gave while squeezed – or the room would grow with the pane open and never close it again.
  const [room, setRoom] = useState(0);
  const [slack, setSlack] = useState(0);
  const [windowWidth, setWindowWidth] = useState(0);
  // Inside a pane that scrolls by itself (the page beside a sub-menu): that pane scrolls the page, not the window (ärende #85).
  const [nested, setNested] = useState(false);
  // Beside a sub-menu the page gives the fixed preview its room (components/list-split.css: the pane's padding on the right, its
  // scroll line hidden). What the pane had without it is kept here, so the list's own width is the same open and closed.
  const paneBase = useRef<{ pad: number; bar: number } | null>(null);
  useLayoutEffect(() => {
    const element = root.current;
    const parent = element?.parentElement;
    if (!element || !parent || !enabled) return;
    const measure = () => {
      // The list hidden under the thing's own page has no room, so the pane closes (it is not kept, hidden, under the page).
      if (element.getClientRects().length === 0) { setRoom(0); return; }
      const scroller = paneScroller(element);
      setNested(scroller !== null);
      const style = window.getComputedStyle(parent);
      const width = parent.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
      // The room the preview took of the page beside a sub-menu is the list's own: counted back, or the list would be too narrow
      // for the preview as soon as it opened, close it, have room again and open it – for ever (1440 px, 2026-12-19).
      let taken = 0;
      if (scroller) {
        const now = { pad: parseFloat(window.getComputedStyle(scroller).paddingRight) || 0, bar: scroller.offsetWidth - scroller.clientWidth };
        if (!(element.hasAttribute("data-open") && element.hasAttribute("data-nested"))) paneBase.current = now;
        else if (paneBase.current) taken = now.pad - paneBase.current.pad - (paneBase.current.bar - now.bar);
      } else paneBase.current = null;
      const gives = menuSlack(element);
      setSlack(gives);
      setWindowWidth(window.innerWidth);
      setRoom(Math.round(width + taken - (document.documentElement.dataset[SQUEEZE] !== undefined ? gives : 0)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled]);
  const layout = workSplitLayout(room, slack);
  const wide = enabled && !listAway && layout.fits;
  // Lista or Lista med förhandsvisning (2026-12-13): turned off, a press opens the order's page as on a narrow screen.
  const [preview, setPreview] = useListPreviewChoice(list, personId);
  const openHref = wide && (preview || onDemand) ? opens(wanted) : null;
  const open = openHref !== null;
  // Förhandsvisning on and nothing chosen: the list has the whole width, and the pane comes with the first press (2026-12-24,
  // instead of the empty pane with one sentence from 2026-12-15).
  const shown = open;
  // The list's column is narrower than the window says, so its rows take the layout of a narrower window (rowClasses).
  // Without the pane the rows follow the window, unless a wide menu leaves the list less (2026-12-18: the titles were gone).
  const rows = shown ? splitRowsFor(layout.list) : listRowsFor(room, windowWidth);
  const squeeze = shown && layout.squeeze;
  const [focusKey, setFocusKey] = useState(0);
  // The row that must not move when the layout changes: its key and where it stood on the screen.
  const anchor = useRef<{ key: string; top: number } | null>(null);
  const lastLink = useRef<HTMLElement | null>(null);
  // The list was away and is back on the same page (Löneunderlag, 2026-12-21): what was pressed keeps its place, below.
  const wasAway = useRef(listAway);
  const keep = (element: Element | null | undefined) => {
    const row = element?.closest<HTMLElement>("[data-work-key]");
    anchor.current = row ? { key: row.dataset.workKey ?? "", top: row.getBoundingClientRect().top } : null;
  };
  // The heading's buttons and filters fold a moment after the list's width changed (they measure themselves), which moved the pressed
  // row again once it was put back. So it is held for the first moments, until the person scrolls or presses something (2026-12-24).
  const hold = (put: (row: HTMLElement, top: number) => void) => {
    const kept = anchor.current;
    anchor.current = null;
    if (!kept) return () => undefined;
    let frame = 0;
    const until = performance.now() + 500;
    const stop = () => { cancelAnimationFrame(frame); for (const name of HANDS) window.removeEventListener(name, stop, true); };
    const step = () => {
      const row = [...(listPane.current?.querySelectorAll<HTMLElement>("[data-work-key]") ?? [])].find((item) => item.dataset.workKey === kept.key);
      if (row && Math.abs(row.getBoundingClientRect().top - kept.top) >= 1) put(row, kept.top);
      if (performance.now() < until) frame = requestAnimationFrame(step); else stop();
    };
    for (const name of HANDS) window.addEventListener(name, stop, { capture: true, passive: true });
    step();
    return stop;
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
  // What the pane shows was removed from the list (Ta bort markerade, 0.99.27): the pane never stands with a thing that is gone.
  useEffect(() => {
    if (!openHref) return;
    const onRemoved = (event: Event) => { if (splitOpensOneOf(openHref, (event as CustomEvent<readonly string[]>).detail)) show(null); };
    window.addEventListener(LIST_REMOVED_EVENT, onRemoved);
    return () => window.removeEventListener(LIST_REMOVED_EVENT, onRemoved);
  }, [openHref, show]);
  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (!wide || !(preview || paneOnly || onDemand) || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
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
    if (!preview && !onDemand) setPreview(true);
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
  // Before the columns are measured: the menus narrow while the pane is open and need the room, and come back when it closes.
  useLayoutEffect(() => {
    if (!squeeze) return;
    const html = document.documentElement;
    html.dataset[SQUEEZE] = "";
    return () => { delete html.dataset[SQUEEZE]; };
  }, [squeeze]);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const back = wasAway.current && !listAway;
    wasAway.current = listAway;
    if (!shown) {
      for (const name of SIZES) element.style.removeProperty(name);
      listPane.current?.style.removeProperty(SPARE);
      // Closed: the page scrolls as a whole again; the kept row is put back where it stood.
      return hold((row, top) => (paneScroller(element) ?? window).scrollBy(0, row.getBoundingClientRect().top - top));
    }
    // Beside a sub-menu the pane that scrolls the page keeps doing so (ärende #85): the window is not fitted, and the panes'
    // own attribute on <html> belongs to the sub-menu, so it is neither set nor taken back here.
    const scroller = nested ? paneScroller(element) : null;
    const scrolled = window.scrollY;
    if (!scroller) {
      window.scrollTo(0, 0);
      openPanes();
      fit();
      // From here the column scrolls in the window's place, as far down as the window was.
      if (back && !anchor.current && listPane.current) listPane.current.scrollTop = scrolled;
    } else for (const name of SIZES) element.style.removeProperty(name);
    const pane = listPane.current;
    const letGo = hold((row, top) => {
      const moved = () => Math.round(row.getBoundingClientRect().top - top);
      if (scroller) { scroller.scrollBy(0, moved()); return; }
      if (!pane) return;
      pane.scrollTop += moved();
      const left = moved();
      if (left > 0) {
        // A list shorter than its column has empty room under it already, which a scroll must pass first.
        const last = pane.lastElementChild?.getBoundingClientRect().bottom ?? 0;
        const empty = Math.max(0, pane.getBoundingClientRect().bottom - last);
        const spare = parseFloat(pane.style.getPropertyValue(SPARE)) || 0;
        pane.style.setProperty(SPARE, `${Math.ceil(Math.max(empty, spare) + left)}px`);
        pane.scrollTop += left;
      }
    });
    if (scroller) return letGo;
    window.addEventListener("resize", fit);
    return () => { letGo(); window.removeEventListener("resize", fit); clearPanes(); };
  }, [shown, nested, listAway, fit]);
  // The menus narrowed or came back, or the pane changed width: the columns are measured again.
  useLayoutEffect(() => { if (shown && !nested) fit(); }, [shown, nested, squeeze, layout.pane, fit]);
  const state = useMemo(() => ({ openHref, rows }), [openHref, rows]);
  const choice = useMemo(() => ({ available: wide && !onDemand, on: preview, paneOnly, setOn: (on: boolean) => { if (!on && open) close(); setPreview(on); } }), [wide, preview, paneOnly, onDemand, open, close, setPreview]);
  if (!enabled) return <>{children}</>;
  return <div ref={root} className="work-split" data-open={shown || undefined} data-nested={(shown && nested) || undefined} data-rows={rows} data-testid={testId}
    style={shown ? { "--work-split-pane": `${layout.pane}px` } as CSSProperties : undefined}>
    <div ref={listPane} className="work-split-list work-scroll-line" data-work-split-list="" onClickCapture={onClickCapture}>
      <ListPreviewProvider value={choice}><ListSplitProvider value={state}>{children}</ListSplitProvider></ListPreviewProvider>
    </div>
    {openHref ? <PaneSlot draw={pane} href={openHref} focusKey={focusKey} onClose={close} /> : null}
  </div>;
}
