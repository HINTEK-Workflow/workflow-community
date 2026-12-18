"use client";

import { Empty } from "@/features/kfid/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Ban, CalendarClock, CalendarDays, Film, Globe, Group, Heart, ImagePlus, Images, Layers, List, Megaphone, MessageCircle, Plug, Plus, Save, Send, ShieldCheck, Trash2, Ungroup, X } from "lucide-react";
import { MediaLibraryDialog } from "@/features/website/media-picker";
import { ExtraImagesField, extraImageHref } from "./post-images";
import { PostVideoField, postVideoHref } from "./post-video-field";
import { videoShape } from "@/lib/meta/video";
import { PublishProgressPanel } from "./post-progress";
import { PostScheduleButton } from "@/features/schedule/post-schedule";
import { PostNewsletterFields, type PostNewsletterInfo } from "./post-newsletter-fields";
import { PostLookFields, type LogoAvailability } from "./post-look-fields";
import { HashtagField } from "./hashtag-field";
import { ChannelChoices } from "./channel-choice";
import { VideoLinkPicker } from "@/features/youtube/video-link-picker";
import { ChannelMarks, ScheduleLine, useScheduled, type ScheduleShow } from "@/features/schedule/scheduled-list";
import { cancellable, postPlan, ScheduleItemButtons, useScheduleActions, type ScheduleActions } from "@/features/schedule/schedule-actions";
import { GroupScheduleDialog, type GroupSchedulePlan, type SchedulePlan } from "@/features/schedule/schedule-dialog";
import { GroupBar, groupNext, SortableGroupPosts } from "@/features/schedule/post-groups";
import { initialCalendarMode, PostsCalendar, type CalendarMode, type UndatedRow } from "@/features/schedule/posts-calendar";
import { PeriodStepper } from "@/components/ui/period-stepper";
import { movePlanningCalendar, planningCalendarDays, planningCalendarTitle } from "@/lib/workflow/planning-calendar-summary";
import { daysPeriod, monthPeriod, periodQuery } from "@/lib/schedule/period";
import { channelText, type ScheduledView } from "@/lib/schedule/labels";
import type { GroupView } from "@/lib/schedule/groups-server";
import { GROUP_STATE_LABEL } from "@/lib/schedule/groups";
import { rhythmText } from "@/lib/schedule/rhythm";
import { calendarEntries, groupSchedule, movedTo, otherItems, otherItemState, POST_STATE_LABEL, postItem, postState, shortWhen, type CalendarEntry } from "@/lib/schedule/summary";
import { PageHeader, SplitPane, SplitPaneNav, SplitPaneNavRow, splitPanePillWidth, type SplitPaneNavGroup, type SplitPaneNavItem } from "@/components/page-shell";
import { Segmented } from "@/components/list-filter-bar";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { Input } from "@/components/ui/input";
import { DisabledReason, disabledReasonProps } from "@/components/ui/disabled-reason";
import { api } from "@/features/kfid/api";
import { DISCARD_QUESTION, useConfirm } from "@/features/kfid/confirm";
import { Panel, RowsSkeleton, ShowMore } from "@/features/kfid/ui";
import { useFoldMemory } from "@/features/workflow/use-fold-memory";
import { DelayedSkeleton } from "@/components/skeleton";
import { formatSwedish } from "@/lib/swedish-time";
import { useLoadEffect } from "@/lib/use-load-effect";
import { foldIsShut } from "@/lib/workflow/fold-memory";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";
import { announce, notice } from "@/lib/workflow/toast";
import { cn } from "@/lib/utils";
import type { LinkedInView } from "@/lib/linkedin/server";
import type { MetaView, PostView } from "@/lib/meta/server";
import { FORMAT_LABEL, PURPOSE_LABEL, type AssignmentView } from "@/lib/content-assignments/model";
import {
  BODY_MAX, CAPTION_STORE_MAX, captionLimit, deleteManyMessage, deleteManyQuestion, facebookCaption, HEADING_MAX, INSTAGRAM_TEXT_MAX, instagramCaption, GRID_CROP, IMAGE_WIDTH, LINKEDIN_COMMENTARY_MAX, linkedInCommentary, postProblem, VERSION_TOKEN,
} from "@/lib/meta/text";
import { currentAppVersion } from "@/lib/release-notes";
import { AI_NAME } from "@/lib/ai/assistant-name";

/**
 * Inlägg (2026-11-10): the company's posts for its Facebook page, Instagram account and – since 2026-11-11 – LinkedIn. A
 * post is always a draft until an admin presses Publicera or Schemalägg: the tree to the left, the open post to the right. Testpublicering
 * tries the whole way without anything becoming public. Each channel needs the company's switch under Kopplingar; the server refuses
 * otherwise.
 *
 * Grupper (2026-12-01): a group of posts is a row in the same tree that folds out to its posts (in order by dragging). Ticking
 * posts and pressing Schemalägg asks first for the group's name (or an existing group) and spreads them by the group's rhythm; Slå
 * ihop and Dela upp work on the ticked posts. Opening a post keeps the page where it is, unsaved changes ask Kasta ändringarna?
 * before another post opens, and Spara says Sparat.
 *
 * 2026-12-03 ("otroligt klumpig och mycket att scrolla"):
 * - No panel Schemalagt above the tree: one line at the top – the next publication, and how many wait for approval or failed as
 *   filters of the tree and the calendar (ScheduleLine).
 * - The tree shows everything: each post's planned (or published) time, its channels and its state – Schemalagt, Publicerat ✓,
 *   Misslyckades, Väntar på godkännande, Utkast (Avbrutet never; a post with a time is never Utkast). A group's row says its rhythm
 *   and its next time. The website's and the films' publications stand under a row of their own. Markera alla and the bulk buttons
 *   (Schemalägg, Slå ihop, Dela upp, Avbryt markerade, Ta bort markerade) are in the tree's own head row.
 * - The open post's publication is acted on in its own button row (Godkänn, Ändra tid, Försök igen, Publicera nu, Avbryt), beside
 *   Spara and Schemalägg.
 * - Lista | Kalender in the header (?visa=kalender): a month (a week on a phone) with every publication on its day; a click opens
 *   it and dragging it to another day is Ändra tid.
 * - The editor's parts fold to a short summary, and the preview is a tab of its own (Innehåll | Förhandsvisning).
 */
export const POSTS_VIEW = "/?view=company_posts";
const postHref = (id: string) => `${POSTS_VIEW}&post=${encodeURIComponent(id)}`;
const CALENDAR_HREF = `${POSTS_VIEW}&visa=kalender`;
const videoHref = (id: string) => `/?view=company_videos&video=${encodeURIComponent(id)}`;
const WEBSITE_HREF = "/?view=company_website";
const CONNECTIONS = "/?view=advanced&section=web";
/** The marks of a publication of the website or of a film in the tree (a post's own id is never one). */
const ITEM_MARK = "item:";

const STATUS: Record<string, string> = { draft: "Utkast", publishing: "Publiceras", published: "Publicerat", partial: "Delvis publicerat", failed: "Misslyckades" };
const SOURCE: Record<string, string> = { website: "Från Min webbsida", release: "Ny version", manual: "", api: "Uppdrag via API" };

type Draft = Pick<PostView, "heading" | "body" | "caption" | "hashtags" | "link" | "template" | "logoVariant" | "logoSize" | "logoPlate" | "toFacebook" | "toInstagram" | "toLinkedIn" | "toNewsletter" | "newsletterMail" | "toStory"
  | "instagramText" | "campaignLinks" | "aiGenerated">;
const draftOf = (post: PostView): Draft => ({ heading: post.heading, body: post.body, caption: post.caption, hashtags: post.hashtags, link: post.link, template: post.template, logoVariant: post.logoVariant, logoSize: post.logoSize, logoPlate: post.logoPlate, toFacebook: post.toFacebook, toInstagram: post.toInstagram, toLinkedIn: post.toLinkedIn, toNewsletter: post.toNewsletter, newsletterMail: post.newsletterMail, toStory: post.toStory,
  instagramText: post.instagramText, campaignLinks: post.campaignLinks, aiGenerated: post.aiGenerated });
/** A finished run is shown when the post is opened again within this time (the result of a run that went on while away). */
const RECENT_RUN_MS = 60 * 60_000;
const same = (left: Draft, right: Draft) => JSON.stringify(left) === JSON.stringify(right);

/** Why nothing can be published now, or null. */
export function publishBlock(connection: MetaView | null): string | null {
  if (!connection || connection.status === "missing") return "Koppla Facebook och Instagram under Kopplingar först.";
  if (connection.status === "choose" || !connection.page) return "Välj Facebooksida under Kopplingar först.";
  if (connection.status === "invalid") return connection.statusMessage ?? "Kopplingen fungerar inte. Hämta en ny token under Kopplingar.";
  if (!connection.publishingApproved) return "Publicering är avstängd. Slå på den under Kopplingar.";
  return null;
}

/** Why nothing can be published to LinkedIn now, or null. */
export function linkedInBlock(linkedin: LinkedInView | null): string | null {
  if (!linkedin || linkedin.status === "missing" || !linkedin.connected) return "Koppla LinkedIn under Kopplingar först.";
  if (linkedin.status === "choose" || !linkedin.author) return "Välj var LinkedIn-inläggen ska publiceras under Kopplingar först.";
  if (linkedin.status === "invalid") return linkedin.statusMessage ?? "Kopplingen till LinkedIn fungerar inte. Koppla igen under Kopplingar.";
  if (!linkedin.publishingApproved) return "Publicering till LinkedIn är avstängd. Slå på den under Kopplingar.";
  return null;
}

/** The first reason among the channels the draft uses, or null. */
const draftBlock = (draft: Pick<Draft, "toFacebook" | "toInstagram" | "toLinkedIn">, meta: string | null, linkedin: string | null) =>
  ((draft.toFacebook || draft.toInstagram) && meta) || (draft.toLinkedIn && linkedin) || null;

/** The open group dialog: the posts it schedules, the group chosen from the start, and whether the group is fixed (a group's own bar). */
type GroupDialog = { postIds: string[]; groupId: string | null; fixed: boolean };

