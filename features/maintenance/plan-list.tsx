"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, PackageCheck, Pencil, Repeat, Route, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-shell";
import { ListFilterBar } from "@/components/list-filter-bar";
import { useEntryState } from "@/components/history-nav";
import { Empty, Panel, RowsSkeleton } from "@/features/kfid/ui";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { useLoadEffect } from "@/lib/use-load-effect";
import { swedishDayKey } from "@/lib/swedish-time";
import { shortDay } from "@/lib/workflow/schedule";
import { INTERVAL_TITLE } from "@/lib/workflow/interval-tabs";
import { announce } from "@/lib/workflow/toast";
import { maintenanceGet } from "./maintenance-api";
import { PlanDialog, type PlanChoices, type PlanRecord } from "./maintenance-plans";

/**
 * Intervall › Underhållsplaner (ärende #25, 2026-12-04): every maintenance plan of the company on one list – the machine or
 * machine part, how often, who has it and when the next job is – with a search, and Ny underhållsplan where the machine is chosen in
 * the form. Ändra opens the same form as on the machine's card (lib/maintenance/plan-server.ts), and the machine's card keeps its
 * own Ny plan. Each occurrence is its own work order; the plan goes on when it is färdigställd.
 */
type Row = { id: string; partId: string; name: string; partPath: string[]; intervalText: string; isActive: boolean; assignedToName: string; next: string | null; nextRunHours: number | null; round: string | null; articles: number };
type Answer = PlanChoices & { plans: Row[]; total: number; truncated: boolean; canEdit: boolean };
const FILTERS = ["all", "active", "paused"] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_LABEL: Record<Filter, string> = { all: "Alla", active: "Aktiva", paused: "Pausade" };
const matches = (row: Row, filter: Filter) => filter === "all" || (filter === "active" ? row.isActive : !row.isActive);
const dayText = (day: string) => `${shortDay(day)} ${day.slice(0, 4)}`;
const hoursText = (value: number) => `${value.toLocaleString("sv-SE", { maximumFractionDigits: 1 })} h`;

