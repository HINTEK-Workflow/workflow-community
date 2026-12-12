"use client";

import { useCallback, useState } from "react";
import { api } from "@/features/kfid/api";
import { Empty, RowsSkeleton, ShowMore } from "@/features/kfid/ui";
import { WorkOrderRows } from "@/features/workflow/work-list";
import { taskListItem, type TaskListSource } from "@/features/workflow/work-list-items";
import { swedishDayKey } from "@/lib/swedish-time";
import { useLoadEffect } from "@/lib/use-load-effect";
import { TabTop } from "./part-tab";

const PAGE_SIZE = 12;
type Page = { items: TaskListSource[]; total: number; page: number; pages: number };
/** `null` while the first page is read; `denied` when the person may not read work orders (then the tab is not shown). */
export type MachineWorkOrdersState = { denied: boolean; page: Page | null; error: string; busy: boolean; more: () => void };

/**
 * Maskinens arbetsordrar (beslut 2026-12-11, "allt om en maskin på ett ställe"): the work orders on the machine or a part under
 * it, or holding a maintenance item on one – read from the work order list's own address (/api/work-items, `machine`), so the
 * company, the module and the read permission are checked as on Arbetsordrar, and a person sees here exactly the work orders the
 * list would show them. Read once when the machine is opened, so the tab can say how many there are.
 */
export function useMachineWorkOrders(partId: string): MachineWorkOrdersState {
  const [page, setPage] = useState<Page | null>(null);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const address = useCallback((number: number) => `/api/work-items?${new URLSearchParams({ kind: "WORK_ORDER", scope: "all", filter: "all", sort: "updated", machine: partId, page: String(number), limit: String(PAGE_SIZE) })}`, [partId]);
  const load = useCallback(async () => {
    try { setPage(await api<Page>(address(1))); setError(""); setDenied(false); }
    catch (cause) { if ((cause as { status?: number }).status === 403) setDenied(true); else setError((cause as Error).message); }
  }, [address]);
  useLoadEffect(load);
  const more = () => {
    if (!page || busy) return;
    setBusy(true);
    void api<Page>(address(page.page + 1))
      .then((next) => { setPage((before) => before ? { ...next, items: [...before.items, ...next.items.filter((item) => !before.items.some((seen) => seen.id === item.id))] } : next); setError(""); }, (cause: Error) => setError(cause.message))
      .finally(() => setBusy(false));
  };
  return { denied, page, error, busy, more };
}

/** The tab Arbetsordrar on a machine: the work order list's own rows; a row opens the work order as in Arbetsordrar. */
export function MachineWorkOrders({ name, state }: { name: string; state: MachineWorkOrdersState }) {
  const { page, error, busy, more } = state;
  if (error && !page) return <p role="alert" className="notice text-destructive">{error}</p>;
  if (!page) return <RowsSkeleton rows={4} label="Hämtar arbetsordrarna…" />;
  if (!page.items.length) return <div data-testid="maintenance-work-orders-empty"><Empty title="Inga arbetsordrar än" description={`Arbetsordrar på ${name} och delarna under den hamnar här.`} /></div>;
  const today = swedishDayKey(new Date());
  return <div className="space-y-3" data-testid="maintenance-work-orders">
    <TabTop help="Arbetsordrarna på maskinen och delarna under den, senast ändrade först. En rad öppnar arbetsordern." />
    {error ? <p role="alert" className="notice text-destructive">{error}</p> : null}
    <WorkOrderRows label={`Arbetsordrar på ${name}`} items={page.items.map((task) => taskListItem(task, today))} busy={busy} testId="maintenance-work-orders" />
    <ShowMore shown={page.items.length} total={page.total} busy={busy} onMore={more} testId="maintenance-work-orders-more" />
  </div>;
}
