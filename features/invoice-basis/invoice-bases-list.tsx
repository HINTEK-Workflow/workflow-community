"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { ListSplit, type ListSplitPane } from "@/components/list-split";
import { InvoiceBasisPreview } from "@/features/previews/register-previews";
import { RowChevron } from "@/components/row-chevron";
import { FolderKanban, Receipt, Wallet } from "lucide-react";
import { AreaIcon } from "@/components/area-icon";
import { DelayedSkeleton, RowsSkeleton } from "@/components/skeleton";
import { PageHeader } from "@/components/page-shell";
import { LIST_OPEN_COLUMN, ListCard, ListCardGrid, ListFilterBar, ListTable, ListTableLink, useListPrefs } from "@/components/list-filter-bar";
import { useEntryState } from "@/components/history-nav";
import { useAddressEntryState } from "@/components/use-address-filter";
import { api } from "@/features/kfid/api";
import { Empty, ShowMore } from "@/features/kfid/ui";
import { keepLoadedPages, useWorkspaceData, withoutRows } from "@/features/kfid/use-workspace-data";
import { indicatorBadge, PILL_FIXED_WIDTH_MD } from "@/features/workflow/indicator-tone";
import { isDenied, NoAccess } from "@/features/quotes/no-access";
import { cn } from "@/lib/utils";
import { formatSek } from "@/lib/workflow/expenses";
import { listSortOptions } from "@/lib/list-filter";
import { allowedFilter } from "@/lib/url-filters";
import type { WorkListScope } from "@/lib/workflow/work-list";
import { INVOICE_BASIS_FILTER_LABELS, INVOICE_BASIS_FILTERS, INVOICE_BASIS_SORTS, invoiceBasisStatusText, type InvoiceBasisFilter, type InvoiceBasisPage, type InvoiceBasisRow } from "@/lib/invoice-basis/model";
import { basisHref, basisIdOf } from "@/lib/invoice-basis/address";
import { InvoiceBasisModal, invoiceDay, statusTone, type InvoiceBasisTarget } from "./invoice-basis-view";
import type { ProjectItem } from "@/features/kfid/types";
import { clientExtensions } from "@ee/client";
import { ListEmpty, ListGroup, ListRow, ListSkeleton, useNativeTopBar } from "@/components/native";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { listMarksHead, MarkBox, MarkedButton, markFirst, MarkRow } from "@/components/list-marks";
import { useConfirm } from "@/features/kfid/confirm";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { standaloneRequest, InvoicingSwitch, useInvoicingState } from "@/features/customer-invoice/invoicing-state";

const { CustomerInvoicesLink } = clientExtensions;

/**
 * Fakturaunderlag – the company's list (2026-10-28: "en samlad lista över fakturaunderlag"), with the shared
 * toppvisning (2026-10-31): Mina (the bases I made) / Alla, the status chips with counts (a status from the address,
 * &filter=DRAFT|INVOICED, lib/url-filters.ts), a search, the sort and Rader | Kort; 25 at a time with Visa fler. A row or
 * card opens the existing basis view (the same as on the job's and project's panel), where it is changed, exported,
 * marked as invoiced or deleted. New bases are made on a finished work order or a project (or from Ekonomi's
 * Ofakturerad tid), and with invoicing on Nytt fakturaunderlag (top right) opens an empty basis at once, saved at its first
 * change – the one way to start an invoice (Lika är rätt, 2026-11-14). Markera flera (0.99.27): the drafts have a box and can be removed
 * from the list; an invoiced basis is locked and has none. The server decides who sees what (Offerter – läsa and the job's or project's own right).
 */
type Page = InvoiceBasisPage & { denied?: boolean };
const DENIED: Page = { items: [], total: 0, page: 1, pageSize: 25, hasMore: false, canEdit: false, denied: true };
const SCOPES: readonly WorkListScope[] = ["mine", "all"];
const SORT_OPTIONS = listSortOptions(INVOICE_BASIS_SORTS);
/** Rader's columns from md: Underlag, Status, Summa exkl. moms, Öppna. */
const BASIS_GRID = "@2xl:grid-cols-[minmax(0,1fr)_10rem_8rem_2.5rem]";