export function PostsPage({ post: chosen }: { post: string | null }) {
  const router = useRouter();
  const params = useSearchParams();
  // Ny serie and I tur och ordning are gone (2026-12-01): their old addresses lead to the post list.
  const legacy = Boolean(params?.get("series") || params?.get("queue"));
  useEffect(() => { if (legacy) router.replace(POSTS_VIEW, { scroll: false }); }, [legacy, router]);
  // Lista | Kalender (2026-12-03): in the address, so Tillbaka from a post opened in the calendar comes back to it.
  const calendar = params?.get("visa") === "kalender";
  const [posts, setPosts] = useState<PostView[] | null>(null);
  const [connection, setConnection] = useState<MetaView | null>(null);
  const [linkedin, setLinkedin] = useState<LinkedInView | null>(null);
  // Även som nyhetsbrev (2026-11-12): only the person with Utskick gets it from the server; null hides the choice.
  const [newsletter, setNewsletter] = useState<PostNewsletterInfo>(null);
  // Logga (2026-11-13): which of the company's logos exist, for the editor's choice.
  const [logos, setLogos] = useState<LogoAvailability | null>(null);
  // Kampanjlänkar (2026-11-16): the installation's own hosts, for the preview of each channel's links.
  const [campaignHosts, setCampaignHosts] = useState<string[]>([]);
  const [error, setError] = useState("");
  // Visa fler (2026-12-06): the tree reads the posts of a month and the calendar those of its month or week, not every post;
  // the drafts without a time come a page at a time under them. The period is the page's, so Lista and Kalender read the same way.
  const [anchor, setAnchor] = useState(() => new Date());
  const [calendarMode, setCalendarMode] = useState<CalendarMode>(initialCalendarMode);
  const period = calendar ? daysPeriod(planningCalendarDays(anchor, calendarMode)) : monthPeriod(anchor);
  const periodKey = periodQuery(period);
  const [drafts, setDrafts] = useState<{ next: string | null; total: number } | null>(null);
  const [draftsBusy, setDraftsBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const result = await api<{ posts: PostView[]; drafts?: { next: string | null; total: number }; connection: MetaView; linkedin?: LinkedInView; newsletter?: PostNewsletterInfo; logos?: LogoAvailability; campaignHosts?: string[] }>(`/api/meta/posts?${periodKey}`, { cache: "no-store" });
      setPosts(result.posts); setDrafts(result.drafts ?? null); setConnection(result.connection); setLinkedin(result.linkedin ?? null); setNewsletter(result.newsletter ?? null); setLogos(result.logos ?? null); setCampaignHosts(result.campaignHosts ?? []); setError("");
    } catch (cause) { setError((cause as Error).message); }
  }, [periodKey]);
  useLoadEffect(load);
  /** Visa fler: the next page of drafts without a time, added under the posts shown (each post once). */
  const moreDrafts = async () => {
    if (!drafts?.next) return;
    setDraftsBusy(true);
    try {
      const page = await api<{ posts: PostView[]; next: string | null; total: number }>(`/api/meta/posts?drafts=1&cursor=${encodeURIComponent(drafts.next)}`, { cache: "no-store" });
      setPosts((current) => { const seen = new Set((current ?? []).map((item) => item.id)); return [...(current ?? []), ...page.posts.filter((item) => !seen.has(item.id))]; });
      setDrafts({ next: page.next, total: page.total });
    } catch (cause) { announce((cause as Error).message, true); } finally { setDraftsBusy(false); }
  };
  // The company's scheduled publications (posts, pages and films) and its groups: the top line, the tree, the calendar and the editor.
  const scheduled = useScheduled({ period: periodKey });
  const items = scheduled.items;
  const groups = useMemo(() => scheduled.groups ?? [], [scheduled.groups]);
  const groupOf = useMemo(() => new Map(groups.map((group) => [group.id, group])), [groups]);
  const reloadAll = useCallback(async () => { await Promise.all([load(), scheduled.reload()]); }, [load, scheduled]);
  const [show, setShow] = useState<ScheduleShow>("all");
  const [creating, setCreating] = useState(false);
  const metaBlock = publishBlock(connection);
  const liBlock = linkedInBlock(linkedin);
  const [confirm, confirmElement] = useConfirm();
  // Kasta ändringarna? (2026-12-01): the open post tells whether it has unsaved changes.
  const dirtyRef = useRef(false);
  const trackDirty = useCallback((dirty: boolean) => { dirtyRef.current = dirty; }, []);
  const mayLeave = async () => !dirtyRef.current || (await confirm(DISCARD_QUESTION)) === true;
  const create = async (group?: GroupView) => {
    if (!(await mayLeave())) return;
    setCreating(true);
    try {
      // A new post goes where publishing works: Facebook (and Instagram when the page has it) unless only LinkedIn is ready, and LinkedIn when it is.
      // In a group (2026-12-01) it starts with the group's settings instead.
      const channels = { toFacebook: !metaBlock || Boolean(liBlock), toInstagram: Boolean(connection?.instagram) && (!metaBlock || Boolean(liBlock)), toLinkedIn: !liBlock };
      const result = await api<{ post: PostView }>("/api/meta/posts", { method: "POST", body: JSON.stringify(group ? { action: "create", groupId: group.id } : { action: "create", ...channels }) });
      dirtyRef.current = false;
      setPosts((current) => [result.post, ...(current ?? [])]);
      if (group) { setFolded((current) => ({ ...current, [group.id]: true })); void scheduled.reload(); }
      router.push(postHref(result.post.id), { scroll: false });
    } catch (cause) { setError((cause as Error).message); } finally { setCreating(false); }
  };
  const open = calendar ? null : posts?.find((item) => item.id === chosen) ?? null;
  // A post from another period (a link, a notice, the calendar): read on its own and shown with the others (Visa fler, 2026-12-06).
  const missing = !calendar && chosen && posts && !open ? chosen : null;
  useEffect(() => {
    if (!missing) return;
    let active = true;
    api<{ post: PostView }>(`/api/meta/posts?id=${encodeURIComponent(missing)}`, { cache: "no-store" }).then(
      (answer) => { if (active) setPosts((current) => current && !current.some((item) => item.id === answer.post.id) ? [answer.post, ...current] : current); },
      () => undefined,
    );
    return () => { active = false; };
  }, [missing]);
  const openGroup = open?.groupId ? groupOf.get(open.groupId) ?? null : null;
  // Ändra tid, Avbryt, Publicera nu, Godkänn, Försök igen: one set for the open post's row and the calendar's dragging.
  const actions = useScheduleActions({ items, rhythm: openGroup ? { weekdays: openGroup.weekdays, time: openGroup.time } : scheduled.rhythm, onChanged: reloadAll });
  // Innehållsuppdrag (2026-11-25): a change's answer has no assignment; the one read with the list stays on the post.
  const replace = useCallback((next: PostView) => setPosts((current) => (current ?? []).map((item) => (item.id === next.id ? { ...next, assignment: next.assignment ?? item.assignment } : item))), []);
  const remove = (id: string) => { dirtyRef.current = false; setPosts((current) => (current ?? []).filter((item) => item.id !== id)); setSelected((current) => current.filter((one) => one !== id)); router.push(POSTS_VIEW, { scroll: false }); void scheduled.reload(); };
  // Ta bort markerade (2026-11-28): a box per row and Markera alla in the tree; the server skips what is published.
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  // Ärende #14 (2026-12-03): what a bulk action answers is a toast that leaves by itself, never a band that stays on the page.
  const tell = (message: { text: string; error: boolean }) => (message.error ? announce(message.text, true) : notice(message.text));
  const marked = selected.filter((one) => posts?.some((item) => item.id === one));
  const markedPosts = (posts ?? []).filter((item) => marked.includes(item.id));
  const markedGroups = [...new Set(markedPosts.flatMap((item) => (item.groupId ? [item.groupId] : [])))];
  const markedLoose = markedPosts.filter((item) => !item.groupId).length;
  // Avbryt markerade (2026-12-01, in the tree since 2026-12-03): the marked posts' planned publications and the marked pages' and films'.
  const cancelIds = [...new Set([
    ...markedPosts.flatMap((item) => { const one = items ? postItem(item.id, items) : null; return one && cancellable(one) ? [one.id] : []; }),
    ...selected.flatMap((one) => { if (!one.startsWith(ITEM_MARK)) return []; const item = items?.find((entry) => entry.id === one.slice(ITEM_MARK.length)); return item && cancellable(item) ? [item.id] : []; }),
  ])];
  const cancelMarked = async () => { if (await actions.cancelMany(cancelIds)) setSelected([]); };
  const removeMarked = async () => {
    if (!marked.length) return;
    if (!(await confirm({ title: deleteManyQuestion(marked.length), message: "Det går inte att ångra.", confirmLabel: "Ta bort", tone: "danger" }))) return;
    setBulkBusy(true);
    try {
      const result = await api<{ removed: number; skipped: number }>("/api/meta/posts", { method: "POST", body: JSON.stringify({ action: "delete-many", ids: marked }) });
      tell(deleteManyMessage(result.removed, result.skipped));
      setSelected([]);
      await reloadAll();
      if (chosen && marked.includes(chosen) && result.removed) router.push(POSTS_VIEW, { scroll: false });
    } catch (cause) { tell({ text: (cause as Error).message, error: true }); } finally { setBulkBusy(false); }
  };
  // Grupper (2026-12-01): Dela upp and Slå ihop on the ticked posts.
  const groupAction = async (action: "group-split" | "group-merge", question: { title: string; message: string; confirmLabel: string }, done: (answer: Record<string, number>) => string) => {
    if (!(await confirm({ ...question, cancelLabel: "Avbryt" }))) return;
    setBulkBusy(true);
    try {
      const answer = await api<Record<string, number>>("/api/schedule", { method: "POST", body: JSON.stringify({ action, postIds: marked }) });
      setSelected([]);
      await reloadAll();
      notice(done(answer));
    } catch (cause) { tell({ text: (cause as Error).message, error: true }); } finally { setBulkBusy(false); }
  };
  const split = () => groupAction("group-split", { title: "Dela upp?", message: "De markerade inläggen tas ur sina grupper. En grupp där alla inlägg är markerade tas bort. Inläggen och deras tider finns kvar.", confirmLabel: "Dela upp" },
    (answer) => [answer.dissolved ? `${answer.dissolved} ${answer.dissolved === 1 ? "grupp delades upp" : "grupper delades upp"}.` : "", answer.out ? `${answer.out} inlägg togs ur sin grupp.` : ""].filter(Boolean).join(" ") || "Klart.");
  const merge = () => groupAction("group-merge", { title: "Slå ihop till en grupp?", message: "Grupperna och de markerade inläggen utanför blir en grupp, i den ordning de är planerade. Tiderna ändras inte.", confirmLabel: "Slå ihop" },
    (answer) => `Grupperna är ihopslagna (${answer.count ?? 0} inlägg).`);
  // Schemalägg with ticked posts, or a group's own Schemalägg: the group dialog.
  const [groupDialog, setGroupDialog] = useState<GroupDialog | null>(null);
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  const scheduleMarked = () => {
    const ids = markedPosts.filter((item) => item.status !== "published" && item.status !== "publishing").map((item) => item.id);
    if (!ids.length) { tell({ text: "De markerade inläggen är redan publicerade.", error: true }); return; }
    setGroupError(null);
    setGroupDialog({ postIds: ids, groupId: markedGroups.length === 1 && !markedLoose ? markedGroups[0] : null, fixed: false });
  };
  const scheduleGroup = (group: GroupView) => {
    const ids = group.postIds.filter((id) => { const item = posts?.find((one) => one.id === id); return item && item.status !== "published" && item.status !== "publishing"; });
    setGroupError(null);
    setGroupDialog({ postIds: ids, groupId: group.id, fixed: true });
  };
  const confirmGroup = async (plan: GroupSchedulePlan) => {
    setGroupBusy(true); setGroupError(null);
    try {
      const answer = await api<{ groupId: string; scheduled: number; skipped: string[] }>("/api/schedule", { method: "POST", body: JSON.stringify({ action: "group-schedule", ...plan, confirm: true }) });
      setGroupDialog(null); setSelected([]);
      await reloadAll();
      setFolded((current) => ({ ...current, [answer.groupId]: true }));
      if (answer.skipped.length) tell({ text: `${answer.scheduled} inlägg schemalades. Inte: ${answer.skipped.join(" ")}`, error: true });
      else notice(`${answer.scheduled} ${answer.scheduled === 1 ? "inlägg är schemalagt" : "inlägg är schemalagda"}.`);
    } catch (cause) { setGroupError((cause as Error).message); } finally { setGroupBusy(false); }
  };
  // Dra och släpp (2026-12-01): the group's new order; its planned times follow it.
  const [ordering, setOrdering] = useState(false);
  const reorder = async (group: GroupView, order: string[]) => {
    setOrdering(true);
    try {
      const answer = await api<{ moved: number }>("/api/schedule", { method: "POST", body: JSON.stringify({ action: "group-reorder", groupId: group.id, postIds: order }) });
      await scheduled.reload();
      notice(answer.moved ? `Ordningen är sparad. ${answer.moved} inlägg fick nya tider.` : "Ordningen är sparad.");
    } catch (cause) { tell({ text: (cause as Error).message, error: true }); await scheduled.reload(); } finally { setOrdering(false); }
  };
  // Which groups are folded out: the open post's group unless the person closed it; the website's and films' row starts folded.
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const isOpen = (group: GroupView) => folded[group.id] ?? (open?.groupId === group.id);
  // Kalender: Ändra tid by dragging keeps the clock; a click opens the post (in the list) or the film's or the page's own place.
  const openEntry = (entry: CalendarEntry) => router.push(entry.kind === "post" ? postHref(entry.targetId) : entry.kind === "video" ? videoHref(entry.targetId) : WEBSITE_HREF, { scroll: false });
  const moveEntry = (entry: CalendarEntry, day: string) => {
    const item = items?.find((one) => one.id === entry.itemId);
    const at = item ? movedTo(item.runAt, day) : null;
    if (item && at) void actions.moveTo(item, at);
  };

  const newButton = <Button type="button" onClick={() => void create()} disabled={creating || !posts} data-testid="post-new"><Plus />Nytt inlägg</Button>;
  const viewToggle = <Segmented label="Visa som" value={calendar ? "calendar" : "list"} testId="posts-view"
    onChange={async (value) => { if (value === "calendar" && !(await mayLeave())) return; router.push(value === "calendar" ? CALENDAR_HREF : chosen ? postHref(chosen) : POSTS_VIEW, { scroll: false }); }}
    options={[{ value: "list", label: "Lista", icon: <List aria-hidden="true" /> }, { value: "calendar", label: "Kalender", icon: <CalendarDays aria-hidden="true" /> }]} />;
  // Sidans huvudåtgärd (2026-11-15, 2026-12-01): only Nytt inlägg stands up to the right (Lista | Kalender stands in the row over the list, 2026-12-14),
  // also while a post is open; the open post's own buttons stand in its row.
  const headerActions = newButton;
  if (error && !posts) return <div className="space-y-4"><PageHeader title="Webb och inlägg" actions={newButton} /><p className="notice text-destructive" role="alert">{error}</p></div>;
  // The page's notice: only when no channel can be used (LinkedIn's reason once LinkedIn is connected, else Meta's).
  const block = metaBlock && liBlock ? (linkedin?.connected ? liBlock : metaBlock) : null;
  const now = new Date();
  const stateOf = (item: PostView) => (items ? postState(item, items) : null);
  const visible = (item: PostView) => show === "all" || stateOf(item)?.state === show;
  // Visa fler under the tree and the calendar's Utan tid: the next drafts without a time (the server counts them).
  const shownDrafts = (posts ?? []).filter((item) => items && !stateOf(item)?.at).length;
  const draftsMore = drafts ? <ShowMore shown={shownDrafts} total={drafts.total} hasMore={Boolean(drafts.next)} busy={draftsBusy} onMore={() => void moreDrafts()} label="Visa fler utkast" testId="posts-drafts-more" /> : null;
  // The tree's month (the calendar has its own stepper): the posts with a time in it, and the drafts without one.
  const monthBar = <div className="mb-2 flex flex-wrap items-center justify-between gap-2" data-testid="posts-period">
    <p className="text-sm font-semibold" aria-live="polite" data-testid="posts-period-title">{planningCalendarTitle(anchor, "month")}</p>
    <PeriodStepper previousLabel="Föregående månad" nextLabel="Nästa månad" onPrevious={() => setAnchor((current) => movePlanningCalendar(current, "month", -1))}
      onNext={() => setAnchor((current) => movePlanningCalendar(current, "month", 1))} today={{ label: "I dag", onClick: () => setAnchor(new Date()) }} />
  </div>;
  const rowOf = (item: PostView): SplitPaneNavItem => {
    const row = stateOf(item);
    const label = row ? POST_STATE_LABEL[row.state] : null;
    // A post's row: its state, its time (planned or published) and the publication's own channels; nothing is guessed while the
    // schedule is read ("Hämtar…"), so a planned post never shows as Utkast.
    return { href: postHref(item.id), title: item.heading.trim() || "Utan rubrik", icon: item.video ? Film : Megaphone, testId: `post-row-${item.id}`, current: item.id === open?.id, selectId: item.id,
      status: row && label ? { label: label.label, tone: label.tone, detail: row.at ? shortWhen(row.at, now) : SOURCE[item.source] ?? "" } : null,
      marks: row ? <ChannelMarks channels={row.channels} /> : null };
  };
  // The tree: each group where its newest post would stand, folding out to its bar and its posts in the group's order; the loose
  // posts as before; the website's and the films' publications last, under a row of their own.
  const byId = new Map((posts ?? []).map((item) => [item.id, item]));
  const others = items ? otherItems(items).filter((item) => show === "all" || item.status === show) : [];
  const otherRow = (item: ScheduledView): SplitPaneNavItem => {
    const label = POST_STATE_LABEL[otherItemState(item)];
    return { href: item.kind === "video" ? videoHref(item.targetId) : WEBSITE_HREF, title: item.title.trim() || (item.kind === "video" ? "Utan titel" : "Sidan"), icon: item.kind === "video" ? Film : Globe,
      testId: `scheduled-row-${item.id}`, current: false, selectId: cancellable(item) ? `${ITEM_MARK}${item.id}` : undefined,
      status: { label: label.label, tone: label.tone, detail: shortWhen(item.publishedAt ?? item.runAt, now) }, marks: <ChannelMarks channels={item.channels} /> };
  };
  const pillWidth = splitPanePillWidth([...(posts ?? []).map(rowOf), ...groups.map((group) => ({ status: { label: GROUP_STATE_LABEL[group.state].label, tone: GROUP_STATE_LABEL[group.state].tone } })), ...others.map(otherRow)]);
  const listItems: (SplitPaneNavItem | SplitPaneNavGroup)[] = [];
  const shownGroups = new Set<string>();
  for (const item of posts ?? []) {
    const group = item.groupId ? groupOf.get(item.groupId) : null;
    if (!group) { if (visible(item)) listItems.push(rowOf(item)); continue; }
    if (shownGroups.has(group.id)) continue;
    shownGroups.add(group.id);
    const children = group.postIds.flatMap((id) => { const child = byId.get(id); return child && visible(child) ? [rowOf(child)] : []; });
    if (show !== "all" && !children.length) continue;
    const state = GROUP_STATE_LABEL[group.state];
    listItems.push({ group: true, key: group.id, title: group.name, icon: Layers, testId: `post-group-${group.id}`, open: isOpen(group), selectIds: children.flatMap((child) => (child.selectId ? [child.selectId] : [])),
      onToggle: () => setFolded((current) => ({ ...current, [group.id]: !isOpen(group) })),
      status: { label: state.label, tone: state.tone, detail: `${rhythmText(group)} · ${groupNext(group, items, now)}` }, marks: <ChannelMarks channels={group.channels} />,
      children: <>
        <GroupBar group={group} items={items} connection={connection} linkedin={linkedin} metaBlock={metaBlock} linkedInBlock={liBlock} campaignHost={host(campaignHosts)} actions={{ onSchedule: scheduleGroup, onChanged: reloadAll }} />
        <SortableGroupPosts groupId={group.id} items={children} keepScroll pillWidth={pillWidth} disabled={ordering || show !== "all"}
          selection={{ selected, onChange: setSelected }} onMove={(order) => void reorder(group, order)} onNewPost={group.count < 60 ? () => void create(group) : undefined} />
      </> });
  }
  if (others.length) {
    const rows = others.map(otherRow);
    const upcoming = others.find(cancellable);
    const lead = POST_STATE_LABEL[otherItemState(upcoming ?? others[others.length - 1])];
    listItems.push({ group: true, key: "others", title: "Webbplatsen och filmer", icon: Globe, testId: "post-group-others", open: folded.others ?? false, selectIds: rows.flatMap((row) => (row.selectId ? [row.selectId] : [])),
      onToggle: () => setFolded((current) => ({ ...current, others: !(current.others ?? false) })),
      status: { label: lead.label, tone: lead.tone, detail: `${others.length} st · ${upcoming ? `Nästa: ${shortWhen(upcoming.runAt, now)}` : "Inget schemalagt"}` },
      children: <ul className="divide-y" data-testid="post-others">{rows.map((row) => <SplitPaneNavRow key={row.href + row.testId} item={row} area="tools" selection={{ selected, onChange: setSelected }} pillWidth={pillWidth} indent />)}</ul> });
  }
  const dialogPosts = groupDialog ? groupDialog.postIds.flatMap((id) => { const item = byId.get(id); return item ? [{ id, title: item.heading.trim() || "Utan rubrik" }] : []; }) : [];
  const selectionActions = <>
    {marked.length ? <Button type="button" size="sm" variant="outline" className="max-sm:min-h-11" disabled={bulkBusy} onClick={scheduleMarked} data-testid="posts-schedule-marked"><CalendarClock />Schemalägg ({marked.length})</Button> : null}
    {markedGroups.length > 1 || (markedGroups.length === 1 && markedLoose) ? <Button type="button" size="sm" variant="outline" className="max-sm:min-h-11" disabled={bulkBusy} onClick={() => void merge()} data-testid="posts-merge-marked"><Group />Slå ihop</Button> : null}
    {markedGroups.length ? <Button type="button" size="sm" variant="outline" className="max-sm:min-h-11" disabled={bulkBusy} onClick={() => void split()} data-testid="posts-split-marked"><Ungroup />Dela upp</Button> : null}
    {cancelIds.length ? <Button type="button" size="sm" variant="outline" className="max-sm:min-h-11 text-destructive" disabled={bulkBusy || Boolean(actions.busy)} onClick={() => void cancelMarked()} data-testid="posts-cancel-marked"><X />Avbryt markerade ({cancelIds.length})</Button> : null}
    {marked.length ? <Button type="button" variant="destructive" size="sm" className="max-sm:min-h-11" disabled={bulkBusy} onClick={() => void removeMarked()} data-testid="posts-delete-marked"><Trash2 />Ta bort markerade ({marked.length})</Button> : null}
  </>;
  // Kalender: the publications on their days (the filter of the top line applies), and the drafts and the groups without a time beside them.
  const entries = posts && items ? calendarEntries(posts, items).filter((entry) => show === "all" || entry.state === show) : [];
  const undated: UndatedRow[] = [];
  if (posts && items && show === "all") {
    const idle = new Set(groups.filter((group) => !groupSchedule(group, items).planned && group.postIds.some((id) => { const one = byId.get(id); return Boolean(one) && stateOf(one!)?.state === "draft"; })).map((group) => group.id));
    for (const group of groups) if (idle.has(group.id)) undated.push({ key: `group:${group.id}`, href: group.postIds[0] ? postHref(group.postIds[0]) : POSTS_VIEW, title: group.name, detail: `Grupp · ${group.count} inlägg · ${rhythmText(group)}`, kind: "group", testId: `posts-calendar-group-${group.id}` });
    for (const item of posts) if (stateOf(item)?.state === "draft" && !(item.groupId && idle.has(item.groupId))) undated.push({ key: item.id, href: postHref(item.id), title: item.heading.trim() || "Utan rubrik", detail: [item.groupId ? `I gruppen ${groupOf.get(item.groupId)?.name ?? ""}` : "", SOURCE[item.source] ?? ""].filter(Boolean).join(" · ") || "Utkast", kind: item.video ? "film" : "post", testId: `posts-calendar-draft-${item.id}` });
  }
  return <div className="space-y-4" data-testid="posts-page">
    <PageHeader title="Webb och inlägg" description="Inlägg till Facebook, Instagram och LinkedIn. Inget publiceras förrän du trycker Publicera eller Schemalägg." actions={headerActions} />
    {block && connection ? <div className="notice flex flex-wrap items-center gap-3" data-testid="posts-guard">
      <p className="min-w-0 flex-1">{block}</p>
      <Button type="button" variant="outline" size="sm" asChild><Link href={CONNECTIONS} data-testid="posts-open-connections"><Plug />Öppna Kopplingar</Link></Button>
    </div> : null}
    {!block && ((!metaBlock && connection?.status === "action" && connection.statusMessage) || (!liBlock && linkedin?.status === "action" && linkedin.statusMessage)) ? <div className="notice flex flex-wrap items-center gap-3" role="status" data-testid="posts-warning">
      <p className="min-w-0 flex-1">{!metaBlock && connection?.status === "action" ? connection.statusMessage : `LinkedIn: ${linkedin?.statusMessage}`}</p>
      <Button type="button" variant="outline" size="sm" asChild><Link href={CONNECTIONS}><Plug />Öppna Kopplingar</Link></Button>
    </div> : null}
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2" data-testid="posts-toolbar">
      <div className="min-w-0 flex-1 basis-72 empty:hidden"><ScheduleLine items={items} check={scheduled.check} show={show} onShow={(value) => { setShow(value); setSelected([]); }} error={scheduled.error} /></div>
      {viewToggle}
    </div>
    {show !== "all" ? <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" role="status" data-testid="scheduled-showing">
      <span className="min-w-0 flex-1">{show === "failed" ? "Visar bara de som misslyckades." : "Visar bara de som väntar på godkännande."}</span>
      <Button type="button" variant="ghost" size="sm" className="max-sm:min-h-11" onClick={() => setShow("all")} data-testid="scheduled-show-all">Visa alla</Button>
    </p> : null}
    {confirmElement}
    {actions.element}
    <GroupScheduleDialog open={Boolean(groupDialog)} title={groupDialog?.fixed ? "Schemalägg gruppen" : "Schemalägg inläggen"} posts={dialogPosts} groups={groups} defaultGroupId={groupDialog?.groupId ?? null} fixedGroup={groupDialog?.fixed}
      rhythm={scheduled.rhythm} taken={postPlan(items, scheduled.rhythm, groupDialog?.postIds ?? []).taken} busy={groupBusy} error={groupError}
      onCancel={() => setGroupDialog(null)} onConfirm={(plan) => void confirmGroup(plan)} />
    {!posts ? <DelayedSkeleton><div className="rounded-lg border bg-card px-3.5 py-3"><RowsSkeleton rows={4} label="Hämtar inläggen…" /></div></DelayedSkeleton>
      : calendar ? (items ? <PostsCalendar entries={entries} undated={undated} busy={Boolean(actions.busy)} onOpen={openEntry} onMove={moveEntry}
          anchor={anchor} mode={calendarMode} onAnchor={setAnchor} onMode={setCalendarMode} more={draftsMore} />
        : <div className="rounded-lg border bg-card px-3.5 py-3"><RowsSkeleton rows={4} label="Hämtar det schemalagda…" /></div>)
      : <SplitPane chosen={Boolean(open)} testId="posts-split" list={<>{monthBar}{posts.length || others.length
        ? listItems.length ? <SplitPaneNav label="Inlägg" area="tools" keepScroll selection={{ selected, onChange: setSelected, actions: selectionActions }} items={listItems} />
          : <div data-testid="posts-filter-empty"><Empty compact title="Inga inlägg här." description="Tryck Visa alla." /></div>
        : <div data-testid="posts-empty">{drafts?.total === 0 && !items?.length ? <Empty compact title="Inga inlägg ännu." description="Tryck Nytt inlägg, eller kryssa i Dela även på Facebook och Instagram när du publicerar en sida i Min webbsida." /> : <Empty compact title="Inga inlägg den här månaden." description="Bläddra till en annan månad, eller tryck Nytt inlägg." />}</div>}
        {draftsMore}</>}>
        {open ? <PostEditor key={open.id} post={open} connection={connection} linkedin={linkedin} newsletter={newsletter} logos={logos} campaignHosts={campaignHosts} metaBlock={metaBlock} linkedInBlock={liBlock} onSaved={replace} onRemoved={remove}
          item={items ? postItem(open.id, items) : null} actions={actions}
          plan={postPlan(items, openGroup ? { weekdays: openGroup.weekdays, time: openGroup.time } : scheduled.rhythm, open.id)} group={openGroup}
          onDirty={trackDirty}
          onScheduleChanged={async () => { await scheduled.reload(); }} />
          : <div className="hidden rounded-lg border border-dashed p-6 text-sm text-muted-foreground md:block">Välj ett inlägg i listan.</div>}
      </SplitPane>}
  </div>;
}

