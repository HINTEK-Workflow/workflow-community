"use client";

import type { ReactNode } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { selectionState, toggleAllOnPage } from "@/lib/kfid/bulk-selection";
import { cn } from "@/lib/utils";

/**
 * A list's own head row for marking (ärende #14, 2026-12-03): one per list, at the top of the list it belongs to and never
 * on its own between two lists. Markera alla shows only when the list has more than one row that can be marked; the buttons that
 * act on the marked rows (`actions`: Avbryt markerade, Ta bort markerade …) stand to the right as soon as something is marked. With
 * a single markable row the head is there only while that row is marked (its buttons need a place). Used by SplitPaneNav
 * (components/page-shell.tsx) and Schemalagt (features/schedule/scheduled-list.tsx); the rules of lib/kfid/bulk-selection.ts.
 */
export function ListSelectHead({ ids, selected, onChange, actions, testId, allTestId, className }: {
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
}) {
  const marked = selected.filter((id) => ids.includes(id));
  const all = ids.length > 1;
  if (!all && !marked.length) return null;
  const state = selectionState(selected, ids);
  return <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5", className)} role="group" aria-label="Markera" data-testid={testId}>
    {all ? <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
      <Checkbox checked={state === "all" ? true : state === "some" ? "indeterminate" : false} onCheckedChange={(value) => onChange(toggleAllOnPage(selected, ids, value === true || state === "none"))} data-testid={allTestId} />
      Markera alla
    </label> : <span className="flex min-h-11 items-center text-sm text-muted-foreground">1 markerad</span>}
    {marked.length ? <div className="ml-auto flex flex-wrap items-center gap-2" role="status" aria-live="polite">{actions}</div> : null}
  </div>;
}
