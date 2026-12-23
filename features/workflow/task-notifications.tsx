"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { AlarmClock, BadgeCheck, Cpu, Mail, MailOpen, MessageSquare, Newspaper, Undo2, User, Users, type LucideIcon } from "lucide-react";
import { useConfirm } from "@/features/kfid/confirm";
import { listMarksHead, MarkBox, MarkedButton, markFirst, MarkRow, type ListMarks } from "@/components/list-marks";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import type { BulkOutcome } from "@/lib/kfid/bulk-selection";
import { ListEmpty, ListGroup, ListRow, NativeLargeTitle, NativePage, NativeSearch, NativeSegmented, useNativeTopBar } from "@/components/native";
import { AreaIcon } from "@/components/area-icon";
import { useEntryState } from "@/components/history-nav";
import { LIST_TABLE_ROW, ListFilterBar, ListTable, useListPrefs, type ListTableColumn } from "@/components/list-filter-bar";
import { useSearchText } from "@/components/use-search-text";
import { ShowMore } from "@/features/kfid/ui";
import type { PanelArea } from "@/lib/workflow/panel-color";
import { useAddressEntryState } from "@/components/use-address-filter";
import { ListSplit } from "@/components/list-split";
import { useListSplit } from "@/components/list-split-context";
import { useListPreviewOn } from "@/components/list-preview";
import { ListPreviewPane } from "@/components/list-preview-pane";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { nativeNoticeHref, type TypeKey } from "@/lib/workflow/native-mode";
import { Button } from "@/components/ui/button";
import { useRegisterNotificationCount } from "@/components/workspace-actions";
import { api } from "@/features/kfid/api";
import { cn } from "@/lib/utils";
import { formatSwedishDate } from "@/lib/swedish-time";
import { InPageTabs } from "./in-page-tabs";
import { indicatorBadge } from "./indicator-tone";
import { announce, withdrawAnnouncement } from "@/lib/workflow/toast";
import { assignmentToastText } from "@/lib/workflow/task-assignment-notice";
import { quoteAnswerToastText } from "@/lib/quotes/quote-notice";
import { obstacleToastText } from "@/lib/workflow/obstacle-notice";
import { alarmToastText } from "@/lib/machine/alarm-notice";
import { teamToastText } from "@/lib/workflow/team-notice";
import { commentToastText } from "@/lib/comments/model";
import { NEWS_TOAST_ACTION, newsToastText } from "@/lib/news/model";
import { canHide, canSnooze, HIDE_REFUSED, inState, NOTICE_GONE, noticeLabel, statesAfter, noticeMatches, NOTIFICATION_SORT_LABEL, NOTIFICATION_SORTS, NOTIFICATION_STATE_LABEL, NOTIFICATION_STATES, NOTIFICATION_TAB_LABEL, NOTIFICATION_TABS, noticePreviewHref, noticePreviewId, notificationSection, notificationsBySection, notificationTabCount, parseNotificationTab, requiresAction, SNOOZE_LABEL, sortNotices, withHeldRows, type NotificationCounts, type NotificationListAnswer, type NotificationSection, type NotificationSort, type NotificationState, type NotificationTab } from "@/lib/workflow/notification-list";
import { ClaimAlarmButton } from "./machine-alarm";
import { AssignButton } from "./assign-dialog";
import { assignHref, assignRefusal } from "@/lib/workflow/assign-work-order";
import { followUpNotifications, NOTIFICATION_MAX, NOTIFICATION_PAGE, notificationToday, orderNotifications, taskNotifications, type FollowUpSource, type NotificationSource, type TaskNotification } from "@/lib/workflow/task-notifications";
import { PageHeader } from "@/components/page-shell";
import { listDate } from "@/features/workflow/work-list-items";

/** Oläst, Läst, Alla and the sort: the same choices in the list's filter row and in the app. */
const SORT_OPTIONS = NOTIFICATION_SORTS.map((value) => ({ value, label: NOTIFICATION_SORT_LABEL[value] }));
const SEARCH = { label: "Sök bland notiserna", placeholder: "Sök notis, uppgift eller person", testId: "notifications-search" } as const;

// The panes it draws belong to other pages and come when a notice is shown (tests/mobile-load.test.ts).
const NoticePreview = dynamic(() => import("./notice-preview").then((module) => module.NoticePreview), { loading: () => <ListPreviewPane kind="Notis" title="Notis" focusKey={0} onClose={() => undefined} testId="notice-pane" loading="Hämtar notisen…" /> });

/** "Tilldelad dig" already told with a toast in this browser tab's session, so a reload does not tell it again. */
const TOLD_KEY = "hwf-assigned-told";
function toldAssignments(): Set<string> {
  try { return new Set(JSON.parse(window.sessionStorage.getItem(TOLD_KEY) ?? "[]") as string[]); } catch { return new Set(); }
}
function rememberTold(told: Set<string>) {
  try { window.sessionStorage.setItem(TOLD_KEY, JSON.stringify([...told].slice(-500))); } catch { /* the toast may come again after a reload */ }
}
/** "Du har N nya notiser" is said once per browser tab's session (kundresa 2026-11-07, M2: it came on every page change). */
const SUMMARY_KEY = "hwf-notices-summary-told";
function summaryTold() {
  try { return window.sessionStorage.getItem(SUMMARY_KEY) === "1"; } catch { return false; }
}
function rememberSummary() {
  try { window.sessionStorage.setItem(SUMMARY_KEY, "1"); } catch { /* said again after a reload at most */ }
}

/**
 * Fas 1B (2026-10-08): a new "Tilldelad dig" is told with the workspace toast wherever the person is in the app
 * (MEMORY important-events-toast), once, with a button to the task. The bell keeps it as unread until the task is opened.
 * Offert per e-post (steg E, 2026-10-09): a customer's answer to a quote ("Offert besvarad") is told the same way.
 */
