"use client";

import { useCallback, useState } from "react";
import { Clock, Pencil, Plus, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { listMarksHead, markFirst, markOne, MarkBox, MarkedButton } from "@/components/list-marks";
import { DragHandle, SortableItem, SortableRows } from "@/components/sortable-list";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { DialogActions, Field, Modal, Panel } from "@/features/kfid/ui";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { useLoadEffect } from "@/lib/use-load-effect";
import { cn } from "@/lib/utils";
import { announce } from "@/lib/workflow/toast";
import { defaultTimeTypePolicy, orderedTimeTypes, TIME_TYPE_BILLING_LABELS, TIME_TYPE_BILLINGS, TIME_TYPE_CODE_MAX, TIME_TYPE_NAME_MAX, timeTypePolicyText, type TimeTypeBilling, type TimeTypePolicy, type TimeTypeView } from "@/lib/workflow/time-types";

/**
 * Tidstyper (2026-10-29) under Tid → Lön och export: the company's own list of kinds of time with an optional payroll
 * code for the export. Admins add, rename, switch off, order and remove (unused) types; others with access read the list. The
 * standard type is used for time without a chosen type and is always on. No agreement rules: the payroll system computes pay.
 */
type Draft = { id?: string; name: string; payrollCode: string; active: boolean; isDefault?: boolean; policy: TimeTypePolicy };
const draftPolicy = (type: Pick<TimeTypeView, "name" | "policy">) => type.policy ?? defaultTimeTypePolicy(type.name);

/** `onChanged`: the page around it reads its own data again (Tid offers the new list at once). */
export function TimeTypesSection({ onChanged, framed = true }: { onChanged?: () => void; /** false: a card of its own (Lön och export), with Ny tidstyp in its band. */ framed?: boolean } = {}) {
  const [types, setTypes] = useState<TimeTypeView[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, confirmElement] = useConfirm();
  const load = useCallback(async () => {
    try { const answer = await api<{ timeTypes: TimeTypeView[]; canEdit: boolean }>("/api/workflow-time?types=1", { cache: "no-store" }); setTypes(answer.timeTypes); setCanEdit(answer.canEdit); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Tidstyperna kunde inte läsas."); }
  }, []);
  useLoadEffect(load);
  async function post(body: Record<string, unknown>, done: string) {
    setBusy(true); setError("");
    try {
      const answer = await api<{ timeTypes: TimeTypeView[] }>("/api/workflow-time", { method: "POST", body: JSON.stringify(body) });
      setTypes(answer.timeTypes); announce(done); onChanged?.(); return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Det gick inte att spara."); return false; }
    finally { setBusy(false); }
  }
  const list = types ? orderedTimeTypes(types) : [];
  // Markera flera (2026-12-21: never a button on each row): Redigera and Ta bort once, in the list's head.
  const marking = useListMarks({ items: list, idOf: (type) => type.id, nameOf: (type) => type.name, can: () => canEdit });
  const { marked } = marking;
  const removeMarked = () => marking.run({ confirm, noun: ["tidstyp", "tidstyper"], after: async () => { await load(); onChanged?.(); },
    question: marked.length === 1 ? { title: "Ta bort tidstypen?", message: `${marked[0]!.name} tas bort ur listan. Har tid rapporterats med typen stänger du av den i stället.`, confirmLabel: "Ta bort", tone: "danger" }
      : { title: `Ta bort ${marked.length} tidstyper?`, message: "Typerna tas bort ur listan. En typ som tid har rapporterats med blir kvar; stäng av den i stället.", list: markedNames(marked.map((type) => type.name)), confirmLabel: "Ta bort", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => api("/api/workflow-time", { method: "POST", body: JSON.stringify({ action: "time_type_remove", id }) })) });
  const waiting = busy || marking.busy;
  const marksHead = listMarksHead({ marks: marking.marks, testId: "time-types", cards: true, actions: <>
    <MarkedButton icon={Pencil} reason={markOne(marked.length, "en tidstyp")} busy={waiting} onClick={() => setEditing({ ...marked[0]!, policy: draftPolicy(marked[0]!) })} testId="time-types-edit-marked">Redigera</MarkedButton>
    <MarkedButton danger reason={!marked.length ? markFirst("tidstyper") : marked.some((type) => type.isDefault) ? "Standardtypen kan inte tas bort." : null} busy={waiting} onClick={() => void removeMarked()} testId="time-types-remove-marked">Ta bort</MarkedButton>
  </> });
  const newButton = canEdit ? <Button type="button" size="sm" variant="outline" disabled={busy || !types} onClick={() => setEditing({ name: "", payrollCode: "", active: true, policy: defaultTimeTypePolicy("") })} data-testid="time-type-new"><Plus />Ny tidstyp</Button> : null;
  const content = <section className={cn("space-y-2", framed && "rounded-lg border p-3")} data-testid="time-types" aria-labelledby={framed ? "time-types-heading" : undefined} aria-label={framed ? undefined : "Tidstyper"}>
    {framed ? <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <h3 id="time-types-heading" className="text-sm font-semibold">Tidstyper</h3>
        <p className="text-xs text-muted-foreground">Företagets egna typer av tid. Varje typs kod följer med i exporten till lönesystemet.</p>
      </div>
      {newButton}
    </div> : null}
    {error ? <p role="alert" className={cn("rounded-lg border p-3 text-sm", indicatorBadge("danger"))}>{error}</p> : null}
    {!types ? <p className="text-sm text-muted-foreground">Läser…</p> : <div>{marksHead}<SortableRows className="text-sm" id="time-types-order" items={list.map((type) => type.id)} disabled={!canEdit || busy}
      name={(id) => list.find((type) => type.id === id)?.name ?? "Tidstypen"}
      onMove={(_order, from, to) => void post({ action: "time_type_move", id: list[from]!.id, step: to - from }, "Ordningen är sparad.")}>
      {list.map((type) => <SortableItem key={type.id} id={type.id} disabled={!canEdit || busy} className={cn("flex items-center bg-card px-3", canEdit ? "gap-x-1" : "py-2")} testId="time-type-row">{(handle) => <>
        {canEdit ? <DragHandle handle={handle} disabled={busy} label={`Flytta ${type.name}`} className="-ml-1.5" testId="time-type-drag" /> : null}
        <MarkBox marks={marking.marks} id={type.id} name={type.name} />
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          {canEdit ? <button type="button" disabled={waiting} className={cn("min-h-11 text-left font-medium [overflow-wrap:anywhere] hover:text-primary", !type.active && "text-muted-foreground")} onClick={() => setEditing({ ...type, policy: draftPolicy(type) })}>{type.name}</button>
            : <span className={cn("font-medium [overflow-wrap:anywhere]", !type.active && "text-muted-foreground")}>{type.name}</span>}
          <span className="text-xs text-muted-foreground">{type.payrollCode ? `Kod ${type.payrollCode}` : "Ingen kod"}</span>
          {type.policy ? <span className="text-xs text-muted-foreground" data-testid="time-type-policy">{timeTypePolicyText(type.policy)}</span> : null}
          {type.isDefault ? <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", indicatorBadge("success"))}>Standard</span> : null}
          {!type.active ? <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", indicatorBadge("warning"))}>Avstängd</span> : null}
        </span>
      </>}</SortableItem>)}
    </SortableRows></div>}
    {editing ? <TimeTypeEditor value={editing} busy={busy} error={error} onClose={() => { setEditing(null); setError(""); }}
      onSave={async (draft) => { if (await post({ action: "time_type_save", type: { id: draft.id, name: draft.name, payrollCode: draft.payrollCode, active: draft.active, policy: draft.policy } }, "Tidstypen är sparad.")) setEditing(null); }} /> : null}
    {confirmElement}
  </section>;
  // Lön och export: the card is drawn here, so Ny tidstyp stands in its band as Ny mall does (2026-12-14).
  return framed ? content : <Panel icon={Clock} title="Tidstyper" description="Företagets egna typer av tid. Varje typs kod följer med i exporten till lönesystemet." actions={newButton ?? undefined}>{content}</Panel>;
}

function TimeTypeEditor({ value, busy, error, onClose, onSave }: { value: Draft; busy: boolean; error: string; onClose: () => void; onSave: (draft: Draft) => Promise<void> }) {
  const [draft, setDraft] = useState(value);
  return <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title={value.id ? "Redigera tidstyp" : "Ny tidstyp"} size="compact" nativeScreen>
    <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); event.stopPropagation(); void onSave(draft); }} data-testid="time-type-editor">
      <Field id="time-type-name" label="Namn" value={draft.name} onChange={(name) => setDraft({ ...draft, name: name.slice(0, TIME_TYPE_NAME_MAX) })} required placeholder="Till exempel Övertid" />
      <Field id="time-type-code" label="Lönekod" hint="Typens kod i lönesystemet, till exempel en löneart eller tidkod. Du kan lämna den tom." value={draft.payrollCode} onChange={(payrollCode) => setDraft({ ...draft, payrollCode: payrollCode.slice(0, TIME_TYPE_CODE_MAX) })} />
      <Field id="time-type-billing" label="Fakturering" value={draft.policy.billing} options={[...TIME_TYPE_BILLINGS]} optionLabels={TIME_TYPE_BILLING_LABELS} onChange={(billing) => setDraft({ ...draft, policy: { ...draft.policy, billing: billing as TimeTypeBilling } })} />
      {draft.policy.billing === "own" ? <Field id="time-type-price" label="Pris, kr/h" hint="Tiden blir en egen rad i fakturaunderlaget. Utan pris står det på raden att pris saknas." value={draft.policy.price} onChange={(price) => setDraft({ ...draft, policy: { ...draft.policy, price: price.slice(0, 20) } })} /> : null}
      <CheckboxRow checked={draft.policy.workingTime} onCheckedChange={(value) => setDraft({ ...draft, policy: { ...draft.policy, workingTime: value === true } })} data-testid="time-type-working" label="Räknas som arbetstid" />
      {value.isDefault ? <p className="text-xs text-muted-foreground">Standardtypen används för tid där ingen typ är vald. Den är alltid på.</p>
        : <CheckboxRow checked={draft.active} onCheckedChange={(value) => setDraft({ ...draft, active: value === true })} data-testid="time-type-active" label="Kan väljas när man rapporterar tid" />}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: "Spara", icon: <Save />, type: "submit", busy, busyLabel: "Sparar…", testId: "time-type-save" }} />
    </form>
  </Modal>;
}
