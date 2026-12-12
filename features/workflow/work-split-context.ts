"use client";

import { createContext, useContext } from "react";
import type { WorkSplitRows } from "@/lib/workflow/work-split";

export { rowClasses, splitRowsFor, type WorkSplitRows } from "@/lib/workflow/work-split";

/**
 * What a list drawn with an order beside it tells its rows and cards (beslut 2026-12-11, features/workflow/work-order-split.tsx):
 * the address of the order shown in the pane, so its row is marked, and the layout the rows take in the list's column.
 * Outside such a list: nothing open, the window's own layout.
 */
export type WorkSplitState = { openHref: string | null; rows: WorkSplitRows };
const WorkSplitContext = createContext<WorkSplitState>({ openHref: null, rows: "wide" });
export const WorkSplitProvider = WorkSplitContext.Provider;
export const useWorkSplit = () => useContext(WorkSplitContext);
