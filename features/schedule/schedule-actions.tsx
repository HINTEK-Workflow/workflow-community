"use client";

import { useState } from "react";
import { CalendarClock, CalendarX, Check, RotateCcw, Send, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { ACTIVE_STATUSES, channelText, scheduleSubject, type ScheduledView } from "@/lib/schedule/labels";
import type { Rhythm } from "@/lib/schedule/rhythm";
import { shortWhen } from "@/lib/schedule/summary";
import { formatSwedish, fromSwedishDateTimeInput, toSwedishDateTimeInput } from "@/lib/swedish-time";
import { announce, notice } from "@/lib/workflow/toast";
import { ScheduleDialog, type SchedulePlan } from "./schedule-dialog";

/**
 * Ändra tid, Avbryt, Publicera nu, Godkänn, Försök igen, Skicka nyhetsbrevet and Ta bort ur listan for one scheduled publication –
 * shared by Schemalagt on Filmer and Min webbsida (features/schedule/scheduled-list.tsx) and, on Inlägg (2026-12-03), by the
 * open post's own button row and the calendar's dragging. Every action is the server's to allow (/api/schedule); the buttons only
 * ask, with the same confirmation cards everywhere, and what an action answers is a toast that leaves by itself (ärende #14).
 */
const WHEN = { dateStyle: "medium", timeStyle: "short" } as const;

/** The rhythm and the times other posts (`kind` video: other films) have (all but `except`'s own), for the dialog's suggestion. */
export function postPlan(items: readonly ScheduledView[] | null, rhythm: Rhythm, except?: string | readonly string[] | null, kind: "post" | "video" = "post"): SchedulePlan {
  const skip = new Set(typeof except === "string" ? [except] : except ?? []);
  return { rhythm, taken: (items ?? []).filter((item) => item.kind === kind && !skip.has(item.targetId) && (ACTIVE_STATUSES as readonly string[]).includes(item.status)).map((item) => item.runAt) };
}

/** Whether an item can be cancelled (Avbryt, Avbryt markerade). */
export const cancellable = (item: Pick<ScheduledView, "status">) => item.status === "scheduled" || item.status === "needs_approval";

export type ScheduleActions = ReturnType<typeof useScheduleActions>;

export function useScheduleActions({ items, rhythm, onChanged }: {
  items: readonly ScheduledView[] | null;
  /** Inlägg: the rhythm Ändra tid's suggestion uses (a group's own, or the company's). */
  rhythm?: Rhythm | null;
  onChanged: () => void | Promise<void>;
}) {
  const [confirm, confirmElement] = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [moving, setMoving] = useState<{ item: ScheduledView; retry: boolean } | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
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
    if (await confirm({ title: "Avbryta?", message: `${what(item)} publiceras inte ${formatSwedish(item.runAt, WHEN)}. ${item.kind === "website" ? "Sidan ändras inte." : item.kind === "video" ? "Filmen finns kvar." : "Utkastet finns kvar."}`, confirmLabel: "Avbryt publiceringen", cancelLabel: "Behåll", tone: "danger" }))
      await act(item, { action: "cancel" }, "Publiceringen är avbruten.");
  };
  // Avbryt markerade (2026-12-01): the marked items are cancelled; the posts stay as drafts.
  const cancelMany = async (ids: readonly string[]) => {
    if (!ids.length) return false;
    const films = (items ?? []).filter((item) => ids.includes(item.id)).every((item) => item.kind === "video");
    if (!(await confirm({ title: `Avbryta ${ids.length} ${ids.length === 1 ? "publicering" : "publiceringar"}?`, message: films ? "De laddas inte upp. Filmerna finns kvar." : "De publiceras inte. Inläggen finns kvar som utkast.", confirmLabel: "Avbryt markerade", cancelLabel: "Behåll", tone: "danger" }))) return false;
    setBusy("marked");
    try {
      const answer = await api<{ cancelled: number; skipped: number }>("/api/schedule", { method: "POST", body: JSON.stringify({ action: "cancel-many", ids }) });
      tell(`${answer.cancelled} ${answer.cancelled === 1 ? "publicering avbröts" : "publiceringar avbröts"}.${answer.skipped ? ` ${answer.skipped} kunde inte avbrytas (publiceras just nu eller är redan klara).` : ""}`, !answer.cancelled && answer.skipped > 0);
      await onChanged();
      return true;
    } catch (cause) { tell((cause as Error).message, true); return false; } finally { setBusy(null); }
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
  // On Inlägg (2026-12-03) the open post's failure is hidden the same way, in the post's own words (Dölj felet).
  const removeFromList = async (item: ScheduledView, inPost = false) => {
    const rest = item.kind === "post" ? "Utkastet finns kvar under Inlägg." : item.kind === "video" ? "Filmen finns kvar under Filmer." : "Sidan ändras inte.";
    if (inPost ? await confirm({ title: "Dölja felet?", message: `Den misslyckade publiceringen tas bort. ${item.kind === "video" ? "Filmen finns kvar och kan schemaläggas igen." : "Inlägget finns kvar och kan schemaläggas igen."}`, confirmLabel: "Dölj felet" })
      : await confirm({ title: "Ta bort ur listan?", message: `Raden tas bort ur Schemalagt. ${rest}`, confirmLabel: "Ta bort ur listan", tone: "danger" }))
      await act(item, { action: "remove" }, inPost ? "Felet är borttaget." : "Borttagen ur listan.");
  };
  const approve = async (item: ScheduledView) => {
    const film = item.kind === "video";
    if (await confirm({ title: "Godkänna ändringen?", message: film ? `Filmen har ändrats sedan den schemalades. Den laddas upp som den ser ut nu, ${formatSwedish(item.runAt, WHEN)}.` : `Inlägget har ändrats sedan det schemalades. Det publiceras som det ser ut nu, ${formatSwedish(item.runAt, WHEN)}.`, confirmLabel: "Godkänn",
      checkbox: { label: film ? "Jag har läst titeln och beskrivningen och tittat på omslagsbilden." : "Jag har läst texten och tittat på bilden.", required: true, testId: "scheduled-approve-check" } }))
      await act(item, { action: "approve", confirm: true }, "Ändringen är godkänd.");
  };
  const reschedule = async (item: ScheduledView, at: string) => {
    setBusy(item.id);
    try { await api("/api/schedule", { method: "POST", body: JSON.stringify({ action: "reschedule", id: item.id, at }) }); return null; }
    catch (cause) { return (cause as Error).message; } finally { setBusy(null); }
  };
  // Ändra tid and Försök igen: the time dialog (a failed item gets a new time and is tried again, as the server allows).
  const move = async (at: string) => {
    if (!moving) return;
    setMoveError(null);
    const problem = await reschedule(moving.item, at);
    if (problem) { setMoveError(problem); return; }
    setMoving(null); tell(moving.retry ? "Den försöker igen vid den nya tiden." : "Tiden är ändrad."); await onChanged();
  };
  /** The calendar's drop (2026-12-03): the same Ändra tid, the clock kept; the answer is a toast. */
  const moveTo = async (item: ScheduledView, at: string) => {
    const problem = await reschedule(item, at);
    if (problem) { tell(problem, true); return false; }
    const when = fromSwedishDateTimeInput(at);
    tell(when ? `Flyttad till ${shortWhen(when)}.` : "Tiden är ändrad."); await onChanged();
    return true;
  };
  const element = <>
    {confirmElement}
    <ScheduleDialog open={Boolean(moving)} title={moving?.retry ? "Försök igen" : "Ändra tid"} text={moving ? `${what(moving.item)} ${moving.item.title ? `"${moving.item.title}" ` : ""}publiceras vid den nya tiden.` : ""}
      initial={moving && !moving.retry ? toSwedishDateTimeInput(moving.item.runAt) : null}
      plan={(moving?.item.kind === "post" || moving?.item.kind === "video") && rhythm ? postPlan(items, rhythm, moving.item.targetId, moving.item.kind) : null}
      confirmLabel={moving?.retry ? "Försök igen" : "Spara tiden"} busy={Boolean(busy)} error={moveError} onCancel={() => { setMoving(null); setMoveError(null); }} onConfirm={(at) => void move(at)} testId="scheduled-move" />
  </>;
  return {
    element, busy, approve, cancel, cancelMany, now, newsletterNow, removeFromList, moveTo,
    startMove: (item: ScheduledView) => { setMoveError(null); setMoving({ item, retry: item.status === "failed" }); },
  };
}

/**
 * The buttons for one publication, by its state: Godkänn (changed after it was scheduled), Ändra tid (Försök igen when it failed),
 * Publicera nu, Skicka nyhetsbrevet, Avbryt and Ta bort ur listan. `id` names each button's test id.
 */
export function ScheduleItemButtons({ item, actions, id, size = "sm", inPost = false, nowReason = null }: {
  item: ScheduledView; actions: ScheduleActions; id: (name: string) => string; size?: "sm" | "default";
  /** The open post's own row on Inlägg: a failure is hidden with Dölj felet, not Ta bort ur listan. */
  inPost?: boolean;
  /** Why Publicera nu and Godkänn cannot be pressed now (unsaved changes in the editor), or null. */
  nowReason?: string | null;
}) {
  const busy = Boolean(actions.busy);
  const open = cancellable(item);
  const small = size === "sm" ? "sm" : undefined;
  return <>
    {item.status === "needs_approval" ? <Button type="button" size={small} disabled={busy || Boolean(nowReason)} title={nowReason ?? undefined} onClick={() => void actions.approve(item)} data-testid={id("approve")}><Check />Godkänn</Button> : null}
    {open || item.status === "failed" ? <Button type="button" variant="outline" size={small} disabled={busy} onClick={() => actions.startMove(item)} data-testid={id("move")}>{item.status === "failed" ? <RotateCcw /> : <CalendarClock />}{item.status === "failed" ? "Försök igen" : "Ändra tid"}</Button> : null}
    {item.status === "scheduled" ? <Button type="button" variant="outline" size={small} disabled={busy || Boolean(nowReason)} title={nowReason ?? undefined} onClick={() => void actions.now(item)} data-testid={id("now")}><Send />Publicera nu</Button> : null}
    {item.status === "failed" && item.newsletterRetry ? <Button type="button" variant="outline" size={small} disabled={busy} onClick={() => void actions.newsletterNow(item)} data-testid={id("newsletter")}><Send />Skicka nyhetsbrevet</Button> : null}
    {open ? <Button type="button" variant="ghost" size={small} className="text-destructive" disabled={busy} onClick={() => void actions.cancel(item)} data-testid={id("cancel")}><CalendarX />Avbryt</Button> : null}
    {item.status === "failed" || item.status === "cancelled" ? <Button type="button" variant="ghost" size={small} className={inPost ? undefined : "text-destructive"} disabled={busy} onClick={() => void actions.removeFromList(item, inPost)} data-testid={id("remove")}>{inPost ? <X /> : <Trash2 />}{inPost ? "Dölj felet" : "Ta bort ur listan"}</Button> : null}
  </>;
}
