"use client";

import Link from "next/link";
import { RowChevron } from "@/components/row-chevron";
import { createContext, Fragment, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import { ArrowLeft, ChevronRight, Home } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { selectionState, toggleAllOnPage, toggleOne } from "@/lib/kfid/bulk-selection";
import { AreaIcon } from "@/components/area-icon";
import { ListSelectHead } from "@/components/list-select-head";
import type { PanelArea } from "@/lib/workflow/panel-area";
import { breadcrumbTrail, type Crumb, type TrailInput, type TrailLabels } from "@/lib/workflow/navigation";
import { DelayedSkeleton, RowsSkeleton, SkeletonText } from "@/components/skeleton";
import { ListSkeleton } from "@/components/native/list";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { indicatorBadge, type IndicatorTone } from "@/features/workflow/indicator-tone";
import { useTabsBelowHeading } from "@/features/workflow/heading-tabs-fit";

/**
 * Sidmallar (2026-10-09, docs/ui-system.md): the page's basic look comes from here, not from loose parts.
 * The shell provides the navigation context and draws the breadcrumbs in one place; a page gives its own name
 * (a project's, a customer's) with `usePageTrail` and draws its heading with `PageHeader`.
 */
type TrailParams = NonNullable<TrailInput["params"]>;
type PageTrail = { key: string; labels: TrailLabels; params: TrailParams };
type PageHeading = { key: string; text: string };
/** `level`: the sub-page's depth (a part of a page is 0, a record opened from it 1 …), so the trail keeps their order. */
type SubPage = { label: string; href: string; level: number };
type NavigationValue = { view: string; params: TrailParams; key: string; page: PageTrail | null; setPage: Dispatch<SetStateAction<PageTrail | null>>; heading: PageHeading | null; setHeading: (heading: PageHeading | null) => void;
  subs: SubPage[]; setSubs: Dispatch<SetStateAction<SubPage[]>> };
const NavigationContext = createContext<NavigationValue | null>(null);

const navigationKey = (view: string, params: TrailParams) => `${view}?${Object.entries(params).filter(([, value]) => value).map(([name, value]) => `${name}=${value}`).sort().join("&")}`;
type TrailState = [PageTrail | null, Dispatch<SetStateAction<PageTrail | null>>];

/**
 * The page's trail kept by the shell (2026-10-24), so its menu follows the names the open page gave it (menuViewOfPage:
 * Företagets platser marks Inställningar, not Kunder). `labels` are only those given for this very address.
 */
export function useShellPageTrail(view: string, params: TrailParams): { trail: TrailState; labels: TrailLabels | null } {
  const trail = useState<PageTrail | null>(null);
  const page = trail[0];
  return { trail, labels: page?.key === navigationKey(view, params) ? page.labels : null };
}

export function NavigationProvider({ view, params, trail, children }: { view: string; params: TrailParams; trail?: TrailState; children: ReactNode }) {
  const key = navigationKey(view, params);
  const ownTrail = useState<PageTrail | null>(null);
  const [page, setPage] = trail ?? ownTrail;
  const [heading, setHeading] = useState<PageHeading | null>(null);
  const [subs, setSubs] = useState<SubPage[]>([]);
  const value = useMemo(() => ({ view, params, key, page, setPage, heading, setHeading, subs, setSubs }), [view, params, key, page, setPage, heading, subs]);
  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}

/** The current page's trail, with the names the page has given (only those given for this very address). */
export function useBreadcrumbTrail(): Crumb[] {
  const context = useContext(NavigationContext);
  if (!context) return [];
  const own = context.page?.key === context.key ? context.page : null;
  const heading = context.heading?.key === context.key ? context.heading.text : undefined;
  const trail = breadcrumbTrail({ view: context.view, params: { ...context.params, ...own?.params }, labels: { ...own?.labels, ...(heading ? { heading } : {}) } });
  // A form opened as a page of its own from this page (features/kfid/dialog-page.tsx): the page it came from becomes a
  // link back to it and the form is the open page. Several (Egenkontroll › Rollbeskrivningar › a role, 2026-11-24): each
  // one links to the address of the page under the next.
  const subs = [...context.subs].sort((a, b) => a.level - b.level);
  if (!subs.length || !trail.length) return trail;
  return [...trail.slice(0, -1), { ...trail[trail.length - 1]!, href: subs[0]!.href },
    ...subs.map((sub, index) => ({ label: sub.label, href: subs[index + 1]?.href ?? null }))];
}

/**
 * Sidkontext för Workflow AI (#62, 2026-12-09): the open page's view, its name (the last crumb) and the record ids in its
 * address, so the chat knows what "den här" is. Only ids and the page's own name – the record itself is read on the server with
 * the person's rights.
 */
export type OpenPage = { view: string; label?: string; ids?: { taskId?: string; projectId?: string; customerId?: string; quoteId?: string } };
export function useOpenPage(): OpenPage | null {
  const context = useContext(NavigationContext);
  const trail = useBreadcrumbTrail();
  const view = context?.view ?? null;
  const params = context?.params ?? null;
  return useMemo(() => {
    if (!view || !params || !/^[a-z0-9_-]{1,40}$/.test(view)) return null;
    const taskId = params.taskId || params.workOrderId || undefined;
    const ids = Object.fromEntries(Object.entries({ taskId, projectId: params.projectId, customerId: params.customerId, quoteId: params.quoteId })
      .filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].length > 0 && entry[1].length <= 100));
    const label = trail[trail.length - 1]?.label?.slice(0, 120);
    return { view, ...(label ? { label } : {}), ...(Object.keys(ids).length ? { ids } : {}) };
  }, [view, params, trail]);
}

/**
 * The page a form opened from another page (a sub-page of it, with its own address) adds to the trail while it is open.
 * `href` is the address of the page under it; `level` its depth when sub-pages stand on each other (default 0).
 */
