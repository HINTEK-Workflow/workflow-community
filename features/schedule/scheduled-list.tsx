"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarClock, Check, Clock, Globe, Layers, Send, Trash2, X } from "lucide-react";
import { ListSelectHead } from "@/components/list-select-head";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { Panel, RowsSkeleton } from "@/features/kfid/ui";
import { indicatorBadge, indicatorText } from "@/features/workflow/indicator-tone";
import { toggleOne } from "@/lib/kfid/bulk-selection";
import { ACTIVE_STATUSES, CHANNEL_LABEL, channelText, SCHEDULE_STATUS_LABEL, scheduleSubject, type ScheduledView, type ScheduleKind } from "@/lib/schedule/labels";
import { dayHeading, DEFAULT_RHYTHM, groupByDay, type Rhythm } from "@/lib/schedule/rhythm";
import type { GroupView } from "@/lib/schedule/groups-server";
import { checkText, failedText, nextText, scheduleSummary, UPDATE_SAFE_TEXT, waitingText, type ScheduleCheck } from "@/lib/schedule/summary";
import { formatSwedish, toSwedishDateTimeInput } from "@/lib/swedish-time";
import { useLoadEffect } from "@/lib/use-load-effect";
import { announce, notice } from "@/lib/workflow/toast";
import { cn } from "@/lib/utils";
import { ScheduleDialog, type SchedulePlan } from "./schedule-dialog";

/**
 * Schemalagt (2026-11-11): the company's scheduled publications – posts and pages – with Ändra tid, Avbryt, Publicera nu
 * and, for a post changed after it was scheduled, Godkänn igen. The same list on Inlägg (everything) and in Min webbsida (the
 * open page's). Every action is the server's to allow; the buttons only ask.
 *
 * 2026-11-12: grouped by day (Idag, Imorgon, Onsdag 19 november), each row with the time, the channels as small marks, the title
 * and the status.
 *
 * Grupper (2026-12-01): on Inlägg the panel holds the groups first (`children`, features/schedule/post-groups.tsx), each with
 * its own Inställningar, and the list gets a box per row with Avbryt markerade (`selectable`); a post of a group names its group.
 * The header's rhythm button is gone – each group has its own rhythm.
 *
 * Ärende #14 (2026-12-03): on Inlägg a short summary stands first (`summary`: the next publication, how many wait for
 * approval and how many failed – each a filter of the list – and when the schedule was last checked), worked out from the same list
 * as everything below it. The list is one box with its own head row (Markera alla and Avbryt markerade, only with more than one row
 * to mark), and what an action answers is a toast that leaves by itself.
 */
const WHEN = { dateStyle: "medium", timeStyle: "short" } as const;
const CLOCK = { hour: "2-digit", minute: "2-digit" } as const;
const postHref = (id: string) => `/?view=company_posts&post=${encodeURIComponent(id)}`;
const videoHref = (id: string) => `/?view=company_videos&video=${encodeURIComponent(id)}`;
/** The list is read again this often while the page is in front, so it follows the job (which publishes every five minutes). */
const REFRESH_MS = 60_000;

