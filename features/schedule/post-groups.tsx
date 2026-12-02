"use client";

import { useState, type CSSProperties } from "react";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarClock, CalendarX, Clock, GripVertical, Layers, Megaphone, Plus, Repeat, Settings2, Ungroup } from "lucide-react";
import { AreaIcon } from "@/components/area-icon";
import { ListCard, ListCardGrid } from "@/components/list-filter-bar";
import { SplitPaneNavRow, type SplitPaneNavItem, type SplitPaneSelection } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { DialogActions, Field, Modal } from "@/features/kfid/ui";
import { ChannelChoices, type Channels } from "@/features/meta/channel-choice";
import { HashtagField } from "@/features/meta/hashtag-field";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import type { LinkedInView } from "@/lib/linkedin/server";
import type { MetaView } from "@/lib/meta/server";
import { cleanGroupSettings, GROUP_NAME_MAX, GROUP_STATE_LABEL, groupSettingsProblem, type GroupSettings } from "@/lib/schedule/groups";
import type { GroupView } from "@/lib/schedule/groups-server";
import { channelText } from "@/lib/schedule/labels";
import { rhythmText } from "@/lib/schedule/rhythm";
import { formatSwedish } from "@/lib/swedish-time";
import { notice } from "@/lib/workflow/toast";
import type { WorkListView } from "@/lib/workflow/work-list";
import { cn } from "@/lib/utils";
import { ChannelMarks } from "./scheduled-list";
import { RhythmFields } from "./schedule-dialog";

/**
 * Grupper av inlägg (2026-12-01) on Inlägg: the groups at the top of Schemalagt as cards or rows (Rader | Kort, remembered per
 * person, the shared ViewToggle), each with its name, how many posts, the channels, the rhythm, the next post and its state, and its
 * own Inställningar (rhythm, channels, hashtags, link, AI marking), Schemalägg, Avbryt gruppen and Dela upp. In the post list a group
 * folds out to its posts, which are put in order by dragging (mouse or finger; the keyboard too) – the group's times follow the order.
 */
const WHEN = { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } as const;

export type GroupActions = {
  /** Schemalägg (or move) the group's posts that are not published: the group dialog with this group. */
  onSchedule: (group: GroupView) => void;
  /** Nytt inlägg i gruppen. */
  onNewPost: (group: GroupView) => void;
  onChanged: () => Promise<void>;
};