export function useSubPageTrail(sub: { label: string; href: string; level?: number } | null) {
  const setSubs = useContext(NavigationContext)?.setSubs;
  const label = sub?.label ?? null;
  const href = sub?.href ?? null;
  const level = sub?.level ?? 0;
  useEffect(() => {
    if (!setSubs || label === null || href === null) return;
    const mine: SubPage = { label, href, level };
    setSubs((current) => [...current.filter((item) => item.level !== level), mine]);
    return () => setSubs((current) => current.filter((item) => item !== mine));
  }, [setSubs, label, href, level]);
}

/**
 * A page gives its breadcrumbs the names it has read (and parents the address does not carry, such as the project of
 * an opened task). Forgotten when the address changes, so a name never sticks to the next page.
 */
export function usePageTrail(labels: TrailLabels, params: TrailParams = {}) {
  const context = useContext(NavigationContext);
  const setPage = context?.setPage;
  const key = context?.key ?? "";
  const serialized = JSON.stringify([labels, params]);
  // Before the browser paints (2026-10-16): a trail that first shows "Kund" and a frame later the name wrapped onto a second
  // line on a phone and pushed the page down.
  useLayoutEffect(() => {
    if (!setPage) return;
    const [nextLabels, nextParams] = JSON.parse(serialized) as [TrailLabels, TrailParams];
    const mine: PageTrail = { key, labels: nextLabels, params: nextParams };
    setPage(mine);
    // Gone with the page (2026-11-01): the address changes a render before the page is replaced, so the old page gives its
    // names under the new address too, and a customer's name stayed in the trail of the list after Tillbaka.
    return () => setPage((current) => (current === mine ? null : current));
  }, [setPage, key, serialized]);
}

/**
 * The heading a page shows, for the trail of a page that is not saved yet (a new protocol is "Ny kontroll", not "Ny
 * uppgift"; simulation 0.6.3). The editor's header gives it; like usePageTrail it is forgotten when the address changes.
 */
export function usePageHeading(text: string | undefined) {
  const context = useContext(NavigationContext);
  const setHeading = context?.setHeading;
  const key = context?.key ?? "";
  useEffect(() => {
    if (!setHeading) return;
    setHeading(text?.trim() ? { key, text: text.trim() } : null);
  }, [setHeading, key, text]);
}

/**
 * Brödsmulor: the pages above this one, each a link, and the page itself last without a link. Not the history – that
 * is the back button's job. Wraps on a narrow screen instead of scrolling sideways; in the computer's top bar it keeps one
 * line (2026-10-10: it wrapped beside the timer and on protocols even at 1440 px) – the crumbs between the first and the
 * open page are shortened with … first, the open page last, and each keeps its whole name as a tooltip.
 * The order (simulation 0.6.4: at 1280 the middle crumbs were cut to "M…" while the long open page kept its room): the open
 * page is shortened first, down to about 8 rem (11 rem from 1280 px), then the middle crumbs (down to about 6 rem, each stops at
 * a letter and "…"). Those floors never exceed the crumb's own estimated width (N14, 2026-11-01: "Projekt" held 6 rem with air
 * after it while its neighbours were cut), and the empty place of the timer is lent to the trail (app/globals.css). From 1024 to
 * 1279 px the side menu leaves the trail about 200 px beside a running timer, so there the floors are 5 rem and 2.5 rem (a
 * tablet held sideways, 2026-11-18: four crumbs ran in under the clock and were cut without …).
 * Översikt is only its house icon in the computer's top bar, a fixed width (UX point 5, 2026-10-22: nothing moves
 * when a text changes width – it shrank to "Ö…" one level deeper and moved the crumbs after it); the name stays as the
 * tooltip and for screen readers. The row never draws outside its own box, so it never runs in under the buttons beside it.
 * `reserve` (Fasta platser, 2026-10-30): where the trail opens the page (phone and tablet), a page without one
 * (Översikt) keeps an empty row of the same height, so its heading starts where every other page's does.
 */
