"use client";

import { useCallback, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ListChecks, Pencil, Plus, RotateCcw, Shuffle, MessageCircleQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { listMarksHead, markFirst, markOne, MarkBox, MarkedButton } from "@/components/list-marks";
import { RemoveButton } from "@/components/ui/remove-button";
import { DragHandle, SortableItem, SortableRows } from "@/components/sortable-list";
import { PageHeader } from "@/components/page-shell";
import { RowChevron } from "@/components/row-chevron";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { DialogActions, Field, Modal, Panel, SwitchRow } from "@/features/kfid/ui";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { useLoadEffect } from "@/lib/use-load-effect";
import { cn } from "@/lib/utils";
import { announce } from "@/lib/workflow/toast";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";
import {
  DEFAULT_RISK_QUESTIONS, newRiskQuestion, RISK_BANK_MAX, RISK_OUTCOME_LABELS, RISK_OUTCOMES, RISK_QUESTION_TYPE_LABELS, RISK_QUESTION_TYPES, riskQuestionLabel, riskQuestionSchema,
  riskQuestionsHref, riskRuleText, type RiskOutcome, type RiskQuestion, type RiskQuestionsView, type RiskQuestionType,
} from "@/lib/workflow/risk-questions";

/**
 * Inställningar → Arbetssätt → Riskfrågor (2026-11-30): the questions of the short risk assessment before the work. The
 * company's own questions (Workflow's twenty until it changes them), how many are drawn each time, and the task types (forms) with
 * questions of their own; ?form=<family> opens one task type's questions (the form editor links there). Every change is saved at
 * once and the server checks the admin again; the questions already asked in a risk assessment never change.
 */
const makeId = () => Math.random().toString(36).slice(2, 10);

async function post(body: Record<string, unknown>) {
  return api<RiskQuestionsView>("/api/risk-questions", { method: "POST", body: JSON.stringify(body) });
}

/** `embedded`: drawn as the part Riskfrågor of Arbetssätt (2026-12-14), where the list names it; otherwise a page of its own. */
export function RiskQuestionsSettings({ embedded = false }: { embedded?: boolean }) {
  const family = useSearchParams().get("form") ?? "";
  const [view, setView] = useState<RiskQuestionsView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setView(await api<RiskQuestionsView>("/api/risk-questions", { cache: "no-store" })); setError(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Riskfrågorna kunde inte läsas."); }
  }, []);
  useLoadEffect(load);
  /** Sends one change; the page shows what the server answered. */
  const change = async (body: Record<string, unknown>, done: string) => {
    setBusy(true); setError("");
    try { setView(await post(body)); announce(done); return true; }
    catch (cause) { const message = cause instanceof Error ? cause.message : "Det gick inte att spara."; setError(message); announce(message, true); return false; }
    finally { setBusy(false); }
  };
  const own = family ? view?.banks.find((bank) => bank.family === family) ?? null : null;
  const familyName = family ? own?.name ?? view?.forms.find((form) => form.family === family)?.name ?? "Formuläret" : "";
  const back = family ? <Button asChild variant="outline"><Link href={riskQuestionsHref()} data-testid="risk-questions-back"><ArrowLeft />Alla riskfrågor</Link></Button> : undefined;
  const heading = embedded ? (family ? <div className="flex flex-wrap items-center justify-between gap-2">
    <h2 className="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">Riskfrågor: {familyName}</h2>{back}
  </div> : null) : <PageHeader title={family ? `Riskfrågor: ${familyName}` : "Riskfrågor"}
    description={family ? "Uppgiftstypens egna frågor i den korta riskbedömningen. Utan egna frågor används företagets."
      : "Frågorna i den korta riskbedömningen före arbetet. Varje gång väljs några av dem, och svaren sparas med frågorna som ställdes."}
    actions={back} />;
  return <div className="space-y-6" data-testid="risk-questions-page">
    {heading}
    {error ? <p role="alert" className={cn("rounded-lg border p-3 text-sm", indicatorBadge("danger"))}>{error}</p> : null}
    {!view ? (error ? null : <p className="text-sm text-muted-foreground">Läser…</p>)
      : family ? (() => { const familyPanel = (actions: ReactNode, body: ReactNode) => <Panel icon={ListChecks} keepOpen title="Uppgiftstypens frågor" description={own ? `${own.questions.length} av högst ${RISK_BANK_MAX} frågor.` : "Uppgiftstypen använder företagets frågor."} actions={actions}>
        {/* Saved at once, so a switch (Spara-regeln, 2026-12-02; UX-granskningen C4). */}
        <SwitchRow id="risk-step-off" testId="risk-step-off" className="mb-4" title="Ingen riskbedömning för uppgiftstypen" checked={view.off.some((item) => item.family === family)} disabled={busy || !view.canEdit}
          onCheckedChange={(on) => void change({ action: "risk_off", family, off: on }, on ? "Uppgiftstypen har ingen riskbedömning." : "Uppgiftstypen har riskbedömning igen.")} />
        {body}
      </Panel>;
        return own ? <BankList questions={own.questions} busy={busy} canEdit={view.canEdit} testId="risk-bank-own"
            onSave={(questions, done) => change({ action: "bank", family, questions }, done)}
            frame={(newButton, list) => familyPanel(newButton, <div className="space-y-3">{list}
              {view.canEdit ? <RemoveOwnBank name={familyName} busy={busy} onRemove={() => change({ action: "remove_bank", family }, "Uppgiftstypen använder företagets frågor igen.")} /> : null}</div>)} />
        : familyPanel(undefined, <div className="space-y-3">
          <p className="text-sm text-muted-foreground">Ge uppgiftstypen egna frågor, till exempel för ett arbete med andra risker än vanligt. Ni börjar med en kopia av företagets frågor.</p>
          {view.canEdit ? <Button type="button" disabled={busy} data-testid="risk-bank-create" onClick={() => void change({ action: "bank", family, questions: view.defaultBank ?? DEFAULT_RISK_QUESTIONS }, "Uppgiftstypen har fått egna frågor.")}><Plus />Ge egna frågor</Button> : null}
        </div>); })()
      : <>
        <DrawSettings view={view} busy={busy} onSave={(draw) => change({ action: "draw", draw }, "Urvalet är sparat.")} />
        <BankList questions={view.defaultBank ?? [...DEFAULT_RISK_QUESTIONS]} busy={busy} canEdit={view.canEdit} testId="risk-bank-default"
          onSave={(questions, done) => change({ action: "bank", family: null, questions }, done)}
          frame={(newButton, list) => <Panel icon={MessageCircleQuestion} keepOpen title="Företagets frågor" count={(view.defaultBank ?? DEFAULT_RISK_QUESTIONS).length} actions={newButton}
            description={view.defaultBank ? "Används för alla uppgiftstyper som inte har egna frågor." : "Workflows förslag. Ändra, lägg till eller ta bort – då blir frågorna företagets egna."}>
            <div className="space-y-3">
              {list}
              {view.defaultBank && view.canEdit ? <ResetDefault busy={busy} onReset={() => change({ action: "bank", family: null, questions: [] }, "Företagets frågor är Workflows förslag igen.")} /> : null}
            </div>
          </Panel>} />
        <TaskTypeBanks view={view} busy={busy} />
      </>}
  </div>;
}

