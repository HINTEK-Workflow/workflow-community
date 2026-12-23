"use client";

import type { ReactNode } from "react";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { markedLabel, selectionState, toggleAllOnPage } from "@/lib/kfid/bulk-selection";
import { cn } from "@/lib/utils";

/**
 * A list's own head row for marking (ärende #14, 2026-12-03): one per list, at the top of the list it belongs to and never
 * on its own between two lists. Markera alla shows only when the list has more than one row that can be marked; the buttons that
 * act on the marked rows (`actions`: Avbryt markerade, Ta bort markerade …) stand to the right as soon as something is marked. With
 * a single markable row the head is there only while that row is marked (its buttons need a place). Used by SplitPaneNav
 * (components/page-shell.tsx) and Schemalagt (features/schedule/scheduled-list.tsx); the rules of lib/kfid/bulk-selection.ts.
 * `steady` (0.99.27, the ordinary lists: components/list-marks.tsx): the head, the count and the buttons stand there from the start –
 * the buttons say why they cannot be used while nothing is marked – so a mark never moves the rows or the buttons.
 */
export function ListSelectHead({ ids, selected, onChange, actions, testId, allTestId, className, steady = false }: {
  /** The rows of the list that can be marked. */
  ids: readonly string[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  /** The buttons for the marked rows. */
  actions?: ReactNode;
  testId?: string;
  /** The Markera alla box's own test id. */
  allTestId?: string;
  className?: string;
  steady?: boolean;
}) {
  const marked = selected.filter((id) => ids.includes(id));
  const all = ids.length > 1;
  if (steady ? !ids.length : !all && !marked.length) return null;
  const state = selectionState(selected, ids);
  if (steady) return <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5", className)} role="group" aria-label="Markera" data-testid={testId}
    onKeyDown={(event) => { if (event.key === "Escape" && marked.length) onChange([]); }}>
    {all ? <CheckboxRow className="min-h-11" checked={state === "all" ? true : state === "some" ? "indeterminate" : false} onCheckedChange={(value) => onChange(toggleAllOnPage(marked, ids, value === true || state === "none"))} data-testid={allTestId} label="Markera alla" /> : null}
    <span className="flex min-h-11 w-28 items-center text-sm tabular-nums text-muted-foreground" role="status" aria-live="polite" data-testid={testId ? `${testId}-count` : undefined}>{markedLabel(marked.length)}</span>
    <div className="ml-auto flex min-h-11 flex-wrap items-center gap-2">{actions}</div>
  </div>;
  return <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5", className)} role="group" aria-label="Markera" data-testid={testId}>
    {all ? <CheckboxRow className="min-h-11" checked={state === "all" ? true : state === "some" ? "indeterminate" : false} onCheckedChange={(value) => onChange(toggleAllOnPage(selected, ids, value === true || state === "none"))} data-testid={allTestId} label="Markera alla" /> : <span className="flex min-h-11 items-center text-sm text-muted-foreground">1 markerad</span>}
    {marked.length ? <div className="ml-auto flex flex-wrap items-center gap-2" role="status" aria-live="polite">{actions}</div> : null}
  </div>;
}