export function Breadcrumbs({ trail, className, reserve = false }: { trail: Crumb[]; className?: string; reserve?: boolean }) {
  if (trail.length < 2) return reserve ? <div aria-hidden="true" className={cn("invisible", className)} data-testid="breadcrumbs-reserved">
    <ol className="flex text-sm"><li className="flex items-center"><span className="breadcrumb-link touch-target inline-flex items-center px-1 py-0.5">{"\u00a0"}</span></li></ol>
  </div> : null;
  // A deep trail (a new place under a customer's place) keeps the first, the last three and a "…" for the ones between in the
  // one-line top bar, so the open page is never pushed out of its room (plan 1Q); the whole trail wraps elsewhere.
  const hidden = trail.length > 5 ? trail.slice(1, trail.length - 3) : [];
  return <nav aria-label="Brödsmulor" className={cn("min-w-0 lg:overflow-x-clip", className)} data-testid="breadcrumbs">
    <ol className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-sm lg:flex-nowrap">
      {trail.map((crumb, index) => <Fragment key={`${index}-${crumb.label}`}>
      {hidden.length > 0 && index === 1 ? <li className="hidden shrink-0 items-center gap-1 lg:flex" data-testid="breadcrumb-more"><ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground/70" /><span className="px-1 text-muted-foreground" title={hidden.map((item) => item.label).join(" › ")}>…</span></li> : null}
      <li style={{ "--crumb-width": `${crumb.label.length * 0.5 + 2}rem` } as CSSProperties} className={cn("flex min-w-0 items-center gap-1", index === 0 ? "lg:shrink-0" : index === trail.length - 1 ? "lg:min-w-[min(5rem,var(--crumb-width))] lg:shrink-[10000] xl:min-w-[min(11rem,var(--crumb-width))]" : "lg:min-w-[min(2.5rem,var(--crumb-width))] lg:shrink-[100] xl:min-w-[min(6rem,var(--crumb-width))]", hidden.length && index > 0 && index <= hidden.length && "lg:hidden")}>
        {index > 0 ? <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground/70" /> : null}
        {crumb.href
          ? <Link href={crumb.href} className="breadcrumb-link touch-target inline-flex min-w-0 items-center gap-1 rounded-md px-1 py-0.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-primary" data-testid="breadcrumb-link" title={crumb.label}>
            {index === 0 ? <Home aria-hidden="true" className="size-3.5 shrink-0" /> : null}<span className={index === 0 ? "truncate lg:sr-only" : "truncate"}>{crumb.label}</span>
          </Link>
          : <span aria-current="page" className="min-w-0 truncate px-1 font-medium text-foreground" data-testid="breadcrumb-current" title={crumb.label}>{crumb.label}</span>}
      </li></Fragment>)}
    </ol>
  </nav>;
}

/** The trail of the open page, drawn by the shell (top bar on a computer, top of the page on phone and tablet). */
export function ShellBreadcrumbs({ className, reserve }: { className?: string; reserve?: boolean }) {
  return <Breadcrumbs trail={useBreadcrumbTrail()} className={className} reserve={reserve} />;
}

/**
 * Sidhuvud – one heading for every page: the title (24 px), a short description and the page's actions to the right
 * (they wrap under the title on a narrow screen). Breadcrumbs are drawn by the shell.
 * Fasta platser (2026-10-30): no small eyebrow over the title – the breadcrumbs already say where you are, and the
 * eyebrow pushed the title, buttons and list down on some pages only. The title starts at the same height on every page.
 *
 * Standardöverdelen (2026-10-11, plan 1Q): title on the left, status badges and the row of facts under
 * them (`children`), and every action button at the top right in the same order – the destructive one (red) furthest
 * left, then the secondary ones (PDF, Skicka, Starta tid …), then Avbryt, and the primary action (Spara/Skapa) furthest
 * right. `actionsSlotRef` gives a form's own button row (DialogActions) a place in that group.
 * Counters in the buttons use even-width digits (stabil sidladdning steg 3), so "3 av 12" becoming "4 av 12" moves nothing.
 */
export function PageHeader({ title, description, icon: Icon, actions, actionsSlotRef, children, className, titleId, nativeActions, tour, tabRow }: {
  title: ReactNode;
  description?: ReactNode;
  icon?: LucideIcon;
  /**
   * The page's main actions (2026-11-15, docs/ui-system.md 2): what creates or starts something new on the page, always
   * here – on an empty page, while an item is open on the page and on every tab. Only permission hides one; the open item's own
   * actions (Spara, Publicera, Ta bort) stand with the item. On a page that is the item (an editor, a form page) they are the item's.
   */
  actions?: ReactNode;
  /** Where a form's Avbryt and main action are drawn (see StandardPage); they follow `actions`. */
  actionsSlotRef?: (element: HTMLElement | null) => void;
  /** Extra content under the description (status badges and the row of facts). */
  children?: ReactNode;
  className?: string;
  titleId?: string;
  /** Level 1 on a phone shows only the buttons, as a grouped list of rows (a page of screens such as a project); the title is the top bar's. */
  nativeActions?: boolean;
  /** Names the heading and its buttons for a guided tour (Skapa formulär). */
  tour?: { header?: string; actions?: string };
  /** A page's own tab row (Översikt's), drawn where the shell's tab row stands: in the heading's band from 1024 px. */
  tabRow?: ReactNode;
}) {
  // The tab row's own sentence (SectionTabs: what the tab is for) is this heading's description when the row stands under this
  // heading (2026-11-19: title, its sentence, then the tabs – the sentence stood under the tab row and the page's own
  // description was hidden). It takes the place of the page's description, as before, but above the tabs.
  const tabsPlace = useContext(SectionTabsSlotContext);
  const [tabsSlot, setTabsSlot] = useState<HTMLElement | null>(null);
  const tabsHere = Boolean(tabsPlace && tabsSlot && tabsPlace.target === tabsSlot);
  const tabIntro = tabsHere ? tabsPlace?.intro ?? null : null;
  // Meningen rullar med sidan (2026-12-19: "denna text skall inte vara sticky utan sitta ihop med sidan", alla sidor): the
  // sentence stands right after the heading, outside it, so where the heading row stays at the top (beside a sub-menu, over a
  // list with its preview) only the title and its buttons stay and the sentence scrolls away with the page. Where the page's tabs
  // stand on a line of their own under the title the sentence stays between the title and the tabs (2026-11-19), inside
  // the heading; where they stand on the title's row (from 1024 px, `data-tabs-row`) it is the one after the heading. A page
  // with tabs therefore has it in both places and the heading's mark shows one (app/globals.css, "Meningen rullar med sidan").
  // Beside a sub-menu the sub-menu stands for the tabs, so there the tab's sentence scrolls away too.
  const inPanes = useContext(InSplitPanesContext);
  const sentenceText = tabIntro ?? description ?? null;
  // A placement whose tab row draws nothing (one tab only, say) leaves the slot empty: that is no tab row under the title.
  const slotWatch = useCallback((changed: () => void) => {
    if (!tabsSlot) return () => {};
    const watch = new MutationObserver(changed);
    watch.observe(tabsSlot, { childList: true });
    return () => watch.disconnect();
  }, [tabsSlot]);
  const tabsShown = useSyncExternalStore(slotWatch, () => tabsHere && Boolean(tabsSlot?.childElementCount), () => false);
  const hasTabs = Boolean(tabRow) || tabsShown;
  const sentenceInside = Boolean(sentenceText) && hasTabs && !inPanes;
  const introId = tabIntro ? "section-tab-intro" : undefined;
  // Flikar i rubrikraden (2026-12-16): where the name and the buttons leave the tabs too little room on the row, the tabs
  // stand on a line of their own under the heading (`data-tabs-below`, features/workflow/heading-tabs-fit.ts).
  const head = useRef<HTMLDivElement>(null);
  useTabsBelowHeading(head);
  // Fasta platser (2026-10-30): the title column gives way down to 12 rem (as EditorHeader's) before the buttons leave
  // the top right – at 768 px Offerter's and Projekt's three buttons dropped under the title while Inköp's stayed beside it,
  // so their buttons, filters and lists started 41 px lower than on the other lists.
  return <><div ref={head} className={cn("page-header mb-5 flex flex-wrap items-start justify-between gap-x-4 gap-y-3", className)} data-testid="page-header" data-standard-header="" data-native-actions-header={nativeActions ? "" : undefined} data-tour={tour?.header}>
    <div className="page-header-title min-w-0 flex-1 basis-48">
      <h1 id={titleId} className="page-title flex flex-wrap items-center gap-2">{Icon ? <Icon aria-hidden="true" className="size-6 shrink-0 text-primary" /> : null}{title}</h1>
      {sentenceInside ? <p className="page-description mt-1" data-testid={introId} data-tab-sentence="">{sentenceText}</p> : null}
      {children}
    </div>
    {actions || actionsSlotRef ? <div className="page-actions flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2 tabular-nums sm:ml-auto max-sm:justify-start" data-testid="page-actions" data-standard-actions="" data-native-actions={nativeActions ? "" : undefined} data-tour={tour?.actions}>{actions}{actionsSlotRef ? <div ref={actionsSlotRef} className="contents" data-testid="page-actions-slot" /> : null}</div> : null}
    {/* The tab row stands in the heading's white band from 1024 px (2026-12-15: "flytta upp sidornas länkar till den vita
        banner"), under the title row; narrower it wraps to a line of its own under the heading, as before. */}
    {tabRow ? <div className="contents" data-section-tabs-slot="">{tabRow}</div> : <SectionTabsSlot onElement={setTabsSlot} />}
  </div>
  {sentenceText ? <p className="page-description page-lead mb-5" data-testid={sentenceInside ? "page-lead" : introId ?? "page-lead"} data-tab-sentence={sentenceInside ? "" : undefined}>{sentenceText}</p> : null}
  {/* A page with a tab row of its own (Översikt) still gives the shell's lines for the moment (the update line, the setup banner)
      their place under the heading, never over it. */}
  {tabRow ? <SectionTabsSlot onElement={setTabsSlot} /> : null}</>;
}

/**
 * Flikraden under rubriken (Fasta platser, 2026-10-30): a page with a tab row (Inställningar, Installation,
 * Planering) has its heading where every other page has it, and the tabs right under the heading – as Översikt's and
 * Egenkontroll's. The shell gives the row (`tabs`) to this placement; every PageHeader (and the page skeleton's heading)
 * offers a place right after itself, and the row is drawn after the first one on the page. A page without a heading keeps
 * the row at the top, as before. What a page has only for the moment (Översikt's setup banner, update line and the demo's start
 * card) goes the same way, so that nothing ever stands over the heading.
 * Sidhuvudets ordning (2026-11-19): title, description, tabs, then the content – on every page. A tab row's own sentence
 * (`useSectionTabIntro`) is drawn by that first heading as its description, never under the tabs.
 */
type SectionTabsPlace = { add: (element: HTMLElement) => () => void; target: HTMLElement | null; intro: string | null; setIntro: (intro: string | null) => void };
const SectionTabsSlotContext = createContext<SectionTabsPlace | null>(null);
/** True inside the page beside a sub-menu (SplitPanes), where the sub-menu stands for the tabs and the heading row stays at the top. */
const InSplitPanesContext = createContext(false);

export function SectionTabsPlacement({ tabs, children }: { tabs: ReactNode; children: ReactNode }) {
  const [slots, setSlots] = useState<HTMLElement[]>([]);
  const [intro, setIntro] = useState<string | null>(null);
  const add = useCallback((element: HTMLElement) => {
    setSlots((current) => [...current, element]);
    return () => setSlots((current) => current.filter((item) => item !== element));
  }, []);
  // The first heading in reading order (a page's own heading comes before a section's further down).
  const target = slots.length ? [...slots].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))[0] : null;
  const shown = Boolean(tabs);
  const place = useMemo(() => (shown ? { add, target, intro, setIntro } : null), [shown, add, target, intro]);
  // The same tree with or without tabs: switching between a page with a tab row and one without must never remount the
  // page (Local's opened workspace lived in it and was lost, 0.33.0 full test).
  return <SectionTabsSlotContext.Provider value={place}>
    {tabs && !target ? tabs : null}
    {children}
    {tabs && target ? createPortal(tabs, target) : null}
  </SectionTabsSlotContext.Provider>;
}

