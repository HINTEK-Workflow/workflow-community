"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { DropdownMenu } from "radix-ui";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { tabsInRow } from "@/lib/workflow/tabs-in-row";
import { MENU_MIRRORED, useMenuParts } from "@/features/workflow/menu-parts";

export type InPageTab<K extends string> = { key: K; label: string; icon: LucideIcon;
  /** A small word after the label, e.g. "Förslag" on a tab that is only a proposal on the dev server (Bildkarta, 2026-12-04). */
  badge?: string;
  /** The name the row is measured with when it differs from the label: a count still on its way keeps its room ("Ronder (0)"), so the
   *  tabs after it do not move under Mer when it comes (2026-12-16, Bildkarta jumped). */
  measure?: string;
  /** The tab's own figure after its name (Notiser, 2026-12-21), as Översikt's chips: a slot of one width from the start, hidden until the
   *  figure is known (null) or nothing (0), so the tabs never move when it comes. Over 99 it says 99+. */
  count?: number | null };
const countText = (count: number) => count > 99 ? "99+" : String(count);

/**
 * One look for every row of tabs (2026-12-14, replaces the button corners of 2026-12-12): plain text, the open tab in the brand
 * blue with a 2 px blue line under it, the others muted and darker under the pointer, and one thin grey line under the whole row – no
 * frame and no background. As high as a button and a field (`--control-h`: 34 px, 44 px on touch and under 1024 px). Every tab has the
 * same weight and the line's room is always there, so nothing moves when the tab changes. The grey line is drawn inside the row
 * (an inset shadow), so the blue one lies on it and no row gets higher.
 * `SectionTabs` (with addresses), `InPageTabs` (without), Översikt's tabs and Underhåll's views all draw it from here. A filter over a
 * list and a choice in a card are buttons, not tabs: `choiceButtonClass`.
 */
export const TAB_LINE_CLASS = "sm:shadow-[inset_0_-1px_0_var(--border)]";
export const TAB_ROW_CLASS = cn("mb-6 w-full max-sm:border-b max-sm:pb-4", TAB_LINE_CLASS);
export const TAB_LIST_CLASS = "min-w-0 flex-nowrap gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
export const tabClass = (here: boolean) => cn("touch-target flex h-[var(--control-h)] items-center gap-1.5 whitespace-nowrap border-b-2 px-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
  here ? "shrink-0 border-primary text-primary" : "min-w-0 shrink border-transparent text-muted-foreground hover:text-foreground");
export const TAB_ICON_CLASS = "size-4 shrink-0";

/** A choice that is not a tab (Notiser's filters, the two systems in the installation card): a button with the ordinary corners, the chosen one filled. */
export const choiceButtonClass = (here: boolean) => cn("touch-target flex h-[var(--control-h)] items-center gap-1.5 whitespace-nowrap rounded-md border px-3 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/40",
  here ? "shrink-0 border-primary/30 bg-secondary font-medium text-secondary-foreground ring-1 ring-primary/15" : "min-w-0 shrink border-border text-muted-foreground hover:border-primary/40 hover:text-foreground");

/**
 * Flikar inne på en sida, utan adress (2026-11-02): a select on a phone, the row of tabs from 640 px, arrow keys between the
 * tabs. Moved here from Egenkontroll with the same look. `SectionTabs` is built on `?view=` and router links, so a page
 * without the shell uses this. `idBase` ties the tabs to a `role="tabpanel"` with the id `<idBase>-panel`.
 * Since 2026-12-05 the names are never cut: the tabs that do not fit go under Mer (`tabsInRow`), measured from a hidden copy of the row.
 */
