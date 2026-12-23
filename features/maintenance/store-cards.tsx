"use client";

import { useState, type ReactNode } from "react";
import { useModuleOn } from "@/features/workflow/use-modules";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRightLeft, Boxes, ClipboardCheck, ClipboardList, Hash, History, LayoutDashboard, MapPin, PackagePlus, Pencil, Trash2, UserRound, Wallet, type LucideIcon } from "lucide-react";
import { AreaIcon } from "@/components/area-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ListGroup, NativePickerRow } from "@/components/native/list";
import { PageHeader } from "@/components/page-shell";
import { useEntryState } from "@/components/history-nav";
import { ListCard, ListCardGrid, ListFilterBar, useListPrefs } from "@/components/list-filter-bar";
import { ListPreviewOn, useListPreviewOn } from "@/components/list-preview";
import { ListPreviewPane, PreviewRows } from "@/components/list-preview-pane";
import { ListSplit, type ListSplitPane } from "@/components/list-split";
import { useListSplit } from "@/components/list-split-context";
import { listSearchMatches } from "@/lib/list-filter";
import { RowsSkeleton, ShowMore } from "@/features/kfid/ui";
import { usePagedList } from "@/features/kfid/use-paged-list";
import { useHeldView, useReadIntent, useViewRead } from "@/features/kfid/use-held-view";
import { useConfirm } from "@/features/kfid/confirm";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { InPageTabs } from "@/features/workflow/in-page-tabs";
import { formatSwedish } from "@/lib/swedish-time";
import { announce } from "@/lib/workflow/toast";
import { partLevelName } from "@/lib/maintenance/place-model";
import { quantityText, storeLevelName, STORE_TRANSACTION_LABELS } from "@/lib/maintenance/model";
import { kronor, maintenancePost, removalOf, type StoreArticleCard, type StoreCostOrder, type StoreEvent, type StoreFigures, type StoreLocationRow, type StorePlaceCard } from "./maintenance-api";
import { refreshMaintenance, storeArticleRead, storeLogAddress, storeLogRead, storePlaceRead } from "./maintenance-reads";
import { HeldSign } from "./held-sign";
import { PaneTabs } from "./pane-tabs";
import { FigureBox } from "./maintenance-figures";
import { EditItemDialog, MoveDialog } from "./store-dialogs";

/**
 * Korten i Förrådet (2026-10-31): valt förråd eller vald plats med flikarna Översikt, Artiklar, Saldo per plats, Uttag och
 * händelser och Kostnad och nyckeltalen Artiklar, Lågt saldo, Lagervärde och Uttag senaste 90 dagar; vald artikel med sitt eget nummer,
 * raden "Beställs som" (aldrig blandad med numret) och saldo per plats med totalen. Kolumnerna följer kortets egen bredd (container
 * queries), så de fungerar från 390 till 1920 px.
 */
export const STORE_PLACE_TABS = ["Översikt", "Artiklar", "Saldo per plats", "Uttag och händelser", "Kostnad"] as const;
export type StoreTab = (typeof STORE_PLACE_TABS)[number];
export const STORE_TAB_ARTICLES: StoreTab = "Artiklar";
const ARTICLE_TABS = ["Översikt", "Saldo per plats", "Uttag och händelser", "Kostnad"] as const;
type ArticleTab = (typeof ARTICLE_TABS)[number];
const when = (value: string) => formatSwedish(value, { dateStyle: "short", timeStyle: "short" });
const TAB_ICONS: Record<StoreTab, LucideIcon> = { "Översikt": LayoutDashboard, Artiklar: Boxes, "Saldo per plats": MapPin, "Uttag och händelser": History, Kostnad: Wallet };
const taskHref = (id: string) => `/?view=workflow_task&taskType=WORK_ORDER&taskId=${encodeURIComponent(id)}`;

/** The frame of the store's lists: rows in a card, joined to the search row above and "Visar X av Y" under (app/globals.css). */
const LIST_FRAME = "divide-y overflow-hidden rounded-lg border bg-card text-sm";

/** Rader | Kort of the store's own lists (2026-12-16): no sort of their own, the view remembered per list. */
const NO_SORTS: readonly string[] = [];

