"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { CalendarDays, Film, Globe, Layers, Megaphone, type LucideIcon } from "lucide-react";
import { Segmented } from "@/components/list-filter-bar";
import { PeriodStepper } from "@/components/ui/period-stepper";
import { Panel } from "@/features/kfid/ui";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { channelText } from "@/lib/schedule/labels";
import { POST_STATE_LABEL, type CalendarEntry } from "@/lib/schedule/summary";
import { formatSwedish, isSameSwedishDay, swedishDayKey, swedishParts } from "@/lib/swedish-time";
import { isInSwedishMonth, movePlanningCalendar, planningCalendarDays, planningCalendarTitle } from "@/lib/workflow/planning-calendar-summary";
import { cn } from "@/lib/utils";

/**
 * Inlägg som kalender (2026-12-03): every publication on its day – the posts by their state, the pages and the films by their
 * own publications – with its time and its title, coloured by its state. A click opens it; dragging one to another day is Ändra tid
 * (the same request and the same approval rules, the clock kept). Drafts and groups without a time stand in a list beside it.
 *
 * Planeringens kalender is the pattern (features/kfid/workflow-projects.tsx PlanningCalendar, lib/workflow/planning-calendar-summary.ts):
 * Månad | Vecka, the same period stepper and title, one grid of 1 px lines, today in a filled circle, HTML drag and drop of the
 * entries. Under 640 px it opens as a week – the days one under the other – and a month there lists only the days that have
 * something, so the phone never gets a grid of empty squares.
 */
export type CalendarMode = "month" | "week";
export type UndatedRow = { key: string; href: string; title: string; detail: string; kind: "post" | "film" | "group"; testId?: string };

const KIND_ICON: Record<CalendarEntry["kind"], LucideIcon> = { post: Megaphone, website: Globe, video: Film };
const KIND_WORD: Record<CalendarEntry["kind"], string> = { post: "Inlägg", website: "Webbplatsen", video: "Film" };
const DAY_NAMES = ["Mån", "Tis", "Ons", "Tors", "Fre", "Lör", "Sön"];
const clock = (at: string) => formatSwedish(at, { hour: "2-digit", minute: "2-digit" });

/** The calendar's first period: a month, a week under 640 px. */
export const initialCalendarMode = (): CalendarMode => (typeof window !== "undefined" && window.innerWidth < 640 ? "week" : "month");