/**
 * The tab row gives the page's heading its sentence (what the open tab is for); null leaves the page's own description.
 * Forgotten when the row goes. Before the browser paints, so the sentence never jumps from under the tabs to over them.
 */
export function useSectionTabIntro(intro: string | null) {
  const setIntro = useContext(SectionTabsSlotContext)?.setIntro;
  useLayoutEffect(() => {
    if (!setIntro) return;
    setIntro(intro);
    return () => setIntro(null);
  }, [setIntro, intro]);
}

/** The place after a heading where SectionTabsPlacement may draw the tab row; nothing outside a placement with tabs. */
function SectionTabsSlot({ onElement }: { onElement?: (element: HTMLElement | null) => void }) {
  const add = useContext(SectionTabsSlotContext)?.add;
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!add || !element) return;
    onElement?.(element);
    const remove = add(element);
    return () => { remove(); onElement?.(null); };
  }, [add, onElement]);
  return add ? <div ref={ref} className="contents" data-section-tabs-slot="" /> : null;
}

/**
 * Sidskelett (stabil sidladdning steg 5, 2026-10-22/23): a page on its way – the heading's line at the title's
 * height and a card with grey rows of the real rows' height (`RowsSkeleton`); in the app look (level 1 on a phone)
 * the list's own grey rows (`ListSkeleton`). Used for "Hämtar din arbetsyta" and a view's first read, instead of a line of
 * text that a page several screens high replaces. Seen only after ~150 ms (a quick answer never blinks), no spinner and
 * nothing new that moves: the same calm grey as every skeleton, still under "reduce motion". The words are for screen readers.
 */
