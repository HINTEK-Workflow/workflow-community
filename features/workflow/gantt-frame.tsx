"use client";

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { useFittedDayWidth } from "@/features/workflow/use-fitted-day-width";
import { cn } from "@/lib/utils";
import { axisGroupLabel, daysBetween, scheduleAxis, type ScheduleZoom } from "@/lib/workflow/schedule";

/** The height of a row in a time plan (the label column and the bars share it). */
export const GANTT_ROW = 52;

export type GanttScale = { dayWidth: number; /** The left edge of a day on the axis, in pixels. */ x: (day: string) => number };

/**
 * The frame of a read-only time plan (beslut 2026-12-11, 50 %-regeln): the label column, the time axis (weeks over days or
 * months over weeks, lib/workflow/schedule.ts), the toned-down days off, the line for today and one row per item. Taken out
 * of the projects' Tidplan (features/workflow/project-portfolio.tsx PortfolioGantt), which draws its bars, milestones and
 * obstacle marks in it; Arbetsordrar's Tidslinje (features/workflow/work-timeline.tsx) draws the orders' bars in the same
 * frame. `prefix` names the test ids (`<prefix>-timeline`, `-gantt-label`, `-gantt-row`, `-today`), so each plan keeps its own.
 */
export function GanttFrame<R>({ prefix, head, zoom, range, today, rows, rowKey, rowAttrs, label, bar, watch, className, scrollClassName }: {
  prefix: string;
  /** The heading of the label column ("Projekt", "Arbetsorder"). */
  head: string;
  zoom: ScheduleZoom;
  range: { from: string; days: number };
  /** YYYY-MM-DD, or "" for no line. */
  today: string;
  rows: readonly R[];
  rowKey: (row: R) => string;
  rowAttrs?: (row: R) => Record<`data-${string}`, string>;
  label: (row: R) => ReactNode;
  bar: (row: R, scale: GanttScale) => ReactNode;
  /** Scrolls today into view again when this changes (new data). */
  watch?: unknown;
  className?: string;
  /** The look of the time axis's own scroll (Arbetsordrar: the thin line). */
  scrollClassName?: string;
}) {
  const axis = useMemo(() => scheduleAxis(range, zoom), [range, zoom]);
  const scroller = useRef<HTMLDivElement | null>(null);
  const dayWidth = useFittedDayWidth(scroller, zoom, range.days);
  const scale: GanttScale = { dayWidth, x: (day) => daysBetween(range.from, day) * dayWidth };
  // Today in view when it lies beyond the first screen; otherwise the plan starts at its left edge so no bar is cut.
  useEffect(() => { const box = scroller.current; if (box && today) { const target = daysBetween(range.from, today) * dayWidth; box.scrollLeft = target > box.clientWidth * 0.6 ? Math.max(0, target - 160) : 0; } }, [zoom, range.from, range.days, today, dayWidth, watch]);
  const todayOffset = today ? daysBetween(range.from, today) : -1;
  const width = range.days * dayWidth;
  return <div className={cn("overflow-hidden rounded-xl border bg-card", className)} data-testid={`${prefix}-timeline`} data-zoom={zoom}>
    <div className="flex">
      <div className="w-56 shrink-0 border-r">
        <div className="flex h-12 items-end border-b bg-muted/40 px-3.5 pb-1.5 text-xs font-medium text-muted-foreground">{head}</div>
        {rows.map((row) => <div key={rowKey(row)} className="flex flex-col justify-center border-b px-3.5" style={{ height: GANTT_ROW }} data-testid={`${prefix}-gantt-label`}>{label(row)}</div>)}
      </div>
      <div ref={scroller} className={cn("min-w-0 flex-1 overflow-x-auto", scrollClassName)} tabIndex={0} role="region" aria-label="Tidslinje">
        <div className="relative" style={{ width }}>
          {axis.offDays.map((off) => <div key={off.offset} aria-hidden="true" title={off.title} className="absolute bottom-0 top-12 bg-muted/70" style={{ left: off.offset * dayWidth, width: dayWidth }} />)}
          {today ? <div aria-hidden="true" data-testid={`${prefix}-today`} className="absolute bottom-0 top-12 z-10 w-0.5 bg-primary" style={{ left: scale.x(today) + dayWidth / 2 - 1 }} /> : null}
          <div className="relative h-12 border-b bg-muted/40 text-xs text-muted-foreground">
            {axis.groups.map((group) => <div key={`${group.label}-${group.offset}`} className="absolute top-0 flex h-6 items-center truncate border-l px-1.5 font-medium text-foreground/80" style={{ left: group.offset * dayWidth, width: group.span * dayWidth }} title={group.label}>{axisGroupLabel(group.label, group.span * dayWidth)}</div>)}
            {axis.cells.map((cell) => { const now = todayOffset >= cell.offset && todayOffset < cell.offset + cell.span; return <div key={cell.key} title={now ? `I dag · ${cell.title}` : cell.title} data-today={now || undefined}
              className={cn("absolute bottom-0 flex h-6 items-center justify-center border-l tabular-nums", !cell.off && "text-foreground/80", now && "bg-primary/10 font-semibold text-primary")} style={{ left: cell.offset * dayWidth, width: cell.span * dayWidth }}>{cell.label}</div>; })}
          </div>
          {rows.map((row) => <div key={rowKey(row)} className="relative border-b" style={{ height: GANTT_ROW }} data-testid={`${prefix}-gantt-row`} {...rowAttrs?.(row)}>{bar(row, scale)}</div>)}
        </div>
      </div>
    </div>
  </div>;
}
