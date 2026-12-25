"use client";

import { useState, type ReactNode } from "react";
import { Panel } from "@/features/kfid/ui";
import { useFoldMemory } from "@/features/workflow/use-fold-memory";
import { foldIsShut } from "@/lib/workflow/fold-memory";

/**
 * A part of a publication's editor that folds to a short summary (Inlägg, 2026-12-03; Filmer the same since 2026-12-20:
 * "nu är det mycket scrollande"): the shared card, its fold remembered per person on this device (the fold memory, under `fold`);
 * folded, the card's description is the summary, so a folded part is one line. The post editor's parts and the film editor's parts
 * are this one component. Open, what the part is for stands behind the (i) beside its title (2026-12-24).
 */
export function EditorSection({ fold, title, help, summary, startFolded, children, testId }: {
  /** The fold memory's key ("post-text", "video-file"). */
  fold: string;
  title: string; help: string; summary: string; startFolded: boolean; children: ReactNode; testId?: string;
}) {
  const memory = useFoldMemory(fold);
  const [now, setNow] = useState<boolean | null>(null);
  const collapsed = foldIsShut({ now, remembered: memory.remembered, start: startFolded });
  return <Panel title={title} description={collapsed ? summary : undefined} info={collapsed ? undefined : help} collapsible collapsed={collapsed} onCollapsedChange={(next) => { setNow(next); memory.remember(next); }}>
    <div className="space-y-3" data-testid={testId}>{children}</div>
  </Panel>;
}

/** The first line of a text, cut at `max` characters: a folded part's summary. */
export const firstLine = (text: string, max = 80) => { const line = text.trim().split("\n").find((part) => part.trim())?.trim() ?? ""; return line.length > max ? `${line.slice(0, max - 1)}…` : line; };
