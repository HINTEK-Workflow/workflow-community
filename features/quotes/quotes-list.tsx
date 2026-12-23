"use client";

import { AreaIcon } from "@/components/area-icon";
import { ListSplit, type ListSplitPane } from "@/components/list-split";
import { QuotePreview } from "@/features/previews/register-previews";
import { RowChevron } from "@/components/row-chevron";
import { useModuleOn } from "@/features/workflow/use-modules";
import Link from "next/link";
import { useState } from "react";
import { CalendarClock, FileText, Plus, Receipt, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/features/kfid/api";
import { keepLoadedPages, useWorkspaceData, withoutRows } from "@/features/kfid/use-workspace-data";
import { DelayedSkeleton, RowsSkeleton } from "@/components/skeleton";
import { Empty, ShowMore } from "@/features/kfid/ui";
import { indicatorBadge, PILL_FIXED_WIDTH_MD } from "@/features/workflow/indicator-tone";
import { cn } from "@/lib/utils";
import { quoteListAmount } from "@/lib/quotes/native";
import { QUOTE_FILTER_LABELS, QUOTE_FILTERS, QUOTE_SORTS, QUOTE_STATUS_LABELS, type QuoteFilter, type QuoteListItem } from "@/lib/quotes/model";
import { PageHeader } from "@/components/page-shell";
import { LIST_OPEN_COLUMN, ListCard, ListCardGrid, ListFilterBar, ListTable, ListTableLink, useListPrefs } from "@/components/list-filter-bar";
import { useEntryState } from "@/components/history-nav";
import { QuotesBulkExport } from "@/features/quotes/quote-export";
import { quoteStatusTone } from "@/features/quotes/quote-status";
import { NativeQuotesList } from "@/features/quotes/native-quotes";
import { isDenied, NoAccess } from "@/features/quotes/no-access";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { useAddressEntryState } from "@/components/use-address-filter";
import { allowedFilter } from "@/lib/url-filters";
import { listSortOptions } from "@/lib/list-filter";
import type { WorkListScope } from "@/lib/workflow/work-list";
import { fromCustomerHref } from "@/lib/workflow/customer-tabs";
import { listDate } from "@/features/workflow/work-list-items";
import { listMarksHead, MarkBox, MarkedButton, markFirst, MarkRow } from "@/components/list-marks";
import { useConfirm } from "@/features/kfid/confirm";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { removeEach } from "@/lib/kfid/bulk-selection";

/**
 * Mina offerter (2026-10-09, steg B): the company's quotes, read 20 at a time from the server ("Visa fler"), with
 * the shared toppvisning (2026-10-31, components/list-filter-bar.tsx): Mina / Alla and the status chips with counts,
 * a search on title, number and customer, the sort and Rader | Kort. Only the latest version of each quote is listed; the
 * quote shows its versions. Amounts are excl. VAT. Markera flera (0.99.27): the drafts have a box and can be removed from the list; a
 * sent quote is locked and has none.
 */
type Page = { items: QuoteListItem[]; total: number; page: number; hasMore: boolean; canEdit: boolean; denied?: boolean; counts?: Record<QuoteFilter, number> | null };
/** A 403 kept as an answer: the person may not read quotes (decision 6, the box). */
const DENIED: Page = { items: [], total: 0, page: 1, hasMore: false, canEdit: false, denied: true };
const SCOPES: readonly WorkListScope[] = ["mine", "all"], ALL_ONLY: readonly WorkListScope[] = ["all"];
const SORT_OPTIONS = listSortOptions(QUOTE_SORTS);
/** Rader's columns from md: Offert, Status, Giltig till, Summa exkl. moms, Öppna. */
const QUOTE_GRID = "@2xl:grid-cols-[minmax(0,1fr)_9rem_8rem_8rem_2.5rem]";

export { quoteStatusTone };

function QuoteStatusPill({ item, column = false }: { item: QuoteListItem; column?: boolean }) {
  return <span className={cn("inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium", column && PILL_FIXED_WIDTH_MD, indicatorBadge(quoteStatusTone(item.status)))}>{QUOTE_STATUS_LABELS[item.status]}</span>;
}

export function QuotesList({ personId, canEditHint, customerId, away = false, onChanged }: { personId: string; canEditHint: boolean;
  /**
   * Kundens offerter (2026-12-21): the same list as a tab of the customer's page – only that customer's quotes, every status
   * from the start, without a heading of its own, Mina | Alla and the customer's name on the rows. Nothing is started from there
   * (2026-10-14: the customer's page is history to open).
   */
  customerId?: string;
  /** Another part of the customer's page is open. */
  away?: boolean;
  /** Quotes were removed here: the customer's page reads its tab counts again. */
  onChanged?: () => void }) {
  const embedded = Boolean(customerId);
  const quoteHref = (item: QuoteListItem) => fromCustomerHref(`/?view=quote&quoteId=${encodeURIComponent(item.id)}`, customerId);
  // Mina / Alla, the sort and Rader | Kort are remembered per person on the device (Alla first, as before); Mina / Alla
  // may also come from the address for the visit.
  const prefs = useListPrefs(embedded ? "customer_quotes" : "quotes", personId, { sorts: QUOTE_SORTS, scopes: embedded ? ALL_ONLY : SCOPES, scope: "all" });
  const scope = prefs.scope ?? "all";
  // The filter may come from the address (`&filter=`, dashboard etapp 3, 2026-10-28; lib/url-filters.ts).
  const [filter, setFilter] = useAddressEntryState<QuoteFilter>(embedded ? "customer.quotes.filter" : "quotes.filter", "filter", (raw) => embedded ? null : allowedFilter(raw, QUOTE_FILTERS), embedded ? "all" : "open");
  // The search is kept per history entry, so Bakåt from a quote shows the same list.
  const [query, setQuery] = useEntryState(embedded ? "customer.quotes.q" : "quotes.q", "");
  const native = useNativeMode();
  // Steg 7 (stabil sidladdning): the first page through the workspace's memory cache (Bakåt shows the rows at once, with the
  // pages Visa fler added), read again meanwhile; a new choice keeps the old rows (aria-busy) until its answer comes. The
  // first page also asks for the chips' counts (the server decides whether they are given).
  const params = (page: number) => new URLSearchParams({ filter, page: String(page), sort: prefs.sort, ...(customerId ? { customerId } : {}), ...(scope === "mine" ? { mine: "1" } : {}), ...(query.trim() ? { q: query.trim() } : {}), ...(page === 1 ? { counts: "1" } : {}) });
  const key = `/api/quotes?${params(1)}`;
  const read = useWorkspaceData<Page>(key, (signal) => api<Page>(key, { cache: "no-store", signal }).catch((cause: unknown) => { if (isDenied(cause)) return DENIED; throw cause; }), { keepPrevious: true, delayMs: query ? 250 : 0, merge: keepLoadedPages });
  const [moreBusy, setMoreBusy] = useState(false);
  const invoicingOn = useModuleOn("invoicing");
  const [moreError, setMoreError] = useState("");
  const items = read.data?.items ?? (read.error ? [] : null);
  const meta = read.data ? { total: read.data.total, page: read.data.page, hasMore: read.data.items.length < read.data.total, canEdit: read.data.canEdit } : { total: 0, page: 1, hasMore: false, canEdit: canEditHint };
  const counts = read.data?.counts ?? null;
  const busy = read.fetching || moreBusy;
  const error = moreError || read.error;
  const denied = Boolean(read.data?.denied);
  const more = async () => {
    setMoreBusy(true);
    try {
      const result = await api<Page>(`/api/quotes?${params(meta.page + 1)}`, { cache: "no-store" });
      read.mutate((current) => current ? { ...result, counts: current.counts, items: [...current.items, ...result.items.filter((item) => !current.items.some((seen) => seen.id === item.id))] } : result);
      setMoreError("");
    } catch (cause) { setMoreError((cause as Error).message); } finally { setMoreBusy(false); }
  };
  const [confirm, confirmElement] = useConfirm();
  const quoteName = (item: { label?: string | null; title?: string | null }) => [item.label, item.title].filter(Boolean).join(" ");
  const list = useListMarks({ items: items ?? [], idOf: (item) => item.id, nameOf: quoteName, can: (item) => Boolean(meta?.canEdit) && item.status === "DRAFT" });
  const { marked } = list;
  const removeMarked = () => list.run({ confirm, noun: ["utkast", "utkast"], gender: "ett", after: (removed) => { read.mutate(withoutRows(removed)); onChanged?.(); return read.reload(); },
    question: marked.length === 1 ? { title: "Ta bort utkastet?", message: `${marked[0].label} tas bort. Det går inte att ångra.`, confirmLabel: "Ta bort", tone: "danger" }
      : { title: `Ta bort ${marked.length} utkast?`, message: "Offerterna tas bort. Det går inte att ångra.", list: markedNames(marked.map(quoteName)), confirmLabel: "Ta bort", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => api("/api/quotes", { method: "POST", body: JSON.stringify({ action: "delete", id }) })) });
  const marksHead = (cards: boolean) => listMarksHead({ marks: list.marks, testId: "quotes", cards, actions: <MarkedButton danger reason={marked.length ? null : markFirst("utkast")} busy={list.busy} onClick={() => void removeMarked()} testId="quotes-remove-marked">Ta bort</MarkedButton> });
  // One rule for a person without the right (decision 6): the box, nothing else.
  if (denied) return <div className="space-y-5" data-testid="quotes-list">{embedded ? null : <PageHeader title="Offerter" />}<NoAccess /></div>;
  // Nivå 1 på mobil (2026-10-10): the same list as the phone's settings, grouped by what the quote waits for.
  if (native) return <NativeQuotesList items={items} total={meta.total} hasMore={meta.hasMore} busy={busy} error={error} canEdit={meta.canEdit}
    scope={scope} onScope={prefs.setScope} filter={filter} onFilter={setFilter} query={query} onQuery={setQuery} onMore={() => void more()}
    exportMenu={<QuotesBulkExport items={items} />} />;
  const lineOf = (item: QuoteListItem) => [item.label, embedded ? "" : item.customerName, item.projectName].filter(Boolean).join(" · ");
  const page = <div className="space-y-5" data-testid={embedded ? "customer-quote-list" : "quotes-list"} data-view={prefs.view} data-scope={scope}>
    {confirmElement}
    {embedded ? null : <PageHeader title="Offerter" description="Företagets offerter, med belopp exklusive moms. En skickad offert är låst. Vill du ändra den gör du en ny version."
      actions={<>{invoicingOn ? <Button asChild variant="outline"><Link href="/?view=invoice_bases" data-testid="quotes-invoice-bases"><Receipt />Fakturaunderlag</Link></Button> : null}
        <QuotesBulkExport items={items} />
        {meta.canEdit ? <Button asChild><Link href="/?view=quote" data-testid="quote-new"><Plus />Ny offert</Link></Button> : null}</>} />}
    {error ? <p role="alert" className="notice text-destructive">{error}</p> : null}
    <ListFilterBar testId={embedded ? "customer-quotes" : "quotes"}
      scope={embedded ? undefined : { value: scope, scopes: SCOPES, onChange: prefs.setScope }}
      chips={{ label: "Status", chips: QUOTE_FILTERS.map((value) => ({ value, label: QUOTE_FILTER_LABELS[value], count: counts?.[value] ?? null })), value: filter, onChange: setFilter }}
      search={{ label: "Sök offert", placeholder: embedded ? "Sök rubrik, projekt eller nummer (O-12)" : "Sök rubrik, kund, projekt eller nummer (O-12)", value: query, onChange: setQuery }}
      sort={{ value: prefs.sort, options: SORT_OPTIONS, onChange: prefs.setSort }}
      view={{ value: prefs.view, onChange: prefs.setView }} />
    {/* The rows' grey shape in the list's frame while the first page is read (steg 6). */}
    {!items ? <DelayedSkeleton testId="quotes-loading"><div className="rounded-xl border bg-card px-3.5 py-3"><RowsSkeleton rows={7} label="Hämtar offerter…" /></div></DelayedSkeleton>
      : !items.length ? (embedded && filter === "all" && !query
        ? <div className="rounded-xl border bg-card"><Empty title="Inga offerter" description="Kunden har inga offerter ännu." /></div>
        : !embedded && filter === "open" && !query && scope === "all"
        ? <Empty title="Inga pågående offerter" description={meta.canEdit ? "Skapa en offert med material, arbete och övrigt. Priserna låses när den markeras som skickad." : "Här visas företagets offerter när de har skapats."} />
        : <div className="notice">Inget matchar urvalet. Ändra filter eller sökning.</div>)
      : <>
        {prefs.view === "cards" ? <ListCardGrid testId="quotes-cards" busy={busy} marks={marksHead(true)}>{items.map((item) => <ListCard key={item.id} testId="quote-card" href={quoteHref(item)} mark={<MarkBox card marks={list.marks} id={item.id} name={item.title} />}
          icon={<AreaIcon area="quote" icon={FileText} />} title={item.title} subtitle={lineOf(item)}
          badges={<QuoteStatusPill item={item} />}
          facts={[
            { icon: CalendarClock, label: "Giltig till", value: item.validUntil ? `Giltig till ${listDate(item.validUntil)}` : "Inget giltighetsdatum" },
            { icon: Wallet, label: "Summa exkl. moms", value: <span className="tabular-nums">{quoteListAmount(item)}{item.unpriced ? ` · ${item.unpriced} utan pris` : ""}</span> },
          ]} />)}</ListCardGrid>
        : <ListTable fluid label="Offerter" busy={busy} testId="quotes-table" grid={QUOTE_GRID}
          columns={[{ label: "Offert" }, { label: "Status" }, { label: "Giltig till" }, { label: "Summa exkl. moms", className: "text-right" }, LIST_OPEN_COLUMN]} marks={marksHead(false)}>{items.map((item) => <MarkRow key={item.id} marks={list.marks} id={item.id} name={item.title}><ListTableLink grid={QUOTE_GRID} href={quoteHref(item)} data-testid="quote-row">
            <span role="cell" className="flex min-w-0 items-center gap-3">
              <AreaIcon area="quote" icon={FileText} />
              <span className="min-w-0"><span className="block truncate font-semibold">{item.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{lineOf(item)}</span></span>
            </span>
            <span role="cell" className="@max-2xl:order-3"><QuoteStatusPill item={item} column /></span>
            <span role="cell" className="text-xs text-muted-foreground @max-2xl:order-4 @max-2xl:text-right @2xl:text-sm">{item.validUntil ? <><span className="@2xl:hidden">Giltig till </span>{listDate(item.validUntil)}</> : "–"}</span>
            <span role="cell" className="text-right tabular-nums @max-2xl:order-2">{quoteListAmount(item, true)}{item.unpriced ? <span className="block text-xs text-muted-foreground">{item.unpriced} utan pris</span> : null}</span>
            <span role="cell" className="hidden justify-end @2xl:flex"><RowChevron /></span>
          </ListTableLink></MarkRow>)}</ListTable>}
        {/* Visa fler (släpp C): the one footer of every list, "Visar X av N" and the button (ShowMore), as Arbetsordrar. */}
        <ShowMore always shown={items.length} total={meta.total} hasMore={meta.hasMore} busy={busy} onMore={() => void more()} testId="quotes-more" />
      </>}
  </div>;
  // Lista med förhandsvisning (2026-12-13): the shared frame; the row gives the name and the marks while the rest is read.
  const pane = (open: ListSplitPane) => { const item = items?.find((row) => quoteHref(row) === open.href); return <QuotePreview open={open} known={item ? { title: item.title, badges: <QuoteStatusPill item={item} /> } : undefined} />; };
  return <ListSplit list="quotes" listAway={away} personId={personId} pane={pane}>{page}</ListSplit>;
}
