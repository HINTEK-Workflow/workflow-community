"use client";

import type { ReactNode } from "react";
import { ListSplit } from "@/components/list-split";
import { workOrderIdOf } from "@/lib/workflow/work-split";
import type { WorkBoardControl } from "./work-board";
import type { WorkListItem } from "./work-list";
import { WorkOrderPane } from "./work-order-pane";

const isWorkOrder = (href: string) => workOrderIdOf(href) !== null;

/** Arbetsordern bredvid listan (beslut 2026-12-11): the shared frame (components/list-split.tsx) with the order's own pane. */
export function WorkOrderSplit({ enabled, personId, items, control, refreshKey, children }: {
  enabled: boolean;
  personId: string;
  items: readonly WorkListItem[] | null;
  control?: WorkBoardControl;
  /** Changes when an order's status was changed, so the pane reads its order again. */
  refreshKey: number;
  children: ReactNode;
}) {
  return <ListSplit list="work_orders" enabled={enabled} personId={personId} accepts={isWorkOrder} testId="work-order-split"
    pane={({ href, focusKey, onClose }) => <WorkOrderPane id={workOrderIdOf(href)!} href={href} item={items?.find((candidate) => candidate.href === href) ?? null} control={control} refreshKey={refreshKey} focusKey={focusKey} onClose={onClose} />}>
    {children}
  </ListSplit>;
}
