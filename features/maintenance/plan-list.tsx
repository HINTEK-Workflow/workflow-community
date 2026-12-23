"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PackageCheck, Pencil, Plus, Repeat, Route, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AreaIcon } from "@/components/area-icon";
import { PageHeader } from "@/components/page-shell";
import { LIST_TABLE_ROW, ListCard, ListCardGrid, ListFilterBar, ListTable, useListPrefs } from "@/components/list-filter-bar";
import { ListPreviewOn, useListPreviewPress } from "@/components/list-preview";
import { ListPreviewPane, PreviewRows, PreviewText } from "@/components/list-preview-pane";
import { ListSplit, type ListSplitPane } from "@/components/list-split";
import { useListSplit } from "@/components/list-split-context";
import { usePreview } from "@/features/previews/register-previews";
import { useEntryState } from "@/components/history-nav";
import { DelayedSkeleton, RowsSkeleton } from "@/components/skeleton";
import { Empty, FormPage, ShowMore } from "@/features/kfid/ui";
import { usePagedList } from "@/features/kfid/use-paged-list";
import { listMarksHead, MarkBox, MarkedButton, markFirst, markOne, MarkRow } from "@/components/list-marks";
import { useConfirm } from "@/features/kfid/confirm";
import { withoutRows } from "@/features/kfid/use-workspace-data";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { maintenancePost } from "./maintenance-api";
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
import { INTERVAL_MODE_LABELS, PLAN_LIST_HREF, PLAN_STATE_LABELS, planEditHref, planNewHref } from "@/lib/maintenance/plan-model";
import type { PlanChoices, PlanRecord } from "./maintenance-plans";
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
 * Markera flera (2026-12-21: never a button on each row): Redigera and Ta bort once, in the list's head, also in the app, where a
 * plan has no screen of its own; one with history is kept and says so (it is paused on the machine's card or in Redigera). The machine
 * under the plan's name leads to it, and without the preview the plan's name opens Redigera.
 */
type Row = PlanListRow;
type Answer = Partial<PlanChoices> & PagedList<Row> & { counts: Record<PlanListFilter, number>; canEdit: boolean };
const dayText = (day: string) => `${shortDay(day)} ${day.slice(0, 4)}`;
const hoursText = (value: number) => `${value.toLocaleString("sv-SE", { maximumFractionDigits: 1 })} h`;
const SORT_OPTIONS = listSortOptions(PLAN_LIST_SORTS);
const PLAN_SCOPES: readonly WorkListScope[] = PLAN_LIST_SCOPES;
const NO_SCOPES: readonly WorkListScope[] = [];
/**
 * The columns follow the list's own width (ListTable fluid, 2026-12-20: the list can have a preview beside it): from 42 rem
 * Underhållsplan and Status, from 56 rem also Hur ofta, Nästa and Ansvarig.
 */
const GRID = "@2xl:grid-cols-[minmax(0,1fr)_6.5rem] @4xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_8.5rem_minmax(0,1fr)_6.5rem]";
/** Förhandsvisning (2026-12-20): a plan has no page of its own, so the list's own address with the plan is what the pane shows. */
const previewHref = (row: Row) => `${PLAN_LIST_HREF}&planId=${encodeURIComponent(row.id)}`;
const machineHref = (partId: string) => `/?view=maintenance&part=${encodeURIComponent(partId)}`;
const orderHref = (id: string) => `/?view=workflow_task&taskType=WORK_ORDER&taskId=${encodeURIComponent(id)}`;

export function MaintenancePlanList({ personId = "" }: { personId?: string }) {
  const router = useRouter();
  const [query, setQuery] = useEntryState("interval.plans.q", "");
  const [filter, setFilter] = useEntryState<PlanListFilter>("interval.plans.filter", "active");
  // Mina | Alla as Driftronder (2026-12-08): Mina is the plans I am Ansvarig for, and my groups' (lib/maintenance/plan-list.ts isMyPlan).
  const prefs = useListPrefs("maintenance-plans", personId, { sorts: PLAN_LIST_SORTS, scopes: personId ? PLAN_SCOPES : NO_SCOPES, scope: "all" });
  const params = useSearchParams();
  const list = usePagedList<Row, Answer>(`/api/maintenance?${new URLSearchParams({ part: "all_plans", filter, sort: prefs.sort, ...(prefs.scope ? { scope: prefs.scope } : {}), ...(query.trim() ? { q: query.trim() } : {}) })}`, { delayMs: query ? 250 : 0 });
  const { data, error } = list;
  const [confirm, confirmElement] = useConfirm();
  const marking = useListMarks({ items: list.items ?? [], idOf: (row) => row.id, nameOf: (row) => row.name, can: () => Boolean(data?.canEdit) });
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
  const where = (row: Row) => <Link href={machineHref(row.partId)} className="tap-above hover:text-primary hover:underline" data-testid="interval-plan-machine">{row.partPath.join(" › ") || "Maskinen"}</Link>;
  const status = (row: Row, column = false) => <Badge variant="outline" className={cn("max-w-full shrink-0", column && PILL_FIXED_WIDTH_MD, indicatorBadge(row.isActive ? "success" : "neutral"))} data-testid="interval-plan-status">{row.isActive ? "Aktiv" : "Pausad"}</Badge>;
  const { marked } = marking;
  const removeMarked = () => marking.run({ confirm, noun: ["underhållsplan", "underhållsplaner"], after: (removed) => { list.mutate(withoutRows(removed)); return list.reload(); },
    question: marked.length === 1 ? { title: `Ta bort ${marked[0].name}?`, message: "Planen tas bort med sina vilande arbetsordrar. Det går inte att ångra.", confirmLabel: "Ta bort", tone: "danger" }
      : { title: `Ta bort ${marked.length} underhållsplaner?`, message: "Planerna tas bort med sina vilande arbetsordrar. Det går inte att ångra. En plan med historik blir kvar.", list: markedNames(marked.map((row) => row.name)), confirmLabel: "Ta bort", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => maintenancePost({ action: "delete_plan", id })) });
  const marksHead = (cards: boolean) => listMarksHead({ marks: marking.marks, testId: "interval-plans", cards, actions: <>
    <MarkedButton icon={Pencil} reason={markOne(marked.length, "en underhållsplan")} busy={marking.busy} onClick={() => router.push(planEditHref(marked[0]!.id))} testId="interval-plans-edit-marked">Redigera</MarkedButton>
    <MarkedButton danger reason={marked.length ? null : markFirst("underhållsplaner")} busy={marking.busy} onClick={() => void removeMarked()} testId="interval-plans-remove-marked">Ta bort</MarkedButton>
  </> });
  /** The preview's own buttons. */
  const buttons = (row: Row) => <span className="flex flex-wrap items-center justify-end gap-1">
    <Button type="button" size="sm" variant="ghost" onClick={() => router.push(machineHref(row.partId))} data-testid="interval-plan-machine">Maskinen</Button>
    {canEdit ? <Button type="button" size="sm" variant="outline" onClick={() => router.push(planEditHref(row.id))} data-testid="interval-plan-edit"><Pencil />Redigera</Button> : null}
  </span>;
  const extras = (row: Row) => [
    row.round ? <span key="round" className="flex items-center gap-1"><Route className="size-3.5 text-muted-foreground" aria-hidden="true" />I driftronden {row.round}</span> : null,
    row.articles ? <span key="articles" className="flex items-center gap-1"><PackageCheck className="size-3.5 text-muted-foreground" aria-hidden="true" />{row.articles} {row.articles === 1 ? "förrådsartikel" : "förrådsartiklar"}</span> : null,
  ].filter(Boolean);
  // Lista med förhandsvisning (2026-12-20, beslut 2026-12-13): a press on the plan's name or card shows the plan beside the list –
  // what is done, the checklist, the coming occurrences and the articles, as the machine's card shows it – with Maskinen and Redigera.
  const pane = (open: ListSplitPane) => <PlanPreview open={open} row={shown.find((row) => previewHref(row) === open.href) ?? null} loaded={Boolean(data)} nextText={nextText} buttons={buttons} />;
  return <ListSplit list="maintenance_plans" paneOnly enabled={!native} personId={personId} pane={pane}><div className="space-y-5" data-testid="interval-plans" data-view={prefs.view}>
    {confirmElement}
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
        {prefs.view === "cards" ? <ListCardGrid testId="interval-plan-list" busy={list.busy} marks={marksHead(true)}>{shown.map((row) => <ListPreviewOn key={row.id}>{(previewing) => <ListCard testId="interval-plan" data={{ "data-plan-id": row.id }}
          {...(previewing ? { href: previewHref(row), action: "Visa" } : canEdit ? { href: planEditHref(row.id), action: "Redigera" } : {})}
          mark={<MarkBox card marks={marking.marks} id={row.id} name={row.name} />}
          icon={<AreaIcon area="round" icon={Repeat} />} title={row.name} subtitle={where(row)}
          badges={<>{status(row)}{nextText(row) ? <span className={cn("text-xs tabular-nums", late(row) ? "font-semibold text-danger" : "text-muted-foreground")} data-testid="interval-plan-next">{nextText(row)}</span> : null}</>}
          facts={[
            { icon: Repeat, label: "Hur ofta", value: row.intervalText },
            row.assignedToName ? { icon: UserRound, label: "Ansvarig", value: row.assignedToName } : null,
            row.round ? { icon: Route, label: "Driftrond", value: `I driftronden ${row.round}` } : null,
            row.articles ? { icon: PackageCheck, label: "Förrådsartiklar", value: `${row.articles} ${row.articles === 1 ? "förrådsartikel" : "förrådsartiklar"}` } : null,
          ]} />}</ListPreviewOn>)}</ListCardGrid>
        : <ListTable fluid label="Underhållsplaner" testId="interval-plan-list" busy={list.busy} grid={GRID} columns={[
          { label: "Underhållsplan" },
          { label: "Hur ofta", className: "hidden @4xl:block" },
          { label: "Nästa", className: "hidden @4xl:block" },
          { label: "Ansvarig", className: "hidden @4xl:block" },
          { label: "Status" },
        ]} marks={marksHead(false)}>{shown.map((row) => <MarkRow key={row.id} marks={marking.marks} id={row.id} name={row.name}><PlanRow row={row}>
          <div role="cell" className="flex min-w-0 items-center gap-3">
            <AreaIcon area="round" icon={Repeat} />
            <div className="min-w-0">
              <PlanName row={row} canEdit={canEdit} />
              <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{where(row)}</span>
              {/* Below 56 rem the columns' facts stand under the name, as a work order's do. */}
              <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs @4xl:hidden">
                <span>{row.intervalText}</span>
                {nextText(row) ? <span className={late(row) ? "font-medium text-destructive" : undefined}>{nextText(row)}</span> : null}
                {row.assignedToName ? <span className="flex items-center gap-1"><UserRound className="size-3.5 text-muted-foreground" aria-hidden="true" />{row.assignedToName}</span> : null}
                {extras(row)}
              </span>
              {extras(row).length ? <span className="mt-1 hidden flex-wrap items-center gap-x-3 gap-y-1 text-xs @4xl:flex">{extras(row)}</span> : null}
            </div>
          </div>
          <div role="cell" className="hidden min-w-0 text-xs text-muted-foreground @4xl:block">{row.intervalText}</div>
          <div role="cell" className="hidden min-w-0 text-xs @4xl:block">{nextText(row) ? <span className={cn("tabular-nums", late(row) ? "font-semibold text-danger" : "text-muted-foreground")} data-testid="interval-plan-next">{nextText(row).replace(/^Nästa /, "")}</span> : <span className="text-muted-foreground">–</span>}</div>
          <div role="cell" className="hidden min-w-0 truncate text-xs text-muted-foreground @4xl:block" title={row.assignedToName || undefined}>{row.assignedToName || "Inte tilldelad"}</div>
          <div role="cell" className="min-w-0">{status(row, true)}</div>
        </PlanRow></MarkRow>)}</ListTable>}
        <ShowMore always shown={shown.length} total={data.total} hasMore={list.hasMore} busy={list.busy} onMore={() => void list.more()} testId="interval-plans-more" />
      </>}
  </div></ListSplit>;
}

