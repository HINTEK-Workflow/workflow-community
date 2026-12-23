"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Ban, Clock, Eye, ListVideo, Monitor, MonitorSmartphone, Pencil, Plus, Presentation, RotateCw, Ruler, Wifi, WifiOff } from "lucide-react";
import { AreaIcon } from "@/components/area-icon";
import { useEntryState } from "@/components/history-nav";
import { LIST_OPEN_COLUMN, LIST_TABLE_ROW, ListCard, ListCardGrid, ListFilterBar, ListTable, useListPrefs } from "@/components/list-filter-bar";
import { listMarksHead, markFirst, markOne, MarkBox, MarkedButton, MarkRow } from "@/components/list-marks";
import { ListPreviewOn, useListPreviewPress } from "@/components/list-preview";
import { ListPreviewPane } from "@/components/list-preview-pane";
import { ListSplit, type ListSplitPane } from "@/components/list-split";
import { useListSplit } from "@/components/list-split-context";
import { PageHeader } from "@/components/page-shell";
import { RowChevron } from "@/components/row-chevron";
import { DelayedSkeleton } from "@/components/skeleton";
import { Button } from "@/components/ui/button";
import { RemoveButton } from "@/components/ui/remove-button";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { CheckField, DialogActions, Empty, Field, Modal, NoPermission, Panel, RowsSkeleton, ShowMore } from "@/features/kfid/ui";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { useWorkspaceData } from "@/features/kfid/use-workspace-data";
import { indicatorBadge, type IndicatorTone } from "@/features/workflow/indicator-tone";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { countByFilter, listSearchMatches, listSortOptions, sortListItems } from "@/lib/list-filter";
import { appAddress, type BoardsAccess } from "@/lib/boards/access";
import { SCREEN_BASE_PATH } from "@/lib/boards/guard";
import { CopyButton } from "@/components/ui/copy-button";
import { normalizePairCode } from "@/lib/boards/screens";
import { DISTANCE, DISTANCES, type Distance } from "@/lib/boards/model";
import { screenCapacity, TV_INCHES, tvInches } from "@/lib/boards/capacity";
import { SCREENS_SENTENCE } from "@/lib/boards/tabs";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { formatSwedish } from "@/lib/swedish-time";
import { announce, notice } from "@/lib/workflow/toast";
import { cn } from "@/lib/utils";
import { boardsGet, boardsPost, screenHref, targetOfValue, targetValue, type PairingInfo, type PlaylistListItem, type ScreenItem, type ScreenList, type ScreenSettingsValue } from "./boards-api";
import { TargetSelect, useTargetOptions } from "./target-select";
import { WaysOutHelp } from "./ways-out-help";

/**
 * Fasta skärmar (Tavlor och skärmar etapp 2, 2026-11-18; plan 7; named so 2026-11-19 to set them apart from Delade länkar): the connected screens – name, place, what they show, Online or Offline,
 * last seen and size – with Ändra, Ladda om, Identifiera, Spärra and Ta bort, all taking effect within seconds. Koppla skärm takes the
 * code shown on the screen (or arrives from its QR code with the code filled in), shows what is being connected and needs a name and
 * what to show. Spellistor sit under the screens.
 */
const STATUS: Record<ScreenItem["status"], { label: string; tone: IndicatorTone }> = {
  online: { label: "Online", tone: "success" }, offline: { label: "Offline", tone: "warning" }, revoked: { label: "Spärrad", tone: "danger" }, disconnected: { label: "Bortkopplad", tone: "neutral" },
};
/** Spärrad or Bortkopplad: the screen shows nothing until it is connected again. */
const cutOff = (item: ScreenItem) => item.status === "revoked" || item.status === "disconnected";
/** Status (2026-12-22, as Tavlor's and Arbetsordrar's chips): each of the screen's states with its count, Alla last. */
const SCREEN_FILTERS = ["online", "offline", "revoked", "disconnected", "all"] as const;
type ScreenFilter = (typeof SCREEN_FILTERS)[number];
const SCREEN_FILTER_LABEL: Record<ScreenFilter, string> = { online: "Online", offline: "Offline", revoked: "Spärrade", disconnected: "Bortkopplade", all: "Alla" };
const screenMatches = (item: ScreenItem, filter: ScreenFilter) => filter === "all" || item.status === filter;
/**
 * Namn A–Ö first (the order the server has always sent them in), then the screen heard from last. A screen keeps no time it was
 * changed, so the list's own Senast hörd comes after the shared sort instead of Senast ändrad.
 */
