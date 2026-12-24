"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarClock, ListChecks, Pencil, Play, Plus, Repeat, Route } from "lucide-react";
import { RowChevron } from "@/components/row-chevron";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { listMarksHead, markFirst, markOne, MarkBox, MarkedButton } from "@/components/list-marks";
import { DialogActions, Empty, Field, Modal, RowsSkeleton } from "@/features/kfid/ui";
import { TabTop } from "./part-tab";
import { useConfirm } from "@/features/kfid/confirm";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { announce } from "@/lib/workflow/toast";
import { useViewRead } from "@/features/kfid/use-held-view";
import { shortDay } from "@/lib/workflow/schedule";
import { cn } from "@/lib/utils";
import { INTERVAL_MODE_LABELS, PLAN_STATE_LABELS, PLAN_STATE_TONES, planEditHref, planNewHref, type IntervalMode, type PlanOccurrenceState, type PlanUnit } from "@/lib/maintenance/plan-model";
import { pauseRemovalStep } from "@/lib/maintenance/removal";
import { maintenancePost, removalOf } from "./maintenance-api";
import { plansRead, refreshMaintenance } from "./maintenance-reads";
import { PlanFollowUpCard } from "./maintenance-follow-up";
import { ChangeHistorySection } from "@/features/traceability/change-history";
import { planArticlesText } from "@/lib/maintenance/plan-articles";
import { useRouter } from "next/navigation";

/**
 * Planer (2026-10-30, återkommande underhåll): the part's maintenance plans – what is done and how often – with each
 * plan's coming work orders. A vilande work order shows as Vilande on its day (also in Planering → Kalender); Aktivera makes
 * it active before the day, Skjut upp gives it another day and the plan's following ones move with it. The server decides
 * every right; the rules are in lib/maintenance/plan-model.ts.
 *
 * Underhåll som ett enklare underhållssystem (2026-11-27): a plan has an instruction and a short checklist that follow
 * every occurrence, and can be done in a driftrond ("Var görs det") – then each occurrence is an item in the round's work order
 * instead of a work order of its own. Above the plans: how well the part's plans are kept (./maintenance-follow-up.tsx).
 */
type Occurrence = {
  id: string; title: string; due: string; state: PlanOccurrenceState; pinned: boolean; assignedToName: string;
  /** In a round (2026-11-27): the item, and the round's work order that holds it. */
  itemId?: string | null; workOrderId?: string | null; workOrderTitle?: string;
};
type Plan = {
  id: string; partId: string; name: string; description: string; unit: PlanUnit; every: number; intervalText: string; startDate: string; nextRunHours: number | null;
  assignedToUserId: string | null; assignedToName: string; estimatedMinutes: number | null; isActive: boolean; version: number; coming: Occurrence[]; last: Occurrence | null;
  checklist?: string[]; round?: { id: string; title: string } | null; waitingText?: string;
  /** Fast schema or Räkna från senaste utförda (2026-11-27); an older answer (the demo) may lack it. */
  intervalMode?: IntervalMode;
  /** Grupper (2026-12-04): the group the plan's work orders are for. */
  assignedGroupId?: string | null;
  /** Förrådsartiklar (ärende #25): what each work order suggests. */
  articles?: { itemId: string; name: string; unit: string; quantity: number; locationId: string | null }[];
};
type RoundChoice = { id: string; title: string; ruleText: string; active: boolean };
type Choice = { id: string; name: string };
type Plans = { plans: Plan[]; runHours: number | null; members: Choice[]; rounds?: RoundChoice[]; groups?: Choice[]; canEdit: boolean; canActivate: boolean };
/** What Ny plan and Ändra choose from: the people, the groups and the rounds (the same on the machine's card and under Intervall). */
export type PlanChoices = { members: Choice[]; groups: Choice[]; rounds: RoundChoice[] };
export type { Plan as PlanRecord };