type LogOf = { itemId?: string; store?: string | null };
/** What a tab reads of its own: only the log has more than the card's own answer. */
const tabReads = (tab: string, of: LogOf) => tab === "Uttag och händelser" ? [storeLogRead(of)] : [];

function Tabs<T extends StoreTab>({ tabs, tab, onTab, native, label, of, busy }: { tabs: readonly T[]; tab: T; onTab: (next: T) => void; native: boolean; label: string; /** What the log is of, to fetch it ahead. */ of: LogOf; busy: boolean }) {
  const intent = useReadIntent((key) => tabReads(key, of));
  if (native) return <ListGroup>
    <NativePickerRow label="Visa" display={tab} testId="store-tab-picker">
      <select aria-label={label} value={tab} onChange={(event) => onTab(event.target.value as T)}>{tabs.map((item) => <option key={item} value={item}>{item}</option>)}</select>
    </NativePickerRow>
  </ListGroup>;
  // Beside the sub-menu the tabs come directly under the page's top row, as a machine's (2026-12-12).
  return <PaneTabs busy={busy}><InPageTabs label={label} tabs={tabs.map((key) => ({ key, label: key, icon: TAB_ICONS[key] }))} current={tab} onSelect={onTab} onIntent={intent} idBase="store" testId="store-tabs" tabTestId={(key) => `store-tab-${key}`} className="w-full" /></PaneTabs>;
}

function Figures({ figures, prices, valueTruncated = false, first }: { figures: StoreFigures; prices: boolean; valueTruncated?: boolean; first?: { label: string; value: string; hint?: string; testId?: string } }) {
  return <div className="@container"><dl className="grid grid-cols-2 gap-3 text-sm @2xl:grid-cols-4" data-testid="store-figures">
    {first ? <FigureBox {...first} /> : <FigureBox label="Artiklar" value={String(figures.articles)} testId="store-figure-articles" />}
    {first ? null : <FigureBox label="Lågt saldo" value={String(figures.low)} testId="store-figure-low" />}
    {prices ? <FigureBox label="Lagervärde" value={kronor(figures.value)} hint={valueTruncated ? "Bara de första 200 artiklarna" : figures.value === null ? "Inget känt pris" : undefined} testId="store-figure-value" /> : null}
    <FigureBox label="Uttag senaste 90 dagar" value={String(Math.max(0, figures.withdrawals90))} testId="store-figure-withdrawals" />
  </dl></div>;
}

/**
 * Uttag och händelser (Visa fler 2026-12-05): read when the tab is opened, newest first, a page at a time (?part=log): an article's
 * (`itemId`), a place's and the places under it (`store`), or the whole store's.
 */
function Events({ itemId, store }: { itemId?: string; store?: string | null }) {
  const list = usePagedList<StoreEvent>(storeLogAddress({ itemId, store }));
  const prefs = useListPrefs("store-log", "", { sorts: NO_SORTS });
  if (list.error && !list.items?.length) return <p role="alert" className="notice text-destructive">{list.error}</p>;
  if (!list.items) return <RowsSkeleton rows={3} label="Hämtar uttag och händelser…" />;
  if (!list.items.length) return <p className="text-sm text-muted-foreground">Inga uttag eller händelser än.</p>;
  const change = (row: StoreEvent) => `${row.change > 0 ? "+" : ""}${quantityText(row.change)} → ${quantityText(row.balanceAfter)}`;
  // The search row with Rader | Kort is the list card's top and "Visar X av Y" its foot (2026-12-16: it stood outside the card).
  return <>
    <ListFilterBar testId="store-log-filter" label="Visa uttag och händelser" view={{ value: prefs.view, onChange: prefs.setView }} />
    {prefs.view === "cards" ? <ListCardGrid testId="store-log-view" busy={list.busy}>{list.items.map((row) => <ListCard key={row.id} testId="store-log-row"
      icon={<AreaIcon area="maintenance" icon={History} />} title={`${STORE_TRANSACTION_LABELS[row.kind]} · ${row.itemName}`} subtitle={when(row.at)}
      facts={[
        { icon: ArrowRightLeft, label: "Ändring", value: change(row) },
        row.locationName ? { icon: MapPin, label: "Plats", value: row.locationName } : null,
        row.workOrder ? { icon: ClipboardList, label: "Arbetsorder", value: row.workOrder.title } : null,
        row.byName ? { icon: UserRound, label: "Av", value: row.byName } : null,
        row.note ? { icon: Pencil, label: "Anteckning", value: row.note } : null,
      ]} />)}</ListCardGrid>
    : <ul className={LIST_FRAME} aria-busy={list.busy} data-testid="store-log-view" data-list-table="">{list.items.map((row) => <li key={row.id} className="grid gap-1 px-4 py-2 @xl:grid-cols-[7.5rem_minmax(0,1fr)_6rem] @xl:items-center" data-testid="store-log-row">
      <span className="text-xs tabular-nums text-muted-foreground">{when(row.at)}</span>
      <span className="min-w-0"><span className="font-medium">{STORE_TRANSACTION_LABELS[row.kind]}</span> · {row.itemName}
        <span className="block truncate text-xs text-muted-foreground">{[row.locationName, row.workOrder?.title, row.byName, row.note].filter(Boolean).join(" · ")}</span></span>
      <span className="tabular-nums @xl:text-right">{change(row)}</span>
    </li>)}</ul>}
    <ShowMore always shown={list.items.length} total={list.total} hasMore={list.hasMore} busy={list.moreBusy} onMore={() => void list.more()} testId="store-log-more" noun="händelser" />
  </>;
}

