"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PriorityBadge } from "@/components/list-filter-bar";
import { ListPreviewPane, PreviewRows, PreviewText, type PreviewFact } from "@/components/list-preview-pane";
import { api } from "@/features/kfid/api";
import { PanelAreaProvider } from "@/features/kfid/ui";
import { customerTitle } from "@/lib/kfid/customer-name";
import { cn } from "@/lib/utils";
import { formatTimerDuration } from "@/lib/workflow/running-timer";
import { boardColumnOf, boardMoveChoices, WORK_BOARD_LABEL, type WorkBoardColumn } from "@/lib/workflow/work-board";
import { swedishDayKey } from "@/lib/swedish-time";
import { isTaskCancelled } from "@/lib/workflow/task-cancel";
import { CommentThread } from "./comment-thread";
import { indicatorBadge, indicatorText } from "./indicator-tone";
import { LinkedTasksPanel } from "./linked-tasks-panel";
import type { WorkBoardControl } from "./work-board";
import type { WorkListItem } from "./work-list";
import { listDate, taskListItem, type TaskListSource } from "./work-list-items";
import { WorkOrderArticlesPanel } from "./work-order-articles";
import type { WorkflowTaskRecord } from "./workflow-task-editor";

// The risk step's rules are the order page's own code and are read when an order is opened beside the list (tests/mobile-load.test.ts).
const WorkOrderSteps = dynamic(() => import("./work-order-steps").then((module) => module.WorkOrderSteps), { loading: () => null });

type OrderRecord = WorkflowTaskRecord & { project?: { id: string; name: string } | null; customer?: Parameters<typeof customerTitle>[0] };

/** The order as the list's row shows it (status pill, priority, Klart senast in red when förfallen) – one rule for the row and the pane. */
function rowOf(record: OrderRecord, today: string): WorkListItem {
  const details = record.data.kind === "WORK_ORDER" ? record.data.details as { waitingOn?: string } : null;
  const source: TaskListSource = { id: record.id, kind: record.kind, title: record.title, status: record.status, updatedAt: record.updatedAt ?? "", progress: record.progress, dueDate: record.dueDate,
    plannedStartDate: record.plannedStartDate ?? "", roundScheduleId: record.roundScheduleId ?? null, maintenance: details?.waitingOn ? { waitingOn: details.waitingOn } : null };
  return taskListItem(source, today);
}

/**
 * The work order beside the list (beslut 2026-12-11): what it is, where it stands and what belongs to it – status, the facts,
 * the description, the time, its tasks, the materials and the comments – read from the same address as the order's own page
 * (/api/workflow-tasks?id=), so what the person may see is the server's decision. Changing the status is the board's move
 * (useWorkOrderMoves): the order's own action for that status. Everything else is done on the order's page, one press away
 * (Öppna). The tasks, the store's articles and the comments are the page's own parts, drawn here as they are there.
 */