const SCREEN_SORTS = ["title", "heard"] as const;
const SCREEN_SORT_OPTIONS = [...listSortOptions(["title"] as const), { value: "heard" as const, label: "Senast hörd" }];
/** Rader's columns from 42 rem of the list's own width: Fast skärm, Status and the arrow; below it the status stands beside the name. */
const SCREEN_GRID = "@2xl:grid-cols-[minmax(0,1fr)_8rem_2.5rem]";
/** The whole row is its link or button (as Underhållsplaner's): the pointer's colour, and the keyboard's ring round the row. */
const ROW_PRESS = "tap-card has-[.stretched-link:focus-visible]:ring-2 has-[.stretched-link:focus-visible]:ring-inset has-[.stretched-link:focus-visible]:ring-ring";
const heardText = (item: ScreenItem) => item.lastSeenAt ? formatSwedish(item.lastSeenAt, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Inte hörd av ännu";
const distanceText = (item: ScreenItem) => item.settings.distance ? DISTANCE[item.settings.distance].label : "Som tavlan";
/** The row's line under the name, as before the shared list (place, what it shows, distance, size, last heard, resolution). */
const screenLine = (item: ScreenItem) => [item.placeName, `Visar ${item.shows}`, item.settings.distance ? `avstånd ${DISTANCE[item.settings.distance].label.toLowerCase()}` : "", item.settings.inches ? `${item.settings.inches} tum` : "",
  item.lastSeenAt ? `senast ${heardText(item)}` : "inte hörd av ännu", item.size].filter(Boolean).join(" · ");

function ScreenStatus({ item, testId }: { item: ScreenItem; testId: string }) {
  return <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium", indicatorBadge(STATUS[item.status].tone))} data-testid={testId}>
    {item.status === "online" ? <Wifi className="size-3" aria-hidden="true" /> : <WifiOff className="size-3" aria-hidden="true" />}{STATUS[item.status].label}</span>;
}
const HOURS = ["", ...Array.from({ length: 24 }, (_, hour) => String(hour))];
const hourLabels = Object.fromEntries([["", "Aldrig"], ...Array.from({ length: 24 }, (_, hour) => [String(hour), `Klockan ${String(hour).padStart(2, "0")}:00`])]);
const DEFAULT_SETTINGS: ScreenSettingsValue = { theme: "dark", reloadHour: 3, burnIn: false, distance: null, inches: null };
/** What can be read on the screen at its size: "Ungefär 24 kort går att läsa." or one figure per distance when it follows the board. */
function capacityText(value: ScreenSettingsValue) {
  const at = (distance: Distance) => screenCapacity("tv1080", "landscape", distance, 14, value.inches).cards;
  if (value.distance) return `Ungefär ${at(value.distance)} kort går att läsa på skärmen${value.inches ? "" : ` (räknat på ${tvInches(value.distance)} tum)`}.`;
  return value.inches
    ? `Ungefär ${at("near")} kort går att läsa vid Nära, ${at("medium")} vid Mellan och ${at("far")} vid Långt.`
    : `Ungefär ${at("near")} kort går att läsa vid Nära (${tvInches("near")} tum), ${at("medium")} vid Mellan (${tvInches("medium")} tum) och ${at("far")} vid Långt (${tvInches("far")} tum).`;
}

export function ScreensPage({ access, personId = "" }: { access: BoardsAccess; personId?: string }) {
  const search = useSearchParams();
  const fromQr = search.get("koppla");
  const read = useWorkspaceData<ScreenList>("/api/boards?part=screens", (signal) => api<ScreenList>("/api/boards?part=screens", { signal, cache: "no-store" }));
  const [connect, setConnect] = useState<{ code?: string; screen?: ScreenItem } | null>(() => fromQr && access.manageScreens ? { code: fromQr } : null);
  const [editing, setEditing] = useState<ScreenItem | null>(null);
  const [confirm, confirmElement] = useConfirm();
  // Online or Offline follows the screens by itself (filmed 2026-11-20: "inte hörd av ännu" while the TV already showed the board):
  // the list is read again every 30 seconds while it is shown, and a few times in the first seconds after a screen is paired.
  const [paired, setPaired] = useState(0);
  const reload = read.reload;
  const watch = access.screens && !access.demo;
  useEffect(() => {
    if (!watch) return;
    const soon = paired ? [2_000, 5_000, 10_000, 20_000].map((ms) => window.setTimeout(() => void reload(), ms)) : [];
    const every = window.setInterval(() => { if (document.visibilityState === "visible") void reload(); }, 30_000);
    return () => { soon.forEach((timer) => window.clearTimeout(timer)); window.clearInterval(every); };
  }, [paired, reload, watch]);
  const items = read.data?.items;
  const manage = Boolean(read.data?.canManage ?? access.manageScreens);
  // The shared list (2026-12-22: "Tavlor har inte förhandsgranskning listvy, kortvy sökfunktionen som exempelvis arbetsorder"):
  // Status with counts and Alla last, Sök, Sortera and Rader | Kort as Tavlor's own list. The choices are kept per device.
  const prefs = useListPrefs("board-screens", personId, { sorts: SCREEN_SORTS });
  const [query, setQuery] = useEntryState("boards.screens.q", "");
  const [status, setStatus] = useEntryState<ScreenFilter>("boards.screens.status", "all");
  const found = useMemo(() => (items ?? []).filter((item) => listSearchMatches(query, [item.name, item.placeName, item.shows])), [items, query]);
  const counts = useMemo(() => countByFilter(found, SCREEN_FILTERS, screenMatches), [found]);
  const shown = useMemo(() => sortListItems(found.filter((item) => screenMatches(item, status)),
    prefs.sort === "heard" ? [{ value: (item: ScreenItem) => item.lastSeenAt, direction: "desc" as const }, { value: (item: ScreenItem) => item.name.toLocaleLowerCase("sv-SE") }] : [{ value: (item: ScreenItem) => item.name.toLocaleLowerCase("sv-SE") }]), [found, status, prefs.sort]);
  const native = useNativeMode();
  // Markera flera (2026-12-21: never a button on each row): the screens' buttons once, in the list's head.
  const list = useListMarks({ items: shown, idOf: (item) => item.id, nameOf: (item) => item.name, can: () => manage });
  // A screen's QR code opened by someone who may not connect screens (2026-11-20): a plain message instead of an empty page.
  const qrNoRight = fromQr && !access.manageScreens ? <p className="notice" role="status" data-testid="screen-qr-no-right">Du har inte behörighet att koppla skärmar. Be en administratör i företaget att koppla skärmen med koden {fromQr.slice(0, 12)}.</p> : null;
  if (!access.screens) return qrNoRight ? <div className="space-y-5" data-testid="board-screens"><PageHeader title="Tavlor" description={SCREENS_SENTENCE} />{qrNoRight}</div> : <NoPermission page />;
  const address = appAddress(access, SCREEN_BASE_PATH);
  if (access.demo) return <div className="space-y-5" data-testid="board-screens">
    <PageHeader title="Tavlor" description={SCREENS_SENTENCE} />
    <WaysOutHelp />
    <p className="notice" role="status" data-testid="boards-demo-screens">Fasta skärmar kan inte kopplas i demot. I Workflow öppnar du {address} på skärmen och kopplar den med koden som visas.</p>
  </div>;
  const { marked } = list;
  const one = marked[0]?.name;
  const names = markedNames(marked.map((item) => item.name));
  const command = (name: "reload" | "identify", done: [string, string]) => list.run({ confirm, noun: ["skärm", "skärmar"], done, after: () => read.reload(),
    work: (ids) => removeEach(ids, (id) => boardsPost({ action: "screen_command", id, command: name })) });
  const revoke = () => list.run({ confirm, noun: ["skärm", "skärmar"], done: ["spärrad", "spärrade"], after: () => read.reload(),
    question: marked.length === 1 ? { title: `Spärra ${one}?`, message: "Skärmen slutar visa tavlan vid nästa hämtning. Du kan koppla den igen med en ny kod.", confirmLabel: "Spärra", tone: "danger" }
      : { title: `Spärra ${marked.length} skärmar?`, message: "Skärmarna slutar visa tavlan vid nästa hämtning. Du kan koppla dem igen med nya koder.", list: names, confirmLabel: "Spärra", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => boardsPost({ action: "revoke_screen", id })) });
  const remove = () => list.run({ confirm, noun: ["skärm", "skärmar"], after: () => read.reload(),
    question: marked.length === 1 ? { title: `Ta bort ${one}?`, message: marked.some(cutOff) ? "Skärmen försvinner ur listan." : "Skärmen slutar visa tavlan och försvinner ur listan.", confirmLabel: "Ta bort", tone: "danger" }
      : { title: `Ta bort ${marked.length} skärmar?`, message: "Skärmarna slutar visa tavlan och försvinner ur listan.", list: names, confirmLabel: "Ta bort", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => boardsPost({ action: "delete_screen", id })) });
  const none = marked.length ? null : markFirst("skärmar");
  const off = !marked.some(cutOff) ? null : marked.length === 1 ? "Skärmen är inte kopplad. Koppla den igen först." : "Någon av de markerade skärmarna är inte kopplad.";
  const marksHead = (cards: boolean) => listMarksHead({ marks: list.marks, testId: "screens", cards, actions: <>
    <MarkedButton icon={Pencil} reason={markOne(marked.length, "en skärm") ?? off} busy={list.busy} onClick={() => setEditing(marked[0]!)} testId="screens-edit-marked">Redigera</MarkedButton>
    <MarkedButton icon={MonitorSmartphone} reason={markOne(marked.length, "en skärm", "koppla den igen") ?? (off ? null : "Skärmen är redan kopplad.")} busy={list.busy} onClick={() => setConnect({ screen: marked[0]! })} testId="screens-connect-marked">Koppla igen</MarkedButton>
    <MarkedButton icon={RotateCw} reason={none ?? off} busy={list.busy} onClick={() => void command("reload", ["ombedd att ladda om inom en minut", "ombedda att ladda om inom en minut"])} testId="screens-reload-marked">Ladda om</MarkedButton>
    <MarkedButton icon={Eye} reason={none ?? off} busy={list.busy} onClick={() => void command("identify", ["ombedd att visa sitt namn en stund", "ombedda att visa sina namn en stund"])} testId="screens-identify-marked">Identifiera</MarkedButton>
    <MarkedButton icon={Ban} reason={none ?? off} busy={list.busy} onClick={() => void revoke()} testId="screens-revoke-marked">Spärra</MarkedButton>
    <MarkedButton danger reason={none} busy={list.busy} onClick={() => void remove()} testId="screens-remove-marked">Ta bort</MarkedButton>
  </> });
  // Without the preview, or where it has no room, a press opens Redigera as before; a screen that is not connected opens nothing.
  const edit = (item: ScreenItem) => manage && !cutOff(item) ? () => setEditing(item) : null;
  const reconnect = (item: ScreenItem) => manage && cutOff(item) ? () => setConnect({ screen: item }) : null;
  // Lista med förhandsvisning (2026-12-22, as Tavlor's): a screen has no page of its own, so a press shows it beside the list
  // (and turns Förhandsvisning on) wherever there is room, with Redigera or Koppla igen as the open screen's own buttons.
  const pane = (open: ListSplitPane) => <ScreenPane open={open} item={items?.find((item) => screenHref(item.id) === open.href) ?? null} loaded={Boolean(items)} edit={edit} reconnect={reconnect} />;
  return <ListSplit list="screens" paneOnly enabled={!native} personId={personId} pane={pane}><div className="space-y-5" data-testid="board-screens" data-view={prefs.view}>
    {confirmElement}
    <PageHeader title="Tavlor" description={SCREENS_SENTENCE}
      actions={manage ? <Button type="button" onClick={() => setConnect({})} data-testid="screen-connect"><Plus aria-hidden="true" />Koppla skärm</Button> : undefined} />
    <WaysOutHelp />
    {qrNoRight}
    {read.error ? <p role="alert" className="notice text-destructive">{read.error}</p> : null}
    <ListFilterBar testId="screens"
      chips={{ label: "Status", chips: SCREEN_FILTERS.map((value) => ({ value, label: SCREEN_FILTER_LABEL[value], count: items ? counts[value] : null })), value: status, onChange: setStatus, testId: "screens-status" }}
      search={{ label: "Sök skärmar", placeholder: "Sök namn, plats eller vad skärmen visar", value: query, onChange: setQuery, testId: "screens-search" }}
      sort={{ value: prefs.sort, options: SCREEN_SORT_OPTIONS, onChange: prefs.setSort }}
      view={{ value: prefs.view, onChange: prefs.setView }} />
    {!items ? <DelayedSkeleton><div className="rounded-xl border bg-card px-3.5 py-3"><RowsSkeleton rows={4} label="Hämtar skärmar…" /></div></DelayedSkeleton>
      : !items.length ? <div className="rounded-xl border bg-card"><Empty title="Inga fasta skärmar än" description={`${SCREENS_SENTENCE} Öppna ${address} i skärmens webbläsare. Skärmen visar en kod som du skriver in här.`}>
        {manage ? <Button type="button" onClick={() => setConnect({})}><Plus aria-hidden="true" />Koppla skärm</Button> : null}
      </Empty></div>
      : !shown.length ? <div className="notice">Inget matchar urvalet. Ändra filter eller sökning.</div>
      : prefs.view === "cards" ? <ListCardGrid testId="screens-cards" marks={marksHead(true)}>{shown.map((item) => <ListPreviewOn key={item.id}>{(previewing) => <ListCard testId="screens-card" data={{ "data-screen-id": item.id }}
          {...(previewing ? { href: screenHref(item.id), action: "Visa" } : edit(item) ? { onOpen: edit(item)!, action: "Redigera" } : {})}
          mark={<MarkBox card marks={list.marks} id={item.id} name={item.name} />}
          icon={<AreaIcon area="project" icon={Monitor} />} title={item.name} subtitle={item.placeName || undefined}
          badges={<ScreenStatus item={item} testId="screen-status" />}
          facts={[{ icon: Presentation, label: "Visar", value: item.shows }, { icon: Clock, label: "Senast hörd", value: heardText(item) },
            { icon: Ruler, label: "Avstånd", value: [distanceText(item), item.settings.inches ? `${item.settings.inches} tum` : "", item.size].filter(Boolean).join(" · ") }]} />}</ListPreviewOn>)}</ListCardGrid>
      // The shared table (as Tavlor's): Fast skärm with its line, Status, and the arrow.
      : <ListTable fluid label="Fasta skärmar" testId="screens-table" grid={SCREEN_GRID} columns={[{ label: "Fast skärm" }, { label: "Status" }, LIST_OPEN_COLUMN]} marks={marksHead(false)}>
        {shown.map((item) => <MarkRow key={item.id} marks={list.marks} id={item.id} name={item.name}><ScreenRow item={item} onEdit={edit(item)} /></MarkRow>)}
      </ListTable>}
    {/* Visar X av Y under the list as in every list; all screens are read at once, so there is never a Visa fler. */}
    {items?.length && shown.length ? <ShowMore always shown={shown.length} total={items.length} hasMore={false} noun="skärmar" testId="screens-more" /> : null}
    <Panel title="Så startar skärmen" icon={MonitorSmartphone}>
      <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
        <li>Öppna webbläsaren på skärmen och gå till adressen nedan.</li>
        <li>Skärmen visar en kod och en QR-kod. Välj Koppla skärm här och skriv koden, eller skanna QR-koden med telefonen.</li>
        <li>Skärmen kommer ihåg kopplingen. För fast drift fungerar en liten dator som startar webbläsaren i helskärm bäst; guiden i dokumentationen visar hur.</li>
      </ol>
      <div className="mt-3 flex items-center gap-2 rounded-lg border bg-muted/40 p-2" data-testid="screen-address"><code className="min-w-0 flex-1 break-all text-sm">{address}</code><CopyButton value={address} label="Kopiera" /></div>
    </Panel>
    <PlaylistsPanel access={access} />
    {connect ? <ConnectDialog address={address} code={connect.code} screen={connect.screen} screens={items ?? []} onClose={() => setConnect(null)} onDone={() => { setConnect(null); setPaired((count) => count + 1); void read.reload(); }} /> : null}
    {editing ? <ScreenDialog screen={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); void read.reload(); }} /> : null}
  </div></ListSplit>;
}

