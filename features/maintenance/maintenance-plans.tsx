"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { CalendarClock, ListChecks, Pencil, Play, Plus, Repeat, Route } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RemoveButton } from "@/components/ui/remove-button";
import { CheckField, DialogActions, Field, Modal, RowsSkeleton } from "@/features/kfid/ui";
import { useConfirm } from "@/features/kfid/confirm";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { swedishDayKey } from "@/lib/swedish-time";
import { announce } from "@/lib/workflow/toast";
import { useLoadEffect } from "@/lib/use-load-effect";
import { shortDay } from "@/lib/workflow/schedule";
import { cn } from "@/lib/utils";
import { INTERVAL_MODE_HINTS, INTERVAL_MODE_LABELS, INTERVAL_MODES, PLAN_CHECKLIST_MAX, PLAN_ROUND_LEAD_DAYS, PLAN_STATE_LABELS, PLAN_STATE_TONES, PLAN_UNIT_LABELS, PLAN_UNITS, planFormNumber, planNumberProblems, type IntervalMode, type PlanOccurrenceState, type PlanUnit } from "@/lib/maintenance/plan-model";
import { pauseRemovalStep } from "@/lib/maintenance/removal";
import { maintenanceGet, maintenancePost, removalOf } from "./maintenance-api";
import { PlanFollowUpCard } from "./maintenance-follow-up";
import { ChangeHistorySection } from "@/features/traceability/change-history";
import { assigneeChoices, assigneeValue, parseAssigneeValue } from "@/lib/workflow/work-groups";
import { PLAN_ARTICLE_LIMIT, planArticlesText } from "@/lib/maintenance/plan-articles";
import { quantityText } from "@/lib/maintenance/model";
import { MachinePartSelect } from "./part-picker";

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
  const [data, setData] = useState<Plans | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Plan | "new" | null>(null);
  const [moving, setMoving] = useState<Occurrence | null>(null);
  const [confirm, confirmElement] = useConfirm();
  const load = useCallback(async () => {
    try { setData(await maintenanceGet<Plans>(`part=plans&id=${encodeURIComponent(partId)}`)); setError(""); } catch (cause) { setError((cause as Error).message); }
  }, [partId]);
  useLoadEffect(load);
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
  if (error) return <p role="alert" className="notice text-destructive">{error}</p>;
  if (!data) return <RowsSkeleton rows={3} label="Hämtar planerna…" />;
  const nextLine = (plan: Plan) => plan.unit === "RUN_HOURS"
    ? plan.nextRunHours !== null ? `Nästa vid ${hoursText(plan.nextRunHours)}${data.runHours !== null ? ` (nu ${hoursText(data.runHours)})` : ""}` : "Väntar på öppet tillfälle"
    : plan.coming[0] ? `Nästa ${dayText(plan.coming[0].due)}` : "";
  return <div className="space-y-3" data-testid="maintenance-plans">
    {data.plans.length ? <PlanFollowUpCard scope="part" id={partId} compact /> : null}
    {data.plans.length ? <ul className="-mx-4 divide-y border-y text-sm">{data.plans.map((plan) => <li key={plan.id} className="space-y-2 px-5 py-3" data-testid="maintenance-plan">
      <div className="flex flex-wrap items-start gap-2">
        <span className="min-w-0 flex-1 basis-56">
          <span className="flex items-center gap-1.5 font-semibold"><Repeat className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="min-w-0 [overflow-wrap:anywhere]">{plan.name}</span></span>
          <span className="block text-xs text-muted-foreground">{[plan.intervalText, plan.unit !== "RUN_HOURS" && plan.intervalMode ? INTERVAL_MODE_LABELS[plan.intervalMode].toLowerCase() : "", nextLine(plan), plan.assignedToName ? `Ansvarig ${plan.assignedToName}` : ""].filter(Boolean).join(" · ")}</span>
          {plan.round ? <span className="mt-1 flex items-center gap-1 text-xs" data-testid="maintenance-plan-round"><Route className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />Görs i driftronden {plan.round.title}</span> : null}
          {plan.description ? <span className="mt-1 block whitespace-pre-wrap text-xs [overflow-wrap:anywhere]">{plan.description}</span> : null}
          {plan.checklist?.length ? <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground" data-testid="maintenance-plan-checklist"><ListChecks className="size-3.5 shrink-0" aria-hidden="true" />Checklista med {plan.checklist.length} {plan.checklist.length === 1 ? "punkt" : "punkter"}</span> : null}
          {plan.articles?.length ? <span className="mt-1 block text-xs text-muted-foreground [overflow-wrap:anywhere]" data-testid="maintenance-plan-articles-line">Förrådsartiklar: {planArticlesLine(plan.articles)}</span> : null}
        </span>
        {plan.isActive ? null : <Badge variant="outline" className={indicatorBadge("neutral")}>Pausad</Badge>}
        {data.canEdit ? <span className="flex items-center gap-1">
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(plan)} data-testid="maintenance-plan-edit"><Pencil />Ändra</Button>
          <RemoveButton label={`Ta bort ${plan.name}`} onClick={() => void remove(plan)} />
        </span> : null}
      </div>
      {plan.waitingText ? <p className="notice text-xs" role="status" data-testid="maintenance-plan-waiting">{plan.waitingText}</p> : null}
      {plan.coming.length ? <ol className="space-y-1" aria-label={`Kommande för ${plan.name}`}>{plan.coming.slice(0, 4).map((occurrence) => <li key={occurrence.id} className="flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-1.5" data-testid="maintenance-plan-occurrence" data-state={occurrence.state}>
        <Badge variant="outline" className={cn(indicatorBadge(PLAN_STATE_TONES[occurrence.state]), occurrence.state === "dormant" && "border-dashed")}>{PLAN_STATE_LABELS[occurrence.state]}</Badge>
        <span className="tabular-nums">{dayText(occurrence.due)}</span>
        {occurrence.pinned ? <span className="text-xs text-muted-foreground">Flyttad</span> : null}
        {occurrence.itemId && occurrence.workOrderTitle ? <span className="min-w-0 text-xs text-muted-foreground [overflow-wrap:anywhere]">i {occurrence.workOrderTitle}</span> : null}
        <span className="ml-auto flex flex-wrap items-center gap-1">
          <Button asChild size="sm" variant="ghost"><Link href={occurrenceHref(occurrence)}>Öppna</Link></Button>
          {/* Aktivera and Skjut upp are the work order's: an occurrence in the round follows the round. */}
          {data.canActivate && !occurrence.itemId && occurrence.state === "dormant" ? <Button type="button" size="sm" variant="outline" onClick={() => void activate(occurrence)} data-testid="maintenance-plan-activate"><Play />Aktivera</Button> : null}
          {data.canActivate && !occurrence.itemId ? <Button type="button" size="sm" variant="outline" onClick={() => setMoving(occurrence)} data-testid="maintenance-plan-postpone"><CalendarClock />Skjut upp</Button> : null}
        </span>
      </li>)}</ol> : null}
      {plan.coming.length > 4 ? <p className="text-xs text-muted-foreground">{plan.coming.length - 4} till i Planering → Kalender.</p> : null}
      {plan.last ? <p className="text-xs text-muted-foreground">Senast: <Link className="underline-offset-2 hover:underline" href={occurrenceHref(plan.last)}>{PLAN_STATE_LABELS[plan.last.state]} {dayText(plan.last.due)}</Link></p> : null}
      {/* Ändringshistorik (K3.2, 2026-11-27): who changed the plan and how, read when asked for. */}
      <ChangeHistorySection type="MAINTENANCE_PLAN" id={plan.id} compact />
    </li>)}</ul> : <p className="text-sm text-muted-foreground">Inga planer än.</p>}
    {data.canEdit ? <Button type="button" variant="outline" size="sm" onClick={() => setEditing("new")} data-testid="maintenance-plan-new"><Plus />Ny plan</Button> : null}
    <p className="text-xs text-muted-foreground">Varje tillfälle blir en egen arbetsorder, eller en underhållspost i driftrondens arbetsorder. De kommande väntar tills det är dags.</p>
    {editing ? <PlanDialog partId={partId} plan={editing === "new" ? null : editing} choices={{ members: data.members, rounds: data.rounds ?? [], groups: data.groups ?? [] }} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await load(); }} /> : null}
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

