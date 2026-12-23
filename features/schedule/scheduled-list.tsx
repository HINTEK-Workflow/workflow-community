"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarClock, Check, Clock, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/features/kfid/api";
import { Panel, RowsSkeleton } from "@/features/kfid/ui";
import { indicatorBadge, indicatorText } from "@/features/workflow/indicator-tone";
import { ACTIVE_STATUSES, CHANNEL_LABEL, channelText, SCHEDULE_STATUS_LABEL, type ScheduledView, type ScheduleKind } from "@/lib/schedule/labels";
import { dayHeading, DEFAULT_RHYTHM, groupByDay, type Rhythm } from "@/lib/schedule/rhythm";
import type { GroupView } from "@/lib/schedule/groups-server";
import { checkText, failedText, nextParts, scheduleSummary, UPDATE_SAFE_TEXT, waitingText, type ScheduleCheck } from "@/lib/schedule/summary";
import { formatSwedish } from "@/lib/swedish-time";
import { useLoadEffect } from "@/lib/use-load-effect";
import { cn } from "@/lib/utils";
import { postPlan, ScheduleItemButtons, useScheduleActions } from "./schedule-actions";

export { postPlan };

/**
 * Schemalagt (2026-11-11): a target's scheduled publications with Ändra tid, Avbryt, Publicera nu and, for one changed after
 * it was scheduled, Godkänn – on Filmer (the films') and in Min webbsida (the open page's). Grouped by day (I dag, I morgon, Onsdag
 * 19 november), each row with the time, the channels as small marks, the title and the status. Every action is the server's to
 * allow; the buttons only ask (features/schedule/schedule-actions.tsx).
 *
 * Inlägg (2026-12-03, "otroligt klumpig och mycket att scrolla"): no panel there any more. One line at the top
 * (`ScheduleLine`: the next publication and, as filters, how many wait for approval or failed), and everything else in the post
 * tree, the calendar and the open post's own button row (features/meta/posts-page.tsx).
 */
const CLOCK = { hour: "2-digit", minute: "2-digit" } as const;
const postHref = (id: string) => `/?view=company_posts&post=${encodeURIComponent(id)}`;
const videoHref = (id: string) => `/?view=company_videos&video=${encodeURIComponent(id)}`;
/** The list is read again this often while the page is in front, so it follows the job (which publishes every five minutes). */
const REFRESH_MS = 60_000;

export function useScheduled<G = GroupView>(filter: { kind?: ScheduleKind; targetId?: string; /** Inlägg's shown period (Visa fler, 2026-12-06): its publications too, as `from=…&to=…`. */ period?: string } = {}) {
  const [items, setItems] = useState<ScheduledView[] | null>(null);
  const [rhythm, setRhythm] = useState<Rhythm>(DEFAULT_RHYTHM);
  // Grupper (2026-12-01): the company's groups come with Inlägg's whole list; the film groups with Filmer's (?kind=video, 2026-12-20).
  const [groups, setGroups] = useState<G[] | null>(null);
  // Ärende #14: when the schedule was last checked (Inlägg's whole list only).
  const [check, setCheck] = useState<ScheduleCheck | null>(null);
  const [error, setError] = useState("");
  const query = [new URLSearchParams({ ...(filter.kind ? { kind: filter.kind } : {}), ...(filter.targetId ? { target: filter.targetId } : {}) }).toString(), filter.period ?? ""].filter(Boolean).join("&");
  const load = useCallback(async () => {
    try {
      const answer = await api<{ items: ScheduledView[]; rhythm?: Rhythm; groups?: G[]; check?: ScheduleCheck }>(`/api/schedule${query ? `?${query}` : ""}`, { cache: "no-store" });
      setItems(answer.items); if (answer.rhythm) setRhythm(answer.rhythm); setGroups(answer.groups ?? []); setCheck(answer.check ?? null); setError("");
    } catch (cause) { setError((cause as Error).message); setItems((current) => current ?? []); setGroups((current) => current ?? []); }
  }, [query]);
  useLoadEffect(load);
  // Ärende #14: what the job did while the page stood open shows without reloading – every minute while the page is in front, and
  // at once when one comes back to it.
  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") void load(); };
    const timer = window.setInterval(again, REFRESH_MS);
    document.addEventListener("visibilitychange", again);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", again); };
  }, [load]);
  return { items, rhythm, groups, check, error, reload: load, setItems };
}

const CHANNEL_MARK: Record<string, string> = { facebook: "f", instagram: "IG", facebook_story: "f·s", instagram_story: "IG·s", linkedin: "in", youtube: "YT" };

