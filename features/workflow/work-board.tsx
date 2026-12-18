"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, type DragEvent, type ReactNode } from "react";
import { MapPin, UserRound } from "lucide-react";
import { EditorMoreMenu } from "@/components/editor-ribbon";
import { PriorityBadge } from "@/components/list-filter-bar";
import { useRunningTimers } from "@/components/workspace-actions";
import { api } from "@/features/kfid/api";
import { indicatorBar, indicatorText } from "@/features/workflow/indicator-tone";
import { announceTimerChange, stopMessage, useShortStopGuard, useStartTimerGuard } from "@/features/workflow/running-timer";
import { cn } from "@/lib/utils";
import type { StoppedTimer } from "@/lib/workflow/running-timer";
import { announce, notice } from "@/lib/workflow/toast";
import { boardColumnOf, boardMove, boardMoveChoices, shownBoardColumns, WORK_BOARD_LABEL, type WorkBoardColumn } from "@/lib/workflow/work-board";
import type { WorkListItem } from "./work-list";
import { useListSplit } from "@/components/list-split-context";

/** What the board needs of a card to move it. */
export type BoardCard = Pick<WorkListItem, "id" | "title" | "href" | "column" | "rawStatus"> & { progress?: { percent: number } };
export type WorkBoardControl = {
  /** Moves the card to the column: the order's own action for that status (lib/workflow/work-board.ts). */
  move: (card: BoardCard, to: WorkBoardColumn) => void;
  /** The id of the order a move is being saved for. */
  busyId: string | null;
};

/**
 * Moving a work order between statuses from the board or the pane beside the list (beslut 2026-12-11). Nothing here decides
 * what is allowed: each move is the request the order's own page sends – the timer's START and PAUSE (with the same questions
 * about time running elsewhere and a stop under a minute), a save with Planerad or Behöver åtgärdas of the order as it is
 * stored, or Återöppna – and the server answers with its own rules and permission checks, shown as they come. Färdigställd and
 * Utgått open the order, where those steps are made. Render `element` once; `onChanged` is told the order's new status.
 */
export function useWorkOrderMoves({ onChanged }: { onChanged: (id: string, status: string | null) => void }) {
  const router = useRouter();
  const source = useRunningTimers();
  const { allowStart, element: startGuard } = useStartTimerGuard();
  const { allowStop, element: stopGuard } = useShortStopGuard();
  const [busyId, setBusyId] = useState<string | null>(null);
  const move = useCallback(async (card: BoardCard, to: WorkBoardColumn) => {
    if (!card.id || !card.column || busyId) return;
    const id = card.id;
    const action = boardMove(card.column, to, card.rawStatus ?? "");
    if (action.kind === "none") { if (action.text) announce(action.text, true); return; }
    if (action.kind === "open") { announce(action.text); router.push(card.href); return; }
    const post = <T,>(body: unknown) => api<T>("/api/workflow-tasks", { method: "POST", body: JSON.stringify(body) });
    try {
      if (action.kind === "timer" && action.command === "START") {
        const choice = await allowStart({ taskId: id, title: card.title });
        if (!choice) return;
        setBusyId(id);
        const result = await post<{ stopped?: StoppedTimer[] }>({ action: "timer", id, command: "START", keepShort: choice.keepShort });
        announceTimerChange(result.stopped ?? []);
        announce(`Tiden går på ${card.title}.`);
        onChanged(id, "IN_PROGRESS");
      } else if (action.kind === "timer") {
        const running = source?.timers.find((timer) => timer.taskId === id) ?? null;
        const choice = running ? await allowStop(running.startedAt, source?.clockOffsetMs ?? 0) : { keepShort: false, short: false };
        if (!choice) return;
        setBusyId(id);
        if (running && source) { announceTimerChange(await source.pause(running, choice)); announce(stopMessage(choice)); }
        else { const result = await post<{ stopped?: StoppedTimer[] }>({ action: "timer", id, command: "PAUSE" }); announceTimerChange(result.stopped ?? []); notice("Arbetsordern är pausad"); }
        // A colleague's time may still run on the order, and then it stays under Pågår: the list is read again and says which.
        onChanged(id, null);
      } else if (action.kind === "reopen") {
        setBusyId(id);
        await post({ action: "reopen", id });
        notice("Arbetsordern är återöppnad");
        onChanged(id, "NEEDS_ACTION");
      } else {
        setBusyId(id);
        // The Status list of the order's page saves the whole order with the chosen status; the same save, of the order as stored.
        const stored = (await api<{ tasks: { id: string; status: string }[] }>(`/api/workflow-tasks?id=${encodeURIComponent(id)}`)).tasks.find((task) => task.id === id);
        if (!stored) throw new Error("Arbetsordern hittades inte.");
        await post({ action: "save", task: { ...stored, status: action.status } });
        // An order with work done on it counts as Pågår in the lists whatever its status says (workStateOf): say where it stands.
        const shown = boardColumnOf({ status: action.status, progress: card.progress?.percent });
        notice(shown === action.status ? `Status: ${WORK_BOARD_LABEL[action.status]}` : `Status: ${WORK_BOARD_LABEL[action.status]}. Arbetsordern står under ${WORK_BOARD_LABEL[shown]} eftersom arbete redan är gjort på den.`);
        onChanged(id, action.status);
      }
    } catch (issue) {
      announce((issue as Error).message, true, [{ label: "Öppna", run: () => router.push(card.href) }]);
    } finally {
      setBusyId(null);
    }
  }, [allowStart, allowStop, busyId, onChanged, router, source]);
  const control = useMemo<WorkBoardControl>(() => ({ move: (card, to) => { void move(card, to); }, busyId }), [move, busyId]);
  return { control, element: <>{startGuard}{stopGuard}</> as ReactNode };
}

