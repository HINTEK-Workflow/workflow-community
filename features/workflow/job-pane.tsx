"use client";

import type { ListSplitPane } from "@/components/list-split";
import { workOrderIdOf } from "@/lib/workflow/work-split";
import type { WorkBoardControl } from "./work-board";
import { TaskPane } from "./work-item-pane";
import type { WorkListItem } from "./work-list";
import { WorkOrderPane } from "./work-order-pane";

/** A job of any kind beside a list with all of them (Uppgifter and the customer's page): a work order has its own pane, the others the shared one. */
export function JobPane({ open, item, control, refreshKey }: { open: ListSplitPane; item: WorkListItem | null; control?: WorkBoardControl; refreshKey: number }) {
  const orderId = workOrderIdOf(open.href);
  return orderId ? <WorkOrderPane id={orderId} href={open.href} item={item} control={control} refreshKey={refreshKey} focusKey={open.focusKey} onClose={open.onClose} /> : <TaskPane open={open} item={item} />;
}
