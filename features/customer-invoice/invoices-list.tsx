"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarClock, FileText, Plus, Power, Receipt, Wallet } from "lucide-react";
import { ListSplit, type ListSplitPane } from "@/components/list-split";
import { InvoicePreview } from "@/features/previews/register-previews";
import { RowChevron } from "@/components/row-chevron";
import { AreaIcon } from "@/components/area-icon";
import { Button } from "@/components/ui/button";
import { DelayedSkeleton, RowsSkeleton } from "@/components/skeleton";
import { PageHeader } from "@/components/page-shell";
import { LIST_OPEN_COLUMN, ListCard, ListCardGrid, ListFilterBar, ListTable, ListTableLink, useListPrefs } from "@/components/list-filter-bar";
import { useEntryState } from "@/components/history-nav";
import { useAddressEntryState } from "@/components/use-address-filter";
import { api } from "@/features/kfid/api";
import { Empty, ShowMore } from "@/features/kfid/ui";
import { keepLoadedPages, useWorkspaceData } from "@/features/kfid/use-workspace-data";
import { indicatorBadge, PILL_FIXED_WIDTH_MD } from "@/features/workflow/indicator-tone";
import { NoAccess, isDenied } from "@/features/quotes/no-access";
import { cn } from "@/lib/utils";
import { allowedFilter } from "@/lib/url-filters";
import { listSortOptions } from "@/lib/list-filter";
import { invoiceHref, invoiceIdOf, invoiceSendWanted, withoutSendRequest } from "@/lib/customer-invoice/address";
import { INVOICE_LIST_FILTER_LABELS, INVOICE_LIST_FILTERS, INVOICE_LIST_SORTS, INVOICE_PAYMENT_LABELS, signedSek, type InvoiceListFilter, type InvoicePage, type InvoicePaymentState } from "@/lib/customer-invoice/model";
import type { BlankInvoiceStart } from "@/features/invoice-basis/invoice-basis-view";
import { InvoiceViewPage } from "./invoice-view";
import { ListEmpty, ListGroup, ListRow, ListSkeleton } from "@/components/native/list";
import { standaloneRequest, InvoicingSwitch, useInvoicingState } from "./invoicing-state";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { listDate } from "@/features/workflow/work-list-items";

/**
 * Fakturor: the company's list (owner's decision 2026-11-04), newest number first, with what is overdue as a filter. A row is a link
 * to the invoice's own address (lib/customer-invoice/address.ts, 2026-12-07): it opens over the list, and a reload, a direct link or a
 * new tab opens the same invoice. An invoice is always made from a fakturaunderlag (one way, Lika är rätt 2026-11-14): Fakturaunderlag top right leads
 * there, where Nytt fakturaunderlag starts one from nothing. With the setting off the list has nothing to show and says so.
 */
type Page = InvoicePage & { denied?: boolean; off?: boolean };
const EMPTY = { items: [], total: 0, page: 1, pageSize: 25, canEdit: false, counts: null };
const SORT_OPTIONS = listSortOptions(INVOICE_LIST_SORTS);
/** Rader's columns from md: Faktura, Förfaller, Status, Belopp, Öppna. */
const INVOICE_GRID = "@2xl:grid-cols-[minmax(0,1fr)_7rem_8rem_8rem_2.5rem]";
const statusOf = (cause: unknown) => (cause as { status?: number } | null)?.status;
export const paymentTone = (state: InvoicePaymentState) => state === "PAID" ? "success" as const : state === "OVERDUE" ? "danger" as const : state === "UNPAID" ? "warning" as const : "neutral" as const;
export function PaymentPill({ state, column = false }: { state: InvoicePaymentState; column?: boolean }) {
  return <span className={cn("inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium", column && PILL_FIXED_WIDTH_MD, indicatorBadge(paymentTone(state)))} data-testid="invoice-state" data-state={state}>{INVOICE_PAYMENT_LABELS[state]}</span>;
}

