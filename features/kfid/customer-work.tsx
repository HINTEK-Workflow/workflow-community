"use client";

import { useCallback, useState } from "react";
import dynamic from "next/dynamic";
import { useEntryState } from "@/components/history-nav";
import { useListPrefs } from "@/components/list-filter-bar";
import { ListSplit } from "@/components/list-split";
import { useSearchText } from "@/components/use-search-text";
import { taskKindLabel, taskListItem, taskWorkState, type TaskListSource } from "@/features/workflow/work-list-items";
import { customerListItem, WorkList } from "@/features/workflow/work-list";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { useWorkOrderMoves } from "@/features/workflow/work-board";
import { swedishDayKey } from "@/lib/swedish-time";
import { fromCustomerHref } from "@/lib/workflow/customer-tabs";
import { WORK_ITEM_FILTERS, workItemKindMatches, type WorkItemFilter } from "@/lib/workflow/work-items";
import { listWork, WORK_FILTER_LABEL, WORK_LIST_PAGE_SIZE, WORK_LIST_SORTS, workStateMatches } from "@/lib/workflow/work-list";
import { api } from "./api";
import { Empty } from "./ui";
import { keepLoadedPages, useWorkspaceData } from "./use-workspace-data";

// The pane's code comes when a job is shown beside the list.
const JobPane = dynamic(() => import("@/features/workflow/job-pane").then((module) => module.JobPane), { loading: () => null });

/** The kinds of the filter Typ, "" = every kind; `kind=` in an address (the register's counts) starts with one chosen. */
export const CUSTOMER_WORK_KINDS = ["WORK_ORDER", "RISK_ASSESSMENT", "FORM"] as const;
export type CustomerWorkKind = (typeof CUSTOMER_WORK_KINDS)[number] | "";
export const customerWorkKind = (raw: string | null): CustomerWorkKind => CUSTOMER_WORK_KINDS.find((kind) => kind === raw) ?? "";
const KIND_LABEL: Record<(typeof CUSTOMER_WORK_KINDS)[number], string> = { WORK_ORDER: "Arbetsordrar", RISK_ASSESSMENT: "Riskbedömningar", FORM: "Formulär" };
/** What is only one customer's: everything the person may read, so there is no Mina | Alla. */
const SCOPES = ["all"] as const;

type Page<T> = { items: T[]; total: number; page: number; counts: Record<string, number> | null };
/**
 * A list of the customer's page read one page at a time, as the menu's own lists: the first page through the workspace's memory
 * (a tab opened again shows its rows at once), and Visa fler adds the next. `path` is null in Local, which reads its open file.
 */
export function useCustomerPages<T extends { id: string }>(path: string | null, read: (path: string) => Promise<Page<T>>) {
  const first = path === null ? null : `${path}&page=1`;
  const { data, fetching, error, mutate, reload } = useWorkspaceData<Page<T>>(first, () => read(first!), { keepPrevious: true, merge: keepLoadedPages });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const more = async () => {
    if (!data || path === null) return;
    setBusy(true);
    try {
      const next = await read(`${path}&page=${data.page + 1}`);
      mutate((before) => before ? { ...next, items: [...before.items, ...next.items.filter((item) => !before.items.some((seen) => seen.id === item.id))] } : next);
      setFailed("");
    } catch (issue) { setFailed((issue as Error).message); } finally { setBusy(false); }
  };
  return { data: data ?? null, busy: fetching || busy, error: error || failed, more: () => void more(), reload };
}

/**
 * Kundens uppgifter (2026-12-21: "sortering, sökfält, list- och kortvy på listor som kan växa"): the shared work list with
 * the customer's work orders, risk assessments and forms – the server's /api/work-items for one customer, with the same rights as
 * Uppgifter, and the same preview beside it. An opened job leads back here (`href` adds the customer), not through its project.
 */
