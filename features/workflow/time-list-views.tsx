"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { CalendarDays, Clock, NotebookPen, Tag, User } from "lucide-react";
import { AreaIcon } from "@/components/area-icon";
import { MarkBox, MarkRow, type ListMarks } from "@/components/list-marks";
import { LIST_TABLE_ROW, ListCard, ListCardGrid, ListTable, Segmented, type ListChip } from "@/components/list-filter-bar";
import { PeriodStepper } from "@/components/ui/period-stepper";
import { StatusPill } from "@/features/integrations/status-pill";
import { useListPreviewOn } from "@/components/list-preview";
import { useListSplit } from "@/components/list-split-context";
import { cn } from "@/lib/utils";
import { glueDashes } from "@/lib/workflow/glue-dashes";
import { deviceClass } from "@/lib/workflow/detail-level";
import { defaultWorkListView, DATED_LIST_VIEWS } from "@/lib/workflow/work-list";
import { addSwedishDays, formatSwedish, startOfSwedishDay, startOfSwedishMonth, swedishDayKey, swedishMonday, swedishParts } from "@/lib/swedish-time";

/**
 * Tids listor i listmönstret (2026-12-16: "Tid: sök och vyerna Rader, Kort och Kalender, listmönstret från Arbetsordrar"): the
 * rows, cards and calendar that Min tid's Rapporterad tid and Teamets rapporterade tid share, with the period chips and the sort over
 * them. Display only: what may be changed, and by whom, is the page's and the server's (time-report.tsx, /api/workflow-time).
 */

/** A time entry as the lists show it. */
export type TimeRow = { id: string; userId: string; startedAt: string; endedAt: string | null; durationSec: number; note: string; corrected?: boolean;
  taskId: string; taskTitle: string; projectName: string; /** The type's name, "" without a list (Local). */ typeName: string };
export type TimeListView = (typeof DATED_LIST_VIEWS)[number];
export const TIME_LIST_VIEWS = DATED_LIST_VIEWS;
export type CalendarMode = "day" | "week" | "month";

export const timeMinutes = (seconds: number) => `${Math.floor(seconds / 3600)} h ${Math.round((seconds % 3600) / 60)} min`;
const dateTime = (value: string | Date) => formatSwedish(value, { dateStyle: "short", timeStyle: "short" });
const hoursOf = (seconds: number) => `${(seconds / 3600).toLocaleString("sv-SE", { maximumFractionDigits: 1 })} h`;

/** Rader, Kort or Kalender, remembered per list on this device; never chosen, it follows the device (rows on a computer). */
export function useTimeListView(list: string): [TimeListView, (view: TimeListView) => void] {
  const key = `hintek.time-list.${list}`;
  const [view, setView] = useState<TimeListView>(() => {
    if (typeof window === "undefined") return "rows";
    try { const saved = window.localStorage.getItem(key); if ((TIME_LIST_VIEWS as readonly string[]).includes(saved ?? "")) return saved as TimeListView; } catch { /* storage is optional */ }
    const touch = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    return defaultWorkListView(deviceClass(window.innerWidth, touch, window.innerHeight));
  });
  return [view, (next) => { setView(next); try { window.localStorage.setItem(key, next); } catch { /* storage is optional */ } }];
}

/**
 * The status chips over a time list: the entries of today, this week and this month, those an administrator corrected, and – on Min
 * tid – those in the calendar's shown period. Counted over what the list has read; Alla last (ListFilterBar).
 */
export type TimeChip = "today" | "week" | "month" | "calendar" | "corrected" | "all";
const CHIP_LABEL: Record<TimeChip, string> = { today: "I dag", week: "Denna vecka", month: "Denna månad", calendar: "Kalenderns period", corrected: "Korrigerade", all: "Alla" };
export function timeChipMatches(chip: TimeChip, row: TimeRow, calendarKeys?: ReadonlySet<string>, now = new Date()) {
  const day = swedishDayKey(row.startedAt);
  if (chip === "today") return day === swedishDayKey(now);
  if (chip === "week") return day >= swedishDayKey(swedishMonday(now)) && day <= swedishDayKey(addSwedishDays(swedishMonday(now), 6));
  if (chip === "month") return day.slice(0, 7) === swedishDayKey(now).slice(0, 7);
  if (chip === "calendar") return calendarKeys ? calendarKeys.has(day) : true;
  if (chip === "corrected") return Boolean(row.corrected);
  return true;
}
export function timeChips(rows: readonly TimeRow[], chips: readonly TimeChip[], calendarKeys?: ReadonlySet<string>): ListChip<TimeChip>[] {
  const now = new Date();
  return chips.map((chip) => ({ value: chip, label: CHIP_LABEL[chip], count: rows.filter((row) => timeChipMatches(chip, row, calendarKeys, now)).length }));
}

