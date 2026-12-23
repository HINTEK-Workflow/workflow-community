"use client";

import { AreaIcon } from "@/components/area-icon";
import { ListSplit, type ListSplitPane } from "@/components/list-split";
import { PurchasePreview } from "@/features/previews/register-previews";
import { RowChevron } from "@/components/row-chevron";
import Link from "next/link";
import { useState } from "react";
import { FolderKanban, Package, PackageCheck, Plus, ShoppingCart, Truck, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-shell";
import { LIST_OPEN_COLUMN, ListCard, ListCardGrid, ListFilterBar, ListTable, ListTableLink, useListPrefs } from "@/components/list-filter-bar";
import { useEntryState } from "@/components/history-nav";
import { useAddressEntryState } from "@/components/use-address-filter";
import { api } from "@/features/kfid/api";
import { keepLoadedPages, useWorkspaceData, withoutRows } from "@/features/kfid/use-workspace-data";
import { DelayedSkeleton, RowsSkeleton } from "@/components/skeleton";
import { Empty, ShowMore } from "@/features/kfid/ui";
import { isDenied, NoAccess } from "@/features/quotes/no-access";
import { indicatorBadge, PILL_FIXED_WIDTH_MD } from "@/features/workflow/indicator-tone";
import { purchaseStatusTone } from "@/features/purchases/purchase-editor";
import { purchaseName, PURCHASE_FILTER_LABELS, PURCHASE_FILTERS, PURCHASE_SORTS, PURCHASE_STATUS_LABELS, type PurchaseFilter, type PurchaseListItem } from "@/lib/purchases/model";
import { formatSek } from "@/lib/workflow/expenses";
import { listSortOptions } from "@/lib/list-filter";
import { allowedFilter } from "@/lib/url-filters";
import type { WorkListScope } from "@/lib/workflow/work-list";
import { cn } from "@/lib/utils";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { NativePurchasesList } from "@/features/purchases/native-purchases";
import { listMarksHead, MarkBox, MarkedButton, markFirst, MarkRow } from "@/components/list-marks";
import { useConfirm } from "@/features/kfid/confirm";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { removeEach } from "@/lib/kfid/bulk-selection";

/**
 * Mina inköp (2026-10-16): the company's purchases, read 20 at a time ("Visa fler"), with the shared toppvisning
 * (2026-10-31): Mina / Alla and the status chips with counts, a search on name, project and number (I-7), the sort
 * and Rader | Kort. The same list layout as Mina offerter: status, suppliers, delivered lines and the purchase sum (excl.
 * VAT, only for those who may see prices) in fixed columns. Markera flera (0.99.27): the drafts have a box and can be removed from the
 * list; an ordered purchase is cancelled (Makulera), never removed.
 */
type Page = { items: PurchaseListItem[]; total: number; page: number; hasMore: boolean; canEdit: boolean; denied?: boolean; counts?: Record<PurchaseFilter, number> | null };
/** A 403 kept as an answer: the person may not read purchases (decision 6, the box). */
const DENIED: Page = { items: [], total: 0, page: 1, hasMore: false, canEdit: false, denied: true };
const SCOPES: readonly WorkListScope[] = ["mine", "all"];
const SORT_OPTIONS = listSortOptions(PURCHASE_SORTS);
/** Rader's columns from md: Inköp, Status, Har kommit, Inköp exkl. moms, Öppna. */
const PURCHASE_GRID = "@2xl:grid-cols-[minmax(0,1fr)_8rem_7rem_8rem_2.5rem]";

const purchaseHref = (item: PurchaseListItem) => `/?view=purchase&purchaseId=${encodeURIComponent(item.id)}`;
const purchaseLine = (item: PurchaseListItem) => [item.title.trim() ? item.label : "", item.suppliers.join(", "), item.project?.name, item.workOrder?.title].filter(Boolean).join(" · ");
const deliveredText = (item: PurchaseListItem) => item.status === "ORDERED" || item.status === "DELIVERED" ? `${item.delivered} av ${item.lines}` : "";
const amountText = (item: PurchaseListItem) => item.amount === null || item.amount === 0 ? "" : `${formatSek(item.amount)} kr`;
function PurchaseStatusPill({ item, column = false }: { item: PurchaseListItem; column?: boolean }) {
  return <span className={cn("inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium", column && PILL_FIXED_WIDTH_MD, indicatorBadge(purchaseStatusTone(item.status)))}>{PURCHASE_STATUS_LABELS[item.status]}</span>;
}

export function PurchasesList({ personId }: { personId: string }) {
  // Mina / Alla (Mina first, as before), the sort and Rader | Kort are remembered per person on the device.
  const prefs = useListPrefs("purchases", personId, { sorts: PURCHASE_SORTS, scopes: SCOPES, scope: "mine" });
  const scope = prefs.scope ?? "mine";
  // The filter may come from the address (`&filter=`, lib/url-filters.ts) and is kept per history entry for Bakåt, as the search.
  const [filter, setFilter] = useAddressEntryState<PurchaseFilter>("purchases.filter", "filter", (raw) => allowedFilter(raw, PURCHASE_FILTERS), "open");
  const [query, setQuery] = useEntryState("purchases.q", "");
  const native = useNativeMode();
  // Steg 7 (stabil sidladdning): the first page through the workspace's memory cache (Bakåt shows the rows at once, with the
  // pages Visa fler added), read again meanwhile; a new choice keeps the old rows (aria-busy) until its answer comes.
  const params = (page: number) => new URLSearchParams({ filter, page: String(page), sort: prefs.sort, ...(scope === "mine" ? { mine: "1" } : {}), ...(query.trim() ? { q: query.trim() } : {}), ...(page === 1 ? { counts: "1" } : {}) });
  const key = `/api/purchases?${params(1)}`;
  const read = useWorkspaceData<Page>(key, (signal) => api<Page>(key, { cache: "no-store", signal }).catch((cause: unknown) => { if (isDenied(cause)) return DENIED; throw cause; }), { keepPrevious: true, delayMs: query ? 250 : 0, merge: keepLoadedPages });
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreError, setMoreError] = useState("");
  const items = read.data?.items ?? (read.error ? [] : null);
  const meta = read.data ? { total: read.data.total, page: read.data.page, hasMore: read.data.items.length < read.data.total, canEdit: read.data.canEdit } : { total: 0, page: 1, hasMore: false, canEdit: true };
  const counts = read.data?.counts ?? null;
  const busy = read.fetching || moreBusy;
  const error = moreError || read.error;
  const denied = Boolean(read.data?.denied);
  const more = async () => {
    setMoreBusy(true);
    try {
      const result = await api<Page>(`/api/purchases?${params(meta.page + 1)}`, { cache: "no-store" });
      read.mutate((current) => current ? { ...result, counts: current.counts, items: [...current.items, ...result.items.filter((item) => !current.items.some((seen) => seen.id === item.id))] } : result);
      setMoreError("");
    } catch (cause) { setMoreError((cause as Error).message); } finally { setMoreBusy(false); }
  };
  const [confirm, confirmElement] = useConfirm();
  const list = useListMarks({ items: items ?? [], idOf: (item) => item.id, nameOf: purchaseName, can: (item) => Boolean(meta?.canEdit) && item.status === "DRAFT" });
  const { marked } = list;
  const removeMarked = () => list.run({ confirm, noun: ["utkast", "utkast"], gender: "ett", after: (removed) => { read.mutate(withoutRows(removed)); return read.reload(); },
    question: marked.length === 1 ? { title: "Ta bort utkastet?", message: `${marked[0].label} tas bort. Det går inte att ångra.`, confirmLabel: "Ta bort", tone: "danger" }
      : { title: `Ta bort ${marked.length} utkast?`, message: "Inköpen tas bort. Det går inte att ångra.", list: markedNames(marked.map(purchaseName)), confirmLabel: "Ta bort", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => api("/api/purchases", { method: "POST", body: JSON.stringify({ action: "delete", id }) })) });
  const marksHead = (cards: boolean) => listMarksHead({ marks: list.marks, testId: "purchases", cards, actions: <MarkedButton danger reason={marked.length ? null : markFirst("utkast")} busy={list.busy} onClick={() => void removeMarked()} testId="purchases-remove-marked">Ta bort</MarkedButton> });
  if (denied) return <div className="space-y-5" data-testid="purchases-list"><PageHeader title="Inköp" /><NoAccess /></div>;
  // Nivå 1 på mobil (Lika är rätt, 2026-11-14): the app screen, as Offerter has.
  if (native) return <NativePurchasesList items={items} total={meta.total} hasMore={meta.hasMore} busy={busy} error={error} canEdit={meta.canEdit}
    scope={scope} onScope={prefs.setScope} filter={filter} onFilter={setFilter} query={query} onQuery={setQuery} onMore={() => void more()} />;
  // Lista med förhandsvisning (2026-12-13): the shared frame; the row gives the name and the marks while the rest is read.
  const pane = (open: ListSplitPane) => { const item = items?.find((row) => purchaseHref(row) === open.href); return <PurchasePreview open={open} known={item ? { title: purchaseName(item), badges: <PurchaseStatusPill item={item} /> } : undefined} />; };
  return <ListSplit list="purchases" personId={personId} pane={pane}><div className="space-y-5" data-testid="purchases-list" data-view={prefs.view} data-scope={scope}>
    {confirmElement}
    <PageHeader title="Inköp" description="Inköp och underlag från en eller flera grossister. Belopp är inköpspris exklusive moms."
      actions={<><Button asChild variant="outline"><Link href="/?view=articles"><Package />Artiklar</Link></Button>
        {meta.canEdit ? <Button asChild><Link href="/?view=purchase" data-testid="purchase-new"><Plus />Nytt inköp</Link></Button> : null}</>} />
    {error ? <p role="alert" className="notice text-destructive">{error}</p> : null}
    <ListFilterBar testId="purchases"
      scope={{ value: scope, scopes: SCOPES, onChange: prefs.setScope }}
      chips={{ label: "Status", chips: PURCHASE_FILTERS.map((value) => ({ value, label: PURCHASE_FILTER_LABELS[value], count: counts?.[value] ?? null })), value: filter, onChange: setFilter }}
      search={{ label: "Sök inköp", placeholder: "Sök namn, projekt eller nummer (I-7)", value: query, onChange: setQuery }}
      sort={{ value: prefs.sort, options: SORT_OPTIONS, onChange: prefs.setSort }}
      view={{ value: prefs.view, onChange: prefs.setView }} />
    {/* The rows' grey shape in the list's frame while the first page is read (steg 6), the same grey as every skeleton. */}
    {!items ? <DelayedSkeleton testId="purchases-loading"><div className="rounded-xl border bg-card px-3.5 py-3"><RowsSkeleton rows={7} label="Hämtar inköp…" /></div></DelayedSkeleton>
      : !items.length ? (filter === "open" && !query
        ? <Empty title="Inga pågående inköp" description="Sök artiklar under Artiklar eller skapa ett nytt inköp. Det kan bli offertrader, material eller en beställning." />
        : <div className="notice">Inget matchar urvalet. Ändra filter eller sökning.</div>)
      : <>
        {prefs.view === "cards" ? <ListCardGrid testId="purchases-cards" busy={busy} marks={marksHead(true)}>{items.map((item) => <ListCard key={item.id} testId="purchase-card" href={purchaseHref(item)} mark={<MarkBox card marks={list.marks} id={item.id} name={purchaseName(item)} />}
          icon={<AreaIcon area="purchase" icon={ShoppingCart} />} title={purchaseName(item)} subtitle={[item.title.trim() ? item.label : "", item.suppliers.join(", ")].filter(Boolean).join(" · ")}
          badges={<PurchaseStatusPill item={item} />}
          facts={[
            (item.project || item.workOrder) ? { icon: FolderKanban, label: "Projekt och arbetsorder", value: [item.project?.name, item.workOrder?.title].filter(Boolean).join(" · ") } : null,
            deliveredText(item) ? { icon: PackageCheck, label: "Har kommit", value: `Har kommit ${deliveredText(item)}` } : { icon: Truck, label: "Rader", value: `${item.lines} ${item.lines === 1 ? "rad" : "rader"}` },
            amountText(item) ? { icon: Wallet, label: "Inköp exkl. moms", value: <span className="tabular-nums">{amountText(item)} exkl. moms</span> } : null,
          ]} />)}</ListCardGrid>
        : <ListTable fluid label="Inköp" busy={busy} testId="purchases-table" grid={PURCHASE_GRID}
          columns={[{ label: "Inköp" }, { label: "Status" }, { label: "Har kommit" }, { label: "Inköp exkl. moms", className: "text-right" }, LIST_OPEN_COLUMN]} marks={marksHead(false)}>{items.map((item) => <MarkRow key={item.id} marks={list.marks} id={item.id} name={purchaseName(item)}><ListTableLink grid={PURCHASE_GRID} href={purchaseHref(item)} data-testid="purchase-row">
            <span role="cell" className="flex min-w-0 items-center gap-3">
              <AreaIcon area="purchase" icon={ShoppingCart} />
              <span className="min-w-0"><span className="block truncate font-semibold">{purchaseName(item)}</span>
                <span className="block truncate text-xs text-muted-foreground">{purchaseLine(item)}</span></span>
            </span>
            <span role="cell" className="@max-2xl:order-3"><PurchaseStatusPill item={item} column /></span>
            <span role="cell" className="text-xs text-muted-foreground @max-2xl:order-4 @max-2xl:text-right @2xl:text-sm">{deliveredText(item) || "–"}</span>
            <span role="cell" className="text-right tabular-nums @max-2xl:order-2">{item.amount === null ? <span className="text-xs text-muted-foreground" data-testid="purchase-price-hidden">Pris dolt</span> : amountText(item) || "–"}</span>
            <span role="cell" className="hidden justify-end @2xl:flex"><RowChevron /></span>
          </ListTableLink></MarkRow>)}</ListTable>}
        {/* Visa fler (släpp C): the one footer of every list (ShowMore), as Arbetsordrar. */}
        <ShowMore always shown={items.length} total={meta.total} hasMore={meta.hasMore} busy={busy} onMore={() => void more()} testId="purchases-more" />
      </>}
  </div></ListSplit>;
}