/**
 * The way in from Fakturaunderlag; while invoicing is off, the company's admin is shown where it is turned on. With `onNew`
 * Nytt fakturaunderlag follows as the last button, for whoever may make invoices. En väg till en faktura (Lika är rätt,
 * 2026-11-14): it opens an empty basis at once, saved at its first change; Skapa faktura is a button in the basis.
 */
export function CustomerInvoicesLink({ onNew }: { onNew?: (start: BlankInvoiceStart) => void }) {
  const { on, canEdit, offer } = useInvoicingState();
  if (on) return <>
    <Button asChild variant="outline"><Link href="/?view=customer_invoices" data-testid="customer-invoices-link"><Receipt />Fakturor</Link></Button>
    {onNew && canEdit ? <Button type="button" onClick={() => onNew({ request: standaloneRequest })} data-testid="invoice-bases-new"><Plus />Nytt fakturaunderlag</Button> : null}
  </>;
  return offer ? <Button asChild variant="outline"><Link href="/?view=company#invoicing" data-testid="customer-invoices-turn-on"><Power />Slå på fakturering</Link></Button> : null;
}

export function CustomerInvoicesList({ personId = "" }: { personId?: string }) {
  const searchParams = useSearchParams();
  const [filter, setFilter] = useAddressEntryState<InvoiceListFilter>("customer-invoices.filter", "filter", (raw) => allowedFilter(raw, INVOICE_LIST_FILTERS), "all");
  const [query, setQuery] = useEntryState("customer-invoices.q", "");
  // The sort and Rader | Kort as on Fakturaunderlag (Lika är rätt, 2026-11-13), remembered on the device.
  const prefs = useListPrefs("customer-invoices", personId, { sorts: INVOICE_LIST_SORTS });
  const router = useRouter();
  // The invoice the address names opens over the list; Stäng closes it here at once, and the page takes its values out of the address.
  const wanted = invoiceIdOf(searchParams);
  const wantsSend = invoiceSendWanted(searchParams);
  const [openId, setOpenId] = useState<string | null>(wanted);
  const [seen, setSeen] = useState(wanted);
  if (wanted !== seen) { setSeen(wanted); setOpenId(wanted); }
  // The send request is taken once (the view latched it when it opened): a reload or Bakåt does not open the send dialog again.
  // The address as it stands now: the invoice's page may just have added itself to it.
  useEffect(() => { if (wantsSend && openId) router.replace(withoutSendRequest(window.location.search), { scroll: false }); }, [wantsSend, openId, router]);
  const hrefOf = (id: string) => invoiceHref(id, { from: searchParams });
  // Another invoice from the open one (the credit and the invoice it credits): its address takes this one's place.
  const openOther = (id: string) => router.replace(hrefOf(id), { scroll: false });
  const view = (openId: string) => <InvoiceViewPage id={openId} address={{ invoice: openId }} startSend={wantsSend && openId === wanted} onClose={() => setOpenId(null)} onChanged={() => void read.reload()} onOpen={openOther} />;
  const params = (page: number) => new URLSearchParams({ list: "1", status: filter, page: String(page), sort: prefs.sort, ...(query.trim() ? { q: query.trim() } : {}), ...(page === 1 ? { counts: "1" } : {}) });
  const key = `/api/customer-invoices?${params(1)}`;
  const read = useWorkspaceData<Page>(key, (signal) => api<Page>(key, { cache: "no-store", signal }).catch((cause: unknown) => {
    if (isDenied(cause)) return { ...EMPTY, denied: true };
    if (statusOf(cause) === 404) return { ...EMPTY, off: true };
    throw cause;
  }), { keepPrevious: true, delayMs: query ? 250 : 0, merge: keepLoadedPages });
  const [moreBusy, setMoreBusy] = useState(false);
  const native = useNativeMode();
  const items = read.data?.items ?? (read.error ? [] : null);
  const total = read.data?.total ?? 0;
  const more = async () => {
    setMoreBusy(true);
    try {
      const result = await api<Page>(`/api/customer-invoices?${params((read.data?.page ?? 1) + 1)}`, { cache: "no-store" });
      read.mutate((current) => current ? { ...result, counts: current.counts, items: [...current.items, ...result.items.filter((item) => !current.items.some((seen) => seen.id === item.id))] } : result);
    } finally { setMoreBusy(false); }
  };
  if (read.data?.denied) return <div className="space-y-5" data-testid="customer-invoices"><PageHeader title="Fakturor" /><NoAccess /></div>;
  if (read.data?.off) return <div className="space-y-5" data-testid="customer-invoices"><PageHeader title="Fakturor" /><div className="notice" data-testid="customer-invoices-off">Fakturering är inte påslagen för företaget.</div></div>;
  // In the app (mobilresan 2026-11-18): the switch to Fakturaunderlag instead of a button, and rows like Jobb's instead of cards.
  if (native) return <div className="space-y-2" data-testid="customer-invoices" data-view="native">
    <PageHeader title="Fakturor" />
    <InvoicingSwitch current="invoices" />
    {read.error ? <p role="alert" className="notice text-destructive">{read.error}</p> : null}
    <ListFilterBar testId="customer-invoices"
      chips={{ label: "Status", chips: INVOICE_LIST_FILTERS.map((value) => ({ value, label: INVOICE_LIST_FILTER_LABELS[value], count: read.data?.counts?.[value] ?? null })), value: filter, onChange: setFilter }}
      search={{ label: "Sök fakturor", placeholder: "Sök nummer, rubrik eller kund", value: query, onChange: setQuery }}
      sort={{ value: prefs.sort, options: SORT_OPTIONS, onChange: prefs.setSort }} />
    {!items ? <ListSkeleton rows={6} label="Hämtar fakturor…" testId="customer-invoices-loading" />
      : <ListGroup title={`${total} ${total === 1 ? "faktura" : "fakturor"}`} testId="customer-invoices-native-rows">
        {items.length ? items.map((item) => <ListRow key={item.id} type="quote" icon={Receipt} title={`${item.label} · ${item.title}`} href={hrefOf(item.id)} testId="customer-invoices-native-row"
          subtitle={[item.buyerName, item.issuedOn ? listDate(item.issuedOn) : "", `${signedSek(item.toPay)} kr`].filter(Boolean).join(" · ")}
          pill={{ label: INVOICE_PAYMENT_LABELS[item.state], tone: paymentTone(item.state) }} />)
          : <ListEmpty>{filter === "all" && !query ? "Inga fakturor än. Du gör en faktura från ett fakturaunderlag." : "Inget matchar urvalet. Ändra filter eller sökning."}</ListEmpty>}
      </ListGroup>}
    {items ? <ShowMore native shown={items.length} total={total} busy={moreBusy} onMore={() => void more()} testId="customer-invoices-more" /> : null}
    {openId ? view(openId) : null}
  </div>;
  // Lista med förhandsvisning (2026-12-13): the shared frame; the row gives the name and the marks while the rest is read.
  const pane = (open: ListSplitPane) => { const item = items?.find((row) => hrefOf(row.id) === open.href); return <InvoicePreview open={open} known={item ? { title: item.title, badges: <PaymentPill state={item.state} /> } : undefined} />; };
  return <ListSplit list="customer_invoices" personId={personId} pane={pane}><div className="space-y-5" data-testid="customer-invoices" data-view={prefs.view}>
    <PageHeader title="Fakturor" description="Fakturor som Workflow har utfärdat. En faktura görs från ett fakturaunderlag."
      actions={<Button asChild variant="outline"><Link href="/?view=invoice_bases" data-testid="customer-invoices-bases-link"><FileText />Fakturaunderlag</Link></Button>} />
    {read.error ? <p role="alert" className="notice text-destructive">{read.error}</p> : null}
    <ListFilterBar testId="customer-invoices"
      chips={{ label: "Status", chips: INVOICE_LIST_FILTERS.map((value) => ({ value, label: INVOICE_LIST_FILTER_LABELS[value], count: read.data?.counts?.[value] ?? null })), value: filter, onChange: setFilter }}
      search={{ label: "Sök fakturor", placeholder: "Sök nummer, rubrik eller kund", value: query, onChange: setQuery }}
      sort={{ value: prefs.sort, options: SORT_OPTIONS, onChange: prefs.setSort }}
      view={{ value: prefs.view, onChange: prefs.setView }} />
    {!items ? <DelayedSkeleton testId="customer-invoices-loading"><div className="rounded-xl border bg-card px-3.5 py-3"><RowsSkeleton rows={7} label="Hämtar fakturor…" /></div></DelayedSkeleton>
      : !items.length ? (filter === "all" && !query ? <Empty title="Inga fakturor än" description="Utfärdade fakturor visas här. Du gör en faktura från ett fakturaunderlag." /> : <div className="notice">Inget matchar urvalet. Ändra filter eller sökning.</div>)
      : <>
        {prefs.view === "cards" ? <ListCardGrid testId="customer-invoices-cards" busy={read.fetching}>{items.map((item) => <ListCard key={item.id} testId="customer-invoices-card" href={hrefOf(item.id)} data={{ "data-invoice-id": item.id }}
          icon={<AreaIcon area="quote" icon={Receipt} />} title={`${item.label} · ${item.title}`} subtitle={[item.buyerName, item.issuedOn ? listDate(item.issuedOn) : ""].filter(Boolean).join(" · ")}
          badges={<PaymentPill state={item.state} />}
          facts={[
            item.dueOn ? { icon: CalendarClock, label: "Förfaller", value: listDate(item.dueOn) } : null,
            { icon: Wallet, label: "Belopp", value: <span className="tabular-nums">{signedSek(item.toPay)} kr</span> },
          ]} />)}</ListCardGrid>
        : <ListTable fluid label="Fakturor" busy={read.fetching} testId="customer-invoices-table" grid={INVOICE_GRID}
          columns={[{ label: "Faktura" }, { label: "Förfaller" }, { label: "Status" }, { label: "Belopp", className: "text-right" }, LIST_OPEN_COLUMN]}>{items.map((item) => <ListTableLink key={item.id} grid={INVOICE_GRID} href={hrefOf(item.id)} data-testid="customer-invoices-row" data-invoice-id={item.id} scroll={false}>
            <span role="cell" className="flex min-w-0 items-center gap-3">
              <AreaIcon area="quote" icon={Receipt} />
              <span className="min-w-0"><span className="block truncate font-semibold">{item.label} · {item.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{[item.buyerName, item.issuedOn ? listDate(item.issuedOn) : ""].filter(Boolean).join(" · ")}</span></span>
            </span>
            <span role="cell" className="tabular-nums @max-2xl:order-3 @max-2xl:text-xs @max-2xl:text-muted-foreground">{item.dueOn ? listDate(item.dueOn) : ""}</span>
            <span role="cell" className="@max-2xl:order-4 @max-2xl:justify-self-end"><PaymentPill state={item.state} column /></span>
            <span role="cell" className="text-right tabular-nums @max-2xl:order-2">{signedSek(item.toPay)} kr</span>
            <span role="cell" className="hidden justify-end @2xl:flex"><RowChevron /></span>
          </ListTableLink>)}</ListTable>}
        {/* Visa fler (släpp C): the one footer of every list (ShowMore), as Arbetsordrar. */}
        <ShowMore always shown={items.length} total={total} busy={moreBusy} onMore={() => void more()} testId="customer-invoices-more" />
      </>}
    {openId ? view(openId) : null}
  </div></ListSplit>;
}