function useAssignmentToasts(items: TaskNotification[] | null, bell: number | null) {
  const router = useRouter();
  const told = useRef<Set<string> | null>(null);
  // The last single notice told, so it leaves once its own page is open (kundresa 2026-11-07, L13: the alarm toast stayed over the alarm order).
  const shown = useRef<{ text: string; href: string } | null>(null);
  const searchParams = useSearchParams();
  const here = searchParams.get("taskId") ?? searchParams.get("quoteId") ?? searchParams.get("post") ?? "";
  useEffect(() => {
    const last = shown.current;
    if (!last || !here || !last.href.includes(encodeURIComponent(here))) return;
    withdrawAnnouncement(last.text);
    shown.current = null;
  }, [here]);
  useEffect(() => {
    if (!items) return;
    told.current ??= toldAssignments();
    const fresh = items.filter((item) => (item.kind === "ASSIGNED" || item.kind === "QUOTE" || item.kind === "OBSTACLE" || item.kind === "MACHINE_ALARM" || item.kind === "MACHINE_NOTE" || item.kind === "TEAM" || item.kind === "COMMENT" || item.kind === "NEWS") && !item.read && !told.current!.has(item.id));
    if (!fresh.length) return;
    for (const item of fresh) told.current.add(item.id);
    rememberTold(told.current);
    // Never on Notiser itself: the list already says it (M2).
    if (new URLSearchParams(window.location.search).get("view") === "notifications") return;
    const [first] = fresh;
    if (fresh.length > 1) {
      // Several at once: one line with the bell's own figure, once per session, and not on a phone's app look, where Hem lists
      // them and the box stood over the buttons (M2). The bell keeps counting.
      if (summaryTold() || document.documentElement.dataset.native === "1") return;
      rememberSummary();
      const count = bell ?? fresh.length;
      if (!count) return;
      announce(count === 1 ? "Du har 1 ny notis." : `Du har ${count} nya notiser.`, false, [{ label: "Visa notiser", run: () => router.push("/?view=notifications") }], 6000);
      return;
    }
    const text = first.kind === "QUOTE" ? quoteAnswerToastText(first) : first.kind === "OBSTACLE" ? obstacleToastText(first) : first.kind === "MACHINE_ALARM" || first.kind === "MACHINE_NOTE" ? alarmToastText(first) : first.kind === "TEAM" ? teamToastText(first) : first.kind === "COMMENT" ? commentToastText(first) : first.kind === "NEWS" ? newsToastText(first) : assignmentToastText(first);
    shown.current = { text, href: first.href };
    announce(text, false, [{ label: first.kind === "NEWS" ? NEWS_TOAST_ACTION : "Öppna", run: () => router.push(first.href) }]);
  }, [items, router, bell]);
}

/** The small line under a notice that has a date: what the date means. */
const dateLabel = (kind: TaskNotification["kind"]) => kind === "ROUND" ? "Tillfälle" : kind === "FOLLOW_UP" ? "Färdigställd" : kind === "NEWSLETTER_DRAFT" ? "Utkast gjort" : kind === "QUOTE" ? "Besvarad" : kind === "CLOSURE" ? "Exportera senast" : kind === "BETA_END" || kind === "TRIAL_END" ? "Sista dag" : kind === "SERVER_UPDATES" ? "Sedan" : kind === "ISSUE_REPORT" ? "Skickad" : kind === "ISSUE_UPDATE" ? "Ändrat" : "Klart senast";

export type TaskNotificationFeed = {
  items: TaskNotification[] | null;
  /** Every current reminder; Cloud sends only the most urgent page of them in `items`. */
  total: number | null;
  /** Notislistan (beslut 4): what the bell counts and each tab holds. Cloud only. */
  counts: NotificationCounts | null;
  loadMore: () => void;
  today: string;
  scope: "team" | "mine";
  local: boolean;
  error: string;
  reload: () => void;
};

// One feed per mounted workspace drives both the menu count and the Notiser view.
// Cloud reads the server-filtered route; Local computes from the open .hwf without network calls.
export function useTaskNotificationFeed({ localSources, localFollowUps, localExtra, enabled, resetKey }: { localSources?: NotificationSource[] | null; localFollowUps?: FollowUpSource[]; /** Reminders the file computes itself, e.g. Egenkontroll (2026-10-06). */ localExtra?: TaskNotification[]; enabled: boolean; resetKey?: string }): TaskNotificationFeed {
  const local = Boolean(localSources);
  const [result, setResult] = useState<{ items: TaskNotification[]; total?: number; counts?: NotificationCounts; today: string; scope: "team" | "mine"; key?: string } | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [limit, setLimit] = useState(NOTIFICATION_PAGE);
  const [today, setToday] = useState(notificationToday);
  useEffect(() => {
    if (!enabled) return;
    let controller: AbortController | undefined;
    // A hidden tab does not poll (quality check 2026-10-05, F3); it reads again when it is shown.
    const load = () => {
      setToday(notificationToday());
      if (local || document.visibilityState === "hidden") return;
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      void api<{ items: TaskNotification[]; total?: number; counts?: NotificationCounts; today: string; scope: "team" | "mine" }>(`/api/task-notifications?limit=${limit}`, { signal, cache: "no-store" })
        .then((data) => { if (!signal.aborted) { setResult({ ...data, key: resetKey }); setError(""); } })
        .catch((cause) => { if (!signal.aborted) { setResult(null); setError((cause as Error).message); } });
    };
    const shown = () => { if (document.visibilityState === "visible") load(); };
    load();
    const timer = window.setInterval(load, 60_000);
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", shown);
    return () => { controller?.abort(); window.clearInterval(timer); window.removeEventListener("focus", load); document.removeEventListener("visibilitychange", shown); };
  }, [enabled, local, refresh, resetKey, limit]);
  // The same order everywhere – Local, the demo and Cloud: urgent work orders first (orderNotifications).
  const localItems = useMemo(() => localSources ? orderNotifications([...(localExtra ?? []), ...followUpNotifications(localFollowUps ?? []), ...taskNotifications(localSources, today)]) : null, [localSources, localFollowUps, localExtra, today]);
  const cloud = result && result.key === resetKey ? result : null;
  const cloudItems = useMemo(() => cloud ? orderNotifications(cloud.items) : null, [cloud]);
  const items = !enabled ? null : localItems ?? cloudItems ?? null;
  const total = !enabled ? null : localItems ? localItems.length : cloud ? cloud.total ?? cloud.items.length : null;
  // The bell counts what is new for the person (beslut 4), not every reminder the team has.
  useRegisterNotificationCount(!enabled ? undefined : cloud?.counts?.bell ?? total);
  useAssignmentToasts(local ? null : items, cloud?.counts?.bell ?? null);
  return {
    items,
    total,
    counts: cloud?.counts ?? null,
    loadMore: () => setLimit((current) => Math.min(NOTIFICATION_MAX, current + NOTIFICATION_PAGE)),
    today: local ? today : cloud?.today ?? today,
    // The Local file owner is the local administrator of the open file.
    scope: local ? "team" : cloud?.scope ?? "mine",
    local,
    error: enabled && !local ? error : "",
    reload: () => setRefresh((value) => value + 1),
  };
}

/** Påminn om 7 dagar on one notice (2026-12-21): when it comes back, once it has been put off, and the two presses. */
type Snooze = { until: string | null; busy: boolean; onSnooze: () => void; onUndo: () => void };
const comesBack = (until: string) => `Kommer tillbaka ${formatSwedishDate(until, { day: "numeric", month: "long" })}`;

type NoticeProps = { item: TaskNotification; today: string; reload: () => void; /** Cloud: the notice is read or unread for the person. */ inbox?: boolean;
  /** Cloud: only on a notice that may wait. */ snooze?: Snooze | null;
  /** Cloud: Markera flera (components/list-marks.tsx); the card's box, the rows' is MarkRow in NoticeSections. */ marks?: ListMarks;
  /** Cloud: a press on the notice reads it, unless it requires action. */ onOpen?: () => void;
  /** Read just now, on this visit: the row fades over instead of only looking different. */ justRead?: boolean };
