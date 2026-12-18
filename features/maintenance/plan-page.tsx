"use client";

import { leaveWithoutAsking } from "@/lib/workflow/leave-guard";
import { useCallback, useMemo, useRef, useState } from "react";
import { CalendarClock, Package, Plus, UserRound, Wrench } from "lucide-react";
import { CardColumns } from "@/components/card-columns";
import { Button } from "@/components/ui/button";
import { RemoveButton } from "@/components/ui/remove-button";
import { CheckField, DialogActions, Field, FormPanel, type FormPageControls } from "@/features/kfid/ui";
import { Segmented } from "@/components/list-filter-bar";
import { ScheduleFields, type ScheduleFieldsConfig } from "@/features/workflow/schedule-fields";
import { useLoadEffect } from "@/lib/use-load-effect";
import { swedishDayKey } from "@/lib/swedish-time";
import { announce } from "@/lib/workflow/toast";
import { scheduleRuleSentence, type FormScheduleRule } from "@/lib/workflow/form-schedule";
import { assigneeChoices, assigneeValue, parseAssigneeValue } from "@/lib/workflow/work-groups";
import { PLAN_ARTICLE_LIMIT } from "@/lib/maintenance/plan-articles";
import { quantityText } from "@/lib/maintenance/model";
import {
  INTERVAL_MODE_HINTS, INTERVAL_MODE_LABELS, INTERVAL_MODES, PLAN_CHECKLIST_MAX, PLAN_ROUND_LEAD_DAYS, planFormNumber, planIntervalOf, planNumberProblems, planScheduleRule, planScheduleSentence, runHoursSentence,
  type IntervalMode,
} from "@/lib/maintenance/plan-model";
import { maintenanceGet, maintenancePost } from "./maintenance-api";
import { MachinePartSelect } from "./part-picker";
import type { PlanChoices, PlanRecord } from "./maintenance-plans";

/** What the page reads (GET /api/maintenance?part=plan_form): the plan when it is changed, the part and the form's choices. */
type PlanForm = PlanChoices & { plan: PlanRecord | null; partId: string | null; partPath: string[]; runHours: number | null; canEdit: boolean };

/** The plan's ways of Hur ofta: the shared calendar choices and, beside them, Drifttimmar (the plan's own). */
const RUN_HOURS = "run_hours";
/**
 * The shared "Hur ofta" configured for a maintenance plan (Enhetlighet, release B): the calendar choices a plan can keep (no
 * Varje vardag: a plan has no weekdays), no Detaljer for weekdays or a weekday of the month, no end, no klockslag; Beräknad tid is
 * the plan's estimated time (up to its own limit); the start date is Första gången.
 */
const PLAN_SCHEDULE: ScheduleFieldsConfig = {
  presets: ["day", "week", "biweekly", "month", "year", "custom"], weekdays: false, monthWeekday: false, end: false, count: false, time: false,
  duration: { max: 100_000 }, startLabel: "Första gången", intervalMax: 3650, testId: "plan", noun: "tillfälle",
};

/** The checklist as the page edits it: one point per line. */
const checklistLines = (text: string) => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

/**
 * Ny underhållsplan and Redigera underhållsplan (Enhetlighet, release B, 2026-12-07): a page of its own, with the plan's id in
 * the address when it is changed (lib/maintenance/plan-model.ts planEditHref), Avbryt and Spara/Skapa in the page's header and the
 * question "Kasta ändringarna?" on every way out (FormPage, Spara-regeln). The same principle as Ny driftrond: cards for the plan,
 * Hur ofta (the rounds' shared component, ../workflow/schedule-fields.tsx), who and where, and the store's articles. Everything the
 * plan had in its popup stays: the machine or part, the instruction and checklist, Drifttimmar with Första vid, Fast schema or from
 * the latest done, Ansvarig (a person or a group), Var görs det (own work order or a round), the articles, Pausad. The plan still
 * makes its recurring work orders on the server (lib/maintenance/plan-server.ts); scheduling never takes anything from the store –
 * the articles are only suggested, and the quantity used is asked when the work is done.
 */