/** Urval: whether the questions are drawn and how many are asked each time. */
function DrawSettings({ view, busy, onSave }: { view: RiskQuestionsView; busy: boolean; onSave: (draw: { on: boolean; size: number }) => Promise<boolean> }) {
  const [on, setOn] = useState(view.draw.on);
  const [size, setSize] = useState(String(view.draw.size));
  const number = Number(size);
  const problem = !Number.isInteger(number) || number < 1 || number > RISK_BANK_MAX ? `Skriv ett antal mellan 1 och ${RISK_BANK_MAX}.` : "";
  const changed = on !== view.draw.on || number !== view.draw.size;
  // Spara-regeln (2026-12-02): an unsaved Urval asks "Kasta ändringarna?" before a link, a tab or Hem.
  const [confirm, confirmElement] = useConfirm();
  useUnsavedGuard(changed && view.canEdit && !busy, confirm);
  return <Panel icon={Shuffle} keepOpen title="Urval" description="Hur många frågor som ställs varje gång. Obligatoriska frågor ställs alltid och räknas in i antalet.">
    {confirmElement}
    <form className="grid gap-3 sm:max-w-md" noValidate data-testid="risk-draw" onSubmit={(event) => { event.preventDefault(); if (!problem) void onSave({ on, size: number }); }}>
      <CheckboxRow checked={on} disabled={!view.canEdit || busy} onCheckedChange={(value) => setOn(value === true)} data-testid="risk-draw-on" label="Välj frågor slumpvis varje gång" />
      {on ? <Field id="risk-draw-size" label="Antal frågor" value={size} onChange={setSize} disabled={!view.canEdit || busy} error={problem || undefined}
        help="Har uppgiftstypen färre frågor än så ställs alla." /> : <p className="text-xs text-muted-foreground">Alla frågor ställs varje gång.</p>}
      {view.canEdit ? <div><Button type="submit" disabled={busy || !changed} disabledReason={!changed ? "Inget är ändrat." : problem || undefined} data-testid="risk-draw-save">Spara urvalet</Button></div> : null}
    </form>
  </Panel>;
}

