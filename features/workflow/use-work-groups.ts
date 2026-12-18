"use client";

import { useEffect, useState } from "react";
import { api } from "@/features/kfid/api";
import type { WorkGroupView } from "@/lib/workflow/work-groups";

/**
 * Grupper (2026-12-04): the company's groups for the pickers of Ansvarig, and the person's own groups (member and
 * Gruppansvarig) for "Jag tar den" and Dela ut. Read once per page from /api/work-groups; Local and the demo have none. A failed
 * read leaves the lists empty – the person picker still works.
 */
export type WorkGroupsState = { groups: WorkGroupView[]; mine: string[]; leads: string[]; admin: boolean };
const EMPTY: WorkGroupsState = { groups: [], mine: [], leads: [], admin: false };
let cached: Promise<WorkGroupsState> | null = null;
let cachedAt = 0;

export function useWorkGroups(enabled = true): WorkGroupsState {
  const [state, setState] = useState<WorkGroupsState>(EMPTY);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    // A page opened again within a minute uses the same answer; a group changed under Användare shows after that.
    if (!cached || Date.now() - cachedAt > 60_000) {
      cachedAt = Date.now();
      cached = api<{ groups: WorkGroupView[]; mine: string[]; leads: string[]; canEdit: boolean }>("/api/work-groups")
        .then((answer) => ({ groups: answer.groups ?? [], mine: answer.mine ?? [], leads: answer.leads ?? [], admin: Boolean(answer.canEdit) }))
        .catch(() => { cached = null; return EMPTY; });
    }
    void cached.then((value) => { if (alive) setState(value); });
    return () => { alive = false; };
  }, [enabled]);
  return enabled ? state : EMPTY;
}

/** After a group was changed under Användare: the next page reads them again. */
export function forgetWorkGroups() { cached = null; }
