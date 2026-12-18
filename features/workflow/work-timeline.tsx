"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Segmented } from "@/components/list-filter-bar";
import { GanttFrame } from "@/features/workflow/gantt-frame";
import { indicatorBadge, indicatorBar, type IndicatorTone } from "@/features/workflow/indicator-tone";
import { cn } from "@/lib/utils";
import { swedishDayKey } from "@/lib/swedish-time";
import { barGeometry, jobPeriod, scheduleRange, shortDay, type ScheduleZoom } from "@/lib/workflow/schedule";
import type { WorkListItem } from "./work-list";
import { useListSplit } from "@/components/list-split-context";

/** An order's days on the axis: Start → Klart senast; with only one of them, that day alone; null without any. */
export const timelinePeriod = (item: Pick<WorkListItem, "start" | "due">) => jobPeriod({ plannedStartDate: item.start || item.due || "", dueDate: item.due || "" });

const periodText = (period: { start: string; end: string }) => period.start === period.end ? shortDay(period.start) : `${shortDay(period.start)} – ${shortDay(period.end)}`;
/** Förfallen red, färdigställd green, behöver åtgärdas and pågår as the status pill, the rest in the calm blue of a plan. */
const barTone = (item: WorkListItem): IndicatorTone => item.date?.tone === "danger" ? "danger" : item.status.tone === "neutral" ? "info" : item.status.tone;

/**
 * Tidslinje (beslut 2026-12-11): the list's work orders on a time axis – a bar from Start to Klart senast (one day when only
 * one of them is set), filled by the progress, a line for today and Vecka | Månad. The same items, filters, search and order
 * as the list; a click opens the order. The frame is the projects' Tidplan's (GanttFrame). Orders without a date are listed
 * under the plan; a phone gets the periods as a list instead of bars, as in the projects' Tidplan.
 */
export function WorkTimeline({ items, testId, busy }: { items: readonly WorkListItem[]; testId: string; busy: boolean }) {
  const [zoom, setZoom] = useState<ScheduleZoom>("month");
  const today = swedishDayKey(new Date());
  const rows = useMemo(() => items.map((item) => ({ item, period: timelinePeriod(item) })), [items]);
  const drawn = useMemo(() => rows.filter((row): row is { item: WorkListItem; period: { start: string; end: string } } => Boolean(row.period)), [rows]);
  const undated = rows.filter((row) => !row.period);
  const range = useMemo(() => scheduleRange({ jobs: drawn.map((row) => ({ plannedStartDate: row.period.start, dueDate: row.period.end })), today, zoom }), [drawn, today, zoom]);
  const prefix = `${testId}-plan`;
  const split = useListSplit();
  return <div className="space-y-4" aria-busy={busy} data-testid={`${testId}-timeline`} data-list-body="">
    {drawn.length ? <>
      <div className="flex items-center justify-between gap-3 max-sm:hidden">
        <p className="text-xs text-muted-foreground">Stapeln går från Start till Klart senast och fylls efter hur mycket som är gjort.</p>
        <Segmented label="Skala" value={zoom} onChange={setZoom} testId={`${testId}-zoom`} options={[{ value: "week", label: "Vecka" }, { value: "month", label: "Månad" }]} />
      </div>
      <GanttFrame prefix={prefix} head="Arbetsorder" className="max-sm:hidden" scrollClassName="work-scroll-line" zoom={zoom} range={range} today={today} watch={items.length}
        rows={drawn} rowKey={(row) => row.item.key} rowAttrs={(row) => ({ "data-work-key": row.item.key })}
        label={({ item }) => <>
          <Link href={item.href} title={item.title} className="block truncate text-sm font-medium hover:text-primary">{item.title}</Link>
          <p className="truncate text-xs text-muted-foreground">{[item.status.label, item.responsible || item.customer].filter(Boolean).join(" · ")}</p>
        </>}
        bar={({ item, period }, { dayWidth }) => {
          const geometry = barGeometry(range, period.start, period.end, dayWidth);
          if (!geometry) return null;
          const tone = barTone(item);
          const percent = Math.round(item.progress.percent);
          const label = `${item.title}: ${periodText(period)}, ${item.status.label}${item.date?.tone === "danger" ? ", förfallen" : ""}, ${percent} % klart`;
          return <Link href={item.href} aria-label={label} title={label} data-testid={`${prefix}-bar`} data-start={period.start} data-end={period.end} data-open-beside={split.openHref === item.href || undefined}
            className={cn("absolute top-3 flex h-6 items-center overflow-hidden rounded-md border text-[11px] font-semibold shadow-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/40", indicatorBadge(tone))}
            style={{ left: geometry.left + 1, width: Math.max(8, geometry.width - 2) }}>
            <span aria-hidden="true" className={cn("absolute inset-y-0 left-0 opacity-30", indicatorBar(tone))} style={{ width: `${percent}%` }} />
            {geometry.width > 44 ? <span className="relative truncate px-1.5 tabular-nums">{percent} %</span> : null}
          </Link>;
        }} />
      <ul className="divide-y overflow-hidden rounded-xl border bg-card sm:hidden" data-testid={`${testId}-timeline-list`}>
        {drawn.map(({ item, period }) => <li key={item.key}><Link href={item.href} className="block px-3.5 py-2.5">
          <p className="truncate text-sm font-semibold">{item.title}</p>
          <p className={cn("truncate text-xs", item.date?.tone === "danger" ? "font-semibold text-destructive" : "text-muted-foreground")}>{periodText(period)} · {item.status.label}{item.date?.tone === "danger" ? " · förfallen" : ""}</p>
        </Link></li>)}
      </ul>
    </> : <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground" data-testid={`${testId}-timeline-empty`}>Ingen arbetsorder i urvalet har Start eller Klart senast än.</p>}
    {undated.length ? <section aria-label="Utan datum" data-testid={`${testId}-timeline-undated`}>
      <h2 className="mb-2 text-sm font-semibold">Utan datum</h2>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">{undated.map(({ item }) => <li key={item.key}>
        <Link href={item.href} className="block px-3.5 py-2.5 text-sm hover:bg-secondary/40"><span className="font-semibold">{item.title}</span><span className="text-xs text-muted-foreground"> · {item.status.label} · saknar Start och Klart senast, så ingen stapel ritas</span></Link>
      </li>)}</ul>
    </section> : null}
  </div>;
}