function CostOrders({ figures, orders, prices }: { figures: StoreFigures; orders: StoreCostOrder[]; prices: boolean }) {
  const [query, setQuery] = useEntryState("store.cost.q", "");
  const shown = orders.filter((order) => listSearchMatches(query, [order.title]));
  if (!prices) return <p className="text-sm text-muted-foreground" data-testid="store-cost">Belopp visas bara med rätt att se priser.</p>;
  return <div className="@container space-y-3" data-testid="store-cost">
    <dl className="grid grid-cols-2 gap-3 text-sm">
      <FigureBox label="Uttag senaste 90 dagar" value={kronor(figures.withdrawalCost90)} testId="store-cost-90" />
      <FigureBox label="Uttag totalt" value={kronor(figures.withdrawalCostTotal)} testId="store-cost-total" />
    </dl>
    {orders.length ? <ListFilterBar testId="store-cost-filter" label="Sök bland arbetsordrarna"
      search={{ label: "Sök arbetsorder", placeholder: "Sök arbetsorder", value: query, onChange: setQuery, testId: "store-cost-search" }} /> : null}
    {!orders.length ? <p className="text-sm text-muted-foreground">Inga uttag till arbetsordrar än.</p>
      : !shown.length ? <p className="text-sm text-muted-foreground">Inget matchar sökningen.</p>
      : <ul className={LIST_FRAME} data-testid="store-cost-orders" data-list-table="">{shown.map((order) => <li key={order.id} className="grid gap-1 px-4 py-2 @xl:grid-cols-[minmax(0,1fr)_8rem] @xl:items-center">
      <Link className="min-w-0 truncate font-medium underline-offset-2 hover:underline" href={taskHref(order.id)}>{order.title}</Link>
      <span className="tabular-nums text-xs text-muted-foreground @xl:text-right">{kronor(order.value)}</span>
    </li>)}</ul>}
    {orders.length ? <ShowMore always shown={shown.length} total={orders.length} hasMore={false} noun="arbetsordrar" testId="store-cost-more" /> : null}
    <p className="text-xs text-muted-foreground">Priset när delen togs ut. Det fylls i av sig självt.</p>
  </div>;
}

