"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { PackageCheck, Pencil, Plus, Repeat, Route, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AreaIcon } from "@/components/area-icon";
import { PageHeader } from "@/components/page-shell";
import { LIST_ACTIONS_COLUMN, LIST_TABLE_ROW, ListCard, ListCardGrid, ListFilterBar, ListTable, useListPrefs } from "@/components/list-filter-bar";
import { useEntryState } from "@/components/history-nav";
import { DelayedSkeleton, RowsSkeleton } from "@/components/skeleton";
import { Empty, FormPage, ShowMore } from "@/features/kfid/ui";
import { usePagedList } from "@/features/kfid/use-paged-list";
import { indicatorBadge, PILL_FIXED_WIDTH_MD } from "@/features/workflow/indicator-tone";
import { cn } from "@/lib/utils";
import { listSortOptions } from "@/lib/list-filter";
import { swedishDayKey } from "@/lib/swedish-time";
import { shortDay } from "@/lib/workflow/schedule";
import { useNativeTopBar } from "@/components/native";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { INTERVAL_TITLE } from "@/lib/workflow/interval-tabs";
import { PLAN_LIST_FILTER_LABEL, PLAN_LIST_FILTERS, PLAN_LIST_SCOPES, PLAN_LIST_SORTS, type PlanListFilter, type PlanListRow } from "@/lib/maintenance/plan-list";
import type { WorkListScope } from "@/lib/workflow/work-list";
import type { PagedList } from "@/lib/paged-list";
import { PLAN_LIST_HREF, planEditHref, planNewHref } from "@/lib/maintenance/plan-model";
import type { PlanChoices } from "./maintenance-plans";
import { PlanPage } from "./plan-page";

/**
 * Intervall › Underhållsplaner (ärende #25, 2026-12-04): every maintenance plan of the company on one list – the machine or
 * machine part, how often, who has it and when the next job is – with a search, and Ny underhållsplan where the machine is chosen in
 * the form. Ny underhållsplan and Ändra are a page of their own since release B (2026-12-07, "samma princip som Ny driftrond"):
 * `&new=1` (`&planPart=` when opened from a machine's card) and `&planId=…&edit=1` – ./plan-page.tsx, the same page from the
 * machine's card. Each occurrence is its own work order; the plan goes on when it is färdigställd. Visa fler (2026-12-05): the server
 * reads a page at a time, in the chosen order, and counts the chips (lib/maintenance/plan-list.ts).
 *
 * Släpp C (Enhetlighet, 2026-12-07: "Sortera och Rader/Kort som på Arbetsordrar"): the shared filter bar with Sortera and
 * Rader | Kort (remembered per person on the device), the rows in the shared table with column headings and the cards as ListCard.
 * A plan has no page of its own to open, so a row keeps its two buttons, Maskinen and Redigera, in the last column.
 */
type Row = PlanListRow;
type Answer = Partial<PlanChoices> & PagedList<Row> & { counts: Record<PlanListFilter, number>; canEdit: boolean };
const dayText = (day: string) => `${shortDay(day)} ${day.slice(0, 4)}`;
const hoursText = (value: number) => `${value.toLocaleString("sv-SE", { maximumFractionDigits: 1 })} h`;
const SORT_OPTIONS = listSortOptions(PLAN_LIST_SORTS);
const PLAN_SCOPES: readonly WorkListScope[] = PLAN_LIST_SCOPES;
const NO_SCOPES: readonly WorkListScope[] = [];
/** The columns from md (Underhållsplan, Status, the buttons) and from xl (also Hur ofta, Nästa, Ansvarig). */
const GRID = "md:grid-cols-[minmax(0,1fr)_6.5rem_12rem] xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_8.5rem_minmax(0,1fr)_6.5rem_12rem]";