export function PostsCalendar({ entries, undated, busy = false, onOpen, onMove, anchor, mode, onAnchor, onMode, more = null }: {
  entries: readonly CalendarEntry[];
  /** Drafts and groups without a time. */
  undated: readonly UndatedRow[];
  busy?: boolean;
  onOpen: (entry: CalendarEntry) => void;
  /** Ändra tid by dropping on another day ("YYYY-MM-DD"). */
  onMove: (entry: CalendarEntry, day: string) => void;
  /**
   * The shown period (Visa fler, 2026-12-06): the page holds it, so it reads the posts of exactly the days shown – a day of the
   * period and Månad | Vecka.
   */
  anchor: Date;
  mode: CalendarMode;
  onAnchor: (anchor: Date) => void;
  onMode: (mode: CalendarMode) => void;
  /** Visa fler under the drafts without a time, read a page at a time. */
  more?: ReactNode;
}) {
  const setMode = onMode;
  const setAnchor = (next: Date | ((current: Date) => Date)) => onAnchor(typeof next === "function" ? next(anchor) : next);
  const [dragging, setDragging] = useState<CalendarEntry | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const days = useMemo(() => planningCalendarDays(anchor, mode), [anchor, mode]);
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEntry[]>();
    for (const entry of entries) { const day = swedishDayKey(entry.at); map.set(day, [...(map.get(day) ?? []), entry]); }
    return map;
  }, [entries]);
  const today = new Date();
  const drop = (day: string) => {
    const entry = dragging;
    setDragging(null); setDropTarget(null);
    if (entry && entry.movable && swedishDayKey(entry.at) !== day) onMove(entry, day);
  };
  return <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]" data-testid="posts-calendar">
    <Panel icon={CalendarDays} title="Kalender" description="Klicka för att öppna. Dra en publicering till en annan dag för att ändra tiden – klockslaget behålls."
      actions={<Segmented label="Kalenderintervall" value={mode} onChange={setMode} testId="posts-calendar-mode" options={[{ value: "week", label: "Vecka" }, { value: "month", label: "Månad" }]} />}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-lg font-semibold" aria-live="polite" data-testid="posts-calendar-title">{planningCalendarTitle(anchor, mode)}</p>
        <PeriodStepper previousLabel="Föregående period" nextLabel="Nästa period" onPrevious={() => setAnchor((current) => movePlanningCalendar(current, mode, -1))}
          onNext={() => setAnchor((current) => movePlanningCalendar(current, mode, 1))} today={{ label: "I dag", onClick: () => setAnchor(new Date()) }} />
      </div>
      <div className="overflow-hidden rounded-xl border bg-border" aria-busy={busy || undefined}>
        <div aria-hidden="true" className="hidden grid-cols-7 gap-px border-b sm:grid">{DAY_NAMES.map((name) => <div key={name} className="bg-secondary px-2 py-2 text-xs font-semibold text-secondary-foreground">{name}</div>)}</div>
        <div className="grid grid-cols-1 gap-px sm:grid-cols-7" data-testid="posts-calendar-grid">{days.map((day) => {
          const key = swedishDayKey(day);
          const items = byDay.get(key) ?? [];
          const inMonth = mode === "week" || isInSwedishMonth(day, anchor);
          const isToday = isSameSwedishDay(day, today);
          const label = formatSwedish(day, { weekday: "long", day: "numeric", month: "long" });
          return <section key={key} aria-label={label} data-testid="posts-calendar-day" data-day={key}
            onDragOver={(event) => { if (!dragging) return; event.preventDefault(); event.dataTransfer.dropEffect = "move"; if (dropTarget !== key) setDropTarget(key); }}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null) && dropTarget === key) setDropTarget(null); }}
            onDrop={(event) => { if (!dragging) return; event.preventDefault(); drop(key); }}
            className={cn("p-2 transition-colors", mode === "week" ? "min-h-20 sm:min-h-44" : "sm:min-h-28", inMonth ? "bg-card" : "bg-muted/60 text-muted-foreground",
              // A month on a phone: only the days that have something (and today), one under the other.
              mode === "month" && (!inMonth || (!items.length && !isToday)) && "max-sm:hidden", dropTarget === key && "bg-secondary ring-2 ring-inset ring-primary/40")}>
            <p className="mb-1.5 flex items-center px-1 text-xs font-medium">
              <span className="mr-1 capitalize sm:hidden">{formatSwedish(day, { weekday: "short" })}</span>
              <span className={isToday ? "inline-flex size-6 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground" : ""}>{swedishParts(day).day}</span>
              <span className="ml-1 sm:hidden">{formatSwedish(day, { month: "short" })}</span>
            </p>
            {items.length ? <ol className="flex flex-col gap-1">{items.map((entry) => {
              const state = POST_STATE_LABEL[entry.state];
              const Icon = KIND_ICON[entry.kind];
              const name = `${KIND_WORD[entry.kind]} ${entry.title}, ${clock(entry.at)}, ${state.label.replace(" ✓", "").toLowerCase()}${entry.channels.length ? `, ${channelText(entry.channels)}` : ""}`;
              return <li key={entry.key}>
                <button type="button" onClick={() => onOpen(entry)} aria-label={name} title={name} data-testid={`posts-calendar-entry-${entry.key.replace(":", "-")}`} data-state={entry.state}
                  draggable={entry.movable && !busy} onDragStart={(event) => { if (!entry.movable || busy) { event.preventDefault(); return; } event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", entry.key); setDragging(entry); }}
                  onDragEnd={() => { setDragging(null); setDropTarget(null); }}
                  className={cn("flex w-full items-start gap-1 rounded-md border px-2 py-1 text-left text-[11px] leading-4 transition-[filter] hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-lg:min-h-11",
                    indicatorBadge(state.tone), entry.movable && "cursor-grab active:cursor-grabbing")}>
                  <Icon className="mt-px size-3 shrink-0" aria-hidden="true" />
                  <span className="min-w-0"><span className="font-semibold tabular-nums">{clock(entry.at)}</span> <span className={mode === "month" ? "sm:line-clamp-2" : "line-clamp-2"}>{entry.title}</span></span>
                </button>
              </li>;
            })}</ol> : <p className="px-1 text-[11px] text-muted-foreground sm:sr-only">Inget planerat</p>}
          </section>;
        })}</div>
      </div>
    </Panel>
    <Panel icon={Layers} title="Utan tid" collapsible foldKey="posts-calendar-undated" count={undated.length} description="Utkast och grupper som inte är schemalagda.">
      {undated.length ? <ul className="-mx-1 divide-y" data-testid="posts-calendar-undated">{undated.map((row) => {
        const Icon = row.kind === "group" ? Layers : row.kind === "film" ? Film : Megaphone;
        return <li key={row.key}>
          <Link href={row.href} scroll={false} className="touch-target flex items-center gap-2 rounded-md px-1 py-2 text-sm hover:bg-[var(--surface-hover)]" data-testid={row.testId}>
            <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{row.title}</span>{row.detail ? <span className="block truncate text-xs text-muted-foreground">{row.detail}</span> : null}</span>
          </Link>
        </li>;
      })}</ul> : <p className="text-sm text-muted-foreground" data-testid="posts-calendar-undated-empty">Allt har en tid.</p>}
      {more}
    </Panel>
  </div>;
}