export function PageSkeleton({ label = "Hämtar…", rows = 5, panels = 1, title = true, testId = "page-skeleton" }: { label?: string; rows?: number; panels?: number; title?: boolean; testId?: string }) {
  const native = useNativeMode();
  if (native) return <DelayedSkeleton testId={testId}><ListSkeleton rows={rows} label={label} /></DelayedSkeleton>;
  return <DelayedSkeleton className={STANDARD_PAGE_WIDTH} testId={testId}>
    {/* The title column's height is the real header's (page-header-title), so nothing moves when the page arrives. */}
    {title ? <div className="page-header mb-5" aria-hidden="true"><div className="page-header-title"><div className="page-title"><SkeletonText className="w-56 max-w-[60%]" /></div></div></div> : null}
    {title ? <SectionTabsSlot /> : null}
    <div className="space-y-4">{Array.from({ length: Math.max(1, panels) }, (_, index) => <div key={index} className="app-panel rounded-lg border bg-card">
      <div className="px-4 pb-3 pt-3.5" aria-hidden="true"><span className="section-title block"><SkeletonText className="w-40" /></span></div>
      <div className="px-4 pb-4"><RowsSkeleton rows={rows} label={index === 0 ? label : undefined} /></div>
    </div>)}</div>
  </DelayedSkeleton>;
}

/** One width for every page (plan 1Q): the shell's own content width, so forms, editors, protocols, quotes, lists and the footer all line up (2026-10-11, the footer stuck out beside the card). */
export const STANDARD_PAGE_WIDTH = "mx-auto w-full";

const PageActionsContext = createContext<{ slot: HTMLElement | null } | null>(null);
/** The header slot of the page a form is drawn on (null in a popup or screen): DialogActions moves its buttons there. */
export const usePageActionsSlot = () => useContext(PageActionsContext);
/**
 * A form's buttons in some other header row than the page's (2026-10-13: Redigera kund in Kontaktuppgifter's panel row):
 * DialogActions inside moves Avbryt and Spara into `slot`, as it does into a StandardPage's header.
 */
export function PageActionsSlotProvider({ slot, children }: { slot: HTMLElement | null; children: ReactNode }) {
  const value = useMemo(() => ({ slot }), [slot]);
  return <PageActionsContext.Provider value={value}>{children}</PageActionsContext.Provider>;
}
/** A dialog opened from a page (drawn in a portal, but inside the page's React tree) must not move its buttons into the page's header. */
export function PageActionsReset({ children }: { children: ReactNode }) {
  return <PageActionsContext.Provider value={null}>{children}</PageActionsContext.Provider>;
}

/**
 * The page template for a form (FormPage and DialogPage) – the standard top and one width. The form's own button row
 * (`DialogActions`) is moved into the header's action group, so Avbryt and Spara/Skapa stand top right on every page.
 */
export function StandardPage({ title, description, actions, meta, children, className, testId, rootRef, ...rest }: {
  title: ReactNode;
  description?: ReactNode;
  /** Other action buttons (they stand left of Avbryt and the main action). */
  actions?: ReactNode;
  /** Status badges and facts under the title. */
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
  testId?: string;
  rootRef?: (element: HTMLDivElement | null) => void;
} & Record<`data-${string}`, string | undefined>) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const value = useMemo(() => ({ slot }), [slot]);
  return <div ref={rootRef} className={cn(STANDARD_PAGE_WIDTH, className)} data-testid={testId} data-standard-page="" {...rest}>
    <PageHeader title={title} description={description} actions={actions} actionsSlotRef={setSlot}>{meta}</PageHeader>
    <PageActionsContext.Provider value={value}>{children}</PageActionsContext.Provider>
  </div>;
}

/**
 * The bar above a list (Listsidor, 2026-09-26/2026-10-09): search, filters and sorting in one framed bar, rows
 * that wrap; filtering is never mixed with actions on the information (those stay in the page header). Counts in its
 * chips and choices ("Öppna (12)") use even-width digits, so nothing beside them moves when a count changes (steg 3).
 */
export function ListToolbar({ children, className, label = "Sök och filter" }: { children: ReactNode; className?: string; label?: string }) {
  return <div role="search" aria-label={label} className={cn("list-toolbar @container/toolbar space-y-2 tabular-nums", className)} data-testid="list-toolbar">{children}</div>;
}

/**
 * A hub page's cards (Register och verktyg): each card is one sub-page, the whole card is the link. The hub is an overview,
 * so its icons are the icon standard's soft squares in the hub's function colour (2026-10-24, ikonstandarden).
 * `status` (variant, Kopplingar 2026-10-31): a card that is a connection says how it stands in one line under its text – a
 * round pill (Påslagen, Av, Behöver åtgärd) and what it is about, cut to one line. A card without it looks as before.
 */
export type HubCardStatus = { label: string; tone: IndicatorTone; detail?: string };
export function HubCards({ items, area }: { items: { href: string; title: string; description: string; icon: LucideIcon; testId?: string; status?: HubCardStatus | null }[]; /** The hub's function (lib/workflow/panel-area.ts). */ area: PanelArea }) {
  // Columns by the room the cards have, not the screen (2026-10-29), and a card alone takes the whole row (resa 2026-11-06: Kopplingar's
  // single Fakturaunderlag card stood narrow beside the list at 1366 px).
  return <div className="@container"><ul className="grid gap-3 @xl:grid-cols-2 @4xl:grid-cols-3 @7xl:grid-cols-4" data-testid="hub-cards">
    {items.map((item) => <li key={item.href} className="only:col-span-full">
      <Link href={item.href} className="tap-card flex h-full items-start gap-3 rounded-lg border bg-card p-4 transition-colors hover:border-[var(--workflow-card-border-hover)] hover:bg-[var(--surface-hover)]" data-testid={item.testId ?? "hub-card"}>
        <AreaIcon area={area} icon={item.icon} className="shrink-0" />
        <span className="min-w-0 flex-1"><span className="block font-[family-name:var(--heading-font)] text-[0.9375rem] font-semibold">{item.title}</span><span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{item.description}</span>
          {item.status !== undefined ? <span className="mt-2 flex min-w-0 items-center gap-2 text-xs" data-testid="hub-card-status">
            <span className={cn("inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-xs font-medium", indicatorBadge(item.status?.tone ?? "neutral"))}>{item.status?.label ?? "Hämtar…"}</span>
            {item.status?.detail ? <span className="min-w-0 truncate text-muted-foreground" title={item.status.detail}>{item.status.detail}</span> : null}
          </span> : null}
        </span>
        <RowChevron className="mt-2" />
      </Link>
    </li>)}
  </ul></div>;
}