export function WorkOrderPane({ id, href, item, control, refreshKey, focusKey, onClose }: {
  id: string;
  /** The order's own page. */
  href: string;
  /** The list's row for the order, when the list holds it: shown at once, and it knows the place and the priority. */
  item: WorkListItem | null;
  control?: WorkBoardControl;
  /** Read again when this changes (a status change made from the board or here). */
  refreshKey: number;
  /** Changes when the order was opened with the keyboard: the pane's heading takes the focus (a mouse press leaves it in the list). */
  focusKey: number;
  onClose: () => void;
}) {
  const [state, setState] = useState<{ id: string; record: OrderRecord | null; error: string }>({ id: "", record: null, error: "" });
  useEffect(() => {
    const controller = new AbortController();
    api<{ tasks: OrderRecord[] }>(`/api/workflow-tasks?id=${encodeURIComponent(id)}`, { signal: controller.signal })
      .then((result) => { const record = result.tasks.find((task) => task.id === id) ?? null; setState({ id, record, error: record ? "" : "Arbetsordern hittades inte." }); })
      .catch((issue) => { if (!controller.signal.aborted) setState({ id, record: null, error: (issue as Error).message }); });
    return () => controller.abort();
  }, [id, refreshKey]);
  const record = state.id === id ? state.record : null;
  const error = state.id === id ? state.error : "";
  const today = swedishDayKey(new Date());
  // The read order when it has come (it is the newest), else the list's row.
  const row = record ? rowOf(record, today) : item;
  const title = record?.title ?? item?.title ?? "Arbetsorder";
  const column: WorkBoardColumn | null = record ? boardColumnOf(record) : item?.column ?? null;
  const rawStatus = record?.status ?? item?.rawStatus ?? "";
  const choices = column ? boardMoveChoices(column, rawStatus) : [];
  const busy = control?.busyId === id;
  const facts: PreviewFact[] = [
    { label: "Kund", value: (record ? customerTitle(record.customer ?? null) : "") || item?.customer || "–" },
    { label: "Plats", value: item?.place || "–" },
    { label: "Projekt", value: record?.project?.name || "–" },
    { label: "Ansvarig", value: record?.assignedToName || item?.responsible || "Inte tilldelad" },
    { label: "Start", value: (record?.plannedStartDate ?? item?.start) ? listDate((record?.plannedStartDate ?? item?.start)!) : "–" },
    { label: "Klart senast", value: <span className={cn(row?.date?.tone === "danger" && indicatorText("danger"))}>{row?.date?.value ?? "–"}</span> },
  ];
  const materials = record?.data.kind === "WORK_ORDER" ? record.data.details.materials.filter((material) => material.name.trim()) : [];
  return <ListPreviewPane kind="Arbetsorder" title={title} href={href} focusKey={focusKey} onClose={onClose} testId="work-order-pane" data={{ "data-order-id": id }} error={error}
    badges={row ? <>
      <Badge variant="outline" className={cn("shrink-0", indicatorBadge(row.status.tone))} data-testid="work-order-pane-status">{row.status.label}</Badge>
      {(item?.priority ?? row.priority) ? <PriorityBadge priority={item?.priority ?? row.priority} /> : null}
      {row.date?.tone === "danger" ? <span className={cn("text-xs font-semibold", indicatorText("danger"))}>Förfallen</span> : null}
    </> : null}
    controls={control && column && choices.length ? <label className="grid gap-1 text-sm font-medium">Status
      <select className="form-select" value={column} disabled={busy} data-testid="work-order-pane-move"
        onChange={(event) => control.move({ id, title, href, column, rawStatus, progress: row?.progress }, event.target.value as WorkBoardColumn)}>
        <option value={column}>{WORK_BOARD_LABEL[column]}</option>
        {choices.map((choice) => <option key={choice.column} value={choice.column}>{choice.label}</option>)}
      </select>
    </label> : null}
    // The row's place is kept while the order is read, so nothing under it moves.
    steps={isTaskCancelled(rawStatus) ? null : <div className="flow-steps-pane" data-testid="work-order-pane-steps">{record ? <WorkOrderSteps record={record} href={href} /> : null}</div>}
    facts={facts} loading={record ? undefined : "Hämtar arbetsordern…"}>
        <PreviewText>{record?.description}</PreviewText>
        {record ? <>
          <p className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2.5 text-sm" data-testid="work-order-pane-time">
            <Clock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1">Rapporterad tid</span>
            {record.timerRunning ? <span className={cn("text-xs font-semibold", indicatorText("warning"))}>Tiden går</span> : null}
            <span className="font-semibold tabular-nums">{formatTimerDuration(record.totalDurationSec ?? 0)}</span>
          </p>
          <PreviewRows title="Material och utlägg" testId="work-order-pane-materials" rows={materials.map((material) => ({ id: material.id, name: material.name, value: [material.quantity, material.unit].filter(Boolean).join(" ") }))} />
          <PanelAreaProvider area="work-order">
            <div className="work-split-pane-panels grid gap-4">
              <LinkedTasksPanel canCreate={false} refreshKey={record.version} workOrder={{ id: record.id, title: record.title, status: record.status, projectId: record.projectId, customerId: record.customerId, facilityId: record.facilityId ?? null,
                roundScheduleId: record.roundScheduleId || null, roundOccurrence: record.roundOccurrence ?? null, plannedStartDate: record.plannedStartDate, dueDate: record.dueDate }} />
              <WorkOrderArticlesPanel workOrderId={record.id} refreshKey={record.version} />
              <CommentThread parentType="WORK_ORDER" parentId={record.id} />
            </div>
          </PanelAreaProvider>
        </> : null}
  </ListPreviewPane>;
}
