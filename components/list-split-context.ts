"use client";

import { createContext, useContext } from "react";
import type { WorkSplitRows } from "@/lib/workflow/work-split";

export { rowClasses, splitRowsFor, type WorkSplitRows } from "@/lib/workflow/work-split";

/**
 * What a list drawn with a preview beside it tells its rows and cards (beslut 2026-12-11, components/list-split.tsx):
 * the address of the thing shown in the pane, so its row is marked, and the layout the rows take in the list's column.
 * Outside such a list: nothing open, the window's own layout.
 */
export type ListSplitState = { openHref: string | null; rows: WorkSplitRows };
const ListSplitContext = createContext<ListSplitState>({ openHref: null, rows: "wide" });
export const ListSplitProvider = ListSplitContext.Provider;
export const useListSplit = () => useContext(ListSplitContext);