/**
 * Lista till vänster, innehåll till höger (Kopplingar, 2026-11-02; docs/design-standard.md): the same two columns as the customer
 * page's places (`.place-explorer`, a container query, the list sticky beside the content). One changes area without going back
 * through an overview, and nothing above moves. Narrower than the two columns (a phone, a narrow window): the list first and the
 * area on its own once one is chosen (`chosen`: the address names it), with the ordinary way back. Pure CSS, so nothing jumps.
 *
 * Varianten `panes` (Inställningar som lista, beslut 2026-12-11): the list and the content are two panes of the window's height
 * that scroll inside themselves, so choosing something in the list never moves the page – the window itself has nothing to
 * scroll. For a list that is the whole page's navigation (many areas, each with parts), where `page` – the list beside a page
 * that scrolls – would move the content under the person. Two panes from 56 rem of room on a wide screen (1024 px and up); below
 * that the same rule as `page`: the list first, the chosen part alone.
 *
 * The list is a column like the menu beside it (beslut 2026-12-11: "sträcka sig hela vägen lodrätt"): from the top bar to the
 * foot of the window and against the menu, with no strip under it. The component measures what the page has around it (the
 * top bar's foot, the page's own padding on the left, above and under) and the CSS draws the two panes over that padding; the
 * content keeps its place, so the page's heading stands where it stands on every other page. `rail` with `folded` folds the
 * list in sideways to a 3 rem rail on the wide layout only – narrower, the whole list is shown as always. Both panes scroll with
 * the menu's thin line (`.thin-scroll`).
 */
export function SplitPane({ list, children, chosen, testId, variant = "page", contentRef, rail, folded = false, listWidth, edge }: { list: ReactNode; children: ReactNode; chosen: boolean; testId?: string;
  variant?: "page" | "panes"; contentRef?: (element: HTMLDivElement | null) => void;
  /** Variant panes: what the list is when folded in sideways (one icon per row), and whether it is folded now. */
  rail?: ReactNode; folded?: boolean;
  /** Variant panes: the list's width in pixels and what stands on its edge (the handle that changes it). */
  listWidth?: number; edge?: ReactNode }) {
  if (variant === "panes") return <SplitPanes list={list} chosen={chosen} testId={testId} contentRef={contentRef} rail={rail} folded={folded} listWidth={listWidth} edge={edge}>{children}</SplitPanes>;
  return <div className="place-explorer-wrap">
    <div className="place-explorer split-pane" data-chosen={chosen ? "" : undefined} data-testid={testId}>
      <div className="place-explorer-tree split-pane-list">{list}</div>
      <div className="split-pane-content min-w-0">{children}</div>
    </div>
  </div>;
}

/** The window has nothing to scroll while two columns fill it (data-panes, app/globals.css); also the order beside its list. */
export function openPanes() {
  const html = document.documentElement;
  if (html.dataset.panes === "1") return;
  // The element's own width: with `scrollbar-gutter: stable` Chrome reports clientWidth as the whole window, so the top bar's
  // buttons moved 15 px right when a list opened its preview.
  html.style.setProperty("--page-scrollbar-w", `${Math.max(0, Math.round(window.innerWidth - Math.min(html.clientWidth, html.getBoundingClientRect().width)))}px`);
  html.dataset.panes = "1";
}

/** The window gets its own scrollbar back (another page, or the panes no longer beside each other). */
export function clearPanes() {
  const html = document.documentElement;
  delete html.dataset.panes;
  html.style.removeProperty("--page-scrollbar-w");
}

