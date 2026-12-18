"use client";

import type { MouseEvent, ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Factory, Warehouse } from "lucide-react";
import { PageHeader } from "@/components/page-shell";
import { NativeLargeTitle, NativeSegmented } from "@/components/native/list";
import { TAB_ICON_CLASS, TAB_LINE_CLASS, tabClass } from "@/features/workflow/in-page-tabs";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { cn } from "@/lib/utils";
import { goWithin } from "./use-set-query";

/**
 * Underhålls sidhuvud (2026-10-31; one template for every page top, 2026-11-02): the heading Underhåll and a line of text,
 * the view's own Ny … top right, and the views Anläggning and Förråd as the shared tab row under the heading (`SectionTabs`, given by
 * the workspace as Planering's and Tid's), not as buttons in the head. Each view keeps its address, and a change of view is a step of
 * its own (Tillbaka goes to the view before). On a phone's level 1 the top bar has the title and the views are the app's segmented control.
 */
export const MAINTENANCE_VIEWS = [["machines", "Anläggning", Factory], ["store", "Förråd", Warehouse]] as const;
export type MaintenanceView = (typeof MAINTENANCE_VIEWS)[number][0];
/** The view's own button in the header. */
export const NEW_BUTTON_WIDTH = "min-w-36";

/** A view's address: the chosen part stays; a view's filter and article do not follow to the other view. */
export function maintenanceViewHref(next: string, search: { toString(): string }): string {
  const params = new URLSearchParams(search.toString());
  params.set("view", "maintenance");
  params.delete("filter");
  params.delete("article");
  if (next === "store") params.set("tab", "store"); else params.delete("tab");
  return `/?${params}`;
}

/** Anläggning · Förråd first in the sub-menu's tools – the same row in both views (Förråd since 2026-12-12). */
export function MaintenanceViewTabs() {
  const search = useSearchParams();
  // The view in the address: the one pressed is marked at once, also while what it shows is on its way.
  const view: MaintenanceView = search.get("tab") === "store" ? "store" : "machines";
  // A plain press changes the address in the page (use-set-query.ts); a new tab or window is the link's own.
  const go = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    goWithin(href, true);
  };
  return <div role="group" aria-label="Underhållets vyer" className={cn("flex gap-1", TAB_LINE_CLASS)} data-testid="maintenance-view-tabs">
    {MAINTENANCE_VIEWS.map(([key, label, Icon]) => <Link key={key} href={maintenanceViewHref(key, search)} onClick={(event) => go(event, maintenanceViewHref(key, search))} scroll={false} aria-current={key === view ? "page" : undefined} data-testid={`maintenance-view-${key}`}
      className={cn(tabClass(key === view), "flex-1 justify-center")}><Icon className={TAB_ICON_CLASS} aria-hidden="true" /><span className="min-w-0 truncate">{label}</span></Link>)}
  </div>;
}

export function MaintenanceHeader({ view, action }: { view: MaintenanceView; action: ReactNode }) {
  const native = useNativeMode();
  const search = useSearchParams();
  if (native) return <>
    <NativeLargeTitle inBar>Underhåll</NativeLargeTitle>
    <NativeSegmented label="Underhåll" value={view} onChange={(next) => goWithin(maintenanceViewHref(next, search), true)} testId="maintenance-views"
      options={MAINTENANCE_VIEWS.map(([key, label]) => [key, label] as const)} />
  </>;
  return <PageHeader title="Underhåll" description={view === "store" ? "Förvaring, artiklar och saldo per plats." : "Platser, maskiner och deras underhåll."} actions={action} />;
}
