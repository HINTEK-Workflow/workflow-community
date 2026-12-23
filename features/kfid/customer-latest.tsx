"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useListSplit } from "@/components/list-split-context";

/**
 * De senaste på kundens Översikt (2026-12-21): the latest jobs, projects and quotes in their cards, drawn alike. The whole row is
 * the thing's link; the page shows it beside the cards (components/list-split.tsx, `onDemand`), whichever kind it is.
 */
export function LatestList({ testId, children }: { testId: string; children: ReactNode }) {
  return <ul data-testid={testId} className="-my-2.5 divide-y">{children}</ul>;
}

export function LatestRow({ href, title, detail, testId, children }: { href: string; title: ReactNode; detail: string; testId?: string; /** To the right: the status and the figures. */ children: ReactNode }) {
  const split = useListSplit();
  return <li data-testid={testId} data-work-key={href} data-open-beside={split.openHref === href || undefined}
    className="tap-card -mx-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2.5 hover:bg-[var(--surface-hover)] has-[a.stretched-link:focus-visible]:ring-2 has-[a.stretched-link:focus-visible]:ring-inset has-[a.stretched-link:focus-visible]:ring-ring">
    <div className="min-w-0"><Link className="stretched-link font-medium outline-none hover:text-primary" href={href}>{title}</Link><p className="text-xs text-muted-foreground">{detail}</p></div>
    {children}
  </li>;
}
