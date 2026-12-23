"use client";

import type { ListSplitPane } from "@/components/list-split";
import { QuotePreview } from "@/features/previews/register-previews";
import { JobPane } from "@/features/workflow/job-pane";
import type { WorkBoardControl } from "@/features/workflow/work-board";
import { taskListItem, type TaskListSource } from "@/features/workflow/work-list-items";
import { swedishDayKey } from "@/lib/swedish-time";
import { api } from "./api";
import { readCustomerProjects } from "./customer-projects";
import { useCustomerPages } from "./customer-work";
import { useWorkspaceData } from "./use-workspace-data";
import { ProjectPane, type WorkflowProject } from "./workflow-projects";

type Read = { open: ListSplitPane; customerId: string };
type Jobs = { control: WorkBoardControl; refreshKey: number };

/**
 * What was pressed on the customer's Översikt, beside it (2026-12-21): the same pane as beside the tab's own list, for a job, a
 * project or a quote. The rows come from the same lists, newest first, where the cards' few are the first ones.
 */
export function CustomerLatestPane({ open, customerId, ...jobs }: Read & Jobs) {
  const view = new URL(open.href, "http://local").searchParams.get("view");
  return view === "quote" ? <QuotePreview open={open} /> : view === "project" ? <LatestProject open={open} customerId={customerId} /> : <LatestJob open={open} customerId={customerId} {...jobs} />;
}

function LatestJob({ open, customerId, control, refreshKey }: Read & Jobs) {
  const path = `/api/work-items?${new URLSearchParams({ scope: "all", customerId, filter: "all", sort: "updated", limit: "20", page: "1" })}`;
  const { data } = useWorkspaceData<{ items: TaskListSource[] }>(path, (signal) => api(path, { signal }), { keepPrevious: true });
  const id = new URL(open.href, "http://local").searchParams.get("taskId");
  const task = data?.items.find((entry) => entry.id === id);
  return <JobPane open={open} item={task ? { ...taskListItem(task, swedishDayKey(new Date())), href: open.href } : null} control={control} refreshKey={refreshKey} />;
}

function LatestProject({ open, customerId }: Read) {
  const path = `/api/projects?${new URLSearchParams({ list: "all", customerId, scope: "all", sort: "updated" })}`;
  const { data, error } = useCustomerPages<WorkflowProject>(path, readCustomerProjects);
  return <ProjectPane open={open} projects={data?.items ?? null} error={error} />;
}
