"use client";

import { useState, type CSSProperties } from "react";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarClock, CalendarX, GripVertical, Plus, Repeat, Settings2 } from "lucide-react";
import { SplitPaneNavRow, type SplitPaneNavItem, type SplitPaneSelection } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { Input } from "@/components/ui/input";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { DialogActions, Field, Modal } from "@/features/kfid/ui";
import { ChannelChoices, type Channels } from "@/features/meta/channel-choice";
import { HashtagField } from "@/features/meta/hashtag-field";
import type { LinkedInView } from "@/lib/linkedin/server";
import type { MetaView } from "@/lib/meta/server";
import { cleanGroupSettings, GROUP_NAME_MAX, groupSettingsProblem, type GroupSettings } from "@/lib/schedule/groups";
import type { GroupView } from "@/lib/schedule/groups-server";
import type { ScheduledView } from "@/lib/schedule/labels";
import { rhythmText } from "@/lib/schedule/rhythm";
import { groupNextText, groupSchedule, nearWhen } from "@/lib/schedule/summary";
import { announce, notice } from "@/lib/workflow/toast";
import { cn } from "@/lib/utils";
import { ChannelMarks } from "./scheduled-list";
import { RhythmFields } from "./schedule-dialog";

/**
 * Grupper av inlägg (2026-12-01) on Inlägg: a group is a row in the post tree that folds out to its posts, which are put in
 * order by dragging (mouse or finger; the keyboard too) – the group's times follow the order.
 *
 * 2026-12-03 ("otroligt klumpig och mycket att scrolla"): the groups no longer stand in a panel of their own above the tree.
 * The group's row says its rhythm and its next time ("Nästa: i kväll 21:00" or "Inget schemalagt", lib/schedule/summary.ts – the
 * same list as the posts' rows); folded out, a short bar first holds its Inställningar (rhythm, channels, hashtags, link, AI
 * marking), Schemalägg (Flytta) and Avbryt gruppen. What an action answers is a toast.
 */
export type GroupActions = {
  /** Schemalägg (or move) the group's posts that are not published: the group dialog with this group. */
  onSchedule: (group: GroupView) => void;
  onChanged: () => Promise<void>;
};

/** "Nästa: i kväll 21:00", "Väntar på godkännande" or "Inget schemalagt", from the list when it is read. */
export function groupNext(group: GroupView, items: readonly ScheduledView[] | null, now = new Date()) {
  if (items) return groupNextText(groupSchedule(group, items), now);
  return group.next ? `Nästa: ${nearWhen(group.next, now)}` : groupNextText({ next: null, planned: group.planned, waiting: 0 }, now);
}

/** The group's bar at the top of its folded-out posts: the rhythm, the next time, the channels and the group's own buttons. */
export function GroupBar({ group, items, connection, linkedin, metaBlock, linkedInBlock, campaignHost, actions }: {
  group: GroupView;
  /** The company's scheduled items, or null while they are read. */
  items: readonly ScheduledView[] | null;
  connection: MetaView | null; linkedin: LinkedInView | null; metaBlock: string | null; linkedInBlock: string | null;
  /** The installation's own host when links may be tagged per channel (?via=), else null. */
  campaignHost: string | null;
  actions: GroupActions;
}) {
  const [confirm, confirmElement] = useConfirm();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const planned = items ? groupSchedule(group, items).planned : group.planned;
  const cancelGroup = async () => {
    if (!(await confirm({ title: "Avbryta gruppen?", message: `${planned === 1 ? "Det schemalagda inlägget" : `De ${planned} schemalagda inläggen`} i ${group.name} publiceras inte. Inläggen finns kvar som utkast i gruppen.`, confirmLabel: "Avbryt gruppen", cancelLabel: "Behåll", tone: "danger" }))) return;
    setBusy(true);
    try {
      const answer = await api<Record<string, number>>("/api/schedule", { method: "POST", body: JSON.stringify({ action: "group-cancel", groupId: group.id }) });
      notice(`${answer.cancelled ?? 0} ${answer.cancelled === 1 ? "publicering avbröts" : "publiceringar avbröts"}.`);
      await actions.onChanged();
    } catch (cause) { announce((cause as Error).message, true); } finally { setBusy(false); }
  };
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b bg-muted/30 py-2 pl-6 pr-3" data-testid={`group-bar-${group.id}`}>
    {confirmElement}
    <p className="flex min-w-0 flex-1 basis-48 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
      <Repeat className="size-3.5 shrink-0" aria-hidden="true" /><span>Rytm: {rhythmText(group)}</span><span aria-hidden="true">·</span>
      <span data-testid={`group-next-${group.id}`}>{groupNext(group, items)}</span><ChannelMarks channels={group.channels} className="ml-1" />
    </p>
    <div className="flex flex-wrap gap-1.5">
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setEditing(true)} data-testid={`group-settings-${group.id}`}><Settings2 />Inställningar</Button>
      <Button type="button" variant="outline" size="sm" disabled={busy || !group.count} onClick={() => actions.onSchedule(group)} data-testid={`group-schedule-${group.id}`}><CalendarClock />{planned ? "Flytta" : "Schemalägg"}</Button>
      {planned ? <Button type="button" variant="ghost" size="sm" className="text-destructive" disabled={busy} onClick={() => void cancelGroup()} data-testid={`group-cancel-${group.id}`}><CalendarX />Avbryt gruppen</Button> : null}
    </div>
    <GroupSettingsDialog group={editing ? group : null} connection={connection} linkedin={linkedin} metaBlock={metaBlock} linkedInBlock={linkedInBlock} campaignHost={campaignHost} onClose={() => setEditing(false)}
      onSaved={async (text) => { setEditing(false); notice(text); await actions.onChanged(); }} />
  </div>;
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
    {campaignHost ? <CheckboxRow className="min-h-11" checked={draft.campaignLinks} onCheckedChange={(value) => set("campaignLinks", value === true)} data-testid="group-campaign-links" label="Märk länkarna per kanal (?via=)" /> : null}
    <CheckboxRow className="min-h-11" checked={draft.aiGenerated} onCheckedChange={(value) => set("aiGenerated", value === true)} data-testid="group-ai-generated" label="Innehåller AI-genererat ljud eller bild" />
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