/**
 * A row of Rader: the name covers the row. Beside the preview it shows the screen there (and the shown screen's row is marked and keeps
 * its place); without it, Redigera as before. A screen that is not connected and cannot be shown beside the list is plain text.
 */
function ScreenRow({ item, onEdit }: { item: ScreenItem; onEdit: (() => void) | null }) {
  const split = useListSplit();
  const pressable = useListPreviewPress();
  const href = screenHref(item.id);
  const name = "block max-w-full truncate text-left font-semibold";
  return <div role="row" className={cn(LIST_TABLE_ROW, "grid-cols-[minmax(0,1fr)_auto]", SCREEN_GRID, (pressable || onEdit) && ROW_PRESS)}
    data-testid="screen-row" data-screen-id={item.id} data-work-key={href} data-open-beside={split.openHref === href || undefined}>
    <span role="cell" className="flex min-w-0 items-center gap-3">
      <AreaIcon area="project" icon={Monitor} />
      <span className="min-w-0">
        {pressable ? <Link href={href} className={cn(name, "stretched-link outline-none hover:text-primary")} data-testid="screens-open">{item.name}</Link>
          : onEdit ? <button type="button" className={cn(name, "stretched-link outline-none hover:text-primary")} onClick={onEdit} data-testid="screens-open">{item.name}</button>
          : <span className={name}>{item.name}</span>}
        <span className="block truncate text-xs text-muted-foreground">{screenLine(item)}</span>
      </span>
    </span>
    <span role="cell" className="min-w-0"><ScreenStatus item={item} testId="screen-status" /></span>
    <span role="cell" className="hidden justify-end @2xl:flex">{pressable || onEdit ? <RowChevron /> : null}</span>
  </div>;
}