/** As an inbox (2026-12-21): unread is bold with a dot, read is toned down, and both stand in the same list. Local has no marks. */
const isUnread = ({ item, inbox }: Pick<NoticeProps, "item" | "inbox">) => Boolean(inbox) && !item.read;
/** The dot has its own place, so nothing moves when it goes. */
function UnreadDot({ unread, className }: { unread: boolean; className?: string }) {
  return <span data-testid={unread ? "task-notification-unread" : undefined} title={unread ? "Oläst" : undefined} className={cn("size-2 shrink-0 rounded-full bg-primary transition-transform duration-300 motion-reduce:transition-none", !unread && "scale-0", className)}>{unread ? <span className="sr-only">Oläst</span> : null}</span>;
}
/** Akut, how late it is, and what is asked for: the same marks on the row and on the card. */
function NoticeMarks({ item, today }: { item: TaskNotification; today: string }) {
  return <>
    {item.urgent ? <span data-testid="task-notification-urgent" className={cn("rounded-md border px-2 py-1 font-semibold", indicatorBadge("danger"))}>Akut</span> : null}
    {item.deadline && <span className="rounded-md bg-amber-100 px-2 py-1 text-amber-950 dark:bg-amber-950 dark:text-amber-100">{noticeState(item, today)}</span>}
    {item.kind === "FOLLOW_UP" ? <span className="rounded-md bg-primary/10 px-2 py-1 text-primary">Följ upp</span>
      : item.needsAction && <span className="rounded-md bg-muted px-2 py-1">Behöver åtgärdas</span>}
  </>;
}
/** Jag tar den, and Tilldela (2026-11-07) opening the order with the dialog; grey with the reason for someone who may only read. */
function AlarmButtons({ item, reload }: { item: TaskNotification; reload: () => void }) {
  if (!item.machineAlarm?.taskId) return null;
  return <div className="relative z-10 mt-2 flex flex-wrap items-start gap-2">
    {item.machineAlarm.canAck ? <ClaimAlarmButton taskId={item.machineAlarm.taskId} done={reload} /> : null}
    {item.machineAlarm.canAck ? <AssignButton href={assignHref(item.href)} testId="machine-alarm-assign" />
      : <AssignButton disabledReason={assignRefusal({ canEdit: false, projectFrozen: false })} onClick={() => undefined} testId="machine-alarm-assign" />}
  </div>;
}
const SNOOZE_HINT = "Notisen försvinner ur din lista i 7 dagar. Uppgiften är kvar som den är.";
/** Where a press on a notice leads: beside the list with Förhandsvisning on, else to its page; and whether it is the one shown. */
function useNoticeLink(item: TaskNotification) {
  const split = useListSplit();
  const beside = useListPreviewOn() ? noticePreviewHref(item.id) : undefined;
  return { href: beside ?? item.href, frame: { "data-testid": "task-notification", "data-urgent": item.urgent || undefined, "data-read": item.read || undefined, "data-work-key": beside, "data-open-beside": (beside && split.openHref === beside) || undefined } };
}