/** The menu's choices for a card: every column it may go to, said as what the move does. */
export function boardMenuItems(card: BoardCard, control: WorkBoardControl) {
  if (!card.column) return [];
  return boardMoveChoices(card.column, card.rawStatus ?? "").map((choice) => ({ label: choice.label, testId: `board-move-${choice.column}`, disabled: control.busyId !== null, onSelect: () => control.move(card, choice.column) }));
}

const DRAG_TYPE = "application/x-hintek-work-order";

function BoardCardView({ item, control, onDragStart, onDragEnd }: { item: WorkListItem; control?: WorkBoardControl; onDragStart: (item: WorkListItem, event: DragEvent) => void; onDragEnd: () => void }) {
  const where = [item.customer, item.place].filter(Boolean).join(" · ");
  const percent = Math.max(0, Math.min(100, Math.round(item.progress.percent)));
  const busy = control?.busyId === item.id;
  const split = useListSplit();
  return <article data-work-key={item.key} data-testid="board-card" data-urgent={item.urgent || undefined} data-open-beside={split.openHref === item.href || undefined} aria-busy={busy || undefined}
    draggable={Boolean(control)} onDragStart={(event) => onDragStart(item, event)} onDragEnd={onDragEnd}
    className={cn("workflow-card tap-card group flex min-w-0 flex-col gap-2 p-3", control && "cursor-grab active:cursor-grabbing", busy && "opacity-60", item.urgent && "bg-[color-mix(in_srgb,var(--destructive)_6%,transparent)]")}>
    <div className="flex min-w-0 items-start gap-1.5">
      <h3 className="min-w-0 flex-1 text-sm font-semibold leading-snug"><Link href={item.href} draggable={false} title={item.title} className="stretched-link line-clamp-2 break-words group-hover:text-primary">{item.title}</Link></h3>
      {control ? <span className="tap-above -mr-1.5 -mt-1.5 shrink-0"><EditorMoreMenu label={`Flytta ${item.title}`} testId="board-card-menu" items={boardMenuItems(item, control)} /></span> : null}
    </div>
    {item.priority || item.date ? <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      {item.priority ? <PriorityBadge priority={item.priority} /> : null}
      {item.date ? <span className={cn("text-xs tabular-nums", item.date.tone ? `font-semibold ${indicatorText(item.date.tone)}` : "text-muted-foreground")}>{item.date.label} {item.date.value}</span> : null}
    </div> : null}
    <dl className="grid min-w-0 gap-1 text-xs text-muted-foreground">
      {where ? <div className="flex min-w-0 items-start gap-1.5"><dt className="sr-only">Kund och plats</dt><MapPin className="mt-px size-3.5 shrink-0" aria-hidden="true" /><dd className="line-clamp-2 min-w-0 break-words" title={where}>{where}</dd></div> : null}
      <div className="flex min-w-0 items-center gap-1.5"><dt className="sr-only">Ansvarig</dt><UserRound className="size-3.5 shrink-0" aria-hidden="true" /><dd className="truncate" title={item.responsible || undefined}>{item.responsible || "Inte tilldelad"}</dd></div>
    </dl>
    {percent > 0 && percent < 100 ? <div className="h-1 overflow-hidden rounded-full bg-muted" title={`${percent} % klart`}><div className={cn("h-full rounded-full", indicatorBar(item.progress.tone))} style={{ width: `${percent}%` }} /></div> : null}
  </article>;
}

