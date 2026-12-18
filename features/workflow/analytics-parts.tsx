"use client";

import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { LucideIcon } from "lucide-react";
import { Segmented } from "@/components/list-filter-bar";
import { Input } from "@/components/ui/input";
import { GrowBar, Sparkline, Trend } from "@/features/overview/viz";
import { addReportDays, changePercent, type RankedRow } from "@/lib/analytics/report";
import { formatSwedish } from "@/lib/swedish-time";

/** The pieces Beteendeanalys and Kontakter › Statistik are drawn with (shared since 2026-12-14): the period, the key figures, the chart and the ranked list. */
export const PRESETS = [{ days: 7, label: "7 dagar" }, { days: 30, label: "30 dagar" }, { days: 90, label: "90 dagar" }, { days: 365, label: "12 månader" }] as const;
export const number = (value: number) => value.toLocaleString("sv-SE");
export const day = (value: string) => formatSwedish(`${value}T12:00:00`, { day: "numeric", month: "short" });
export const percentText = (value: number | null) => (value === null ? "–" : `${value.toLocaleString("sv-SE", { maximumFractionDigits: 1 })} %`);
export const signed = (value: number, unit: string) => `${value > 0 ? "+" : value < 0 ? "−" : "±"}${Math.abs(value).toLocaleString("sv-SE", { maximumFractionDigits: 1 })}${unit}`;


/** The two series colours of the shared chart palette (blue, orange), stepped for the dark surface; checked with the data-viz validator. For what stands in `.analytics-viz`. */
export const VizColors = () => <style>{`.analytics-viz{--viz-1:#2a78d6;--viz-2:#eb6834}html[data-theme="dark"] .analytics-viz{--viz-1:#3987e5;--viz-2:#d95926}`}</style>;

/** The period: the shared segmented control (ärende #8, 2026-11-26), as high as the date fields beside it; dates of one's own leave none marked. */
export type DateRange = { from: string; to: string };
export function PeriodFields({ range, today, latest, onChange }: { range: DateRange; today: string; /** The last day that can be chosen. */ latest?: string; onChange: (range: DateRange) => void }) {
  return <>
    <Segmented label="Snabbval för perioden" value={String(PRESETS.find((preset) => range.to === today && range.from === addReportDays(today, -(preset.days - 1)))?.days ?? "")}
      onChange={(days) => onChange({ from: addReportDays(today, -(Number(days) - 1)), to: today })} options={PRESETS.map((preset) => ({ value: String(preset.days), label: preset.label }))} />
    <label className="space-y-1 text-xs text-muted-foreground">Från<Input type="date" aria-label="Från datum" value={range.from} max={range.to} onChange={(event) => event.target.value && onChange({ ...range, from: event.target.value })} /></label>
    <label className="space-y-1 text-xs text-muted-foreground">Till<Input type="date" aria-label="Till datum" value={range.to} min={range.from} max={latest} onChange={(event) => event.target.value && onChange({ ...range, to: event.target.value })} /></label>
  </>;
}

/** One series of a time chart: its key in the rows, its name and its colour (the two shared chart colours). */
export type Series = { key: string; name: string; color: "var(--viz-1)" | "var(--viz-2)" };
export type Point = { name: string } & Record<string, number | string>;

/**
 * A count over time (the app's Recharts look, as Uppgiftsstatistik): one axis, a recessive grid, a legend with two series
 * or more, a tooltip on hover and, under it, the same figures as a table. Fixed height, so nothing moves when it draws.
 */