/** The chosen store or place (or the whole store): the tabs. The articles come from the page, where the filter row lives. */
export function StorePlacePane({ id, name, row, level, native, tab: pressed, onTab, articles, onOpenArticle, actions, busy, slow, personId }: {
  id: string | null; name: string; row: StoreLocationRow | null; level: number; native: boolean; tab: StoreTab; onTab: (next: StoreTab) => void; articles: ReactNode; onOpenArticle: (id: string) => void;
  /** Whose choice of Förhandsvisning beside Artiklar and Saldo per plats this is (PROV, 2026-12-20). */ personId: string;
  /** The page's top row beside the sub-menu: what one does with the chosen place, and Ny artikel. */ actions?: ReactNode;
  /** What was chosen next is on its way: nothing here can be pressed, and a small sign when it takes a while. */ busy: boolean; slow: ReactNode;
}) {
  const read = useViewRead<StorePlaceCard>(storePlaceRead(id));
  const card = read.data ?? null, error = card ? "" : read.error;
  // The tab pressed is marked at once; what the tab before shows stays until the new one has come.
  const heldTab = useHeldView({ key: `${id ?? "all"} ${pressed}`, group: id ?? "all", value: pressed, reads: tabReads(pressed, { store: id }), hold: !native });
  const tab = heldTab.value as StoreTab;
  const facts = <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground" data-testid="store-place-facts">
    {row ? <span>{storeLevelName(level, row.kind)}</span> : null}
    {row && !row.isActive ? <Badge variant="outline" className={indicatorBadge("neutral")}>Pausad</Badge> : null}
    {row && row.parentId ? <span>{row.name}</span> : null}
    {row?.seriesStart ? <span data-testid="store-series">Nummerserie från {row.seriesStart}{row.nextNumber ? ` · nästa ${row.nextNumber}` : ""}</span> : null}
  </div>;
  const body = error ? <p role="alert" className="notice text-destructive">{error}</p>
    : tab === "Artiklar" ? <div data-testid="store-articles">{articles}<p className="mt-3 text-xs text-muted-foreground">Delar tar du ut på arbetsordern. Med Beställ skapar du ett vanligt inköp.</p></div>
    : !card ? <RowsSkeleton rows={3} label="Hämtar förrådet…" />
    : tab === "Översikt" ? <div className="space-y-4">
      <Figures figures={card.figures} prices={card.pricesVisible} valueTruncated={card.valueTruncated} />
      <p className="text-xs text-muted-foreground">{id ? "Platsen och allt under den." : "Hela förrådet."}</p>
    </div>
    : tab === "Saldo per plats" ? <BalanceRows card={card} store={id} onOpenArticle={onOpenArticle} />
    : tab === "Uttag och händelser" ? <div className="@container"><Events store={id} /></div>
    : <CostOrders figures={card.figures} orders={card.costOrders} prices={card.pricesVisible} />;
  if (native) return <div className="space-y-2" data-testid="store-place">
    {row ? <div className="px-1">{facts}</div> : null}
    <Tabs tabs={STORE_PLACE_TABS} tab={pressed} onTab={onTab} native label="Förrådets flik" of={{ store: id }} busy={busy} />
    <div className="native-group min-h-40 p-4" data-testid="store-place-content">{body}</div>
  </div>;
  // Förhandsvisning (PROV, 2026-12-20; beslut 2026-12-13): beside Artiklar and Saldo per plats a press on an article shows it in
  // the pane – its balance per place, what it is a spare part to – and Öppna its own card as before. The other tabs have no pane
  // (`listAway`): Uttag och händelser are log rows with nothing more to show, Kostnad leads to work orders, Översikt is figures.
  const listed = tab === "Artiklar" || tab === "Saldo per plats";
  return <ListSplit list="store_articles" listAway={!listed} personId={personId} pane={(open) => <StoreArticlePreview open={open} onOpen={onOpenArticle} />}><div data-testid="store-place">
    <PageHeader title={<><span className="min-w-0 truncate" data-testid="store-node-name">{name}</span>{slow}</>} actions={actions} />
    <Tabs tabs={STORE_PLACE_TABS} tab={pressed} onTab={onTab} native={false} label="Förrådets flikar" of={{ store: id }} busy={busy} />
    {row ? facts : null}
    <div className="relative min-h-60" role="tabpanel" id="store-panel" aria-labelledby={`store-tab-${pressed}`} inert={busy || heldTab.waiting} data-testid="store-place-content">{body}<HeldSign corner slow={heldTab.slow} what={pressed} /></div>
  </div></ListSplit>;
}

/** An article's address in Förrådet (its own card, `&article=`), with the chosen place kept so the tree stays where it was. */
export const storeArticleHref = (itemId: string, store: string | null) =>
  `/?view=maintenance&tab=store${store ? `&store=${encodeURIComponent(store)}` : ""}&article=${encodeURIComponent(itemId)}`;