/** The task types with questions of their own, and the way to give one its own. */
function TaskTypeBanks({ view, busy }: { view: RiskQuestionsView; busy: boolean }) {
  const [chosen, setChosen] = useState("");
  const router = useRouter();
  const free = view.forms.filter((form) => !view.banks.some((bank) => bank.family === form.family) && !view.off.some((item) => item.family === form.family));
  return <Panel icon={ListChecks} keepOpen title="Uppgiftstyper med egna frågor" count={view.banks.length}
    description="En uppgiftstyp kan ha egna frågor, eller ingen riskbedömning alls. Arbetsordern frågar då uppgiftstypens frågor i stället för företagets.">
    <div className="space-y-4">
      {view.banks.length ? <ul className="divide-y overflow-hidden rounded-lg border text-sm" data-testid="risk-banks">
        {/* The row opens the task type's questions, as every list's row (2026-12-22: no Redigera or Visa on each row). */}
        {view.banks.map((bank) => <li key={bank.family} className="tap-card relative flex items-center gap-3 px-3 py-2.5 hover:bg-[var(--surface-hover)]" data-testid="risk-bank-row">
          <span className="min-w-0 flex-1"><Link href={riskQuestionsHref(bank.family)} className="stretched-link font-medium [overflow-wrap:anywhere] hover:text-primary" data-testid="risk-bank-open">{bank.name}</Link> <span className="text-xs text-muted-foreground">{bank.questions.length} frågor</span></span>
          <RowChevron />
        </li>)}
      </ul> : <p className="text-sm text-muted-foreground">Ingen uppgiftstyp har egna frågor. Alla använder företagets frågor.</p>}
      {view.off.length ? <div className="space-y-1.5" data-testid="risk-off-list">
        <p className="text-xs font-medium text-muted-foreground">Ingen riskbedömning</p>
        <ul className="divide-y overflow-hidden rounded-lg border text-sm">{view.off.map((item) => <li key={item.family} className="tap-card relative flex items-center gap-3 px-3 py-2.5 hover:bg-[var(--surface-hover)]" data-testid="risk-off-row">
          <Link href={riskQuestionsHref(item.family)} className="stretched-link min-w-0 flex-1 font-medium [overflow-wrap:anywhere] hover:text-primary">{item.name}</Link>
          <RowChevron />
        </li>)}</ul>
      </div> : null}
      {view.canEdit && free.length ? <div className="flex flex-wrap items-end gap-2">
        <Field id="risk-bank-form" className="min-w-56 flex-1 sm:max-w-sm" label="Uppgiftstyp" value={chosen} onChange={setChosen} options={free.map((form) => form.family)} optionLabels={Object.fromEntries(free.map((form) => [form.family, form.name]))} />
        <Button type="button" variant="outline" disabled={busy || !chosen} disabledReason={!chosen ? "Välj en uppgiftstyp först." : undefined} data-testid="risk-bank-add"
          onClick={() => router.push(riskQuestionsHref(chosen))}><Plus />Egna frågor</Button>
      </div> : null}
    </div>
  </Panel>;
}

function ResetDefault({ busy, onReset }: { busy: boolean; onReset: () => Promise<boolean> }) {
  const [confirm, confirmElement] = useConfirm();
  return <>
    <Button type="button" variant="ghost" size="sm" disabled={busy} data-testid="risk-bank-reset" onClick={async () => {
      if (await confirm({ title: "Använda Workflows förslag igen?", message: "Företagets egna frågor ersätts av Workflows tjugo förslag. Riskbedömningar som redan är gjorda ändras inte.", confirmLabel: "Använd förslagen" })) await onReset();
    }}><RotateCcw />Använd Workflows förslag igen</Button>
    {confirmElement}
  </>;
}

