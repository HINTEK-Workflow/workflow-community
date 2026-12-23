"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BarChart3, Plus, UserRound, Users, UsersRound, Wallet, type LucideIcon } from "lucide-react";
import { PageHeader } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { useRunningTimers } from "@/components/workspace-actions";
import { api } from "@/features/kfid/api";
import { useWorkspaceData } from "@/features/kfid/use-workspace-data";
import { useSubPageHref } from "@/features/kfid/use-return-to";
import { TaskStatistics } from "@/features/workflow/task-statistics";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { useWorkProfile, useWorkView } from "@/features/workflow/use-work-view";
import { WorkProfileChangeLink } from "@/features/workflow/work-profile-hints";
import { workProfileStartTab } from "@/lib/workflow/work-profile";
import { clientExtensions } from "@ee/client";
import { cn } from "@/lib/utils";
import { TAB_ICON_CLASS, TAB_LIST_CLASS, TAB_ROW_CLASS, tabClass } from "@/features/workflow/in-page-tabs";
import type { TaskNotification } from "@/lib/workflow/task-notifications";
import type { MeTabData } from "@/lib/overview/me";
import { isLoadedOverviewTab, OVERVIEW_TAB_LABEL, overviewChipFigure, overviewStartTab, shownOverviewTabs, type LoadedOverviewTab, type OverviewAnswer, type OverviewTab, type OverviewTabAccess } from "@/lib/overview/tabs";
import { MeTab } from "./me-tab";
import { TeamTab } from "./team-tab";
import { EconomyTab } from "./economy-tab";
import { CustomersTab } from "./customers-tab";

const { DailyDigestCard } = clientExtensions;

/**
 * Översikt (dashboard etapp 6–7, 2026-10-28; layout A of the approved proposal): the page header with its buttons,
 * the parts as a tab row – Jag | Teamet | Ekonomi | Kunder, each with its short figure – and one part at a
 * time. It replaces the old Översikt on display levels 2 and 3 in Cloud; on a phone Hem stays the start page and the
 * Översikt opens with ?tab= (features/kfid/workspace.tsx). Local and the demo keep the old Översikt.
 *
 * - Which tabs: the permission matrix (lib/overview/tabs.ts), first from the person's own profile, then from the server's
 *   answer, which every read carries; the server checks every tab again.
 * - Which tab first: ?tab= when allowed, else the work view's (Arbetsledare → Teamet when allowed) – never a grant.
 * - Reads: one GET /api/overview?tab= per shown tab, kept per tab in the workspace's memory, so going back to a tab draws
 *   it at once while it is read again. Statistik (a tab again since 2026-12-20) is no such read: its cards read
 *   /api/task-statistics themselves, Min statistik for everyone and the company's under it for Teamet's right holders.
 * - Stable: the tab row has one height, each tab draws a skeleton of its own shape until its first answer, and a tab's
 *   figure (chip) has tabular digits.
 */
const ICON: Record<OverviewTab, LucideIcon> = { me: UserRound, team: UsersRound, economy: Wallet, customers: Users, statistics: BarChart3 };
const DESCRIPTION: Record<OverviewTab, string> = {
  me: "Det du behöver göra, din tid och din plan.",
  team: "Vem gör vad, vad som behöver följas upp och teamets belastning.",
  economy: "Ofakturerad tid, fakturaunderlag, offerter och mål.",
  customers: "Kunder med öppet och förfallet arbete.",
  statistics: "Dina uppgifter per period och, med rätt att se Teamet, hela företagets.",
};

type Answer = OverviewAnswer<unknown>;

/**
 * A tab that is not open, read once in the background so its figure (chip) stands in the tab row from the start (mobilresan
 * 2026-11-18: the dots came only after each tab had been opened). The same read and memory as the open tab's, so opening it later
 * draws at once. Draws nothing.
 */
function TabChipRead({ tab, onAnswer }: { tab: LoadedOverviewTab; onAnswer: (answer: Answer) => void }) {
  const url = `/api/overview?tab=${tab}`;
  const read = useWorkspaceData<Answer>(url, (signal) => api<Answer>(url, { signal, cache: "no-store" }), { keepPrevious: true });
  const answer = read.data;
  useEffect(() => { if (answer) onAnswer(answer); }, [answer, onAnswer]);
  return null;
}