/**
 * The pane beside the list: the screen as the list has it (read again every 30 seconds, so Online or Offline follows the screen here
 * too) – status, place, what it shows, distance, size, last heard and how much can be read on it – with Redigera, or Koppla igen for a
 * screen that is not connected. The marked screens' other buttons stay in the list's head.
 */
function ScreenPane({ open, item, loaded, edit, reconnect }: { open: ListSplitPane; item: ScreenItem | null; loaded: boolean;
  edit: (item: ScreenItem) => (() => void) | null; reconnect: (item: ScreenItem) => (() => void) | null }) {
  if (!item) return <ListPreviewPane kind="Fast skärm" title="Fast skärm" focusKey={open.focusKey} onClose={open.onClose} testId="screen-pane"
    loading={loaded ? undefined : "Hämtar skärmen…"} error={loaded ? "Skärmen finns inte i listan längre." : undefined} />;
  const onEdit = edit(item);
  const onConnect = reconnect(item);
  const reload = item.settings.reloadHour === null ? "Aldrig" : `Klockan ${String(item.settings.reloadHour).padStart(2, "0")}:00`;
  return <ListPreviewPane kind="Fast skärm" title={item.name} focusKey={open.focusKey} onClose={open.onClose} testId="screen-pane" data={{ "data-screen-id": item.id }}
    badges={<ScreenStatus item={item} testId="screen-pane-status" />}
    controls={onEdit || onConnect ? <div className="flex flex-wrap items-center justify-end gap-1" data-testid="screen-pane-actions">
      {onConnect ? <Button type="button" size="sm" variant="outline" onClick={onConnect} data-testid="screen-pane-connect"><MonitorSmartphone />Koppla igen</Button> : null}
      {onEdit ? <Button type="button" size="sm" variant="outline" onClick={onEdit} data-testid="screen-pane-edit"><Pencil />Redigera</Button> : null}
    </div> : undefined}
    facts={[
      { label: "Plats", value: item.placeName || "–" },
      { label: "Visar", value: item.shows },
      { label: "Avstånd", value: distanceText(item) },
      { label: "Skärmstorlek", value: item.settings.inches ? `${item.settings.inches} tum` : "Vanlig för avståndet" },
      { label: "Senast hörd", value: heardText(item) },
      item.size ? { label: "Upplösning", value: item.size } : null,
      { label: "Tema", value: item.settings.theme === "light" ? "Ljust" : "Mörkt" },
      { label: "Ladda om varje natt", value: reload },
      item.client ? { label: "Webbläsare", value: item.client } : null,
    ]}>
    {cutOff(item) ? <p className="notice text-sm" role="status" data-testid="screen-pane-cut-off">Skärmen visar inget förrän den kopplas igen.</p> : null}
    <p className="text-xs text-muted-foreground" data-testid="screen-pane-capacity">{capacityText(item.settings)}</p>
  </ListPreviewPane>;
}