/** The checklist as the dialog edits it: one point per line. */
const checklistLines = (text: string) => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

/**
 * Ny plan and Ändra: what is done, how often, from when, by whom (a person or a group), where (own work order or the round), the
 * store articles each work order suggests; Pausad when changing. Under Intervall › Underhållsplaner (ärende #25) `partId` is null
 * and the machine or machine part is chosen in the form.
 */
export function PlanDialog({ partId, plan, choices, onClose, onSaved }: { partId: string | null; plan: Plan | null; choices: PlanChoices; onClose: () => void; onSaved: (partId: string) => Promise<void> }) {
  const { members, rounds, groups } = choices;
  const [chosenPart, setChosenPart] = useState<string | null>(partId);
  const [draft, setDraft] = useState({
    name: plan?.name ?? "", description: plan?.description ?? "", unit: plan?.unit ?? "MONTH" as PlanUnit, every: String(plan?.every ?? 6), startDate: plan?.startDate ?? swedishDayKey(new Date()),
    firstRunHours: "", assignee: plan ? assigneeValue({ assignedToUserId: plan.assignedToUserId, assignedGroupId: plan.assignedGroupId ?? null }) : "", estimatedMinutes: plan?.estimatedMinutes === null || plan?.estimatedMinutes === undefined ? "" : String(plan.estimatedMinutes), isActive: plan?.isActive ?? true,
    checklist: (plan?.checklist ?? []).join("\n"), roundScheduleId: plan?.round?.id ?? "", intervalMode: plan?.intervalMode ?? "FROM_DONE" as IntervalMode,
  });
  const [articles, setArticles] = useState<ArticleRow[]>(() => (plan?.articles ?? []).map((row) => ({ itemId: row.itemId, quantity: String(row.quantity).replace(".", ","), locationId: row.locationId ?? "" })));
  const [busy, setBusy] = useState(false);
  // Ärende #39 (2026-12-06): what is wrong is said in the dialog, under its field – never in a message behind the dialog.
  const [tried, setTried] = useState(false);
  const [saveError, setSaveError] = useState("");
  const hours = draft.unit === "RUN_HOURS";
  const inRound = Boolean(draft.roundScheduleId);
  const points = checklistLines(draft.checklist);
  const problems = planNumberProblems(draft);
  const shown = tried ? problems : {};
  // A round that is no longer there stays choosable on its plan until it is changed, so a save never drops it in silence.
  const roundOptions = plan?.round && !rounds.some((round) => round.id === plan.round!.id) ? [...rounds, { id: plan.round.id, title: plan.round.title, ruleText: "", active: true }] : rounds;
  const save = async () => {
    setTried(true);
    setSaveError("");
    if (Object.keys(problems).length || !chosenPart) return;
    const every = planFormNumber(draft.every)!, first = planFormNumber(draft.firstRunHours), minutes = planFormNumber(draft.estimatedMinutes);
    setBusy(true);
    try {
      const assignee = parseAssigneeValue(draft.assignee);
      const body = { partId: chosenPart, name: draft.name, description: draft.description, unit: draft.unit, every, startDate: draft.startDate, firstRunHours: hours ? first : null,
        assignedToUserId: assignee.userId, assignedGroupId: assignee.groupId, estimatedMinutes: minutes, isActive: draft.isActive, checklist: points, roundScheduleId: draft.roundScheduleId || null, intervalMode: draft.intervalMode,
        articles: articles.filter((row) => row.itemId).map((row) => ({ itemId: row.itemId, quantity: row.quantity, locationId: row.locationId || null })) };
      if (plan) { await maintenancePost({ action: "update_plan", id: plan.id, version: plan.version, plan: body }); announce("Planen är sparad."); }
      else {
        const made = await maintenancePost<{ created: number; inRound?: boolean }>({ action: "create_plan", plan: body });
        announce(made.inRound ? (made.created ? "Planen är skapad. Första tillfället ligger i rondens arbetsorder." : "Planen är skapad. Tillfällena läggs i rondens arbetsorder när det närmar sig.")
          : hours ? "Planen är skapad." : `Planen är skapad med ${made.created} vilande arbetsordrar.`);
      }
      await onSaved(chosenPart);
    } catch (cause) { setSaveError((cause as Error).message); } finally { setBusy(false); }
  };
  const assigneeChoice = assigneeChoices(members, groups, plan && draft.assignee && plan.assignedToName ? { value: draft.assignee, name: plan.assignedToName } : null);
  const counted = draft.intervalMode === "FIXED" ? "Dagarna ligger fast från första gången." : "Nästa räknas från när arbetet gjordes.";
  const help = inRound
    ? `Tillfället läggs som en underhållspost i rondens arbetsorder ${PLAN_ROUND_LEAD_DAYS} dagar före, och teknikern bockar av det i ronden.${hours ? " Nästa räknas från när det gjordes." : ` ${counted}`}`
    : hours ? "En arbetsorder skapas när delen når drifttimmarna. Nästa räknas från när den gjordes." : `Arbetsordrarna skapas ett år framåt och vilar tills det är dags. ${counted}`;
  return <Modal open onOpenChange={(next) => { if (!next) onClose(); }} title={plan ? `Ändra ${plan.name}` : "Ny plan"} size="form">
    <form className="grid gap-4" noValidate onSubmit={(event) => { event.preventDefault(); void save(); }} data-testid="maintenance-plan-form">
      {partId === null ? <MachinePartSelect id="plan-part" label="Maskin eller maskindel" value={chosenPart} onChange={setChosenPart} emptyLabel="Välj maskin eller maskindel" disabled={Boolean(plan)} testId="maintenance-plan-part" /> : null}
      <Field id="plan-name" label="Vad ska göras" required value={draft.name} placeholder="Till exempel Byt lager" onChange={(name) => setDraft({ ...draft, name })} />
      <Field id="plan-description" label="Instruktion" multiline value={draft.description} placeholder="Hur det görs, vad man behöver ha med sig" onChange={(description) => setDraft({ ...draft, description })} />
      <Field id="plan-checklist" label="Checklista" multiline value={draft.checklist} placeholder={"En punkt per rad, till exempel\nStäng av och lås\nByt filter\nProvkör"}
        help={points.length > PLAN_CHECKLIST_MAX ? `Högst ${PLAN_CHECKLIST_MAX} punkter.` : points.length ? `${points.length} ${points.length === 1 ? "punkt" : "punkter"}. Följer med till varje tillfälle.` : "Valfritt. Följer med till varje tillfälle."}
        onChange={(checklist) => setDraft({ ...draft, checklist })} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="plan-every" label="Intervall" value={draft.every} error={shown.every} onChange={(every) => setDraft({ ...draft, every })} />
        <Field id="plan-unit" label="Enhet" value={draft.unit} options={[...PLAN_UNITS]} optionLabels={PLAN_UNIT_LABELS} onChange={(unit) => setDraft({ ...draft, unit: unit as PlanUnit })} />
        {hours ? <Field id="plan-first-hours" label="Första vid (h)" value={draft.firstRunHours} placeholder={plan?.nextRunHours !== null && plan?.nextRunHours !== undefined ? String(plan.nextRunHours) : "Drifttimmar nu + intervall"} error={shown.firstRunHours} onChange={(firstRunHours) => setDraft({ ...draft, firstRunHours })} />
          : <Field id="plan-start" label="Första gången" type="date" value={draft.startDate} onChange={(startDate) => setDraft({ ...draft, startDate })} />}
        {hours ? null : <Field id="plan-interval-mode" label="Nästa gång räknas" value={draft.intervalMode} options={[...INTERVAL_MODES]} optionLabels={INTERVAL_MODE_LABELS}
          help={INTERVAL_MODE_HINTS[draft.intervalMode]} onChange={(intervalMode) => setDraft({ ...draft, intervalMode: intervalMode as IntervalMode })} />}
        <Field id="plan-minutes" label="Beräknad tid (min)" value={draft.estimatedMinutes} placeholder="Valfritt" error={shown.estimatedMinutes} onChange={(estimatedMinutes) => setDraft({ ...draft, estimatedMinutes })} />
        {/* Grupper (2026-12-04): a person or a group; the group's members see each work order under Mina until one takes it. */}
        <Field id="plan-assignee" label="Ansvarig" value={draft.assignee} options={assigneeChoice.options} optionLabels={assigneeChoice.labels}
          onChange={(assignee) => setDraft({ ...draft, assignee })} help={inRound ? "I ronden gör rondens ansvarige arbetet." : parseAssigneeValue(draft.assignee).groupId ? "Gruppens medlemmar ser arbetsordern under Mina tills någon tar den." : undefined} />
        <Field id="plan-where" label="Var görs det" value={draft.roundScheduleId} options={["", ...roundOptions.map((round) => round.id)]}
          optionLabels={Object.fromEntries([["", "Egen arbetsorder"], ...roundOptions.map((round) => [round.id, `I driftronden ${round.title}${round.ruleText ? ` (${round.ruleText.toLowerCase()})` : ""}${round.active ? "" : " – pausad"}`])])}
          onChange={(roundScheduleId) => setDraft({ ...draft, roundScheduleId })} help={roundOptions.length ? undefined : "Inga driftronder än. Planera en rond under Intervall › Driftronder för att göra underhållet i ronden."} />
      </div>
      <p className="text-xs text-muted-foreground" data-testid="maintenance-plan-help">{help}</p>
      {inRound ? null : <PlanArticlesField rows={articles} onChange={setArticles} />}
      {plan ? <CheckField id="plan-paused" label="Pausad" description="Inga nya tillfällen skapas. Historiken ligger kvar." checked={!draft.isActive} onChange={(paused) => setDraft({ ...draft, isActive: !paused })} testId="maintenance-plan-paused" /> : null}
      {saveError ? <p role="alert" className="text-sm text-destructive" data-testid="maintenance-plan-error">{saveError}</p> : null}
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: plan ? "Spara" : "Skapa", type: "submit", busy, busyLabel: "Sparar…",
        disabledReason: !chosenPart ? "Välj maskin eller maskindel först." : !draft.name.trim() ? "Skriv vad som ska göras först." : points.length > PLAN_CHECKLIST_MAX ? `Checklistan kan ha högst ${PLAN_CHECKLIST_MAX} punkter.` : null, testId: "maintenance-plan-save" }} />
    </form>
  </Modal>;
}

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

