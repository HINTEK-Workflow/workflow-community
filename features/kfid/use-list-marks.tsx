"use client";

import { useState } from "react";
import type { ListMarks } from "@/components/list-marks";
import type { ConfirmOptions } from "@/features/kfid/confirm";
import { bulkOutcomeMessage, failureLines, type BulkDone, type BulkOutcome, type BulkWord } from "@/lib/kfid/bulk-selection";
import { announceRemoved } from "@/lib/workflow/shell-events";
import { announce } from "@/lib/workflow/toast";

/** Names in the question: the first ten, then how many more. */
export function markedNames(names: readonly string[]): string[] {
  const shown = names.slice(0, 10).map((name) => name.trim() || "(utan namn)");
  return names.length > shown.length ? [...shown, `och ${names.length - shown.length} till`] : shown;
}

/**
 * Markera flera (0.99.27): what is marked in a list and what the list's own buttons do with it. Only rows that are in the list now are
 * ever acted on: a row that a new filter, search or removal took away is no longer marked. Every removal asks first (`question`; what
 * takes nothing away – Kopiera, Godkänn – may leave it out and says what it did with `done`),
 * goes record by record through the same call as a single one (`work`, removeEach) and says what did not go through; those stay marked.
 */
export function useListMarks<T>({ items, idOf, nameOf, can = () => true }: {
  items: readonly T[];
  idOf: (item: T) => string;
  nameOf: (item: T) => string;
  /** Whether the person may do something with the row; without it the row has no box. */
  can?: (item: T) => boolean;
}) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // A marked row that left the list loses its mark for good: taken to the papperskorg, it must not stand marked when it is seen there.
  if (items.length && chosen.length) {
    const here = new Set(items.map(idOf));
    if (chosen.some((id) => !here.has(id))) setChosen(chosen.filter((id) => here.has(id)));
  }
  const rows = items.filter(can);
  const marked = rows.filter((item) => chosen.includes(idOf(item)));
  const marks: ListMarks = { ids: rows.map(idOf), selected: marked.map(idOf), onChange: setChosen };
  const run = async ({ confirm, question, work, noun, gender, word = "remove", done, after }: {
    confirm: (next: ConfirmOptions) => Promise<boolean>;
    question?: ConfirmOptions;
    work: (ids: string[]) => Promise<BulkOutcome>;
    noun: [string, string];
    gender?: "en" | "ett";
    word?: BulkWord;
    /** An action that is no removal: its own words ("kopierad", "kopierade"). The rows stay in the list and lose their mark. */
    done?: BulkDone;
    /** Takes the removed rows away and reads the list again. */
    after?: (removed: string[]) => unknown;
  }): Promise<boolean> => {
    const targets = marked;
    if (!targets.length || busy || (question && !(await confirm(question)))) return false;
    setBusy(true);
    let outcome: BulkOutcome;
    try {
      outcome = await work(targets.map(idOf));
      const failed = outcome.failed.map((failure) => failure.id);
      const removed = targets.map(idOf).filter((id) => !failed.includes(id));
      setChosen(failed);
      if (!done) announceRemoved(removed);
      await after?.(removed);
    } catch (cause) { announce((cause as Error).message, true); return false; }
    finally { setBusy(false); }
    const message = bulkOutcomeMessage(done ?? word, outcome, noun, gender);
    // A single one says its reason in the toast; of several, each that did not go through is listed with its own reason.
    if (outcome.failed.length && targets.length > 1) {
      const title = bulkOutcomeMessage(done ?? word, { ok: outcome.ok, failed: outcome.failed.map((failure) => ({ ...failure, reason: "" })) }, noun, gender).text;
      const names = new Map(targets.map((item) => [idOf(item), nameOf(item)]));
      await confirm({ title, message: outcome.failed.length === 1 ? "Den här är kvar och fortfarande markerad." : "De här är kvar och fortfarande markerade.",
        list: failureLines(outcome, (id) => names.get(id) ?? ""), confirmLabel: "Stäng", notice: true });
    } else announce(message.text, message.error);
    return outcome.ok > 0;
  };
  return { marks, marked, busy, run };
}