function SettingsFields({ id, value, onChange }: { id: string; value: ScreenSettingsValue; onChange: (value: ScreenSettingsValue) => void }) {
  return <>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id={`${id}-theme`} label="Tema" value={value.theme} onChange={(theme) => onChange({ ...value, theme: theme as ScreenSettingsValue["theme"] })} options={["dark", "light"]} optionLabels={{ dark: "Mörkt", light: "Ljust" }} />
      <Field id={`${id}-reload`} label="Ladda om varje natt" value={value.reloadHour === null ? "" : String(value.reloadHour)} onChange={(hour) => onChange({ ...value, reloadHour: hour === "" ? null : Number(hour) })} options={HOURS} optionLabels={hourLabels} help="Skärmens egen klocka." />
    </div>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id={`${id}-distance`} label="Avstånd" value={value.distance ?? ""} onChange={(distance) => onChange({ ...value, distance: distance === "" ? null : distance as NonNullable<ScreenSettingsValue["distance"]> })}
        options={["", ...DISTANCES]} optionLabels={{ "": "Som tavlan", ...Object.fromEntries(DISTANCES.map((key) => [key, `${DISTANCE[key].label} – ${DISTANCE[key].place}`])) }}
        help="Hur långt ifrån skärmen läses. Längre avstånd ger större text, och då får mindre plats på varje kort." />
      <Field id={`${id}-inches`} label="Skärmstorlek" value={value.inches ? String(value.inches) : ""} onChange={(inches) => onChange({ ...value, inches: inches === "" ? null : Number(inches) })}
        options={["", ...TV_INCHES.map(String)]} optionLabels={{ "": "Vanlig för avståndet", ...Object.fromEntries(TV_INCHES.map((inches) => [String(inches), `${inches} tum`])) }}
        help="Skärmens diagonal. Bilden blir likadan, men Workflow räknar med storleken när det visar hur mycket som går att läsa." />
    </div>
    <p className="text-xs text-muted-foreground" data-testid="screen-capacity">{capacityText(value)}</p>
    <CheckField id={`${id}-burn`} label="Skydd mot inbränning" description="Bilden flyttas en pixel då och då, så att en OLED-skärm inte bränns in." checked={value.burnIn} onChange={(burnIn) => onChange({ ...value, burnIn })} />
  </>;
}