function SplitPanes({ list, children, chosen, testId, contentRef, rail, folded, listWidth, edge }: { listWidth?: number; edge?: ReactNode; list: ReactNode; children: ReactNode; chosen: boolean; testId?: string; contentRef?: (element: HTMLDivElement | null) => void; rail?: ReactNode; folded: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = wrap.current;
    if (!element || typeof window === "undefined") return;
    const measure = () => {
      // What stands under the panes: the padding and borders of everything they are inside, so the window gets nothing to scroll.
      let below = 0;
      for (let node = element.parentElement; node && node !== document.documentElement; node = node.parentElement) {
        const style = window.getComputedStyle(node);
        below += (parseFloat(style.paddingBottom) || 0) + (parseFloat(style.borderBottomWidth) || 0) + (parseFloat(style.marginBottom) || 0);
      }
      const box = element.getBoundingClientRect();
      const top = box.top + window.scrollY;
      // The column reaches the top bar and the menu: the page's own padding above and to the left is counted off – above only
      // when nothing else stands there (a notice over the page keeps its row, and the panes start under it).
      const header = document.querySelector<HTMLElement>(".workspace-header");
      const main = element.closest("main");
      let up = 0;
      let left = 0;
      if (header && main) {
        const head = header.getBoundingClientRect();
        const headFoot = (header.parentElement?.getBoundingClientRect().top ?? 0) + window.scrollY + head.height;
        const mainTop = main.getBoundingClientRect().top + window.scrollY + (parseFloat(window.getComputedStyle(main).paddingTop) || 0);
        if (top - mainTop < 1) up = Math.max(0, Math.round(top - headFoot));
        left = Math.max(0, Math.round(box.left - head.left));
      }
      const height = Math.max(240, Math.floor(window.innerHeight - top + up));
      const set = (name: string, value: number) => { if (element.style.getPropertyValue(name) !== `${value}px`) element.style.setProperty(name, `${value}px`); };
      set("--split-panes-h", height);
      set("--split-up", up);
      set("--split-left", left);
      set("--split-down", Math.round(below));
      // Ingen dubbel rullning (beslut 2026-12-11: "Jag vill inte ha dubbelscroll"): while the two panes stand beside each other
      // the window itself has nothing to scroll and shows no scrollbar – only the panes scroll, with the thin line. The page
      // says so on <html> (data-panes), with the width its scrollbar had (the top bar keeps its buttons where they were).
      const html = document.documentElement;
      const content = element.querySelector<HTMLElement>(":scope > .split-panes > .split-pane-content");
      const two = Boolean(content && window.getComputedStyle(content).overflowY === "auto");
      if (two) {
        openPanes();
        // After the attribute: the window is as wide as it will be.
        const right = Math.max(0, Math.round(html.clientWidth - element.getBoundingClientRect().right));
        set("--split-right", right);
      } else if (html.dataset.panes === "1") clearPanes();
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(document.body);
    const column = element.querySelector<HTMLElement>(":scope > .split-panes > .split-pane-list");
    if (column) observer?.observe(column);
    // What stands over the panes may come and go (a notice closed): everything they are inside is watched, so no gap is left.
    for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) observer?.observe(node);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); clearPanes(); };
  }, []);
  return <div ref={wrap} className="split-panes-wrap">
    <div className="split-pane split-panes" data-chosen={chosen ? "" : undefined} data-folded={folded && rail ? "" : undefined} data-testid={testId} style={listWidth ? { "--list-w": `${listWidth}px` } as CSSProperties : undefined}>
      <div className="split-pane-list min-w-0" data-testid="split-panes-list">
        {rail ? <div className="split-panes-rail" data-testid="split-panes-rail">{rail}</div> : null}
        <div className="split-panes-full">{list}</div>
        {edge}
      </div>
      <div ref={contentRef} className="split-pane-content thin-scroll min-w-0" data-testid="split-panes-content"><InSplitPanesContext.Provider value>{children}</InSplitPanesContext.Provider></div>
    </div>
  </div>;
}

/**
 * The list of a SplitPane: one row per area, the whole row the link (with the row arrow), its soft icon and its status as in
 * `HubCards` (a round pill and one line). The open area has a quiet tint, never a stripe (2026-11-02). `description` (Nyheter,
 * 2026-11-21) is an optional short text of at most two lines under the title, for a list whose rows are read before they are opened.
 *
 * `selection` (Inlägg, Ta bort markerade, 2026-11-28): a checkbox before every row that has a `selectId`, Markera alla in
 * the list's head and the list's own bulk buttons (`actions`) beside it while something is marked – the same rules as the
 * papperskorgar's flerval (lib/kfid/bulk-selection.ts). The box is its own 44 px target beside the row's link, never inside it;
 * Esc clears the marks.
 */
export type SplitPaneSelection = { selected: readonly string[]; onChange: (next: string[]) => void; actions?: ReactNode };
/** One row of a SplitPaneNav: the whole row the link. */
export type SplitPaneNavItem = { href: string; title: string; description?: string; icon: LucideIcon; testId?: string; current: boolean; status?: HubCardStatus | null; selectId?: string;
  /** Small marks after the status line (Inlägg, 2026-12-03: the publication's channels). */
  marks?: ReactNode };
/**
 * A group in a SplitPaneNav (Inlägg, Grupper, 2026-12-01): a row that folds out to its own rows (`children`, drawn by the
 * page – for example a list the person reorders by dragging, each row a `SplitPaneNavRow`). Its box marks every row of the group
 * (`selectIds`); the row itself is a button that folds it, with the group's status as a row has it.
 */
export type SplitPaneNavGroup = { group: true; key: string; title: string; icon: LucideIcon; testId?: string; status?: HubCardStatus | null; open: boolean; onToggle: () => void; selectIds: readonly string[]; children: ReactNode; marks?: ReactNode };
const isNavGroup = (item: SplitPaneNavItem | SplitPaneNavGroup): item is SplitPaneNavGroup => "group" in item;

/** The pill width every row of one list shares, so the dates beside the pills stand in one line. */
export function splitPanePillWidth(items: readonly { status?: HubCardStatus | null }[]): CSSProperties | undefined {
  const chars = Math.max(0, ...items.map((item) => (item.status === undefined ? 0 : (item.status?.label ?? "Hämtar…").length)));
  return chars ? { minWidth: `calc(${chars}ch + 1rem)` } : undefined;
}

function NavStatus({ status, pillWidth, marks }: { status: HubCardStatus | null; pillWidth?: CSSProperties; marks?: ReactNode }) {
  return <span className="mt-1 flex min-w-0 items-center gap-2 text-xs" data-testid="split-pane-status">
    <span className={cn("inline-flex h-5 shrink-0 items-center justify-center rounded-full border px-2 text-xs font-medium", indicatorBadge(status?.tone ?? "neutral"))} style={pillWidth}>{status?.label ?? "Hämtar…"}</span>
    {status?.detail ? <span className="min-w-0 truncate text-muted-foreground" title={status.detail}>{status.detail}</span> : null}
    {marks}
  </span>;
}

/**
 * One row of a SplitPaneNav, also for a page that draws a group's rows itself: the box (with `selection`), the link with the soft
 * icon, the title, the status and the row arrow. `keepScroll`: opening the row keeps the page where it is (Inlägg,
 * 2026-12-01). `handle` goes before the box (a drag handle), and `itemRef`/`style` let a sortable list move the row.
 */