const orderHref = (id: string) => `/?view=workflow_task&taskType=WORK_ORDER&taskId=${encodeURIComponent(id)}`;
const itemHref = (id: string) => `/?view=maintenance&item=${encodeURIComponent(id)}`;
const occurrenceHref = (occurrence: Occurrence) => occurrence.itemId ? itemHref(occurrence.itemId) : orderHref(occurrence.id);
const dayText = (day: string) => day ? `${shortDay(day)} ${day.slice(0, 4)}` : "–";
const hoursText = (value: number) => `${value.toLocaleString("sv-SE", { maximumFractionDigits: 1 })} h`;

export function PartPlans({ partId }: { partId: string }) {
  const { data, error, reload } = useViewRead(plansRead<Plans>(partId));
  const load = async () => { refreshMaintenance(); await reload(); };
  // Ny plan and Ändra are a page of their own (release B, 2026-12-07): the plan id in the address; Avbryt and Spara come back here.
  const router = useRouter();
  const [moving, setMoving] = useState<Occurrence | null>(null);
  const [confirm, confirmElement] = useConfirm();
  const activate = async (occurrence: Occurrence) => {
    try { await maintenancePost({ action: "activate_order", id: occurrence.id }); announce("Arbetsordern är aktiv."); await load(); } catch (cause) { announce((cause as Error).message, true); }
  };
  // Ta bort säger det före (2026-12-01): a plan with history is offered Pausa in the question, never a red Ta bort that fails.
  const remove = async (plan: Plan) => {
    try {
      const step = pauseRemovalStep(plan, await removalOf("plan", plan.id), "Planen tas bort med sina vilande arbetsordrar. Det går inte att ångra.");
      if (step.act === "blocked") { announce(step.reason, true); return; }
      if (step.act === "keep") {
        if (!(await confirm({ title: step.title, message: step.message, confirmLabel: step.confirmLabel, tone: "default" }))) return;
        await maintenancePost({ action: "update_plan", id: plan.id, version: plan.version, plan: planBody(plan, { isActive: false }) });
        announce(`${plan.name} är pausad.`);
      } else {
        if (!(await confirm({ title: step.title, message: step.message, confirmLabel: "Ta bort", tone: "danger" }))) return;
        await maintenancePost({ action: "delete_plan", id: plan.id });
        announce("Planen togs bort.");
      }
      await load();
    } catch (cause) { announce((cause as Error).message, true); }
  };
  // Markera flera (2026-12-21: never a button on each row). One alone is asked about with what the server says of its history.
  const marking = useListMarks({ items: data?.plans ?? [], idOf: (plan) => plan.id, nameOf: (plan) => plan.name, can: () => Boolean(data?.canEdit) });
  const { marked } = marking;
  const removeMarked = () => marked.length === 1 ? remove(marked[0]!) : marking.run({ confirm, noun: ["underhållsplan", "underhållsplaner"], after: load,
    question: { title: `Ta bort ${marked.length} underhållsplaner?`, message: "Planerna tas bort med sina vilande arbetsordrar. Det går inte att ångra. En plan med historik blir kvar.", list: markedNames(marked.map((plan) => plan.name)), confirmLabel: "Ta bort", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => maintenancePost({ action: "delete_plan", id })) });
  const marksHead = listMarksHead({ marks: marking.marks, testId: "maintenance-plans", actions: <>
    <MarkedButton icon={Pencil} reason={markOne(marked.length, "en plan")} busy={marking.busy} onClick={() => router.push(planEditHref(marked[0]!.id))} testId="maintenance-plans-edit-marked">Redigera</MarkedButton>
    <MarkedButton danger reason={marked.length ? null : markFirst("planer")} busy={marking.busy} onClick={() => void removeMarked()} testId="maintenance-plans-remove-marked">Ta bort</MarkedButton>
  </> });
  if (error && !data) return <p role="alert" className="notice text-destructive">{error}</p>;
  if (!data) return <RowsSkeleton rows={3} label="Hämtar planerna…" />;
  const nextLine = (plan: Plan) => plan.unit === "RUN_HOURS"
    ? plan.nextRunHours !== null ? `Nästa vid ${hoursText(plan.nextRunHours)}${data.runHours !== null ? ` (nu ${hoursText(data.runHours)})` : ""}` : "Väntar på öppet tillfälle"
    : plan.coming[0] ? `Nästa ${dayText(plan.coming[0].due)}` : "";
  const help = "Varje tillfälle blir en arbetsorder, eller en underhållspost i driftrondens arbetsorder.";
  const add = (top: boolean) => data.canEdit ? <Button type="button" variant={top ? "outline" : "default"} size={top ? "sm" : "default"} onClick={() => router.push(planNewHref(partId))} data-testid="maintenance-plan-new"><Plus />Ny plan</Button> : null;
  return <div className="space-y-3" data-testid="maintenance-plans">
    {data.plans.length ? <TabTop help={help}>{add(true)}</TabTop> : null}
    {data.plans.length ? <PlanFollowUpCard scope="part" id={partId} compact /> : null}
    {data.plans.length ? <div className="-mx-4 border-y text-sm">{marksHead}<ul className="divide-y">{data.plans.map((plan) => <li key={plan.id} className="flex items-start" data-marked={marking.marks.selected.includes(plan.id) || undefined} data-testid="maintenance-plan">
      <MarkBox marks={marking.marks} id={plan.id} name={plan.name} /><div className={cn("min-w-0 flex-1 space-y-2 py-3 pr-4", data.canEdit ? "pl-1" : "pl-4")}>
      <div className="flex flex-wrap items-start gap-2">
        <span className="min-w-0 flex-1 basis-56">
          <span className="flex items-center gap-1.5 font-semibold"><Repeat className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />{data.canEdit
            ? <Link href={planEditHref(plan.id)} className="min-w-0 [overflow-wrap:anywhere] hover:text-primary">{plan.name}</Link> : <span className="min-w-0 [overflow-wrap:anywhere]">{plan.name}</span>}</span>
          <span className="block text-xs text-muted-foreground">{[plan.intervalText, plan.unit !== "RUN_HOURS" && plan.intervalMode ? INTERVAL_MODE_LABELS[plan.intervalMode].toLowerCase() : "", nextLine(plan), plan.assignedToName ? `Ansvarig ${plan.assignedToName}` : ""].filter(Boolean).join(" · ")}</span>
          {plan.round ? <span className="mt-1 flex items-center gap-1 text-xs" data-testid="maintenance-plan-round"><Route className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />Görs i driftronden {plan.round.title}</span> : null}
          {plan.description ? <span className="mt-1 block whitespace-pre-wrap text-xs [overflow-wrap:anywhere]">{plan.description}</span> : null}
          {plan.checklist?.length ? <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground" data-testid="maintenance-plan-checklist"><ListChecks className="size-3.5 shrink-0" aria-hidden="true" />Checklista med {plan.checklist.length} {plan.checklist.length === 1 ? "punkt" : "punkter"}</span> : null}
          {plan.articles?.length ? <span className="mt-1 block text-xs text-muted-foreground [overflow-wrap:anywhere]" data-testid="maintenance-plan-articles-line">Förrådsartiklar: {planArticlesLine(plan.articles)}</span> : null}
        </span>
        {plan.isActive ? null : <Badge variant="outline" className={indicatorBadge("neutral")}>Pausad</Badge>}
      </div>
      {plan.waitingText ? <p className="notice text-xs" role="status" data-testid="maintenance-plan-waiting">{plan.waitingText}</p> : null}
      {plan.coming.length ? <ol className="space-y-1" aria-label={`Kommande för ${plan.name}`}>{plan.coming.slice(0, 4).map((occurrence) => <li key={occurrence.id} className="flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-1.5" data-testid="maintenance-plan-occurrence" data-state={occurrence.state}>
        <Badge variant="outline" className={cn(indicatorBadge(PLAN_STATE_TONES[occurrence.state]), occurrence.state === "dormant" && "border-dashed")}>{PLAN_STATE_LABELS[occurrence.state]}</Badge>
        <span className="tabular-nums">{dayText(occurrence.due)}</span>
        {occurrence.pinned ? <span className="text-xs text-muted-foreground">Flyttad</span> : null}
        {occurrence.itemId && occurrence.workOrderTitle ? <span className="min-w-0 text-xs text-muted-foreground [overflow-wrap:anywhere]">i {occurrence.workOrderTitle}</span> : null}
        <span className="ml-auto flex flex-wrap items-center gap-1">
          {/* Aktivera and Skjut upp are the work order's: an occurrence in the round follows the round. */}
          {data.canActivate && !occurrence.itemId && occurrence.state === "dormant" ? <Button type="button" size="sm" variant="outline" onClick={() => void activate(occurrence)} data-testid="maintenance-plan-activate"><Play />Aktivera</Button> : null}
          {data.canActivate && !occurrence.itemId ? <Button type="button" size="sm" variant="outline" onClick={() => setMoving(occurrence)} data-testid="maintenance-plan-postpone"><CalendarClock />Skjut upp</Button> : null}
          <Button asChild size="icon-sm" variant="ghost" aria-label={`Öppna tillfället ${dayText(occurrence.due)}`} title="Öppna"><Link href={occurrenceHref(occurrence)}><RowChevron /></Link></Button>
        </span>
      </li>)}</ol> : null}
      {plan.coming.length > 4 ? <p className="text-xs text-muted-foreground">{plan.coming.length - 4} till i Planering › Kalender.</p> : null}
      {plan.last ? <p className="text-xs text-muted-foreground">Senast: <Link className="underline-offset-2 hover:underline" href={occurrenceHref(plan.last)}>{PLAN_STATE_LABELS[plan.last.state]} {dayText(plan.last.due)}</Link></p> : null}
      {/* Ändringshistorik (K3.2, 2026-11-27): who changed the plan and how, read when asked for. */}
      <ChangeHistorySection type="MAINTENANCE_PLAN" id={plan.id} compact />
    </div></li>)}</ul></div> : <Empty title="Inga planer än" description={`Återkommande underhåll, till exempel byte av filter var sjätte månad. ${help}`}>{add(false)}</Empty>}
    {moving ? <PostponeDialog occurrence={moving} onClose={() => setMoving(null)} onSaved={async () => { setMoving(null); await load(); }} /> : null}
    {confirmElement}
  </div>;
}

/** A plan as it is saved, unchanged but for `change` (Pausa from the Ta bort question). */
const planBody = (plan: Plan, change: { isActive: boolean }) => ({
  partId: plan.partId, name: plan.name, description: plan.description, unit: plan.unit, every: plan.every, startDate: plan.startDate, firstRunHours: null,
  assignedToUserId: plan.assignedToUserId, assignedGroupId: plan.assignedGroupId ?? null, estimatedMinutes: plan.estimatedMinutes, isActive: change.isActive, checklist: plan.checklist ?? [], roundScheduleId: plan.round?.id ?? null,
  intervalMode: plan.intervalMode ?? "FROM_DONE",
});

/** Skjut upp: a new day for one occurrence; the plan's following ones move with it. */
function PostponeDialog({ occurrence, onClose, onSaved }: { occurrence: Occurrence; onClose: () => void; onSaved: () => Promise<void> }) {
  const [day, setDay] = useState(occurrence.due);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await maintenancePost({ action: "postpone_order", id: occurrence.id, day }); announce("Tillfället är flyttat."); await onSaved(); }
    catch (cause) { announce((cause as Error).message, true); } finally { setBusy(false); }
  };
  return <Modal open onOpenChange={(next) => { if (!next) onClose(); }} title="Skjut upp" size="form">
    <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void save(); }} data-testid="maintenance-postpone-form">
      <Field id="plan-postpone-day" label="Ny dag" type="date" value={day} onChange={setDay} />
      <p className="text-xs text-muted-foreground">De följande tillfällena flyttas lika långt.</p>
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: "Flytta", type: "submit", busy, busyLabel: "Sparar…", disabledReason: day && day !== occurrence.due ? null : "Välj en annan dag.", testId: "maintenance-postpone-save" }} />
    </form>
  </Modal>;
}

/** The plan's articles in one line, on its row. */
export const planArticlesLine = (articles: Plan["articles"]) => articles?.length ? planArticlesText(articles) : "";
