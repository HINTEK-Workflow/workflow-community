"use client";

import { Empty } from "@/features/kfid/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Ban, CalendarClock, CalendarDays, Clapperboard, ExternalLink, Film, Group, ImagePlus, Layers, List, Plug, Plus, RotateCcw, Save, Send, Trash2, Ungroup, Upload, X } from "lucide-react";
import { PageHeader, SplitPane, SplitPaneNav, splitPanePillWidth, type SplitPaneNavGroup, type SplitPaneNavItem } from "@/components/page-shell";
import { Segmented } from "@/components/list-filter-bar";
import { Button } from "@/components/ui/button";
import { FileButton } from "@/components/ui/file-button";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { Input } from "@/components/ui/input";
import { PeriodStepper } from "@/components/ui/period-stepper";
import { DisabledReason, disabledReasonProps } from "@/components/ui/disabled-reason";
import { api } from "@/features/kfid/api";
import { DISCARD_QUESTION, useConfirm } from "@/features/kfid/confirm";
import { DialogActions, Modal, Panel, RowsSkeleton } from "@/features/kfid/ui";
import { DelayedSkeleton } from "@/components/skeleton";
import { ChannelMarks, ScheduleLine, useScheduled, type ScheduleShow } from "@/features/schedule/scheduled-list";
import { cancellable, postPlan, ScheduleItemButtons, useScheduleActions, type ScheduleActions } from "@/features/schedule/schedule-actions";
import { GroupScheduleDialog, ScheduleDialog, type GroupSchedulePlan, type SchedulePlan } from "@/features/schedule/schedule-dialog";
import { GroupBar, groupNext, SortableGroupPosts } from "@/features/schedule/post-groups";
import { initialCalendarMode, PostsCalendar, type CalendarMode, type UndatedRow } from "@/features/schedule/posts-calendar";
import { EditorSection, firstLine } from "@/features/schedule/editor-section";
import { GROUP_POSTS_MAX, GROUP_STATE_LABEL } from "@/lib/schedule/groups";
import { daysPeriod, monthPeriod } from "@/lib/schedule/period";
import { rhythmFrom, rhythmText } from "@/lib/schedule/rhythm";
import { groupSchedule, movedTo, postItem, shortWhen, VIDEO_STATE_LABEL, videoCalendarEntries, videoState, type CalendarEntry } from "@/lib/schedule/summary";
import type { ScheduledView } from "@/lib/schedule/labels";
import type { VideoGroupView } from "@/lib/youtube/groups-server";
import { formatSwedish, toSwedishDateTimeInput } from "@/lib/swedish-time";
import { useLoadEffect } from "@/lib/use-load-effect";
import { cn } from "@/lib/utils";
import { movePlanningCalendar, planningCalendarDays, planningCalendarTitle } from "@/lib/workflow/planning-calendar-summary";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";
import { announce, notice } from "@/lib/workflow/toast";
import {
  parseTags, PRIVACY_OPTIONS, privacyLabel, publishProblem, sizeText, TAGS_MAX_CHARS, tagsLength, THUMBNAIL_MAX_BYTES, TITLE_MAX, uploadPercent,
  type VideoPrivacy, type VideoView,
} from "@/lib/youtube/model";
import { uploadVideoFile, type PieceAnswer } from "@/lib/youtube/piece-upload";

/**
 * Filmer (2026-11-20: "jag vill kunna ladda upp och hantera filmen på samma sätt som inlägg och posta dem på YouTube"): the
 * third tab of Mer › Webb och inlägg. The open film to the right: the film file, the cover picture (an own picture or a frame of the
 * film), the title, description, tags, category, playlist, who may see it, YouTube's question about children and the AI box, and
 * Spara, Schemalägg and Publicera. The film is never edited here. The page never loads anything from YouTube: the cover picture
 * comes from our own server, and the film's link opens YouTube in a new tab.
 *
 * Som Inlägg (2026-12-20: "schemaläggningen skall fungera som för inlägg sidan nu är det mycket scrollande" and "lägg även
 * till att det går dra upp och ned i listan även på film sidan"): the page is built as Inlägg (features/meta/posts-page.tsx) with
 * the same parts – one line at the top (Nästa, and the waiting and failed as filters) instead of the panel Schemalagt and the
 * status chips, Lista | Kalender, the list a month at a time with Markera alla and the bulk buttons in its head row, groups of
 * films with a rhythm (Schemalägg with ticked films asks for the group, Inställningar, Ny film i gruppen, Flytta, Avbryt gruppen,
 * Dela upp, Slå ihop) whose films are put in order by dragging, and the editor's parts folded to a line each, its buttons on top.
 * A film that was scheduled on its own stays as it was, with its own time.
 */
export const VIDEOS_VIEW = "/?view=company_videos";
const videoHref = (id: string) => `${VIDEOS_VIEW}&video=${encodeURIComponent(id)}`;
const CALENDAR_HREF = `${VIDEOS_VIEW}&visa=kalender`;
const CONNECTIONS = "/?view=advanced&section=web";

type Choice = { id: string; name: string };
type ConnectionInfo = { status: string; statusMessage: string | null; channel: Choice | null; playlists: Choice[]; categories: Choice[]; privateLocked: boolean; publishingApproved: boolean };
type Listing = { videos: VideoView[]; connection: ConnectionInfo; block: string | null; limits: { maxBytes: number } };
/** The open group dialog: the films it schedules, the group chosen from the start, and whether the group is fixed (a group's own bar). */
type GroupDialog = { videoIds: string[]; groupId: string | null; fixed: boolean };

const ACCEPT_VIDEO = "video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm";
const WHEN = { dateStyle: "medium", timeStyle: "short" } as const;
const untitled = (video: Pick<VideoView, "title">) => video.title.trim() || "Utan titel";
/** A film that can still be scheduled (not on YouTube, not on its way there). */
const schedulable = (video: VideoView) => video.status !== "published" && video.status !== "uploading" && !video.youtube;