export function MaintenancePlanList({ personId = "" }: { personId?: string }) {
  const router = useRouter();
  const [query, setQuery] = useEntryState("interval.plans.q", "");
  const [filter, setFilter] = useEntryState<PlanListFilter>("interval.plans.filter", "active");
  // Mina | Alla as Driftronder (2026-12-08): Mina is the plans I am Ansvarig for, and my groups' (lib/maintenance/plan-list.ts isMyPlan).
  const prefs = useListPrefs("maintenance-plans", personId, { sorts: PLAN_LIST_SORTS, scopes: personId ? PLAN_SCOPES : NO_SCOPES, scope: "all" });
  const params = useSearchParams();
  const list = usePagedList<Row, Answer>(`/api/maintenance?${new URLSearchParams({ part: "all_plans", filter, sort: prefs.sort, ...(prefs.scope ? { scope: prefs.scope } : {}), ...(query.trim() ? { q: query.trim() } : {}) })}`, { delayMs: query ? 250 : 0 });
  const { data, error } = list;
  const formOpen = params.get("new") === "1" || (params.get("edit") === "1" && Boolean(params.get("planId")));
  // The app: Ny underhållsplan is the plus in the top bar, as on every list (2026-12-14).
  const native = useNativeMode();
  useNativeTopBar(native && !formOpen ? { title: INTERVAL_TITLE, add: data?.canEdit ? { label: "Ny underhållsplan", onClick: () => router.push(planNewHref()), testId: "interval-plan-new" } : null } : null);
  // Ny underhållsplan / Redigera underhållsplan: the page of its own on this address (Avbryt and Spara come back where it was opened).
  const planId = params.get("edit") === "1" ? params.get("planId") : null;
  if (params.get("new") === "1" || planId) return <FormPage title={planId ? "Redigera underhållsplan" : "Ny underhållsplan"} size="page" back={PLAN_LIST_HREF} testId="plan-form-page"
    description="Vad som ska göras, hur ofta, vem som gör det och vilka förrådsartiklar som föreslås. Varje tillfälle blir en arbetsorder.">
    {(form) => <PlanPage planId={planId} partId={params.get("planPart")} form={form} onSaved={() => void list.reload()} />}
  </FormPage>;
  const today = swedishDayKey(new Date());
  const shown = list.items ?? [];
  const all = data?.counts.all ?? 0;
  const canEdit = Boolean(data?.canEdit);
  const nextText = (row: Row) => row.nextRunHours !== null ? (row.next ? `Nästa ${dayText(row.next)}` : `Nästa vid ${hoursText(row.nextRunHours)}`) : row.next ? `Nästa ${dayText(row.next)}` : row.isActive ? "Inget planerat" : "";
  const late = (row: Row) => Boolean(row.next && row.next < today);
  const newPlan = canEdit && !native ? <Button onClick={() => router.push(planNewHref())} data-testid="interval-plan-new"><Plus />Ny underhållsplan</Button> : null;
  const where = (row: Row) => row.partPath.join(" › ");
  const status = (row: Row, column = false) => <Badge variant="outline" className={cn("max-w-full shrink-0", column && PILL_FIXED_WIDTH_MD, indicatorBadge(row.isActive ? "success" : "neutral"))} data-testid="interval-plan-status">{row.isActive ? "Aktiv" : "Pausad"}</Badge>;
  const buttons = (row: Row) => <span className="flex flex-wrap items-center justify-end gap-1">
    <Button type="button" size="sm" variant="ghost" onClick={() => router.push(`/?view=maintenance&part=${encodeURIComponent(row.partId)}`)} data-testid="interval-plan-machine">Maskinen</Button>
    {canEdit ? <Button type="button" size="sm" variant="outline" onClick={() => router.push(planEditHref(row.id))} data-testid="interval-plan-edit"><Pencil />Redigera</Button> : null}
  </span>;
  const extras = (row: Row) => [
    row.round ? <span key="round" className="flex items-center gap-1"><Route className="size-3.5 text-muted-foreground" aria-hidden="true" />I driftronden {row.round}</span> : null,
    row.articles ? <span key="articles" className="flex items-center gap-1"><PackageCheck className="size-3.5 text-muted-foreground" aria-hidden="true" />{row.articles} {row.articles === 1 ? "förrådsartikel" : "förrådsartiklar"}</span> : null,
  ].filter(Boolean);
  return <div className="space-y-5" data-testid="interval-plans" data-view={prefs.view}>
    <PageHeader title={INTERVAL_TITLE} description="Underhållsplaner är återkommande underhåll på maskiner och maskindelar. Varje tillfälle blir en egen arbetsorder, och nästa skapas efter planens intervall." actions={newPlan} />
    {error ? <p role="alert" className="notice text-destructive">{error}</p> : null}
    <ListFilterBar testId="interval-plans"
      scope={prefs.scope ? { value: prefs.scope, scopes: PLAN_SCOPES, onChange: prefs.setScope } : undefined}
      chips={{ label: "Visa", chips: PLAN_LIST_FILTERS.map((value) => ({ value, label: PLAN_LIST_FILTER_LABEL[value], count: data ? data.counts[value] : null })), value: filter, onChange: setFilter, testId: "interval-plans-filter" }}
      search={{ label: "Sök underhållsplan", placeholder: "Sök plan, maskin eller ansvarig", value: query, onChange: setQuery, testId: "interval-plans-search" }}
      sort={{ value: prefs.sort, options: SORT_OPTIONS, onChange: prefs.setSort }}
      view={{ value: prefs.view, onChange: prefs.setView }} />
    {!data ? <DelayedSkeleton testId="interval-plans-loading"><div className="rounded-lg border bg-card px-4 py-3"><RowsSkeleton rows={4} label="Hämtar planerna…" /></div></DelayedSkeleton>
      : !all && !query.trim() && prefs.scope !== "mine" ? <Empty title="Inga underhållsplaner än" description="Skapa en plan för återkommande underhåll, till exempel byte av filter var sjätte månad.">{newPlan}</Empty>
      : !shown.length ? <div className="notice">Inget matchar urvalet. Ändra filter eller sökning.</div>
      : <>
        {prefs.view === "cards" ? <ListCardGrid testId="interval-plan-list" busy={list.busy}>{shown.map((row) => <ListCard key={row.id} testId="interval-plan" data={{ "data-plan-id": row.id }}
          icon={<AreaIcon area="round" icon={Repeat} />} title={row.name} subtitle={where(row)}
          badges={<>{status(row)}{nextText(row) ? <span className={cn("text-xs tabular-nums", late(row) ? "font-semibold text-danger" : "text-muted-foreground")} data-testid="interval-plan-next">{nextText(row)}</span> : null}</>}
          facts={[
            { icon: Repeat, label: "Hur ofta", value: row.intervalText },
            row.assignedToName ? { icon: UserRound, label: "Ansvarig", value: row.assignedToName } : null,
            row.round ? { icon: Route, label: "Driftrond", value: `I driftronden ${row.round}` } : null,
            row.articles ? { icon: PackageCheck, label: "Förrådsartiklar", value: `${row.articles} ${row.articles === 1 ? "förrådsartikel" : "förrådsartiklar"}` } : null,
          ]}
          footer={buttons(row)} />)}</ListCardGrid>
        : <ListTable label="Underhållsplaner" testId="interval-plan-list" busy={list.busy} grid={GRID} columns={[
          { label: "Underhållsplan" },
          { label: "Hur ofta", className: "hidden xl:block" },
          { label: "Nästa", className: "hidden xl:block" },
          { label: "Ansvarig", className: "hidden xl:block" },
          { label: "Status" },
          // Maskinen and Redigera: buttons of their own, so Åtgärder.
          LIST_ACTIONS_COLUMN,
        ]}>{shown.map((row) => <div key={row.id} role="row" data-testid="interval-plan" data-plan-id={row.id} className={cn(LIST_TABLE_ROW, "grid-cols-[minmax(0,1fr)_auto]", GRID)}>
          <div role="cell" className="flex min-w-0 items-center gap-3 max-md:col-span-2">
            <AreaIcon area="round" icon={Repeat} />
            <div className="min-w-0">
              <span className="block font-semibold [overflow-wrap:anywhere]" data-testid="interval-plan-name">{row.name}</span>
              <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{where(row)}</span>
              {/* Below xl the columns' facts stand under the name, as a work order's do. */}
              <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs xl:hidden">
                <span>{row.intervalText}</span>
                {nextText(row) ? <span className={late(row) ? "font-medium text-destructive" : undefined}>{nextText(row)}</span> : null}
                {row.assignedToName ? <span className="flex items-center gap-1"><UserRound className="size-3.5 text-muted-foreground" aria-hidden="true" />{row.assignedToName}</span> : null}
                {extras(row)}
              </span>
              {extras(row).length ? <span className="mt-1 hidden flex-wrap items-center gap-x-3 gap-y-1 text-xs xl:flex">{extras(row)}</span> : null}
            </div>
          </div>
          <div role="cell" className="hidden min-w-0 text-xs text-muted-foreground xl:block">{row.intervalText}</div>
          <div role="cell" className="hidden min-w-0 text-xs xl:block">{nextText(row) ? <span className={cn("tabular-nums", late(row) ? "font-semibold text-danger" : "text-muted-foreground")} data-testid="interval-plan-next">{nextText(row).replace(/^Nästa /, "")}</span> : <span className="text-muted-foreground">–</span>}</div>
          <div role="cell" className="hidden min-w-0 truncate text-xs text-muted-foreground xl:block" title={row.assignedToName || undefined}>{row.assignedToName || "Inte tilldelad"}</div>
          <div role="cell" className="min-w-0">{status(row, true)}</div>
          <div role="cell" className="min-w-0">{buttons(row)}</div>
        </div>)}</ListTable>}
        <ShowMore always shown={shown.length} total={data.total} hasMore={list.hasMore} busy={list.busy} onMore={() => void list.more()} testId="interval-plans-more" />
      </>}
  </div>;
}
