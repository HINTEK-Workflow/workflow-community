import assert from "node:assert/strict";
import test from "node:test";
import { boardColumnOf, boardMove, boardMoveChoices, shownBoardColumns, WORK_BOARD_COLUMNS } from "../lib/workflow/work-board";
import { isOverviewView, parseWorkListPrefs, WORK_LIST_PAGE_SIZE, WORK_LIST_VIEWS, WORK_ORDER_VIEWS, WORK_OVERVIEW_PAGE_SIZE, WORK_PHONE_VIEW_LABEL, WORK_PHONE_VIEWS, workListPageSize, workListViews } from "../lib/workflow/work-list";
import { rowClasses, splitRowsFor, WORK_SPLIT_MIN_WIDTH, workOrderIdOf, workSplitPaneWidth } from "../lib/workflow/work-split";
import { taskListItem } from "../features/workflow/work-list-items";
import { timelinePeriod } from "../features/workflow/work-timeline";

test("Arbetsordrar offers Tavla and Tidslinje beside Rader and Kort; the other lists keep Rader | Kort", () => {
  assert.deepEqual([...workListViews("work_orders")], ["rows", "cards", "board", "timeline"]);
  assert.deepEqual([...workListViews("tasks")], [...WORK_LIST_VIEWS]);
  assert.deepEqual([...workListViews("projects")], ["rows", "cards"]);
  // The remembered view is kept only for a list that offers it.
  const stored = JSON.stringify({ view: "board", sort: "due" });
  assert.deepEqual(parseWorkListPrefs(stored), { sort: "due" });
  assert.deepEqual(parseWorkListPrefs(stored, workListViews("tasks")), { sort: "due" });
  assert.deepEqual(parseWorkListPrefs(stored, WORK_ORDER_VIEWS), { view: "board", sort: "due" });
  assert.deepEqual(parseWorkListPrefs(JSON.stringify({ view: "timeline" }), workListViews("work_orders")), { view: "timeline" });
  // Tavla and Tidslinje read more orders at a time, within what /api/work-items gives in one page.
  assert.equal(isOverviewView("board") && isOverviewView("timeline") && !isOverviewView("rows") && !isOverviewView("cards"), true);
  assert.equal(workListPageSize("rows"), WORK_LIST_PAGE_SIZE);
  assert.equal(workListPageSize("board"), WORK_OVERVIEW_PAGE_SIZE);
  assert.equal(WORK_OVERVIEW_PAGE_SIZE <= 48, true);
});

test("Tavla: a card stands in the column of the list's own status", () => {
  assert.equal(boardColumnOf({ status: "PLANNED", progress: 0 }), "PLANNED");
  // Planerad with work done in it reads Pågår in the list, so it stands under Pågår.
  assert.equal(boardColumnOf({ status: "PLANNED", progress: 40 }), "IN_PROGRESS");
  assert.equal(boardColumnOf({ status: "IN_PROGRESS" }), "IN_PROGRESS");
  assert.equal(boardColumnOf({ status: "PAUSED", progress: 10 }), "PAUSED");
  assert.equal(boardColumnOf({ status: "NEEDS_ACTION" }), "NEEDS_ACTION");
  assert.equal(boardColumnOf({ status: "COMPLETED" }), "COMPLETED");
  assert.equal(boardColumnOf({ status: "CANCELLED" }), "CANCELLED");
  // The row and the card agree: the same job gives the row's pill and the board's column.
  for (const [status, progress, label] of [["PLANNED", 0, "Planerad"], ["PLANNED", 30, "Pågår"], ["PAUSED", 0, "Pausad"], ["NEEDS_ACTION", 0, "Behöver åtgärdas"], ["COMPLETED", 100, "Färdigställd"], ["CANCELLED", 0, "Utgått"]] as const) {
    const item = taskListItem({ id: "1", kind: "WORK_ORDER", title: "Byte", status, progress, updatedAt: "", dueDate: "2026-12-20", plannedStartDate: "2026-12-14" }, "2026-12-11");
    assert.equal(item.status.label, label);
    assert.equal(item.column, boardColumnOf({ status, progress }));
    assert.deepEqual([item.id, item.rawStatus, item.start, item.due], ["1", status, "2026-12-14", "2026-12-20"]);
  }
  // Utgått is drawn only when the list holds such orders.
  assert.deepEqual(shownBoardColumns(["PLANNED"]), ["PLANNED", "IN_PROGRESS", "PAUSED", "NEEDS_ACTION", "COMPLETED"]);
  assert.deepEqual(shownBoardColumns(["CANCELLED"]), [...WORK_BOARD_COLUMNS]);
});

