"use client";

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { usePagedList } from "@/features/kfid/use-paged-list";
import { useSearchParams } from "next/navigation";
import { Boxes, ChevronsDownUp, ChevronsUpDown, Layers, Pencil, Plus, Trash2, Truck, Warehouse, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AreaIcon } from "@/components/area-icon";
import { IconActionBar } from "@/components/icon-action-bar";
import { SubMenu } from "@/components/sub-menu";
import { PageBackButton, PageHeader } from "@/components/page-shell";
import { ListCard, ListCardGrid, ListFilterBar, ListSearch, StatusGrid, useListPrefs } from "@/components/list-filter-bar";
import { useEntryState } from "@/components/history-nav";
import { useAddressEntryState } from "@/components/use-address-filter";
import { listSortOptions } from "@/lib/list-filter";
import { STORE_FILTER_LABEL, STORE_FILTERS, STORE_SORTS, type StoreFilter } from "@/lib/maintenance/store-list";
import { allowedFilter } from "@/lib/url-filters";
import { ListGroup, ListRow, NativeActions } from "@/components/native/list";
import { useNativeTopBar } from "@/components/native/top-bar";
import { Empty, RowsSkeleton, ShowMore } from "@/features/kfid/ui";
import { useConfirm } from "@/features/kfid/confirm";
import { withoutRows } from "@/features/kfid/use-workspace-data";
import { listMarksHead, MarkBox, MarkedButton, markFirst } from "@/components/list-marks";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { placeParentIds, PlaceTreeView, type PlaceTreeDrag } from "@/features/workflow/place-tree";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { announce } from "@/lib/workflow/toast";
import { partDepth, quantityText, storeLevelName, storeLocationProblem } from "@/lib/maintenance/model";
import { pauseRemovalStep } from "@/lib/maintenance/removal";
import { maintenancePost, removalOf, type Store, type StoreItemRow, type StoreLocationRow } from "./maintenance-api";
import { MaintenanceHeader, MaintenanceViewTabs, NEW_BUTTON_WIDTH } from "./maintenance-header";
import { StoreArticlePane, StoreArticleRow, storeArticleHref, StorePlacePane, STORE_TAB_ARTICLES, type StoreTab } from "./store-cards";
import { ListPreviewOn } from "@/components/list-preview";
import { AddItemDialog, LocationDialog } from "./store-dialogs";
import { refreshMaintenance, storeListAddress, storeReads } from "./maintenance-reads";
import { HeldSign } from "./held-sign";
import { useHeldView, useReadIntent } from "@/features/kfid/use-held-view";
import { useSetQuery } from "./use-set-query";

/**
 * Förrådet (2026-10-30 och 2026-10-31; samma uppbyggnad som Anläggning 2026-12-12): undermenyn med vyerna, sök, saldofiltret och
 * förvaringsträdet (Förråd › Skåp › Hylla
 * › Hyllplats, så djupt man vill) till vänster; till höger toppraden med det valda och dess knappar, sedan flikarna direkt under. Sortering och
 * Rader | Kort står över artiklarna (lib/maintenance/store-list.ts). Ny artikel är toppradens knapp; på telefonens
 * nivå 1 står den till höger i toppfältet, som Ny offert. Uttag görs på arbetsordern (en dels Reservdelar eller underhållsposten). Servern
 * kontrollerar rättigheten Underhåll för varje anrop.
 */
const STORE_SORT_OPTIONS = listSortOptions(STORE_SORTS);
const asTreeItem = (row: StoreLocationRow) => ({ ...row, name: row.label, customerId: "", address: "", postalCode: "", city: "", description: "" });
type TreeItem = ReturnType<typeof asTreeItem>;
const ALL_STORES = asTreeItem({ id: "all", parentId: null, name: "Alla förråd", label: "Alla förråd", kind: "STORE", isActive: true, seriesStart: null, nextNumber: null });
const EMPTY_SET: ReadonlySet<string> = new Set();

