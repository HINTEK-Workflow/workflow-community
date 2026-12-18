"use client";

import { useState } from "react";
import { PanelLeftClose, PanelLeftOpen, type LucideIcon } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { useFoldMemory } from "@/features/workflow/use-fold-memory";
import { cn } from "@/lib/utils";

/**
 * Fäll ihop trädet i sidled (2026-12-05: "Jag vill även kunna minimera trädet i sidled"): the tree column beside a page's
 * content (`.place-explorer`, two columns from 44 rem) folds to a narrow rail, so the content gets the whole width; the same button
 * opens it again. The choice is remembered on this device for the signed-in person (the fold memory, lib/workflow/fold-memory.ts:
 * localStorage behind try/catch). Below 44 rem the explorer is one column (and the phone has the tree as its own screen), so the
 * fold changes nothing there: the rail is only drawn in the two-column layout.
 *
 * Use: `const fold = useSideTreeFold("maintenance.tree")`, `fold.gridClass` on `.place-explorer`, `<SideTreeFoldButton {...fold} />`
 * in the tree panel's `actions`, and `fold.collapsed ? <SideTreeRail … /> : <Panel …>` in `.place-explorer-tree`.
 */
export function useSideTreeFold(foldKey: string) {
  const memory = useFoldMemory(`side.${foldKey}`);
  const [now, setNow] = useState<boolean | null>(null);
  const collapsed = now ?? memory.remembered ?? false;
  const [controls] = useState(() => `side-tree-${foldKey.replace(/[^a-z0-9-]/gi, "-")}`);
  const setCollapsed = (next: boolean) => { setNow(next); memory.remember(next); };
  return {
    collapsed,
    /** The id of the tree's own box (its panel), for aria-controls. */
    controls,
    onToggle: () => setCollapsed(!collapsed),
    /**
     * True once the person has folded or opened it here: the button that takes the other's place gets the focus, so the keyboard
     * stays on it (never on the page's first draw, where a remembered fold must not move the focus).
     */
    focus: now !== null,
    /**
     * The explorer's columns when folded: a 3.25 rem rail and the content. In the same container query as the two columns
     * (`.place-explorer-wrap` is the container); `!` because the explorer's own columns are set in app/globals.css.
     */
    gridClass: collapsed ? "@[44rem]:grid-cols-[3.25rem_minmax(0,1fr)]!" : undefined,
  };
}

/** The button in the tree panel's header row: folds the tree to the side. */
export function SideTreeFoldButton({ collapsed, controls, onToggle, focus = false, className, labels, testId = "side-tree-fold" }: { collapsed: boolean; controls: string; onToggle: () => void; focus?: boolean; className?: string;
  /** The button's words where what folds is not a tree (the list of settings, beslut 2026-12-11). */
  labels?: { fold: string; unfold: string }; testId?: string }) {
  const label = collapsed ? labels?.unfold ?? "Fäll ut trädet" : labels?.fold ?? "Fäll ihop trädet åt sidan";
  // Only in the two-column layout: one column has no side to fold to.
  return <IconButton size="icon-sm" label={label} aria-expanded={!collapsed} aria-controls={controls} onClick={onToggle} autoFocus={focus} className={cn("hidden @[44rem]:inline-flex", className)} data-testid={testId}>
    {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
  </IconButton>;
}

/**
 * The folded tree: a narrow card-coloured rail with the button that opens it again and the panel's icon. With `rail` (
 * 2026-12-07: "ikonerna ska synas kvar i trädet") the tree's rows stay as their icons under it – a click opens one, a drag works as
 * in the whole tree – and scroll inside the rail; without it the title stands turned on its side, so one still sees what is folded
 * away. In one column (below 44 rem) the whole tree is shown as usual instead.
 */
export function SideTreeRail({ title, icon: Icon, controls, onToggle, focus = false, rail, children }: { title: string; icon: LucideIcon; controls: string; onToggle: () => void; focus?: boolean; rail?: React.ReactNode; children: React.ReactNode }) {
  return <>
    <div className="hidden @[44rem]:flex max-h-[calc(100dvh-var(--workspace-header-h,4rem)-2rem)] flex-col items-center gap-2 rounded-xl border bg-card py-2 text-muted-foreground" data-testid="side-tree-rail">
      <SideTreeFoldButton collapsed controls={controls} onToggle={onToggle} focus={focus} className="inline-flex" />
      <Icon className="size-4" aria-hidden="true" />
      {rail ? <nav aria-label={title} className="min-h-0 w-full flex-1 overflow-y-auto overscroll-contain border-t pt-2" data-testid="side-tree-rail-icons">{rail}</nav>
        : <span className="text-xs font-medium [writing-mode:vertical-rl]">{title}</span>}
    </div>
    {/* One column: the tree as usual (the fold is only for two columns). */}
    <div className="@[44rem]:hidden">{children}</div>
  </>;
}