/** A row of Rader: beside the preview the shown plan's row is marked and keeps its place (as Dokument's). */
function PlanRow({ row, children }: { row: Row; children: ReactNode }) {
  const split = useListSplit();
  const href = previewHref(row);
  const pressable = useListPreviewPress();
  return <div role="row" data-testid="interval-plan" data-plan-id={row.id} className={cn(LIST_TABLE_ROW, "grid-cols-[minmax(0,1fr)_auto]", GRID, pressable && "tap-card hover:bg-[var(--surface-hover)] has-[a.stretched-link:focus-visible]:ring-2 has-[a.stretched-link:focus-visible]:ring-inset has-[a.stretched-link:focus-visible]:ring-ring")} data-work-key={href} data-open-beside={split.openHref === href || undefined}>{children}</div>;
}

/** The plan's name, which covers its row: a press shows the plan beside the list and turns the preview on; without room for the pane the name opens Redigera. */
function PlanName({ row, canEdit }: { row: Row; canEdit: boolean }) {
  const className = "block font-semibold [overflow-wrap:anywhere]";
  return useListPreviewPress() ? <Link href={previewHref(row)} className={cn(className, "stretched-link outline-none hover:text-primary")} data-testid="interval-plan-name">{row.name}</Link>
    : canEdit ? <Link href={planEditHref(row.id)} className={cn(className, "hover:text-primary")} data-testid="interval-plan-name">{row.name}</Link>
    : <span className={className} data-testid="interval-plan-name">{row.name}</span>;
}

