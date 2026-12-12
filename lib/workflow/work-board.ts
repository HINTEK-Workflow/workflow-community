import { workStateOf } from "./work-list";

/**
 * Tavla (beslut 2026-12-11): the work orders of the list as a column per status. A card stands where the list's status says
 * – the same rule as the row's pill (features/workflow/work-list-items.ts): Färdigställd, Utgått, Behöver åtgärdas, Pausad,
 * Pågår (started, or with work done in it) and Planerad.
 *
 * Moving a card is never a status of its own: it does what the work order's own page does for that status
 * (lib/workflow/task-status-rule.ts, 2026-10-08), so every rule and permission check is the server's own.
 *  - to Pågår: the time starts (the timer's START – module Tid, level, risk step and the round's safety check apply);
 *  - to Pausad: the time stops (the timer's PAUSE) – only from Pågår, since Pausad follows the time;
 *  - to Planerad or Behöver åtgärdas: the order is saved with that status, as the Status list on its page does;
 *  - from Färdigställd: Återöppna, which always lands in Behöver åtgärdas;
 *  - to Färdigställd or Utgått, and out of Utgått: the order is opened, because completion (checks, signature, time) and
 *    Utgår (a required reason) have their own steps there.
 */
export const WORK_BOARD_COLUMNS = ["PLANNED", "IN_PROGRESS", "PAUSED", "NEEDS_ACTION", "COMPLETED", "CANCELLED"] as const;
export type WorkBoardColumn = (typeof WORK_BOARD_COLUMNS)[number];
export const WORK_BOARD_LABEL: Record<WorkBoardColumn, string> = { PLANNED: "Planerad", IN_PROGRESS: "Pågår", PAUSED: "Pausad", NEEDS_ACTION: "Behöver åtgärdas", COMPLETED: "Färdigställd", CANCELLED: "Utgått" };

/** The column a job stands in: the list's own status rule. */
export function boardColumnOf(task: { status: string; progress?: number | null }): WorkBoardColumn {
  const state = workStateOf(task);
  if (state === "done") return "COMPLETED";
  if (state === "cancelled") return "CANCELLED";
  if (task.status === "NEEDS_ACTION") return "NEEDS_ACTION";
  if (task.status === "PAUSED") return "PAUSED";
  return state === "active" ? "IN_PROGRESS" : "PLANNED";
}

/** The columns the board draws: Utgått only when the list holds such orders (the filters Utgått and Alla). */
export function shownBoardColumns(columns: readonly WorkBoardColumn[]): WorkBoardColumn[] {
  return WORK_BOARD_COLUMNS.filter((column) => column !== "CANCELLED" || columns.includes("CANCELLED"));
}

export type BoardMove =
  | { kind: "timer"; command: "START" | "PAUSE" }
  | { kind: "status"; status: "PLANNED" | "NEEDS_ACTION" }
  | { kind: "reopen" }
  /** Done on the order's own page; `text` says why. */
  | { kind: "open"; text: string }
  /** Not a move; `text` says why (empty: the card already stands there). */
  | { kind: "none"; text: string };

/** What moving a card from its column to another does. `status` is the order's stored status (Pågår may be Planerad with work done). */
export function boardMove(from: WorkBoardColumn, to: WorkBoardColumn, status: string): BoardMove {
  if (from === to) return { kind: "none", text: "" };
  if (to === "COMPLETED") return { kind: "open", text: "Färdigställ arbetsordern på dess egen sida. Där görs kontrollerna och signeringen." };
  if (to === "CANCELLED") return { kind: "open", text: "Låt arbetsordern utgå på dess egen sida. Där anges orsaken." };
  if (from === "CANCELLED") return { kind: "open", text: "Återuppta arbetsordern på dess egen sida." };
  if (from === "COMPLETED") return to === "NEEDS_ACTION" ? { kind: "reopen" } : { kind: "none", text: "En färdigställd arbetsorder återöppnas till Behöver åtgärdas." };
  if (to === "IN_PROGRESS") return { kind: "timer", command: "START" };
  if (to === "PAUSED") return status === "IN_PROGRESS" ? { kind: "timer", command: "PAUSE" } : { kind: "none", text: "Pausad följer tiden: en arbetsorder pausas när tiden på den stoppas." };
  return { kind: "status", status: to };
}

/** The columns a card may be moved to from the menu, each with what the move does – the same rule as a drop. */
export function boardMoveChoices(from: WorkBoardColumn, status: string): { column: WorkBoardColumn; label: string; move: BoardMove }[] {
  return WORK_BOARD_COLUMNS.filter((column) => column !== from).map((column) => ({ column, move: boardMove(from, column, status) }))
    .filter((choice) => choice.move.kind !== "none")
    .map((choice) => ({ ...choice, label: choice.move.kind === "timer" ? (choice.move.command === "START" ? "Pågår – starta tid" : "Pausad – stoppa tid")
      : choice.move.kind === "reopen" ? "Behöver åtgärdas – återöppna"
      : choice.move.kind === "open" ? `${WORK_BOARD_LABEL[choice.column]} – öppnar arbetsordern`
      : WORK_BOARD_LABEL[choice.column] }));
}