/** The installation's own host for Kampanjlänkar (not app. or www.), or null. */
const host = (hosts: readonly string[]) => hosts.find((one) => !one.startsWith("app.") && !one.startsWith("www.")) ?? hosts[0] ?? null;

function Counter({ value, max }: { value: string; max: number }) {
  return <span className={cn("text-xs tabular-nums", value.length > max ? "text-destructive" : "text-muted-foreground")}>{value.length}/{max}</span>;
}

/**
 * A part of the editor that folds to a short summary (2026-12-03): the shared card, its fold remembered per person on this
 * device (the fold memory); folded, the card's description is the summary, so a folded part is one line.
 */
function PostSection({ fold, title, help, summary, startFolded, children, testId }: { fold: string; title: string; help: string; summary: string; startFolded: boolean; children: React.ReactNode; testId?: string }) {
  const memory = useFoldMemory(`post-${fold}`);
  const [now, setNow] = useState<boolean | null>(null);
  const collapsed = foldIsShut({ now, remembered: memory.remembered, start: startFolded });
  return <Panel title={title} description={collapsed ? summary : help} collapsible collapsed={collapsed} onCollapsedChange={(next) => { setNow(next); memory.remember(next); }}>
    <div className="space-y-3" data-testid={testId}>{children}</div>
  </Panel>;
}