function ConnectDialog({ address, code: initialCode, screen, screens, onClose, onDone }: { address: string; code?: string; screen?: ScreenItem; screens: ScreenItem[]; onClose: () => void; onDone: () => void }) {
  const options = useTargetOptions();
  const [code, setCode] = useState(initialCode ?? "");
  const [info, setInfo] = useState<PairingInfo | null>(null);
  const [name, setName] = useState(screen?.name ?? "");
  const [placeName, setPlaceName] = useState(screen?.placeName ?? "");
  const [target, setTarget] = useState(screen ? targetValue(screen.target) : "");
  const [settings, setSettings] = useState<ScreenSettingsValue>(screen?.settings ?? DEFAULT_SETTINGS);
  const [again, setAgain] = useState(screen?.id ?? "");
  const [busy, setBusy] = useState(false);
  const lookUp = async () => {
    if (!normalizePairCode(code)) { announce("Koden har åtta bokstäver, till exempel BDFG-HJKL.", true); return; }
    setBusy(true);
    try { setInfo(await boardsGet<PairingInfo>(`part=pairing&code=${encodeURIComponent(code)}`)); }
    catch (error) { announce(error instanceof Error ? error.message : "Koden kunde inte läsas.", true); }
    finally { setBusy(false); }
  };
  const approve = async () => {
    if (!name.trim()) { announce("Ge skärmen ett namn.", true); return; }
    if (!target) { announce("Välj vad skärmen ska visa.", true); return; }
    setBusy(true);
    try {
      await boardsPost({ action: "approve_screen", screen: { code, name: name.trim(), placeName, target: targetOfValue(target), settings, ...(again ? { screenId: again } : {}) } });
      notice("Skärmen är kopplad. Den börjar visa tavlan inom några sekunder.");
      onDone();
    } catch (error) { announce(error instanceof Error ? error.message : "Skärmen kunde inte kopplas.", true); }
    finally { setBusy(false); }
  };
  const reconnectable = screens.filter((item) => item.status !== "online");
  return <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title="Koppla skärm" size="form">
    <div className="space-y-4" data-testid="screen-connect-dialog">
      {!info ? <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void lookUp(); }}>
        <p className="text-sm text-muted-foreground" data-testid="screen-connect-sentence">{SCREENS_SENTENCE}</p>
        <Field id="pair-code" label="Koden på skärmen" value={code} onChange={(value) => setCode(value.toUpperCase().slice(0, 9))} placeholder="BDFG-HJKL" help={`Öppna ${address} på skärmen så visas koden. Den gäller i tio minuter.`} />
        <DialogActions cancel={{ onClick: onClose }} primary={{ label: "Fortsätt", type: "submit", busy, busyLabel: "Kontrollerar…", testId: "pair-lookup" }} />
      </form> : <form className="space-y-4" noValidate onSubmit={(event) => { event.preventDefault(); void approve(); }}>
        <div className="rounded-lg border bg-muted/40 p-3 text-sm" data-testid="pair-info">
          <p className="font-semibold">Skärmen som kopplas</p>
          <ul className="mt-1 space-y-0.5 text-muted-foreground">
            <li>Kod {info.code}, begärd {formatSwedish(info.askedAt, { hour: "2-digit", minute: "2-digit" })}</li>
            <li>{info.client}{info.size ? ` · ${info.size}` : ""}</li>
            <li className={info.sameNetwork ? "" : "font-medium text-foreground"}>{info.sameNetwork ? "På samma nät som du." : "Inte på samma nät som du. Koppla bara skärmar du själv har startat."}</li>
          </ul>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="screen-name" label="Namn" value={name} onChange={(value) => setName(value.slice(0, 60))} required placeholder="Till exempel Receptionen" />
          <Field id="screen-place" label="Plats" value={placeName} onChange={(value) => setPlaceName(value.slice(0, 80))} placeholder="Valfritt" />
        </div>
        <TargetSelect id="screen-target" value={target} onChange={setTarget} options={options} testId="screen-target" />
        {!screen && reconnectable.length ? <Field id="screen-again" label="Är det här en skärm som redan finns?" value={again} onChange={(value) => { setAgain(value); const found = screens.find((item) => item.id === value); if (found) { setName(found.name); setPlaceName(found.placeName); setTarget(targetValue(found.target)); setSettings(found.settings); } }}
          options={["", ...reconnectable.map((item) => item.id)]} optionLabels={{ "": "Nej, en ny skärm", ...Object.fromEntries(reconnectable.map((item) => [item.id, `Ja, ${item.name}`])) }} help="Om skärmen har glömt sin koppling behåller den sina inställningar." /> : null}
        <SettingsFields id="connect" value={settings} onChange={setSettings} />
        <DialogActions cancel={{ onClick: onClose }} primary={{ label: "Godkänn", type: "submit", busy, busyLabel: "Kopplar…", testId: "pair-approve" }} />
      </form>}
    </div>
  </Modal>;
}