export type TimeSort = "newest" | "oldest" | "longest" | "person";
const SORT_LABEL: Record<TimeSort, string> = { newest: "Senaste först", oldest: "Äldsta först", longest: "Längst tid först", person: "Medarbetare A–Ö" };
export const timeSortOptions = (sorts: readonly TimeSort[]) => sorts.map((value) => ({ value, label: SORT_LABEL[value] }));
export function sortTimeRows<R extends TimeRow>(rows: readonly R[], sort: TimeSort, personName?: (userId: string) => string): R[] {
  const newest = (a: R, b: R) => b.startedAt.localeCompare(a.startedAt);
  const sorted = [...rows];
  if (sort === "oldest") return sorted.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  if (sort === "longest") return sorted.sort((a, b) => b.durationSec - a.durationSec || newest(a, b));
  if (sort === "person" && personName) return sorted.sort((a, b) => personName(a.userId).localeCompare(personName(b.userId), "sv-SE") || newest(a, b));
  return sorted.sort(newest);
}

/** What a list draws beside each entry: the person (Teamet), a mark and why it is locked. */
export type TimeRowParts<R extends TimeRow> = {
  person?: (row: R) => string; lead?: (row: R) => ReactNode;
  badge: (row: R) => string | null; reason: (row: R) => ReactNode;
  /** Markera flera (2026-12-21: never a button on each row): the boxes, the head with Redigera and Ta bort, and the entry's name in them. */
  marks: ListMarks; head: (cards: boolean) => ReactNode; name: (row: R) => string;
  /** The job's name opens Redigera where the entry is not shown beside the list; undefined: it cannot be changed. */
  onOpen: (row: R) => (() => void) | undefined;
  /**
   * The entry beside the list (Teamet, PROV 2026-12-20; components/list-split.tsx): with Förhandsvisning on, the job's name in a row,
   * the card and the calendar's entry are this link, and the shown entry is marked. Without it nothing changes.
   */
  href?: (row: R) => string;
};

/**
 * Rader: the lists' shared table (ListTable, Arbetsordrar the model) – the job with its project, (Teamet) the person, the date, the
 * length in columns that follow the card's own width; narrower, the job and the length on a line and the date under.
 */
export function TimeEntryRows<R extends TimeRow>({ rows, label, testId, parts }: { rows: readonly R[]; label: string; testId: string; parts: TimeRowParts<R> }) {
  const previewing = useListPreviewOn() && Boolean(parts.href);
  const split = useListSplit();
  const grid = parts.person ? "@2xl:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_8.5rem_6rem]" : "@2xl:grid-cols-[minmax(0,1fr)_8.5rem_6rem]";
  return <ListTable fluid label={label} grid={grid} columns={[{ label: "Arbetsorder eller projekt" }, ...(parts.person ? [{ label: "Medarbetare" }] : []), { label: "Datum" }, { label: "Tid", className: "text-right" }]} marks={parts.head(false)}>
    {rows.map((row) => {
      const badge = parts.badge(row);
      const href = previewing ? parts.href!(row) : undefined;
      const open = href ? undefined : parts.onOpen(row);
      const title = glueDashes(row.taskTitle);
      return <MarkRow key={row.id} marks={parts.marks} id={row.id} name={parts.name(row)}><div role="row" data-testid={testId} data-work-key={href} data-open-beside={(href && split.openHref === href) || undefined} className={cn(LIST_TABLE_ROW, "grid-cols-[minmax(0,1fr)_auto]", grid, href && "tap-card has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-inset has-[a:focus-visible]:ring-ring")}>
        <span role="cell" className="flex min-w-0 items-start gap-3 @2xl:items-center">
          {parts.lead?.(row)}
          <span className="min-w-0 flex-1">
            {open ? <span className="flex flex-wrap items-center gap-x-2 font-semibold [overflow-wrap:anywhere]">
              <button type="button" onClick={open} className="max-w-full text-left hover:text-primary touch:min-h-11" data-testid={`${testId}-edit`}><span className="line-clamp-2 @2xl:line-clamp-1">{title}</span></button>
              {badge ? <StatusPill tone="warning">{badge}</StatusPill> : null}
            </span> : <span className="line-clamp-2 block font-semibold [overflow-wrap:anywhere] @2xl:line-clamp-1">{href ? <Link href={href} className="stretched-link outline-none hover:text-primary" data-testid={`${testId}-open`}>{title}</Link> : title}{badge ? <span className="ml-2 inline-block align-middle"><StatusPill tone="warning">{badge}</StatusPill></span> : null}</span>}
            <span className="block truncate text-xs text-muted-foreground">{[parts.person ? <span key="p" className="font-medium text-foreground @2xl:hidden">{parts.person(row)} · </span> : null, row.projectName, row.typeName ? ` · ${row.typeName}` : "", row.note ? ` · ${row.note}` : ""]}</span>
            {parts.reason(row)}
          </span>
        </span>
        {parts.person ? <span role="cell" className="hidden min-w-0 truncate text-sm @2xl:block">{parts.person(row)}</span> : null}
        {/* The date once (a second, narrow-only copy made a test find it twice): under the job on a narrow card, its own column from @2xl. */}
        <span role="cell" className="col-start-1 whitespace-nowrap text-xs text-muted-foreground @2xl:col-start-auto">{dateTime(row.startedAt)}</span>
        <span role="cell" className="col-start-2 row-start-1 self-start whitespace-nowrap text-right font-semibold tabular-nums @2xl:col-start-auto @2xl:row-start-auto @2xl:self-center">{timeMinutes(row.durationSec)}</span>
      </div></MarkRow>;
    })}
  </ListTable>;
}