// ---------- Förrådsartiklar (ärende #25) ----------

type ArticleRow = { itemId: string; quantity: string; locationId: string };
type StoreChoices = { items: { id: string; name: string; unit: string; balances: Record<string, number> }[]; locations: { id: string; name: string; isActive: boolean }[] };

/**
 * The plan's store articles: an article from Förråd, the suggested quantity and, if wanted, where it is taken from. Each work order
 * of the plan suggests them; nothing is drawn until the person answers how many were used (lib/maintenance/plan-articles.ts).
 */
function PlanArticlesField({ rows, onChange }: { rows: ArticleRow[]; onChange: (rows: ArticleRow[]) => void }) {
  const [store, setStore] = useState<StoreChoices | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try { setStore(await maintenanceGet<StoreChoices>("part=store_choices")); setFailed(false); } catch { setFailed(true); }
  }, []);
  useLoadEffect(load);
  const set = (index: number, change: Partial<ArticleRow>) => onChange(rows.map((row, at) => at === index ? { ...row, ...change } : row));
  const items = store?.items ?? [];
  const chosen = new Set(rows.map((row) => row.itemId));
  return <fieldset className="grid gap-3" data-testid="maintenance-plan-articles">
    <legend className="mb-1 text-sm font-medium">Förrådsartiklar</legend>
    <p className="text-xs text-muted-foreground">Valfritt. Artiklarna föreslås på varje arbetsorder. Inget dras från förrådet förrän någon anger hur många som användes.</p>
    {failed ? <p className="text-xs text-muted-foreground">Förrådet kunde inte läsas.</p> : null}
    {rows.map((row, index) => {
      const item = items.find((option) => option.id === row.itemId);
      const places = (store?.locations ?? []).filter((location) => location.isActive && (item?.balances[location.id] ?? 0) > 0);
      return <div key={index} className="grid items-end gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)_auto]" data-testid="maintenance-plan-article">
        <Field id={`plan-article-${index}`} label="Artikel" value={row.itemId} options={["", ...items.filter((option) => option.id === row.itemId || !chosen.has(option.id)).map((option) => option.id)]}
          optionLabels={Object.fromEntries([["", store ? "Välj artikel" : "Hämtar förrådet…"], ...items.map((option) => [option.id, `${option.name} (${option.unit})`])])} onChange={(itemId) => set(index, { itemId, locationId: "" })} />
        <Field id={`plan-article-quantity-${index}`} label="Antal" value={row.quantity} onChange={(quantity) => set(index, { quantity })} />
        <Field id={`plan-article-place-${index}`} label="Från" value={row.locationId} options={["", ...places.map((place) => place.id), ...(row.locationId && !places.some((place) => place.id === row.locationId) ? [row.locationId] : [])]}
          optionLabels={Object.fromEntries([["", "Där det finns"], ...(store?.locations ?? []).map((place) => [place.id, `${place.name}${item ? ` (${quantityText(item.balances[place.id] ?? 0)} ${item.unit})` : ""}`])])} onChange={(locationId) => set(index, { locationId })} />
        <RemoveButton label="Ta bort artikeln" onClick={() => onChange(rows.filter((_, at) => at !== index))} />
      </div>;
    })}
    {rows.length < PLAN_ARTICLE_LIMIT ? <Button type="button" size="sm" variant="outline" className="w-fit" disabledReason={store && !items.length ? "Förrådet har inga artiklar än. Lägg till dem under Underhåll › Förråd." : null}
      onClick={() => onChange([...rows, { itemId: "", quantity: "1", locationId: "" }])} data-testid="maintenance-plan-article-add"><Plus />Lägg till artikel</Button> : null}
  </fieldset>;
}

/** The plan's articles in one line, on its row. */
export const planArticlesLine = (articles: Plan["articles"]) => articles?.length ? planArticlesText(articles) : "";
