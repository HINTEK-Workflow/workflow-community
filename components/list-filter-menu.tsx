"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { DropdownMenu } from "radix-ui";
import { ArrowUpDown, Check, ChevronDown } from "lucide-react";
import { ListSearch } from "@/components/list-search";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { placeLine, type ViewsMode } from "@/lib/workflow/tabs-in-row";

/**
 * Listans filter som menyer (2026-12-22, Arbetsordrar first and then the model for every list with search, Rader | Kort
 * and Förhandsvisning): each extra filter and the sort is a button that folds out a menu like Mer under the status chips, never
 * the browser's own select. They stand beside the search all together or not at all (2026-12-23): as soon as the list needs
 * Mer – a status chip or a filter has no room – every filter and the sort go under that one Mer, the status chips' Mer in the row
 * above ("jag vill inte ha två mer"), or at the end of the search's line where the list has no chips. Never onto a new line, and
 * never some beside the search and some under Mer (lib/workflow/tabs-in-row.ts placeLine). Mer stands out when a filter is chosen.
 */

/** One filter: its name, the choices (the first is "all") and what is chosen. The trigger carries `testId` and `data-value`. */
export type ListMenuFilter = {
  key: string; label: string; value: string; options: readonly { value: string; label: string }[];
  onChange: (value: string) => void; testId?: string;
  /** The sort: always set, shown with its own icon and never counted as a chosen filter. */
  sort?: boolean;
};

const ITEM = "flex min-h-11 cursor-pointer items-center gap-2 rounded px-3 py-2 text-sm outline-none data-[highlighted]:bg-muted focus:bg-muted";
/** The same window as Mer's under the status chips. */
export const FILTER_MENU_CONTENT = "z-50 max-h-[min(70vh,32rem)] min-w-48 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md";
/** A group's name in Mer. */
export const FILTER_MENU_LABEL = "px-3 pb-1 pt-2 text-xs font-medium text-muted-foreground";

/** A filter that narrows the list (not "all"; the sort never counts). */
export const filterChosen = (filter: ListMenuFilter) => !filter.sort && filter.value !== (filter.options[0]?.value ?? "");
const optionLabel = (filter: ListMenuFilter) => filter.options.find((option) => option.value === filter.value)?.label ?? filter.options[0]?.label ?? "";
/** A filter's name in Mer and in Mer's accessible name, with the choice when one is made. */
export const filterName = (filter: ListMenuFilter) => filter.sort ? "Sortera" : filterChosen(filter) ? `${filter.label} ${optionLabel(filter)}` : filter.label;
/** What the button says: the filter's name while it is "all", else the choice; the sort says its choice. */
const triggerText = (filter: ListMenuFilter) => filter.sort || filterChosen(filter) ? optionLabel(filter) : filter.label;

function TriggerFace({ filter, text }: { filter: ListMenuFilter; text: string }) {
  return <>{filter.sort ? <ArrowUpDown aria-hidden="true" /> : null}<span className="truncate">{text}</span><ChevronDown aria-hidden="true" className="opacity-70" /></>;
}

function Choices({ filter }: { filter: ListMenuFilter }) {
  return <DropdownMenu.RadioGroup value={filter.value} onValueChange={filter.onChange} data-testid={filter.testId ? `${filter.testId}-menu` : undefined}>
    {filter.options.map((option) => <DropdownMenu.RadioItem key={option.value} value={option.value} data-value={option.value} className={ITEM}>
      <span className="min-w-0 flex-1">{option.label}</span>
      <DropdownMenu.ItemIndicator className="shrink-0 text-primary"><Check className="size-4" aria-hidden="true" /></DropdownMenu.ItemIndicator>
    </DropdownMenu.RadioItem>)}
  </DropdownMenu.RadioGroup>;
}

/** The filters under Mer, each under its own name; `separated`: a line before the first, after the status chips. */
export function FilterGroups({ filters, separated = false }: { filters: readonly ListMenuFilter[]; separated?: boolean }) {
  return <>{filters.map((filter, index) => <div key={filter.key} role="none">
    {index || separated ? <DropdownMenu.Separator className="my-1 h-px bg-border" /> : null}
    <DropdownMenu.Label className={FILTER_MENU_LABEL}>{filter.sort ? "Sortera" : filter.label}</DropdownMenu.Label>
    <Choices filter={filter} />
  </div>)}</>;
}

/** One filter as a button with its menu. 34 px like the search beside it; a chosen filter stands out as a chosen status chip. */
export function FilterMenu({ filter }: { filter: ListMenuFilter }) {
  return <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>
      <Button type="button" variant={filterChosen(filter) ? "secondary" : "outline"} className="shrink-0 font-normal" aria-label={`${filter.sort ? "Sortera" : filter.label}: ${optionLabel(filter)}`}
        data-testid={filter.testId} data-value={filter.value} data-list-filter={filter.key}><TriggerFace filter={filter} text={triggerText(filter)} /></Button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content align="start" sideOffset={8} collisionPadding={8} className={FILTER_MENU_CONTENT}><Choices filter={filter} /></DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>;
}