/** One loaded tab: its read (kept in memory per address) and its component. Mounted only while the tab is open. */
function LoadedTab({ tab, level, notifications, onAnswer, userName }: { tab: LoadedOverviewTab; level: 2 | 3; notifications: readonly TaskNotification[]; onAnswer: (answer: Answer) => void; userName: string }) {
  const url = `/api/overview?tab=${tab}`;
  const read = useWorkspaceData<Answer>(url, (signal) => api<Answer>(url, { signal, cache: "no-store" }), { keepPrevious: true });
  const answer = read.data;
  useEffect(() => { if (answer) onAnswer(answer); }, [answer, onAnswer]);
  // Jag reads again when a time starts or stops (Gör detta nu has "Tiden går"), the old answer staying meanwhile – but not
  // when the running timers first arrive, so opening the page is one read.
  const source = useRunningTimers();
  const running = tab === "me" && source ? source.timers.map((timer) => timer.entryId).join(",") : null;
  const seenRunning = useRef<string | null>(null);
  const { reload } = read;
  useEffect(() => {
    if (running === null) return;
    if (seenRunning.current !== null && seenRunning.current !== running) void reload();
    seenRunning.current = running;
  }, [running, reload]);
  // T12 finding F4 (2026-10-28): the error has its own Försök igen, not only a page reload.
  if (read.error && !answer) return <div role="alert" className="notice flex flex-wrap items-center justify-between gap-3 text-destructive" data-testid="overview-tab-error">
    <span>{read.error}</span>
    <Button type="button" size="sm" variant="outline" disabled={read.fetching} onClick={() => void reload()} data-testid="overview-tab-retry">Försök igen</Button>
  </div>;
  const data = answer?.tab === tab ? answer.data : null;
  return <div aria-busy={read.fetching || undefined}>
    {tab === "me" ? <MeTab data={data as MeTabData | null} level={level} notifications={notifications} userName={userName} onChanged={() => void reload()} />
      : tab === "team" ? <TeamTab data={data as Parameters<typeof TeamTab>[0]["data"]} level={level} onChanged={() => void reload()} />
      : tab === "economy" ? <EconomyTab data={data as Parameters<typeof EconomyTab>[0]["data"]} level={level} onChanged={() => void reload()} />
      : <CustomersTab data={data as Parameters<typeof CustomersTab>[0]["data"]} level={level} />}
  </div>;
}