/**
 * Tavla (beslut 2026-12-11): the list's work orders in a column per status – the same items, filters, search and order as
 * the list. A card is moved by dragging it to another column or, without a mouse, from its ⋯ menu ("Flytta …") with the
 * keyboard or a finger; both do the same (useWorkOrderMoves). A click opens the order. Without `control` (the open file in
 * Local) the board is read only. A phone shows one column at a time, chosen in a list with the columns' counts.
 */
export function WorkBoard({ items, control, testId, busy }: { items: readonly WorkListItem[]; control?: WorkBoardControl; testId: string; busy: boolean }) {
  const columns = useMemo(() => shownBoardColumns(items.flatMap((item) => item.column ? [item.column] : [])), [items]);
  const byColumn = useMemo(() => new Map(columns.map((column) => [column, items.filter((item) => item.column === column)])), [columns, items]);
  // The phone's column: the first with cards until the person chooses.
  const [chosen, setChosen] = useState<WorkBoardColumn | null>(null);
  const shown = chosen && columns.includes(chosen) ? chosen : columns.find((column) => byColumn.get(column)?.length) ?? columns[0];
  const [dragged, setDragged] = useState<WorkListItem | null>(null);
  const [over, setOver] = useState<WorkBoardColumn | null>(null);
  const start = (item: WorkListItem, event: DragEvent) => {
    if (!control) { event.preventDefault(); return; }
    event.dataTransfer.setData(DRAG_TYPE, item.id ?? "");
    event.dataTransfer.setData("text/plain", item.title);
    event.dataTransfer.effectAllowed = "move";
    setDragged(item);
  };
  const end = () => { setDragged(null); setOver(null); };
  const drop = (column: WorkBoardColumn, event: DragEvent) => {
    event.preventDefault();
    const item = dragged;
    end();
    if (item && control && item.column !== column) control.move(item, column);
  };
  return <div aria-busy={busy} data-testid={`${testId}-board`} data-list-body="">
    {/* The phone's one column at a time; from 640 px every column stands beside the others. */}
    <div className="mb-3 sm:hidden">
      <select aria-label="Kolumn" className="form-select w-full" data-testid={`${testId}-board-column`} value={shown} onChange={(event) => setChosen(event.target.value as WorkBoardColumn)}>
        {columns.map((column) => <option key={column} value={column}>{WORK_BOARD_LABEL[column]} ({byColumn.get(column)?.length ?? 0})</option>)}
      </select>
    </div>
    <div className="work-scroll-line grid gap-3 sm:grid-flow-col sm:auto-cols-[minmax(13.5rem,1fr)] sm:overflow-x-auto sm:pb-2">
      {columns.map((column) => {
        const cards = byColumn.get(column) ?? [];
        const target = Boolean(dragged) && dragged?.column !== column;
        return <section key={column} aria-label={`${WORK_BOARD_LABEL[column]}, ${cards.length} st`} data-testid="board-column" data-column={column} data-over={over === column || undefined}
          // Both dragenter and dragover accept the card: a card let go right after it came in over a new part of the column is still dropped.
          onDragEnter={control ? (event) => { if (dragged) event.preventDefault(); } : undefined}
          onDragOver={control ? (event) => { if (!dragged) return; event.preventDefault(); event.dataTransfer.dropEffect = target ? "move" : "none"; if (over !== column) setOver(column); } : undefined}
          onDragLeave={control ? (event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver((current) => current === column ? null : current); } : undefined}
          onDrop={control ? (event) => drop(column, event) : undefined}
          className={cn("flex min-w-0 flex-col rounded-xl border bg-muted/40 transition-colors", column !== shown && "max-sm:hidden", over === column && target && "border-primary bg-primary/5")}>
          <header className="flex items-center justify-between gap-2 px-3 pb-1.5 pt-2.5 max-sm:hidden">
            <h2 className="truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground">{WORK_BOARD_LABEL[column]}</h2>
            <span className="rounded-full bg-background px-2 py-0.5 text-xs font-semibold tabular-nums text-muted-foreground" data-testid="board-column-count">{cards.length}</span>
          </header>
          <div className="flex min-h-16 flex-1 flex-col gap-2 p-2 sm:pt-1">
            {cards.map((item) => <BoardCardView key={item.key} item={item} control={control} onDragStart={start} onDragEnd={end} />)}
            {!cards.length ? <p className="px-1 py-3 text-center text-xs text-muted-foreground">Inga arbetsordrar</p> : null}
          </div>
        </section>;
      })}
    </div>
  </div>;
}