/** The channels as small marks with their names (Facebook, Instagram, LinkedIn; a globe for the website). */
export function ChannelMarks({ channels, className }: { channels: readonly string[]; className?: string }) {
  if (!channels.length) return null;
  return <span className={cn("inline-flex shrink-0 items-center gap-1", className)} aria-label={channelText(channels)} role="img">
    {channels.map((channel) => <span key={channel} title={CHANNEL_LABEL[channel] ?? channel} aria-hidden="true"
      className="inline-flex h-5 min-w-5 items-center justify-center rounded border bg-muted px-1 text-[10px] font-semibold leading-none text-muted-foreground">
      {channel === "website" ? <Globe className="size-3" /> : CHANNEL_MARK[channel] ?? channel.slice(0, 2)}</span>)}
  </span>;
}

/** Which posts the tree and the calendar show: all, or only those that wait for approval or failed (the top line's filters). */
export type ScheduleShow = "all" | "needs_approval" | "failed";

/**
 * Inlägg's one line at the top (2026-12-03): "Nästa: i kväll 21:00 · <inlägg> · kanaler", the items waiting for approval and
 * the failed ones as filters of the tree and the calendar, and when the schedule was last checked – in full only when it is late,
 * paused or failed; otherwise as the clock's time, the whole sentence for the screen reader and as the mark's title.
 */
export function ScheduleLine({ items, check, show, onShow, error, testId = "scheduled" }: {
  items: readonly ScheduledView[] | null; check: ScheduleCheck | null; show: ScheduleShow; onShow: (show: ScheduleShow) => void; error?: string; testId?: string;
}) {
  if (!items) return <div className="rounded-lg border bg-card px-3 py-2" data-testid={`${testId}-summary`}><RowsSkeleton rows={1} label="Hämtar det schemalagda…" /></div>;
  const summary = scheduleSummary(items);
  const now = new Date();
  const checked = checkText(check, now);
  const next = nextParts(summary, now);
  const toggle = (value: ScheduleShow) => onShow(show === value ? "all" : value);
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border bg-card px-3 py-2" data-testid={`${testId}-summary`}>
    <p className="flex min-w-0 flex-1 basis-64 items-center gap-2 text-sm" data-testid={`${testId}-summary-next`}>
      <CalendarClock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      {"text" in next ? <span className="min-w-0">{next.text}</span> : <span className="min-w-0 truncate">
        <span className="font-semibold">Nästa: {next.when}</span>
        {" · "}{next.item.kind === "post" ? <Link href={postHref(next.item.targetId)} scroll={false} className="font-medium hover:underline">{next.title}</Link>
          : next.item.kind === "video" ? <Link href={videoHref(next.item.targetId)} className="font-medium hover:underline">{next.title}</Link> : <span className="font-medium">{next.title}</span>}
        {next.channels ? <span className="text-muted-foreground"> · {next.channels}</span> : null}
      </span>}
    </p>
    {summary.waiting || summary.failed ? <div className="flex flex-wrap gap-1.5" role="group" aria-label="Visa bara">
      {summary.waiting ? <Button type="button" size="sm" variant={show === "needs_approval" ? "secondary" : "outline"} aria-pressed={show === "needs_approval"} onClick={() => toggle("needs_approval")} data-testid={`${testId}-summary-waiting`}>
        <Check />{waitingText(summary.waiting)}</Button> : null}
      {summary.failed ? <Button type="button" size="sm" variant={show === "failed" ? "secondary" : "outline"} aria-pressed={show === "failed"} className={indicatorText("danger")} onClick={() => toggle("failed")} data-testid={`${testId}-summary-failed`}>
        <AlertTriangle />{failedText(summary.failed)}</Button> : null}
    </div> : null}
    {checked.warning ? <p className={cn("basis-full text-xs font-medium", indicatorText("warning"))} role="status" data-testid={`${testId}-summary-check`}>
      <Clock className="mr-1 inline size-3 align-[-2px]" aria-hidden="true" />{checked.text} {UPDATE_SAFE_TEXT}</p>
      : <p className="text-xs text-muted-foreground" title={`${checked.text} ${UPDATE_SAFE_TEXT}`} data-testid={`${testId}-summary-check`}>
        <Clock className="mr-1 inline size-3 align-[-2px]" aria-hidden="true" /><span aria-hidden="true">{check?.at ? formatSwedish(check.at, CLOCK) : ""}</span>
        <span className="sr-only">{checked.text} {UPDATE_SAFE_TEXT}</span></p>}
    {error ? <p className="basis-full text-sm text-destructive" role="alert">{error}</p> : null}
  </div>;
}