function BasisStatusPill({ item, column = false }: { item: InvoiceBasisRow; column?: boolean }) {
  return <span className={cn("inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium", column && PILL_FIXED_WIDTH_MD, indicatorBadge(statusTone(item.status)))}>{invoiceBasisStatusText(item, invoiceDay)}</span>;
}

export function InvoiceBasesList({ personId = "", projects = [] }: { personId?: string; /** For a new basis that may choose its project. */ projects?: ProjectItem[] }) {
  // Mina / Alla (Alla first, as before), the sort and Rader | Kort remembered per person on the device.
  const prefs = useListPrefs("invoice-bases", personId, { sorts: INVOICE_BASIS_SORTS, scopes: SCOPES, scope: "all" });
  const scope = prefs.scope ?? "all";
  const [filter, setFilter] = useAddressEntryState<InvoiceBasisFilter>("invoice-bases.filter", "filter", (raw) => allowedFilter(raw, INVOICE_BASIS_FILTERS), "all");
  const [query, setQuery] = useEntryState("invoice-bases.q", "");
  // The basis the address names (lib/invoice-basis/address.ts, 2026-12-07) opens over the list, as Fakturor opens its invoice: a row
  // is a link to it, so a reload, a direct link and a new tab open the same basis. Stäng closes it here at once, and the page takes
  // its id out of the address; a new basis takes its id into the address once it is saved.
  const searchParams = useSearchParams();
  const wanted = basisIdOf(searchParams);
  const [target, setTarget] = useState<InvoiceBasisTarget | null>(() => wanted ? { id: wanted } : null);
  const [seen, setSeen] = useState(wanted);
  if (wanted !== seen) { setSeen(wanted); setTarget(wanted ? { id: wanted } : null); }
  const hrefOf = (id: string) => basisHref(id, { from: searchParams });
  const params = (page: number) => new URLSearchParams({ list: "1", status: filter, page: String(page), sort: prefs.sort, ...(scope === "mine" ? { mine: "1" } : {}), ...(query.trim() ? { q: query.trim() } : {}), ...(page === 1 ? { counts: "1" } : {}) });
  const key = `/api/invoice-bases?${params(1)}`;
  const read = useWorkspaceData<Page>(key, (signal) => api<Page>(key, { cache: "no-store", signal }).catch((cause: unknown) => { if (isDenied(cause)) return DENIED; throw cause; }), { keepPrevious: true, delayMs: query ? 250 : 0, merge: keepLoadedPages });
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreError, setMoreError] = useState("");
  const items = read.data?.items ?? (read.error ? [] : null);
  const meta = read.data ? { total: read.data.total, page: read.data.page, hasMore: read.data.items.length < read.data.total } : { total: 0, page: 1, hasMore: false };
  const counts = read.data?.counts ?? null;
  const busy = read.fetching || moreBusy;
  const error = moreError || read.error;
  const native = useNativeMode();
  const invoicing = useInvoicingState();
  useNativeTopBar(native ? { title: "Fakturaunderlag",
    add: invoicing.on && invoicing.canEdit ? { label: "Nytt fakturaunderlag", onClick: () => setTarget({ blank: { request: standaloneRequest } }), testId: "invoice-bases-new" } : null } : null);
  const more = async () => {
    setMoreBusy(true);
    try {
      const result = await api<Page>(`/api/invoice-bases?${params(meta.page + 1)}`, { cache: "no-store" });
      read.mutate((current) => current ? { ...result, counts: current.counts, items: [...current.items, ...result.items.filter((item) => !current.items.some((seen) => seen.id === item.id))] } : result);
      setMoreError("");
    } catch (cause) { setMoreError((cause as Error).message); } finally { setMoreBusy(false); }
  };
  const [confirm, confirmElement] = useConfirm();
  const basisName = (item: InvoiceBasisRow) => [item.label, item.title].filter(Boolean).join(" ");
  const list = useListMarks({ items: items ?? [], idOf: (item) => item.id, nameOf: basisName, can: (item) => Boolean(read.data?.canEdit) && item.status === "DRAFT" });
  const { marked } = list;
  const removeMarked = () => list.run({ confirm, noun: ["underlag", "underlag"], gender: "ett", after: (removed) => { read.mutate(withoutRows(removed)); return read.reload(); },
    question: marked.length === 1 ? { title: `Ta bort ${marked[0].label}?`, message: "Underlaget tas bort och allt det tog med – tid, material och utgifter – kan tas med i ett nytt underlag. Numret används inte igen.", confirmLabel: "Ta bort underlaget", tone: "danger" }
      : { title: `Ta bort ${marked.length} underlag?`, message: "Underlagen tas bort och allt de tog med – tid, material och utgifter – kan tas med i nya underlag. Numren används inte igen.", list: markedNames(marked.map(basisName)), confirmLabel: "Ta bort underlagen", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => api("/api/invoice-bases", { method: "POST", body: JSON.stringify({ action: "delete", id }) })) });
  const marksHead = (cards: boolean) => listMarksHead({ marks: list.marks, testId: "invoice-bases", cards, actions: <MarkedButton danger reason={marked.length ? null : markFirst("underlag")} busy={list.busy} onClick={() => void removeMarked()} testId="invoice-bases-remove-marked">Ta bort</MarkedButton> });
  const modal = <InvoiceBasisModal target={target} open={Boolean(target)} projects={projects} addressed onClose={() => setTarget(null)} onChanged={() => void read.reload()} />;
  if (read.data?.denied) return <div className="space-y-5" data-testid="invoice-bases-list"><PageHeader title="Fakturaunderlag" /><NoAccess /></div>;
  // In the app (mobilresan 2026-11-18): Fakturor | Fakturaunderlag as a segmented control, + Nytt fakturaunderlag in the top bar,
  // the app's search and Filter row, and rows like Jobb's.
  if (native) return <div className="space-y-2" data-testid="invoice-bases-list" data-view="native" data-scope={scope}>
    <PageHeader title="Fakturaunderlag" />
    {invoicing.on ? <InvoicingSwitch current="bases" /> : null}
    {error ? <p role="alert" className="notice text-destructive">{error}</p> : null}
    <ListFilterBar testId="invoice-bases"
      scope={{ value: scope, scopes: SCOPES, onChange: prefs.setScope }}
      chips={{ label: "Status", chips: INVOICE_BASIS_FILTERS.map((value) => ({ value, label: INVOICE_BASIS_FILTER_LABELS[value], count: counts?.[value] ?? null })), value: filter, onChange: setFilter }}
      search={{ label: "Sök fakturaunderlag", placeholder: "Sök", value: query, onChange: setQuery }}
      sort={{ value: prefs.sort, options: SORT_OPTIONS, onChange: prefs.setSort }} />
    {!items ? <ListSkeleton rows={6} label="Hämtar fakturaunderlag…" testId="invoice-bases-loading" />
      : <ListGroup title={`${meta.total} ${meta.total === 1 ? "underlag" : "underlag"}`} testId="invoice-bases-native-rows">
        {items.length ? items.map((item) => <ListRow key={item.id} type="quote" icon={Receipt} title={item.title} href={hrefOf(item.id)} testId="invoice-bases-native-row"
          subtitle={[item.label, item.customerName, `${formatSek(item.net)} kr`].filter(Boolean).join(" · ")}
          pill={{ label: invoiceBasisStatusText(item, invoiceDay), tone: statusTone(item.status) }} />)
          : <ListEmpty>{filter === "all" && !query && scope === "all" ? "Inga fakturaunderlag än. Du skapar ett på en färdig arbetsorder eller ett projekt." : "Inget matchar urvalet. Ändra filter eller sökning."}</ListEmpty>}
      </ListGroup>}
    {items ? <ShowMore native shown={items.length} total={meta.total} hasMore={meta.hasMore} busy={busy} onMore={() => void more()} testId="invoice-bases-more" /> : null}
    {modal}
  </div>;
  // Lista med förhandsvisning (2026-12-13): the shared frame; the row gives the name and the marks while the rest is read.
  const pane = (open: ListSplitPane) => { const item = items?.find((row) => hrefOf(row.id) === open.href); return <InvoiceBasisPreview open={open} known={item ? { title: item.title, badges: <BasisStatusPill item={item} /> } : undefined} />; };
  return <ListSplit list="invoice_bases" personId={personId} pane={pane}><div className="space-y-5" data-testid="invoice-bases-list" data-view={prefs.view} data-scope={scope}>
    {confirmElement}
    <PageHeader title="Fakturaunderlag" description="Beloppen är exklusive moms. Fakturerat betyder att underlaget har fakturerats i Workflow eller markerats som fakturerat någon annanstans." actions={CustomerInvoicesLink ? <CustomerInvoicesLink onNew={(start) => setTarget({ blank: start })} /> : undefined} />
    {error ? <p role="alert" className="notice text-destructive">{error}</p> : null}
    <ListFilterBar testId="invoice-bases"
      scope={{ value: scope, scopes: SCOPES, onChange: prefs.setScope }}
      chips={{ label: "Status", chips: INVOICE_BASIS_FILTERS.map((value) => ({ value, label: INVOICE_BASIS_FILTER_LABELS[value], count: counts?.[value] ?? null })), value: filter, onChange: setFilter }}
      search={{ label: "Sök fakturaunderlag", placeholder: "Sök rubrik, kund, projekt eller nummer (F-12)", value: query, onChange: setQuery }}
      sort={{ value: prefs.sort, options: SORT_OPTIONS, onChange: prefs.setSort }}
      view={{ value: prefs.view, onChange: prefs.setView }} />
    {!items ? <DelayedSkeleton testId="invoice-bases-loading"><div className="rounded-xl border bg-card px-3.5 py-3"><RowsSkeleton rows={7} label="Hämtar fakturaunderlag…" /></div></DelayedSkeleton>
      : !items.length ? (filter === "all" && !query && scope === "all"
        ? <Empty title="Inga fakturaunderlag än" description="Du skapar ett underlag på en färdig arbetsorder eller ett projekt." />
        : <div className="notice">Inget matchar urvalet. Ändra filter eller sökning.</div>)
      : <>
        {prefs.view === "cards" ? <ListCardGrid testId="invoice-bases-cards" busy={busy} marks={marksHead(true)}>{items.map((item) => <ListCard key={item.id} testId="invoice-bases-card" href={hrefOf(item.id)} data={{ "data-basis-id": item.id }} mark={<MarkBox card marks={list.marks} id={item.id} name={item.title} />}
          icon={<AreaIcon area="quote" icon={Receipt} />} title={item.title} subtitle={[item.label, item.customerName].filter(Boolean).join(" · ")}
          badges={<BasisStatusPill item={item} />}
          facts={[
            item.subjectTitle ? { icon: FolderKanban, label: item.scope === "project" ? "Projekt" : "Arbetsorder", value: item.subjectTitle } : null,
            { icon: Wallet, label: "Summa exkl. moms", value: <span className="tabular-nums">{formatSek(item.net)} kr exkl. moms{item.unpriced ? ` · ${item.unpriced} utan pris` : ""}</span> },
          ]} />)}</ListCardGrid>
        : <ListTable fluid label="Fakturaunderlag" busy={busy} testId="invoice-bases-table" grid={BASIS_GRID}
          columns={[{ label: "Underlag" }, { label: "Status" }, { label: "Summa exkl. moms", className: "text-right" }, LIST_OPEN_COLUMN]} marks={marksHead(false)}>{items.map((item) => <MarkRow key={item.id} marks={list.marks} id={item.id} name={item.title}><ListTableLink grid={BASIS_GRID} href={hrefOf(item.id)} data-testid="invoice-bases-row" data-basis-id={item.id} scroll={false}>
            <span role="cell" className="flex min-w-0 items-center gap-3">
              <AreaIcon area="quote" icon={Receipt} />
              <span className="min-w-0"><span className="block truncate font-semibold">{item.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{[item.label, item.customerName, item.subjectTitle].filter(Boolean).join(" · ")}</span></span>
            </span>
            <span role="cell" className="@max-2xl:order-3"><BasisStatusPill item={item} column /></span>
            <span role="cell" className="text-right tabular-nums @max-2xl:order-2">{formatSek(item.net)} kr{item.unpriced ? <span className="block text-xs text-muted-foreground">{item.unpriced} utan pris</span> : null}</span>
            <span role="cell" className="hidden justify-end @2xl:flex"><RowChevron /></span>
          </ListTableLink></MarkRow>)}</ListTable>}
        {/* Visa fler (släpp C): the one footer of every list (ShowMore), as Arbetsordrar. */}
        <ShowMore always shown={items.length} total={meta.total} hasMore={meta.hasMore} busy={busy} onMore={() => void more()} testId="invoice-bases-more" />
      </>}
    {modal}
  </div></ListSplit>;
}