function RemoveOwnBank({ name, busy, onRemove }: { name: string; busy: boolean; onRemove: () => Promise<boolean> }) {
  const [confirm, confirmElement] = useConfirm();
  return <>
    <Button type="button" variant="outline" disabled={busy} data-testid="risk-bank-remove" onClick={async () => {
      if (await confirm({ title: "Ta bort de egna frågorna?", message: `${name} använder då företagets frågor. Riskbedömningar som redan är gjorda ändras inte.`, confirmLabel: "Ta bort", tone: "danger" })) await onRemove();
    }}>Använd företagets frågor i stället</Button>
    {confirmElement}
  </>;
}

/**
 * One bank: the questions in order (moved by the grip), Ändra and Ta bort, and Ny fråga. Every change saves the whole bank. `frame` draws
 * the card round it with Ny fråga in the card's band, as Ny tidstyp (2026-12-22).
 */
function BankList({ questions, busy, canEdit, onSave, testId, frame }: { questions: RiskQuestion[]; busy: boolean; canEdit: boolean; testId: string; onSave: (questions: RiskQuestion[], done: string) => Promise<boolean>;
  frame: (newButton: ReactNode, list: ReactNode) => ReactNode }) {
  const [editing, setEditing] = useState<{ question: RiskQuestion; index: number | null } | null>(null);
  const [confirm, confirmElement] = useConfirm();
  // Markera flera (2026-12-21: never a button on each row): Redigera and Ta bort once, in the list's head. The bank is saved as a
  // whole, so several are removed in one save; at least one question stays.
  const { marks, marked } = useListMarks({ items: questions, idOf: (question) => question.id, nameOf: riskQuestionLabel, can: () => canEdit });
  const edit = (question: RiskQuestion) => setEditing({ question, index: questions.findIndex((item) => item.id === question.id) });
  const removeMarked = async () => {
    const count = marked.length;
    if (await confirm(count === 1 ? { title: "Ta bort frågan?", message: `”${riskQuestionLabel(marked[0]!)}” ställs inte längre. Riskbedömningar som redan är gjorda behåller den.`, confirmLabel: "Ta bort", tone: "danger" }
      : { title: `Ta bort ${count} frågor?`, message: "Frågorna ställs inte längre. Riskbedömningar som redan är gjorda behåller dem.", list: markedNames(marked.map(riskQuestionLabel)), confirmLabel: "Ta bort", tone: "danger" }))
      await onSave(questions.filter((question) => !marks.selected.includes(question.id)), count === 1 ? "Frågan är borttagen." : `${count} frågor är borttagna.`);
  };
  const marksHead = listMarksHead({ marks, testId: "risk-questions", cards: true, actions: <>
    <MarkedButton icon={Pencil} reason={markOne(marked.length, "en fråga")} busy={busy} onClick={() => edit(marked[0]!)} testId="risk-questions-edit-marked">Redigera</MarkedButton>
    <MarkedButton danger reason={!marked.length ? markFirst("frågor") : marked.length >= questions.length ? "Minst en fråga måste vara kvar." : null} busy={busy} onClick={() => void removeMarked()} testId="risk-questions-remove-marked">Ta bort</MarkedButton>
  </> });
  const full = questions.length >= RISK_BANK_MAX;
  const newButton = canEdit ? <Button type="button" size="sm" variant="outline" disabled={busy || full} disabledReason={full ? `Högst ${RISK_BANK_MAX} frågor.` : undefined} data-testid="risk-question-new"
    onClick={() => setEditing({ question: newRiskQuestion(makeId), index: null })}><Plus />Ny fråga</Button> : null;
  return frame(newButton, <div className="space-y-2" data-testid={testId}>
    <div>{marksHead}<SortableRows as="ol" className="text-sm" id={`${testId}-order`} items={questions.map((question) => question.id)} disabled={!canEdit || busy}
        name={(id) => riskQuestionLabel(questions.find((question) => question.id === id)!)}
        onMove={(order) => void onSave(order.map((id) => questions.find((question) => question.id === id)!), "Ordningen är sparad.")}>
      {questions.map((question) => <SortableItem key={question.id} id={question.id} disabled={!canEdit || busy} className={cn("flex items-center gap-x-1 bg-card px-3", canEdit ? "py-1" : "py-2")} testId="risk-question-row">{(handle) => <>
        {canEdit ? <DragHandle handle={handle} disabled={busy} label={`Flytta ${riskQuestionLabel(question)}`} className="-ml-1.5" testId="risk-question-drag" /> : null}
        <MarkBox marks={marks} id={question.id} name={riskQuestionLabel(question)} />
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {canEdit ? <button type="button" disabled={busy} className="text-left font-medium [overflow-wrap:anywhere] hover:text-primary touch:min-h-11" onClick={() => edit(question)}>{question.text}</button>
              : <span className="font-medium [overflow-wrap:anywhere]">{question.text}</span>}
            {question.mandatory ? <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", indicatorBadge("info"))}>Obligatorisk</span> : null}
          </span>
          <span className="text-xs text-muted-foreground">{RISK_QUESTION_TYPE_LABELS[question.type]} · {riskRuleText(question)}</span>
        </span>
      </>}</SortableItem>)}
    </SortableRows></div>
    {editing ? <QuestionEditor value={editing.question} isNew={editing.index === null} busy={busy} onClose={() => setEditing(null)} onSave={async (question) => {
      const next = editing.index === null ? [...questions, question] : questions.map((item, at) => at === editing.index ? question : item);
      if (await onSave(next, editing.index === null ? "Frågan är tillagd." : "Frågan är sparad.")) setEditing(null);
    }} /> : null}
    {confirmElement}
  </div>);
}

const OUTCOME_OPTIONS = [...RISK_OUTCOMES];
const outcomeField = (id: string, label: string, value: RiskOutcome, onChange: (value: RiskOutcome) => void) =>
  <Field id={id} label={label} value={value} options={OUTCOME_OPTIONS} optionLabels={RISK_OUTCOME_LABELS} onChange={(next) => onChange(next as RiskOutcome)} />;
const numberText = (value: number | null | undefined) => typeof value === "number" ? String(value).replace(".", ",") : "";
const parseNumber = (text: string) => { const trimmed = text.trim().replace(",", "."); return trimmed === "" ? null : Number(trimmed); };

/** Ny fråga / Redigera fråga: the question, its short name, the answer type and the rule for which answers stop the work or require an action. */
function QuestionEditor({ value, isNew, busy, onClose, onSave }: { value: RiskQuestion; isNew: boolean; busy: boolean; onClose: () => void; onSave: (question: RiskQuestion) => Promise<void> }) {
  const [draft, setDraft] = useState<RiskQuestion>(value);
  const [min, setMin] = useState(numberText(value.min));
  const [max, setMax] = useState(numberText(value.max));
  const [problem, setProblem] = useState("");
  const set = (patch: Partial<RiskQuestion>) => setDraft((current) => ({ ...current, ...patch }));
  const setType = (type: RiskQuestionType) => set({
    type,
    outcomes: type === "yesno" || type === "yesnounsure" ? draft.outcomes ?? { yes: "ok", no: "action", unsure: "action" } : undefined,
    options: type === "choice" ? draft.options?.length ? draft.options : [{ id: makeId(), label: "", outcome: "ok" }, { id: makeId(), label: "", outcome: "action" }] : undefined,
    outside: type === "number" ? draft.outside ?? "action" : undefined,
  });
  const outcomes = draft.outcomes ?? { yes: "ok" as RiskOutcome, no: "action" as RiskOutcome, unsure: "action" as RiskOutcome };
  const submit = async () => {
    const low = parseNumber(min); const high = parseNumber(max);
    if ((low !== null && !Number.isFinite(low)) || (high !== null && !Number.isFinite(high))) { setProblem("Skriv gränserna som tal, till exempel 12,5."); return; }
    const candidate = { ...draft, ...(draft.type === "number" ? { min: low, max: high } : { min: undefined, max: undefined, unit: undefined }) };
    const parsed = riskQuestionSchema.safeParse(candidate);
    if (!parsed.success) { setProblem(parsed.error.issues[0]?.message ?? "Frågan kunde inte sparas."); return; }
    setProblem("");
    await onSave(parsed.data);
  };
  return <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title={isNew ? "Ny fråga" : "Redigera fråga"} size="form">
    <form className="grid gap-3" noValidate onSubmit={(event) => { event.preventDefault(); event.stopPropagation(); void submit(); }} data-testid="risk-question-editor">
      <Field id="risk-question-text" label="Fråga" multiline value={draft.text} onChange={(text) => set({ text: text.slice(0, 300) })} required
        help="Skriv som ett påstående som stämmer när allt är som det ska, så blir Ja det trygga svaret." />
      <Field id="risk-question-short" label="Kort namn" value={draft.short} onChange={(short) => set({ short: short.slice(0, 80) })} help="Visas i sammanfattningen och rapporten. Tomt = själva frågan." />
      <Field id="risk-question-type" label="Svarstyp" value={draft.type} options={[...RISK_QUESTION_TYPES]} optionLabels={RISK_QUESTION_TYPE_LABELS} onChange={(type) => setType(type as RiskQuestionType)} />
      <CheckboxRow checked={draft.mandatory} onCheckedChange={(value) => set({ mandatory: value === true })} data-testid="risk-question-mandatory" label="Obligatorisk – ställs varje gång" />
      <fieldset className="grid gap-3 rounded-lg border p-3" data-testid="risk-question-rule"><legend className="px-1 text-xs font-semibold text-muted-foreground">Vad svaren leder till</legend>
        {draft.type === "yesno" || draft.type === "yesnounsure" ? <div className="grid gap-3 sm:grid-cols-3">
          {outcomeField("risk-rule-yes", "Ja", outcomes.yes, (yes) => set({ outcomes: { ...outcomes, yes } }))}
          {outcomeField("risk-rule-no", "Nej", outcomes.no, (no) => set({ outcomes: { ...outcomes, no } }))}
          {draft.type === "yesnounsure" ? outcomeField("risk-rule-unsure", "Osäker", outcomes.unsure, (unsure) => set({ outcomes: { ...outcomes, unsure } })) : null}
        </div> : null}
        {draft.type === "choice" ? <div className="grid gap-2">
          {(draft.options ?? []).map((option, index) => <div key={option.id} className="grid grid-cols-[1fr_auto] items-end gap-2 sm:grid-cols-[1fr_12rem_auto]">
            <Field id={`risk-option-${index}`} label={`Alternativ ${index + 1}`} value={option.label} onChange={(label) => set({ options: (draft.options ?? []).map((item) => item.id === option.id ? { ...item, label: label.slice(0, 80) } : item) })} />
            <div className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto">{outcomeField(`risk-option-${index}-outcome`, "Leder till", option.outcome, (outcome) => set({ options: (draft.options ?? []).map((item) => item.id === option.id ? { ...item, outcome } : item) }))}</div>
            <RemoveButton label={`Ta bort alternativ ${index + 1}`} disabled={(draft.options ?? []).length <= 2} disabledReason={(draft.options ?? []).length <= 2 ? "Minst två alternativ behövs." : undefined}
              onClick={() => set({ options: (draft.options ?? []).filter((item) => item.id !== option.id) })} />
          </div>)}
          <div><Button type="button" size="sm" variant="outline" disabled={(draft.options ?? []).length >= 8} disabledReason={(draft.options ?? []).length >= 8 ? "Högst åtta alternativ." : undefined}
            onClick={() => set({ options: [...(draft.options ?? []), { id: makeId(), label: "", outcome: "ok" }] })}><Plus />Lägg till alternativ</Button></div>
        </div> : null}
        {draft.type === "number" ? <div className="grid gap-3 sm:grid-cols-2">
          <Field id="risk-number-unit" label="Enhet" value={draft.unit ?? ""} onChange={(unit) => set({ unit: unit.slice(0, 20) })} placeholder="Till exempel m" />
          {outcomeField("risk-number-outside", "Utanför gränserna", draft.outside ?? "action", (outside) => set({ outside }))}
          <Field id="risk-number-min" label="Lägsta godkända värde" value={min} onChange={setMin} help="Tomt = ingen nedre gräns." />
          <Field id="risk-number-max" label="Högsta godkända värde" value={max} onChange={setMax} help="Tomt = ingen övre gräns." />
        </div> : null}
        {draft.type === "text" ? <p className="text-xs text-muted-foreground">Ett textsvar stoppar aldrig arbetet. Det sparas med riskbedömningen.</p> : null}
      </fieldset>
      {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: "Spara", type: "submit", busy, busyLabel: "Sparar…", testId: "risk-question-save" }} />
    </form>
  </Modal>;
}