export function ScheduledPanel({ items, error, onChanged, filter, rhythm, title = "Schemalagt", empty = "Inget är schemalagt.", testId = "scheduled" }: {
  items: ScheduledView[] | null; error?: string; onChanged: () => void | Promise<void>;
  /** Only this target's items (the list from the server is the company's). */
  filter?: { kind?: ScheduleKind; targetId?: string };
  /** The rhythm Ändra tid's suggestion uses. */
  rhythm?: Rhythm;
  title?: string; empty?: string; testId?: string;
}) {
  const actions = useScheduleActions({ items, rhythm, onChanged });
  const own = (items ?? []).filter((item) => (!filter?.kind || item.kind === filter.kind) && (!filter?.targetId || item.targetId === filter.targetId));
  const days = groupByDay(own, (item) => item.publishedAt ?? item.runAt);
  const today = new Date();

  return <Panel icon={CalendarClock} title={title} collapsible foldKey={testId} count={items ? own.filter((item) => (ACTIVE_STATUSES as readonly string[]).includes(item.status)).length : undefined}>
    {actions.element}
    <div className="space-y-3" data-testid={testId}>
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
      <section aria-label={title} className="space-y-1.5" data-testid={`${testId}-list`}>
        {!items ? <RowsSkeleton rows={2} label="Hämtar det schemalagda…" /> : !own.length ? <p className="text-sm text-muted-foreground" data-testid={`${testId}-empty`}>{empty}</p>
          : <div className="divide-y rounded-lg border">
            {days.map((day) => <section key={day.day} aria-label={dayHeading(day.at, today)} data-testid={`${testId}-day-${day.day}`}>
              <h4 className="bg-muted/40 px-3 py-1.5 text-xs font-semibold text-muted-foreground">{dayHeading(day.at, today)}</h4>
              <ul className="divide-y border-t">{day.items.map((item) => {
                const status = SCHEDULE_STATUS_LABEL[item.status] ?? SCHEDULE_STATUS_LABEL.scheduled;
                return <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3" data-testid={`${testId}-row-${item.id}`}>
                  <span className="w-12 shrink-0 text-sm font-semibold tabular-nums" data-testid={`${testId}-time-${item.id}`}>{formatSwedish(item.publishedAt ?? item.runAt, CLOCK)}</span>
                  <div className="min-w-0 flex-1 basis-52">
                    <div className="flex min-w-0 items-center gap-2">
                      <ChannelMarks channels={item.channels} />
                      {item.kind === "post" ? <Link href={postHref(item.targetId)} scroll={false} className="truncate text-sm font-medium hover:underline">{item.title || "Utan rubrik"}</Link>
                        : item.kind === "video" ? <Link href={videoHref(item.targetId)} className="truncate text-sm font-medium hover:underline">{item.title || "Utan titel"}</Link>
                        : <span className="truncate text-sm font-medium">{item.title || "Sidan"}</span>}
                      <span className={cn("inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-xs font-medium", indicatorBadge(status.tone))} data-testid={`${testId}-status-${item.id}`}>{status.label}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground"><Clock className="mr-1 inline size-3 align-[-2px]" aria-hidden="true" />
                      {channelText(item.channels)}{item.autoApproved ? ` · godkänd automatiskt av nyckeln ${item.autoApproved.key} ${formatSwedish(item.autoApproved.at, { dateStyle: "short", timeStyle: "short" })}` : item.scheduledByName ? ` · ${item.scheduledByName}` : ""}
                      {item.status === "scheduled" && item.attempts > 0 ? ` · försöker igen ${formatSwedish(item.nextAttemptAt, { timeStyle: "short" })}` : ""}</p>
                    {item.lastError && item.status !== "published" ? <p className={cn("mt-0.5 text-xs", item.status === "failed" ? "text-destructive" : "text-muted-foreground")}>{item.lastError}</p> : null}
                    {item.status === "needs_approval" ? <p className="mt-0.5 text-xs text-muted-foreground">{item.kind === "video" ? "Filmen har ändrats efter att den schemalades. Den laddas inte upp förrän ändringen är godkänd." : "Inlägget har ändrats efter att det schemalades. Det publiceras inte förrän ändringen är godkänd."}</p> : null}
                  </div>
                  <div className="flex flex-wrap gap-1.5 empty:hidden">
                    <ScheduleItemButtons item={item} actions={actions} id={(name) => `${testId}-${name}-${item.id}`} />
                  </div>
                </li>;
              })}</ul>
            </section>)}
          </div>}
      </section>
    </div>
  </Panel>;
}
