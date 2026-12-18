"use client";

import Link from "next/link";
import { RowChevron } from "@/components/row-chevron";
import { useCallback, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { CalendarDays, ChevronRight, Columns3, GanttChart, LayoutGrid, Rows3, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { ListPreviewToggle } from "@/components/list-preview";
import { useListSplit } from "@/components/list-split-context";
import { ListSearch } from "@/components/list-search";
import { ListGroup, ListRow, NativePickerRow, NativeSearch, NativeSegmented } from "@/components/native/list";
import { NativeSheet } from "@/components/native/sheet";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { indicatorBadge, type IndicatorTone } from "@/features/workflow/indicator-tone";
import { ListToolbar } from "@/components/page-shell";
import { useAddressEntryState } from "@/components/use-address-filter";
import { cn } from "@/lib/utils";
import { deviceClass } from "@/lib/workflow/detail-level";
import { chipsAllLast, listChipText, listPrefKey, parseListPrefs } from "@/lib/list-filter";
import { allowedFilter } from "@/lib/url-filters";
import { defaultWorkListView, resolveWorkListScope, WORK_LIST_SCOPE_LABEL, WORK_LIST_VIEW_LABEL, WORK_LIST_VIEWS, type ListView, type WorkListScope, type WorkListView } from "@/lib/workflow/work-list";

/**
 * Den gemensamma toppvisningen (2026-10-31): the filter bar of Uppgifter (features/workflow/work-list.tsx, the model)
 * broken into parts every list uses, in fixed places – row 1 Mina | Alla and the status chips, row 2 the search, extra
 * filters, the sort and Rader | Kort. A part a list has no use for is left out; nothing moves. The phone's level 1 keeps
 * its own pattern (NativeWorkList and the native lists). Pure rules: lib/list-filter.ts.
 */

/**
 * A register's row in Rader (Kunder's row, made shared 2026-11-24 for Egenkontroll's lists): the icon, the name, one line under
 * it, a short fact to the right ("2 projekt", "Nivå 2") and the arrow; the whole row is the link (or the button) that opens the
 * item. Put the rows in `RegisterRows`, the list's frame.
 */
export function RegisterRow({ href, onOpen, label, icon, title, subtitle, aside, badge, testId, data }: {
  href?: string; onOpen?: () => void; label: string; icon: ReactNode; title: string; subtitle?: string; aside?: ReactNode;
  /** A mark before the fact (a warning); kept short. */ badge?: ReactNode; testId?: string; data?: Record<`data-${string}`, string>;
}) {
  const className = "tap-card flex min-h-14 w-full min-w-0 items-center gap-3 px-4 py-2.5 text-left outline-none hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
  // Tillgänglighet (granskningen 2026-11-24, G-29, WCAG 2.5.3 Etikett i namn): the row's name is what it shows – the name first,
  // then the line under it and the fact – and `label` ("Kundkort för …") follows for screen readers only, so a person who says
  // the visible words to a voice control reaches the row. Before, an aria-label replaced the visible text.
  const body = <>
    {icon}
    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{title}</span>{subtitle ? <span className="block truncate text-xs text-muted-foreground" title={subtitle}>{subtitle}</span> : null}</span>
    {badge}
    {aside ? <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{aside}</span> : null}
    <span className="sr-only">, {label}</span>
    <RowChevron />
  </>;
  return <li>{href
    ? <Link href={href} className={className} data-testid={testId} {...data}>{body}</Link>
    : <button type="button" onClick={onOpen} className={className} data-testid={testId} {...data}>{body}</button>}</li>;
}
/** The frame of a register's rows (Kunder's list): a card with dividers; `label` names the list. */
export function RegisterRows({ label, testId, busy, children }: { label: string; testId?: string; busy?: boolean; children: ReactNode }) {
  return <section aria-label={label} className="mt-4 overflow-hidden rounded-xl border bg-card shadow-xs" data-testid={testId} data-list-table=""><ul className="divide-y" aria-busy={busy}>{children}</ul></section>;
}

/** A column of a list's table: its heading, the heading's classes (where it shows: "hidden xl:block"), and `srOnly` for Öppna. */
export type ListTableColumn = { label: string; className?: string; srOnly?: boolean };
/**
 * The last column's one name (2026-12-08: it was Åtgärd, Öppna or Åtgärder from list to list). Öppna when the column only
 * holds the row's way in – the arrow or the action hint (Starta, Fortsätt) of a row that opens as a whole; Åtgärder when it holds
 * buttons of their own (Underhållsplaner's Maskinen and Redigera, Tavlor's menu). Read by screen readers only.
 */
export const LIST_OPEN_COLUMN: ListTableColumn = { label: "Öppna", className: "text-right", srOnly: true };
export const LIST_ACTIONS_COLUMN: ListTableColumn = { label: "Åtgärder", className: "text-right", srOnly: true };
/** A row of a list's table: the grid's gaps and padding, the hover colour – the row adds its own columns (the table's `grid`). */
export const LIST_TABLE_ROW = "grid items-center gap-x-3 gap-y-1.5 px-4 py-3 text-sm transition-colors hover:bg-[var(--surface-hover)]";

/**
 * Rader in a list (Enhetlighet, släpp C, 2026-12-07: "Använd gemensam tabellkomponent med kolumnrubriker", Arbetsordrar is the
 * model): a frame with the heading row in the table's grey – from md, where the columns stand – and the rows under it with dividers.
 * The first column is named after the item (Arbetsorder, Offert, Kund), the last is LIST_OPEN_COLUMN or LIST_ACTIONS_COLUMN. `grid` is the
 * columns from md, the same classes on the heading and on every row (LIST_TABLE_ROW).
 */
export function ListTable({ label, testId, rowsTestId, busy, grid, columns, children, className, fluid = false }: {
  label: string; testId?: string; /** The rows' group, for a test that counts them (Agenter). */ rowsTestId?: string; busy?: boolean; grid: string; columns: readonly ListTableColumn[]; children: ReactNode; className?: string;
  /** The columns follow the table's own width (`@2xl:` in `grid` and in the cells, 42 rem) instead of the window's: a list that can have a preview beside it. */ fluid?: boolean;
}) {
  return <div role="table" aria-label={label} aria-busy={busy} data-testid={testId} data-list-table="" className={cn("overflow-hidden rounded-lg border bg-card", fluid && "@container", className)}>
    <div role="row" data-list-table-head="" data-fluid={fluid || undefined} className={cn("hidden gap-x-3 border-b bg-[var(--table-head)] px-4 py-2 text-xs font-semibold text-muted-foreground", fluid ? "@2xl:grid" : "md:grid", grid)}>
      {columns.map((column) => <span key={column.label} role="columnheader" className={column.className}>{column.srOnly ? <span className="sr-only">{column.label}</span> : column.label}</span>)}
    </div>
    <div role="rowgroup" className="divide-y" data-testid={rowsTestId}>{children}</div>
  </div>;
}

/**
 * A row of a fluid ListTable that opens its thing: the whole row is the link, and beside a preview (components/list-split.tsx) the row of
 * what is shown is marked and keeps its place. `grid` is the table's columns; narrower than that the row has two.
 */
export function ListTableLink({ href, grid, className, children, ...rest }: { href: string; grid: string; className?: string; children: ReactNode; scroll?: boolean } & Record<`data-${string}`, string | undefined>) {
  const split = useListSplit();
  return <Link role="row" href={href} data-work-key={href} data-open-beside={split.openHref === href || undefined}
    className={cn(LIST_TABLE_ROW, "grid-cols-[minmax(0,1fr)_auto] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", grid, className)} {...rest}>{children}</Link>;
}

/**
 * The priority mark of a row or card (Arbetsordrar's Prioritet, 2026-10-06; Avvikelsernas Allvarlighetsgrad since släpp C): a
 * soft pill, red and bold for Akut, amber for Hög, grey otherwise – never a tinted whole row. Without a priority a dash in a column.
 */
export function PriorityBadge({ priority, testId = "work-priority", className }: { priority: { label: string; tone: IndicatorTone } | null | undefined; testId?: string; className?: string }) {
  return priority ? <Badge variant="outline" data-testid={testId} className={cn("max-w-full shrink-0", indicatorBadge(priority.tone), priority.tone === "danger" && "font-semibold", className)}>{priority.label}</Badge> : <span className="text-xs text-muted-foreground">–</span>;
}

/**
 * A single-choice segmented control: a radio group with arrow keys and one tab stop, as high as a button (`--control-h`, 34 px; 44 px on
 * touch and under 1024 px). The one look for a choice between views or periods (ärende #8, 2026-11-26: Nyckeltal Teamet · Jag, Statistik
 * Uppgifter · Projekt, Beteendeanalys's period and grouping, the form preview's Dator · Mobil). A value no option has (a period of one's
 * own) marks none, and the first option then holds the tab stop.
 */
export function Segmented<T extends string>({ label, value, options, onChange, testId }: { label: string; value: T; options: { value: T; label: string; icon?: ReactNode }[]; onChange: (value: T) => void; testId?: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const anyChecked = options.some((option) => option.value === value);
  const move = (event: KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };
  return <div role="radiogroup" aria-label={label} data-testid={testId} className="touch-segments inline-flex h-[var(--control-h)] shrink-0 items-stretch rounded-md border bg-card p-0.5 max-lg:h-11">
    {options.map((option, index) => {
      const checked = option.value === value;
      return <button key={option.value} ref={(element) => { refs.current[index] = element; }} type="button" role="radio" aria-checked={checked} tabIndex={checked || (!anyChecked && index === 0) ? 0 : -1}
        onClick={() => onChange(option.value)} onKeyDown={(event) => move(event, index)}
        className={cn("inline-flex items-center gap-1.5 rounded-[4px] px-2.5 text-[0.8125rem] font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/40 [&_svg]:size-4",
          checked ? "bg-secondary text-secondary-foreground shadow-xs" : "text-muted-foreground hover:bg-secondary/60 hover:text-primary")}>
        {option.icon}{option.label}
      </button>;
    })}
  </div>;
}

/** Mina | Alla – shown only when the person may choose (more than one scope). */
export function ScopeToggle({ value, scopes, onChange, testId }: { value: WorkListScope; scopes: readonly WorkListScope[]; onChange: (scope: WorkListScope) => void; testId?: string }) {
  if (scopes.length < 2) return null;
  return <Segmented label="Mina eller alla" testId={testId} value={value} onChange={onChange} options={scopes.map((scope) => ({ value: scope, label: WORK_LIST_SCOPE_LABEL[scope] }))} />;
}

/** A chip: its value, its word and its count (null while unknown, or where the list gives none). */
export type ListChip<F extends string> = { value: F; label: string; count: number | null };

/**
 * The status choices over a tree in the sub-menu (Underhåll, 2026-12-14): two even columns with the name to the left and the
 * numbers under each other to the right, as wide as the views and the search over them – in the narrow column the wrapping row of
 * `StatusChips` got a ragged edge. Alla stands first here, as the top row of the tree does; with an odd number of choices it has the
 * first line to itself, so no line has a hole. A zero is muted. 28 px on a computer, 44 px on touch; on a
 * phone the same drop-down as StatusChips.
 */
export function StatusGrid<F extends string>({ label, chips: given, value, onChange, testId }: { label: string; chips: readonly ListChip<F>[]; value: F; onChange: (value: F) => void; testId?: string }) {
  const all = given.filter((chip) => chip.value === "all");
  const chips = [...all, ...given.filter((chip) => chip.value !== "all")];
  return <>
    <div className="hidden grid-cols-2 gap-1 sm:grid" role="group" aria-label={label} data-testid={testId}>
      {chips.map((chip, index) => <button key={chip.value} type="button" aria-pressed={value === chip.value} onClick={() => onChange(chip.value)}
        className={cn("flex h-7 min-w-0 items-center justify-between gap-2 rounded-[var(--radius-control)] px-2 text-left text-[.8125rem] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring touch:h-11",
          index === 0 && chips.length % 2 === 1 && "col-span-2", value === chip.value ? "bg-secondary text-secondary-foreground" : "text-foreground hover:bg-muted")}>
        <span className="min-w-0 truncate">{chip.label}</span>
        <span className={cn("shrink-0 tabular-nums", chip.count === null && "invisible", !chip.count && "font-normal text-muted-foreground")} data-testid="status-count">{chip.count ?? 0}</span>
      </button>)}
    </div>
    <select aria-label={label} className="form-select min-w-0 w-full sm:hidden" value={value} onChange={(event) => onChange(event.target.value as F)}>
      {chipsAllLast(given).map((chip) => <option key={chip.value} value={chip.value}>{listChipText(chip.label, chip.count)}</option>)}
    </select>
  </>;
}

/**
 * As high as Mina | Alla beside them (`--control-h`, 2026-12-14; before 28 px), and a row that wraps starts at the top of both.
 * Status chips that wrap from 640 px and a drop-down on a phone: never a sideways scroll (2026-10-02). Stabil
 * sidladdning (2026-10-23): the count has its place before it is known – an invisible "(0)" in the same tabular digits – so
 * the chips wrap the same way before and after the list is read. `counts={false}`: a list that never counts keeps no place.
 */
export function StatusChips<F extends string>({ label, chips: given, value, onChange, testId, counts = true }: { label: string; chips: readonly ListChip<F>[]; value: F; onChange: (value: F) => void; testId?: string; counts?: boolean }) {
  // Alla (n) last in every list (Enhetlighet, släpp C), on the computer and in the phone's drop-down alike.
  const chips = chipsAllLast(given);
  return <>
    {/* 13 px and medium, like Mina | Alla and Rader | Kort beside them (2026-12-15: "känns lite stort"). */}
    <div className="hidden min-w-0 flex-1 flex-wrap gap-1 tabular-nums sm:flex" role="group" aria-label={label} data-testid={testId}>
      {chips.map((chip) => <Button key={chip.value} type="button" variant={value === chip.value ? "secondary" : "ghost"} className="text-[0.8125rem] font-medium" aria-pressed={value === chip.value} onClick={() => onChange(chip.value)}>
        {counts ? <span>{chip.label} <span className={chip.count === null ? "invisible" : undefined}>({chip.count ?? 0})</span></span> : chip.label}</Button>)}
    </div>
    <select aria-label={label} className="form-select min-w-0 flex-1 sm:hidden" value={value} onChange={(event) => onChange(event.target.value as F)}>
      {chips.map((chip) => <option key={chip.value} value={chip.value}>{listChipText(chip.label, chip.count)}</option>)}
    </select>
  </>;
}

/** The list's search (components/list-search.tsx, its own file since 2026-11-24 so a public page can use it alone). */
export { ListSearch };

/** A group of a picker's choices (an <optgroup>). */
export type PickerGroup = { label: string; options: readonly { value: string; label: string }[] };
/**
 * Sök och välj (2026-11-23, the pattern of Apparatbiblioteket's top card, features/plc-devices/plc-devices-page.tsx): the list's
 * search beside one select with the choices in groups. The search narrows the select; the chosen one always stays. A choice the
 * select does not hold shows "Välj …" first. One editor fetches what it edits this way instead of a page per kind.
 */
export function SearchPicker({ search, picker }: {
  search: { label: string; placeholder: string; value: string; onChange: (value: string) => void; testId?: string };
  picker: { label: string; value: string; groups: readonly PickerGroup[]; onChange: (value: string) => void; placeholder?: string; testId?: string };
}) {
  const needle = search.value.trim().toLocaleLowerCase("sv");
  const groups = picker.groups.map((group) => ({ ...group, options: group.options.filter((option) => option.value === picker.value || !needle || option.label.toLocaleLowerCase("sv").includes(needle)) })).filter((group) => group.options.length);
  const known = groups.some((group) => group.options.some((option) => option.value === picker.value));
  return <div className="grid gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
    <ListSearch {...search} />
    <select className="form-select min-w-0" aria-label={picker.label} value={known ? picker.value : ""} onChange={(event) => { if (event.target.value) picker.onChange(event.target.value); }} data-testid={picker.testId}>
      {!known ? <option value="">{picker.placeholder ?? "Välj …"}</option> : null}
      {groups.map((group) => <optgroup key={group.label} label={group.label}>{group.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</optgroup>)}
    </select>
  </div>;
}

/** An extra filter: its name (the select's label), the choice "" = all first among the options, and the select's look. */
export type ListExtraFilter = {
  key: string; label: string; value: string; options: readonly { value: string; label: string }[];
  onChange: (value: string) => void; testId?: string; className?: string; id?: string;
};

/** An extra filter as a select beside the search: 11 rem from 640 px, so it is never squeezed and cut (2026-12-15); half the row each on a phone. */
export function ExtraFilterSelect({ filter }: { filter: ListExtraFilter }) {
  return <select id={filter.id} aria-label={filter.label} data-testid={filter.testId} className={cn("form-select min-w-0 max-sm:basis-[calc(50%-0.25rem)] flex-1 sm:w-44 sm:flex-none", filter.className)} value={filter.value} onChange={(event) => filter.onChange(event.target.value)}>
    {filter.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>;
}

/** Sortera: 12 rem from 640 px, half the row on a phone. */
export function SortSelect<S extends string>({ value, options, onChange, testId }: { value: S; options: readonly { value: S; label: string }[]; onChange: (value: S) => void; testId?: string }) {
  return <select aria-label="Sortera" data-testid={testId} className="form-select min-w-0 max-sm:basis-[calc(50%-0.25rem)] flex-1 sm:w-48 sm:flex-none" value={value} onChange={(event) => onChange(event.target.value as S)}>
    {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>;
}

const VIEW_ICON: Record<ListView, LucideIcon> = { rows: Rows3, cards: LayoutGrid, board: Columns3, timeline: GanttChart, calendar: CalendarDays };
/**
 * Rader | Kort – and, as a named variant (`views`, beslut 2026-12-11), the views a list offers beside them: Arbetsordrar adds
 * Tavla and Tidslinje (lib/workflow/work-list.ts workListViews), a list with dates Kalender (Tid). One control, the same place in every list.
 */
export function ViewToggle<V extends ListView = WorkListView>({ value, onChange, views, testId }: { value: V; onChange: (view: V) => void; views?: readonly V[]; testId?: string }) {
  const offered = views ?? (WORK_LIST_VIEWS as readonly ListView[] as readonly V[]);
  return <Segmented label="Visa som" testId={testId} value={value} onChange={onChange} options={offered.map((view) => { const Icon: LucideIcon = VIEW_ICON[view]; return { value: view, label: WORK_LIST_VIEW_LABEL[view], icon: <Icon aria-hidden="true" /> }; })} />;
}

export type ListFilterBarProps<F extends string, S extends string, V extends ListView = WorkListView> = {
  /** The prefix of the parts' test ids: `${testId}-scope`, `${testId}-view`. */
  testId: string;
  scope?: { value: WorkListScope; scopes: readonly WorkListScope[]; onChange: (scope: WorkListScope) => void };
  chips?: { label: string; chips: readonly ListChip<F>[]; value: F; onChange: (value: F) => void; testId?: string; counts?: boolean };
  /** A second group of chips on a row of its own under the first (Platser: Nivå and Driftstatus). */
  moreChips?: { label: string; chips: readonly ListChip<string>[]; value: string; onChange: (value: string) => void; testId?: string; counts?: boolean };
  /** `onKeyDown`: a picker's own keys (Enter takes the first match, Esc empties the search). */
  search?: { label: string; placeholder: string; value: string; onChange: (value: string) => void; testId?: string; onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void };
  extras?: readonly ListExtraFilter[];
  sort?: { value: S; options: readonly { value: S; label: string }[]; onChange: (value: S) => void };
  /** `views`: the list's own set when it offers more than Rader | Kort (Arbetsordrar: Tavla and Tidslinje). */
  view?: { value: V; onChange: (view: V) => void; views?: readonly V[] };
  label?: string;
  className?: string;
  /**
   * A list picked from inside a form (variant, 2026-12-08: Ny maskin's Mall): the same two rows also in the app – no Filter sheet
   * over the form; the chips are the phone's drop-down under 640 px, as on the computer's narrow screen.
   */
  inForm?: boolean;
};

/**
 * The filter bar in its fixed places (docs/ui-system.md, Verktygsraden): row 1 Mina | Alla and the chips; row 2 the search,
 * extra filters, the sort and Rader | Kort. A row without parts is not drawn.
 */
export function ListFilterBar<F extends string, S extends string, V extends ListView = WorkListView>(props: ListFilterBarProps<F, S, V>) {
  const native = useNativeMode();
  if (native && !props.inForm) return <NativeListFilterBar {...props} />;
  const first = (props.scope && props.scope.scopes.length > 1) || props.chips;
  const second = props.search || props.extras?.length || props.sort || props.view;
  return <ListToolbar label={props.label} className={props.className}>
    {first ? <div className="flex min-w-0 flex-wrap items-start gap-2">
      {props.scope ? <ScopeToggle value={props.scope.value} scopes={props.scope.scopes} onChange={props.scope.onChange} testId={`${props.testId}-scope`} /> : null}
      {props.chips ? <StatusChips {...props.chips} /> : null}
    </div> : null}
    {props.moreChips ? <div className="flex min-w-0 flex-wrap items-center gap-2"><StatusChips {...props.moreChips} /></div> : null}
    {/* Row 2 (2026-12-15, "Sökmenyn skall alltid ligga på detta sätt", Driftronder the picture): the search takes the room,
        the filters and the sort beside it, and Rader | Kort (with a list's own views and Förhandsvisning) always at the right end
        of the search's line. Filters that do not fit go under the search, never the views; where even the search and the views do not fit on one line the views wrap to a line of their own, still at the right. */}
    {second ? <div className="flex min-w-0 flex-wrap items-start gap-2" data-testid="list-toolbar-search-row">
      <div className="list-toolbar-part flex min-w-0 flex-[1_1_24rem] flex-wrap items-center gap-2">
        {props.search ? <ListSearch {...props.search} /> : null}
        {props.extras?.map((extra) => <ExtraFilterSelect key={extra.key} filter={extra} />)}
        {props.sort ? <SortSelect value={props.sort.value} options={props.sort.options} onChange={props.sort.onChange} testId={`${props.testId}-sort`} /> : null}
      </div>
      <div className="list-toolbar-part ml-auto flex min-w-0 shrink-0 flex-wrap items-center gap-2 empty:hidden" data-testid="list-toolbar-views">
        {props.view ? <ViewToggle value={props.view.value} onChange={props.view.onChange} views={props.view.views} testId={`${props.testId}-view`} /> : null}
        <ListPreviewToggle testId={`${props.testId}-preview`} />
      </div>
    </div> : null}
  </ListToolbar>;
}

/**
 * The same filter bar in the app (mobilresan 2026-11-18, as Jobb's): the app's search field, Mina | Alla as the segmented
 * control, and one row Filter that opens a bottom sheet with the status, the extra filters and the sort as the phone's own
 * pickers. Rader | Kort is not offered – the app shows its rows. Every choice is the list's own; nothing else changes.
 */
function NativeListFilterBar<F extends string, S extends string, V extends ListView>(props: ListFilterBarProps<F, S, V>) {
  const [open, setOpen] = useState(false);
  const chip = props.chips?.chips.find((item) => item.value === props.chips!.value);
  const moreChip = props.moreChips?.chips.find((item) => item.value === props.moreChips!.value);
  const chosen = (props.extras ?? []).filter((extra) => extra.value);
  const summary = [chip?.label, moreChip && props.moreChips!.value ? moreChip.label : "", ...chosen.map((extra) => extra.options.find((option) => option.value === extra.value)?.label ?? extra.value)].filter(Boolean).join(" · ");
  const filtered = Boolean(props.chips || props.moreChips || props.extras?.length || props.sort);
  const chipsRow = (group: NonNullable<ListFilterBarProps<F, S, V>["chips"]> | NonNullable<ListFilterBarProps<F, S, V>["moreChips"]>, current: ListChip<string> | undefined) =>
    <NativePickerRow label={group.label} display={current ? (group.counts === false ? current.label : listChipText(current.label, current.count)) : ""} testId={group.testId}>
      <select aria-label={group.label} value={group.value} onChange={(event) => (group.onChange as (value: string) => void)(event.target.value)}>
        {chipsAllLast(group.chips).map((item) => <option key={item.value} value={item.value}>{group.counts === false ? item.label : listChipText(item.label, item.count)}</option>)}
      </select>
    </NativePickerRow>;
  return <div className="native-list-filter" role="search" aria-label={props.label ?? "Sök och filter"} data-testid={`${props.testId}-native-filter`}>
    {props.search ? <NativeSearch value={props.search.value} onChange={props.search.onChange} label={props.search.label} placeholder="Sök" /> : null}
    {props.scope && props.scope.scopes.length > 1 ? <NativeSegmented label="Mina eller alla" testId={`${props.testId}-scope`} value={props.scope.value} onChange={props.scope.onChange}
      options={props.scope.scopes.map((scope) => [scope, WORK_LIST_SCOPE_LABEL[scope]] as const)} /> : null}
    {filtered ? <ListGroup testId={`${props.testId}-filter`}>
      <ListRow type="neutral" icon={SlidersHorizontal} title="Filter" value={summary} onClick={() => setOpen(true)} ariaLabel="Visa filter" testId={`${props.testId}-filter-toggle`} />
    </ListGroup> : null}
    <NativeSheet open={open} onClose={() => setOpen(false)} title="Filter" testId={`${props.testId}-filter-sheet`}
      footer={<Button type="button" className="w-full" onClick={() => setOpen(false)} data-testid={`${props.testId}-filter-done`}>Visa</Button>}>
      <ListGroup>
        {props.chips ? chipsRow(props.chips, chip) : null}
        {props.moreChips ? chipsRow(props.moreChips, moreChip) : null}
        {props.extras?.map((extra) => <NativePickerRow key={extra.key} label={extra.label} display={extra.options.find((option) => option.value === extra.value)?.label ?? ""}>
          <select aria-label={extra.label} data-testid={extra.testId} value={extra.value} onChange={(event) => extra.onChange(event.target.value)}>
            {extra.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </NativePickerRow>)}
        {props.sort ? <NativePickerRow label="Sortera" display={props.sort.options.find((option) => option.value === props.sort!.value)?.label ?? ""}>
          <select aria-label="Sortera" data-testid={`${props.testId}-sort`} value={props.sort.value} onChange={(event) => props.sort!.onChange(event.target.value as S)}>
            {props.sort.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </NativePickerRow> : null}
        {chosen.length ? <ListRow title={<span className="text-primary">Rensa filter</span>} chevron={false} onClick={() => { for (const extra of chosen) extra.onChange(""); }} testId={`${props.testId}-filter-clear`} /> : null}
      </ListGroup>
    </NativeSheet>
  </div>;
}

/**
 * View, sort and Mina | Alla of a list, remembered per person and list on this device (as Uppgifter's useWorkListPrefs): a
 * phone may show cards while the computer shows rows; a view never chosen follows the device. Mina | Alla from the address
 * (`&scope=`) holds for the visit only, kept per history entry so Bakåt shows what was chosen. Display only – the server
 * decides what each scope contains.
 */
export function useListPrefs<S extends string>(list: string, personId: string, options: { sorts: readonly S[]; scopes?: readonly WorkListScope[]; scope?: WorkListScope }) {
  const scopes = options.scopes ?? [];
  const read = useCallback(() => {
    try { return parseListPrefs(window.localStorage.getItem(listPrefKey(list, personId)), options.sorts); } catch { return {}; }
  }, [list, personId, options.sorts]);
  const [prefs, setPrefs] = useState(() => {
    if (typeof window === "undefined") return { view: "rows" as WorkListView, sort: options.sorts[0], scope: options.scope };
    const saved = read();
    const touch = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    return { view: saved.view ?? defaultWorkListView(deviceClass(window.innerWidth, touch, window.innerHeight)), sort: saved.sort ?? options.sorts[0], scope: saved.scope ?? options.scope };
  });
  const [visitScope, setVisitScope] = useAddressEntryState<WorkListScope | "">(`list.${list}.scope`, "scope", (raw) => allowedFilter(raw, scopes), "");
  const scope = scopes.length ? resolveWorkListScope(visitScope || prefs.scope, scopes) : undefined;
  const update = useCallback((change: Partial<{ view: WorkListView; sort: S; scope: WorkListScope }>) => {
    try { window.localStorage.setItem(listPrefKey(list, personId), JSON.stringify({ ...read(), ...change })); } catch { /* storage is optional */ }
    if (change.scope) setVisitScope("");
    setPrefs((current) => ({ ...current, ...change }));
  }, [list, personId, read, setVisitScope]);
  return {
    view: prefs.view, sort: prefs.sort, scope,
    setView: (view: WorkListView) => update({ view }),
    setSort: (sort: S) => update({ sort }),
    setScope: (value: WorkListScope) => update({ scope: value }),
  };
}

/**
 * The one action of a row or card. The title is the item's only link and covers the whole row or card
 * (.stretched-link), so a tap anywhere opens it; this shows what opening does and is read as the link's description.
 */
export function ActionHint({ id, label, wide = false }: { id: string; label: string; wide?: boolean }) {
  // Pil sist, aldrig ordet "Öppna" (2026-12-14): a row shows the arrow, a card has its arrow at the top. The word stays for screen
  // readers; another action (Starta, Fortsätt) is still said.
  if (label === "Öppna") return wide ? <span id={id} hidden>{label}</span> : <span aria-hidden="true" className="flex items-center"><span id={id} hidden>{label}</span><RowChevron /></span>;
  // card-open-hint: the app leaves the wide "Öppna" out – the card's chevron already says it opens (app/globals.css, mobil 2026-11-18).
  return <span id={id} aria-hidden="true" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "pointer-events-none text-primary group-hover:bg-secondary", wide ? "card-open-hint -mx-1 w-[calc(100%+0.5rem)] justify-between" : "max-md:px-1")}>
    <span className={wide ? undefined : "hidden md:inline"}>{label}</span>{wide ? null : <ChevronRight className="size-4 md:hidden" />}
  </span>;
}

/** One fact of a card: an icon, a hidden name for screen readers, and the value on at most two lines. */
export type ListCardFact = { icon: LucideIcon; label: string; value: ReactNode; title?: string };

/**
 * A register's card in Kort (the shape of Uppgifter's WorkCard): the icon square, the title on one line (2026-10-07:
 * card titles never wrap), a line under it, the status and other marks, facts with icons, and at the foot either the action
 * the whole card does (`href` or `onOpen`) or the card's own buttons (`footer`).
 */
export function ListCard({ icon, title, subtitle, badges, facts, footer, href, onOpen, action = "Öppna", linkLabel, data, testId, urgent = false, className }: {
  icon: ReactNode; title: string; subtitle?: ReactNode; badges?: ReactNode; facts?: readonly (ListCardFact | null | false)[]; footer?: ReactNode;
  href?: string; onOpen?: () => void; action?: string;
  /** The link's name when the title alone does not say what it opens; `data`: the card's data attributes, as the list's rows have them. */
  linkLabel?: string; data?: Record<`data-${string}`, string>;
  testId?: string; urgent?: boolean; className?: string;
}) {
  const actionId = useId();
  const split = useListSplit();
  const opens = Boolean(href || onOpen);
  const heading = href ? <Link href={href} title={title} aria-label={linkLabel} aria-describedby={actionId} className="stretched-link group-hover:text-primary">{title}</Link>
    : onOpen ? <button type="button" title={title} aria-describedby={actionId} onClick={onOpen} className="stretched-link max-w-full truncate text-left group-hover:text-primary">{title}</button>
    : <span title={title}>{title}</span>;
  const shown = (facts ?? []).filter((fact): fact is ListCardFact => Boolean(fact));
  return <article {...data} data-work-key={href} data-open-beside={Boolean(href && split.openHref === href) || undefined} data-testid={testId} data-urgent={urgent || undefined} className={cn("workflow-card group flex min-w-0 flex-col gap-3 p-4", opens && "tap-card", urgent && "bg-[color-mix(in_srgb,var(--destructive)_6%,transparent)]", className)}>
    <div className="flex min-w-0 items-start gap-3">
      {icon}
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-sm font-semibold" data-card-title="">{heading}</h2>
        {subtitle ? <p className="mt-0.5 line-clamp-2 break-words text-xs text-muted-foreground">{subtitle}</p> : null}
      </div>
      {opens ? <RowChevron className="mt-1" /> : null}
    </div>
    {badges ? <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">{badges}</div> : null}
    {shown.length ? <dl className="grid min-w-0 gap-1.5 text-xs text-muted-foreground">
      {shown.map((fact) => { const Icon = fact.icon; return <div key={fact.label} className="flex min-w-0 items-start gap-1.5"><dt className="sr-only">{fact.label}</dt><Icon className="mt-px size-3.5 shrink-0" aria-hidden="true" /><dd className="line-clamp-2 min-w-0 break-words" title={fact.title}>{fact.value}</dd></div>; })}
    </dl> : null}
    {footer || opens ? <div className="mt-auto space-y-3">
      {footer ? <div className="tap-above">{footer}</div> : null}
      {opens ? <ActionHint id={actionId} label={action} wide /> : null}
    </div> : null}
  </article>;
}

/**
 * The cards of Kort: as many columns as the list's own width holds (a container query, 2026-10-29: card columns follow
 * the container, not the screen) – one on a phone, two from 36 rem, three from 56 rem, four from 80 rem.
 */
export function ListCardGrid({ children, testId, busy }: { children: ReactNode; testId?: string; busy?: boolean }) {
  return <div className="@container" data-list-cards="">
    <div aria-busy={busy} data-testid={testId} className="grid gap-3 @xl:grid-cols-2 @4xl:grid-cols-3 @7xl:grid-cols-4">{children}</div>
  </div>;
}