export function CustomerWorkList({ customerId, personId, own, kind: startKind, local, away = false, onChanged }: { customerId: string; personId: string; /** The company's own places. */ own: boolean; kind: CustomerWorkKind;
  /** Local: the open file's jobs at the customer. */ local?: readonly TaskListSource[];
  /** Another part of the page is open. */ away?: boolean;
  /** A work order's status was changed in the preview: the page reads its own cards again. */ onChanged?: () => void }) {
  const native = useNativeMode();
  const prefs = useListPrefs("customer_tasks", personId, { sorts: WORK_LIST_SORTS });
  const [filter, setFilter] = useEntryState<WorkItemFilter>("customer.tasks.filter", "all");
  const [kind, setKind] = useEntryState<CustomerWorkKind>("customer.tasks.kind", startKind);
  const [query, setQuery] = useEntryState("customer.tasks.q", "");
  const search = useSearchText(query);
  const [localPages, setLocalPages] = useState(1);
  const choice = new URLSearchParams({ scope: "all", customerId, filter, sort: prefs.sort, limit: String(WORK_LIST_PAGE_SIZE), ...(kind ? { kind } : {}), ...(search ? { q: search } : {}) }).toString();
  const [seen, setSeen] = useState(choice);
  if (seen !== choice) { setSeen(choice); setLocalPages(1); }
  const remote = useCustomerPages<TaskListSource>(local ? null : `/api/work-items?${choice}`, (path) => api<Page<TaskListSource>>(path));
  const { reload } = remote;
  const [changes, setChanges] = useState(0);
  const moves = useWorkOrderMoves({ onChanged: useCallback(() => { setChanges((value) => value + 1); void reload(); onChanged?.(); }, [reload, onChanged]) });
  const shown = local ? listWork(local.filter((task) => workItemKindMatches(task.kind, kind || undefined)).map((task) => ({
    ...task, date: task.dueDate ?? "", state: taskWorkState(task), mine: true,
    search: [task.title, task.projectName ?? "", task.placeName ?? "", task.responsibleName ?? task.assignedToName ?? "", taskKindLabel(task.kind), task.workOrderTitle ?? ""],
  })), { filters: WORK_ITEM_FILTERS, matches: workStateMatches, filter, scope: "all", sort: prefs.sort, q: search, page: 1, limit: WORK_LIST_PAGE_SIZE * localPages }) : remote.data;
  const today = swedishDayKey(new Date());
  const items = shown ? shown.items.map((task) => { const item = customerListItem(taskListItem(task, today)); return own ? item : { ...item, href: fromCustomerHref(item.href, customerId) }; }) : null;
  return <>{moves.element}<ListSplit list="tasks" enabled={!local && !native} listAway={away} personId={personId}
    pane={(open) => <JobPane open={open} item={items?.find((row) => row.href === open.href) ?? null} control={moves.control} refreshKey={changes} />}><WorkList embedded list="tasks" testId="customer-task" title="Uppgifter" description=""
    scopes={SCOPES} scope="all" onScope={() => undefined}
    filterLabel="Filtrera uppgifter" filter={filter} onFilter={setFilter}
    filters={WORK_ITEM_FILTERS.map((value) => ({ value, label: WORK_FILTER_LABEL[value], count: shown?.counts ? shown.counts[value] ?? 0 : null }))}
    query={query} onQuery={(value) => { setQuery(value); if (value.trim() && filter !== "all") setFilter("all"); }}
    searchLabel="Sök bland uppgifter" searchPlaceholder="Sök uppgift, projekt eller ansvarig"
    extraFilters={[{ key: "kind", label: "Typ", testId: "customer-task-kind", className: "sm:w-48 sm:flex-none", value: kind,
      options: [{ value: "", label: "Alla typer" }, ...CUSTOMER_WORK_KINDS.map((value) => ({ value, label: KIND_LABEL[value] }))], onChange: (value) => setKind(customerWorkKind(value)) }]}
    sort={prefs.sort} onSort={prefs.setSort} view={prefs.view} onView={prefs.setView}
    items={items} total={shown?.total ?? 0} busy={remote.busy} error={remote.error}
    onMore={() => { if (local) setLocalPages((value) => value + 1); else remote.more(); }}
    isEmpty={Boolean(items && !items.length && filter === "all" && !kind && !search)}
    empty={<div className="rounded-xl border bg-card"><Empty title="Inga uppgifter" description={own ? "Det finns inga uppgifter på företagets platser ännu." : "Kunden har inga uppgifter ännu."} /></div>} /></ListSplit></>;
}