const firstLine = (text: string, max = 80) => { const line = text.trim().split("\n").find((part) => part.trim())?.trim() ?? ""; return line.length > max ? `${line.slice(0, max - 1)}…` : line; };

function PostEditor({ post, connection, linkedin, newsletter, logos, campaignHosts, metaBlock, linkedInBlock: liBlock, onSaved, onRemoved, item, actions, plan, group, onDirty, onScheduleChanged }: {
  post: PostView; connection: MetaView | null; linkedin: LinkedInView | null; newsletter: PostNewsletterInfo; logos: LogoAvailability | null; campaignHosts: string[]; metaBlock: string | null; linkedInBlock: string | null;
  onSaved: (post: PostView) => void; onRemoved: (id: string) => void;
  /** The post's publication that matters (planned, waiting, running, or the latest when it failed), or null. */
  item: ScheduledView | null;
  /** Godkänn, Ändra tid, Försök igen, Publicera nu and Avbryt for it (the page's one set). */
  actions: ScheduleActions;
  plan: SchedulePlan;
  /** Grupper (2026-12-01): the post's group, or null. */
  group: GroupView | null;
  /** Kasta ändringarna? (2026-12-01): told whenever the post gets or loses unsaved changes. */
  onDirty: (dirty: boolean) => void;
  onScheduleChanged: () => Promise<void>;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(post));
  const [saved, setSaved] = useState<Draft>(() => draftOf(post));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  // Innehåll | Förhandsvisning (2026-12-03): the preview in a tab of its own instead of a tall column.
  const [tab, setTab] = useState<"content" | "preview">("content");
  // Publiceringens förlopp (2026-11-16): a run started here is always shown; one that finished while away for a while.
  const [startedHere, setStartedHere] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const [confirm, confirmElement] = useConfirm();
  const progress = post.publishProgress;
  const running = Boolean(progress?.running);
  const showProgress = Boolean(progress && (running || startedHere || (progress.finishedAt && openedAt - Date.parse(progress.finishedAt) < RECENT_RUN_MS)));
  const locked = post.status === "published" || post.status === "publishing" || running;
  const dirty = !same(draft, saved);
  // The publication that waits for its time (or for approval): its own buttons replace Schemalägg, and Publicera nu replaces Publicera.
  const active = item && cancellable(item) ? item : null;
  // Kasta ändringarna? (2026-12-01): another post, a link or Nytt inlägg asks first while something is unsaved.
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  useUnsavedGuard(dirty && !locked, confirm);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  // Film i inlägg (0.93.0): the film's own checks per channel are part of the reason Publicera is greyed.
  const film = post.video;
  const problem = postProblem({ ...draft, link: draft.link || null, videoKey: post.videoKey, videoSize: post.videoSize, videoMeta: post.videoMeta });
  // The background's version changes only when the background itself does, so saving the texts never redraws the picture.
  const [backgroundVersion, setBackgroundVersion] = useState(() => `${post.backgroundSource ?? ""}:${post.updatedAt}`);
  const picture = usePicture(draft, post.id, backgroundVersion, "feed", !film);
  // Även som story (2026-11-13): on the post's Facebook page and/or Instagram account; greyed with the reason when neither is chosen.
  // A post with a film has no story.
  const storyChannels = (draft.toFacebook || draft.toInstagram) && !film;
  const story = draft.toStory && storyChannels;
  const storyPicture = usePicture(draft, post.id, backgroundVersion, "story", story);

  // While a run goes on (here, or started before the page was opened): its steps every second, and the browser asks before leaving.
  const savedRef = useRef(onSaved);
  useEffect(() => { savedRef.current = onSaved; });
  useEffect(() => {
    if (!running) return;
    let stopped = false;
    const timer = window.setInterval(async () => {
      try {
        const answer = await api<{ post: PostView }>(`/api/meta/posts?progress=${encodeURIComponent(post.id)}`, { cache: "no-store" });
        if (!stopped) savedRef.current(answer.post);
      } catch { /* asked again in a second */ }
    }, 1000);
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => { stopped = true; window.clearInterval(timer); window.removeEventListener("beforeunload", warn); };
  }, [running, post.id]);

  const save = async (options: { announce?: boolean } = {}): Promise<PostView | null> => {
    setBusy(true); setMessage(null);
    try {
      const answer = await api<{ post: PostView }>("/api/meta/posts", { method: "POST", body: JSON.stringify({ action: "update", id: post.id, ...draft, link: draft.link?.trim() || null,
        // Även som nyhetsbrev: only the person with Utskick sends these; for anyone else the server keeps them as they are.
        ...(newsletter ? {} : { toNewsletter: undefined, newsletterMail: undefined }) }) });
      onSaved(answer.post); setSaved(draftOf(answer.post)); setDraft(draftOf(answer.post));
      if (active) void onScheduleChanged();
      // Spara says Sparat (2026-12-01; the short message of beslut 12); a planned post's change waits for Godkänn here in the row.
      if (options.announce) notice(active ? "Sparat. Ändringen behöver godkännas – tryck Godkänn." : "Sparat");
      return answer.post;
    } catch (cause) { setMessage({ text: (cause as Error).message, error: true }); return null; } finally { setBusy(false); }
  };
  const places = [draft.toFacebook ? connection?.page?.name ?? "Facebook" : null, draft.toInstagram ? (connection?.instagram?.username ? `@${connection.instagram.username}` : "Instagram") : null,
    draft.toLinkedIn ? `LinkedIn (${linkedin?.author?.name ?? "kontot"})` : null].filter((place): place is string => Boolean(place));
  const where = places.length > 1 ? `${places.slice(0, -1).join(", ")} och ${places[places.length - 1]}` : places[0] ?? "";
  const pictures = post.images.length + 1;
  const testSteps = film ? [draft.toFacebook ? "Facebook hämtar filmen utan att visa den, och den tas bort direkt." : null,
    draft.toInstagram ? "Instagram hämtar och kontrollerar filmen utan att publicera." : null,
    draft.toLinkedIn ? "LinkedIn kontrollerar kopplingen och tar emot filmen utan att något inlägg görs." : null].filter(Boolean).join(" ")
    : [draft.toFacebook ? (pictures > 1 ? "Facebook tar emot bilderna utan att visa dem, och de tas bort direkt." : "Facebook tar emot bilden utan att visa den, och den tas bort direkt.") : null,
    draft.toInstagram ? (pictures > 1 ? "Instagram hämtar och kontrollerar karusellen utan att publicera." : "Instagram hämtar och kontrollerar bilden utan att publicera.") : null,
    story ? "Storybilden provas på samma sätt." : null,
    draft.toLinkedIn ? "LinkedIn kontrollerar kopplingen och tar emot bilden utan att något inlägg görs." : null].filter(Boolean).join(" ");
  const mailing = newsletter && draft.toNewsletter ? newsletter : null;
  const publish = async (mode: "test" | "live") => {
    const ok = mode === "test"
      ? await confirm({ title: "Testpublicera?", message: `${testSteps} Inget syns för andra.`, confirmLabel: "Testa" })
      : await confirm({ title: "Publicera nu?", message: `Inlägget publiceras på ${where} och syns för alla.${story ? " Även som story." : ""} Det kan inte ångras härifrån.${mailing ? ` Skickas även som nyhetsbrev till ${mailing.recipients} mottagare.` : ""}`, confirmLabel: "Publicera",
        checkbox: { label: mailing ? `Jag har läst texten, tittat på ${film ? "filmen" : "bilden"} och läst nyhetsbrevet.` : `Jag har läst texten och tittat på ${film ? "filmen" : "bilden"}.`, required: true, testId: "post-publish-check" } });
    if (!ok) return;
    if (dirty && !(await save())) return;
    setBusy(true); setMessage(null);
    try {
      // The checks answer at once; the run goes on on the server and its steps come with the post.
      const answer = await api<{ post: PostView }>("/api/meta/posts", { method: "POST", body: JSON.stringify({ action: "publish", id: post.id, mode, confirm: true, background: true }) });
      setStartedHere(true); onSaved(answer.post);
    } catch (cause) { setMessage({ text: (cause as Error).message, error: true }); } finally { setBusy(false); }
  };
  const cancelRun = async () => {
    const live = progress?.mode === "live";
    if (!(await confirm({ title: live ? "Avbryta publiceringen?" : "Avbryta testpubliceringen?", message: live ? "Det som inte har skickats än skickas inte. Det som redan är publicerat ligger kvar, och du ser vad." : "Det som inte har provats än provas inte.", confirmLabel: "Avbryt publiceringen", cancelLabel: "Fortsätt" }))) return;
    try { onSaved((await api<{ post: PostView }>("/api/meta/posts", { method: "POST", body: JSON.stringify({ action: "cancel-publish", id: post.id }) })).post); }
    catch (cause) { setMessage({ text: (cause as Error).message, error: true }); }
  };
  const remove = async () => {
    if (!(await confirm({ title: "Ta bort inlägget?", message: post.status === "published" ? "Inlägget tas bort från Workflow. Det ligger kvar där det publicerades." : "Utkastet tas bort.", confirmLabel: "Ta bort", tone: "danger" }))) return;
    setBusy(true);
    try { await api("/api/meta/posts", { method: "POST", body: JSON.stringify({ action: "delete", id: post.id }) }); onRemoved(post.id); }
    catch (cause) { setMessage({ text: (cause as Error).message, error: true }); setBusy(false); }
  };

  const block = draftBlock(draft, metaBlock, liBlock);
  const publishReason = block ?? problem ?? (post.status === "published" || post.status === "publishing" ? "Inlägget är redan publicerat." : null);
  const testReason = block ?? problem;
  const campaignHost = host(campaignHosts);
  const previewHosts = draft.campaignLinks ? campaignHosts : [];
  // The publication in words under the row: when, where, and what it waits for.
  const scheduleNote = !item ? null : item.status === "needs_approval" ? `Ändrat efter schemaläggningen. Det publiceras inte ${shortWhen(item.runAt)} förrän du trycker Godkänn.`
    : item.status === "running" ? "Publiceras just nu."
    : item.status === "failed" ? `Publiceringen ${shortWhen(item.runAt)} misslyckades${item.lastError ? `: ${item.lastError.trim().replace(/[.!]?$/, ".")}` : "."} Försök igen med samma innehåll, eller schemalägg det som det ser ut nu.`
    : `Schemalagt till ${shortWhen(item.runAt)} · ${channelText(item.channels)}${item.attempts > 0 ? ` · försöker igen ${formatSwedish(item.nextAttemptAt, { timeStyle: "short" })}` : ""}${item.autoApproved ? ` · godkänd automatiskt av nyckeln ${item.autoApproved.key}` : ""}.`;
  // The parts' summaries while folded.
  const channelSummary = [channelText([draft.toFacebook ? "facebook" : "", draft.toInstagram ? "instagram" : "", draft.toLinkedIn ? "linkedin" : ""].filter(Boolean)) || "Ingen kanal vald", story ? "även som story" : "", mailing ? "även som nyhetsbrev" : ""].filter(Boolean).join(" · ");
  return <div className="space-y-4" data-testid="post-editor">
    {confirmElement}
    <div className="flex flex-wrap items-center justify-end gap-2" data-testid="post-actions">
      {running ? <Button type="button" variant="outline" disabled={progress?.cancelRequested} onClick={() => void cancelRun()} data-testid="post-cancel"><Ban />{progress?.cancelRequested ? "Avbryter…" : "Avbryt"}</Button> : <>
        <Button type="button" variant="ghost" className="text-destructive" disabled={busy || post.status === "publishing"} onClick={() => void remove()} data-testid="post-delete"><Trash2 />Ta bort</Button>
        <Button type="button" variant="outline" {...disabledReasonProps({ reason: busy ? null : testReason, describedBy: "post-publish-reason", onClick: () => void publish("test") })} disabled={busy} data-testid="post-test"><ShieldCheck />Testpublicering</Button>
        <Button type="button" variant="outline" disabled={busy || locked || !dirty} onClick={() => void save({ announce: true })} data-testid="post-save"><Save />Spara</Button>
        {/* Den schemalagda publiceringens knappar (2026-12-03): here in the post's own row; Godkänn and Publicera nu need the saved text. */}
        {item && item.status !== "running" ? <ScheduleItemButtons item={item} actions={actions} id={(name) => `post-schedule-${name}`} size="default" inPost nowReason={dirty ? "Spara först." : null} /> : null}
        {/* The open post schedules itself; ticked posts are scheduled from the tree's head row only (2026-12-02: no repeated buttons). */}
        {!item || item.status === "failed" ? <PostScheduleButton postId={post.id} reason={publishReason} busy={busy} where={where} current={null} plan={plan} newsletter={mailing} beforeSchedule={async () => !dirty || Boolean(await save())} onScheduled={onScheduleChanged} /> : null}
        {item?.status === "scheduled" ? null : <Button type="button" {...disabledReasonProps({ reason: busy ? null : publishReason, describedBy: "post-publish-reason", onClick: () => void publish("live") })} disabled={busy} data-testid="post-publish"><Send />Publicera</Button>}
      </>}
    </div>
    {running ? null : <DisabledReason id="post-publish-reason" reason={publishReason} className="text-right" />}
    {message ? <p className={cn("notice", message.error && "text-destructive")} role="status" data-testid="post-message">{message.text}</p> : null}
    {showProgress && progress ? <PublishProgressPanel progress={progress} /> : null}
    {scheduleNote ? <p className={cn("text-xs", item?.status === "failed" ? "text-destructive" : "text-muted-foreground")} data-testid="post-scheduled">{scheduleNote}</p> : null}
    {group ? <p className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="post-group"><Layers className="size-3.5" aria-hidden="true" />I gruppen {group.name}. Gruppens inställningar gäller tills du ändrar dem här.</p> : null}
    {post.status !== "draft" && !showProgress ? <p className="text-xs text-muted-foreground" data-testid="post-state">
      {STATUS[post.status] ?? post.status}{post.publishedAt ? ` ${formatSwedish(post.publishedAt, { dateStyle: "medium", timeStyle: "short" })}` : ""}{post.lastError ? `. ${post.lastError}` : "."}
    </p> : null}
    {post.assignment ? <AssignmentPanel assignment={post.assignment} /> : null}

    <Segmented label="Visa" value={tab} onChange={setTab} testId="post-view" options={[{ value: "content", label: "Innehåll" }, { value: "preview", label: "Förhandsvisning" }]} />
    <div className="space-y-3" hidden={tab !== "content"} data-testid="post-content">
      {/* Film i inlägg (0.93.0): a film instead of the pictures; the picture's own fields are hidden while there is one. */}
      <PostSection fold="film" title="Film" help="En film i stället för bilden: reel på Instagram och Facebook, video på LinkedIn." startFolded={!film}
        summary={film ? `${film.name} · ${film.source === "film" ? "från Filmer" : "uppladdad"}` : "Ingen film. Inlägget får en bild."}>
        <PostVideoField post={post} disabled={locked} onSaved={onSaved} />
      </PostSection>
      <PostSection fold="picture" title={film ? "Rubrik" : "Bilden"} help={film ? "Rubriken visas i listan och som filmens titel på LinkedIn." : "Rubrik och kort text i bilden, med företagets färg och logotyp."} startFolded={false}
        summary={[draft.heading.trim() || "Ingen rubrik", film ? "" : pictures > 1 ? `${pictures} bilder` : "", draft.aiGenerated ? "AI-märkt" : ""].filter(Boolean).join(" · ")}>
        <fieldset disabled={locked} className="space-y-3">
          <div className="field-stack"><div className="flex items-center justify-between gap-2"><label htmlFor="post-heading" className="text-xs font-medium">Rubrik</label><Counter value={draft.heading} max={HEADING_MAX} /></div>
            <Input id="post-heading" value={draft.heading} maxLength={HEADING_MAX} onChange={(event) => set("heading", event.target.value)} data-testid="post-heading" /></div>
          {film ? null : <>
            <div className="field-stack"><div className="flex items-center justify-between gap-2"><label htmlFor="post-body" className="text-xs font-medium">Kort text</label><Counter value={draft.body} max={BODY_MAX} /></div>
              <textarea id="post-body" className="form-textarea min-h-20" value={draft.body} maxLength={BODY_MAX} onChange={(event) => set("body", event.target.value)} data-testid="post-body" /></div>
            {/* Fler mallar (2026-11-12) and the logo's variant and size (2026-11-13). */}
            <PostLookFields prefix="post" logos={logos} value={{ template: draft.template, logoVariant: draft.logoVariant, logoSize: draft.logoSize, logoPlate: draft.logoPlate }} onChange={(look) => setDraft((current) => ({ ...current, ...look }))} />
          </>}
        </fieldset>
        {film ? null : <>
          <BackgroundField post={post} disabled={locked} onSaved={(next) => { onSaved(next); setBackgroundVersion(`${next.backgroundSource ?? ""}:${next.updatedAt}`); }} />
          <ExtraImagesField post={post} disabled={locked} onSaved={onSaved} />
        </>}
        <div className="field-stack" data-testid="post-ai">
          <CheckboxRow className="min-h-11" checked={draft.aiGenerated} disabled={locked} aria-describedby="post-ai-help" onCheckedChange={(value) => set("aiGenerated", value === true)} data-testid="post-ai-generated" label="Innehåller AI-genererat ljud eller bild" />
          <p id="post-ai-help" className="text-xs text-muted-foreground" data-testid="post-ai-help">{aiHelp(draft)}</p>
        </div>
      </PostSection>
      <PostSection fold="text" title="Inlägget" help="Texten som står i inlägget." startFolded={false} summary={firstLine(draft.caption) || "Ingen text än."}>
        <fieldset disabled={locked} className="space-y-3">
          <div className="field-stack"><div className="flex items-center justify-between gap-2"><label htmlFor="post-caption" className="text-xs font-medium">Text</label><Counter value={draft.caption} max={captionLimit(draft)} /></div>
            <textarea id="post-caption" className="form-textarea min-h-32" value={draft.caption} maxLength={CAPTION_STORE_MAX} onChange={(event) => set("caption", event.target.value)} data-testid="post-caption" />
            <p className="text-xs text-muted-foreground" data-testid="post-version-hint">Skriv {VERSION_TOKEN} i en text, så står den aktuella versionen där när inlägget visas och publiceras (nu {currentAppVersion()}).</p>
            {draft.toLinkedIn ? <p className="text-xs text-muted-foreground" data-testid="post-linkedin-count">LinkedIn: {linkedInCommentary({ ...draft, link: draft.link?.trim() || null }, previewHosts).length}/{LINKEDIN_COMMENTARY_MAX} tecken med hashtaggar och länk.</p> : null}</div>
          {/* Bara på Instagram (2026-11-16): e.g. "Länk i bio", after the text on Instagram only. */}
          {draft.toInstagram ? <div className="field-stack" data-testid="post-instagram-extra"><div className="flex items-center justify-between gap-2"><label htmlFor="post-instagram-text" className="text-xs font-medium">Text bara på Instagram</label><Counter value={draft.instagramText} max={INSTAGRAM_TEXT_MAX} /></div>
            <Input id="post-instagram-text" value={draft.instagramText} maxLength={INSTAGRAM_TEXT_MAX} placeholder="Länk i bio 👆" onChange={(event) => set("instagramText", event.target.value)} data-testid="post-instagram-text" />
            <p className="text-xs text-muted-foreground">Läggs efter texten, bara på Instagram.</p></div> : null}
          {/* Filmer (2026-11-20): a published film's YouTube address at the end of the text. */}
          <VideoLinkPicker text={draft.caption} disabled={locked} onChange={(value) => set("caption", value)} />
        </fieldset>
      </PostSection>
      <PostSection fold="hashtags" title="Hashtaggar" help="Läggs efter texten i inlägget." startFolded summary={draft.hashtags.trim() || "Inga hashtaggar."}>
        <fieldset disabled={locked} className="space-y-3"><HashtagField value={draft.hashtags} onChange={(value) => set("hashtags", value)} /></fieldset>
      </PostSection>
      <PostSection fold="link" title="Länk" help="Visas på Facebook och LinkedIn. Instagram visar inga länkar i inlägg." startFolded summary={[draft.link?.trim() || "Ingen länk.", draft.link?.trim() && draft.campaignLinks ? "märkt per kanal" : ""].filter(Boolean).join(" · ")}>
        <fieldset disabled={locked} className="space-y-3">
          <div className="field-stack"><label htmlFor="post-link" className="text-xs font-medium">Länk</label>
            <Input id="post-link" type="url" inputMode="url" value={draft.link ?? ""} maxLength={500} placeholder="https://" onChange={(event) => set("link", event.target.value)} data-testid="post-link" /></div>
          {/* Kampanjlänkar (2026-11-16): ?via=<channel> on links to the installation's own addresses, for Beteendeanalys. */}
          {campaignHost ? <div className="field-stack" data-testid="post-campaign">
            <CheckboxRow className="min-h-11" checked={draft.campaignLinks} aria-describedby="post-campaign-help" onCheckedChange={(value) => set("campaignLinks", value === true)} data-testid="post-campaign-links" label="Märk länkarna per kanal" />
            <p id="post-campaign-help" className="text-xs text-muted-foreground">Länkar till {campaignHost} får ?via=facebook, ?via=instagram eller ?via=linkedin. Då visar Beteendeanalys vilken kanal besöket kom från.</p>
          </div> : null}
        </fieldset>
      </PostSection>
      <PostSection fold="channels" title="Kanaler" help="Var inlägget publiceras." startFolded summary={channelSummary}>
        <fieldset disabled={locked} className="space-y-3">
          {/* Kanalerna (2026-11-11; 2026-12-01): a channel that cannot be used is greyed with its reason and Slå på under Kopplingar beside it. */}
          <ChannelChoices value={draft} onChange={(key, on) => set(key, on)} connection={connection} linkedin={linkedin} metaBlock={metaBlock} linkedInBlock={liBlock} prefix="post" />
          <div className="field-stack" data-testid="post-story">
            <CheckboxRow className={cn("min-h-11", !storyChannels && !draft.toStory ? "cursor-not-allowed text-muted-foreground" : "cursor-pointer")} checked={draft.toStory} disabled={!storyChannels && !draft.toStory} aria-describedby="post-story-help" onCheckedChange={(value) => set("toStory", value === true)} data-testid="post-to-story" label="Även som story" />
            <p id="post-story-help" className="text-xs text-muted-foreground" data-testid="post-story-help">{film ? "Ett inlägg med film publiceras utan story." : !storyChannels ? "Välj Facebook eller Instagram först."
              : "Bilden i 9:16 på de valda kanalerna. En story visas i 24 timmar och kan inte ha länk."}</p>
          </div>
          <PostNewsletterFields info={newsletter} post={{ heading: draft.heading, body: draft.body, caption: draft.caption, link: draft.link?.trim() || null }} postId={post.id} disabled={locked}
            checked={draft.toNewsletter} mail={draft.newsletterMail} onToggle={(value) => set("toNewsletter", value)} onMail={(value) => set("newsletterMail", value as Draft["newsletterMail"])}
            beforePreview={async () => !dirty || Boolean(await save())} />
          {film && (draft.toFacebook || draft.toInstagram) && connection?.page && !connection.instagramReachable ? <p className="text-xs text-muted-foreground" data-testid="post-video-local">Facebook och Instagram hämtar filmen från Workflows adress, och den här servern nås inte från internet. Testa med bara LinkedIn här.</p>
            : draft.toInstagram && connection?.instagram && !connection.instagramReachable ? <p className="text-xs text-muted-foreground" data-testid="post-instagram-local">Instagram hämtar bilden från Workflows adress, och den här servern nås inte från internet. Testa med bara Facebook här.</p> : null}
        </fieldset>
      </PostSection>
    </div>
    <div hidden={tab !== "preview"} data-testid="post-preview-tab">
      <Panel title="Förhandsvisning" description="Så här ser inlägget ut.">
        <PostPreview draft={draft} picture={picture.url} rendering={picture.rendering} storyPicture={story ? storyPicture.url : null} connection={connection} linkedin={linkedin} hosts={previewHosts}
          extras={film ? [] : post.images.map((image) => extraImageHref(post.id, image.id))} video={film ? { src: postVideoHref(post)!, square: film.meta ? videoShape(film.meta.width, film.meta.height) === "square" : false } : null} />
      </Panel>
    </div>
  </div>;
}