export function InPageTabs<K extends string>({ label, tabs, current, onSelect, idBase, testId, tabTestId, className, onIntent, inMenu = false }: { label: string; tabs: readonly InPageTab<K>[]; current: K; onSelect: (tab: K) => void; idBase?: string; testId?: string;
  /** A test id per tab (the machine card in Underhåll keeps its maintenance-tab-<name>, 2026-12-01). */
  tabTestId?: (key: K) => string;
  /**
   * In place of the row's own margins (TAB_ROW_CLASS), for a row that stands inside something which already has them – the
   * floors in Ritläget's bar (2026-12-10). The tabs, their line and their behaviour are the same.
   */
  className?: string;
  /** The pointer rests on a tab or it has the focus, null when not: what the tab reads can be fetched ahead (useReadIntent). */
  onIntent?: (tab: K | null) => void;
  /** The page's own parts (2026-12-15): under Mer and Installation the sub-menu shows them (features/workflow/menu-parts.tsx). */
  inMenu?: boolean }) {
  const mirrored = useMenuParts(inMenu ? { label, items: tabs.map((tab) => ({ key: tab.key, label: tab.label, ...(tabTestId ? { testId: tabTestId(tab.key) } : {}) })), current } : null, (key) => onSelect(key as K));
  const refs = useRef(new Map<K, HTMLButtonElement | null>());
  const row = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const currentIndex = tabs.findIndex((tab) => tab.key === current);
  // Until measured every tab stands (the first draw is the same on the server and in the browser).
  const [shown, setShown] = useState<number[] | null>(null);
  const focusAfter = useRef<K | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const drawn = measure.current ? [...measure.current.children] as HTMLElement[] : [];
      if (!row.current || drawn.length !== tabs.length + 1) return;
      const widths = drawn.slice(0, tabs.length).map((tab) => tab.getBoundingClientRect().width);
      const more = drawn[tabs.length].getBoundingClientRect().width;
      const next = tabsInRow(widths, row.current.clientWidth, more, currentIndex);
      setShown((before) => before && before.length === next.length && before.every((value, index) => value === next[index]) ? before : next);
    };
    place();
    if (typeof ResizeObserver === "undefined" || !row.current) return;
    const observer = new ResizeObserver(place);
    observer.observe(row.current);
    return () => observer.disconnect();
  }, [tabs, currentIndex]);

  useLayoutEffect(() => {
    if (focusAfter.current) { refs.current.get(focusAfter.current)?.focus(); focusAfter.current = null; }
  });

  const move = (event: KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length].key;
    // The tab may stand under Mer: it comes into the row as the open one, and gets the focus once drawn.
    focusAfter.current = next;
    onSelect(next);
  };
  const inRow = shown ?? tabs.map((_, index) => index);
  const under = tabs.filter((_, index) => !inRow.includes(index));
  const content = (tab: InPageTab<K>, measured = false) => <>
    <tab.icon className={TAB_ICON_CLASS} aria-hidden="true" /><span>{measured ? tab.measure ?? tab.label : tab.label}</span>
    {tab.badge ? <span className={cn("shrink-0 rounded-full px-1.5 text-xs font-medium leading-4", indicatorBadge("warning"))}>{tab.badge}</span> : null}
    {tab.count === undefined ? null : <span className={cn("inline-block min-w-[2.25rem] shrink-0 rounded-full bg-muted px-1.5 text-center text-xs tabular-nums", !tab.count && "invisible")} title={tab.count ? String(tab.count) : undefined} aria-hidden={tab.count ? undefined : true}>{countText(tab.count ?? 0)}</span>}
  </>;
  const moreTab = (props: Record<string, unknown> = {}) => <button type="button" className={cn(tabClass(false), "shrink-0")} {...props}>
    <span>Mer</span><ChevronDown className="size-4 shrink-0" aria-hidden="true" />
  </button>;

  return <div className={cn(className ? cn(className, TAB_LINE_CLASS) : TAB_ROW_CLASS, mirrored && MENU_MIRRORED)} data-testid={testId}>
    <label className="block sm:hidden">
      <span className="sr-only">{label}</span>
      <select className="form-select" aria-label={label} value={current} onChange={(event) => onSelect(event.target.value as K)}>
        {tabs.map((tab) => <option key={tab.key} value={tab.key}>{tab.badge ? `${tab.label} (${tab.badge.toLowerCase()})` : tab.count ? `${tab.label} (${countText(tab.count)})` : tab.label}</option>)}
      </select>
    </label>
    <div ref={row} className="relative hidden min-w-0 flex-1 items-center gap-1 sm:flex">
      {/* The hidden copy the widths are read from: every tab whole, and Mer. It has no size of its own and clips what it holds, so
          it never makes the page wider than the screen (N3 0.99.2: "runs out sideways"); the tabs inside keep their own widths. */}
      <div ref={measure} aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0 flex h-0 w-0 gap-1 overflow-hidden" data-tabs-measure="" data-testid={testId ? `${testId}-measure` : undefined}>
        {tabs.map((tab) => <span key={tab.key} className={cn(tabClass(tab.key === current), "shrink-0")}>{content(tab, true)}</span>)}
        {moreTab({ tabIndex: -1 })}
      </div>
      <div role="tablist" aria-label={label} className={cn("flex", TAB_LIST_CLASS)}>
        {tabs.map((tab, index) => inRow.includes(index) ? <button key={tab.key} ref={(element) => { refs.current.set(tab.key, element); }} type="button" role="tab" id={idBase ? `${idBase}-tab-${tab.key}` : undefined} aria-controls={idBase ? `${idBase}-panel` : undefined} aria-selected={tab.key === current} tabIndex={tab.key === current ? 0 : -1} onClick={() => onSelect(tab.key)} onKeyDown={(event) => move(event, index)} {...(onIntent ? { onMouseEnter: () => onIntent(tab.key), onMouseLeave: () => onIntent(null), onFocus: () => onIntent(tab.key), onBlur: () => onIntent(null) } : {})} data-testid={tabTestId?.(tab.key)}
          className={cn(tabClass(tab.key === current), "shrink-0")}>
          {content(tab)}
        </button> : null)}
      </div>
      {under.length ? <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>{moreTab({ "aria-label": `Fler flikar: ${under.map((tab) => tab.label).join(", ")}`, "data-testid": testId ? `${testId}-more` : undefined })}</DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={8} className="z-50 min-w-48 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md" data-testid={testId ? `${testId}-more-menu` : undefined}>
            {under.map((tab) => <DropdownMenu.Item key={tab.key} onSelect={() => onSelect(tab.key)} data-testid={tabTestId?.(tab.key)}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded px-3 py-2 text-sm outline-none focus:bg-muted">
              {content(tab)}
            </DropdownMenu.Item>)}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root> : null}
    </div>
  </div>;
}