export function useScheduled(filter: { kind?: ScheduleKind; targetId?: string } = {}) {
  const [items, setItems] = useState<ScheduledView[] | null>(null);
  const [rhythm, setRhythm] = useState<Rhythm>(DEFAULT_RHYTHM);
  // Grupper (2026-12-01): the company's groups come with Inlägg's whole list.
  const [groups, setGroups] = useState<GroupView[] | null>(null);
  // Ärende #14: when the schedule was last checked (Inlägg's whole list only).
  const [check, setCheck] = useState<ScheduleCheck | null>(null);
  const [error, setError] = useState("");
  const query = new URLSearchParams({ ...(filter.kind ? { kind: filter.kind } : {}), ...(filter.targetId ? { target: filter.targetId } : {}) }).toString();
  const load = useCallback(async () => {
    try {
      const answer = await api<{ items: ScheduledView[]; rhythm?: Rhythm; groups?: GroupView[]; check?: ScheduleCheck }>(`/api/schedule${query ? `?${query}` : ""}`, { cache: "no-store" });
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

/** The rhythm and the times other posts have (all but `except`'s own), for the dialog's suggestion. */
export function postPlan(items: ScheduledView[] | null, rhythm: Rhythm, except?: string | readonly string[] | null): SchedulePlan {
  const skip = new Set(typeof except === "string" ? [except] : except ?? []);
  return { rhythm, taken: (items ?? []).filter((item) => item.kind === "post" && !skip.has(item.targetId) && (ACTIVE_STATUSES as readonly string[]).includes(item.status)).map((item) => item.runAt) };
}

const CHANNEL_MARK: Record<string, string> = { facebook: "f", instagram: "IG", facebook_story: "f·s", instagram_story: "IG·s", linkedin: "in", youtube: "YT" };

/** The channels as small marks with their names (Facebook, Instagram, LinkedIn; a globe for the website). */
export function ChannelMarks({ channels, className }: { channels: readonly string[]; className?: string }) {
  return <span className={cn("inline-flex shrink-0 items-center gap-1", className)} aria-label={channelText(channels)} role="img">
    {channels.map((channel) => <span key={channel} title={CHANNEL_LABEL[channel] ?? channel} aria-hidden="true"
      className="inline-flex h-5 min-w-5 items-center justify-center rounded border bg-muted px-1 text-[10px] font-semibold leading-none text-muted-foreground">
      {channel === "website" ? <Globe className="size-3" /> : CHANNEL_MARK[channel] ?? channel.slice(0, 2)}</span>)}
  </span>;
}

/** Whether an item can be cancelled (Avbryt, Avbryt markerade). */
const cancellable = (item: ScheduledView) => item.status === "scheduled" || item.status === "needs_approval";

/** Which rows the list shows: all, or only those that wait for approval or failed (the summary's filters). */
type Show = "all" | "needs_approval" | "failed";

/**
 * Schemalagt i korthet (ärende #14): the next publication, the items waiting for approval and the failed ones (each a filter of the
 * list below), when the schedule was last checked and that an update of Workflow never changes what was approved.
 */
function ScheduleSummaryBox({ items, check, show, onShow, testId }: { items: ScheduledView[]; check: ScheduleCheck | null; show: Show; onShow: (show: Show) => void; testId: string }) {
  const summary = scheduleSummary(items);
  const now = new Date();
  const checked = checkText(check, now);
  const toggle = (value: Show) => onShow(show === value ? "all" : value);
  return <div className="space-y-1.5 rounded-lg border bg-card px-3 py-2.5" data-testid={`${testId}-summary`}>
    <p className="text-sm font-medium" data-testid={`${testId}-summary-next`}>{nextText(summary, now)}</p>
    {summary.waiting || summary.failed ? <div className="flex flex-wrap gap-1.5" role="group" aria-label="Visa i listan">
      {summary.waiting ? <Button type="button" size="sm" variant={show === "needs_approval" ? "secondary" : "outline"} aria-pressed={show === "needs_approval"} onClick={() => toggle("needs_approval")} data-testid={`${testId}-summary-waiting`}>
        <Check />{waitingText(summary.waiting)}</Button> : null}
      {summary.failed ? <Button type="button" size="sm" variant={show === "failed" ? "secondary" : "outline"} aria-pressed={show === "failed"} className={indicatorText("danger")} onClick={() => toggle("failed")} data-testid={`${testId}-summary-failed`}>
        <AlertTriangle />{failedText(summary.failed)}</Button> : null}
    </div> : null}
    <p className={cn("text-xs", checked.warning ? cn("font-medium", indicatorText("warning")) : "text-muted-foreground")} data-testid={`${testId}-summary-check`}>
      <Clock className="mr-1 inline size-3 align-[-2px]" aria-hidden="true" />{checked.text} {UPDATE_SAFE_TEXT}</p>
  </div>;
}

export function ScheduledPanel({ items, error, onChanged, filter, rhythm, title = "Schemalagt", empty = "Inget är schemalagt.", testId = "scheduled", selectable = false, groupNames, actions, summary = false, check = null, listTitle, children }: {
  items: ScheduledView[] | null; error?: string; onChanged: () => void | Promise<void>;
  /** Only this target's items (the list from the server is the company's). */
  filter?: { kind?: ScheduleKind; targetId?: string };
  /** Inlägg: the company's rhythm, used by Ändra tid's suggestion. */
  rhythm?: Rhythm;
  title?: string; empty?: string; testId?: string;
  /** Inlägg (2026-12-01): a box per row that can be cancelled, and the list's head row with Markera alla and Avbryt markerade. */
  selectable?: boolean;
  /** The groups' names by id: a post of a group names it. */
  groupNames?: Readonly<Record<string, string>>;
  /** Buttons in the panel's header (Inlägg: Rader | Kort for the groups). */
  actions?: ReactNode;
  /** Inlägg (ärende #14): the short summary first. */
  summary?: boolean;
  /** When the schedule was last checked, for the summary. */
  check?: ScheduleCheck | null;
  /** A heading over the list when something else (the groups) stands above it. */
  listTitle?: string;
  /** What stands above the list (Inlägg: the groups). */
  children?: ReactNode;
}) {
  const [confirm, confirmElement] = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [moving, setMoving] = useState<ScheduledView | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [marked, setMarked] = useState<string[]>([]);
  const [show, setShow] = useState<Show>("all");
  const own = (items ?? []).filter((item) => (!filter?.kind || item.kind === filter.kind) && (!filter?.targetId || item.targetId === filter.targetId));
  // A filter whose rows are gone (all approved, all moved) shows everything again.
  const showing: Show = show !== "all" && own.some((item) => item.status === show) ? show : "all";
  const shown = showing === "all" ? own : own.filter((item) => item.status === showing);
  const markable = selectable ? shown.filter(cancellable).map((item) => item.id) : [];
  const markedNow = marked.filter((id) => markable.includes(id));
  // Ärende #14: the answer is a toast that leaves by itself; an error stays a little longer and is red.
  const tell = (text: string, error = false) => (error ? announce(text, true) : notice(text));
  const act = async (item: ScheduledView, body: Record<string, unknown>, done: string) => {
    setBusy(item.id);
    try {
      const answer = await api<{ message?: string; status?: string }>("/api/schedule", { method: "POST", body: JSON.stringify({ id: item.id, ...body }) });
      tell(answer.message || done, answer.status === "failed");
      await onChanged();
      return true;
    } catch (cause) { tell((cause as Error).message, true); return false; } finally { setBusy(null); }
  };
  const what = (item: ScheduledView) => scheduleSubject(item.kind);
  const cancel = async (item: ScheduledView) => {
    if (await confirm({ title: "Avbryta?", message: `${what(item)} publiceras inte ${formatSwedish(item.runAt, WHEN)}. ${item.kind === "website" ? "Sidan ändras inte." : "Utkastet finns kvar."}`, confirmLabel: "Avbryt publiceringen", cancelLabel: "Behåll", tone: "danger" }))
      await act(item, { action: "cancel" }, "Publiceringen är avbruten.");
  };
  // Avbryt markerade (2026-12-01): the marked items are cancelled; the posts stay as drafts.
  const cancelMarked = async () => {
    if (!markedNow.length) return;
    if (!(await confirm({ title: `Avbryta ${markedNow.length} ${markedNow.length === 1 ? "publicering" : "publiceringar"}?`, message: "De publiceras inte. Inläggen finns kvar som utkast.", confirmLabel: "Avbryt markerade", cancelLabel: "Behåll", tone: "danger" }))) return;
    setBusy("marked");
    try {
      const answer = await api<{ cancelled: number; skipped: number }>("/api/schedule", { method: "POST", body: JSON.stringify({ action: "cancel-many", ids: markedNow }) });
      tell(`${answer.cancelled} ${answer.cancelled === 1 ? "publicering avbröts" : "publiceringar avbröts"}.${answer.skipped ? ` ${answer.skipped} kunde inte avbrytas (publiceras just nu eller är redan klara).` : ""}`, !answer.cancelled && answer.skipped > 0);
      setMarked([]);
      await onChanged();
    } catch (cause) { tell((cause as Error).message, true); } finally { setBusy(null); }
  };
  const now = async (item: ScheduledView) => {
    if (await confirm({ title: "Publicera nu?", message: `${what(item)} publiceras direkt${item.channels.length ? ` (${channelText(item.channels)})` : ""} och syns för alla.`, confirmLabel: "Publicera nu",
      checkbox: item.kind === "post" ? { label: "Jag har läst texten och tittat på bilden.", required: true, testId: "scheduled-now-check" }
        : item.kind === "video" ? { label: "Jag har läst titeln och beskrivningen och tittat på omslagsbilden.", required: true, testId: "scheduled-now-check" } : undefined }))
      await act(item, { action: "publish-now", confirm: true }, "Publicerat.");
  };
  // Även som nyhetsbrev (2026-11-12): the channels went out, the newsletter did not – send that part alone, once.
  const newsletterNow = async (item: ScheduledView) => {
    if (await confirm({ title: "Skicka nyhetsbrevet?", message: "Inlägget är redan publicerat. Nu skickas bara nyhetsbrevet, en gång, till dem som får nyhetsbrevet.", confirmLabel: "Skicka nyhetsbrevet",
      checkbox: { label: "Jag har läst nyhetsbrevet.", required: true, testId: "scheduled-newsletter-check" } }))
      await act(item, { action: "publish-now", confirm: true }, "Nyhetsbrevet skickas.");
  };
  // Ta bort ur listan (2026-11-13): a cancelled or failed item leaves the list; the draft stays.
  const removeFromList = async (item: ScheduledView) => {
    if (await confirm({ title: "Ta bort ur listan?", message: `Raden tas bort ur Schemalagt. ${item.kind === "post" ? "Utkastet finns kvar under Inlägg." : item.kind === "video" ? "Filmen finns kvar under Filmer." : "Sidan ändras inte."}`, confirmLabel: "Ta bort ur listan", tone: "danger" }))
      await act(item, { action: "remove" }, "Borttagen ur listan.");
  };
  const approve = async (item: ScheduledView) => {
    const film = item.kind === "video";
    if (await confirm({ title: "Godkänna ändringen?", message: film ? `Filmen har ändrats sedan den schemalades. Den laddas upp som den ser ut nu, ${formatSwedish(item.runAt, WHEN)}.` : `Inlägget har ändrats sedan det schemalades. Det publiceras som det ser ut nu, ${formatSwedish(item.runAt, WHEN)}.`, confirmLabel: "Godkänn",
      checkbox: { label: film ? "Jag har läst titeln och beskrivningen och tittat på omslagsbilden." : "Jag har läst texten och tittat på bilden.", required: true, testId: "scheduled-approve-check" } }))
      await act(item, { action: "approve", confirm: true }, "Ändringen är godkänd.");
  };
  const move = async (at: string) => {
    if (!moving) return;
    setBusy(moving.id); setMoveError(null);
    try { await api("/api/schedule", { method: "POST", body: JSON.stringify({ action: "reschedule", id: moving.id, at }) }); setMoving(null); tell("Tiden är ändrad."); await onChanged(); }
    catch (cause) { setMoveError((cause as Error).message); } finally { setBusy(null); }
  };
  const days = groupByDay(shown, (item) => item.publishedAt ?? item.runAt);
  const today = new Date();

  return <Panel icon={CalendarClock} title={title} count={items ? own.filter((item) => (ACTIVE_STATUSES as readonly string[]).includes(item.status)).length : undefined} actions={actions}>
    {confirmElement}
    <ScheduleDialog open={Boolean(moving)} title="Ändra tid" text={moving ? `${what(moving)} ${moving.title ? `"${moving.title}" ` : ""}publiceras vid den nya tiden.` : ""} initial={moving ? toSwedishDateTimeInput(moving.runAt) : null}
      plan={moving?.kind === "post" && rhythm ? postPlan(items, rhythm, moving.targetId) : null}
      confirmLabel="Spara tiden" busy={Boolean(busy)} error={moveError} onCancel={() => { setMoving(null); setMoveError(null); }} onConfirm={(at) => void move(at)} testId="scheduled-move" />
    <div className="space-y-3" data-testid={testId}>
      {summary && items ? <ScheduleSummaryBox items={own} check={check} show={showing} onShow={(value) => { setShow(value); setMarked([]); }} testId={testId} /> : null}
      {children}
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
      <section aria-label={listTitle ?? title} className="space-y-1.5" data-testid={`${testId}-list`}>
        {listTitle && items && own.length ? <h3 className="text-xs font-semibold text-muted-foreground">{listTitle}</h3> : null}
        {!items ? <RowsSkeleton rows={2} label="Hämtar det schemalagda…" /> : !own.length ? <p className="text-sm text-muted-foreground" data-testid={`${testId}-empty`}>{empty}</p>
          : <div className="divide-y rounded-lg border">
            {showing !== "all" ? <p className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 text-sm" role="status" data-testid={`${testId}-showing`}>
              <span className="min-w-0 flex-1">{showing === "failed" ? "Visar bara de som misslyckades." : "Visar bara de som väntar på godkännande."}</span>
              <Button type="button" variant="ghost" size="sm" className="max-sm:min-h-11" onClick={() => setShow("all")} data-testid={`${testId}-show-all`}>Visa alla</Button>
            </p> : null}
            {/* The list's own head row (ärende #14): Markera alla only with more than one row to mark; Avbryt markerade once something is marked. */}
            {selectable ? <ListSelectHead ids={markable} selected={markedNow} onChange={setMarked} testId={`${testId}-select`} allTestId={`${testId}-select-all`}
              actions={<Button type="button" variant="destructive" size="sm" className="max-sm:min-h-11" disabled={Boolean(busy)} onClick={() => void cancelMarked()} data-testid={`${testId}-cancel-marked`}><X />Avbryt markerade ({markedNow.length})</Button>} /> : null}
            {days.map((day) => <section key={day.day} aria-label={dayHeading(day.at, today)} data-testid={`${testId}-day-${day.day}`}>
              <h4 className="bg-muted/40 px-3 py-1.5 text-xs font-semibold text-muted-foreground">{dayHeading(day.at, today)}</h4>
              <ul className="divide-y border-t">{day.items.map((item) => {
                const status = SCHEDULE_STATUS_LABEL[item.status] ?? SCHEDULE_STATUS_LABEL.scheduled;
                const open = cancellable(item);
                const group = item.groupId ? groupNames?.[item.groupId] : null;
                return <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3" data-testid={`${testId}-row-${item.id}`}>
                  {selectable ? <span className="flex min-h-11 min-w-11 shrink-0 items-center justify-center -my-2 -ml-2">
                    {open ? <Checkbox aria-label={`Markera ${item.title || "utan rubrik"}`} checked={markedNow.includes(item.id)} onCheckedChange={(value) => setMarked(toggleOne(markedNow, item.id, value === true))} data-testid={`${testId}-mark-${item.id}`} /> : null}
                  </span> : null}
                  <span className="w-12 shrink-0 text-sm font-semibold tabular-nums" data-testid={`${testId}-time-${item.id}`}>{formatSwedish(item.publishedAt ?? item.runAt, CLOCK)}</span>
                  <div className="min-w-0 flex-1 basis-52">
                    <div className="flex min-w-0 items-center gap-2">
                      <ChannelMarks channels={item.channels} />
                      {item.kind === "post" ? <Link href={postHref(item.targetId)} scroll={false} className="truncate text-sm font-medium hover:underline">{item.title || "Utan rubrik"}</Link>
                        : item.kind === "video" ? <Link href={videoHref(item.targetId)} className="truncate text-sm font-medium hover:underline">{item.title || "Utan titel"}</Link>
                        : <span className="truncate text-sm font-medium">{item.title || "Sidan"}</span>}
                      <span className={cn("inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-[11px] font-medium", indicatorBadge(status.tone))} data-testid={`${testId}-status-${item.id}`}>{status.label}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground"><Clock className="mr-1 inline size-3 align-[-2px]" aria-hidden="true" />
                      {channelText(item.channels)}{item.autoApproved ? ` · godkänd automatiskt av nyckeln ${item.autoApproved.key} ${formatSwedish(item.autoApproved.at, { dateStyle: "short", timeStyle: "short" })}` : item.scheduledByName ? ` · ${item.scheduledByName}` : ""}
                      {item.status === "scheduled" && item.attempts > 0 ? ` · försöker igen ${formatSwedish(item.nextAttemptAt, { timeStyle: "short" })}` : ""}</p>
                    {group ? <p className="mt-0.5 text-xs text-muted-foreground" data-testid={`${testId}-group-${item.id}`}><Layers className="mr-1 inline size-3 align-[-2px]" aria-hidden="true" />Gruppen {group}</p> : null}
                    {item.lastError && item.status !== "published" ? <p className={cn("mt-0.5 text-xs", item.status === "failed" ? "text-destructive" : "text-muted-foreground")}>{item.lastError}</p> : null}
                    {item.status === "needs_approval" ? <p className="mt-0.5 text-xs text-muted-foreground">{item.kind === "video" ? "Filmen har ändrats efter att den schemalades. Den laddas inte upp förrän ändringen är godkänd." : "Inlägget har ändrats efter att det schemalades. Det publiceras inte förrän ändringen är godkänd."}</p> : null}
                  </div>
                  {open || item.status === "failed" || item.status === "cancelled" ? <div className="flex flex-wrap gap-1.5">
                    {item.status === "needs_approval" ? <Button type="button" size="sm" disabled={Boolean(busy)} onClick={() => void approve(item)} data-testid={`${testId}-approve-${item.id}`}><Check />Godkänn</Button> : null}
                    {item.status !== "cancelled" ? <Button type="button" variant="outline" size="sm" disabled={Boolean(busy)} onClick={() => { setMoveError(null); setMoving(item); }} data-testid={`${testId}-move-${item.id}`}><CalendarClock />{item.status === "failed" ? "Ny tid" : "Ändra tid"}</Button> : null}
                    {item.status === "scheduled" ? <Button type="button" variant="outline" size="sm" disabled={Boolean(busy)} onClick={() => void now(item)} data-testid={`${testId}-now-${item.id}`}><Send />Publicera nu</Button> : null}
                    {item.status === "failed" && item.newsletterRetry ? <Button type="button" variant="outline" size="sm" disabled={Boolean(busy)} onClick={() => void newsletterNow(item)} data-testid={`${testId}-newsletter-${item.id}`}><Send />Skicka nyhetsbrevet</Button> : null}
                    {open ? <Button type="button" variant="ghost" size="sm" className="text-destructive" disabled={Boolean(busy)} onClick={() => void cancel(item)} data-testid={`${testId}-cancel-${item.id}`}><X />Avbryt</Button> : null}
                    {item.status === "failed" || item.status === "cancelled" ? <Button type="button" variant="ghost" size="sm" className="text-destructive" disabled={Boolean(busy)} onClick={() => void removeFromList(item)} data-testid={`${testId}-remove-${item.id}`}><Trash2 />Ta bort ur listan</Button> : null}
                  </div> : null}
                </li>;
              })}</ul>
            </section>)}
          </div>}
      </section>
    </div>
  </Panel>;
}