/**
 * AI-märkning (2026-11-16, Meta's docs checked that day): Instagram takes the disclosure through the API (is_ai_generated on the
 * post's container); Facebook's page posts and LinkedIn's posts have no such field, so the label is set in their own app.
 */
/**
 * Innehållsuppdrag (2026-11-25): what an external system asked for through the API (create_content_brief), read-only beside
 * the draft, so the admin sees the instruction while editing. Whether Workflow AI wrote the text, or why the instruction itself is the draft.
 */
function AssignmentPanel({ assignment }: { assignment: AssignmentView }) {
  const a = assignment.instruction;
  const rows: [string, string | undefined][] = [
    ["Målgrupp", a.audience], ["Ämne", a.topic], ["Syfte", a.purpose ? PURPOSE_LABEL[a.purpose] ?? a.purpose : undefined], ["Format", a.format ? FORMAT_LABEL[a.format] ?? a.format : undefined],
    ["Budskap", a.message], ["Ton", a.tone], ["Rekommenderad tid", a.publishAt], ["Text", a.textInstructions], ["Bild eller film", a.visualInstructions],
    ["Fakta", a.facts?.join(" · ")], ["Film", a.filmSlug], ["Motivering", a.rationale],
    ["Godkännande", assignment.autoApproved ? `Godkänd automatiskt av nyckeln ${assignment.autoApproved.key} ${formatSwedish(assignment.autoApproved.at, { dateStyle: "medium", timeStyle: "short" })}` : assignment.scheduledId ? "Ligger i Schemalagt och väntar på att du godkänner" : undefined],
  ];
  return <Panel title={`Uppdrag${a.source ? ` från ${a.source}` : ""}`} description={assignment.textSource === "ai" ? `${AI_NAME} skrev utkastet utifrån uppdraget. Läs och ändra innan du publicerar.` : `Uppdraget är utkastet${assignment.reason ? `: ${assignment.reason}` : "."} Skriv om texten innan du publicerar.`}>
    <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]" data-testid="post-assignment">
      {rows.filter(([, value]) => value).map(([label, value]) => <div key={label} className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="whitespace-pre-line break-words">{value}</dd></div>)}
    </dl>
  </Panel>;
}