export function GroupsOverview({ groups, view, connection, linkedin, metaBlock, linkedInBlock, campaignHost, actions }: {
  groups: GroupView[]; view: WorkListView; connection: MetaView | null; linkedin: LinkedInView | null; metaBlock: string | null; linkedInBlock: string | null;
  /** The installation's own host when links may be tagged per channel (?via=), else null. */
  campaignHost: string | null;
  actions: GroupActions;
}) {
  const [confirm, confirmElement] = useConfirm();
  const [editing, setEditing] = useState<GroupView | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  if (!groups.length) return null;
  const run = async (body: Record<string, unknown>, done: (answer: Record<string, number>) => string) => {
    setBusy(true); setMessage(null);
    try { const answer = await api<Record<string, number>>("/api/schedule", { method: "POST", body: JSON.stringify(body) }); setMessage({ text: done(answer) }); await actions.onChanged(); }
    catch (cause) { setMessage({ text: (cause as Error).message, error: true }); } finally { setBusy(false); }
  };
  const cancelGroup = async (group: GroupView) => {
    if (!(await confirm({ title: "Avbryta gruppen?", message: `De ${group.planned} schemalagda inläggen i ${group.name} publiceras inte. Inläggen finns kvar som utkast i gruppen.`, confirmLabel: "Avbryt gruppen", cancelLabel: "Behåll", tone: "danger" }))) return;
    await run({ action: "group-cancel", groupId: group.id }, (answer) => `${answer.cancelled ?? 0} ${answer.cancelled === 1 ? "publicering avbröts" : "publiceringar avbröts"}.`);
  };
  const dissolve = async (group: GroupView) => {
    if (!(await confirm({ title: "Dela upp gruppen?", message: `${group.name} tas bort. Inläggen och deras tider finns kvar, var för sig.`, confirmLabel: "Dela upp", cancelLabel: "Behåll gruppen" }))) return;
    await run({ action: "group-dissolve", groupId: group.id }, () => `Gruppen ${group.name} är uppdelad.`);
  };
  const buttons = (group: GroupView) => <div className="relative z-10 flex flex-wrap gap-1.5">
    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setEditing(group)} data-testid={`group-settings-${group.id}`}><Settings2 />Inställningar</Button>
    <Button type="button" variant="outline" size="sm" disabled={busy || !group.count} onClick={() => actions.onSchedule(group)} data-testid={`group-schedule-${group.id}`}><CalendarClock />{group.planned ? "Flytta" : "Schemalägg"}</Button>
    <Button type="button" variant="outline" size="sm" disabled={busy || group.count >= 60} onClick={() => actions.onNewPost(group)} data-testid={`group-new-post-${group.id}`}><Plus />Nytt inlägg</Button>
    {group.planned ? <Button type="button" variant="ghost" size="sm" className="text-destructive" disabled={busy} onClick={() => void cancelGroup(group)} data-testid={`group-cancel-${group.id}`}><CalendarX />Avbryt gruppen</Button> : null}
    <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void dissolve(group)} data-testid={`group-dissolve-${group.id}`}><Ungroup />Dela upp</Button>
  </div>;
  const state = (group: GroupView) => { const label = GROUP_STATE_LABEL[group.state]; return <span className={cn("inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-[11px] font-medium", indicatorBadge(label.tone))} data-testid={`group-state-${group.id}`}>{label.label}</span>; };
  const count = (group: GroupView) => `${group.count} ${group.count === 1 ? "inlägg" : "inlägg"}`;
  const next = (group: GroupView) => (group.next ? `Nästa ${formatSwedish(group.next, WHEN)}` : "Inget schemalagt");
  return <section aria-label="Grupper" className="space-y-2" data-testid="post-groups">
    {confirmElement}
    {message ? <p className={cn("notice", message.error && "text-destructive")} role="status" data-testid="post-groups-message">{message.text}</p> : null}
    {view === "cards" ? <ListCardGrid testId="post-groups-cards">{groups.map((group) => <ListCard key={group.id} testId={`group-card-${group.id}`}
      icon={<AreaIcon area="tools" icon={Layers} />} title={group.name} subtitle={count(group)} badges={<>{state(group)}<ChannelMarks channels={group.channels} /></>}
      facts={[{ icon: Repeat, label: "Rytm", value: rhythmText(group) }, { icon: Clock, label: "Nästa", value: next(group) }, { icon: Megaphone, label: "Kanaler", value: channelText(group.channels) || "Inga kanaler" }]}
      footer={buttons(group)} />)}</ListCardGrid>
      : <ul className="divide-y rounded-lg border" data-testid="post-groups-rows">{groups.map((group) => <li key={group.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3" data-testid={`group-row-${group.id}`}>
        <AreaIcon area="tools" icon={Layers} className="shrink-0" />
        <div className="min-w-0 flex-1 basis-56">
          <div className="flex min-w-0 flex-wrap items-center gap-2"><span className="truncate text-sm font-semibold">{group.name}</span>{state(group)}<ChannelMarks channels={group.channels} /></div>
          <p className="mt-0.5 text-xs text-muted-foreground">{count(group)} · {rhythmText(group)} · {next(group)}</p>
        </div>
        {buttons(group)}
      </li>)}</ul>}
    <GroupSettingsDialog group={editing} connection={connection} linkedin={linkedin} metaBlock={metaBlock} linkedInBlock={linkedInBlock} campaignHost={campaignHost} onClose={() => setEditing(null)}
      onSaved={async (text) => { setEditing(null); notice(text); await actions.onChanged(); }} />
  </section>;
}

/**
 * Inställningar för gruppen: the name, the rhythm and the shared settings. A post that still has the group's old value follows the
 * new one; a post that has its own keeps it. Spara answers how many posts followed and how many got new times.
 */