export function MaintenancePlanList() {
  const router = useRouter();
  const [data, setData] = useState<Answer | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useEntryState("interval.plans.q", "");
  const [filter, setFilter] = useEntryState<Filter>("interval.plans.filter", "active");
  const [editing, setEditing] = useState<{ plan: PlanRecord | null; partId: string | null } | null>(null);
  const load = useCallback(async () => {
    try { setData(await maintenanceGet<Answer>("part=all_plans")); setError(""); } catch (cause) { setError((cause as Error).message); }
  }, []);
  useLoadEffect(load);
  // Ändra: the plan as the machine's card reads it (all its fields), in the same form.
  const edit = async (row: Row) => {
    try {
      const part = await maintenanceGet<{ plans: PlanRecord[] }>(`part=plans&id=${encodeURIComponent(row.partId)}`);
      const plan = part.plans.find((item) => item.id === row.id);
      if (!plan) { announce("Planen hittades inte. Läs in sidan igen.", true); return; }
      setEditing({ plan, partId: row.partId });
    } catch (cause) { announce((cause as Error).message, true); }
  };
  const today = swedishDayKey(new Date());
  const needle = query.trim().toLocaleLowerCase("sv-SE");
  const searched = (data?.plans ?? []).filter((row) => !needle || [row.name, ...row.partPath, row.assignedToName, row.round ?? ""].some((text) => text.toLocaleLowerCase("sv-SE").includes(needle)));
  const counts = Object.fromEntries(FILTERS.map((value) => [value, searched.filter((row) => matches(row, value)).length])) as Record<Filter, number>;
  // Nearest next job first; a plan with nothing coming last; then by name.
  const shown = searched.filter((row) => matches(row, filter)).sort((a, b) => (a.next ?? "9999").localeCompare(b.next ?? "9999") || a.name.localeCompare(b.name, "sv"));
  const nextText = (row: Row) => row.nextRunHours !== null ? (row.next ? `Nästa ${dayText(row.next)}` : `Nästa vid ${hoursText(row.nextRunHours)}`) : row.next ? `Nästa ${dayText(row.next)}` : row.isActive ? "Inget planerat" : "";
  const newPlan = data?.canEdit ? <Button onClick={() => setEditing({ plan: null, partId: null })} data-testid="interval-plan-new"><CalendarPlus />Ny underhållsplan</Button> : null;
  return <div className="space-y-6" data-testid="interval-plans">
    <PageHeader title={INTERVAL_TITLE} description="Underhållsplaner är återkommande underhåll på maskiner och maskindelar. Varje tillfälle blir en egen arbetsorder, och nästa skapas efter planens intervall." actions={newPlan} />
    {error ? <p role="alert" className="notice text-destructive">{error}</p> : null}
    <ListFilterBar testId="interval-plans"
      chips={{ label: "Visa", chips: FILTERS.map((value) => ({ value, label: FILTER_LABEL[value], count: data ? counts[value] : null })), value: filter, onChange: setFilter, testId: "interval-plans-filter" }}
      search={{ label: "Sök underhållsplan", placeholder: "Plan, maskin eller ansvarig…", value: query, onChange: setQuery, testId: "interval-plans-search" }} />
    <Panel title="Underhållsplaner" icon={Repeat} description={data ? `${data.total} ${data.total === 1 ? "plan" : "planer"}${data.truncated ? ", de första visas" : ""}.` : "Hämtar planerna…"}>
      {!data ? <RowsSkeleton rows={4} label="Hämtar planerna…" />
        : !data.total ? <Empty title="Inga underhållsplaner än" description="Skapa en plan för återkommande underhåll, till exempel byte av filter var sjätte månad.">{newPlan}</Empty>
        : !shown.length ? <div className="notice">Inget matchar urvalet. Ändra filter eller sökning.</div>
        : <ul className="-mx-4 divide-y border-y text-sm" data-testid="interval-plan-list">{shown.map((row) => <li key={row.id} className="flex flex-wrap items-start gap-2 px-5 py-3" data-testid="interval-plan">
          <span className="min-w-0 flex-1 basis-64">
            <span className="block font-semibold [overflow-wrap:anywhere]">{row.name}</span>
            <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{row.partPath.join(" › ")}</span>
            <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span>{row.intervalText}</span>
              {nextText(row) ? <span className={row.next && row.next < today ? "font-medium text-destructive" : undefined} data-testid="interval-plan-next">{nextText(row)}</span> : null}
              {row.assignedToName ? <span className="flex items-center gap-1"><UserRound className="size-3.5 text-muted-foreground" aria-hidden="true" />{row.assignedToName}</span> : null}
              {row.round ? <span className="flex items-center gap-1"><Route className="size-3.5 text-muted-foreground" aria-hidden="true" />I driftronden {row.round}</span> : null}
              {row.articles ? <span className="flex items-center gap-1"><PackageCheck className="size-3.5 text-muted-foreground" aria-hidden="true" />{row.articles} {row.articles === 1 ? "förrådsartikel" : "förrådsartiklar"}</span> : null}
            </span>
          </span>
          {row.isActive ? null : <Badge variant="outline" className={indicatorBadge("neutral")}>Pausad</Badge>}
          <span className="flex items-center gap-1">
            <Button type="button" size="sm" variant="ghost" onClick={() => router.push(`/?view=maintenance&part=${encodeURIComponent(row.partId)}`)} data-testid="interval-plan-machine">Maskinen</Button>
            {data.canEdit ? <Button type="button" size="sm" variant="outline" onClick={() => void edit(row)} data-testid="interval-plan-edit"><Pencil />Ändra</Button> : null}
          </span>
        </li>)}</ul>}
    </Panel>
    {editing && data ? <PlanDialog partId={editing.partId} plan={editing.plan} choices={{ members: data.members, groups: data.groups, rounds: data.rounds }}
      onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await load(); }} /> : null}
  </div>;
}
