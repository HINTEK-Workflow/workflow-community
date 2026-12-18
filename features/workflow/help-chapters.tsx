"use client";

import Link from "next/link";
import { ListTree } from "lucide-react";
import type { ReactNode } from "react";
import { NativeScreen } from "@/components/native/screen";
import { Panel } from "@/features/kfid/ui";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { useRollToAnchor } from "@/features/workflow/section-tabs";
import { HELP_GROUPS } from "@/features/workflow/native-help";
import { HELP_ARCHIVE_KEY, helpAnchor, helpHref } from "@/lib/help/help-address";
import { cn } from "@/lib/utils";

/**
 * One chapter of Hjälp: a screen of its own at level 1 on a phone (`&step=`), otherwise a part of the page that its address rolls
 * to (lib/help/help-address.ts). `own`: the chapter draws its own anchor.
 */
export function HelpChapter({ chapter, own = false, className, children }: { chapter: string; own?: boolean; className?: string; children: ReactNode }) {
  const native = useNativeMode();
  return <NativeScreen show={[chapter]} lead>{native && !className ? children
    : <div id={own ? undefined : helpAnchor(chapter)} className={cn("scroll-mt-24", !native && "grid grid-cols-1", className)}>{children}</div>}</NativeScreen>;
}

/** The table of contents on the help page (2026-12-14), out of the same list as the phone's menu, which takes its place there. */
export function HelpContents({ ai, step }: { ai: boolean; /** The chapter in the address. */ step: string | null }) {
  const native = useNativeMode();
  useRollToAnchor(!native && step && step !== HELP_ARCHIVE_KEY ? helpAnchor(step) : null, "help");
  if (native) return null;
  const rows = HELP_GROUPS.flatMap((group) => group.rows).filter((row) => ai || row.key !== "ai");
  return <Panel icon={ListTree} title="Innehåll" className="mb-6">
    <nav aria-label="Innehåll i hjälpen" data-testid="help-contents">
      <ul className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((row) => <li key={row.key}><Link href={row.key === HELP_ARCHIVE_KEY ? helpHref(row.key) : `${helpHref(row.key)}#${helpAnchor(row.key)}`} data-testid={`help-contents-${row.key}`}
          className="flex min-h-8 items-center gap-2 rounded-md text-sm text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11">
          <row.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />{row.title}</Link></li>)}
      </ul>
    </nav>
  </Panel>;
}
