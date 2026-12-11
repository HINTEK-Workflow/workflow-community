"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { DropdownMenu } from "radix-ui";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { tabsInRow } from "@/lib/workflow/tabs-in-row";

export type InPageTab<K extends string> = { key: K; label: string; icon: LucideIcon;
  /** A small word after the label, e.g. "Förslag" on a tab that is only a proposal on the dev server (Bildkarta, 2026-12-04). */
  badge?: string };

/**
 * One look for every tab row (page tops, 2026-11-02; Planering's row is the reference): the row under the heading with its line
 * and the pills. `SectionTabs` (with addresses), `InPageTabs` (without) and Översikt's tabs all draw it from here.
 */
export const TAB_ROW_CLASS = "mb-6 w-full border-b pb-4";
export const TAB_PILLS_CLASS = "-my-1 min-w-0 flex-nowrap gap-1.5 overflow-x-auto px-px py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
export const tabPillClass = (here: boolean) => cn("touch-target flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/40",
  here ? "shrink-0 border-primary/30 bg-secondary font-medium text-secondary-foreground ring-1 ring-primary/15" : "min-w-0 shrink border-border text-muted-foreground hover:border-primary/40 hover:text-foreground");
export const tabIconClass = (here: boolean) => cn("size-4 shrink-0", here && "text-primary");


/**
 * Flikar inne på en sida, utan adress (2026-11-02): a select on a phone, a row of pills from 640 px, arrow keys between the
 * tabs. Moved here from Egenkontroll with the same look. `SectionTabs` is built on `?view=` and router links, so a page
 * without the shell uses this. `idBase` ties the tabs to a `role="tabpanel"` with the id `<idBase>-panel`.
 * Since 2026-12-05 the names are never cut: the tabs that do not fit go under Mer (`tabsInRow`), measured from a hidden copy of the row.
 */
export function InPageTabs<K extends string>({ label, tabs, current, onSelect, idBase, testId, tabTestId, className }: { label: string; tabs: readonly InPageTab<K>[]; current: K; onSelect: (tab: K) => void; idBase?: string; testId?: string;
  /** A test id per tab (the machine card in Underhåll keeps its maintenance-tab-<name>, 2026-12-01). */
  tabTestId?: (key: K) => string;
  /**
   * In place of the row's own line and margins (TAB_ROW_CLASS), for a row that stands inside a bar which already has them – the
   * floors in Ritläget's bar (2026-12-10). The pills and their behaviour are the same.
   */
  className?: string }) {
  const refs = useRef(new Map<K, HTMLButtonElement | null>());
  const row = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const currentIndex = tabs.findIndex((tab) => tab.key === current);
  // Until measured every tab stands (the first draw is the same on the server and in the browser).
  const [shown, setShown] = useState<number[] | null>(null);
  const focusAfter = useRef<K | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const pills = measure.current ? [...measure.current.children] as HTMLElement[] : [];
      if (!row.current || pills.length !== tabs.length + 1) return;
      const widths = pills.slice(0, tabs.length).map((pill) => pill.getBoundingClientRect().width);
      const more = pills[tabs.length].getBoundingClientRect().width;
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
  const content = (tab: InPageTab<K>, here: boolean) => <>
    <tab.icon className={tabIconClass(here)} aria-hidden="true" /><span>{tab.label}</span>
    {tab.badge ? <span className={cn("shrink-0 rounded-full px-1.5 text-[10px] font-medium leading-4", indicatorBadge("warning"))}>{tab.badge}</span> : null}
  </>;
  const morePill = (props: Record<string, unknown> = {}) => <button type="button" className={cn(tabPillClass(false), "shrink-0")} {...props}>
    <span>Mer</span><ChevronDown className="size-4 shrink-0" aria-hidden="true" />
  </button>;

  return <div className={className ?? TAB_ROW_CLASS} data-testid={testId}>
    <label className="block sm:hidden">
      <span className="sr-only">{label}</span>
      <select className="form-select" aria-label={label} value={current} onChange={(event) => onSelect(event.target.value as K)}>
        {tabs.map((tab) => <option key={tab.key} value={tab.key}>{tab.badge ? `${tab.label} (${tab.badge.toLowerCase()})` : tab.label}</option>)}
      </select>
    </label>
    <div ref={row} className="relative hidden min-w-0 items-center gap-1.5 sm:flex">
      {/* The hidden copy the widths are read from: every pill whole, and Mer. It has no size of its own and clips what it holds, so
          it never makes the page wider than the screen (N3 0.99.2: "runs out sideways"); the pills inside keep their own widths. */}
      <div ref={measure} aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0 flex h-0 w-0 gap-1.5 overflow-hidden" data-testid={testId ? `${testId}-measure` : undefined}>
        {tabs.map((tab) => <span key={tab.key} className={cn(tabPillClass(tab.key === current), "shrink-0")}>{content(tab, tab.key === current)}</span>)}
        {morePill({ tabIndex: -1 })}
      </div>
      <div role="tablist" aria-label={label} className={cn("flex", TAB_PILLS_CLASS)}>
        {tabs.map((tab, index) => inRow.includes(index) ? <button key={tab.key} ref={(element) => { refs.current.set(tab.key, element); }} type="button" role="tab" id={idBase ? `${idBase}-tab-${tab.key}` : undefined} aria-controls={idBase ? `${idBase}-panel` : undefined} aria-selected={tab.key === current} tabIndex={tab.key === current ? 0 : -1} onClick={() => onSelect(tab.key)} onKeyDown={(event) => move(event, index)} data-testid={tabTestId?.(tab.key)}
          className={cn(tabPillClass(tab.key === current), "shrink-0")}>
          {content(tab, tab.key === current)}
        </button> : null)}
      </div>
      {under.length ? <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>{morePill({ "aria-label": `Fler flikar: ${under.map((tab) => tab.label).join(", ")}`, "data-testid": testId ? `${testId}-more` : undefined })}</DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={8} className="z-50 min-w-48 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md" data-testid={testId ? `${testId}-more-menu` : undefined}>
            {under.map((tab) => <DropdownMenu.Item key={tab.key} onSelect={() => onSelect(tab.key)} data-testid={tabTestId?.(tab.key)}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded px-3 py-2 text-sm outline-none focus:bg-muted">
              {content(tab, false)}
            </DropdownMenu.Item>)}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root> : null}
    </div>
  </div>;
}