/**
 * The pane beside the list: the plan as the machine's card shows it (GET part=plans, Underhåll's read rule – the same as the list's), so
 * nothing is shown that the person could not read on the machine. The list's row gives the name and the facts at once.
 */
function PlanPreview({ open, row, loaded, nextText, buttons }: { open: ListSplitPane; row: Row | null; loaded: boolean; nextText: (row: Row) => string; buttons: (row: Row) => ReactNode }) {
  if (!row) return <ListPreviewPane kind="Underhållsplan" title="Underhållsplan" focusKey={open.focusKey} onClose={open.onClose} testId="interval-plan-pane"
    loading={loaded ? undefined : "Hämtar planen…"} error={loaded ? "Planen finns inte i listan längre. Ändra filter eller sökning." : undefined} />;
  return <PlanPreviewOf key={row.id} open={open} row={row} nextText={nextText} buttons={buttons} />;
}
function PlanPreviewOf({ open, row, nextText, buttons }: { open: ListSplitPane; row: Row; nextText: (row: Row) => string; buttons: (row: Row) => ReactNode }) {
  const { data, error } = usePreview<{ plans: PlanRecord[] }>(`/api/maintenance?part=plans&id=${encodeURIComponent(row.partId)}`);
  const plan = data?.plans.find((item) => item.id === row.id) ?? null;
  const occurrenceHref = (occurrence: PlanRecord["coming"][number]) => occurrence.itemId ? `/?view=maintenance&item=${encodeURIComponent(occurrence.itemId)}` : orderHref(occurrence.id);
  const minutes = plan?.estimatedMinutes ?? null;
  return <ListPreviewPane kind="Underhållsplan" title={row.name} focusKey={open.focusKey} onClose={open.onClose} testId="interval-plan-pane"
    badges={<Badge variant="outline" className={indicatorBadge(row.isActive ? "success" : "neutral")}>{row.isActive ? "Aktiv" : "Pausad"}</Badge>}
    controls={<div data-testid="interval-plan-pane-actions">{buttons(row)}</div>}
    error={error || (data && !plan ? "Planen hittades inte på maskinen." : undefined)} loading={data || error ? undefined : "Hämtar planen…"}
    facts={[
      { label: "Maskin", value: <Link className="text-primary hover:underline" href={machineHref(row.partId)}>{row.partPath.join(" › ") || "Maskinen"}</Link> },
      { label: "Hur ofta", value: [row.intervalText, plan && plan.unit !== "RUN_HOURS" && plan.intervalMode ? INTERVAL_MODE_LABELS[plan.intervalMode].toLowerCase() : ""].filter(Boolean).join(", ") },
      { label: "Nästa", value: nextText(row) || "–" },
      { label: "Ansvarig", value: row.assignedToName || "Inte tilldelad" },
      row.round ? { label: "Driftrond", value: row.round } : null,
      minutes ? { label: "Beräknad tid", value: minutes < 60 ? `${minutes} min` : `${(minutes / 60).toLocaleString("sv-SE", { maximumFractionDigits: 1 })} h` } : null,
      plan?.last ? { label: "Senast", value: <Link className="text-primary hover:underline" href={occurrenceHref(plan.last)}>{PLAN_STATE_LABELS[plan.last.state]} {dayText(plan.last.due)}</Link> } : null,
    ]}>
    <PreviewText>{plan?.description}</PreviewText>
    {plan?.waitingText ? <p className="notice text-xs" role="status">{plan.waitingText}</p> : null}
    {plan ? <PreviewRows title="Checklista" testId="interval-plan-pane-checklist" rows={(plan.checklist ?? []).map((point, index) => ({ id: String(index), name: point }))} /> : null}
    {plan ? <PreviewRows title="Kommande" testId="interval-plan-pane-coming" rows={plan.coming.slice(0, 6).map((occurrence) => ({ id: occurrence.id, name: dayText(occurrence.due), href: occurrenceHref(occurrence),
      note: occurrence.itemId && occurrence.workOrderTitle ? `i ${occurrence.workOrderTitle}` : undefined, value: PLAN_STATE_LABELS[occurrence.state] }))} total={plan.coming.length} /> : null}
    {plan ? <PreviewRows title="Förrådsartiklar" rows={(plan.articles ?? []).map((article) => ({ id: article.itemId, name: article.name, value: `${article.quantity.toLocaleString("sv-SE")} ${article.unit}`.trim() }))} /> : null}
  </ListPreviewPane>;
}