export function SplitPaneNavRow({ item, area, selection, pillWidth, keepScroll = false, handle, itemRef, style, className, indent = false }: {
  item: SplitPaneNavItem; area: PanelArea; selection?: SplitPaneSelection; pillWidth?: CSSProperties; keepScroll?: boolean;
  handle?: ReactNode; itemRef?: (node: HTMLLIElement | null) => void; style?: CSSProperties; className?: string;
  /** A row inside a group: drawn a step in. */
  indent?: boolean;
}) {
  return <li ref={itemRef} style={style} className={cn((selection || handle) && "flex items-stretch", indent && "pl-3", className)}>
    {handle}
    {selection && item.selectId ? <label className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center pl-1.5" data-testid={item.testId ? `${item.testId}-select` : undefined}>
      <Checkbox aria-label={`Markera ${item.title}`} checked={selection.selected.includes(item.selectId)} onCheckedChange={(value) => selection.onChange(toggleOne(selection.selected, item.selectId!, value === true))} />
    </label> : null}
    <Link href={item.href} scroll={keepScroll ? false : undefined} data-keep-scroll={keepScroll ? "" : undefined} aria-current={item.current ? "page" : undefined}
      className={cn("touch-target flex items-center gap-3 px-3 py-2.5 transition-colors first:rounded-t-lg hover:bg-[var(--surface-hover)]", (selection || handle) && "min-w-0 flex-1 pl-1.5 first:rounded-t-none", item.current && "bg-secondary")} data-testid={item.testId}>
      <AreaIcon area={area} icon={item.icon} className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-sm", item.current ? "font-semibold" : "font-medium")}>{item.title}</span>
        {item.description ? <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]" data-testid="split-pane-description">{item.description}</span> : null}
        {item.status !== undefined ? <NavStatus status={item.status} pillWidth={pillWidth} marks={item.marks} /> : null}
      </span>
      <RowChevron />
    </Link>
  </li>;
}

export function SplitPaneNav({ label, area, items, selection, keepScroll = false }: { label: string; area: PanelArea; items: (SplitPaneNavItem | SplitPaneNavGroup)[];
  selection?: SplitPaneSelection;
  /** Opening a row keeps the page where it is (no jump to the top). */
  keepScroll?: boolean }) {
  const ids = selection ? items.flatMap((item) => (isNavGroup(item) ? [...item.selectIds] : item.selectId ? [item.selectId] : [])) : [];
  // Every pill as wide as the list's longest (2026-11-29): Utkast and Publicerat end at the same place, so the dates beside
  // them stand in one straight line.
  const pillWidth = splitPanePillWidth(items);
  return <nav aria-label={label} className="rounded-lg border bg-card" data-testid="split-pane-nav" onKeyDown={selection ? (event) => { if (event.key === "Escape" && selection.selected.length) selection.onChange([]); } : undefined}>
    {/* The list's own head row (ärende #14): Markera alla only with more than one row to mark, the buttons beside it once something is marked. */}
    {selection ? <ListSelectHead ids={ids} selected={selection.selected} onChange={selection.onChange} actions={selection.actions} className="border-b" testId="split-pane-select" allTestId="split-pane-select-all" /> : null}
    <ul className="divide-y">
      {items.map((item) => isNavGroup(item) ? <NavGroupRow key={`group:${item.key}`} group={item} area={area} selection={selection} pillWidth={pillWidth} />
        : <SplitPaneNavRow key={item.href} item={item} area={area} selection={selection} pillWidth={pillWidth} keepScroll={keepScroll} />)}
    </ul>
  </nav>;
}

function NavGroupRow({ group, area, selection, pillWidth }: { group: SplitPaneNavGroup; area: PanelArea; selection?: SplitPaneSelection; pillWidth?: CSSProperties }) {
  const marked = selection ? selectionState(selection.selected, [...group.selectIds]) : "none";
  const listId = `split-pane-group-${group.key}`;
  return <li data-testid={group.testId ? `${group.testId}-item` : undefined}>
    <div className={cn(selection && "flex items-stretch")}>
      {selection && group.selectIds.length ? <label className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center pl-1.5" data-testid={group.testId ? `${group.testId}-select` : undefined}>
        <Checkbox aria-label={`Markera alla i ${group.title}`} checked={marked === "all" ? true : marked === "some" ? "indeterminate" : false}
          onCheckedChange={(value) => selection.onChange(toggleAllOnPage(selection.selected, [...group.selectIds], value === true || marked === "none"))} />
      </label> : null}
      <button type="button" aria-expanded={group.open} aria-controls={listId} onClick={group.onToggle}
        className={cn("touch-target flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-[var(--surface-hover)]", selection && "min-w-0 flex-1 pl-1.5")} data-testid={group.testId}>
        <AreaIcon area={area} icon={group.icon} className="shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{group.title}</span>
          {group.status !== undefined ? <NavStatus status={group.status} pillWidth={pillWidth} marks={group.marks} /> : null}
        </span>
        <ChevronRight aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", group.open && "rotate-90")} />
      </button>
    </div>
    {group.open ? <div id={listId} className="border-t">{group.children}</div> : null}
  </li>;
}

/**
 * Tillbaka in a page's head (one template for page tops, 2026-11-02): an outline button with the same left arrow everywhere (the
 * one of "Tillbaka till …", use-return-to.tsx), in the action group before the page's Spara. A link with `href`, a button with `onClick`.
 */
export function PageBackButton({ href, onClick, label = "Tillbaka", title, testId, ...rest }: { href?: string; onClick?: () => void; label?: string; title?: string; testId?: string } & Record<`data-${string}`, string | undefined>) {
  const content = <><ArrowLeft aria-hidden="true" />{label}</>;
  if (href) return <Button asChild variant="outline"><Link href={href} title={title} data-testid={testId} {...rest}>{content}</Link></Button>;
  return <Button type="button" variant="outline" onClick={onClick} title={title} data-testid={testId} {...rest}>{content}</Button>;
}
