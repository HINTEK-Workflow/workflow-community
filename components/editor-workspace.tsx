"use client";

import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ContextMenu } from "radix-ui";
import type { LucideIcon } from "lucide-react";
import { useScrollLock } from "@/components/scroll-lock";
import { cn } from "@/lib/utils";

/**
 * Ritläget – an editor's workspace, in the page or filling a window of its own (2026-12-10: "för mycket kort i kort – separera kort och verktygsfält", "sidan
 * får aldrig flytta sig när jag klickar"; a justified variant, docs/ui-system.md section 13). For an editor whose sheet is a drawing
 * surface that wants all the room there is (Bildkartans ritverktyg):
 *
 *   the bar           – EditorBar variant="workspace": its own strip along the top edge, always at the same place and height
 *   the surface       – its own area, as large as the window allows; the editor draws in it and decides what the wheel does
 *   the side column   – cards of their own beside the surface (the chosen thing's settings, lists); each scrolls inside itself
 *   the status row    – a strip along the bottom edge for what changes all the time (measures, zoom), so nothing above it moves
 *
 * Nothing is nested: the bar and the status row are strips, the surface and each side card are single frames on the page's
 * background. The page under the workspace is held still (the shared lock, components/scroll-lock.ts) and keeps its place, so
 * closing the workspace leaves the person exactly where they were. Drawn through a portal on the body, because a page column that is
 * a size container would otherwise be the box a fixed layer is laid in. Dialogs, menus and toasts lie above it as usual (z-40).
 *
 * Below 1024 px the side cards stand in a row under the surface with four tenths of the height; the same layout is used when the
 * workspace is alone in a window of its own. The side cards share the column in fixed parts (WORKSPACE_CARD with a flex share), so a
 * card whose content grows scrolls inside itself and never pushes its neighbour.
 */
