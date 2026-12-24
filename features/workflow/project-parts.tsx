"use client";

import { Fragment, useEffect, type ReactNode } from "react";
import Link from "next/link";
import { CalendarDays, CalendarRange, Clock, LayoutDashboard, ListChecks, OctagonAlert, ReceiptText, ScrollText, type LucideIcon, Activity } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Panel } from "@/features/kfid/ui";
import { focusTarget, setMissingTargetHandler } from "@/features/workflow/flow-guide";
import { InPageTabs } from "@/features/workflow/in-page-tabs";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { PROJECT_TAB_LABEL, PROJECT_TABS, PROJECT_TARGET_TAB, projectTabHref, projectTabOf, type ProjectTab } from "@/lib/workflow/project-tabs";
import { usePageParts } from "@/lib/workflow/use-page-parts";

const ICON: Record<ProjectTab, LucideIcon> = { oversikt: LayoutDashboard, jobb: ListChecks, planering: CalendarRange, tid: Clock, ekonomi: ReceiptText, logg: ScrollText };

/**
 * The open project's parts under the shared tab row (2026-12-14, lib/workflow/project-tabs.ts). Display level 1 on a phone
 * draws its own menu of screens, so there the parts stand after each other without a row, as before. Översikt is always
 * mounted: it holds the project's flow, which tells Workflow AI what page this is.
 */
export function ProjectParts({ projectId, offered, parts }: { projectId: string; offered: readonly ProjectTab[]; parts: Record<ProjectTab, ReactNode> }) {
  const native = useNativeMode();
  const params = useSearchParams();
  const current = projectTabOf({ tab: params.get("tab"), step: params.get("step") }, offered);
  // Opened from a customer's page: the parts keep the way back there in their addresses.
  const fromCustomer = params.get("fromCustomer");
  const { panel, round, select, isOpened } = usePageParts<ProjectTab>({ current, hrefOf: (tab) => projectTabHref(projectId, tab, fromCustomer), always: ["oversikt"] });
  // A step of the flow, or a tip, that leads to something in another part opens that part first.
  useEffect(() => {
    if (native) return;
    return setMissingTargetHandler((target) => {
      const to = PROJECT_TARGET_TAB[target];
      if (!to || to === current || !offered.includes(to)) return false;
      void select(to).then((open) => {
        if (!open) return;
        let tries = 0;
        const go = () => { if (document.getElementById(target)) focusTarget(target); else if (tries++ < 40) window.setTimeout(go, 50); };
        go();
      });
      return true;
    });
  }, [native, current, offered, select]);
  if (native) return <>{PROJECT_TABS.map((tab) => <Fragment key={tab}>{parts[tab]}</Fragment>)}</>;
  return <>
    <InPageTabs label="Projektets delar" tabs={offered.map((key) => ({ key, label: PROJECT_TAB_LABEL[key], icon: ICON[key] }))} current={current} onSelect={(tab) => void select(tab)} idBase="project" testId="project-tabs" tabTestId={(tab) => `project-tab-${tab}`} />
    <div ref={panel} role="tabpanel" id="project-panel" aria-label={PROJECT_TAB_LABEL[current]} data-testid="project-part" data-part={current}>
      <Fragment key={round}>{offered.map((tab) => isOpened(tab) ? <div key={tab} hidden={tab !== current} className="space-y-6" data-project-part={tab}>
        {/* Where the flow's "Uppgifter" leads: only while its part is open, so a hidden place is never scrolled to. */}
        {tab === "jobb" && tab === current ? <div id="project-tasks" /> : null}
        {parts[tab]}
      </div> : null)}</Fragment>
    </div>
  </>;
}

export type ProjectNowRow = { title: string; detail?: string; href?: string };
/**
 * Just nu (2026-12-14): what comes next, what stands in the way and what was last decided, side by side at the top of
 * Översikt. Only a summary – each is changed where it always was.
 */
export function ProjectNow({ projectId, next, nextDue, obstacles, obstacleCount, decision }: {
  projectId: string;
  next: ProjectNowRow | null;
  /** The open job with the nearest Klart senast. */
  nextDue: ProjectNowRow | null;
  obstacles: readonly ProjectNowRow[];
  obstacleCount: number;
  decision: ProjectNowRow | null;
}) {
  const fromCustomer = useSearchParams().get("fromCustomer");
  const row = (item: ProjectNowRow) => <>
    {item.href ? <Link href={item.href} className="line-clamp-2 font-medium hover:text-primary hover:underline">{item.title}</Link> : <p className="line-clamp-3 font-medium">{item.title}</p>}
    {item.detail ? <p className="text-xs text-muted-foreground">{item.detail}</p> : null}
  </>;
  const more = "text-xs font-medium text-primary hover:underline";
  const none = "text-sm text-muted-foreground";
  return <Panel icon={Activity} title="Just nu" description="Det som kommer härnäst och det som hindrar arbetet." className="@container">
    <div className="grid gap-x-6 gap-y-5 text-sm @2xl:grid-cols-3" data-testid="project-now">
      <section aria-labelledby="project-now-next" className="min-w-0 space-y-2" data-testid="project-now-next">
        <h3 id="project-now-next" className="flex items-center gap-2 text-sm font-semibold"><CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />Nästa aktivitet</h3>
        {next ? <div>{row(next)}</div> : <p className={none}>Inga kommande bokningar.</p>}
        {nextDue ? <div><p className="text-xs text-muted-foreground">Närmast att bli klart</p>{row(nextDue)}</div> : null}
        <Link href={projectTabHref(projectId, "planering", fromCustomer)} scroll={false} className={more}>Till planeringen</Link>
      </section>
      <section aria-labelledby="project-now-obstacles" className="min-w-0 space-y-2" data-testid="project-now-obstacles">
        <h3 id="project-now-obstacles" className="flex items-center gap-2 text-sm font-semibold"><OctagonAlert className="size-4 text-muted-foreground" aria-hidden="true" />Hinder</h3>
        {obstacles.length ? <ul className="space-y-2">{obstacles.map((item) => <li key={item.href ?? item.title}>{row(item)}</li>)}</ul> : <p className={none}>Inga hinder är rapporterade.</p>}
        {obstacleCount > obstacles.length ? <Link href={projectTabHref(projectId, "jobb", fromCustomer)} scroll={false} className={more}>{obstacleCount - obstacles.length} till under Arbetsordrar</Link> : null}
      </section>
      <section aria-labelledby="project-now-decision" className="min-w-0 space-y-2" data-testid="project-now-decision">
        <h3 id="project-now-decision" className="flex items-center gap-2 text-sm font-semibold"><ScrollText className="size-4 text-muted-foreground" aria-hidden="true" />Senaste beslut</h3>
        {decision ? <div>{row(decision)}</div> : <p className={none}>Inga beslut är dokumenterade.</p>}
      </section>
    </div>
  </Panel>;
}