function aiHelp(draft: Pick<Draft, "aiGenerated" | "toFacebook" | "toInstagram" | "toLinkedIn">) {
  if (!draft.aiGenerated) return "Kryssa i om bilden eller ljudet är gjort med AI.";
  const own = [draft.toFacebook ? "Facebook" : null, draft.toLinkedIn ? "LinkedIn" : null].filter(Boolean).join(" och ");
  return [draft.toInstagram ? "Instagram märker inlägget med AI-info." : null, own ? `${own} tar inte emot märkningen härifrån. Sätt den i ${own === "Facebook" || own === "LinkedIn" ? "appen" : "apparna"} efter publiceringen.` : null]
    .filter(Boolean).join(" ") || "Märkningen skickas till Instagram när Instagram är valt.";
}

/** The browser's own copy of drawn pictures (2026-11-16): the same content shows at once, without asking the server again. */
const pictureCache = new Map<string, string>();
const PICTURE_CACHE_MAX = 24;
function rememberPicture(key: string, url: string) {
  pictureCache.delete(key);
  pictureCache.set(key, url);
  while (pictureCache.size > PICTURE_CACHE_MAX) {
    const [oldest, old] = pictureCache.entries().next().value as [string, string];
    pictureCache.delete(oldest);
    URL.revokeObjectURL(old);
  }
}