function ScreenDialog({ screen, onClose, onDone }: { screen: ScreenItem; onClose: () => void; onDone: () => void }) {
  const options = useTargetOptions();
  const [name, setName] = useState(screen.name);
  const [placeName, setPlaceName] = useState(screen.placeName);
  const [target, setTarget] = useState(targetValue(screen.target));
  const [settings, setSettings] = useState(screen.settings);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim()) { announce("Ge skärmen ett namn.", true); return; }
    setBusy(true);
    try { await boardsPost({ action: "update_screen", id: screen.id, screen: { name: name.trim(), placeName, target: targetOfValue(target), settings } }); notice("Skärmen är ändrad."); onDone(); }
    catch (error) { announce(error instanceof Error ? error.message : "Skärmen kunde inte ändras.", true); }
    finally { setBusy(false); }
  };
  return <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title={`Ändra ${screen.name}`} size="form">
    <form className="space-y-4" noValidate onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="edit-screen-name" label="Namn" value={name} onChange={(value) => setName(value.slice(0, 60))} required />
        <Field id="edit-screen-place" label="Plats" value={placeName} onChange={(value) => setPlaceName(value.slice(0, 80))} />
      </div>
      <TargetSelect id="edit-screen-target" value={target} onChange={setTarget} options={options} />
      <SettingsFields id="edit" value={settings} onChange={setSettings} />
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: "Spara", type: "submit", busy, busyLabel: "Sparar…" }} />
    </form>
  </Modal>;
}

