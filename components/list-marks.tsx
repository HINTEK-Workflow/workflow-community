"use client";

import type { ReactNode } from "react";
import { Trash2, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ListSelectHead } from "@/components/list-select-head";
import { toggleOne } from "@/lib/kfid/bulk-selection";
import { cn } from "@/lib/utils";

/**
 * Markera flera i en lista (2026-12-21, 0.99.27: "använd en checkbox så man kan markera en eller flera. Då räcker det med att ha
 * en knapp för Visa, Hämta och Ta bort"): a box on every row and card, and one set of buttons in the list's head (ListSelectHead,
 * `steady`) that acts on the marked. The row still opens or shows its thing; the box only marks. What is marked and the removal
 * itself are the hook's (features/kfid/use-list-marks.tsx).
 */
export type ListMarks = {
  /** The rows of the list that can be marked; none: no boxes and no head. */
  ids: readonly string[];
  /** The marked among them. */
  selected: readonly string[];
  onChange: (next: string[]) => void;
};

/** The head over the rows (ListTable `marks`) or the cards (ListCardGrid `marks`); null when nothing in the list can be marked. */
export function listMarksHead({ marks, actions, testId, cards = false }: { marks: ListMarks; actions: ReactNode; testId: string; /** Over cards: no line under it. */ cards?: boolean }) {
  if (!marks.ids.length) return null;
  return <ListSelectHead steady ids={marks.ids} selected={marks.selected} onChange={marks.onChange} actions={actions} testId={`${testId}-marks`} allTestId={`${testId}-mark-all`}
    className={cards ? "col-span-full mb-1 px-1" : "border-b"} />;
}

/** The box itself: a target of its own, 44 px, never inside the row's link. `card`: before a card's icon, over the card's link. */
export function MarkBox({ marks, id, name, card = false }: { marks: ListMarks; id: string; name: string; card?: boolean }) {
  if (!marks.ids.includes(id)) return null;
  return <label className={cn("relative z-[2] flex min-h-11 w-11 shrink-0 cursor-pointer items-center justify-center", card && "-my-1 -ml-3 -mr-3")} data-testid="mark-box"
    onKeyDown={(event) => { if (event.key === "Escape" && marks.selected.length) marks.onChange([]); }}>
    <Checkbox aria-label={`Markera ${name}`} checked={marks.selected.includes(id)} onCheckedChange={(value) => marks.onChange(toggleOne(marks.selected, id, value === true))} />
  </label>;
}

/**
 * A row of a ListTable with its box before it. A row that cannot be marked keeps the box's place empty, so the columns stand in line;
 * a list with nothing to mark is drawn as before.
 */
export function MarkRow({ marks, id, name, children }: { marks?: ListMarks; id: string; name: string; children: ReactNode }) {
  if (!marks?.ids.length) return <>{children}</>;
  return <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] [&>*:last-child]:pl-1" data-mark-row="" data-marked={marks.selected.includes(id) || undefined}>
    {marks.ids.includes(id) ? <div role="row" className="flex"><span role="cell" className="flex"><MarkBox marks={marks} id={id} name={name} /></span></div> : <span aria-hidden="true" />}
    {children}
  </div>;
}

/** Nothing marked: why the head's buttons wait. `what` is the list's own word ("arbetsordrar"). */
export const markFirst = (what: string) => `Markera en eller flera ${what} först.`;
/** A button for one row at a time (Redigera, Byt namn) stands in the head too, never on each row: why it waits, or null with exactly one marked. */
export const markOne = (count: number, one: string, verb = "redigera") => count === 1 ? null : count ? `Markera bara ${one} för att ${verb}.` : `Markera ${one} först.`;

/**
 * A button in the head: its icon and text as every other button (2026-12-21: "lika överallt"), always in its place. Ta bort has its own icon. With a `reason` it looks disabled and says why when pressed (Button's
 * disabledReason); `danger` is Ta bort's red.
 */
export function MarkedButton({ reason, danger = false, busy = false, icon: Icon = danger ? Trash2 : undefined, onClick, testId, children }: { reason?: string | null; danger?: boolean; icon?: LucideIcon; busy?: boolean; onClick: () => void; testId?: string; children: ReactNode }) {
  return <Button type="button" size="sm" variant="outline" className={cn("touch:h-11", danger && !reason && "text-destructive")} disabled={busy} disabledReason={reason} onClick={onClick} data-testid={testId}>{Icon ? <Icon aria-hidden="true" /> : null}{children}</Button>;
}