test("Tavla: a move is the order's own action for that status, never a status of its own", () => {
  // Pågår and Pausad follow the time.
  assert.deepEqual(boardMove("PLANNED", "IN_PROGRESS", "PLANNED"), { kind: "timer", command: "START" });
  assert.deepEqual(boardMove("PAUSED", "IN_PROGRESS", "PAUSED"), { kind: "timer", command: "START" });
  assert.deepEqual(boardMove("IN_PROGRESS", "PAUSED", "IN_PROGRESS"), { kind: "timer", command: "PAUSE" });
  // A job that never started – or stands under Pågår only because work is done in it – is not paused from the board.
  assert.equal(boardMove("PLANNED", "PAUSED", "PLANNED").kind, "none");
  assert.equal(boardMove("IN_PROGRESS", "PAUSED", "PLANNED").kind, "none");
  assert.equal(boardMove("NEEDS_ACTION", "PAUSED", "NEEDS_ACTION").kind, "none");
  // Planerad and Behöver åtgärdas are the manual statuses of the Status list.
  assert.deepEqual(boardMove("IN_PROGRESS", "PLANNED", "IN_PROGRESS"), { kind: "status", status: "PLANNED" });
  assert.deepEqual(boardMove("PLANNED", "NEEDS_ACTION", "PLANNED"), { kind: "status", status: "NEEDS_ACTION" });
  assert.deepEqual(boardMove("PAUSED", "NEEDS_ACTION", "PAUSED"), { kind: "status", status: "NEEDS_ACTION" });
  // Färdigställd and Utgått are reached on the order's own page; a färdigställd order is only reopened.
  for (const from of ["PLANNED", "IN_PROGRESS", "PAUSED", "NEEDS_ACTION"] as const) {
    assert.equal(boardMove(from, "COMPLETED", from).kind, "open");
    assert.equal(boardMove(from, "CANCELLED", from).kind, "open");
  }
  assert.deepEqual(boardMove("COMPLETED", "NEEDS_ACTION", "COMPLETED"), { kind: "reopen" });
  assert.equal(boardMove("COMPLETED", "PLANNED", "COMPLETED").kind, "none");
  assert.equal(boardMove("COMPLETED", "IN_PROGRESS", "COMPLETED").kind, "none");
  assert.equal(boardMove("CANCELLED", "PLANNED", "CANCELLED").kind, "open");
  assert.deepEqual(boardMove("PLANNED", "PLANNED", "PLANNED"), { kind: "none", text: "" });
  // The menu offers exactly the moves a drop would make, each said as what it does.
  assert.deepEqual(boardMoveChoices("PLANNED", "PLANNED").map((choice) => [choice.column, choice.label]), [
    ["IN_PROGRESS", "Pågår – starta tid"], ["NEEDS_ACTION", "Behöver åtgärdas"], ["COMPLETED", "Färdigställd – öppnar arbetsordern"], ["CANCELLED", "Utgått – öppnar arbetsordern"]]);
  assert.deepEqual(boardMoveChoices("IN_PROGRESS", "IN_PROGRESS").map((choice) => choice.column), ["PLANNED", "PAUSED", "NEEDS_ACTION", "COMPLETED", "CANCELLED"]);
  assert.deepEqual(boardMoveChoices("COMPLETED", "COMPLETED").map((choice) => [choice.column, choice.label]), [["NEEDS_ACTION", "Behöver åtgärdas – återöppna"], ["CANCELLED", "Utgått – öppnar arbetsordern"]]);
});