export function PlanPage({ planId, partId, form, onSaved }: { planId: string | null; partId: string | null; form: FormPageControls; onSaved: () => void }) {
  const [data, setData] = useState<PlanForm | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await maintenanceGet<PlanForm>(`part=plan_form${planId ? `&id=${encodeURIComponent(planId)}` : ""}${!planId && partId ? `&partId=${encodeURIComponent(partId)}` : ""}`));
      setError("");
    } catch (cause) { setError((cause as Error).message); }
  }, [planId, partId]);
  useLoadEffect(load);
  if (error) return <p role="alert" className="notice text-destructive" data-testid="plan-page-error">{error}</p>;
  if (!data) return <p role="status" className="text-sm text-muted-foreground">{planId ? "Hämtar planen…" : "Hämtar…"}</p>;
  return <PlanFormFields key={data.plan?.id ?? "new"} data={data} form={form} onSaved={onSaved} />;
}

function PlanFormFields({ data, form, onSaved }: { data: PlanForm; form: FormPageControls; onSaved: () => void }) {
  const plan = data.plan;
  const today = useMemo(() => swedishDayKey(new Date()), []);
  const [chosenPart, setChosenPart] = useState<string | null>(data.partId);
  const [draft, setDraft] = useState({
    name: plan?.name ?? "", description: plan?.description ?? "", checklist: (plan?.checklist ?? []).join("\n"),
    assignee: plan ? assigneeValue({ assignedToUserId: plan.assignedToUserId, assignedGroupId: plan.assignedGroupId ?? null }) : "",
    isActive: plan?.isActive ?? true, roundScheduleId: plan?.round?.id ?? "", intervalMode: plan?.intervalMode ?? "FROM_DONE" as IntervalMode,
  });
  // Hur ofta: the calendar interval as the shared rule; Drifttimmar with its own interval and Första vid.
  const [hours, setHours] = useState(plan?.unit === "RUN_HOURS");
  const [rule, setRule] = useState<FormScheduleRule>(() => planScheduleRule({ unit: plan?.unit ?? "MONTH", every: plan?.unit === "RUN_HOURS" ? 1 : plan?.every ?? 6, startDate: plan?.startDate ?? today, estimatedMinutes: plan?.estimatedMinutes ?? null }));
  const [runEvery, setRunEvery] = useState(plan?.unit === "RUN_HOURS" ? String(plan.every) : "500");
  const [firstRunHours, setFirstRunHours] = useState("");
  const [articles, setArticles] = useState<ArticleRow[]>(() => (plan?.articles ?? []).map((row) => ({ itemId: row.itemId, quantity: String(row.quantity).replace(".", ","), locationId: row.locationId ?? "" })));
  const [busy, setBusy] = useState(false);
  // A choice made with a button (Nästa gång räknas, Pausad, an article removed) raises no input event: say it, so the page's
  // question "Kasta ändringarna?" covers it too (Spara-regeln).
  const formRef = useRef<HTMLFormElement>(null);
  const mark = () => formRef.current?.dispatchEvent(new Event("change", { bubbles: true }));
  const changeArticles = (rows: ArticleRow[]) => { setArticles(rows); mark(); };
  // Ärende #39 (2026-12-06): what is wrong is said on the page, under its part – never in a message behind it.
  const [tried, setTried] = useState(false);
  const [saveError, setSaveError] = useState("");
  const inRound = Boolean(draft.roundScheduleId);
  const points = checklistLines(draft.checklist);
  const interval = planIntervalOf(rule);
  const unit = hours ? "RUN_HOURS" as const : interval.unit;
  const every = hours ? runEvery : String(interval.every);
  const minutes = rule.durationMinutes ? String(rule.durationMinutes) : "";
  const problems = planNumberProblems({ unit, every, firstRunHours, estimatedMinutes: minutes });
  const shown = tried ? problems : {};
  const rounds = data.rounds;
  // A round that is no longer there stays choosable on its plan until it is changed, so a save never drops it in silence.
  const roundOptions = plan?.round && !rounds.some((round) => round.id === plan.round!.id) ? [...rounds, { id: plan.round.id, title: plan.round.title, ruleText: "", active: true }] : rounds;
  const save = async () => {
    setTried(true);
    setSaveError("");
    if (Object.keys(problems).length || !chosenPart || !draft.name.trim()) return;
    setBusy(true);
    try {
      const assignee = parseAssigneeValue(draft.assignee);
      const body = { partId: chosenPart, name: draft.name, description: draft.description, unit, every: planFormNumber(every)!, startDate: rule.startDate, firstRunHours: hours ? planFormNumber(firstRunHours) : null,
        assignedToUserId: assignee.userId, assignedGroupId: assignee.groupId, estimatedMinutes: interval.estimatedMinutes, isActive: draft.isActive, checklist: points, roundScheduleId: draft.roundScheduleId || null, intervalMode: draft.intervalMode,
        articles: articles.filter((row) => row.itemId).map((row) => ({ itemId: row.itemId, quantity: row.quantity, locationId: row.locationId || null })) };
      if (plan) { await maintenancePost({ action: "update_plan", id: plan.id, version: plan.version, plan: body }); announce("Planen är sparad."); }
      else {
        const made = await maintenancePost<{ created: number; inRound?: boolean }>({ action: "create_plan", plan: body });
        announce(made.inRound ? (made.created ? "Planen är skapad. Första tillfället ligger i rondens arbetsorder." : "Planen är skapad. Tillfällena läggs i rondens arbetsorder när det närmar sig.")
          : hours ? "Planen är skapad." : `Planen är skapad med ${made.created} vilande arbetsordrar.`);
      }
      onSaved();
      // Saved: the step back is the page's own, so the phone's screen guard lets it pass without a question or a second step (2026-12-08).
      leaveWithoutAsking();
      form.done();
    } catch (cause) { setSaveError((cause as Error).message); } finally { setBusy(false); }
  };
  const assigneeChoice = assigneeChoices(data.members, data.groups, plan && draft.assignee && plan.assignedToName ? { value: draft.assignee, name: plan.assignedToName } : null);
  const counted = draft.intervalMode === "FIXED" ? "Dagarna ligger fast från första gången." : "Nästa räknas från när arbetet gjordes.";
  const help = inRound
    ? `Tillfället läggs som en underhållspost i rondens arbetsorder ${PLAN_ROUND_LEAD_DAYS} dagar före, och teknikern bockar av det i ronden.${hours ? " Nästa räknas från när det gjordes." : ` ${counted}`}`
    : hours ? "En arbetsorder skapas när delen når drifttimmarna. Nästa räknas från när den gjordes." : `Arbetsordrarna skapas ett år framåt och vilar tills det är dags. ${counted}`;
  // Detaljer for a calendar choice: how the next day counts (Fast schema or from the latest done) – the plan's own.
  const calendarDetails = <div className="grid gap-1.5" data-testid="plan-interval-mode">
    <Segmented label="Nästa gång räknas" value={draft.intervalMode} testId="plan-interval-mode-choice" options={INTERVAL_MODES.map((mode) => ({ value: mode, label: INTERVAL_MODE_LABELS[mode] }))}
      onChange={(intervalMode) => { setDraft((current) => ({ ...current, intervalMode })); mark(); }} />
    <span className="text-xs text-muted-foreground">{INTERVAL_MODE_HINTS[draft.intervalMode]}</span>
  </div>;
  const runHoursDetails = <div className="grid gap-3 sm:grid-cols-2" data-testid="plan-run-hours">
    <Field id="plan-every" label="Var … drifttimme" value={runEvery} error={shown.every} onChange={setRunEvery} />
    <Field id="plan-first-hours" label="Första vid (h)" value={firstRunHours} placeholder={plan?.nextRunHours !== null && plan?.nextRunHours !== undefined ? String(plan.nextRunHours) : "Drifttimmar nu + intervall"} error={shown.firstRunHours}
      help={data.runHours !== null ? `Delen har gått ${data.runHours.toLocaleString("sv-SE", { maximumFractionDigits: 1 })} h.` : undefined} onChange={setFirstRunHours} />
  </div>;
  const config: ScheduleFieldsConfig = {
    ...PLAN_SCHEDULE, calendarDetails,
    sentence: (current) => planScheduleSentence(scheduleRuleSentence(current), draft.intervalMode),
    extra: { id: RUN_HOURS, label: "Drifttimmar", chosen: hours, onChoose: () => setHours(true), onLeave: () => setHours(false), details: runHoursDetails,
      sentence: runHoursSentence(planFormNumber(runEvery), planFormNumber(firstRunHours) ?? plan?.nextRunHours ?? null) },
  };
  return <form ref={formRef} className="space-y-5" noValidate onSubmit={(event) => { event.preventDefault(); void save(); }} data-testid="maintenance-plan-form">
    <FormPanel title="Planen" icon={Wrench} testId="plan-section-plan">
      {plan ? <p className="text-sm" data-testid="plan-part-path"><span className="text-xs font-medium text-muted-foreground">Maskin eller maskindel</span><span className="block">{data.partPath.join(" › ") || "–"}</span></p>
        : <MachinePartSelect id="plan-part" label="Maskin eller maskindel" value={chosenPart} onChange={setChosenPart} emptyLabel="Välj maskin eller maskindel" testId="maintenance-plan-part" />}
      {tried && !chosenPart ? <p role="alert" className="text-xs text-destructive">Välj maskin eller maskindel.</p> : null}
      <Field id="plan-name" label="Vad ska göras" required value={draft.name} placeholder="Till exempel Byt lager" error={tried && !draft.name.trim() ? "Skriv vad som ska göras." : undefined} onChange={(name) => setDraft((current) => ({ ...current, name }))} />
      <Field id="plan-description" label="Instruktion" multiline value={draft.description} placeholder="Hur det görs, vad man behöver ha med sig" onChange={(description) => setDraft((current) => ({ ...current, description }))} />
      <Field id="plan-checklist" label="Checklista" multiline value={draft.checklist} placeholder={"En punkt per rad, till exempel\nStäng av och lås\nByt filter\nProvkör"}
        error={points.length > PLAN_CHECKLIST_MAX ? `Högst ${PLAN_CHECKLIST_MAX} punkter.` : undefined}
        help={points.length ? `${points.length} ${points.length === 1 ? "punkt" : "punkter"}. Följer med till varje tillfälle.` : "Valfritt. Följer med till varje tillfälle."}
        onChange={(checklist) => setDraft((current) => ({ ...current, checklist }))} />
      {plan ? <CheckField id="plan-paused" label="Pausad" description="Inga nya tillfällen skapas. Historiken ligger kvar." checked={!draft.isActive} onChange={(paused) => { setDraft((current) => ({ ...current, isActive: !paused })); mark(); }} testId="maintenance-plan-paused" /> : null}
    </FormPanel>
    <FormPanel title="Hur ofta" icon={CalendarClock} testId="plan-how-often">
      <ScheduleFields rule={rule} today={today} onChange={setRule} config={config} />
      {!hours && shown.every ? <p role="alert" className="text-xs text-destructive" data-testid="plan-every-error">{shown.every}</p> : null}
      {shown.estimatedMinutes ? <p role="alert" className="text-xs text-destructive">{shown.estimatedMinutes}</p> : null}
    </FormPanel>
    <CardColumns gap="gap-5">
    <FormPanel title="Vem och var" icon={UserRound} testId="plan-section-who">
      <div className="grid gap-4 sm:grid-cols-2">
        {/* Grupper (2026-12-04): a person or a group; the group's members see each work order under Mina until one takes it. */}
        <Field id="plan-assignee" label="Ansvarig" value={draft.assignee} options={assigneeChoice.options} optionLabels={assigneeChoice.labels}
          onChange={(assignee) => setDraft((current) => ({ ...current, assignee }))} help={inRound ? "I ronden gör rondens ansvarige arbetet." : parseAssigneeValue(draft.assignee).groupId ? "Gruppens medlemmar ser arbetsordern under Mina tills någon tar den." : undefined} />
        <Field id="plan-where" label="Var görs det" value={draft.roundScheduleId} options={["", ...roundOptions.map((round) => round.id)]}
          optionLabels={Object.fromEntries([["", "Egen arbetsorder"], ...roundOptions.map((round) => [round.id, `I driftronden ${round.title}${round.ruleText ? ` (${round.ruleText.toLowerCase()})` : ""}${round.active ? "" : " – pausad"}`])])}
          onChange={(roundScheduleId) => setDraft((current) => ({ ...current, roundScheduleId }))} help={roundOptions.length ? undefined : "Inga driftronder än. Planera en rond under Intervall › Driftronder för att göra underhållet i ronden."} />
      </div>
      <p className="text-xs text-muted-foreground" data-testid="maintenance-plan-help">{help}</p>
    </FormPanel>
    {inRound ? null : <FormPanel title="Förrådsartiklar" icon={Package} testId="plan-section-articles"><PlanArticlesField rows={articles} onChange={changeArticles} /></FormPanel>}
    </CardColumns>
    {saveError ? <p role="alert" className="text-sm text-destructive" data-testid="maintenance-plan-error">{saveError}</p> : null}
    <DialogActions cancel={{ onClick: form.cancel }} primary={{ label: plan ? "Spara" : "Skapa", type: "submit", busy, busyLabel: "Sparar…",
      disabledReason: points.length > PLAN_CHECKLIST_MAX ? `Checklistan kan ha högst ${PLAN_CHECKLIST_MAX} punkter.` : null, testId: "maintenance-plan-save" }} />
  </form>;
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
    <legend className="sr-only">Förrådsartiklar</legend>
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
