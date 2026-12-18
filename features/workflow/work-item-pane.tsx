"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { ListSplitPane } from "@/components/list-split";
import { ListPreviewPane, PreviewText } from "@/components/list-preview-pane";
import { Badge } from "@/components/ui/badge";
import { api } from "@/features/kfid/api";
import { cn } from "@/lib/utils";
import { indicatorBadge, indicatorText } from "./indicator-tone";
import type { WorkListItem } from "./work-list";
import type { WorkflowTaskRecord } from "./workflow-task-editor";

/**
 * A row of the shared work list – a task or a project – beside its list (2026-12-13): the row's own facts with room for all of
 * them, and what the caller adds. Arbetsordrar has its own pane with the order's parts (work-order-pane.tsx).
 */
export function WorkItemPane({ open, item, fallback, loading, error, description, children }: {
  open: ListSplitPane;
  /** The list's row; null when the list does not hold it (another filter after a reload). */
  item: WorkListItem | null;
  /** The kind and the title without the row. */
  fallback: { kind: string; title?: string };
  loading?: string;
  error?: string;
  description?: string | null;
  children?: ReactNode;
}) {
  return <ListPreviewPane kind={item?.kindLabel || fallback.kind} title={item?.title ?? fallback.title ?? fallback.kind} {...open} error={error} loading={loading} testId="work-item-pane"
    badges={item ? <><Badge variant="outline" className={cn("shrink-0", indicatorBadge(item.status.tone))}>{item.status.label}</Badge>
      {item.progress.note ? <span className="text-xs">{item.progress.note}</span> : null}</> : null}
    facts={item ? [
      { label: "Kund", value: item.customer || "–" }, { label: "Plats", value: item.place || "–" }, { label: "Ansvarig", value: item.responsible || "Inte tilldelad" },
      { label: item.date?.label ?? "Klart senast", value: <span className={cn(item.date?.tone === "danger" && indicatorText("danger"))}>{item.date?.value ?? "–"}</span> },
      { label: "Klart", value: `${item.progress.percent} %` }, item.context ? { label: "Hör till", value: item.context } : null,
    ] : undefined}>
    <PreviewText>{description}</PreviewText>
    {children}
  </ListPreviewPane>;
}

/** An uppgift: its row, and its description read from the task's own address. */
export function TaskPane({ open, item }: { open: ListSplitPane; item: WorkListItem | null }) {
  const id = new URL(open.href, "http://local").searchParams.get("taskId") ?? "";
  const [state, setState] = useState<{ id: string; record: WorkflowTaskRecord | null; error: string }>({ id: "", record: null, error: "" });
  useEffect(() => {
    const controller = new AbortController();
    api<{ tasks: WorkflowTaskRecord[] }>(`/api/workflow-tasks?id=${encodeURIComponent(id)}`, { signal: controller.signal })
      .then((result) => { const record = result.tasks.find((task) => task.id === id) ?? null; setState({ id, record, error: record ? "" : "Uppgiften hittades inte." }); })
      .catch((issue) => { if (!controller.signal.aborted) setState({ id, record: null, error: (issue as Error).message }); });
    return () => controller.abort();
  }, [id]);
  const current = state.id === id ? state : { record: null, error: "" };
  return <WorkItemPane open={open} item={item} fallback={{ kind: "Uppgift", title: current.record?.title }} error={current.error} loading={current.record ? undefined : "Hämtar uppgiften…"} description={current.record?.description} />;
}