/**
 * The picture drawn by the server from the heading, text and template – asked again a moment after typing stops. `format` story:
 * the 9:16 story picture, asked only while `enabled`. Förhandsbildens cache (2026-11-16): a content drawn before shows at once;
 * otherwise the last picture stays visible (`rendering` true) until the new one has come.
 */
function usePicture(draft: Draft, postId: string, backgroundVersion: string, format: "feed" | "story" = "feed", enabled = true) {
  const [shown, setShown] = useState<string | null>(null);
  const [doneKey, setDoneKey] = useState<string | null>(null);
  const key = useMemo(() => JSON.stringify({ heading: draft.heading, body: draft.body, template: draft.template, logoVariant: draft.logoVariant, logoSize: draft.logoSize, logoPlate: draft.logoPlate, id: postId, format, v: backgroundVersion }), [draft.heading, draft.body, draft.template, draft.logoVariant, draft.logoSize, draft.logoPlate, postId, format, backgroundVersion]);
  const cached = enabled ? pictureCache.get(key) ?? null : null;
  useEffect(() => {
    if (!enabled) return;
    const hit = pictureCache.get(key);
    if (hit) {
      // Kept as the last picture, so a later change keeps showing it while the next one is drawn.
      const timer = window.setTimeout(() => { setShown(hit); setDoneKey(key); }, 0);
      return () => window.clearTimeout(timer);
    }
    let stopped = false;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/meta/posts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify((({ v: _version, ...rest }) => { void _version; return { action: "preview", ...rest }; })(JSON.parse(key))) });
        if (!response.ok || stopped) return;
        const next = URL.createObjectURL(await response.blob());
        rememberPicture(key, next);
        setShown(next);
      } catch { /* the preview waits for the next change */ } finally { if (!stopped) setDoneKey(key); }
    }, 450);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [key, enabled]);
  return { url: cached ?? shown, rendering: enabled && !cached && doneKey !== key };
}

/**
 * Bakgrundsbild (2026-11-10): a picture behind the template – one from the connected site's media library (listed through
 * the app's own server) or an upload. The server fetches and stores it; the browser never loads a picture from another host.
 */