/** The icon square of a notice, in the colour of what it is about. */
const NOTICE_ICON: Partial<Record<TaskNotification["kind"], [PanelArea, LucideIcon?]>> = {
  WORK_ORDER: ["work-order"], ASSIGNED: ["work-order"], OBSTACLE: ["work-order"], FOLLOW_UP: ["work-order"], RISK_ASSESSMENT: ["risk"], FORM: ["control"], ROUND: ["round"],
  SELF_INSPECTION: ["tools", BadgeCheck], QUOTE: ["quote"], MACHINE_ALARM: ["maintenance", Cpu], MACHINE_NOTE: ["maintenance", Cpu], OPERATOR: ["maintenance", Cpu], NEWS: ["tools", Newspaper], COMMENT: ["customer", MessageSquare], TEAM: ["customer"],
};
const NOTICE_GRID = "@2xl:grid-cols-[minmax(0,1fr)_9rem_6.5rem_4rem]";
const NOTICE_COLUMNS: readonly ListTableColumn[] = [{ label: "Notis" }, { label: "Status" }, { label: "Datum" }, { label: "Åtgärder", srOnly: true }];
/** One notice as a row of the table (Notiser som listsida, 2026-12-21); its buttons are the card's, as icons. */
function NoticeRow({ item, today, reload, inbox, onOpen, justRead, snooze }: NoticeProps) {
  const unread = isUnread({ item, inbox });
  const { href, frame } = useNoticeLink(item);
  const [area, icon] = NOTICE_ICON[item.kind] ?? ["notice" as const];
  const until = snooze?.until ?? null;
  return <div role="row" {...frame} className={cn(LIST_TABLE_ROW, "relative grid-cols-[minmax(0,1fr)_auto]", NOTICE_GRID, unread && "bg-primary/5", justRead && "notice-just-read")}>
    <div role="cell" className="flex min-w-0 items-center gap-3">
      {inbox ? <UnreadDot unread={unread} className="-mx-1" /> : null}
      <AreaIcon area={area} icon={icon} className={cn("transition-opacity duration-500", item.read && "opacity-60")} />
      <div className="min-w-0 flex-1">
        <Link href={href} title={item.title} onClick={onOpen} className={cn("block truncate underline-offset-4 after:absolute after:inset-0 after:content-[''] hover:text-primary focus-visible:underline", item.read ? "text-muted-foreground" : "font-semibold")}>{item.title}</Link>
        {/* One line under the name, also when it has been put off, so no row under it moves. */}
        {until ? <p role="status" className="truncate text-xs text-muted-foreground" data-testid="task-notification-snoozed">{comesBack(until)}</p>
          : <p className="truncate text-xs text-muted-foreground" title={item.detail}>{noticeLabel(item)}{item.detail ? <> · <span data-testid="task-notification-detail">{item.detail}</span></> : null}</p>}
        <AlarmButtons item={item} reload={reload} />
      </div>
    </div>
    <div role="cell" className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs max-@2xl:col-start-1 max-@2xl:empty:hidden"><NoticeMarks item={item} today={today} /></div>
    <div role="cell" className="text-xs text-muted-foreground max-@2xl:col-start-1 max-@2xl:empty:hidden">{item.dueDate ? <><span className="block max-@2xl:inline">{dateLabel(item.kind)}</span> <time className="tabular-nums text-foreground" dateTime={item.dueDate}>{item.dueDate}</time></> : null}</div>
    <div role="cell" className="relative z-10 flex items-center justify-end max-@2xl:col-start-2 max-@2xl:row-start-1">
      {snooze ? until ? <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground" disabled={snooze.busy} onClick={snooze.onUndo} title="Ångra" aria-label={`Ångra: ${item.title}`} data-testid="task-notification-unsnooze"><Undo2 /></Button>
        : <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground" disabled={snooze.busy} onClick={snooze.onSnooze} title={`${SNOOZE_LABEL}. ${SNOOZE_HINT}`} aria-label={`${SNOOZE_LABEL}: ${item.title}`} data-testid="task-notification-snooze"><AlarmClock /></Button> : null}
    </div>
  </div>;
}

/** One notice as a card; the same in Local and Cloud. */
function NoticeCard({ item, today, reload, inbox, onOpen, justRead, marks, snooze }: NoticeProps) {
  const unread = isUnread({ item, inbox });
  // Förhandsvisning (2026-12-21): the card shows the notice beside the list; Öppna in the pane goes to its page. Without room, or turned off, the card opens the page.
  const { href, frame } = useNoticeLink(item);
  const markable = Boolean(marks?.ids.includes(item.id));
  return <li {...frame} className={cn("relative rounded-xl border bg-card p-3.5 transition-colors hover:bg-muted/40", markable && "pl-12", item.urgent && "border-red-300 dark:border-red-800", unread && "bg-[color-mix(in_srgb,var(--primary)_6%,var(--card))]", justRead && "notice-just-read")}>
    {/* Markera flera (2026-12-21 and 2026-12-22): the box is the card's only control for read, unread and Ta bort; the buttons are in the list's head. */}
    {marks && markable ? <div className="absolute left-0 top-0"><MarkBox marks={marks} id={item.id} name={item.title} /></div> : null}
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      {inbox ? <UnreadDot unread={unread} /> : null}
      <span className="text-muted-foreground">{noticeLabel(item)}</span>
      <NoticeMarks item={item} today={today} />
    </div>
    {/* The whole card opens the notice (ärende #47): the title's link covers the card; the buttons on it lie above. */}
    <Link href={href} onClick={onOpen} className={cn("mt-1.5 block break-words text-sm underline-offset-4 after:absolute after:inset-0 after:rounded-xl after:content-[''] hover:underline", item.read ? "text-muted-foreground" : "font-semibold text-primary")}>{item.title}</Link>
    {item.detail && <p className="mt-1 break-words text-sm text-muted-foreground" data-testid="task-notification-detail">{item.detail}</p>}
    <AlarmButtons item={item} reload={reload} />
    {item.dueDate && <p className="mt-1 text-xs text-muted-foreground">{dateLabel(item.kind)} <time dateTime={item.dueDate}>{item.dueDate}</time></p>}
    {/* The same row before and after the press, so nothing under it moves; the notice itself is not solved by it. */}
    {snooze ? <div className="relative z-10 mt-2 flex min-h-7 w-fit flex-wrap items-center gap-2 max-sm:min-h-11">
      {snooze.until ? <><span role="status" className="text-xs text-muted-foreground" data-testid="task-notification-snoozed">{comesBack(snooze.until)}</span>
        <Button type="button" variant="ghost" size="sm" className="max-sm:min-h-11" disabled={snooze.busy} onClick={snooze.onUndo} aria-label={`Ångra: ${item.title}`} data-testid="task-notification-unsnooze">Ångra</Button></>
        : <Button type="button" variant="outline" size="sm" className="max-sm:min-h-11" disabled={snooze.busy} onClick={snooze.onSnooze} title={SNOOZE_HINT} aria-label={`${SNOOZE_LABEL}: ${item.title}`} data-testid="task-notification-snooze"><AlarmClock />{SNOOZE_LABEL}</Button>}
    </div> : null}
  </li>;
}

/** Notislistan in Cloud (beslut 4): the tab and the state are the server's, one page at a time; the marks are the person's own. */
function useNotificationList(feed: TaskNotificationFeed, sort: NotificationSort) {
  const [tab, setTab] = useAddressEntryState<NotificationTab>("notifications.tab", "tab", parseNotificationTab, "mine");
  const [state, setState] = useAddressEntryState<NotificationState>("notifications.state", "state", (raw) => NOTIFICATION_STATES.includes(raw as NotificationState) ? raw as NotificationState : null, "all");
  const [query, setQuery] = useEntryState("notifications.q", "");
  const search = useSearchText(query, 300);
  const [limit, setLimit] = useState(NOTIFICATION_PAGE);
  const [answer, setAnswer] = useState<(NotificationListAnswer & { key: string }) | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const key = `${tab}|${state}|${sort}|${search}`;
  // The feed reads again every minute: a change it finds shows here too.
  const stamp = `${feed.counts?.bell ?? ""}|${feed.counts?.mineRead ?? ""}|${feed.counts?.teamUnread ?? ""}`;
  useEffect(() => {
    if (feed.local) return;
    const controller = new AbortController();
    void api<NotificationListAnswer>(`/api/task-notifications?${new URLSearchParams({ tab, state, limit: String(limit), ...(sort === "important" ? {} : { sort }), ...(search ? { q: search } : {}) })}`, { signal: controller.signal, cache: "no-store" })
      .then((data) => { if (!controller.signal.aborted) { setAnswer({ ...data, key: `${tab}|${state}|${sort}|${search}` }); setError(""); } })
      .catch((cause) => { if (!controller.signal.aborted) setError((cause as Error).message); });
    return () => controller.abort();
  }, [feed.local, tab, state, sort, search, limit, refresh, stamp]);
  const { reload: reloadFeed } = feed;
  const reload = useCallback(() => { setRefresh((value) => value + 1); reloadFeed(); }, [reloadFeed]);
  const send = useCallback(async <T,>(input: Record<string, string | readonly string[]>): Promise<T | null> => {
    setBusy(true);
    try { const result = await api<T>("/api/task-notifications", { method: "POST", body: JSON.stringify(input) }); setError(""); reload(); return result; }
    catch (cause) { setError((cause as Error).message); return null; }
    finally { setBusy(false); }
  }, [reload]);
  const post = useCallback(async (input: Record<string, string | readonly string[]>) => (await send(input)) !== null, [send]);
  const markRead = useCallback((id: string) => post({ action: "read", id }), [post]);
  return {
    tab, state, busy, error, reload, key, limit, query,
    setQuery: (value: string) => { setQuery(value); setLimit(NOTIFICATION_PAGE); },
    /** The list is narrowed by a search, so Läs alla would also read what is not shown. */
    searching: Boolean(search || query.trim()),
    answer: answer && answer.key === key ? answer : null,
    /** The latest answer of any tab: "Kräver åtgärd" and the counts stay on the screen while another tab is read. */
    latest: answer,
    canTeam: answer?.canTeam ?? false,
    chooseTab: (value: NotificationTab) => { setTab(value); setLimit(NOTIFICATION_PAGE); },
    chooseState: (value: NotificationState) => { setState(value); setLimit(NOTIFICATION_PAGE); },
    markRead,
    markAll: () => post({ action: "read_all", tab }),
    /** Markera som läst, Markera som oläst and Ta bort on the marked rows; a refusal is thrown, so the list's marks say it (useListMarks). */
    mark: async (action: "read_many" | "unread_many" | "hide", ids: readonly string[]) => {
      setBusy(true);
      try { const result = await api<MarkAnswer>("/api/task-notifications", { method: "POST", body: JSON.stringify({ action, ids }) }); setError(""); return result; }
      finally { setBusy(false); reload(); }
    },
    /** The phone's Ta bort lästa. */
    hide: (ids: readonly string[]) => post({ action: "hide", ids }),
    /** Påminn om 7 dagar: the day it comes back; null when it was refused (the reason stands on the page). */
    snooze: async (id: string) => (await send<{ until: string | null }>({ action: "snooze", id }))?.until ?? null,
    unsnooze: (id: string) => post({ action: "unsnooze", id }),
    more: () => setLimit((current) => Math.min(NOTIFICATION_MAX, current + NOTIFICATION_PAGE)),
  };
}
type NotificationList = ReturnType<typeof useNotificationList>;
/** The server's answer to the marked rows (app/api/task-notifications/route.ts). */
type MarkAnswer = { done: string[]; missing: string[]; refused: string[] };
const outcomeOf = (answer: MarkAnswer, refused: readonly string[] = []): BulkOutcome => ({ ok: answer.done.length,
  failed: [...answer.missing.map((id) => ({ id, reason: NOTICE_GONE })), ...[...refused, ...answer.refused].map((id) => ({ id, reason: HIDE_REFUSED }))] });
const NOTICE_NOUN: [string, string] = ["notis", "notiser"];
/** Opening a row reads it, except what requires action: read is not done, so it stays on top until it is solved or marked. */
const opensAsRead = (item: TaskNotification) => !item.read && !requiresAction(item);
const canMarkAll = (counts: NotificationCounts | undefined, tab: NotificationTab) => Boolean(tab === "mine" ? counts?.mineUnread : counts?.teamUnread);

/** The page's sections, each with its heading, in the table or as cards. `complete`: everything is read, so a heading may say how many. */
function NoticeSections({ items, complete, view, held, notice, marks, head }: { items: readonly TaskNotification[]; complete: boolean; view: "rows" | "cards"; held?: HeldRows["sections"]; notice: (item: TaskNotification) => NoticeProps;
  /** Cloud: Markera flera – the boxes and the head with Markera alla and the buttons (components/list-marks.tsx). */ marks?: ListMarks; head?: ReactNode }) {
  const sections = notificationsBySection(items, held);
  const heading = (section: { key: string; label: string; items: readonly unknown[] }) => <h2 id={`notifications-${section.key}`} className={view === "rows" ? "text-xs font-semibold" : "text-sm font-semibold"}>{section.label}{complete ? ` (${section.items.length})` : ""}</h2>;
  if (!sections.length) return null;
  if (view === "rows") return <ListTable fluid label="Notiser" testId="notifications-table" grid={NOTICE_GRID} columns={NOTICE_COLUMNS} marks={head}>
    {sections.map((section) => <div key={section.key} className="divide-y" data-testid={`notifications-${section.key}`}>
      <div role="row" className="bg-muted/50 px-4 py-2"><div role="cell">{heading(section)}</div></div>
      {section.items.map((item) => <MarkRow key={item.id} marks={marks} id={item.id} name={item.title}><NoticeRow {...notice(item)} /></MarkRow>)}
    </div>)}
  </ListTable>;
  return <>{head}{sections.map((section) => <section key={section.key} className="space-y-2.5" aria-labelledby={`notifications-${section.key}`} data-testid={`notifications-${section.key}`}>
    {heading(section)}
    {/* As many columns as the list's own width holds: beside the preview it is narrower than the window says. */}
    <div className="@container" data-list-cards=""><ul className="grid items-start gap-3 @3xl:grid-cols-2 @min-[86rem]:grid-cols-3" aria-label={section.label}>{section.items.map((item) => <NoticeCard key={item.id} {...notice(item)} />)}</ul></div>
  </section>)}</>;
}

export function TaskNotifications({ feed, personId = "" }: { feed: TaskNotificationFeed; /** Whose choice of Förhandsvisning this is; Local has none. */ personId?: string }) {
  const native = useNativeMode();
  return feed.local ? <LocalNotifications feed={feed} native={native} /> : <CloudNotifications feed={feed} native={native} personId={personId} />;
}


/** Local: one person in the open file, so there are no tabs and no read marks. Computed in the browser without network calls. */
function LocalNotifications({ feed, native }: { feed: TaskNotificationFeed; native: boolean }) {
  const [visibleCount, setVisibleCount] = useState(20);
  const prefs = useListPrefs("notices", "", { sorts: NOTIFICATION_SORTS });
  const [query, setQuery] = useEntryState("notifications.q", "");
  const { items, today, error, reload } = feed;
  const found = useMemo(() => items ? sortNotices(items.filter((item) => noticeMatches(item, query)), prefs.sort) : null, [items, query, prefs.sort]);
  const showMore = () => setVisibleCount((count) => count + 20);
  if (native) return <NativeNotifications feed={feed} visibleCount={visibleCount} total={items?.length ?? 0} onMore={showMore} />;
  return <section className="space-y-5">
    <PageHeader title="Notiser" description="Det som väntar på dig i den öppna filen." />
    <ListFilterBar testId="notifications" label="Sök och sortera notiser" search={{ ...SEARCH, value: query, onChange: setQuery }}
      sort={{ value: prefs.sort, options: SORT_OPTIONS, onChange: prefs.setSort }} view={{ value: prefs.view, onChange: prefs.setView }} />
    {error ? <p role="alert" className="notice text-destructive">{error}</p> : !found ? <p role="status">Hämtar notiser…</p> : <>
      {found.length ? null : <p role="status" className="text-sm text-muted-foreground">{items?.length ? "Inget matchar sökningen." : "Inga aktuella notiser."}</p>}
      <NoticeSections items={found.slice(0, visibleCount)} complete={visibleCount >= found.length} view={prefs.view} notice={(item) => ({ item, today, reload })} />
      {found.length ? <ShowMore always shown={Math.min(visibleCount, found.length)} total={found.length} onMore={showMore} label="Visa fler notiser" noun="notiser" testId="notifications-more" /> : null}
    </>}
  </section>;
}

/** The rows shown, read or put off on this visit, for the tab and state they stood in, with their section and the order of the list then. */
type HeldRows = { view: string; items: TaskNotification[]; order: string[]; sections: Record<string, NotificationSection> };
/** What was made read (true) or unread (false), and removed, on this visit to one tab, filter, sort and search. */
type Changes = { view: string; read: Record<string, boolean>; removed: string[] };

function CloudNotifications({ feed, native, personId }: { feed: TaskNotificationFeed; native: boolean; personId: string }) {
  const prefs = useListPrefs("notices", personId, { sorts: NOTIFICATION_SORTS });
  const list = useNotificationList(feed, native ? "important" : prefs.sort);
  const { answer, latest, tab, state, key: view } = list;
  const [confirm, confirmElement] = useConfirm();
  const [kept, setKept] = useState<HeldRows>({ view, items: [], order: [], sections: {} });
  // What the person read, marked or removed on this visit: shown at once, before the server's list has come back (2026-12-22).
  const [changes, setChanges] = useState<Changes>({ view, read: {}, removed: [] });
  const order = useRef<string[]>([]);
  // In Alla a row that is read, marked or shown beside the list stays exactly where it is until another tab or filter is chosen (
  // 2026-12-21). Oläst and Läst are filters (2026-12-22): there a row that is no longer unread, or read, leaves the list.
  const hold = useCallback((items: readonly TaskNotification[]) => setKept((current) => {
    const same = current.view === view ? current : { view, items: [], order: [], sections: {} };
    const fresh = items.filter((item) => !same.items.some((candidate) => candidate.id === item.id));
    if (!fresh.length) return current;
    return { view, items: [...same.items, ...fresh], order: fresh.every((item) => same.order.includes(item.id)) ? same.order : order.current,
      sections: { ...same.sections, ...Object.fromEntries(fresh.map((item) => [item.id, notificationSection(item)])) } };
  }), [view]);
  const change = useCallback((ids: readonly string[], read: boolean | null) => setChanges((now) => {
    const same = now.view === view ? now : { view, read: {}, removed: [] };
    const next = { ...same.read };
    for (const id of ids) { if (read === null) delete next[id]; else next[id] = read; }
    return { ...same, read: next };
  }), [view]);
  const readRows = useCallback(async (items: readonly TaskNotification[], send: () => Promise<boolean>) => {
    const ids = items.filter((item) => !item.read).map((item) => item.id);
    hold(items);
    change(ids, true);
    const done = await send();
    if (!done) change(ids, null);
    return done;
  }, [hold, change]);
  const { markRead } = list;
  const tried = useRef(new Set<string>()); // once per notice and visit beside the list: a refused mark is not sent over and over
  // The notices shown beside the list on this visit, so the pane keeps showing one that left Oläst when it was read.
  const [beside, setBeside] = useState<Record<string, TaskNotification>>({});
  // Opening a notice reads it, as in an inbox, except what requires action: read is not done, so that one is marked by choice. A press
  // on the row reads it again after Markera som oläst; the pane showing it again (a new filter, a fresh list) does not.
  const opened = useCallback((item: TaskNotification, press = false) => {
    // Only a row that stands in this list keeps its place: the pane showing it again for another filter does not put it on top.
    if (order.current.includes(item.id)) hold([item]);
    setBeside((now) => now[item.id] ? now : { ...now, [item.id]: item });
    if (!opensAsRead(item) || (!press && tried.current.has(item.id))) return;
    tried.current.add(item.id);
    void readRows([item], () => markRead(item.id));
  }, [hold, readRows, markRead]);
  const current = answer ?? latest;
  // What requires action comes with Oläst and Alla; under Läst there are only the tab's read rows. While another tab is read the last answer stands.
  const listed = useMemo(() => current ? [...(state === "read" ? [] : current.required), ...current.items] : [], [current, state]);
  // Påminn om 7 dagar: the card stays where it is with Ångra until another tab is chosen or the page is left, although the server's list has let it go.
  const [putOff, setPutOff] = useState<Record<string, string>>({});
  const mine = changes.view === view ? changes : null;
  const answered = Boolean(answer);
  const rows = useMemo(() => {
    const read = mine?.read ?? {}, removed = mine?.removed ?? [];
    const fromServer = listed.filter((item) => !removed.includes(item.id));
    const held = (kept.view === view ? kept.items : []).filter((item) => !removed.includes(item.id) && (state === "all" || putOff[item.id]));
    let result = fromServer;
    if (held.length) {
      const byId = new Map(fromServer.map((item) => [item.id, item]));
      // No longer in the server's list and not put off: it has been read (on the thing's own page).
      const rowsHeld = held.map((item) => byId.get(item.id) ?? (putOff[item.id] ? item : { ...item, read: true }));
      result = withHeldRows(fromServer.filter((item) => !held.some((candidate) => candidate.id === item.id)), rowsHeld, kept.order);
    }
    const shown = result.map((item) => item.id in read && read[item.id] !== Boolean(item.read) ? { ...item, read: read[item.id] } : item);
    // While another filter's answer is on its way the last list stands as it is, so it never blinks empty.
    return answered ? inState(shown, state, (item) => Boolean(putOff[item.id])) : shown;
  }, [listed, kept, view, putOff, mine, state, answered]);
  useEffect(() => { order.current = rows.map((item) => item.id); }, [rows]);
  // Markera flera (2026-12-21 and 2026-12-22, som i e-posten): a box on every notice and, once in the list's head, Markera som läst,
  // Markera som oläst and Ta bort for one or several. Never a button on each row.
  const { marks, marked, busy: marking, run } = useListMarks({ items: rows, idOf: (item) => item.id, nameOf: (item) => item.title });
  const snoozeOf = (item: TaskNotification): Snooze | null => !canSnooze(item) ? null : {
    until: putOff[item.id] ?? null, busy: list.busy,
    onSnooze: () => { hold([item]); void list.snooze(item.id).then((until) => { if (until) setPutOff((before) => ({ ...before, [item.id]: until })); }); },
    onUndo: () => void list.unsnooze(item.id).then((done) => { if (done) setPutOff(({ [item.id]: _back, ...rest }) => { void _back; return rest; }); }),
  };
  if (native) return <NativeCloudNotifications list={list} today={feed.today} rows={rows} snoozeOf={snoozeOf} />;
  const counts = latest?.counts;
  // Oläst, Läst and Alla say at once what a change did, and the server's next answer confirms it.
  const states = current ? statesAfter(current.states, listed, mine?.read ?? {}, mine?.removed ?? []) : null;
  const gone = listed.filter((item) => !rows.some((row) => row.id === item.id)).length;
  const total = current ? Math.max(rows.length, current.total + (state === "read" ? 0 : current.requiredTotal) - gone) : 0;
  const complete = Boolean(answer) && rows.length >= total;
  const markAll = () => void readRows(rows.filter((item) => !item.read && !requiresAction(item)), list.markAll);
  const markMarked = (read: boolean) => void run({ confirm, noun: NOTICE_NOUN, done: read ? ["markerad som läst", "markerade som lästa"] : ["markerad som oläst", "markerade som olästa"],
    work: async (ids) => {
      const targets = rows.filter((item) => ids.includes(item.id) && Boolean(item.read) !== read);
      hold(targets);
      change(targets.map((item) => item.id), read);
      try { return outcomeOf(await list.mark(read ? "read_many" : "unread_many", ids)); }
      catch (cause) { change(targets.map((item) => item.id), null); throw cause; }
    } });
  const removable = marked.filter(canHide);
  const removeMarked = () => void run({ confirm, noun: NOTICE_NOUN,
    question: removable.length === 1 ? { title: "Ta bort notisen?", message: `”${removable[0]!.title}” försvinner bara ur din egen lista. Det den handlar om finns kvar och ändras inte. Händer något nytt med den kommer den tillbaka.`, confirmLabel: "Ta bort", tone: "danger" }
      : { title: `Ta bort ${removable.length} notiser?`, message: "De försvinner bara ur din egen lista. Det de handlar om finns kvar och ändras inte. Händer något nytt med en av dem kommer den tillbaka.", list: markedNames(removable.map((item) => item.title)), confirmLabel: "Ta bort", tone: "danger" },
    work: async (ids) => {
      const allowed = ids.filter((id) => removable.some((item) => item.id === id));
      const answer = allowed.length ? await list.mark("hide", allowed) : { done: [], missing: [], refused: [] };
      return outcomeOf(answer, ids.filter((id) => !allowed.includes(id)));
    },
    after: (removed) => {
      setChanges((now) => { const same = now.view === view ? now : { view, read: {}, removed: [] }; return { ...same, removed: [...same.removed, ...removed] }; });
      setKept((now) => ({ ...now, items: now.items.filter((item) => !removed.includes(item.id)) }));
    } });
  const busy = list.busy || marking;
  const nothing = markFirst("notiser");
  const head = listMarksHead({ marks, testId: "notifications", cards: prefs.view === "cards", actions: <>
    <MarkedButton icon={MailOpen} busy={busy} reason={!marked.length ? nothing : marked.some((item) => !item.read) ? null : "De markerade notiserna är redan lästa."} onClick={() => markMarked(true)} testId="notifications-read-marked">Markera som läst</MarkedButton>
    <MarkedButton icon={Mail} busy={busy} reason={!marked.length ? nothing : marked.some((item) => item.read) ? null : "De markerade notiserna är redan olästa."} onClick={() => markMarked(false)} testId="notifications-unread-marked">Markera som oläst</MarkedButton>
    <MarkedButton danger busy={busy} reason={!marked.length ? nothing : removable.length ? null : HIDE_REFUSED} onClick={removeMarked} testId="notifications-hide-marked">Ta bort</MarkedButton>
  </> });
  const notice = (item: TaskNotification): NoticeProps => ({ item, today: latest?.today ?? feed.today, reload: list.reload, inbox: true, marks, snooze: snoozeOf(item),
    onOpen: () => opened(item, true), justRead: mine?.read[item.id] === true });
  return <ListSplit list="notices" personId={personId} pane={(open) => {
    const id = noticePreviewId(open.href);
    const found = [...rows, ...kept.items].find((candidate) => candidate.id === id) ?? beside[id] ?? null;
    const item = found && mine && id in mine.read && mine.read[id] !== Boolean(found.read) ? { ...found, read: mine.read[id] } : found;
    return <NoticePreview open={open} item={item} label={item ? noticeLabel(item) : ""} dateLabel={item ? dateLabel(item.kind) : ""} waiting={!answer} onShown={opened} />;
  }}><section className="space-y-5">
    {/* Notiser som listsida (2026-12-21): Till mig and Teamet are tabs in the heading's band, and under it the ordinary filter row.
        No Uppdatera button (punkt 7): the feed reads again every minute, when the tab is shown and when the window gets focus. */}
    <PageHeader title="Notiser" description="Det som väntar på dig och teamet." tabRow={list.canTeam ? <NoticeTabs tab={tab} counts={counts} onSelect={list.chooseTab} /> : undefined}
      actions={<Button type="button" variant="outline" disabled={list.busy || state === "read" || list.searching || !canMarkAll(counts, tab)} title={list.searching ? "Rensa sökningen för att läsa alla." : undefined} onClick={markAll} data-testid="notifications-read-all">Läs alla</Button>} />
    <div className="space-y-5" {...(list.canTeam ? { role: "tabpanel", id: "notifications-panel", "aria-labelledby": `notifications-tab-${tab}` } : {})}>
    {list.error ? <p role="alert" className="notice text-destructive">{list.error}</p> : null}
    <ListFilterBar testId="notifications" label="Sök och filtrera notiser"
      chips={{ label: "Oläst eller läst", value: state, onChange: list.chooseState, testId: "notifications-state", chips: NOTIFICATION_STATES.map((value) => ({ value, label: NOTIFICATION_STATE_LABEL[value], count: states?.[value] ?? null })) }}
      search={{ ...SEARCH, value: list.query, onChange: list.setQuery }}
      sort={{ value: prefs.sort, options: SORT_OPTIONS, onChange: prefs.setSort }} view={{ value: prefs.view, onChange: prefs.setView }} />
    {!current ? <p role="status" className="text-sm text-muted-foreground">Hämtar notiser…</p> : <>
      {rows.length || !answer ? null : <p role="status" className="text-sm text-muted-foreground" data-testid="notifications-empty">{list.searching ? "Inget matchar sökningen." : NOTHING[state]}</p>}
      <NoticeSections items={rows} complete={complete} view={prefs.view} held={kept.view === view ? kept.sections : undefined} notice={notice} marks={marks} head={head} />
      {rows.length ? <ShowMore always shown={rows.length} total={total} hasMore={rows.length < total && list.limit < NOTIFICATION_MAX} onMore={list.more} label="Visa fler notiser" noun="notiser" testId="notifications-more" /> : null}
    </>}
    </div>
    {confirmElement}
  </section></ListSplit>;
}
const NOTHING: Record<NotificationState, string> = { unread: "Inget nytt.", read: "Inget läst ännu.", all: "Inga notiser." };

/** Till mig and Teamet in the heading's band, each with what is unread; only for whoever may see the team's. */
function NoticeTabs({ tab, counts, onSelect }: { tab: NotificationTab; counts: NotificationCounts | undefined; onSelect: (tab: NotificationTab) => void }) {
  const mine = counts ? notificationTabCount(counts, "mine") : null, team = counts ? notificationTabCount(counts, "team") : null;
  const tabs = useMemo(() => [{ key: "mine" as const, label: NOTIFICATION_TAB_LABEL.mine, icon: User, count: mine }, { key: "team" as const, label: NOTIFICATION_TAB_LABEL.team, icon: Users, count: team }], [mine, team]);
  return <InPageTabs label="Vems notiser" tabs={tabs} current={tab} onSelect={onSelect} idBase="notifications" testId="notifications-tabs" tabTestId={(key) => `notifications-tab-${key}`} />;
}

/** A notification's dot: red late or urgent, orange soon, blue the rest (the same as on Hem). */
export function noticeDot(item: Pick<TaskNotification, "urgent" | "deadline" | "needsAction">): TypeKey {
  if (item.urgent || item.deadline === "OVERDUE" || item.needsAction) return "work-order";
  if (item.deadline === "DUE_SOON") return "risk";
  return "notice";
}
/** What the notification is, in a few words ("Förfallen", "Tilldelad dig"), for the row's small line. */
function noticeState(item: TaskNotification, today: string) {
  if (item.deadline) return item.kind === "ROUND" ? item.deadline === "OVERDUE" ? "Missad eller inte klar" : "Ska göras i dag" : item.deadline === "OVERDUE" ? "Förfallen" : item.dueDate === today ? "Förfaller i dag" : "Snart förfallande";
  if (item.kind === "FOLLOW_UP") return "Följ upp";
  return item.needsAction ? "Behöver åtgärdas" : "";
}

/**
 * Notiser at level 1 on a phone (2026-10-09): a large title (no Uppdatera: the feed reads again by itself), then the notifications as rows in two
 * groups – what is late or urgent first, then the rest – each with its dot, the task, what it is and the date; a row opens
 * the task. The long explanation is left out; the e-mail and push choice is one row to Mina inställningar → Notiser.
 */
function NativeNotifications({ feed, visibleCount, total, onMore }: { feed: TaskNotificationFeed; visibleCount: number; total: number; onMore: () => void }) {
  const { items, today, error } = feed;
  useNativeTopBar({ title: "Notiser", back: { label: "Hem" } });
  const shown = (items ?? []).slice(0, visibleCount);
  return <NativePage testId="native-notifications">
    <NativeLargeTitle inBar subtitle={items ? total ? `${total} aktuella` : "Inga aktuella notiser" : undefined}>Notiser</NativeLargeTitle>
    {error ? <ListGroup><ListEmpty><span className="text-destructive" role="alert">{error}</span></ListEmpty></ListGroup>
      : !items ? <ListGroup><ListEmpty>Hämtar notiser…</ListEmpty></ListGroup>
      : !items.length ? <ListGroup><ListEmpty>Inget väntar på dig just nu.</ListEmpty></ListGroup> : <>
        {notificationsBySection(shown).map((section) => <ListGroup key={section.key} title={section.label} testId={`native-notifications-${section.key}`}>{section.items.map((item) => <NativeNoticeRow key={item.id} item={item} today={today} />)}</ListGroup>)}
        {(items.length > visibleCount || (items.length < total && items.length < NOTIFICATION_MAX)) ? <ListGroup><ListRow title={<span className="text-primary">Visa fler notiser</span>} chevron={false} onClick={onMore} /></ListGroup> : null}
      </>}
  </NativePage>;
}

function NativeNoticeRow({ item, today, onOpen, snooze }: { item: TaskNotification; today: string; onOpen?: () => void; snooze?: Snooze | null }) {
  return <ListRow dot={noticeDot(item)} title={item.title} twoLines href={nativeNoticeHref(item.href)} testId="task-notification" onClick={onOpen}
    className={item.read ? "text-muted-foreground [&>span[aria-hidden]]:opacity-30" : undefined}
    accessory={!snooze ? undefined : snooze.until ? <Button type="button" variant="ghost" className="min-h-11" disabled={snooze.busy} onClick={snooze.onUndo} aria-label={`Ångra: ${item.title}`} data-testid="task-notification-unsnooze">Ångra</Button>
      : <Button type="button" variant="ghost" size="icon" className="size-11 text-muted-foreground" disabled={snooze.busy} onClick={snooze.onSnooze} title={SNOOZE_LABEL} aria-label={`${SNOOZE_LABEL}: ${item.title}`} data-testid="task-notification-snooze"><AlarmClock /></Button>}
    subtitle={snooze?.until ? comesBack(snooze.until) : [noticeLabel(item), noticeState(item, today), item.detail, item.dueDate ? `${dateLabel(item.kind)} ${listDate(item.dueDate)}` : ""].filter(Boolean).join(" · ")}
    pill={item.urgent ? { label: "Akut", tone: "danger" } : !item.read && (item.kind === "ASSIGNED" || item.kind === "QUOTE" || item.kind === "OBSTACLE" || item.kind === "MACHINE_ALARM" || item.kind === "MACHINE_NOTE" || item.kind === "COMMENT" || item.kind === "NEWS") ? { label: "Oläst", tone: "info" } : null} />;
}

/** Notislistan at level 1 on a phone (beslut 4): "Kräver åtgärd" first, the same choices as segmented controls, a row reads when it is opened. */
function NativeCloudNotifications({ list, today, rows, snoozeOf }: { list: NotificationList; today: string; rows: readonly TaskNotification[]; snoozeOf: (item: TaskNotification) => Snooze | null }) {
  const { answer, latest, tab, state } = list;
  useNativeTopBar({ title: "Notiser", back: { label: "Hem" } });
  const counts = latest?.counts;
  const open = (item: TaskNotification) => opensAsRead(item) ? () => void list.markRead(item.id) : undefined;
  const shownToday = latest?.today ?? today;
  const shown = answer ?? latest;
  // Ta bort lästa (#66): on a phone the read rows shown go at once, after a question.
  const [confirm, confirmElement] = useConfirm();
  const hideRead = async () => {
    const ids = rows.filter((item) => item.read).map((item) => item.id);
    if (!ids.length || !(await confirm({ title: ids.length === 1 ? "Ta bort notisen?" : `Ta bort ${ids.length} lästa notiser?`, message: "De försvinner bara ur din egen lista. Arbetsordern, larmet eller kommentaren finns kvar.", confirmLabel: "Ta bort", tone: "danger" }))) return;
    await list.hide(ids);
  };
  return <NativePage testId="native-notifications">
    <NativeLargeTitle inBar subtitle={counts ? counts.bell ? `${counts.bell} nya` : "Inget nytt" : undefined}>Notiser</NativeLargeTitle>
    {list.error ? <ListGroup><ListEmpty><span className="text-destructive" role="alert">{list.error}</span></ListEmpty></ListGroup> : null}
    <div className="space-y-2 pt-3">
      <NativeSearch value={list.query} onChange={list.setQuery} label={SEARCH.label} />
      {list.canTeam ? <NativeSegmented label="Vems notiser" value={tab} onChange={list.chooseTab} options={NOTIFICATION_TABS.map((key) => [key, NOTIFICATION_TAB_LABEL[key]] as const)} testId="notifications-tabs" /> : null}
      <NativeSegmented label="Oläst eller läst" value={state} onChange={list.chooseState} options={NOTIFICATION_STATES.map((key) => [key, NOTIFICATION_STATE_LABEL[key]] as const)} testId="notifications-state" />
    </div>
    {!shown ? <ListGroup><ListEmpty>Hämtar notiser…</ListEmpty></ListGroup>
      : !rows.length ? <ListGroup><ListEmpty>{list.searching ? "Inget matchar sökningen." : state === "unread" ? "Inget väntar på dig just nu." : NOTHING[state]}</ListEmpty></ListGroup>
      : notificationsBySection(rows).map((section) => <ListGroup key={section.key} title={section.label} testId={`native-notifications-${section.key}`}>{section.items.map((item) => <NativeNoticeRow key={item.id} item={item} today={shownToday} onOpen={open(item)} snooze={snoozeOf(item)} />)}</ListGroup>)}
    {shown && shown.items.length < shown.total && list.limit < NOTIFICATION_MAX ? <ListGroup><ListRow title={<span className="text-primary">Visa fler notiser</span>} chevron={false} onClick={list.more} /></ListGroup> : null}
    {answer ? <ListGroup footer="Det som kräver åtgärd kommer också med e-post och push.">
      {state !== "read" && !list.searching && canMarkAll(counts, tab) ? <ListRow title={<span className="text-primary">Läs alla</span>} chevron={false} onClick={() => void list.markAll()} testId="notifications-read-all" /> : null}
      {state === "read" && rows.length ? <ListRow title={<span className="text-destructive">Ta bort lästa</span>} chevron={false} onClick={() => void hideRead()} testId="notifications-hide-read" /> : null}
      <ListRow type="notice" icon={Mail} title="E-post och push" subtitle="Välj själv i Mina inställningar" href="/?view=settings&step=notices" testId="native-notifications-channels" />
    </ListGroup> : null}
    {confirmElement}
  </NativePage>;
}