/**
 * A row of Förrådets lists that opens an article: its own card, as before, or – with Förhandsvisning on (PROV, 2026-12-20) – a
 * link the list shows beside it (components/list-split.tsx), marked while it is shown.
 */
export function StoreArticleRow({ href, onOpen, testId, openTestId, className, children, mark }: { href: string; onOpen: () => void; testId: string; openTestId?: string; className: string; children: ReactNode; /** The row's box (Markera flera, 0.99.27), before what opens the article. */ mark?: ReactNode }) {
  const previewing = useListPreviewOn();
  const split = useListSplit();
  return <li className={mark ? "grid grid-cols-[2.75rem_minmax(0,1fr)] [&>*:last-child]:pl-1" : undefined} data-testid={testId} data-work-key={previewing ? href : undefined} data-open-beside={(previewing && split.openHref === href) || undefined}>
    {mark}
    {previewing ? <Link href={href} className={className} data-testid={openTestId}>{children}</Link>
      : <button type="button" className={className} onClick={onOpen} data-testid={openTestId}>{children}</button>}
  </li>;
}

/**
 * The pane beside Artiklar and Saldo per plats (ListPreviewPane): the article's number and marks, its total and lowest balance, where it
 * lives, how it is ordered, the balance per place and what it is a spare part to – the article card's own answer. Inleverans, Inventera,
 * Redigera and Beställ are on the card, one press away (Öppna).
 */
function StoreArticlePreview({ open, onOpen }: { open: ListSplitPane; onOpen: (id: string) => void }) {
  const id = new URL(open.href, "http://local").searchParams.get("article") ?? "";
  const read = useViewRead<StoreArticleCard>(id ? storeArticleRead(id) : null);
  const card = read.data ?? null, error = card ? "" : read.error;
  const item = card?.item ?? null;
  const unit = (value: number) => `${quantityText(value)} ${item?.unit ?? ""}`.trim();
  const orderAs = item ? [item.supplierName, item.articleNo].filter(Boolean).join(" ") : "";
  return <ListPreviewPane kind="Artikel" title={item?.name ?? "Artikel"} href={open.href} onOpen={() => onOpen(id)} focusKey={open.focusKey} onClose={open.onClose}
    error={error || undefined} loading={card ? undefined : "Hämtar artikeln…"} testId="store-article-pane"
    badges={item ? <>
      <Badge variant="outline" className={indicatorBadge(item.ownNumber === null ? "neutral" : "info")}>{item.ownNumber === null ? "Inget eget nummer" : `Nr ${item.ownNumber}`}</Badge>
      {item.total <= 0 ? <Badge variant="outline" className={indicatorBadge("danger")}>Slut</Badge> : item.low ? <Badge variant="outline" className={indicatorBadge("warning")}>Lågt</Badge> : null}
      {item.fromRegister ? null : <span className="text-xs text-muted-foreground">Egen artikel</span>}
    </> : undefined}
    facts={card && item ? [
      { label: "Totalt saldo", value: unit(item.total) },
      { label: "Lägsta saldo", value: item.minQuantity !== null ? unit(item.minQuantity) : "–" },
      { label: "Förråd", value: item.homeStoreName || "–" },
      { label: "Hylla", value: item.shelfText || "–" },
      { label: "Beställs som", value: orderAs || "–" },
      { label: "Uttag senaste 90 dagar", value: String(Math.max(0, card.figures.withdrawals90)) },
      card.pricesVisible ? { label: "Lagervärde", value: kronor(card.figures.value) } : null,
    ] : undefined}>
    {card && item ? <>
      <PreviewRows title="Saldo per plats" testId="store-article-pane-balances" rows={card.balances.map((row) => ({ id: row.locationId, name: row.locationName, note: row.isActive ? undefined : "Pausad", value: unit(row.quantity) }))}
        foot={[{ label: "Totalt", value: unit(item.total) }]} />
      {card.balances.length ? null : <p className="text-sm text-muted-foreground">Inget saldo än. Lägg in det med Inleverans på artikeln.</p>}
      <PreviewRows title="Reservdel till" testId="store-article-pane-parts" rows={card.parts.map((part) => ({ id: part.id, name: part.name, href: `/?view=maintenance&part=${encodeURIComponent(part.id)}`,
        note: [partLevelName(part.level), part.path].filter(Boolean).join(" · "), value: `${unit(part.quantity)} per byte` }))} />
    </> : null}
  </ListPreviewPane>;
}

