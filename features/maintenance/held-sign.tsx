"use client";

import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The small sign that something takes a while (2026-12-14; features/kfid/use-held-view.ts): said beside the name in the heading row
 * (`name`), or in the corner of what a tab shows (`corner`) – over it, so nothing moves and nothing is dimmed. Nothing before it is slow.
 */
export function HeldSign({ slow, what, corner = false }: { slow: boolean; what: string; corner?: boolean }) {
  return <span role="status" className={cn(corner ? "pointer-events-none absolute right-0 top-0 z-[1]" : "min-w-0 shrink-[4]", !slow && "contents")} data-testid="maintenance-slow">
    {slow ? <span className={cn("flex min-w-0 items-center gap-1.5 text-xs font-normal text-muted-foreground", corner && "rounded-md border bg-card px-2 py-1 shadow-sm")}>
      <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" /><span className="truncate">Hämtar {what}…</span></span> : null}
  </span>;
}