export function VideosPage({ video: chosen }: { video: string | null }) {
  const router = useRouter();
  const params = useSearchParams();
  // Lista | Kalender (as Inlägg): in the address, so Tillbaka from a film opened in the calendar comes back to it.
  const calendar = params?.get("visa") === "kalender";
  const [listing, setListing] = useState<Listing | null>(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const load = useCallback(async () => {
    try { setListing(await api<Listing>("/api/youtube/videos", { cache: "no-store" })); setError(""); }
    catch (cause) { setError((cause as Error).message); }
  }, []);
  useLoadEffect(load);
  // The list's month and the calendar's month or week (the page's, so Lista and Kalender show the same period).
  const [anchor, setAnchor] = useState(() => new Date());
  const [calendarMode, setCalendarMode] = useState<CalendarMode>(initialCalendarMode);
  const period = calendar ? daysPeriod(planningCalendarDays(anchor, calendarMode)) : monthPeriod(anchor);
  // The films' publications and the film groups: the top line, the list, the calendar and the editor.
  const scheduled = useScheduled<VideoGroupView>({ kind: "video" });
  const items = scheduled.items;
  const groups = useMemo(() => scheduled.groups ?? [], [scheduled.groups]);
  const groupOf = useMemo(() => new Map(groups.map((group) => [group.id, group])), [groups]);
  const reloadAll = useCallback(async () => { await Promise.all([load(), scheduled.reload()]); }, [load, scheduled]);
  const [show, setShow] = useState<ScheduleShow>("all");
  const replace = useCallback((next: VideoView) => setListing((current) => current ? { ...current, videos: current.videos.map((item) => (item.id === next.id ? next : item)) } : current), []);
  // Spara-regeln (2026-12-02), as Inlägg: the open film tells whether it has unsaved changes, and Ny film asks first.
  const [confirm, confirmElement] = useConfirm();
  const dirtyRef = useRef(false);
  const trackDirty = useCallback((dirty: boolean) => { dirtyRef.current = dirty; }, []);
  const mayLeave = async () => !dirtyRef.current || (await confirm(DISCARD_QUESTION)) === true;
  // Which groups are folded out: the open film's group unless the person closed it.
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const create = async (group?: VideoGroupView) => {
    if (!(await mayLeave())) return;
    setCreating(true);
    try {
      const result = await api<{ video: VideoView }>("/api/youtube/videos", { method: "POST", body: JSON.stringify(group ? { action: "create", groupId: group.id } : { action: "create" }) });
      dirtyRef.current = false;
      setListing((current) => current ? { ...current, videos: [result.video, ...current.videos] } : current);
      if (group) { setFolded((current) => ({ ...current, [group.id]: true })); void scheduled.reload(); }
      router.push(videoHref(result.video.id), { scroll: false });
    } catch (cause) { setError((cause as Error).message); } finally { setCreating(false); }
  };
  const [selected, setSelected] = useState<string[]>([]);
  const remove = (id: string) => { dirtyRef.current = false; setListing((current) => current ? { ...current, videos: current.videos.filter((item) => item.id !== id) } : current); setSelected((current) => current.filter((one) => one !== id)); router.push(VIDEOS_VIEW, { scroll: false }); void scheduled.reload(); };
  const videos = useMemo(() => listing?.videos ?? [], [listing]);
  const open = calendar ? null : videos.find((item) => item.id === chosen) ?? null;
  const openGroup = open?.groupId ? groupOf.get(open.groupId) ?? null : null;
  const isOpen = (group: VideoGroupView) => folded[group.id] ?? (open?.groupId === group.id);
  // Ändra tid, Avbryt, Publicera nu, Godkänn, Försök igen: one set for the open film's row and the calendar's dragging.
  const actions = useScheduleActions({ items, rhythm: openGroup ? rhythmFrom(openGroup) : scheduled.rhythm, onChanged: reloadAll });
  // Markera (as Inlägg): Schemalägg, Slå ihop, Dela upp, Avbryt markerade and Ta bort markerade on the ticked films.
  const [bulkBusy, setBulkBusy] = useState(false);
  const tell = (message: { text: string; error: boolean }) => (message.error ? announce(message.text, true) : notice(message.text));
  const marked = selected.filter((one) => videos.some((item) => item.id === one));
  const markedVideos = videos.filter((item) => marked.includes(item.id));
  const markedGroups = [...new Set(markedVideos.flatMap((item) => (item.groupId ? [item.groupId] : [])))];
  const markedLoose = markedVideos.filter((item) => !item.groupId).length;
  const cancelIds = [...new Set(markedVideos.flatMap((item) => { const one = items ? postItem(item.id, items, "video") : null; return one && cancellable(one) ? [one.id] : []; }))];
  const cancelMarked = async () => { if (await actions.cancelMany(cancelIds)) setSelected([]); };
  const removeMarked = async () => {
    if (!marked.length) return;
    if (!(await confirm({ title: marked.length === 1 ? "Ta bort filmen ur Workflow?" : `Ta bort ${marked.length} filmer ur Workflow?`, message: "Filmerna och filmfilerna tas bort ur Workflow. På YouTube ligger de publicerade kvar. Det går inte att ångra.", confirmLabel: "Ta bort", tone: "danger" }))) return;
    setBulkBusy(true);
    try {
      const result = await api<{ removed: number; skipped: number }>("/api/youtube/videos", { method: "POST", body: JSON.stringify({ action: "delete-many", ids: marked }) });
      tell({ text: `${result.removed} ${result.removed === 1 ? "film togs bort" : "filmer togs bort"}.${result.skipped ? ` ${result.skipped} kunde inte tas bort (laddas upp just nu).` : ""}`, error: !result.removed && result.skipped > 0 });
      setSelected([]);
      await reloadAll();
      if (chosen && marked.includes(chosen) && result.removed) router.push(VIDEOS_VIEW, { scroll: false });
    } catch (cause) { tell({ text: (cause as Error).message, error: true }); } finally { setBulkBusy(false); }
  };
  const groupAction = async (action: "video-group-split" | "video-group-merge", question: { title: string; message: string; confirmLabel: string }, done: (answer: Record<string, number>) => string) => {
    if (!(await confirm({ ...question, cancelLabel: "Avbryt" }))) return;
    setBulkBusy(true);
    try {
      const answer = await api<Record<string, number>>("/api/schedule", { method: "POST", body: JSON.stringify({ action, videoIds: marked }) });
      setSelected([]);
      await reloadAll();
      notice(done(answer));
    } catch (cause) { tell({ text: (cause as Error).message, error: true }); } finally { setBulkBusy(false); }
  };
  const split = () => groupAction("video-group-split", { title: "Dela upp?", message: "De markerade filmerna tas ur sina grupper. En grupp där alla filmer är markerade tas bort. Filmerna och deras tider finns kvar.", confirmLabel: "Dela upp" },
    (answer) => [answer.dissolved ? `${answer.dissolved} ${answer.dissolved === 1 ? "grupp delades upp" : "grupper delades upp"}.` : "", answer.out ? `${answer.out} ${answer.out === 1 ? "film togs ur sin grupp" : "filmer togs ur sina grupper"}.` : ""].filter(Boolean).join(" ") || "Klart.");
  const merge = () => groupAction("video-group-merge", { title: "Slå ihop till en grupp?", message: "Grupperna och de markerade filmerna utanför blir en grupp, i den ordning de är planerade. Tiderna ändras inte.", confirmLabel: "Slå ihop" },
    (answer) => `Grupperna är ihopslagna (${answer.count ?? 0} filmer).`);
  // Schemalägg with ticked films, or a group's own Schemalägg (Flytta): the group dialog.
  const [groupDialog, setGroupDialog] = useState<GroupDialog | null>(null);
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  const scheduleMarked = () => {
    const ids = markedVideos.filter(schedulable).map((item) => item.id);
    if (!ids.length) { tell({ text: "De markerade filmerna finns redan på YouTube.", error: true }); return; }
    setGroupError(null);
    setGroupDialog({ videoIds: ids, groupId: markedGroups.length === 1 && !markedLoose ? markedGroups[0] : null, fixed: false });
  };
  const scheduleGroup = (group: VideoGroupView) => {
    const ids = group.postIds.filter((id) => { const item = videos.find((one) => one.id === id); return item && schedulable(item); });
    setGroupError(null);
    setGroupDialog({ videoIds: ids, groupId: group.id, fixed: true });
  };
  const confirmGroup = async (plan: GroupSchedulePlan) => {
    setGroupBusy(true); setGroupError(null);
    try {
      const { items: times, ...rest } = plan;
      const answer = await api<{ groupId: string; scheduled: number; skipped: string[] }>("/api/schedule", { method: "POST", body: JSON.stringify({ action: "video-group-schedule", ...rest, items: times.map((entry) => ({ videoId: entry.postId, at: entry.at })), confirm: true }) });
      setGroupDialog(null); setSelected([]);
      await reloadAll();
      setFolded((current) => ({ ...current, [answer.groupId]: true }));
      if (answer.skipped.length) tell({ text: `${answer.scheduled} ${answer.scheduled === 1 ? "film schemalades" : "filmer schemalades"}. Inte: ${answer.skipped.join(" ")}`, error: true });
      else notice(`${answer.scheduled} ${answer.scheduled === 1 ? "film är schemalagd" : "filmer är schemalagda"}.`);
    } catch (cause) { setGroupError((cause as Error).message); } finally { setGroupBusy(false); }
  };
  // Dra och släpp (2026-12-20, as Inlägg): the group's new order; its planned times follow it.
  const [ordering, setOrdering] = useState(false);
  const reorder = async (group: VideoGroupView, order: string[]) => {
    setOrdering(true);
    try {
      const answer = await api<{ moved: number }>("/api/schedule", { method: "POST", body: JSON.stringify({ action: "video-group-reorder", groupId: group.id, videoIds: order }) });
      await scheduled.reload();
      notice(answer.moved ? `Ordningen är sparad. ${answer.moved} ${answer.moved === 1 ? "film fick ny tid" : "filmer fick nya tider"}.` : "Ordningen är sparad.");
    } catch (cause) { tell({ text: (cause as Error).message, error: true }); await scheduled.reload(); } finally { setOrdering(false); }
  };
  // Kalender: a click opens the film; dragging it to another day is Ändra tid, the clock kept.
  const openEntry = (entry: CalendarEntry) => router.push(videoHref(entry.targetId), { scroll: false });
  const moveEntry = (entry: CalendarEntry, day: string) => {
    const item = items?.find((one) => one.id === entry.itemId);
    const at = item ? movedTo(item.runAt, day) : null;
    if (item && at) void actions.moveTo(item, at);
  };

  const newButton = <Button type="button" onClick={() => void create()} disabled={creating || !listing} data-testid="video-new"><Plus />Ny film</Button>;
  const header = <PageHeader title="Webb och inlägg" description="Färdiga filmer till företagets YouTube-kanal. Inget laddas upp förrän du trycker Publicera eller Schemalägg." actions={newButton} />;
  if (error && !listing) return <div className="space-y-4">{header}<p className="notice text-destructive" role="alert">{error}</p></div>;
  const viewToggle = <Segmented label="Visa som" value={calendar ? "calendar" : "list"} testId="videos-view"
    onChange={async (value) => { if (value === "calendar" && !(await mayLeave())) return; router.push(value === "calendar" ? CALENDAR_HREF : chosen ? videoHref(chosen) : VIDEOS_VIEW, { scroll: false }); }}
    options={[{ value: "list", label: "Lista", icon: <List aria-hidden="true" /> }, { value: "calendar", label: "Kalender", icon: <CalendarDays aria-hidden="true" /> }]} />;
  const connection = listing?.connection ?? null;
  const now = new Date();
  const stateOf = (item: VideoView) => (items ? videoState(item, items) : null);
  const visible = (item: VideoView) => show === "all" || stateOf(item)?.state === show;
  // The list's month: the films with a time in it, and the films without a time (drafts) in every month; the open film always
  // (as Inlägg's post from another period).
  const inPeriod = (item: VideoView) => { const at = stateOf(item)?.at; if (!at || item.id === open?.id) return true; const when = new Date(at); return when >= period.from && when < period.to; };
  const monthBar = <div className="mb-2 flex flex-wrap items-center justify-between gap-2" data-testid="videos-period">
    <p className="text-sm font-semibold" aria-live="polite" data-testid="videos-period-title">{planningCalendarTitle(anchor, "month")}</p>
    <PeriodStepper previousLabel="Föregående månad" nextLabel="Nästa månad" onPrevious={() => setAnchor((current) => movePlanningCalendar(current, "month", -1))}
      onNext={() => setAnchor((current) => movePlanningCalendar(current, "month", 1))} today={{ label: "I dag", onClick: () => setAnchor(new Date()) }} />
  </div>;
  const rowOf = (item: VideoView): SplitPaneNavItem => {
    const row = stateOf(item);
    const label = row ? VIDEO_STATE_LABEL[row.state] : null;
    // A film's row: its state, its time (planned or published) and who may see it; nothing is guessed while the schedule is read.
    const detail = [row?.at ? shortWhen(row.at, now) : null, item.status === "uploading" && item.upload ? `${uploadPercent(item.upload.sent, item.upload.total)} %` : null, item.youtube ? privacyLabel(item.youtube.privacy) : privacyLabel(item.privacy)].filter(Boolean).join(" · ");
    return { href: videoHref(item.id), title: untitled(item), icon: Film, testId: `video-row-${item.id}`, current: item.id === open?.id, selectId: item.id,
      status: row && label ? { label: label.label, tone: label.tone, detail } : null };
  };
  // The list: each group where its newest film would stand, folding out to its bar and its films in the group's order; the loose films as they are.
  const byId = new Map(videos.map((item) => [item.id, item]));
  const pillWidth = splitPanePillWidth([...videos.map(rowOf), ...groups.map((group) => ({ status: { label: GROUP_STATE_LABEL[group.state].label, tone: GROUP_STATE_LABEL[group.state].tone } }))]);
  const listItems: (SplitPaneNavItem | SplitPaneNavGroup)[] = [];
  const shownGroups = new Set<string>();
  for (const item of videos) {
    const group = item.groupId ? groupOf.get(item.groupId) : null;
    if (!group) { if (inPeriod(item) && visible(item)) listItems.push(rowOf(item)); continue; }
    if (shownGroups.has(group.id)) continue;
    const members = group.postIds.flatMap((id) => { const child = byId.get(id); return child ? [child] : []; });
    if (!members.some(inPeriod)) continue;
    shownGroups.add(group.id);
    const children = members.filter(visible).map(rowOf);
    if (show !== "all" && !children.length) continue;
    const state = GROUP_STATE_LABEL[group.state];
    listItems.push({ group: true, key: group.id, title: group.name, icon: Layers, testId: `video-group-${group.id}`, open: isOpen(group), selectIds: children.flatMap((child) => (child.selectId ? [child.selectId] : [])),
      onToggle: () => setFolded((current) => ({ ...current, [group.id]: !isOpen(group) })),
      status: { label: state.label, tone: state.tone, detail: `${rhythmText(group)} · ${groupNext(group, items, now, "video")}` }, marks: <ChannelMarks channels={group.channels} />,
      children: <>
        <GroupBar variant="video" group={group} items={items} actions={{ onSchedule: scheduleGroup, onChanged: reloadAll }} />
        <SortableGroupPosts variant="video" groupId={group.id} items={children} keepScroll pillWidth={pillWidth} disabled={ordering || show !== "all"}
          selection={{ selected, onChange: setSelected }} onMove={(order) => void reorder(group, order)} onNewPost={group.count < GROUP_POSTS_MAX ? () => void create(group) : undefined} />
      </> });
  }
  const dialogVideos = groupDialog ? groupDialog.videoIds.flatMap((id) => { const item = byId.get(id); return item ? [{ id, title: untitled(item) }] : []; }) : [];
  const dialogGroup = groupDialog?.groupId ? groupOf.get(groupDialog.groupId) ?? null : null;
  const dialogRhythm = dialogGroup ? rhythmFrom(dialogGroup) : scheduled.rhythm;
  const selectionActions = <>
    {marked.length ? <Button type="button" size="sm" variant="outline" className="max-sm:min-h-11" disabled={bulkBusy} onClick={scheduleMarked} data-testid="videos-schedule-marked"><CalendarClock />Schemalägg ({marked.length})</Button> : null}
    {markedGroups.length > 1 || (markedGroups.length === 1 && markedLoose) ? <Button type="button" size="sm" variant="outline" className="max-sm:min-h-11" disabled={bulkBusy} onClick={() => void merge()} data-testid="videos-merge-marked"><Group />Slå ihop</Button> : null}
    {markedGroups.length ? <Button type="button" size="sm" variant="outline" className="max-sm:min-h-11" disabled={bulkBusy} onClick={() => void split()} data-testid="videos-split-marked"><Ungroup />Dela upp</Button> : null}
    {cancelIds.length ? <Button type="button" size="sm" variant="outline" className="max-sm:min-h-11 text-destructive" disabled={bulkBusy || Boolean(actions.busy)} onClick={() => void cancelMarked()} data-testid="videos-cancel-marked"><X />Avbryt markerade ({cancelIds.length})</Button> : null}
    {marked.length ? <Button type="button" variant="destructive" size="sm" className="max-sm:min-h-11" disabled={bulkBusy} onClick={() => void removeMarked()} data-testid="videos-delete-marked"><Trash2 />Ta bort markerade ({marked.length})</Button> : null}
  </>;
  // Kalender: the films on their days (the filter of the top line applies), and the drafts and the groups without a time beside them.
  const entries = items ? videoCalendarEntries(videos, items).filter((entry) => show === "all" || entry.state === show) : [];
  const undated: UndatedRow[] = [];
  if (items && show === "all") {
    const idle = new Set(groups.filter((group) => !groupSchedule(group, items, "video").planned && group.postIds.some((id) => { const one = byId.get(id); return Boolean(one) && stateOf(one!)?.state === "draft"; })).map((group) => group.id));
    for (const group of groups) if (idle.has(group.id)) undated.push({ key: `group:${group.id}`, href: group.postIds[0] ? videoHref(group.postIds[0]) : VIDEOS_VIEW, title: group.name, detail: `Grupp · ${group.count} filmer · ${rhythmText(group)}`, kind: "group", testId: `videos-calendar-group-${group.id}` });
    for (const item of videos) if (stateOf(item)?.state === "draft" && !(item.groupId && idle.has(item.groupId))) undated.push({ key: item.id, href: videoHref(item.id), title: untitled(item), detail: item.groupId ? `I gruppen ${groupOf.get(item.groupId)?.name ?? ""}` : "Utkast", kind: "film", testId: `videos-calendar-draft-${item.id}` });
  }
  return <div className="space-y-4" data-testid="videos-page">
    {confirmElement}
    {header}
    {listing?.block ? <div className="notice flex flex-wrap items-center gap-3" data-testid="videos-guard">
      <p className="min-w-0 flex-1">{listing.block} Du kan ändå lägga in filmer och ladda upp filerna.</p>
      <Button type="button" variant="outline" size="sm" asChild><Link href={CONNECTIONS} data-testid="videos-open-connections"><Plug />Öppna Kopplingar</Link></Button>
    </div> : null}
    {connection?.privateLocked ? <div className="notice" role="status" data-testid="videos-private-locked">
      <p>YouTube gör filmerna privata tills Google har granskat företagets API-projekt. När granskningen är klar kan du ändra vem som får se varje film här.</p>
    </div> : null}
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2" data-testid="videos-toolbar">
      <div className="min-w-0 flex-1 basis-72 empty:hidden"><ScheduleLine items={items} check={scheduled.check} show={show} onShow={(value) => { setShow(value); setSelected([]); }} error={scheduled.error} testId="videos-scheduled" /></div>
      {viewToggle}
    </div>
    {show !== "all" ? <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" role="status" data-testid="videos-showing">
      <span className="min-w-0 flex-1">{show === "failed" ? "Visar bara de som misslyckades." : "Visar bara de som väntar på godkännande."}</span>
      <Button type="button" variant="ghost" size="sm" className="max-sm:min-h-11" onClick={() => setShow("all")} data-testid="videos-show-all">Visa alla</Button>
    </p> : null}
    {actions.element}
    <GroupScheduleDialog variant="video" open={Boolean(groupDialog)} title={groupDialog?.fixed ? "Schemalägg gruppen" : "Schemalägg filmerna"} posts={dialogVideos} groups={groups} defaultGroupId={groupDialog?.groupId ?? null} fixedGroup={groupDialog?.fixed}
      rhythm={dialogRhythm} taken={postPlan(items, dialogRhythm, groupDialog?.videoIds ?? [], "video").taken} busy={groupBusy} error={groupError} testId="video-group-schedule"
      onCancel={() => setGroupDialog(null)} onConfirm={(plan) => void confirmGroup(plan)} />
    {!listing ? <DelayedSkeleton><div className="rounded-lg border bg-card px-3.5 py-3"><RowsSkeleton rows={4} label="Hämtar filmerna…" /></div></DelayedSkeleton>
      : calendar ? (items ? <PostsCalendar entries={entries} undated={undated} busy={Boolean(actions.busy)} onOpen={openEntry} onMove={moveEntry} anchor={anchor} mode={calendarMode} onAnchor={setAnchor} onMode={setCalendarMode} />
        : <div className="rounded-lg border bg-card px-3.5 py-3"><RowsSkeleton rows={4} label="Hämtar det schemalagda…" /></div>)
      : <SplitPane chosen={Boolean(open)} testId="videos-split" list={<>{monthBar}{videos.length
        ? listItems.length ? <SplitPaneNav label="Filmer" area="tools" keepScroll selection={{ selected, onChange: setSelected, actions: selectionActions }} items={listItems} />
          : <div data-testid="videos-filter-empty">{show !== "all" ? <Empty compact title="Inga filmer här." description="Tryck Visa alla." /> : <Empty compact title="Inga filmer den här månaden." description="Bläddra till en annan månad, eller tryck Ny film." />}</div>
        : <div data-testid="videos-empty"><Empty compact title="Inga filmer ännu." description="Tryck Ny film och välj en färdig filmfil." /></div>}</>}>
        {open && connection ? <VideoEditor key={open.id} video={open} connection={connection} block={listing.block} maxBytes={listing.limits.maxBytes} onSaved={replace} onRemoved={remove} onDirty={trackDirty}
          item={items ? postItem(open.id, items, "video") : null} actions={actions} group={openGroup}
          plan={postPlan(items, openGroup ? rhythmFrom(openGroup) : scheduled.rhythm, open.id, "video")}
          onScheduleChanged={reloadAll} />
          : <div className="hidden rounded-lg border border-dashed p-6 text-sm text-muted-foreground md:block">Välj en film i listan.</div>}
      </SplitPane>}
  </div>;
}

type Draft = { title: string; description: string; tags: string; categoryId: string; privacy: VideoPrivacy; madeForKids: boolean | null; aiGenerated: boolean; playlistId: string };
const draftOf = (video: VideoView): Draft => ({ title: video.title, description: video.description, tags: video.tags.join(", "), categoryId: video.categoryId ?? "", privacy: video.privacy, madeForKids: video.madeForKids, aiGenerated: video.aiGenerated, playlistId: video.playlistId ?? "" });
const same = (left: Draft, right: Draft) => JSON.stringify(left) === JSON.stringify(right);

function VideoEditor({ video, connection, block, maxBytes, onSaved, onRemoved, onDirty, item, actions, plan, group, onScheduleChanged }: {
  video: VideoView; connection: ConnectionInfo; block: string | null; maxBytes: number; onSaved: (video: VideoView) => void; onRemoved: (id: string) => void;
  /** Spara-regeln (2026-12-02): told whenever the film gets or loses unsaved changes. */
  onDirty: (dirty: boolean) => void;
  /** The film's publication that matters (planned, waiting, running, or the latest when it failed), or null. */
  item: ScheduledView | null;
  /** Godkänn, Ändra tid, Försök igen, Publicera nu and Avbryt for it (the page's one set). */
  actions: ScheduleActions;
  /** The rhythm (the group's, or the company's) and the other films' times: Schemalägg's suggestion. */
  plan: SchedulePlan;
  /** Grupper av filmer (2026-12-20): the film's group, or null. */
  group: VideoGroupView | null;
  onScheduleChanged: () => Promise<void>;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(video));
  const [saved, setSaved] = useState<Draft>(() => draftOf(video));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean; saved?: boolean } | null>(null);
  const [sending, setSending] = useState<number | null>(null);
  const [uploadNotice, setUploadNotice] = useState("");
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [framing, setFraming] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  // How the parts start when the film is opened (a part never folds by itself while it is being filled in).
  const [starts] = useState(() => ({ file: video.file.ready, thumbnail: Boolean(video.thumbnail), seeing: video.madeForKids !== null }));
  const stopRef = useRef(false);
  const [confirm, confirmElement] = useConfirm();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const dirty = !same(draft, saved);
  // Spara-regeln (2026-12-02): another film, a link or Ny film asks "Kasta ändringarna?" while something is unsaved.
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  useUnsavedGuard(dirty && !busy, confirm);
  const uploading = video.status === "uploading";
  const published = video.status === "published" && Boolean(video.youtube);
  const tags = parseTags(draft.tags);
  // The publication that waits for its time (or for approval): its own buttons replace Schemalägg, and Publicera nu replaces Publicera.
  const active = item && cancellable(item) ? item : null;

  // While the server uploads the film to YouTube: its progress every three seconds.
  const savedRef = useRef(onSaved);
  useEffect(() => { savedRef.current = onSaved; });
  useEffect(() => {
    if (!uploading) return;
    let stopped = false;
    const timer = window.setInterval(async () => {
      try { const answer = await api<{ video: VideoView }>(`/api/youtube/videos?id=${encodeURIComponent(video.id)}`, { cache: "no-store" }); if (!stopped) savedRef.current(answer.video); }
      catch { /* asked again in a moment */ }
    }, 3000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [uploading, video.id]);
  useEffect(() => () => { stopRef.current = true; }, []);

  const body = () => ({ title: draft.title, description: draft.description, tags, categoryId: draft.categoryId || null, privacy: draft.privacy, madeForKids: draft.madeForKids, aiGenerated: draft.aiGenerated, playlistId: draft.playlistId || null });
  const save = async (): Promise<VideoView | null> => {
    setBusy(true); setMessage(null);
    try {
      const answer = await api<{ video: VideoView }>("/api/youtube/videos", { method: "POST", body: JSON.stringify({ action: "update", id: video.id, ...body() }) });
      onSaved(answer.video); setSaved(draftOf(answer.video)); setDraft(draftOf(answer.video));
      // A planned film's change waits for Godkänn here in the row (as a post's).
      if (active) void onScheduleChanged();
      setMessage({ text: published ? "Sparat och ändrat på YouTube." : "Sparat.", saved: true });
      return answer.video;
    } catch (cause) { setMessage({ text: (cause as Error).message, error: true }); return null; } finally { setBusy(false); }
  };
  const act = async (input: Record<string, unknown>, done: string) => {
    setBusy(true); setMessage(null);
    try { const answer = await api<{ video: VideoView }>("/api/youtube/videos", { method: "POST", body: JSON.stringify({ id: video.id, ...input }) }); onSaved(answer.video); setMessage({ text: done }); return answer.video; }
    catch (cause) { setMessage({ text: (cause as Error).message, error: true }); return null; } finally { setBusy(false); }
  };

  const chooseFile = async (file: File | null) => {
    if (!file) return;
    if (file.size > maxBytes) { setMessage({ text: `Filmen är ${sizeText(file.size)}. Den får vara högst ${sizeText(maxBytes)}.`, error: true }); return; }
    setLocalFile(file); setMessage(null); setSending(0); setUploadNotice(""); stopRef.current = false;
    try {
      const next = await uploadVideoFile(video.id, file, { request: (url, init) => api<PieceAnswer>(url, init, { change: false }) },
        { progress: (share) => setSending(share), notice: setUploadNotice, stopped: () => stopRef.current });
      onSaved(next); setMessage({ text: `Filmfilen är uppladdad till Workflow (${sizeText(file.size)}).` });
      if (active) void onScheduleChanged();
    } catch (cause) { setMessage({ text: (cause as Error).message, error: true }); } finally { setSending(null); setUploadNotice(""); }
  };
  const uploadThumbnail = async (blob: Blob, source: "own" | "frame") => {
    if (blob.size > THUMBNAIL_MAX_BYTES) { setMessage({ text: "Omslagsbilden får vara högst 2 MB.", error: true }); return; }
    setBusy(true); setMessage(null);
    try {
      const form = new FormData();
      form.set("kind", "thumbnail"); form.set("id", video.id); form.set("source", source); form.set("file", new File([blob], source === "frame" ? "bildruta.jpg" : "omslag", { type: blob.type }));
      const answer = await api<{ video: VideoView }>("/api/youtube/videos", { method: "POST", body: form });
      onSaved(answer.video); setMessage({ text: published ? "Omslagsbilden är bytt, också på YouTube." : "Omslagsbilden är sparad." });
      if (active) void onScheduleChanged();
    } catch (cause) { setMessage({ text: (cause as Error).message, error: true }); } finally { setBusy(false); }
  };

  const problem = publishProblem({ title: draft.title, description: draft.description, tags, fileReady: video.file.ready, madeForKids: draft.madeForKids, privacy: draft.privacy, categoryId: draft.categoryId || null });
  const publishReason = uploading ? "Filmen laddas upp just nu." : published ? "Filmen finns redan på YouTube." : sending !== null ? "Vänta tills filmfilen är uppladdad." : block ?? problem;
  const publish = async () => {
    const ok = await confirm({ title: "Publicera på YouTube?", message: `Filmen laddas upp till kanalen ${connection.channel?.name ?? ""} som ${privacyLabel(draft.privacy).toLowerCase()}. Uppladdningen sker på servern och fortsätter även om du stänger sidan.${connection.privateLocked && draft.privacy !== "private" ? " YouTube gör den privat tills Google har granskat API-projektet." : ""}`,
      confirmLabel: "Publicera", checkbox: { label: "Jag har läst titeln och beskrivningen och tittat på omslagsbilden.", required: true, testId: "video-publish-check" } });
    if (!ok) return;
    if (dirty && !(await save())) return;
    await act({ action: "publish", confirm: true }, "Filmen laddas upp till YouTube.");
    await onScheduleChanged();
  };
  const schedule = async (at: string) => {
    setScheduleError(null); setBusy(true);
    try {
      if (dirty && !(await save())) { setScheduleError("Filmen kunde inte sparas."); return; }
      await api("/api/schedule", { method: "POST", body: JSON.stringify({ action: "schedule-video", videoId: video.id, at, confirm: true }) });
      setScheduling(false); setMessage({ text: "Filmen är schemalagd." });
      await onScheduleChanged();
    } catch (cause) { setScheduleError((cause as Error).message); } finally { setBusy(false); }
  };
  const cancelUpload = async () => {
    if (await confirm({ title: "Avbryta uppladdningen?", message: "Filmen blir ett utkast igen. Det YouTube redan har fått publiceras inte.", confirmLabel: "Avbryt uppladdningen", cancelLabel: "Fortsätt" }))
      await act({ action: "cancel-upload" }, "Uppladdningen är avbruten.");
  };
  const removeFromYouTube = async () => {
    if (await confirm({ title: "Ta bort från YouTube?", message: "Filmen tas bort från kanalen, med sina visningar och kommentarer. Det går inte att ångra. Filmen och filen finns kvar här i Workflow.", confirmLabel: "Ta bort från YouTube", tone: "danger",
      checkbox: { label: "Jag förstår att filmen försvinner från YouTube.", required: true, testId: "video-remove-youtube-check" } }))
      await act({ action: "remove-youtube", confirm: true }, "Filmen är borttagen från YouTube.");
  };
  const remove = async () => {
    if (!(await confirm({ title: "Ta bort filmen ur Workflow?", message: `Filmen och filmfilen tas bort ur Workflow.${video.youtube ? " På YouTube ligger den kvar." : ""}`, confirmLabel: "Ta bort", tone: "danger" }))) return;
    setBusy(true);
    try { await api("/api/youtube/videos", { method: "POST", body: JSON.stringify({ action: "delete", id: video.id }) }); onRemoved(video.id); }
    catch (cause) { setMessage({ text: (cause as Error).message, error: true }); setBusy(false); }
  };

  const sent = video.upload ? uploadPercent(video.upload.sent, video.upload.total) : 0;
  const thumbnailUrl = video.thumbnail ? `/api/youtube/videos?thumbnail=${encodeURIComponent(video.id)}&v=${encodeURIComponent(video.thumbnail.version ?? "")}` : null;
  // The publication in words under the row: when, and what it waits for (as a post's).
  const scheduleNote = !item ? null : item.status === "needs_approval" ? `Ändrad efter schemaläggningen. Den laddas inte upp ${shortWhen(item.runAt)} förrän du trycker Godkänn.`
    : item.status === "running" ? "Lämnas till uppladdningen just nu."
    : item.status === "failed" ? `Uppladdningen ${shortWhen(item.runAt)} kunde inte börja${item.lastError ? `: ${item.lastError.trim().replace(/[.!]?$/, ".")}` : "."} Försök igen, eller schemalägg filmen som den ser ut nu.`
    : `Schemalagd till ${formatSwedish(item.runAt, WHEN)} · YouTube${item.attempts > 0 ? ` · försöker igen ${formatSwedish(item.nextAttemptAt, { timeStyle: "short" })}` : ""}.`;
  // The parts' summaries while folded.
  const category = connection.categories.find((one) => one.id === draft.categoryId)?.name ?? "Personer och bloggar";
  const playlist = connection.playlists.find((one) => one.id === draft.playlistId)?.name ?? (draft.playlistId ? video.playlistName ?? "Spellistan" : "ingen spellista");
  const seeing = [privacyLabel(draft.privacy), draft.madeForKids === null ? "barnfrågan obesvarad" : draft.madeForKids ? "gjord för barn" : "inte för barn", draft.aiGenerated ? "AI-märkt" : ""].filter(Boolean).join(" · ");
  return <div className="space-y-4" data-testid="video-editor">
    {confirmElement}
    <div className="flex flex-wrap items-center justify-end gap-2" data-testid="video-actions">
      {uploading ? <Button type="button" variant="outline" disabled={busy} onClick={() => void cancelUpload()} data-testid="video-cancel-upload"><Ban />Avbryt uppladdningen</Button> : <>
        <Button type="button" variant="ghost" className="text-destructive" disabled={busy || sending !== null} onClick={() => void remove()} data-testid="video-delete"><Trash2 />Ta bort</Button>
        <Button type="button" variant="outline" disabled={busy || !dirty} onClick={() => void save()} data-testid="video-save"><Save />{published ? "Spara på YouTube" : "Spara"}</Button>
        {/* Den schemalagda uppladdningens knappar (as Inlägg): here in the film's own row; Godkänn and Publicera nu need the saved film. */}
        {!published && item && item.status !== "running" ? <ScheduleItemButtons item={item} actions={actions} id={(name) => `video-schedule-${name}`} size="default" inPost nowReason={dirty ? "Spara först." : null} /> : null}
        {!published && (!item || item.status === "failed") ? <Button type="button" variant="outline" {...disabledReasonProps({ reason: busy ? null : publishReason, describedBy: "video-publish-reason", onClick: () => { setScheduleError(null); setScheduling(true); } })} disabled={busy} data-testid="video-schedule"><CalendarClock />Schemalägg</Button> : null}
        {!published && video.status === "failed" ? <Button type="button" variant="outline" disabled={busy || Boolean(block)} onClick={() => void act({ action: "retry" }, "Uppladdningen försöker igen.")} data-testid="video-retry"><RotateCcw />Försök igen</Button> : null}
        {!published && item?.status !== "scheduled" ? <Button type="button" {...disabledReasonProps({ reason: busy ? null : publishReason, describedBy: "video-publish-reason", onClick: () => void publish() })} disabled={busy} data-testid="video-publish"><Send />Publicera</Button> : null}
      </>}
    </div>
    {!uploading && !published ? <DisabledReason id="video-publish-reason" reason={publishReason} className="text-right" /> : null}
    <ScheduleDialog open={scheduling} title="Schemalägg filmen" text={`Filmen laddas upp till YouTube vid den tid du väljer, precis som den ser ut nu. Ändrar du den efteråt måste ändringen godkännas igen.${item?.status === "failed" ? " Den misslyckade tiden ersätts." : ""}`}
      check="Jag har läst titeln och beskrivningen och tittat på omslagsbilden." busy={busy} error={scheduleError} plan={plan}
      initial={item && item.status !== "failed" ? toSwedishDateTimeInput(item.runAt) : null}
      onCancel={() => setScheduling(false)} onConfirm={(at) => void schedule(at)} testId="video-schedule-dialog" />
    {/* What a save asks for follows the publication itself, so it is gone once Godkänn is pressed (2026-12-21). */}
    {message ? <p className={cn("notice", message.error && "text-destructive")} role="status" data-testid="video-message">{message.text}{message.saved && item?.status === "needs_approval" ? " Ändringen behöver godkännas – tryck Godkänn." : null}</p> : null}
    {scheduleNote ? <p className={cn("text-xs", item?.status === "failed" ? "text-destructive" : "text-muted-foreground")} data-testid="video-scheduled">{scheduleNote}</p> : null}
    {group ? <p className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="video-group"><Layers className="size-3.5" aria-hidden="true" />I gruppen {group.name} ({rhythmText(group)}).</p> : null}

    {uploading || video.status === "failed" ? <Panel title={uploading ? "Laddas upp till YouTube" : "Uppladdningen misslyckades"}>
      <div className="space-y-2" data-testid="video-upload-progress">
        <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={sent} aria-label="Uppladdat till YouTube">
          <div className={cn("h-full rounded-full", video.status === "failed" ? "bg-destructive" : "bg-primary")} style={{ width: `${sent}%` }} />
        </div>
        <p className="text-sm" data-testid="video-upload-state">{sent} % av {sizeText(video.upload?.total ?? 0)}.{uploading ? " Uppladdningen sker på servern, så du kan stänga sidan." : ""}</p>
        {video.upload?.error ? <p className={cn("text-sm", video.status === "failed" ? "text-destructive" : "text-muted-foreground")} data-testid="video-upload-error">{video.upload.error}</p> : null}
      </div>
    </Panel> : null}

    {published && video.youtube ? <Panel title="På YouTube">
      <div className="space-y-2 text-sm" data-testid="video-on-youtube">
        <p>Publicerad {video.publishedAt ? formatSwedish(video.publishedAt, WHEN) : ""} som {privacyLabel(video.youtube.privacy).toLowerCase()}.</p>
        {video.youtube.lockedPrivate ? <p className="text-muted-foreground" data-testid="video-locked-private">Du valde {privacyLabel(video.privacy).toLowerCase()}, men YouTube håller filmen privat tills Google har granskat API-projektet.</p> : null}
        {video.upload?.error ? <p className="text-muted-foreground" data-testid="video-steps-note">{video.upload.error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" asChild><a href={video.youtube.url} target="_blank" rel="noopener noreferrer" data-testid="video-open-youtube"><ExternalLink />Öppna på YouTube</a></Button>
          <Button type="button" variant="ghost" size="sm" className="text-destructive" disabled={busy} onClick={() => void removeFromYouTube()} data-testid="video-remove-youtube"><X />Ta bort från YouTube</Button>
        </div>
        <p className="text-xs text-muted-foreground">Ändrar du titel, beskrivning, taggar, kategori, vem som får se filmen eller omslagsbilden och trycker Spara på YouTube, ändras filmen där direkt.</p>
      </div>
    </Panel> : null}

    {/* The parts fold to a line each (as Inlägg's editor, 2026-12-20: "nu är det mycket scrollande"). */}
    <div className="space-y-3" data-testid="video-content">
      <EditorSection fold="video-file" title="Filmfilen" help="En färdig film i formatet MP4, MOV eller WebM. Den laddas upp till Workflow först och därifrån till YouTube." startFolded={starts.file}
        summary={video.file.ready ? `${video.file.name ?? "Filmen"} · ${sizeText(video.file.size ?? 0)}` : "Ingen filmfil ännu."}>
        <div className="space-y-3" data-testid="video-file">
          {video.file.ready ? <p className="text-sm" data-testid="video-file-ready"><Clapperboard className="mr-1.5 inline size-4 align-[-3px]" aria-hidden="true" />{video.file.name ?? "Filmen"} · {sizeText(video.file.size ?? 0)}</p>
            : <p className="text-sm text-muted-foreground">Ingen filmfil ännu. Den får vara högst {sizeText(maxBytes)}.</p>}
          {sending !== null ? <div className="space-y-1">
            <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(sending * 100)} aria-label="Uppladdat till Workflow"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.round(sending * 100)}%` }} /></div>
            <p className="text-xs text-muted-foreground" data-testid="video-file-progress">{Math.round(sending * 100)} % uppladdat. Låt sidan vara öppen tills filen är uppladdad.</p>
            {uploadNotice ? <p className="text-xs text-muted-foreground" role="status" data-testid="video-file-notice">{uploadNotice}</p> : null}
          </div> : null}
          {!video.youtube && !uploading ? <div><FileButton accept={ACCEPT_VIDEO} disabled={busy || sending !== null} inputTestId="video-file-input" onFiles={([file]) => void chooseFile(file ?? null)}><Upload />{video.file.ready ? "Byt filmfil" : "Välj filmfil"}</FileButton></div> : null}
        </div>
      </EditorSection>
      <EditorSection fold="video-thumbnail" title="Omslagsbild" help="Visas på YouTube innan filmen spelas. En egen bild eller en bildruta ur filmen, JPEG eller PNG, högst 2 MB." startFolded={starts.thumbnail}
        summary={!video.thumbnail ? "Ingen omslagsbild. YouTube väljer en bildruta själv." : video.thumbnail.source === "frame" ? "En bildruta ur filmen." : "En egen bild."}>
        <div className="space-y-3" data-testid="video-thumbnail">
          {/* eslint-disable-next-line @next/next/no-img-element -- the film's own cover picture from the app's own server. */}
          {thumbnailUrl ? <img src={thumbnailUrl} alt="Omslagsbilden" className="aspect-video w-full max-w-md rounded-md border object-cover" data-testid="video-thumbnail-image" />
            : <div className="flex aspect-video w-full max-w-md items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">Ingen omslagsbild. YouTube väljer då en bildruta själv.</div>}
          <div className="flex flex-wrap gap-2">
            <FileButton accept="image/jpeg,image/png" disabled={busy || uploading} inputTestId="video-thumbnail-input" onFiles={([file]) => { if (file) void uploadThumbnail(file, "own"); }}><ImagePlus />Ladda upp bild</FileButton>
            <Button type="button" variant="outline" disabled={busy || uploading} onClick={() => setFraming(true)} data-testid="video-frame"><Film />Välj bildruta</Button>
            {video.thumbnail ? <Button type="button" variant="ghost" className="text-destructive" disabled={busy || uploading} onClick={() => void (async () => { if (await confirm({ title: "Ta bort omslagsbilden?", message: "Bilden tas bort från filmen i Workflow. Det går inte att ångra.", confirmLabel: "Ta bort", tone: "danger" })) await act({ action: "thumbnail-remove" }, "Omslagsbilden är borttagen."); })()} data-testid="video-thumbnail-remove"><Trash2 />Ta bort bilden</Button> : null}
          </div>
        </div>
      </EditorSection>
      <FrameDialog open={framing} file={localFile} onFile={setLocalFile} onClose={() => setFraming(false)} onChosen={async (blob) => { setFraming(false); await uploadThumbnail(blob, "frame"); }} />
      <EditorSection fold="video-text" title="Titel och beskrivning" help="Det som står på YouTube." startFolded={false} summary={[draft.title.trim() || "Ingen titel", firstLine(draft.description, 60)].filter(Boolean).join(" · ")}>
        <fieldset disabled={uploading} className="space-y-3">
          <div className="field-stack"><div className="flex items-center justify-between gap-2"><label htmlFor="video-title" className="text-xs font-medium">Titel</label>
            <span className={cn("text-xs tabular-nums", draft.title.length > TITLE_MAX ? "text-destructive" : "text-muted-foreground")}>{draft.title.length}/{TITLE_MAX}</span></div>
            <Input id="video-title" value={draft.title} maxLength={TITLE_MAX + 20} onChange={(event) => set("title", event.target.value)} data-testid="video-title" /></div>
          <div className="field-stack"><label htmlFor="video-description" className="text-xs font-medium">Beskrivning</label>
            <textarea id="video-description" className="form-textarea min-h-32" value={draft.description} maxLength={5000} onChange={(event) => set("description", event.target.value)} data-testid="video-description" />
            <p className="text-xs text-muted-foreground">Länkar i beskrivningen blir klickbara på YouTube.</p></div>
        </fieldset>
      </EditorSection>
      <EditorSection fold="video-tags" title="Taggar" help="Hjälper YouTube att visa filmen för rätt personer." startFolded summary={tags.length ? tags.join(", ") : "Inga taggar."}>
        <fieldset disabled={uploading} className="space-y-3">
          <div className="field-stack"><div className="flex items-center justify-between gap-2"><label htmlFor="video-tags" className="text-xs font-medium">Taggar</label>
            <span className={cn("text-xs tabular-nums", tagsLength(tags) > TAGS_MAX_CHARS ? "text-destructive" : "text-muted-foreground")}>{tagsLength(tags)}/{TAGS_MAX_CHARS}</span></div>
            <Input id="video-tags" value={draft.tags} placeholder="elinstallation, laddbox, solceller" onChange={(event) => set("tags", event.target.value)} aria-describedby="video-tags-help" data-testid="video-tags" />
            <p id="video-tags-help" className="text-xs text-muted-foreground">Skilj taggarna åt med komma. De hjälper YouTube att visa filmen för rätt personer.</p></div>
        </fieldset>
      </EditorSection>
      <EditorSection fold="video-place" title="Kategori och spellista" help="Var filmen hamnar på YouTube." startFolded summary={`${category} · ${playlist}`}>
        <fieldset disabled={uploading} className="grid gap-3 sm:grid-cols-2">
          <div className="field-stack"><label htmlFor="video-category" className="text-xs font-medium">Kategori</label>
            <select id="video-category" className="form-select" value={draft.categoryId} onChange={(event) => set("categoryId", event.target.value)} data-testid="video-category">
              <option value="">Personer och bloggar (standard)</option>
              {connection.categories.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
            </select></div>
          <div className="field-stack"><label htmlFor="video-playlist" className="text-xs font-medium">Spellista</label>
            <select id="video-playlist" className="form-select" value={draft.playlistId} onChange={(event) => set("playlistId", event.target.value)} data-testid="video-playlist">
              <option value="">Ingen spellista</option>
              {connection.playlists.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
            </select>
            {!connection.playlists.length ? <p className="text-xs text-muted-foreground">Kanalen har inga spellistor. Skapa en på YouTube och tryck Kontrollera under Kopplingar.</p> : null}</div>
        </fieldset>
      </EditorSection>
      <EditorSection fold="video-seeing" title="Vem får se filmen" help="Synlighet, YouTubes fråga om barn och AI-märkningen." startFolded={starts.seeing} summary={seeing}>
        <fieldset disabled={uploading} className="space-y-3">
          <fieldset className="field-stack" data-testid="video-privacy">
            <legend className="text-xs font-medium">Vem får se filmen</legend>
            {PRIVACY_OPTIONS.map((option) => <label key={option.key} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-[var(--surface-hover)]">
              <input type="radio" name={`video-privacy-${video.id}`} value={option.key} checked={draft.privacy === option.key} onChange={() => set("privacy", option.key)} className="size-4 accent-[var(--primary)]" data-testid={`video-privacy-${option.key}`} />
              <span className="min-w-0"><span className="block text-sm font-medium">{option.label}</span><span className="block text-xs text-muted-foreground">{option.hint}</span></span>
            </label>)}
          </fieldset>
          <fieldset className="field-stack" data-testid="video-kids">
            <legend className="text-xs font-medium">Är filmen gjord för barn?</legend>
            <p className="text-xs text-muted-foreground">YouTube kräver svaret. En film för barn får till exempel inga kommentarer.</p>
            <div className="flex flex-wrap gap-x-6">
              {([[false, "Nej, den är inte gjord för barn"], [true, "Ja, den är gjord för barn"]] as const).map(([value, label]) => <label key={String(value)} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                <input type="radio" name={`video-kids-${video.id}`} checked={draft.madeForKids === value} onChange={() => set("madeForKids", value)} className="size-4 accent-[var(--primary)]" data-testid={`video-kids-${value ? "yes" : "no"}`} />{label}</label>)}
            </div>
          </fieldset>
          {/* The same box as in the post editor (2026-12-20); YouTube gets it as status.containsSyntheticMedia. */}
          <div className="field-stack" data-testid="video-ai">
            <CheckboxRow className="min-h-11" checked={draft.aiGenerated} aria-describedby="video-ai-help" onCheckedChange={(value) => set("aiGenerated", value === true)} data-testid="video-ai-generated" label="Innehåller AI-genererat ljud eller bild" />
            <p id="video-ai-help" className="text-xs text-muted-foreground" data-testid="video-ai-help">{draft.aiGenerated ? "YouTube märker filmen som ändrat eller syntetiskt innehåll." : "Kryssa i om bilden eller ljudet är gjort med AI."}</p>
          </div>
        </fieldset>
      </EditorSection>
    </div>
  </div>;
}

/**
 * Välj bildruta: the film file from this computer in the browser's own player (a blob address, nothing leaves the browser), a
 * slider for the moment, and the frame drawn as a JPEG of at most 1280 × 720 that is uploaded as the cover picture.
 */
function FrameDialog({ open, file, onFile, onClose, onChosen }: { open: boolean; file: File | null; onFile: (file: File) => void; onClose: () => void; onChosen: (blob: Blob) => void | Promise<void> }) {
  const [src, setSrc] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [at, setAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const player = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (!file || !open) return;
    const url = URL.createObjectURL(file);
    const timer = window.setTimeout(() => { setSrc(url); setError(null); }, 0);
    return () => { window.clearTimeout(timer); URL.revokeObjectURL(url); setSrc(null); };
  }, [file, open]);
  const take = () => {
    const element = player.current;
    if (!element || !element.videoWidth) { setError("Bildrutan kunde inte läsas. Pröva en annan tidpunkt."); return; }
    const scale = Math.min(1, 1280 / element.videoWidth, 720 / element.videoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(element.videoWidth * scale); canvas.height = Math.round(element.videoHeight * scale);
    canvas.getContext("2d")?.drawImage(element, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => { if (blob) void onChosen(blob); else setError("Bildrutan kunde inte sparas."); }, "image/jpeg", 0.85);
  };
  return <Modal open={open} onOpenChange={(next) => { if (!next) onClose(); }} title="Välj bildruta" size="compact" nativeScreen>
    <div className="space-y-3" data-testid="video-frame-dialog">
      {!file ? <>
        <p className="text-sm text-muted-foreground">Välj filmfilen på din dator. Den visas bara här i webbläsaren och laddas inte upp igen.</p>
        <div><FileButton accept={ACCEPT_VIDEO} inputTestId="video-frame-file" onFiles={([chosen]) => { if (chosen) onFile(chosen); }}><Upload />Välj filmfil</FileButton></div>
      </> : <>
        {src ? <video ref={player} src={src} muted playsInline preload="auto" className="aspect-video w-full rounded-md border bg-black object-contain" onLoadedMetadata={(event) => { setDuration(event.currentTarget.duration || 0); event.currentTarget.currentTime = Math.min(1, (event.currentTarget.duration || 0) / 2); }} data-testid="video-frame-player" /> : null}
        <div className="field-stack"><label htmlFor="video-frame-at" className="text-xs font-medium">Tidpunkt</label>
          <input id="video-frame-at" type="range" min={0} max={Math.max(0, duration)} step={0.1} value={at} onChange={(event) => { const value = Number(event.target.value); setAt(value); if (player.current) player.current.currentTime = value; }} className="w-full accent-[var(--primary)]" data-testid="video-frame-at" />
          <p className="text-xs text-muted-foreground tabular-nums">{at.toFixed(1).replace(".", ",")} s av {duration.toFixed(0)} s</p></div>
      </>}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: "Använd bildrutan", icon: <ImagePlus />, onClick: take, disabledReason: !file || !src ? "Välj filmfilen först." : null, testId: "video-frame-use" }} />
    </div>
  </Modal>;
}