/** Kort: one card per entry (ListCard) – the job, the project, the date, the length, the type and the note; why it is locked at its foot. */
export function TimeEntryCards<R extends TimeRow>({ rows, testId, parts }: { rows: readonly R[]; testId: string; parts: TimeRowParts<R> }) {
  const previewing = useListPreviewOn() && Boolean(parts.href);
  return <ListCardGrid marks={parts.head(true)}>{rows.map((row) => {
    const badge = parts.badge(row);
    return <ListCard key={row.id} testId={testId} href={previewing ? parts.href!(row) : undefined} onOpen={previewing ? undefined : parts.onOpen(row)} action={previewing ? "Visa" : "Redigera"}
      mark={<MarkBox card marks={parts.marks} id={row.id} name={parts.name(row)} />} icon={<AreaIcon area="time" icon={Clock} />} title={row.taskTitle} subtitle={row.projectName}
      badges={badge ? <StatusPill tone="warning">{badge}</StatusPill> : undefined}
      facts={[
        parts.person ? { icon: User, label: "Medarbetare", value: parts.person(row) } : null,
        { icon: CalendarDays, label: "Datum", value: dateTime(row.startedAt) },
        { icon: Clock, label: "Tid", value: <span className="font-semibold text-foreground tabular-nums">{timeMinutes(row.durationSec)}</span> },
        row.typeName ? { icon: Tag, label: "Tidstyp", value: row.typeName } : null,
        row.note ? { icon: NotebookPen, label: "Anteckning", value: row.note } : null,
      ]}
      footer={parts.reason(row)} />;
  })}</ListCardGrid>;
}

/** The days a calendar period shows: one, a week from Monday, or six weeks around the month. */
export function calendarDays(anchor: Date, mode: CalendarMode): Date[] {
  if (mode === "day") return [startOfSwedishDay(anchor)];
  if (mode === "week") { const first = swedishMonday(anchor); return Array.from({ length: 7 }, (_, index) => addSwedishDays(first, index)); }
  const first = swedishMonday(startOfSwedishMonth(anchor));
  return Array.from({ length: 42 }, (_, index) => addSwedishDays(first, index));
}
export function calendarTitle(anchor: Date, mode: CalendarMode, days: readonly Date[]) {
  if (mode === "day") return formatSwedish(anchor, { weekday: "long", day: "numeric", month: "long" });
  if (mode === "week") return `${formatSwedish(days[0], { day: "numeric", month: "short" })}–${formatSwedish(days[6], { day: "numeric", month: "short", year: "numeric" })}`;
  return formatSwedish(anchor, { month: "long", year: "numeric" });
}
export function moveCalendar(anchor: Date, mode: CalendarMode, amount: number) {
  return mode === "month" ? startOfSwedishMonth(anchor, amount) : addSwedishDays(anchor, amount * (mode === "week" ? 7 : 1));
}

/**
 * Kalender: the list's entries on days (the calendar that was Kalenderöversikt's card, now a view of the list) – Dag, Vecka or Månad,
 * the period's total, and an entry pressed opens it as its row's Redigera does. `person`: Teamet's initials on each entry.
 */
