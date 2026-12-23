"use client";

import { useEffect } from "react";
import { ListPreviewPane, PreviewText } from "@/components/list-preview-pane";
import type { ListSplitPane } from "@/components/list-split";
import { NewsPreview } from "@/features/news/news-page";
import { QuotePreview, usePreview } from "@/features/previews/register-previews";
import { formatSwedish } from "@/lib/swedish-time";
import { JOB_STATUS_LABELS } from "@/lib/workflow/job-state";
import { noticeSubject } from "@/lib/workflow/notification-list";
import type { TaskNotification } from "@/lib/workflow/task-notifications";
import { WorkOrderPane } from "./work-order-pane";

/**
 * Förhandsvisning i Notiser (2026-12-21; components/list-split.tsx): what the notice is about, beside the list. A work order, a
 * quote and a post are drawn by their own list's pane, which reads the same address as their own page: the server decides what the
 * person may read and marks the notice read there, exactly as when the page is opened. Every other notice is its own words with Öppna
 * and is marked with the envelope, as before (ärende #47): looking at it here marks nothing.
 */
export function NoticePreview({ open, item, label, dateLabel, waiting, onShown }: {
  open: ListSplitPane;
  /** The list's row; null when no list holds it any longer. */
  item: TaskNotification | null;
  /** What the notice is called on its card, and what its date means. */
  label: string; dateLabel: string;
  /** The list is still being read. */
  waiting: boolean;
  /** The row keeps its place in the list while it has been shown here, also when it became read. */
  onShown: (item: TaskNotification) => void;
}) {
  useEffect(() => { if (item) onShown(item); }, [item, onShown]);
  const shared = { focusKey: open.focusKey, onClose: open.onClose } as const;
  if (!item) return <ListPreviewPane kind="Notis" title="Notis" {...shared} testId="notice-pane" loading={waiting ? "Hämtar notisen…" : undefined} error={waiting ? undefined : "Notisen finns inte i listan längre."} />;
  const subject = noticeSubject(item.href);
  const page = { ...open, href: item.href };
  if (subject?.type === "work-order") return <WorkOrderPane id={subject.id} href={item.href} item={null} refreshKey={0} {...shared} />;
  if (subject?.type === "quote") return <QuotePreview open={page} known={{ title: item.title }} />;
  if (subject?.type === "news") return <NewsPreview open={page} known={null} />;
  return <NoticeText page={page} item={item} label={label} dateLabel={dateLabel} taskId={subject?.type === "task" ? subject.id : ""} />;
}

type Task = { id: string; description?: string; status?: string; assignedToName?: string | null };
function NoticeText({ page, item, label, dateLabel, taskId }: { page: ListSplitPane; item: TaskNotification; label: string; dateLabel: string; taskId: string }) {
  return <ListPreviewPane kind={label} title={item.title} {...page} testId="notice-pane" data={{ "data-notice-id": item.id }} facts={[
    item.dueDate ? { label: dateLabel, value: item.dueDate } : null,
    item.assignedBy ? { label: "Från", value: item.assignedBy } : null,
    item.assignedAt ? { label: "När", value: formatSwedish(item.assignedAt, { dateStyle: "medium", timeStyle: "short" }) } : null,
  ]}>
    <PreviewText>{item.detail}</PreviewText>
    {taskId ? <TaskText id={taskId} /> : null}
  </ListPreviewPane>;
}
/** A form's or a risk assessment's own facts, read as its page reads them. */
function TaskText({ id }: { id: string }) {
  const { data, error } = usePreview<{ tasks: Task[] }>(`/api/workflow-tasks?id=${encodeURIComponent(id)}`);
  const task = data?.tasks.find((candidate) => candidate.id === id);
  if (error) return <p role="alert" className="notice text-destructive">{error}</p>;
  if (!task) return data ? null : <p role="status" className="text-sm text-muted-foreground">Hämtar uppgiften…</p>;
  return <div className="grid gap-4 border-t pt-4" data-testid="notice-pane-task">
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
      <div className="min-w-0"><dt className="text-xs text-muted-foreground">Status</dt><dd className="break-words font-medium">{JOB_STATUS_LABELS[task.status ?? ""] ?? "–"}</dd></div>
      <div className="min-w-0"><dt className="text-xs text-muted-foreground">Ansvarig</dt><dd className="break-words font-medium">{task.assignedToName || "Inte tilldelad"}</dd></div>
    </dl>
    <PreviewText>{task.description}</PreviewText>
  </div>;
}