export function EditorWorkspace({ label, bar, side, status, children, testId, className, placement = "window", host }: {
  /** The workspace's name for screen readers ("Bildkartans ritläge"). */
  label: string;
  bar: ReactNode;
  side?: ReactNode;
  status?: ReactNode;
  /** The surface's content; it is laid in a box that fills the room (position: relative, overflow hidden). */
  children: ReactNode;
  testId?: string;
  className?: string;
  /**
   * Two steps (2026-12-11: "först kunna rita som det var innan, sedan lossa i ett eget fönster"):
   * `page` – the workspace stands in the page, in `host` (an element of the page's own column, outside the card the editor was
   * opened from, so nothing is a card in a card): the bar as its own row, the surface as its own card, the side cards beside it and
   * the status row under – the app's menu and the page round it stay, and the page scrolls as usual. Its height is fixed by the
   * window, never by its content, so nothing moves when something is chosen.
   * `window` (the default) – the workspace fills the window: for the drawing surface alone in a window of its own.
   */
  placement?: "window" | "page";
  /** Where the `page` workspace is drawn; nothing is drawn until the element is there. */
  host?: HTMLElement | null;
}) {
  const root = useRef<HTMLDivElement>(null);
  const inPage = placement === "page";
  // Only the workspace that covers the window holds the page still; in the page it is the page that scrolls.
  useScrollLock(!inPage);
  // The keys of the editor work at once, and Tab starts inside the workspace – without the browser scrolling anything to get there.
  useEffect(() => { root.current?.focus({ preventScroll: true }); }, []);
  if (typeof document === "undefined") return null;
  if (inPage) return host ? createPortal(<div ref={root} role="region" aria-label={label} tabIndex={-1} data-editor-workspace="page" data-testid={testId}
    className={cn("@container flex min-w-0 flex-col gap-3 text-foreground outline-none", className)}>
    {bar}
    {/* As high as the window has room for under the bar, and no higher than suits the column's width – the same height whatever is chosen. */}
    <div className="flex h-[clamp(34rem,calc(100dvh-19rem),60rem)] min-h-0 flex-col gap-3 @[46rem]:h-[clamp(26rem,min(calc(100dvh-19rem),calc((100cqw-19rem)*0.72)),60rem)] @[46rem]:flex-row">
      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-xl border bg-card" data-editor-surface>{children}</div>
      {side ? <div className="flex h-[38%] min-h-0 shrink-0 gap-3 @[46rem]:h-auto @[46rem]:w-72 @[46rem]:flex-col" data-editor-side>{side}</div> : null}
    </div>
    {status ? <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border bg-card px-3 py-1 text-xs text-muted-foreground" data-editor-status>{status}</div> : null}
  </div>, host) : null;
  return createPortal(<div ref={root} role="region" aria-label={label} tabIndex={-1} data-editor-workspace="window" data-testid={testId}
    className={cn("fixed inset-0 z-40 flex flex-col bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-foreground outline-none", className)}>
    {bar}
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 lg:flex-row">
      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-xl border bg-card" data-editor-surface>{children}</div>
      {side ? <div className="flex min-h-0 shrink-0 gap-3 max-lg:h-[40%] lg:w-80 lg:flex-col" data-editor-side>{side}</div> : null}
    </div>
    {status ? <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t bg-card px-3 py-1 text-xs text-muted-foreground" data-editor-status>{status}</div> : null}
  </div>, document.body);
}

/** A card of the workspace's side column: one frame, a title band as every card's, and a body that scrolls inside the card. */
export const WORKSPACE_CARD = "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-card";
export const WORKSPACE_CARD_BODY = "min-h-0 flex-1 overflow-y-auto overscroll-contain";

export type EditorContextItem = {
  key: string;
  label: string;
  icon?: LucideIcon;
  /** The keys that do the same, shown to the right ("Ctrl+C", "Delete"). */
  shortcut?: string;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
};
/** The groups of a context menu; a thin line is drawn between them. Empty groups are left out. */
export type EditorContextGroup = EditorContextItem[];

/**
 * Högerklicksmenyn i en redigerare (2026-12-10: "högerklicka och välja mellan alternativ: ta bort, redigera, kopiera …"): the
 * same menu look as ⋯ (EditorMoreMenu in ./editor-ribbon.tsx) on radix-ui's ContextMenu, which opens it on a right click, on the
 * keyboard's menu key or Skift+F10 (the browser sends the same event) and on a long press with a finger or a pen; Esc, a click
 * outside or a choice closes it, and the arrow keys move in it. `onOpen` is told when it opens, so the editor can first mark what
 * lies under the pointer. Only the area inside `children` has the menu – everywhere else the browser's own stays.
 */
export function EditorContextMenu({ groups, onOpen, onClose, children, label, testId }: {
  groups: EditorContextGroup[]; onOpen?: () => void; onClose?: () => void; children: ReactNode;
  /** The menu's name for screen readers. */
  label: string; testId?: string;
}) {
  const shown = groups.filter((group) => group.length);
  return <ContextMenu.Root onOpenChange={(open) => { if (open) onOpen?.(); else onClose?.(); }}>
    <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
    <ContextMenu.Portal><ContextMenu.Content aria-label={label} collisionPadding={8} className="z-50 w-64 max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg" data-testid={testId}>
      {shown.map((group, index) => <Fragment key={group[0].key}>
        {index ? <ContextMenu.Separator className="mx-1 my-1 h-px bg-border" /> : null}
        {group.map((item) => <ContextMenu.Item key={item.key} disabled={item.disabled} onSelect={item.onSelect} data-context-item={item.key}
          className={cn("flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-2 text-sm outline-none data-[disabled]:cursor-default data-[disabled]:opacity-50 data-[highlighted]:bg-secondary", item.danger && "text-destructive")}>
          {item.icon ? <item.icon className="size-4 shrink-0 opacity-80" aria-hidden="true" /> : <span className="size-4 shrink-0" aria-hidden="true" />}
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          {item.shortcut ? <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{item.shortcut}</span> : null}
        </ContextMenu.Item>)}
      </Fragment>)}
    </ContextMenu.Content></ContextMenu.Portal>
  </ContextMenu.Root>;
}