function BalanceRows({ card, store, onOpenArticle }: { card: StorePlaceCard; /** The place shown, kept in an article's address. */ store: string | null; onOpenArticle: (id: string) => void }) {
  const [query, setQuery] = useEntryState("store.balances.q", "");
  const prefs = useListPrefs("store-balances", "", { sorts: NO_SORTS });
  if (!card.balances.length) return <p className="text-sm text-muted-foreground">Inget saldo här än.</p>;
  const shown = card.balances.filter((row) => listSearchMatches(query, [row.itemName, row.ownNumber ? String(row.ownNumber) : "", row.locationName]));
  return <>
    <ListFilterBar testId="store-balances-filter" label="Sök i saldot" view={{ value: prefs.view, onChange: prefs.setView }}
      search={{ label: "Sök i saldot", placeholder: "Sök artikel, nummer eller plats", value: query, onChange: setQuery, testId: "store-balances-search" }} />
    {shown.length && prefs.view === "cards" ? <ListCardGrid testId="store-balances">{shown.map((row) => <ListPreviewOn key={`${row.itemId}-${row.locationId}`}>{(previewing) => <ListCard testId="store-balance-row"
      {...previewing ? { href: storeArticleHref(row.itemId, store) } : { onOpen: () => onOpenArticle(row.itemId) }}
      icon={<AreaIcon area="maintenance" icon={Boxes} />} title={row.itemName} subtitle={row.ownNumber ? `Nr ${row.ownNumber}` : "Inget eget nummer"}
      facts={[{ icon: MapPin, label: "Plats", value: row.locationName }, { icon: Boxes, label: "Saldo", value: `${quantityText(row.quantity)} ${row.unit}` }]} />}</ListPreviewOn>)}</ListCardGrid>
    : shown.length ? <ul className={LIST_FRAME} data-testid="store-balances" data-list-table="">{shown.map((row) => <StoreArticleRow key={`${row.itemId}-${row.locationId}`} testId="store-balance-row"
      href={storeArticleHref(row.itemId, store)} onOpen={() => onOpenArticle(row.itemId)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-2 text-left hover:bg-muted">
      <span className="min-w-0"><span className="block truncate font-medium">{row.itemName}</span><span className="block truncate text-xs text-muted-foreground">{[row.ownNumber ? `Nr ${row.ownNumber}` : "", row.locationName].filter(Boolean).join(" · ")}</span></span>
      <span className="tabular-nums">{quantityText(row.quantity)} {row.unit}</span>
    </StoreArticleRow>)}</ul> : <p className="text-sm text-muted-foreground">Inget matchar sökningen.</p>}
    <ShowMore always shown={shown.length} total={card.balances.length} hasMore={false} noun="rader" testId="store-balances-more" />
  </>;
}

/** The article's own card. Inleverans and Inventera are here; a withdrawal is made on the work order. */
export function StoreArticlePane({ id, locations, native, onBack, onChanged, onGone, busy, slow }: { /** As StorePlacePane's. */ busy: boolean; slow: ReactNode; id: string; locations: StoreLocationRow[]; native: boolean; onBack: () => void; onChanged: () => Promise<void>; onGone: () => void }) {
  const router = useRouter();
  // Företagets moduler (0.39.0): the store orders through a purchase, so Beställ follows Inköp och artiklar.
  const purchasingOn = useModuleOn("purchasing");
  const read = useViewRead<StoreArticleCard>(storeArticleRead(id));
  const card = read.data ?? null, error = card ? "" : read.error;
  const [pressed, setTab] = useState<ArticleTab>("Översikt");
  const heldTab = useHeldView({ key: `${id} ${pressed}`, group: id, value: pressed, reads: tabReads(pressed, { itemId: id }), hold: !native });
  const tab = heldTab.value as ArticleTab;
  const [move, setMove] = useState<"receive" | "count" | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirm, confirmElement] = useConfirm();
  // Everything that shows the balance reads again, Uttag och händelser too (it keeps its own pages, Visa fler).
  const changed = async () => { refreshMaintenance(); await Promise.all([read.reload(), onChanged()]); };
  if (error) return <div><PageHeader title="Artikeln" /><p role="alert" className="notice text-destructive">{error}</p><Button type="button" variant="outline" className="mt-3" onClick={onBack}><ArrowLeft />Tillbaka</Button></div>;
  if (!card) return <div><PageHeader title="Hämtar artikeln…" /><RowsSkeleton rows={4} label="Hämtar artikeln…" /></div>;
  const { item } = card;
  const active = locations.filter((row) => row.isActive);
  const order = async () => {
    try {
      const made = await maintenancePost<{ id: string; label: string }>({ action: "order", id: item.id });
      announce(`Inköp ${made.label} skapades med ${item.name}.`, false, [{ label: "Öppna", run: () => router.push(`/?view=purchase&purchaseId=${encodeURIComponent(made.id)}`) }]);
    } catch (cause) { announce((cause as Error).message, true); }
  };
  const assign = async () => {
    try { const made = await maintenancePost<{ ownNumber: number }>({ action: "assign_store_number", id: item.id, storeId: item.homeStoreId }); announce(`Artikeln fick nummer ${made.ownNumber}.`); await changed(); }
    catch (cause) { announce((cause as Error).message, true); }
  };
  const remove = async () => {
    // Ta bort säger det före (2026-12-01): an article with a log says so at once, without a question that fails afterwards.
    try {
      const removal = await removalOf("store_item", item.id);
      if (removal) { announce(removal.text, true); return; }
      if (!(await confirm({ title: `Ta bort ${item.name}?`, message: "Artikeln tas bort ur förrådet. Det går inte att ångra.", confirmLabel: "Ta bort", tone: "danger" }))) return;
      await maintenancePost({ action: "delete_store_item", id: item.id }); announce(`${item.name} togs bort.`); onGone();
    } catch (cause) { announce((cause as Error).message, true); }
  };
  const orderAs = [item.supplierName, item.articleNo].filter(Boolean).join(" ");
  const noPlace = active.length ? null : "Lägg till ett förråd först.";
  const actions = <div className="flex flex-wrap items-center gap-1.5" data-testid="store-article-actions">
    {native ? null : <Button type="button" size="sm" variant="outline" onClick={onBack} data-testid="store-article-back"><ArrowLeft />Tillbaka</Button>}
    {card.canEdit ? <>
      <Button type="button" size="sm" variant="outline" disabledReason={noPlace} onClick={() => setMove("receive")} data-testid="store-receive"><PackagePlus />Inleverans</Button>
      <Button type="button" size="sm" variant="outline" disabledReason={noPlace} onClick={() => setMove("count")} data-testid="store-count"><ClipboardCheck />Inventera</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(true)} data-testid="store-item-edit"><Pencil />Redigera</Button>
      {item.ownNumber === null ? <Button type="button" size="sm" variant="ghost" onClick={() => void assign()} data-testid="store-assign-number"><Hash />Ge eget nummer</Button> : null}
    </> : null}
    {item.low && card.canOrder && purchasingOn ? <Button type="button" size="sm" onClick={() => void order()} data-testid="store-order"><Boxes />Beställ</Button> : null}
    {card.canEdit ? <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => void remove()} data-testid="store-item-delete"><Trash2 />Ta bort</Button> : null}
  </div>;
  const facts = <div className="space-y-1 text-xs text-muted-foreground" data-testid="store-article-facts">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Badge variant="outline" className={indicatorBadge(item.ownNumber === null ? "neutral" : "info")} data-testid="store-article-number">{item.ownNumber === null ? "Inget eget nummer" : `Nr ${item.ownNumber}`}</Badge>
      {item.total <= 0 ? <Badge variant="outline" className={indicatorBadge("danger")}>Slut</Badge> : item.low ? <Badge variant="outline" className={indicatorBadge("warning")}>Lågt</Badge> : null}
      {item.homeStoreName ? <span>{item.homeStoreName}</span> : null}
      {item.shelfText ? <span data-testid="store-article-shelf">Hylla {item.shelfText}</span> : null}
      {item.fromRegister ? null : <span>Egen artikel</span>}
    </div>
    <p data-testid="store-order-as">Beställs som: {orderAs || "–"}</p>
  </div>;
  const body = tab === "Översikt" ? <div className="@container space-y-4">
    <Figures figures={card.figures} prices={card.pricesVisible} first={{ label: "Totalt saldo", value: `${quantityText(item.total)} ${item.unit}`, hint: item.minQuantity !== null ? `Lägsta ${quantityText(item.minQuantity)}` : undefined, testId: "store-article-total" }} />
    {card.parts.length ? <div>
      <h3 className="mb-1 text-xs font-medium text-muted-foreground">Reservdel till</h3>
      <ul className="-mx-4 divide-y border-y text-sm" data-testid="store-article-parts">{card.parts.map((part) => <li key={part.id} className="px-4 py-2">
        <Link className="block truncate font-medium underline-offset-2 hover:underline" href={`/?view=maintenance&part=${encodeURIComponent(part.id)}`}>{part.name}</Link>
        <span className="block truncate text-xs text-muted-foreground">{[partLevelName(part.level), part.path, `${quantityText(part.quantity)} ${item.unit} per byte`].filter(Boolean).join(" · ")}</span>
      </li>)}</ul>
    </div> : null}
  </div>
    : tab === "Saldo per plats" ? <div data-testid="store-article-balances">
      {card.balances.length ? <ul className="-mx-4 divide-y border-y text-sm">{card.balances.map((row) => <li key={row.locationId} className="flex items-center justify-between gap-2 px-4 py-2" data-testid="store-article-balance">
        <span className="min-w-0 truncate">{row.locationName}{row.isActive ? "" : " · Pausad"}</span><span className="tabular-nums">{quantityText(row.quantity)} {item.unit}</span>
      </li>)}
        <li className="flex items-center justify-between gap-2 px-4 py-2 font-semibold"><span>Totalt</span><span className="tabular-nums" data-testid="store-article-balance-total">{quantityText(item.total)} {item.unit}</span></li>
      </ul> : <p className="text-sm text-muted-foreground">Inget saldo än. Lägg in det med Inleverans.</p>}
    </div>
    : tab === "Uttag och händelser" ? <div className="@container"><Events itemId={item.id} /></div>
    : <CostOrders figures={card.figures} orders={card.costOrders} prices={card.pricesVisible} />;
  const dialogs = <>
    {move ? <MoveDialog kind={move} item={item} balances={card.balances} locations={active} onClose={() => setMove(null)} onSaved={async () => { setMove(null); await changed(); }} /> : null}
    {editing ? <EditItemDialog item={item} pricesVisible={card.pricesVisible} onClose={() => setEditing(false)} onSaved={async () => { setEditing(false); await changed(); }} /> : null}
    {confirmElement}
  </>;
  if (native) return <div className="space-y-2" data-testid="store-article">
    <PageHeader title={item.name} />
    <div className="space-y-2 px-1">{facts}{actions}</div>
    <Tabs tabs={ARTICLE_TABS} tab={pressed} onTab={setTab} native label="Artikelns flik" of={{ itemId: id }} busy={busy} />
    <div className="native-group min-h-40 p-4">{body}</div>
    {dialogs}
  </div>;
  return <>
    <div data-testid="store-article">
      <PageHeader title={<><span className="min-w-0 truncate">{item.name}</span>{slow}</>} actions={<div className="contents" inert={busy}>{actions}</div>} />
      <Tabs tabs={ARTICLE_TABS} tab={pressed} onTab={setTab} native={false} label="Artikelns flikar" of={{ itemId: id }} busy={busy} />
      <div className="mb-4">{facts}</div>
      <div className="relative min-h-60" role="tabpanel" id="store-panel" aria-labelledby={`store-tab-${pressed}`} inert={busy || heldTab.waiting}>{body}<HeldSign corner slow={heldTab.slow} what={pressed} /></div>
    </div>
    {dialogs}
  </>;
}