function PlaylistsPanel({ access }: { access: BoardsAccess }) {
  const options = useTargetOptions();
  const [editing, setEditing] = useState<PlaylistListItem | "new" | null>(null);
  const [confirm, confirmElement] = useConfirm();
  const list = useListMarks({ items: options.playlists, idOf: (item) => item.id, nameOf: (item) => item.name, can: () => access.publish });
  if (!access.publish && !access.screens) return null;
  const { marked } = list;
  const remove = () => list.run({ confirm, noun: ["spellista", "spellistor"], after: () => options.reloadPlaylists(),
    question: marked.length === 1 ? { title: `Ta bort ${marked[0]!.name}?`, message: "Skärmar och länkar som visar spellistan visar inget förrän de får något annat.", confirmLabel: "Ta bort", tone: "danger" }
      : { title: `Ta bort ${marked.length} spellistor?`, message: "Skärmar och länkar som visar spellistorna visar inget förrän de får något annat.", list: markedNames(marked.map((item) => item.name)), confirmLabel: "Ta bort", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => boardsPost({ action: "delete_playlist", id })) });
  const marksHead = listMarksHead({ marks: list.marks, testId: "playlists", actions: <>
    <MarkedButton icon={Pencil} reason={markOne(marked.length, "en spellista")} busy={list.busy} onClick={() => setEditing(marked[0]!)} testId="playlists-edit-marked">Redigera</MarkedButton>
    <MarkedButton danger reason={marked.length ? null : markFirst("spellistor")} busy={list.busy} onClick={() => void remove()} testId="playlists-remove-marked">Ta bort</MarkedButton>
  </> });
  const boardName = (id: string) => options.allBoards.find((board) => board.id === id)?.name ?? "Borttagen tavla";
  return <Panel title="Spellistor" icon={ListVideo} collapsible foldKey="board-playlists" count={options.ready ? options.playlists.length : undefined} description="Flera tavlor som visas i tur och ordning."
    actions={access.publish ? <Button type="button" size="sm" variant="outline" onClick={() => setEditing("new")} data-testid="playlist-new"><Plus aria-hidden="true" />Ny spellista</Button> : undefined}>
    {confirmElement}
    {!options.ready ? <RowsSkeleton rows={2} /> : !options.playlists.length ? <Empty compact title="Inga spellistor ännu" description="En spellista visar flera tavlor i tur och ordning på en fast skärm." />
      : <div>{marksHead}<ul className="divide-y">{options.playlists.map((playlist) => <li key={playlist.id} className={cn("flex items-center gap-1 text-sm", access.publish ? "py-1" : "py-2.5")} data-marked={list.marks.selected.includes(playlist.id) || undefined} data-testid="playlist-row">
        <MarkBox marks={list.marks} id={playlist.id} name={playlist.name} />
        <span className="min-w-0 flex-1">{access.publish ? <button type="button" className="block max-w-full truncate text-left font-medium hover:text-primary touch:min-h-11" onClick={() => setEditing(playlist)}>{playlist.name}</button> : <span className="block truncate font-medium">{playlist.name}</span>}
          <span className="block truncate text-xs text-muted-foreground">{playlist.items.map((item) => `${boardName(item.boardId)} (${item.seconds} s)`).join(" · ")}</span></span>
      </li>)}</ul></div>}
    {options.ready ? <ShowMore shown={options.playlists.length} noun="spellistor" /> : null}
    {editing ? <PlaylistDialog playlist={editing === "new" ? null : editing} boards={options.boards} onClose={() => setEditing(null)} onDone={() => { setEditing(null); void options.reloadPlaylists(); }} /> : null}
  </Panel>;
}

function PlaylistDialog({ playlist, boards, onClose, onDone }: { playlist: PlaylistListItem | null; boards: { id: string; name: string }[]; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(playlist?.name ?? "");
  const [items, setItems] = useState(playlist?.items ?? (boards[0] ? [{ boardId: boards[0].id, seconds: 30 }] : []));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim()) { announce("Ge spellistan ett namn.", true); return; }
    setBusy(true);
    try {
      await boardsPost(playlist ? { action: "save_playlist", id: playlist.id, playlist: { name: name.trim(), items } } : { action: "create_playlist", playlist: { name: name.trim(), items } });
      notice("Spellistan är sparad.");
      onDone();
    } catch (error) { announce(error instanceof Error ? error.message : "Spellistan kunde inte sparas.", true); }
    finally { setBusy(false); }
  };
  return <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title={playlist ? "Redigera spellista" : "Ny spellista"} size="form">
    <form className="space-y-4" noValidate onSubmit={(event) => { event.preventDefault(); void save(); }} data-testid="playlist-dialog">
      <Field id="playlist-name" label="Namn" value={name} onChange={(value) => setName(value.slice(0, 60))} required placeholder="Till exempel Hallen" />
      {!boards.length ? <p className="text-sm text-muted-foreground">Publicera en tavla först.</p> : <ul className="space-y-3">{items.map((item, index) => <li key={index} className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_7rem_auto]">
        <Field id={`playlist-board-${index}`} label={`Tavla ${index + 1}`} value={item.boardId} onChange={(boardId) => setItems(items.map((row, at) => at === index ? { ...row, boardId } : row))} options={boards.map((board) => board.id)} optionLabels={Object.fromEntries(boards.map((board) => [board.id, board.name]))} />
        <Field id={`playlist-seconds-${index}`} label="Sekunder" type="number" value={item.seconds} onChange={(value) => setItems(items.map((row, at) => at === index ? { ...row, seconds: Math.max(5, Math.min(3600, Math.round(Number(value) || 5))) } : row))} />
        <RemoveButton label={`Ta bort tavla ${index + 1}`} disabled={items.length <= 1} onClick={() => setItems(items.filter((_, at) => at !== index))} />
      </li>)}</ul>}
      {boards.length ? <Button type="button" variant="outline" size="sm" disabled={items.length >= 10} onClick={() => setItems([...items, { boardId: boards[0].id, seconds: 30 }])}><Plus aria-hidden="true" />Tavla</Button> : null}
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: "Spara", type: "submit", busy, busyLabel: "Sparar…", disabled: !boards.length }} />
    </form>
  </Modal>;
}