export function TimeCalendar<R extends TimeRow>({ rows, mode, onMode, anchor, onAnchor, onOpen, locked, person, href, testId }: {
  rows: readonly R[]; mode: CalendarMode; onMode: (mode: CalendarMode) => void; anchor: Date; onAnchor: (anchor: Date) => void;
  /** Null: the entries are shown, not opened (Teamet without the right to correct). */ onOpen: ((row: R) => void) | null; locked: (row: R) => string;
  person?: (row: R) => string; /** As TimeRowParts.href: the entry beside the list while Förhandsvisning is on. */ href?: (row: R) => string; testId: string;
}) {
  const previewing = useListPreviewOn() && Boolean(href);
  const split = useListSplit();
  const days = calendarDays(anchor, mode);
  const keys = new Set(days.map((day) => swedishDayKey(day)));
  const shown = rows.filter((row) => keys.has(swedishDayKey(row.startedAt)));
  const total = shown.reduce((sum, row) => sum + row.durationSec, 0);
  const today = swedishDayKey(new Date());
  const month = swedishParts(anchor).month;
  return <div data-list-body="" data-testid={testId} className="pt-3">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <PeriodStepper previousLabel="Föregående period" nextLabel="Nästa period" onPrevious={() => onAnchor(moveCalendar(anchor, mode, -1))} onNext={() => onAnchor(moveCalendar(anchor, mode, 1))} today={{ label: "I dag", onClick: () => onAnchor(new Date()) }} />
      <p className="text-sm font-semibold capitalize">{calendarTitle(anchor, mode, days)}<span className="ml-2 text-xs font-normal normal-case text-muted-foreground">{timeMinutes(total)} rapporterat</span></p>
      <Segmented label="Kalenderns period" value={mode} onChange={onMode} options={[{ value: "day", label: "Dag" }, { value: "week", label: "Vecka" }, { value: "month", label: "Månad" }]} />
    </div>
    <div className={cn("grid overflow-hidden rounded-lg border-l border-t", mode === "day" ? "grid-cols-1" : "grid-cols-2 sm:grid-cols-4 lg:grid-cols-7")}>
      {days.map((day) => {
        const key = swedishDayKey(day);
        const entries = shown.filter((row) => swedishDayKey(row.startedAt) === key);
        const outside = mode === "month" && swedishParts(day).month !== month;
        return <div key={key} className={cn("min-h-28 border-b border-r p-2", outside && "bg-muted/25 text-muted-foreground")}>
          <div className="mb-2 flex items-center justify-between text-xs"><span className="font-medium capitalize">{formatSwedish(day, { weekday: "short" })}</span>
            <span className={key === today ? "flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground" : ""}>{swedishParts(day).day}</span></div>
          <div className="space-y-1.5">{entries.map((row) => {
            const reason = locked(row);
            const text = <><span className="block truncate font-semibold">{person ? `${person(row)} · ` : ""}{row.taskTitle}</span><span>{hoursOf(row.durationSec)}</span></>;
            const look = "block w-full rounded-md border border-primary/15 bg-secondary px-2 py-1.5 text-left text-xs leading-4 text-secondary-foreground";
            if (previewing) { const to = href!(row); return <Link key={row.id} href={to} data-work-key={to} data-open-beside={split.openHref === to || undefined} className={cn(look, "hover:border-primary/40")}>{text}</Link>; }
            return onOpen ? <button key={row.id} type="button" disabled={Boolean(reason)} title={reason || undefined} onClick={() => onOpen(row)} className={cn(look, "hover:border-primary/40 disabled:cursor-default disabled:hover:border-primary/15")}>{text}</button>
              : <span key={row.id} className={look}>{text}</span>;
          })}</div>
        </div>;
      })}
    </div>
  </div>;
}

/** Summa per medarbetare (Teamet): each person's hours in the filtered list; pressing one chooses the person. */
export function PersonTotals<R extends TimeRow>({ rows, personName, onChoose }: { rows: readonly R[]; personName: (userId: string) => string; onChoose: (userId: string) => void }) {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.userId, (totals.get(row.userId) ?? 0) + row.durationSec);
  if (totals.size < 2) return null;
  const sorted = [...totals].sort((a, b) => b[1] - a[1]);
  return <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs" data-testid="team-time-person-totals">
    <span className="text-muted-foreground">Summa per medarbetare:</span>
    {sorted.map(([userId, seconds]) => <button key={userId} type="button" onClick={() => onChoose(userId)} className="rounded-full border bg-card px-2.5 py-1 hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {personName(userId)} · <span className="font-semibold tabular-nums">{hoursOf(seconds)}</span></button>)}
  </div>;
}