test("Tidslinje: a bar runs from Start to Klart senast, one day when only one is set, none without dates", () => {
  assert.deepEqual(timelinePeriod({ start: "2026-12-01", due: "2026-12-15" }), { start: "2026-12-01", end: "2026-12-15" });
  assert.deepEqual(timelinePeriod({ start: "", due: "2026-12-15" }), { start: "2026-12-15", end: "2026-12-15" });
  assert.deepEqual(timelinePeriod({ start: "2026-12-01", due: "" }), { start: "2026-12-01", end: "2026-12-01" });
  // Klart senast before Start: the start day alone, never a bar backwards.
  assert.deepEqual(timelinePeriod({ start: "2026-12-10", due: "2026-12-01" }), { start: "2026-12-10", end: "2026-12-10" });
  assert.equal(timelinePeriod({ start: "", due: "" }), null);
  assert.equal(timelinePeriod({}), null);
});

test("the order beside the list: which addresses open in the pane, the pane's width and the rows' layout beside it", () => {
  // Only a saved work order of the list opens in the pane; a new order, another kind of job and other pages follow their link.
  assert.equal(workOrderIdOf("/?view=workflow_task&taskId=a1&taskType=WORK_ORDER"), "a1");
  assert.equal(workOrderIdOf("/?view=workflow_task&taskType=WORK_ORDER"), null);
  assert.equal(workOrderIdOf("/?view=workflow_task&taskId=a1&taskType=RISK_ASSESSMENT"), null);
  assert.equal(workOrderIdOf("/?view=projects&projectId=p1"), null);
  assert.equal(workOrderIdOf("https://example.com/?view=workflow_task&taskId=a1&taskType=WORK_ORDER"), null);
  assert.equal(workOrderIdOf(null), null);
  // The pane takes 36 % of the room, never under 24 rem or over 36 rem; the list keeps the rest.
  assert.equal(workSplitPaneWidth(WORK_SPLIT_MIN_WIDTH), 384);
  assert.equal(workSplitPaneWidth(1200), 432);
  assert.equal(workSplitPaneWidth(2400), 576);
  assert.equal(WORK_SPLIT_MIN_WIDTH - workSplitPaneWidth(WORK_SPLIT_MIN_WIDTH) >= 480, true);
  // The rows follow the list column's width, not the window's.
  assert.equal(splitRowsFor(1200), "wide");
  assert.equal(splitRowsFor(800), "medium");
  assert.equal(splitRowsFor(500), "narrow");
  const classes = "grid gap-2 md:grid-cols-[1fr_8rem] xl:grid-cols-[1fr_8rem_8rem] hidden xl:block md:hidden";
  assert.equal(rowClasses(classes, "wide"), classes);
  assert.equal(rowClasses(classes, "medium"), "grid gap-2 md:grid-cols-[1fr_8rem] hidden md:hidden");
  assert.equal(rowClasses(classes, "narrow"), "grid gap-2 hidden");
});

test("the app look offers Lista, Tavla and Tidslinje for work orders, Lista first", () => {
  assert.deepEqual([...WORK_PHONE_VIEWS], ["rows", "board", "timeline"]);
  assert.deepEqual(WORK_PHONE_VIEWS.map((view) => WORK_PHONE_VIEW_LABEL[view]), ["Lista", "Tavla", "Tidslinje"]);
  assert.equal(workListPageSize("board"), WORK_OVERVIEW_PAGE_SIZE);
});

test("an order with work done on it stands under Pågår whatever status is saved, as in the list", () => {
  assert.equal(boardColumnOf({ status: "PLANNED", progress: 40 }), "IN_PROGRESS");
  assert.equal(boardColumnOf({ status: "PLANNED", progress: 0 }), "PLANNED");
  assert.equal(boardColumnOf({ status: "NEEDS_ACTION", progress: 40 }), "NEEDS_ACTION");
});