export function TimeChart({ rows, series, kind, label, testId, tableTestId, unit, height = "h-64" }: {
  rows: Point[]; series: Series[]; kind: "bar" | "line"; label: string; testId: string; tableTestId: string; unit: string; height?: string;
}) {
  const axis = { tick: { fontSize: 12, fill: "var(--muted-foreground)" }, tickLine: false } as const;
  const tooltip = <Tooltip cursor={kind === "bar" ? { fill: "var(--muted)", opacity: 0.5 } : { stroke: "var(--border)" }} contentStyle={{ background: "var(--card)", color: "var(--foreground)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />;
  const grid = <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />;
  const legend = series.length > 1 ? <Legend wrapperStyle={{ fontSize: 12 }} /> : null;
  const margin = { top: 12, right: 8, left: -18, bottom: 0 };
  return <>
    <div className={`${height} min-w-0 overflow-hidden`} role="img" aria-label={label} data-testid={testId}>
      <ResponsiveContainer width="100%" height="100%">
        {kind === "bar" ? <BarChart data={rows} margin={margin} barGap={2}>
          {grid}<XAxis dataKey="name" {...axis} minTickGap={24} /><YAxis allowDecimals={false} {...axis} axisLine={false} />{tooltip}{legend}
          {series.map((item) => <Bar key={item.key} name={item.name} dataKey={item.key} fill={item.color} radius={[4, 4, 0, 0]} maxBarSize={18} />)}
        </BarChart> : <LineChart data={rows} margin={margin}>
          {grid}<XAxis dataKey="name" {...axis} minTickGap={24} /><YAxis allowDecimals={false} {...axis} axisLine={false} />{tooltip}{legend}
          {series.map((item) => <Line key={item.key} type="monotone" name={item.name} dataKey={item.key} stroke={item.color} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} />)}
        </LineChart>}
      </ResponsiveContainer>
    </div>
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-xs font-medium text-primary">Visa som tabell</summary>
      <div className="mt-2 max-h-72 overflow-auto rounded-lg border">
        <table className="w-full text-left text-xs" data-testid={tableTestId}>
          <caption className="sr-only">{label}</caption>
          <thead className="sticky top-0 bg-secondary"><tr><th scope="col" className="px-3 py-2">{unit}</th>{series.map((item) => <th key={item.key} scope="col" className="px-3 py-2 text-right">{item.name}</th>)}</tr></thead>
          <tbody>{rows.map((row) => <tr key={row.name} className="border-t"><th scope="row" className="px-3 py-1.5 font-normal">{row.name}</th>{series.map((item) => <td key={item.key} className="px-3 py-1.5 text-right tabular-nums">{number(Number(row[item.key]) || 0)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  </>;
}

/** A ranked list: the label, the count and its share, with a thin bar (the overview's GrowBar). */
export function RankedList({ title, rows, testId, color = "bg-[var(--viz-1)]", empty = "Inget under perioden." }: { title: string; rows: RankedRow[]; testId: string; color?: string; empty?: string }) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  return <div className="min-w-0" data-testid={testId}>
    <h3 className="mb-3 text-sm font-semibold">{title}</h3>
    {total ? <ul className="space-y-3">
      {rows.map((row) => <li key={row.key}>
        <div className="mb-1 flex justify-between gap-3 text-sm"><span className="min-w-0 truncate">{row.label}</span><span className="shrink-0 tabular-nums"><strong>{number(row.count)}</strong> <span className="text-xs text-muted-foreground">{percentText(row.share)}</span></span></div>
        <GrowBar value={row.count} max={max} fill={color} />
      </li>)}
    </ul> : <p className="text-sm text-muted-foreground">{empty}</p>}
  </div>;
}

export type Tile = { label: string; value: string; detail: string; icon: LucideIcon; tone: string; testId: string; change: ReactNode; spark?: number[] };

export const noChange = <span className="text-xs text-muted-foreground">–</span>;
/** The change against the period before in percent; "Ny" when the period before had nothing. */
export function change(now: number, before: number): ReactNode {
  const value = changePercent(now, before);
  if (value === null) return now > 0 ? <Trend value={1} text="Ny" good="up" /> : noChange;
  return <Trend value={value} text={signed(value, " %")} good="up" />;
}
/** A share's change in percentage points. */
export function changePoints(now: number | null, before: number | null): ReactNode {
  if (now === null || before === null) return noChange;
  const points = Math.round((now - before) * 10) / 10;
  return <Trend value={points} text={signed(points, " p")} good="up" />;
}

export function KpiTile({ tile }: { tile: Tile }) {
  const Icon = tile.icon;
  return <div className={`stat-card stat-${tile.tone} !items-start`} data-testid={tile.testId}>
    <span className="stat-icon"><Icon className="size-5" /></span>
    <div className="min-w-0 flex-1">
      <p className="truncate text-xs text-muted-foreground">{tile.label}</p>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1"><span className="text-2xl font-semibold tabular-nums">{tile.value}</span><span title="Mot perioden före">{tile.change}</span></p>
      <p className="truncate text-xs text-muted-foreground">{tile.detail}</p>
      {/* Always the same height, so a tile without a line keeps the row even. */}
      <div className="mt-2 h-6 text-[var(--viz-1)]" aria-hidden="true">{tile.spark && tile.spark.length > 1 && tile.spark.some(Boolean) ? <Sparkline values={tile.spark} height={24} label={`${tile.label} per dag`} /> : null}</div>
    </div>
  </div>;
}