/** Mer at the end of the search's line, for a list without status chips. */
function FilterMore({ filters, testId }: { filters: readonly ListMenuFilter[]; testId: string }) {
  return <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>
      <Button type="button" variant={filters.some(filterChosen) ? "secondary" : "outline"} className="shrink-0 font-normal" data-filter-more="" data-testid={`${testId}-filter-more`}
        aria-label={`Mer: ${filters.map(filterName).join(", ")}`}>Mer<ChevronDown aria-hidden="true" className="opacity-70" /></Button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content align="end" sideOffset={8} collisionPadding={8} className={FILTER_MENU_CONTENT} data-filter-more-menu=""><FilterGroups filters={filters} /></DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>;
}

/**
 * The search's line with the filters as menus, on one line at every width that has room for it (2026-12-22: "se till att
 * knappar och fält hamnar på ett snyggt sätt"). In order, as the line narrows: the filters go under Mer, all at once; then the
 * views (Rader | Kort, Förhandsvisning) show their icons alone; only where even the search and the icons do not fit (a phone) do
 * the views take a line of their own under the search, at the right. The search keeps the rest of the line. `onFit`: the list's
 * status chips hold Mer, and this line tells them whether its filters fit; without it the line has its own Mer. `under`: the chips
 * need Mer themselves, so the filters go there too, also where they would fit here.
 */
export function MenuFilterRow({ search, filters, views, testId, onFit, under = false }: {
  search?: { label: string; placeholder: string; value: string; onChange: (value: string) => void; testId?: string; onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void };
  filters: readonly ListMenuFilter[];
  /** The views, with their names or (`compact`) as icons; `measured`: the invisible copy that gives the width, with no test ids. */
  views: (compact: boolean, measured: boolean) => ReactNode;
  testId: string; onFit?: (fit: boolean) => void; under?: boolean;
}) {
  const row = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  // Until measured every filter stands and the views have their names (the first draw is the same on the server and in the browser).
  const [layout, setLayout] = useState<{ fit: boolean; mode: ViewsMode } | null>(null);
  // Each filter is measured with its longest text, so choosing does not move the others.
  const names = filters.map((filter) => [filter.label, ...filter.options.map((option) => option.label)].join("/")).join("|");
  useLayoutEffect(() => {
    const place = () => {
      const box = measure.current;
      if (!row.current || !box) return;
      const width = (selector: string) => [...box.querySelectorAll<HTMLElement>(selector)].map((item) => item.getBoundingClientRect().width);
      const widths = width("[data-measure-filter]");
      const [named = 0] = width("[data-measure-views=named]");
      const [icons = 0] = width("[data-measure-views=icons]");
      const next = placeLine({ line: row.current.clientWidth, named, icons, widths, search: Boolean(search) });
      setLayout((before) => before && before.mode === next.mode && before.fit === next.fit ? before : next);
    };
    place();
    if (typeof ResizeObserver === "undefined" || !row.current) return;
    const observer = new ResizeObserver(place);
    observer.observe(row.current);
    if (measure.current) observer.observe(measure.current);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `names` stands for the filters' texts.
  }, [names, Boolean(search)]);
  const mode = layout?.mode ?? "named";
  const fit = layout?.fit ?? true;
  useLayoutEffect(() => { onFit?.(fit); }, [fit, onFit]);
  const inRow = fit && !under;
  const look = cn(buttonVariants({ variant: "outline" }), "shrink-0 font-normal");
  const stacked = mode === "stacked";
  return <div ref={row} className={cn("relative flex min-w-0 items-start gap-2", stacked && "flex-wrap")} data-testid="list-toolbar-search-row" data-filter-menus="" data-views-mode={mode}>
    {/* The invisible copies that give the widths: each filter with its longest text, and the views with names and as icons. */}
    <div ref={measure} aria-hidden="true" inert className="pointer-events-none invisible absolute left-0 top-0 flex h-0 w-0 gap-2 overflow-hidden" data-filters-measure="">
      {filters.map((filter) => {
        const longest = [filter.label, ...filter.options.map((option) => option.label)].reduce((a, b) => b.length > a.length ? b : a, "");
        return <span key={filter.key} className={look} data-measure-filter=""><TriggerFace filter={filter} text={longest} /></span>;
      })}
      <span className="flex w-max shrink-0 items-center gap-2" data-measure-views="named">{views(false, true)}</span>
      <span className="flex w-max shrink-0 items-center gap-2" data-measure-views="icons">{views(true, true)}</span>
    </div>
    <div className={cn("list-toolbar-part flex min-w-0 items-center gap-2", stacked ? "basis-full" : "flex-1")}>
      {search ? <ListSearch {...search} /> : null}
      {inRow ? filters.map((filter) => <FilterMenu key={filter.key} filter={filter} />) : null}
      {!onFit && !inRow && filters.length ? <FilterMore filters={filters} testId={testId} /> : null}
    </div>
    <div className="list-toolbar-part ml-auto flex min-w-0 shrink-0 items-center gap-2 empty:hidden" data-testid="list-toolbar-views">{views(mode !== "named", false)}</div>
  </div>;
}