function GroupSettingsDialog({ group, connection, linkedin, metaBlock, linkedInBlock, campaignHost, onClose, onSaved }: {
  group: GroupView | null; connection: MetaView | null; linkedin: LinkedInView | null; metaBlock: string | null; linkedInBlock: string | null; campaignHost: string | null;
  onClose: () => void; onSaved: (message: string) => Promise<void>;
}) {
  return <Modal open={Boolean(group)} onOpenChange={(open) => { if (!open) onClose(); }} title="Inställningar för gruppen" size="form" nativeScreen>
    {group ? <GroupSettingsForm key={group.id} group={group} connection={connection} linkedin={linkedin} metaBlock={metaBlock} linkedInBlock={linkedInBlock} campaignHost={campaignHost} onClose={onClose} onSaved={onSaved} /> : null}
  </Modal>;
}

function GroupSettingsForm({ group, connection, linkedin, metaBlock, linkedInBlock, campaignHost, onClose, onSaved }: {
  group: GroupView; connection: MetaView | null; linkedin: LinkedInView | null; metaBlock: string | null; linkedInBlock: string | null; campaignHost: string | null;
  onClose: () => void; onSaved: (message: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<GroupSettings>({ name: group.name, weekdays: group.weekdays, time: group.time, toFacebook: group.toFacebook, toInstagram: group.toInstagram, toLinkedIn: group.toLinkedIn,
    hashtags: group.hashtags, link: group.link, campaignLinks: group.campaignLinks, aiGenerated: group.aiGenerated });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const problem = groupSettingsProblem(cleanGroupSettings(draft));
  const set = <K extends keyof GroupSettings>(key: K, value: GroupSettings[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const save = async () => {
    setTried(true);
    if (problem) return;
    setBusy(true); setError(null);
    try {
      const answer = await api<{ changed: number; moved: number }>("/api/schedule", { method: "POST", body: JSON.stringify({ action: "group-settings", groupId: group.id, ...draft, link: draft.link?.trim() || null }) });
      await onSaved(["Sparat.", answer.changed ? `${answer.changed} inlägg följde de nya inställningarna.` : "", answer.moved ? `${answer.moved} inlägg fick nya tider.` : ""].filter(Boolean).join(" "));
    } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  };
  return <form className="space-y-4" noValidate data-testid="group-settings-dialog" onSubmit={(event) => { event.preventDefault(); if (!busy) void save(); }}>
    <p className="text-sm text-muted-foreground">Gruppens inställningar gäller dess inlägg tills du ändrar dem i ett inlägg. Ett schemalagt inlägg som ändras väntar på att du godkänner det igen.</p>
    <Field id="group-name" label="Namn" required value={draft.name} onChange={(value) => set("name", value.slice(0, GROUP_NAME_MAX))} error={tried && !draft.name.trim() ? "Skriv ett namn på gruppen." : undefined} />
    <fieldset className="space-y-3"><legend className="text-xs font-medium">Rytm</legend>
      <RhythmFields value={{ weekdays: draft.weekdays, time: draft.time }} onChange={(rhythm) => setDraft((current) => ({ ...current, ...rhythm }))} testId="group-rhythm" />
      {group.planned ? <p className="text-xs text-muted-foreground">Ändrar du rytmen flyttas gruppens schemalagda inlägg till rytmens nästa lediga tider, i gruppens ordning.</p> : null}
    </fieldset>
    <fieldset className="space-y-1"><legend className="text-xs font-medium">Kanaler</legend>
      <ChannelChoices value={draft} onChange={(key: keyof Channels, on) => set(key, on)} connection={connection} linkedin={linkedin} metaBlock={metaBlock} linkedInBlock={linkedInBlock} prefix="group" />
    </fieldset>
    <HashtagField id="group-hashtags" value={draft.hashtags} onChange={(value) => set("hashtags", value)} />
    <div className="field-stack"><label htmlFor="group-link" className="text-xs font-medium">Länk</label>
      <Input id="group-link" type="url" inputMode="url" value={draft.link ?? ""} maxLength={500} placeholder="https://" onChange={(event) => set("link", event.target.value)} data-testid="group-link" /></div>
    {campaignHost ? <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"><Checkbox checked={draft.campaignLinks} onCheckedChange={(value) => set("campaignLinks", value === true)} data-testid="group-campaign-links" />Märk länkarna per kanal (?via=)</label> : null}
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"><Checkbox checked={draft.aiGenerated} onCheckedChange={(value) => set("aiGenerated", value === true)} data-testid="group-ai-generated" />Innehåller AI-genererat ljud eller bild</label>
    {error ? <p role="alert" className="text-sm text-destructive" data-testid="group-settings-error">{error}</p> : null}
    <DialogActions cancel={{ onClick: onClose }} primary={{ label: "Spara", type: "submit", busy, busyLabel: "Sparar…", disabledReason: tried ? problem : null, testId: "group-settings-save" }} />
  </form>;
}

const SCREEN_READER_MOVE = { draggable: "Mellanslag lyfter och släpper. Piltangenter flyttar. Escape avbryter." };

/**
 * A group's posts in the list, put in order by dragging (the pattern of components/native/home-edit.tsx): the handle before each row,
 * pointer events for mouse and finger (a few pixels before a drag starts, so a tap is still a tap), the keyboard for whoever does not
 * drag, and what happens read aloud in Swedish. `onMove` gets the new order; the page saves it and the times follow.
 */
export function SortableGroupPosts({ groupId, items, selection, keepScroll, pillWidth, disabled = false, onMove, onNewPost }: {
  groupId: string; items: SplitPaneNavItem[]; selection?: SplitPaneSelection; keepScroll?: boolean; pillWidth?: CSSProperties; disabled?: boolean;
  onMove: (order: string[]) => void; onNewPost?: () => void;
}) {
  const sensors = useSensors(
    // Pointer events for mouse and finger alike; the handle lets the browser neither scroll nor swipe back while it moves (touch-none).
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = items.map((item) => item.selectId ?? item.href);
  const name = (id: string | number) => items.find((item) => (item.selectId ?? item.href) === id)?.title ?? "Inlägget";
  const place = (id: string | number) => ids.indexOf(String(id)) + 1;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Lyfte ${name(active.id)}.`,
    onDragOver: ({ active, over }) => over ? `${name(active.id)} är på plats ${place(over.id)} av ${ids.length}.` : `${name(active.id)} är inte på någon plats.`,
    onDragEnd: ({ active, over }) => over ? `${name(active.id)} släpptes på plats ${place(over.id)} av ${ids.length}.` : `${name(active.id)} släpptes.`,
    onDragCancel: ({ active }) => `Flytten av ${name(active.id)} avbröts.`,
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from >= 0 && to >= 0) onMove(arrayMove(ids, from, to));
  };
  return <DndContext id={`post-group-${groupId}`} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} accessibility={{ announcements, screenReaderInstructions: SCREEN_READER_MOVE }}>
    <SortableContext items={ids} strategy={verticalListSortingStrategy} disabled={disabled}>
      <ul className="divide-y" data-testid={`group-posts-${groupId}`}>
        {items.map((item) => <SortablePostRow key={item.selectId ?? item.href} id={item.selectId ?? item.href} item={item} selection={selection} keepScroll={keepScroll} pillWidth={pillWidth} disabled={disabled} />)}
        {onNewPost ? <li><button type="button" onClick={onNewPost} className="touch-target flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-primary hover:bg-[var(--surface-hover)]" data-testid={`group-posts-new-${groupId}`}><Plus className="size-4" aria-hidden="true" />Nytt inlägg i gruppen</button></li> : null}
      </ul>
    </SortableContext>
  </DndContext>;
}

function SortablePostRow({ id, item, selection, keepScroll, pillWidth, disabled }: { id: string; item: SplitPaneNavItem; selection?: SplitPaneSelection; keepScroll?: boolean; pillWidth?: CSSProperties; disabled: boolean }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled, attributes: { roleDescription: "flyttbart inlägg" } });
  const handle = <span ref={setActivatorNodeRef} {...attributes} {...listeners} data-no-edge-swipe="" aria-label={`Flytta ${item.title}`}
    className={cn("native-movable flex min-h-11 w-9 shrink-0 touch-none select-none items-center justify-center text-muted-foreground", disabled ? "cursor-default opacity-40" : "cursor-grab active:cursor-grabbing")} data-testid={item.testId ? `${item.testId}-handle` : undefined}>
    <GripVertical className="size-4" aria-hidden="true" />
  </span>;
  return <SplitPaneNavRow item={item} area="tools" selection={selection} keepScroll={keepScroll} pillWidth={pillWidth} handle={handle} itemRef={setNodeRef}
    style={{ transform: CSS.Translate.toString(transform), transition }} className={cn("bg-card", isDragging && "relative z-10 opacity-80 shadow-sm")} indent />;
}
