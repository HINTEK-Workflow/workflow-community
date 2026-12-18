"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { EDITOR_SIDE_PANEL_HEAD } from "@/components/editor-ribbon";
import { Button } from "@/components/ui/button";
import { findEditorBlock } from "@/lib/workflow/form-editor";
import { currentStep, formSteps, stepBeside, stepCount } from "@/lib/workflow/form-steps";
import type { SheetEditing } from "./editing";
import { blockName, blockTypeLabel } from "./labels";
import { FieldSheetButton } from "./library";

const untitled = "Avsnitt utan rubrik";

/**
 * En punkt i taget (ärende #76, 2026-12-16, svar A): on a phone the form is edited one point – a section or a block – at a
 * time instead of on the sheet, which is made for a wider screen. Föregående and Nästa step through the form in reading order, the
 * list jumps to any point, the point's own settings change its text and type (the sheet's BlockSettings: Etikett, Fälttyp, points,
 * Flytta, Duplicera, Ta bort) and Lägg till puts a new block after the point. Everything goes through the sheet's useSheetEditing,
 * so the form, Ångra and the files are the same as on a computer. Used by the public template editor and by Skapa formulär (also in
 * the demo); the caller draws it instead of the sheet when `useIsPhone` says so.
 */
export function StepEditor({ editing, plain }: { editing: SheetEditing; /** The public template editor's blocks, without Kontroll. */ plain?: boolean }) {
  const { document, selectedId, select, settingsFor, add } = editing;
  const steps = useMemo(() => formSteps(document), [document]);
  // Where the last shown point stood: after a point is removed, the one that takes its place is shown.
  const [last, setLast] = useState(0);
  const index = currentStep(steps, selectedId, last);
  if (index >= 0 && index !== last) setLast(index);
  const step = index >= 0 ? steps[index] : null;
  const block = step ? findEditorBlock(document, step.id) : null;
  const section = step ? document.blocks[step.section] : null;
  const previous = stepBeside(steps, index, -1);
  const next = stepBeside(steps, index, 1);
  const what = !block ? "" : block.type === "section" ? "Avsnitt" : blockTypeLabel(block);
  const name = !block ? "" : block.type === "section" ? block.title || untitled : blockName(block) || what;

  return <div className="space-y-3" data-testid="form-steps" data-step={step?.id}>
    <section className="rounded-xl border bg-card shadow-sm" aria-label="En punkt i taget">
      {/* The rows above the point keep their height whatever point is shown, so Föregående and Nästa stay under the finger. */}
      <div className={`${EDITOR_SIDE_PANEL_HEAD} flex-col items-stretch gap-2 rounded-t-xl px-3 py-2.5`}>
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">Gå till punkt
          <select className="form-select" value={step?.id ?? ""} disabled={!steps.length} onChange={(event) => select(event.target.value)} data-testid="form-steps-jump">
            {document.blocks.map((item, at) => <optgroup key={item.id} label={item.title || `${untitled} (${at + 1})`}>
              <option value={item.id}>Avsnittets rubrik</option>
              {item.blocks.map((leaf) => <option key={leaf.id} value={leaf.id}>{blockName(leaf) || blockTypeLabel(leaf)}</option>)}
            </optgroup>)}
          </select>
        </label>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <Button type="button" variant="outline" className="justify-self-start" disabled={!previous} onClick={() => previous && select(previous.id)} data-testid="form-steps-previous"><ChevronLeft />Föregående</Button>
          <p className="text-center text-xs tabular-nums text-muted-foreground" aria-live="polite" data-testid="form-steps-count">{stepCount(index, steps.length)}</p>
          <Button type="button" variant="outline" className="justify-self-end" disabled={!next} onClick={() => next && select(next.id)} data-testid="form-steps-next">Nästa<ChevronRight /></Button>
        </div>
      </div>
      {block && section ? <div className="p-4">
        <p className="text-xs font-medium text-muted-foreground">{block.type === "section" ? `Avsnitt ${step!.section + 1} av ${document.blocks.length}` : `${what} i ${section.title || untitled}`}</p>
        <h2 className="mb-4 mt-0.5 break-words text-base font-semibold" data-testid="form-steps-name">{name}</h2>
        {settingsFor(block)}
      </div> : <p className="p-4 text-sm text-muted-foreground" data-testid="form-steps-empty">Formuläret är tomt. Lägg till ett avsnitt eller ett fält.</p>}
    </section>
    <FieldSheetButton plain={plain} always description="Det nya läggs in efter punkten du står på." onAdd={(type) => add(type, undefined, step?.id ?? null)} />
  </div>;
}