function BackgroundField({ post, disabled, onSaved }: { post: PostView; disabled: boolean; onSaved: (post: PostView) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [media, setMedia] = useState<{ id: number; url: string; thumb: string; alt: string }[] | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const run = async (work: () => Promise<{ post: PostView }>) => {
    setBusy(true); setError("");
    try { onSaved((await work()).post); setChoosing(false); } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); if (file.current) file.current.value = ""; }
  };
  const choose = (url: string | null) => void run(() => api<{ post: PostView }>("/api/meta/posts", { method: "POST", body: JSON.stringify({ action: "background", id: post.id, url }) }));
  const upload = (picked: File | undefined) => {
    if (!picked) return;
    const form = new FormData();
    form.append("id", post.id);
    form.append("file", picked);
    void run(() => api<{ post: PostView }>("/api/meta/posts", { method: "POST", body: form }));
  };
  const openLibrary = async () => {
    setChoosing(true);
    if (media) return;
    try { setMedia((await api<{ media: { id: number; url: string; thumb: string; alt: string }[] }>("/api/meta/posts?media=1")).media); }
    catch (cause) { setError((cause as Error).message); setMedia([]); }
  };
  // Spara-regeln (2026-12-02: inget tas bort utan fråga): the background is saved at once, so Ta bort asks first.
  const [confirm, confirmElement] = useConfirm();
  const remove = async () => {
    if (!(await confirm({ title: "Ta bort bakgrundsbilden?", message: `Inlägget får mallens egen färg igen.${post.backgroundSource === "uppladdad" ? " Den uppladdade bilden går inte att få tillbaka." : " Bilden finns kvar på webbplatsen."}`, confirmLabel: "Ta bort", tone: "danger" }))) return;
    choose(null);
  };
  const label = !post.backgroundSource ? "Ingen – mallens egen färg." : post.backgroundSource === "uppladdad" ? "Uppladdad bild." : "Bild från webbplatsen.";
  return <div className="field-stack" data-testid="post-background">
    {confirmElement}
    <span className="text-xs font-medium">Bakgrundsbild</span>
    <p className="text-xs text-muted-foreground" data-testid="post-background-state">{label}</p>
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" size="sm" disabled={disabled || busy} onClick={() => void openLibrary()} data-testid="post-background-site"><Images />Välj från webbplatsen</Button>
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" aria-label="Ladda upp en bakgrundsbild" onChange={(event) => upload(event.target.files?.[0])} data-testid="post-background-file" />
      <Button type="button" variant="outline" size="sm" disabled={disabled || busy} onClick={() => file.current?.click()}><ImagePlus />Ladda upp</Button>
      {post.backgroundSource ? <Button type="button" variant="ghost" size="sm" disabled={disabled || busy} onClick={() => void remove()} data-testid="post-background-remove"><X />Ta bort</Button> : null}
    </div>
    {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    <MediaLibraryDialog open={choosing} onOpenChange={setChoosing} title="Välj bakgrundsbild" media={media} busy={busy} onChoose={(item) => choose(item.url)} testId="post-background-media" />
  </div>;
}

function Avatar({ name }: { name: string }) {
  return <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-200 text-sm font-semibold text-slate-700" aria-hidden="true">{(name.trim()[0] ?? "?").toUpperCase()}</span>;
}

/**
 * Exactly what goes out: Facebook's and LinkedIn's text (with the link) above the picture, Instagram's picture with the text under
 * the name. 0.67.0 (2026-11-16): the links as each channel gets them (`hosts`: Kampanjlänkar), Instagram's own text, and the extra
 * pictures – a carousel's dots on Instagram, a row of photos on Facebook; LinkedIn shows the first picture only. While a new
 * picture is drawn the last one stays, slightly faded (`rendering`).
 */
export function PostPreview({ draft, picture, rendering = false, storyPicture = null, connection, linkedin = null, hosts = [], extras = [], video = null }: { draft: Draft; picture: string | null; rendering?: boolean;
  /** Film i inlägg (0.93.0): the post's film from the app's own server, shown instead of the picture on every channel. */
  video?: { src: string; square: boolean } | null;
  /** Även som story (2026-11-13): the 9:16 story picture, shown beside the posts when the story is chosen. */
  storyPicture?: string | null; connection: MetaView | null; linkedin?: LinkedInView | null;
  /** The installation's own hosts when Kampanjlänkar is on, else none. */
  hosts?: readonly string[];
  /** The extra pictures' addresses, in order. */
  extras?: readonly string[] }) {
  const pageName = connection?.page?.name ?? "Företagets sida";
  const username = connection?.instagram?.username ?? "företaget";
  const linkedInName = linkedin?.author?.name ?? "Företaget";
  const [grid, setGrid] = useState(false);
  const text = { ...draft, link: draft.link?.trim() || null };
  // preload="metadata": only the film's start is fetched until it is played, also with three channels shown.
  const image = video
    ? <video src={video.src} controls playsInline preload="metadata" className={cn("block w-full bg-black object-contain", video.square ? "aspect-square" : "aspect-[9/16] max-h-[32rem]")} aria-label="Inläggets film" data-testid="post-video-player" />
    // eslint-disable-next-line @next/next/no-img-element -- a picture drawn by the app's own server, as a blob address.
    : picture ? <img src={picture} alt="Inläggets bild" className={cn("block aspect-[4/5] w-full object-cover transition-opacity", rendering && "opacity-60")} aria-busy={rendering || undefined} data-testid="post-picture" /> : <div className="aspect-[4/5] w-full animate-pulse bg-slate-100" aria-label="Bilden ritas" />;
  // Instagrams rutnät (2026-11-12): the profile shows a centred 3:4 tile of the 4:5 picture; a dashed outline shows it.
  const inset = `${(GRID_CROP.x / IMAGE_WIDTH) * 100}%`;
  const count = extras.length + 1;
  const instagramImage = <div className="relative">{image}{grid ? <div className="pointer-events-none absolute inset-y-0 border-2 border-dashed border-white outline-2 outline-dashed outline-slate-900/70" style={{ left: inset, right: inset }} data-testid="preview-instagram-grid">
    <span className="absolute left-1 top-1 rounded bg-slate-900/75 px-1.5 py-0.5 text-[11px] font-medium text-white">Instagrams rutnät</span></div> : null}
    {extras.length ? <span className="absolute right-2 top-2 rounded-full bg-slate-900/75 px-2 py-0.5 text-[11px] font-medium text-white" data-testid="preview-instagram-count">1/{count}</span> : null}</div>;
  const extraRow = extras.length ? <div className="grid grid-cols-4 gap-0.5 border-t bg-white" data-testid="preview-facebook-extras">
    {/* eslint-disable-next-line @next/next/no-img-element -- the post's own pictures from the app's own server. */}
    {extras.slice(0, 4).map((src, index) => <div key={src} className="relative"><img src={src} alt={`Bild ${index + 2}`} className="block aspect-square w-full object-cover" loading="lazy" />
      {index === 3 && extras.length > 4 ? <span className="absolute inset-0 flex items-center justify-center bg-slate-900/60 text-sm font-semibold text-white">+{extras.length - 4}</span> : null}</div>)}
  </div> : null;
  if (!draft.toFacebook && !draft.toInstagram && !draft.toLinkedIn) return <p className="text-sm text-muted-foreground">Välj Facebook, Instagram, LinkedIn eller flera.</p>;
  return <div className="@container space-y-3">
    {draft.toInstagram && !video ? <CheckboxRow className="min-h-11" checked={grid} onCheckedChange={(value) => setGrid(value === true)} data-testid="preview-grid-toggle" label="Visa vad Instagrams rutnät visar" /> : null}
    <div className="grid justify-items-center gap-4 @xl:grid-cols-2 @xl:items-start">
    {draft.toFacebook ? <figure className="w-full min-w-0 max-w-[22rem] overflow-hidden rounded-lg border bg-white text-slate-900" data-testid="preview-facebook" aria-label="Förhandsvisning på Facebook">
      <figcaption className="sr-only">Facebook</figcaption>
      <div className="flex items-center gap-2.5 px-3 pt-3"><Avatar name={pageName} /><span className="min-w-0"><span className="block truncate text-sm font-semibold">{pageName}</span><span className="block text-xs text-slate-500">Just nu</span></span></div>
      <p className="whitespace-pre-wrap break-words px-3 py-2.5 text-sm leading-5" data-testid="preview-facebook-text">{facebookCaption(text, hosts)}</p>
      {image}
      {extraRow}
      <div className="flex justify-around border-t px-3 py-2 text-xs font-medium text-slate-500"><span>Gilla</span><span>Kommentera</span><span>Dela</span></div>
    </figure> : null}
    {draft.toInstagram ? <figure className="w-full min-w-0 max-w-[22rem] overflow-hidden rounded-lg border bg-white text-slate-900" data-testid="preview-instagram" aria-label="Förhandsvisning på Instagram">
      <figcaption className="sr-only">Instagram</figcaption>
      <div className="flex items-center gap-2.5 px-3 py-2.5"><Avatar name={username} /><span className="truncate text-sm font-semibold">{username}</span></div>
      {instagramImage}
      <div className="relative flex gap-3 px-3 pt-2.5 text-slate-800"><Heart className="size-5" aria-hidden="true" /><MessageCircle className="size-5" aria-hidden="true" /><Send className="size-5" aria-hidden="true" />
        {extras.length ? <span className="absolute left-1/2 top-4 flex -translate-x-1/2 gap-1" aria-label={`Karusell med ${count} bilder`} data-testid="preview-instagram-dots">{Array.from({ length: count }, (_, index) => <span key={index} className={cn("size-1.5 rounded-full", index === 0 ? "bg-sky-500" : "bg-slate-300")} />)}</span> : null}</div>
      <p className="whitespace-pre-wrap break-words px-3 pb-3 pt-1.5 text-sm leading-5" data-testid="preview-instagram-text"><span className="font-semibold">{username}</span> {instagramCaption(text, hosts)}</p>
    </figure> : null}
    {draft.toLinkedIn ? <figure className="w-full min-w-0 max-w-[22rem] overflow-hidden rounded-lg border bg-white text-slate-900" data-testid="preview-linkedin" aria-label="Förhandsvisning på LinkedIn">
      <figcaption className="sr-only">LinkedIn</figcaption>
      <div className="flex items-center gap-2.5 px-3 pt-3"><Avatar name={linkedInName} /><span className="min-w-0"><span className="block truncate text-sm font-semibold">{linkedInName}</span><span className="block text-xs text-slate-500">Nu</span></span></div>
      <p className="whitespace-pre-wrap break-words px-3 py-2.5 text-sm leading-5" data-testid="preview-linkedin-text">{linkedInCommentary(text, hosts)}</p>
      {image}
      <div className="flex justify-around border-t px-3 py-2 text-xs font-medium text-slate-500"><span>Gilla</span><span>Kommentera</span><span>Dela</span><span>Skicka</span></div>
    </figure> : null}
    {draft.toStory && !video && (draft.toFacebook || draft.toInstagram) ? <figure className="w-full min-w-0 max-w-[15rem] overflow-hidden rounded-lg border bg-slate-900 text-white" data-testid="preview-story" aria-label="Förhandsvisning av storyn">
      <figcaption className="px-3 py-2 text-xs font-medium">Story{draft.toFacebook && draft.toInstagram ? " på Facebook och Instagram" : draft.toFacebook ? " på Facebook" : " på Instagram"}</figcaption>
      {/* eslint-disable-next-line @next/next/no-img-element -- a picture drawn by the app's own server, as a blob address. */}
      {storyPicture ? <img src={storyPicture} alt="Storyns bild" className="block aspect-[9/16] w-full object-cover" data-testid="post-story-picture" /> : <div className="aspect-[9/16] w-full animate-pulse bg-slate-700" aria-label="Storybilden ritas" />}
    </figure> : null}
  </div></div>;
}
