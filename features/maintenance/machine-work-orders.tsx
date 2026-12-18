"use client";

import { useState } from "react";
import { api } from "@/features/kfid/api";
import { Empty, RowsSkeleton, ShowMore } from "@/features/kfid/ui";
import { WorkOrderRows } from "@/features/workflow/work-list";
import { taskListItem } from "@/features/workflow/work-list-items";
import { swedishDayKey } from "@/lib/swedish-time";
import { keepLoadedPages } from "@/features/kfid/use-workspace-data";
import { useViewRead } from "@/features/kfid/use-held-view";
import { workOrdersAddress, workOrdersRead, type WorkOrderPage } from "./maintenance-reads";
import { TabTop } from "./part-tab";

/** `null` while the first page is read; `denied` when the person may not read work orders (then the tab is not shown). */
export type MachineWorkOrdersState = { denied: boolean; page: WorkOrderPage | null; error: string; busy: boolean; more: () => void };

/**
 * Maskinens arbetsordrar (beslut 2026-12-11, "allt om en maskin på ett ställe"): the work orders on the machine or a part under
 * it, or holding a maintenance item on one – read from the work order list's own address (/api/work-items, `machine`), so the
 * company, the module and the read permission are checked as on Arbetsordrar, and a person sees here exactly the work orders the
 * list would show them. Read once when the machine is opened, so the tab can say how many there are.
 */
export function useMachineWorkOrders(partId: string): MachineWorkOrdersState {
  // Read again, the list keeps the pages Visa fler added.
  const read = useViewRead(workOrdersRead(partId), { merge: (fresh, shown) => fresh.page && shown.page ? { denied: false, page: keepLoadedPages(fresh.page, shown.page) } : fresh });
  const page = read.data?.page ?? null;
  const denied = read.data?.denied ?? false;
  const [moreError, setMoreError] = useState("");
  const [busy, setBusy] = useState(false);
  const more = () => {
    if (!page || busy) return;
    setBusy(true);
    void api<WorkOrderPage>(workOrdersAddress(partId, page.page + 1), { cache: "no-store" }, { change: false })
      .then((next) => {
        read.mutate((before) => ({ denied: false, page: before?.page ? { ...next, items: [...before.page.items, ...next.items.filter((item) => !before.page!.items.some((seen) => seen.id === item.id))] } : next }));
        setMoreError("");
      }, (cause: Error) => setMoreError(cause.message))
      .finally(() => setBusy(false));
  };
  return { denied, page, error: moreError || read.error, busy, more };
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
