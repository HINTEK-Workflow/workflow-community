"use client";

import { useState } from "react";
import { useEntryState } from "@/components/history-nav";
import { useListPrefs } from "@/components/list-filter-bar";
import { ListSplit } from "@/components/list-split";
import { useSearchText } from "@/components/use-search-text";
import { customerListItem, WorkList } from "@/features/workflow/work-list";
import { listWork, PROJECT_FILTER_LABEL, PROJECT_LIST_FILTERS, projectInListTab, WORK_LIST_PAGE_SIZE, WORK_LIST_SORTS, type ProjectListFilter } from "@/lib/workflow/work-list";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { fromCustomerHref } from "@/lib/workflow/customer-tabs";
import { api } from "./api";
import { useCustomerPages } from "./customer-work";
import { Empty } from "./ui";
import { ProjectPane, projectListItem, type WorkflowProject } from "./workflow-projects";

const SCOPES = ["all"] as const;
type ProjectPage = { projects: WorkflowProject[]; total?: number; page?: number; counts?: Record<string, number> | null };

/** One read for the list and the pane beside Översikt: they share the workspace's memory, so what is kept must have the same shape. */
export async function readCustomerProjects(path: string) {
  const page = await api<ProjectPage>(path);
  return { items: page.projects, total: page.total ?? page.projects.length, page: page.page ?? 1, counts: page.counts ?? null };
}

/**
 * Kundens projekt (2026-12-21): the shared list of Projekt for one customer – the same rows, cards, statuses and sort, read
 * from the same /api/projects with the same right, and the same preview beside it. Every project is shown from the start (Alla): the customer's page is where the
 * finished ones are looked up too. In a file of its own, loaded when the tab is opened (it brings the project page's code).
 */
export function CustomerProjects({ customerId, personId, local, away = false }: { customerId: string; personId: string; /** Local: the open file's projects for the customer. */ local?: readonly WorkflowProject[]; /** Another part of the page is open. */ away?: boolean }) {
  const native = useNativeMode();
  const prefs = useListPrefs("customer_projects", personId, { sorts: WORK_LIST_SORTS });
  const [filter, setFilter] = useEntryState<ProjectListFilter>("customer.projects.filter", "all");
  const [query, setQuery] = useEntryState("customer.projects.q", "");
  const search = useSearchText(query);
  const [localPages, setLocalPages] = useState(1);
  const choice = new URLSearchParams({ list: filter, customerId, scope: "all", sort: prefs.sort, ...(search ? { q: search } : {}) }).toString();
  const [seen, setSeen] = useState(choice);
  if (seen !== choice) { setSeen(choice); setLocalPages(1); }
  const remote = useCustomerPages<WorkflowProject>(local ? null : `/api/projects?${choice}`, readCustomerProjects);
  const localResult = local ? listWork(local.map((project) => ({ project, id: project.id, title: project.name, updatedAt: project.updatedAt, date: project.dueDate, mine: true, search: [project.name, project.description, project.responsibleName ?? ""] })),
    { filters: PROJECT_LIST_FILTERS, matches: (entry, value) => projectInListTab(entry.project, value), filter, scope: "all", sort: prefs.sort, q: search, page: 1, limit: WORK_LIST_PAGE_SIZE * localPages }) : null;
  const shown = localResult ? { ...localResult, items: localResult.items.map((entry) => entry.project) } : remote.data;
  const items = shown ? shown.items.map((project) => { const item = customerListItem(projectListItem(project)); return { ...item, href: fromCustomerHref(item.href, customerId) }; }) : null;
  return <ListSplit list="projects" enabled={!local && !native} listAway={away} personId={personId} pane={(open) => <ProjectPane open={open} projects={shown?.items ?? null} />}><WorkList embedded list="projects" testId="customer-project" title="Projekt" description=""
    scopes={SCOPES} scope="all" onScope={() => undefined}
    filterLabel="Visa projekt" filter={filter} onFilter={setFilter}
    filters={PROJECT_LIST_FILTERS.map((value) => ({ value, label: PROJECT_FILTER_LABEL[value], count: shown?.counts ? shown.counts[value] ?? 0 : null }))}
    query={query} onQuery={setQuery} searchLabel="Sök bland projekt" searchPlaceholder="Sök projekt eller ansvarig"
    sort={prefs.sort} onSort={prefs.setSort} view={prefs.view} onView={prefs.setView}
    items={items} total={shown?.total ?? 0} busy={remote.busy} error={remote.error}
    onMore={() => { if (local) setLocalPages((value) => value + 1); else remote.more(); }}
    isEmpty={Boolean(items && !items.length && filter === "all" && !search)}
    empty={<div className="rounded-xl border bg-card"><Empty title="Inga projekt" description="Kunden har inga projekt ännu." /></div>} /></ListSplit>;
}