export function OverviewPage({ access, level, notifications = [], canCreateWorkOrder, readsProjects, userName = "" }: {
  /** The tabs by the person's own profile (lib/overview/tabs.ts overviewTabs); the server's answer replaces it. */
  access: OverviewTabAccess;
  /** Display level: 3 the whole view, 2 compact (also on a phone, where the page opens from Hem). */
  level: 2 | 3;
  notifications?: readonly TaskNotification[];
  /** Ny arbetsorder: everything starts in a work order (Arbetsordern styr, 2026-10-26). */
  canCreateWorkOrder: boolean;
  /** The person's name, for Jag's greeting. */
  userName?: string;
  /** Teamet's statistics' Projekt part, as the server decides it. */
  readsProjects: boolean;
}) {
  const params = useSearchParams();
  const subPage = useSubPageHref();
  const workView = useWorkView();
  const [serverAccess, setServerAccess] = useState<OverviewTabAccess | null>(null);
  const [chips, setChips] = useState<Partial<Record<OverviewTab, string>>>({});
  const tabsAllowed = serverAccess ?? access;
  const tabs = shownOverviewTabs(tabsAllowed);
  const profileTab = workProfileStartTab(useWorkProfile()?.effective.profile);
  const askedTab = params.get("tab");
  const [open, setOpen] = useState<OverviewTab>(() => overviewStartTab(access, workView?.view, askedTab, profileTab));
  // Teamet or Frånvaro chosen while the page is open (the phone's tab bar, Ny) opens that tab; the address says which.
  const [seenTab, setSeenTab] = useState(askedTab);
  // Also back to an address without a tab: Tillbaka opens the start tab again (2026-11-02).
  if (askedTab !== seenTab) { setSeenTab(askedTab); setOpen(overviewStartTab(access, workView?.view, askedTab, profileTab)); }
  // A tab the server does not allow (the profile changed meanwhile) falls back to the start tab.
  const shown: OverviewTab = tabsAllowed[open] ? open : overviewStartTab(tabsAllowed, workView?.view, null, profileTab);
  // The chosen tab stays in the address (?tab=), so a reload or a shared link opens the same part; nothing else is read. A step
  // of its own, as every tab row (2026-11-02): Tillbaka goes to the tab before.
  const choose = (tab: OverviewTab) => {
    setOpen(tab);
    setSeenTab(tab);
    const url = new URL(window.location.href);
    if (url.searchParams.get("tab") === tab) return;
    url.searchParams.set("tab", tab);
    window.history.pushState(null, "", url);
  };
  // The other tabs' figures are read once the open tab has answered, so the page's own read comes first. Only in the app,
  // where a figure is a dot inside a segment of fixed width: on a tablet and a computer the figure is words in the tab, and a
  // late one pushed the tabs after it sideways once the open tab was drawn (clickable-cards, 2026-11-18) – there a tab's
  // figure comes when it is opened, as before.
  const native = useNativeMode();
  const [answered, setAnswered] = useState(false);
  const onAnswer = useCallback((answer: Answer) => {
    setAnswered(true);
    setServerAccess((current) => current && JSON.stringify(current) === JSON.stringify(answer.tabs) ? current : answer.tabs);
    setChips((current) => {
      const next = { ...current, ...answer.chips };
      if (!(answer.tab in answer.chips)) delete next[answer.tab];
      return JSON.stringify(next) === JSON.stringify(current) ? current : next;
    });
  }, []);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (event: KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + tabs.length) % tabs.length;
    choose(tabs[next]);
    refs.current[next]?.focus();
  };

  // The tab row stands in the heading's white band on a computer (2026-12-15), in the app under the heading as before.
  const tabRow = tabs.length > 1 ? <div className={cn(TAB_ROW_CLASS, "overview-tab-row")}>
      {/* overview-tabs: the app draws the row as its segmented control (app/globals.css, mobil 2026-11-18). */}
      <div role="tablist" aria-label="Översiktens delar" className={cn("overview-tabs flex", TAB_LIST_CLASS)}>
        {tabs.map((tab, index) => {
          const here = tab === shown;
          const Icon = ICON[tab];
          return <button key={tab} ref={(element) => { refs.current[index] = element; }} type="button" role="tab" id={`overview-tab-${tab}`} aria-selected={here} aria-controls="overview-tab-panel" tabIndex={here ? 0 : -1}
            onClick={() => choose(tab)} onKeyDown={(event) => move(event, index)} data-testid={`overview-tab-${tab}`}
            className={cn(tabClass(here), "shrink-0")}>
            <Icon className={TAB_ICON_CLASS} aria-hidden="true" />{OVERVIEW_TAB_LABEL[tab]}
            {/* #80 (2026-12-17): on a computer the figure has a slot of one width from the start, hidden until it is known
                and the number only (the whole chip as its label), so the tabs never move when the answers come in. The app keeps its dot. */}
            {native ? (chips[tab] ? <span className="overview-chip rounded-full bg-muted px-1.5 text-xs tabular-nums" data-testid={`overview-chip-${tab}`}>{chips[tab]}</span> : null)
              : <span className={cn("overview-chip inline-block min-w-[2.25rem] rounded-full bg-muted px-1.5 text-center text-xs tabular-nums", !chips[tab] && "invisible")}
                  data-testid={chips[tab] ? `overview-chip-${tab}` : undefined} data-overview-chip-slot={tab} title={chips[tab] || undefined} aria-label={chips[tab] || undefined} aria-hidden={chips[tab] ? undefined : true}>
                  {chips[tab] ? overviewChipFigure(chips[tab]) : "0"}
                </span>}
          </button>;
        })}
      </div>
      {(answered || shown === "statistics") && native ? tabs.filter((tab): tab is LoadedOverviewTab => tab !== shown && isLoadedOverviewTab(tab)).map((tab) => <TabChipRead key={tab} tab={tab} onAnswer={onAnswer} />) : null}
    </div> : null;
  return <div data-testid="overview-page" data-level={level}>
    {/* The same two buttons on every tab, in the same place (användartest 2026-10-31, N10; sidans huvudåtgärder byter aldrig
        med fliken, 2026-11-15). Ny arbetsorder only for whoever may; the server decides every save anyway. */}
    <PageHeader title="Översikt" description={DESCRIPTION[shown]} tabRow={native ? undefined : tabRow} actions={<>
      <Button asChild variant="outline"><Link href={subPage("/?view=deviations&new=1")} data-testid="overview-report-deviation"><Plus />Rapportera avvikelse</Link></Button>
      {canCreateWorkOrder ? <Button asChild><Link href={subPage("/?view=workflow_task&taskType=WORK_ORDER")} data-testid="overview-new-work-order"><Plus />Ny arbetsorder</Link></Button> : null}
    </>} />
    {/* Dagsammanställningen (2026-10-02): the night's short digest, where the company has chosen it, as on the old Översikt. */}
    {DailyDigestCard ? <div className="mb-6" data-detail-min="2"><DailyDigestCard /></div> : null}
    {/* The settings pages' tab row (SectionTabs' look) as real tabs with arrow keys, each with its figure when it has one. */}
    {native ? tabRow : null}
    <div role="tabpanel" id="overview-tab-panel" aria-labelledby={`overview-tab-${shown}`}>
      {/* Statistik, its own tab after Kunder (2026-12-20): Min statistik open for everyone, the company's under it, folded,
          for Teamet's right holders (the server checks /api/task-statistics again). No longer at the end of Jag and Teamet. */}
      {shown === "statistics" ? <div className={cn("grid", level === 2 ? "gap-3" : "gap-5")} data-testid="overview-statistics">
        <TaskStatistics cards mine openFirst projects={false} />
        {tabsAllowed.team ? <TaskStatistics cards projects={readsProjects} /> : null}
      </div> : <LoadedTab key={shown} tab={shown} level={level} notifications={notifications} onAnswer={onAnswer} userName={userName} />}
      <WorkProfileChangeLink className="mt-5" />
    </div>
  </div>;
}