export function StoreView({ leaving, personId = "" }: { /** Anläggning has been chosen and is on its way: nothing is changed here meanwhile. */ leaving: boolean;
  /** Whose choice of Förhandsvisning beside the store's lists this is (PROV, 2026-12-20). */ personId?: string }) {
  const native = useNativeMode();
  const search = useSearchParams();
  const setQuery = useSetQuery();
  // "all" names Alla förråd as the chosen screen where the sub-menu and the page are not side by side.
  const storeInAddress = search.get("store");
  const askedStore = storeInAddress === "all" ? null : storeInAddress;
  const askedArticle = search.get("article");
  const [q, setQ] = useEntryState("store.q", "");
  const [filter, setFilter] = useAddressEntryState<StoreFilter>("store.filter", "filter", (raw) => allowedFilter(raw, STORE_FILTERS), "all");
  const prefs = useListPrefs("store", "", { sorts: STORE_SORTS });
  const [tab, setTab] = useState<StoreTab>(() => q || filter !== "all" ? STORE_TAB_ARTICLES : "Översikt");
  const [location, setLocation] = useState<{ mode: "store" | "child" | "edit" } | null>(null);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<ReadonlySet<string> | null>(null);
  const [confirm, confirmElement] = useConfirm();
  const draggedRow = useRef<TreeItem | null>(null);
  // Beside the sub-menu the page is a pane of its own; narrower, the column is the first screen and the chosen thing the second.
  const paneRef = useRef<HTMLDivElement | null>(null);
  const setPane = useCallback((element: HTMLDivElement | null) => { paneRef.current = element; }, []);
  const beside = () => !paneRef.current || getComputedStyle(paneRef.current).overflowY === "auto";
  // Visa fler (2026-12-05): the articles at the chosen place, the chip, the search and the sort are chosen on the server, a page
  // at a time with the chips' counts (lib/maintenance/store-server.ts getStore); the tree of places comes with the first page.
  // What is drawn (2026-12-14): the shelf or article one looks at stays, with its name and its buttons, until the next one has
  // come (features/kfid/use-held-view.ts). On a phone the way back is at once; only an article's screen waits for its content.
  const listAddress = (store: string | null) => storeListAddress({ filter, sort: prefs.sort, store, q });
  const keyOf = (store: string | null, article: string | null) => JSON.stringify([store, article]);
  const readsOf = (key: string) => {
    const [store, article] = JSON.parse(key) as [string | null, string | null];
    return storeReads({ list: listAddress(store), store, article, log: !article && tab === "Uttag och händelser" });
  };
  const askedKey = keyOf(askedStore, askedArticle);
  const held = useHeldView({ key: askedKey, reads: readsOf(askedKey), hold: !native || Boolean(askedArticle) });
  const intent = useReadIntent(readsOf);
  const busy = held.waiting || leaving;
  const [storeParam, articleParam] = JSON.parse(held.shown) as [string | null, string | null];
  const list = usePagedList<StoreItemRow, Store>(listAddress(storeParam), { delayMs: q ? 250 : 0 });
  const store = list.data ?? null;
  const error = list.error;
  const load = list.reload;
  // Everything that shows a balance or a place reads again, and shows what it has meanwhile.
  const reload = useCallback(async () => { refreshMaintenance(); await load(); }, [load]);
  useNativeTopBar(native ? { title: "Underhåll", add: store?.canEdit ? { label: "Ny artikel", onClick: () => setAdding(true), testId: "native-store-new" } : null } : null);
  const locations = useMemo(() => store?.locations ?? [], [store]);
  const items = useMemo(() => locations.map(asTreeItem), [locations]);
  const chosen = storeParam && locations.some((row) => row.id === storeParam) ? storeParam : null;
  const chosenRow = locations.find((row) => row.id === chosen) ?? null;
  const shaped = useMemo(() => locations.map((row) => ({ id: row.id, parentId: row.parentId, name: row.name })), [locations]);
  const depth = chosen ? partDepth(shaped, chosen) : -1;
  const listed = { items: list.items ?? [], counts: store?.counts ?? { all: 0, low: 0, out: 0 } };
  const parents = useMemo(() => placeParentIds(items), [items]);
  const treeOpen: ReadonlySet<string> = open ?? new Set(parents);
  const toggle = (id: string) => setOpen((current) => { const next = new Set(current ?? parents); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const canEdit = Boolean(store?.canEdit);
  const marking = useListMarks({ items: list.items ?? [], idOf: (item) => item.id, nameOf: (item) => item.name, can: () => canEdit && !native });
  const noEdit = canEdit ? null : "Du får inte ändra i Underhåll.";
  // A search or a chip is about the articles: the card shows them.
  const toArticles = () => { setTab(STORE_TAB_ARTICLES); if (askedArticle) setQuery({ article: null }); };
  const searchTo = (next: string) => { setQ(next); toArticles(); };
  const chipTo = (next: StoreFilter) => { setFilter(next); toArticles(); };
  const openArticle = (id: string) => setQuery({ article: id, tab: "store" }, native);
  const selectPlace = (id: string) => setQuery({ store: id === "all" && (native || beside()) ? null : id, article: null, tab: "store" }, !native && !beside());
  const remove = async () => {
    if (!chosenRow) return;
    // Ta bort säger det före (2026-12-01): places under it or a balance give the reason at once; a log offers Pausa in the question.
    try {
      const row = chosenRow;
      const step = pauseRemovalStep({ name: row.label, isActive: row.isActive }, await removalOf("location", row.id), "Förrådsplatsen tas bort. Det går inte att ångra.");
      if (step.act === "blocked") { announce(step.reason, true); return; }
      if (step.act === "keep") {
        if (!(await confirm({ title: step.title, message: step.message, confirmLabel: step.confirmLabel, tone: "default" }))) return;
        await maintenancePost({ action: "update_location", id: row.id, location: { name: row.label, kind: row.kind, isActive: false, parentId: row.parentId } });
        announce(`${row.label} är pausad.`);
      } else {
        if (!(await confirm({ title: step.title, message: step.message, confirmLabel: "Ta bort", tone: "danger" }))) return;
        await maintenancePost({ action: "delete_location", id: row.id });
        announce("Förrådsplatsen togs bort.");
        // The place above is read when it is shown; what is gone is not asked for again.
        setQuery({ store: row.parentId, article: null });
        return;
      }
      await reload();
    } catch (cause) { announce((cause as Error).message, true); }
  };
  const rootClass = native ? "space-y-2" : "space-y-5";
  const articleScreen = native && Boolean(articleParam);
  const newArticle = <Button type="button" className={NEW_BUTTON_WIDTH} data-testid="store-item-new" onClick={() => setAdding(true)}
    disabledReason={!store ? "Hämtar förrådet…" : noEdit}><Plus />Ny artikel</Button>;
  const chips = { label: "Saldo", chips: STORE_FILTERS.map((value) => ({ value, label: STORE_FILTER_LABEL[value], count: store ? listed.counts[value] : null })), value: filter, onChange: chipTo, testId: "store-filter" };
  const searchBox = { label: "Sök i förrådet", placeholder: "Sök benämning, nummer eller hylla", value: q, onChange: searchTo, testId: "store-search" };
  const top = articleScreen ? null : <>
    <MaintenanceHeader view="store" action={newArticle} />
    {/* Level 1 on a phone keeps its own rows (no sort or Rader | Kort); the search and the chips (a select there) stay. */}
    <ListFilterBar testId="store" chips={chips} search={searchBox} />
  </>;
  const folds = [
    // One button that turns (2026-12-15: "gör en toggelknapp"): with a branch closed it opens them all, else it folds them all.
    parents.some((id) => !treeOpen.has(id))
      ? { key: "open-all", label: "Fäll ut alla", icon: ChevronsUpDown, iconOnly: true, disabledReason: parents.every((id) => treeOpen.has(id)) ? "Allt i förvaringen är redan utfällt." : null, onClick: () => setOpen(new Set(parents)) }
      : { key: "fold-all", label: "Fäll ihop alla", icon: ChevronsDownUp, iconOnly: true, disabledReason: parents.some((id) => treeOpen.has(id)) ? null : "Allt i förvaringen är redan hopfällt.", onClick: () => setOpen(new Set()) },
  ];
  // The sub-menu's tools stand still over the tree, in Anläggning's order: the views, the search and the tree's fold buttons, the filter.
  const tools = <div className="space-y-2" data-testid="store-tools">
    <MaintenanceViewTabs />
    <div className="flex items-center gap-1"><ListSearch {...searchBox} /><IconActionBar variant="row" label="Fäll trädet" testId="store-tree-folds" groups={[]} end={folds} /></div>
    <StatusGrid {...chips} />
    {/* Alone on a narrow screen: what the search and the filter found is one press away. */}
    <div className="split-panes-narrow"><Button type="button" variant="outline" className="w-full" data-testid="store-show-articles" onClick={() => { setTab(STORE_TAB_ARTICLES); setQuery({ store: "all", article: null }, true); }}>Visa artiklarna{store ? ` (${store.total})` : ""}</Button></div>
  </div>;
  // One column: the tree is the screen one stands on until what was chosen has come.
  const addressed = Boolean(storeInAddress || askedArticle);
  const [lastScreen, setLastScreen] = useState(addressed);
  if (!held.waiting && lastScreen !== addressed) setLastScreen(addressed);
  const frame = (tree: ReactNode, rail: ReactNode, pane: ReactNode) => <div data-testid="maintenance-store"><SubMenu title="Underhåll" name="trädet" label="Förvaring" foldKey="maintenance.tree"
    chosen={addressed && !(held.waiting && !lastScreen)} testId="store-explorer" contentRef={setPane} tools={tools} list={tree} rail={rail}
    ids={{ nav: "store-sub-menu", title: "maintenance-title", fold: "side-tree-fold", unfold: "side-tree-unfold", rail: "side-tree-rail" }}>
    <div className="split-panes-narrow mb-4"><PageBackButton href="/?view=maintenance&tab=store" label="Förråd" testId="maintenance-back" /></div>
    {pane}
  </SubMenu></div>;
  if (error && !store) return native ? <div className={rootClass}>{top}<p role="alert" className="notice text-destructive">{error}</p></div>
    : frame(null, null, <><PageHeader title="Alla förråd" actions={newArticle} /><p role="alert" className="notice text-destructive">{error}</p></>);
  if (!store) return native ? <div className={rootClass}>{top}<RowsSkeleton rows={4} label="Hämtar förrådet…" /></div>
    : frame(<RowsSkeleton rows={4} label="Hämtar förrådet…" />, null, <><PageHeader title="Alla förråd" actions={newArticle} /><RowsSkeleton rows={4} label="Hämtar förrådet…" /></>);

  const selectedLine = chosenRow ? chosenRow.name : "Alla förråd";
  const bar = <IconActionBar variant="row" label="Hantera förråd" line={`Vald: ${selectedLine}`} testId="store-actions"
    groups={[
      [
        { key: "new-store", label: "Nytt förråd", icon: Warehouse, testId: "store-location-new", disabledReason: noEdit, onClick: () => setLocation({ mode: "store" }) },
        { key: "new-place", label: "Ny plats", icon: Layers, testId: "store-place-new", disabledReason: noEdit ?? (chosenRow ? null : "Välj ett förråd först."), onClick: () => setLocation({ mode: "child" }) },
      ],
      [
        { key: "edit", label: "Redigera", icon: Pencil, testId: "store-location-edit", disabledReason: noEdit ?? (chosenRow ? null : "Välj ett förråd eller en plats först."), onClick: () => setLocation({ mode: "edit" }) },
        { key: "delete", label: "Ta bort", icon: Trash2, tone: "danger", testId: "store-location-delete", disabledReason: noEdit ?? (chosenRow ? null : "Välj ett förråd eller en plats först."), onClick: () => void remove() },
      ],
    ]} />;
  // Dra och släpp (2026-11-02): the same rule and action as Ligger under in Redigera; on Alla förråd it comes to the top.
  const dropVerdict = (target: TreeItem) => {
    const row = draggedRow.current;
    const parentId = target.id === "all" ? null : target.id;
    if (!row || row.id === target.id || (row.parentId ?? null) === parentId) return { same: true, problem: "" };
    return { same: false, problem: storeLocationProblem(locations, row.id, parentId) };
  };
  const treeDrag: PlaceTreeDrag<TreeItem> | undefined = canEdit && !native ? {
    canDrag: (row) => row.id !== "all",
    start: (row) => { draggedRow.current = row; },
    end: () => { draggedRow.current = null; },
    active: () => draggedRow.current !== null,
    verdict: (target) => { const verdict = dropVerdict(target); return verdict.same ? "same" : verdict.problem ? "refused" : "ok"; },
    drop: (target) => {
      const row = draggedRow.current;
      const verdict = dropVerdict(target);
      draggedRow.current = null;
      if (!row || verdict.same) return;
      if (verdict.problem) { announce(verdict.problem, true); return; }
      // Dra och släpp sparar direkt och ger Ångra (Spara-regeln, 2026-12-02): Ångra puts it back where it lay.
      const moveTo = (parentId: string | null) => maintenancePost({ action: "update_location", id: row.id, location: { name: row.label, kind: row.kind, isActive: row.isActive, parentId } });
      const back = row.parentId ?? null;
      void moveTo(target.id === "all" ? null : target.id)
        .then(async () => {
          announce(`${row.label} är flyttad.`, false, [{ label: "Ångra", run: () => void moveTo(back).then(async () => { announce(`${row.label} ligger där den låg.`); await reload(); }).catch((cause: Error) => announce(cause.message, true)) }]);
          await reload();
        }).catch((cause: Error) => announce(cause.message, true));
    },
  } : undefined;
  const icon = (item: TreeItem): LucideIcon => item.id === "all" ? Boxes : item.kind === "VEHICLE" && !item.parentId ? Truck : item.parentId ? Layers : Warehouse;
  const line = (item: TreeItem, level: number) => {
    if (item.id === "all") { const articles = store.articles ?? 0; return `${articles} ${articles === 1 ? "artikel" : "artiklar"}`; }
    return [storeLevelName(level, item.kind), level === 0 && item.nextNumber ? `Nästa nr ${item.nextNumber}` : ""].filter(Boolean).join(" · ");
  };
  // The pressed row is marked at once, also while what it opens is on its way.
  const treeSelected = askedStore && locations.some((row) => row.id === askedStore) ? askedStore : null;
  const treeSigns = { busy: held.slow && !askedArticle ? treeSelected ?? "all" : null, onIntent: native ? undefined : (item: TreeItem | null) => intent(item ? keyOf(item.id === "all" ? null : item.id, null) : null) };
  const tree = <>
    <PlaceTreeView places={[ALL_STORES]} open={EMPTY_SET} onToggle={() => undefined} selected={treeSelected ?? "all"} {...treeSigns} icon={icon} line={line} label="Alla förråd" testId="store-tree-all" onOpen={(item) => selectPlace(item.id)} drag={treeDrag} />
    {items.length ? <PlaceTreeView places={items} open={treeOpen} onToggle={toggle} selected={treeSelected} {...treeSigns} icon={icon} line={line} label="Förvaring" testId="store-tree" onOpen={(item) => selectPlace(item.id)} drag={treeDrag} />
      : <Empty compact title="Inga förråd än" description="Börja med Nytt förråd. Ett litet företag kan stanna där och skriva hyllan på artikeln." />}
  </>;
  // The folded sub-menu's rail: the same places as icons.
  const railProps = { selected: chosen ?? "all", icon, line, onOpen: (item: TreeItem) => selectPlace(item.id), rail: true } as const;
  const railTree = <div className="w-full" data-testid="side-tree-rail-icons">
    <PlaceTreeView {...railProps} places={[ALL_STORES]} open={EMPTY_SET} onToggle={() => undefined} label="Alla förråd" testId="store-rail-all" />
    {items.length ? <PlaceTreeView {...railProps} places={items} open={treeOpen} onToggle={toggle} label="Förvaring" testId="store-rail" /> : null}
  </div>;
  // Markera flera (0.99.27): Ta bort for the marked articles; one with a log is kept and says so, as on its card.
  const { marked } = marking;
  const removeMarked = () => marking.run({ confirm, noun: ["artikel", "artiklar"], after: (removed) => { list.mutate(withoutRows(removed)); return reload(); },
    question: marked.length === 1 ? { title: `Ta bort ${marked[0].name}?`, message: "Artikeln tas bort ur förrådet. Det går inte att ångra.", confirmLabel: "Ta bort", tone: "danger" }
      : { title: `Ta bort ${marked.length} artiklar?`, message: "Artiklarna tas bort ur förrådet. Det går inte att ångra. En artikel med uttag eller händelser blir kvar.", list: markedNames(marked.map((item) => item.name)), confirmLabel: "Ta bort", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => maintenancePost({ action: "delete_store_item", id })) });
  const marksHead = (cards: boolean) => listMarksHead({ marks: marking.marks, testId: "store", cards, actions: <MarkedButton danger reason={marked.length ? null : markFirst("artiklar")} busy={marking.busy} onClick={() => void removeMarked()} testId="store-remove-marked">Ta bort</MarkedButton> });
  const rows =!listed.items.length ? <p className="text-sm text-muted-foreground">{q || filter !== "all" ? "Inget matchar." : "Inga artiklar här än."}</p>
    : native ? <ListGroup>{listed.items.map((item) => <ListRow key={item.id} title={item.name} subtitle={[item.ownNumber ? `Nr ${item.ownNumber}` : "", `${quantityText(item.total)} ${item.unit}`, item.low ? "Lågt" : ""].filter(Boolean).join(" · ")} onClick={() => openArticle(item.id)} testId="store-item" />)}{list.hasMore ? <ShowMore shown={listed.items.length} total={store.total} hasMore busy={list.moreBusy} onMore={() => void list.more()} native="row" label="Visa fler artiklar" testId="store-items-more" /> : null}</ListGroup>
    // With Förhandsvisning on (PROV, 2026-12-20) a row or card is a link the list shows beside it (store-cards.tsx); otherwise its card as before.
    : prefs.view === "cards" ? <ListCardGrid testId="store-cards" marks={marksHead(true)}>{listed.items.map((item) => <ListPreviewOn key={item.id}>{(previewing) => <ListCard testId="store-item"
      {...previewing ? { href: storeArticleHref(item.id, chosen) } : { onOpen: () => openArticle(item.id) }}
      mark={<MarkBox card marks={marking.marks} id={item.id} name={item.name} />}
      icon={<AreaIcon area="maintenance" icon={Boxes} />} title={item.name} subtitle={item.ownNumber ? `Nr ${item.ownNumber}` : "Inget eget nummer"}
      badges={<ItemBadges item={item} />}
      facts={[
        item.shelfText ? { icon: Layers, label: "Hylla", value: item.shelfText } : null,
        item.articleNo || item.supplierName ? { icon: Warehouse, label: "Beställs som", value: orderAs(item) } : null,
      ]} />}</ListPreviewOn>)}</ListCardGrid>
    : <div className="overflow-hidden rounded-lg border bg-card text-sm" data-list-table="">{marksHead(false)}<ul className="divide-y" data-testid="store-items">{listed.items.map((item) => <StoreArticleRow key={item.id} mark={marking.marks.ids.length ? <MarkBox marks={marking.marks} id={item.id} name={item.name} /> : undefined} testId="store-item" openTestId="store-item-open"
      href={storeArticleHref(item.id, chosen)} onOpen={() => openArticle(item.id)} className="grid w-full gap-1 px-4 py-2 text-left hover:bg-muted sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <span className="min-w-0"><span className="block truncate font-semibold">{item.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{[item.ownNumber ? `Nr ${item.ownNumber}` : "Inget eget nummer", item.shelfText ? `Hylla ${item.shelfText}` : "", item.fromRegister ? "" : "Egen artikel", item.minQuantity !== null ? `Lägsta ${quantityText(item.minQuantity)}` : "", item.parts ? `${item.parts} ${item.parts === 1 ? "del" : "delar"}` : ""].filter(Boolean).join(" · ")}</span>
          {item.articleNo || item.supplierName ? <span className="block truncate text-xs text-muted-foreground" data-testid="store-item-order-as">Beställs som {orderAs(item)}</span> : null}</span>
        <span className="flex flex-wrap items-center gap-2"><ItemBadges item={item} /></span>
    </StoreArticleRow>)}</ul></div>;
  // On a phone Visa fler is the list group's last row; on a larger screen the shared footer under the rows or cards.
  const failed = error ? <p role="alert" className="notice mb-3 text-destructive">{error}</p> : null;
  const articles = native || !listed.items.length ? <>{failed}{rows}</> : <div aria-busy={list.busy}>{failed}{rows}
    <ShowMore shown={listed.items.length} total={store.total} hasMore={list.hasMore} busy={list.moreBusy} onMore={() => void list.more()} label="Visa fler artiklar" testId="store-items-more" /></div>;
  const sign = <HeldSign slow={held.slow} what={askedArticle ? "artikeln" : locations.find((row) => row.id === askedStore)?.label ?? "Alla förråd"} />;
  const pane = articleParam
    ? <StoreArticlePane key={articleParam} id={articleParam} locations={locations} native={native} onBack={() => setQuery({ article: null })} busy={busy} slow={sign} onChanged={load} onGone={() => setQuery({ article: null })} />
    : <StorePlacePane id={chosen} personId={personId} busy={busy} slow={sign} name={chosenRow?.label ?? "Alla förråd"} row={chosenRow} level={depth} native={native} actions={<><div className="contents" inert={busy}>{bar}</div>{newArticle}</>} tab={tab} onTab={setTab} articles={native ? articles : <><ListFilterBar testId="store" className="mb-4"
      sort={{ value: prefs.sort, options: STORE_SORT_OPTIONS, onChange: prefs.setSort }} view={{ value: prefs.view, onChange: prefs.setView }} />{articles}</>} onOpenArticle={openArticle} />;
  const dialogs = <>
    {location ? <LocationDialog mode={location.mode} row={location.mode === "edit" ? chosenRow : null} parent={location.mode === "child" ? chosenRow : null} locations={locations} onClose={() => setLocation(null)}
      onSaved={async (id) => { setLocation(null); setQuery({ store: id, article: null }); await reload(); }} /> : null}
    {adding ? <AddItemDialog locations={locations} storeId={chosen} onClose={() => setAdding(false)} onSaved={async (id) => { setAdding(false); await reload(); openArticle(id); }} /> : null}
    {confirmElement}
  </>;
  if (native) {
    if (articleScreen) return <div className="space-y-2" data-testid="maintenance-store">{pane}{dialogs}</div>;
    return <div className={rootClass} data-testid="maintenance-store">
      {top}
      <ListGroup title="Förvaring"><div role="listitem"><nav aria-label="Förvaring" className="p-2">{tree}</nav></div></ListGroup>
      {pane}
      {canEdit ? <NativeActions>
        <Button type="button" variant="ghost" onClick={() => setLocation({ mode: "store" })} data-testid="store-location-new"><Warehouse />Nytt förråd</Button>
        {chosenRow ? <Button type="button" variant="ghost" onClick={() => setLocation({ mode: "child" })} data-testid="store-place-new"><Layers />Ny plats under {chosenRow.label}</Button> : null}
        {chosenRow ? <Button type="button" variant="ghost" onClick={() => setLocation({ mode: "edit" })} data-testid="store-location-edit"><Pencil />Redigera {chosenRow.label}</Button> : null}
      </NativeActions> : null}
      {dialogs}
    </div>;
  }
  return frame(tree, railTree, <>{pane}{dialogs}</>);
}

const orderAs = (item: { supplierName: string; articleNo: string }) => [item.supplierName, item.articleNo].filter(Boolean).join(" ");

function ItemBadges({ item }: { item: StoreItemRow }) {
  return <>
    <span className="tabular-nums text-sm font-medium" data-testid="store-item-total">{quantityText(item.total)} {item.unit}</span>
    {item.total <= 0 ? <Badge variant="outline" className={indicatorBadge("danger")} data-testid="store-item-out">Slut</Badge> : item.low ? <Badge variant="outline" className={indicatorBadge("warning")} data-testid="store-item-low">Lågt</Badge> : null}
  </>;
}
