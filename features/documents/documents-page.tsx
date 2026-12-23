"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { CalendarClock, Factory, MapPinHouse, Pencil, RotateCcw, Trash2, Upload, UserRound, Users, FileDown, File } from "lucide-react";
import { AreaIcon } from "@/components/area-icon";
import { DropHint, dropAreaClass, useFileDrop } from "@/components/file-drop";
import { useEntryState } from "@/components/history-nav";
import { ListCard, ListCardGrid, ListFilterBar, ListTable, useListPrefs } from "@/components/list-filter-bar";
import { useListPreviewOn } from "@/components/list-preview";
import { ListPreviewPane } from "@/components/list-preview-pane";
import { ListSplit, type ListSplitPane } from "@/components/list-split";
import { useListSplit } from "@/components/list-split-context";
import { ListEmpty, ListGroup, ListRow, NativeLargeTitle, NativePage, useNativeTopBar } from "@/components/native";
import { PageHeader } from "@/components/page-shell";
import { DelayedSkeleton } from "@/components/skeleton";
import { Button } from "@/components/ui/button";

import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { Empty, RowsSkeleton, ShowMore } from "@/features/kfid/ui";
import { listMarksHead, MarkBox, MarkedButton, markFirst, markOne, MarkRow } from "@/components/list-marks";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";

import { removeEach } from "@/lib/kfid/bulk-selection";
import { announceRemoved } from "@/lib/workflow/shell-events";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { formatSwedish } from "@/lib/swedish-time";
import { useLoadEffect } from "@/lib/use-load-effect";
import { cn } from "@/lib/utils";
import { announce } from "@/lib/workflow/toast";
import { customerPlaceHref } from "@/lib/workflow/navigation";
import {
  DOCUMENT_FILTER_LABEL, DOCUMENT_FILTERS, DOCUMENT_PAGE, DOCUMENT_SORT_LABEL, DOCUMENT_SORTS, DOCUMENT_SOURCE_LABEL, DOCUMENT_SOURCES,
  documentAddressOf, documentKindLabel, documentOwnerHref, documentSizeLabel, documentWhereLine, type DocumentFilter, type DocumentSort, type DocumentSource, type DocumentView,
} from "@/lib/documents/model";
import { DOCUMENT_ACCEPT, DocumentScanPill, downloadDocument, downloadMarked, downloadReason, NativeDocumentRow, POLL_MS, POLL_TIMES, RenameDialog, uploadDocuments, type DocumentListing } from "./documents-panel";
import { useSearchText } from "@/components/use-search-text";

/**
 * Mer › Dokument (0.87.0): every document of the company's customers and their places in one list, built as the other lists
 * (docs/ui-system.md 2, Lista; the top as Kunder): PageHeader, the shared filter row – Alla | Väntar på virussökning | Papperskorg
 * with counts, the search, Kund and Anläggning, the sort and Rader | Kort – then rows or cards and Visa fler. A document is added on
 * the customer's or the place's tab Dokument, where it belongs; here it is found, downloaded, renamed, removed and restored. The
 * server decides every call (lib/documents/server.ts).
 * Dokument på maskinen (0.98.0): the machines' own documents are in the same list for whoever reads Underhåll, with the machine and
 * its place on the row (lib/documents/list-server.ts). Markera flera (2026-12-21): a box on every document and one Ladda ner, Byt
 * namn and Ta bort over the list (in the papperskorg Återställ and Ta bort för gott), also in the app. The filter Hör till (Kunder och maskiner | Kunder | Maskiner) and, for the
 * machines, Maskin narrow it. A machine's file has no papperskorg: Ta bort asks and removes it for good.
 */
type Facets = { customers: { id: string; name: string }[]; places: { id: string; name: string }[]; machines?: { id: string; name: string }[] };
const DAY = { dateStyle: "medium" } as const;
/** The table's columns from md (ListTable): Dokument, Hör till / Kund och anläggning, Status. */
const DOCUMENT_GRID = "md:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_6rem]";
const ownerHref = (item: DocumentView) => documentOwnerHref(item, customerPlaceHref);
const metaLine = (item: DocumentView) => [documentKindLabel(item.name), documentSizeLabel(item.size), item.uploadedBy, formatSwedish(item.createdAt, DAY)].filter(Boolean).join(" · ");
const whereLine = documentWhereLine;
/** On the customer's own page there is no customer to sort by. */
const CUSTOMER_SORTS: readonly DocumentSort[] = DOCUMENT_SORTS.filter((sort) => sort !== "customer");
/** Förhandsvisning (2026-12-19, punkt 3): the list's own address with the document is what the pane beside it shows. */
const previewHref = (item: DocumentView) => `/?view=documents&document=${encodeURIComponent(item.id)}`;

export function DocumentsPage({ personId, customer }: { personId: string;
  /**
   * Kundens dokument (2026-12-21): the same list as a tab of the customer's page – only that customer's files (its places' and
   * machines' too), without a heading of its own, Hör till and Kund – and here the files are uploaded, with the button or by dropping
   * them on the list. `readOnly`: the customer is in the papperskorg. `onChanged`: the number on the tab is read again.
   */
  customer?: { id: string; readOnly: boolean; /** Another part of the customer's page is open. */ away: boolean; onChanged: () => void } }) {
  const native = useNativeMode();
  const state = customer ? "customer.documents" : "documents";
  const sorts = customer ? CUSTOMER_SORTS : DOCUMENT_SORTS;
  const prefs = useListPrefs<DocumentSort>(customer ? "customer_documents" : "documents", personId, { sorts });
  const [filter, setFilter] = useEntryState<DocumentFilter>(`${state}.filter`, "all");
  const [query, setQuery] = useEntryState(`${state}.q`, "");
  const [chosenCustomer, setCustomerId] = useEntryState("documents.customer", "");
  const customerId = customer?.id ?? chosenCustomer;
  const [placeId, setPlaceId] = useEntryState(`${state}.place`, "");
  const [chosenSource, setSource] = useEntryState<DocumentSource>("documents.source", "all");
  const source: DocumentSource = customer ? "all" : chosenSource;
  const [machineId, setMachineId] = useEntryState("documents.machine", "");
  const search = useSearchText(query, 300);
  const [listing, setListing] = useState<DocumentListing | null>(null);
  const [facets, setFacets] = useState<Facets>({ customers: [], places: [] });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pages, setPages] = useState(1);
  const [renaming, setRenaming] = useState<DocumentView | null>(null);
  const [confirm, confirmElement] = useConfirm();

  const sort = prefs.sort as DocumentSort;
  const address = useCallback((upTo: number) => `/api/documents?${new URLSearchParams({
    filter, sort, limit: String(Math.min(100, upTo * DOCUMENT_PAGE)),
    ...(search ? { q: search } : {}), ...(source !== "all" ? { source } : {}),
    ...(source !== "machines" && customerId ? { customerId } : {}), ...(source !== "machines" && customerId && placeId ? { placeId } : {}),
    ...(source !== "customers" && machineId ? { machinePartId: machineId } : {}),
  })}`, [filter, sort, search, source, customerId, placeId, machineId]);
  const load = useCallback(async (upTo = 1) => {
    try { setListing(await api<DocumentListing>(address(upTo), { cache: "no-store" })); setError(""); }
    catch (cause) { setError((cause as Error).message); }
  }, [address]);
  useLoadEffect(load);
  const loadFacets = useCallback(async () => {
    try { setFacets(await api<Facets>(`/api/documents?facets=1${customerId ? `&customerId=${encodeURIComponent(customerId)}` : ""}`, { cache: "no-store" })); } catch { /* the filter stays as it was */ }
  }, [customerId]);
  useLoadEffect(loadFacets);
  const more = () => { const next = pages + 1; setPages(next); void load(next); };

  /** `gone`: the document left the list, so the pane beside it closes if it shows it. */
  const act = async (run: () => Promise<unknown>, done: string, undo?: () => void, gone?: string) => {
    setBusy(true);
    try { await run(); if (gone) announceRemoved([gone]); announce(done, false, undo ? [{ label: "Ångra", run: undo }] : undefined); }
    catch (cause) { announce((cause as Error).message, true); }
    finally { setBusy(false); await load(pages); void loadFacets(); customer?.onChanged(); }
  };
  const restore = (item: DocumentView) => act(() => api(`/api/documents/${encodeURIComponent(item.id)}`, { method: "PATCH", body: JSON.stringify({ action: "restore" }) }), "Dokumentet är återställt.", undefined, item.id);
  /** True when the document went (the pane beside the list then closes); false when the question was answered Avbryt. */
  const trash = async (item: DocumentView) => {
    // A machine's document has no papperskorg: the question says it goes for good (as on the machine's tab).
    if (item.machinePartId) {
      if (!(await confirm({ title: "Ta bort dokumentet?", message: `${item.name} tas bort från maskinen för gott. Det går inte att ångra.`, confirmLabel: "Ta bort", tone: "danger" }))) return false;
      await act(() => api(documentAddressOf(item), { method: "DELETE" }), "Dokumentet togs bort.", undefined, item.id);
      return true;
    }
    if (!(await confirm({ title: "Flytta dokumentet till papperskorgen?", message: `${item.name} kan återställas från papperskorgen.`, confirmLabel: "Flytta till papperskorgen", tone: "danger" }))) return false;
    await act(() => api(`/api/documents/${encodeURIComponent(item.id)}`, { method: "DELETE" }), "Dokumentet ligger i papperskorgen.", () => void restore(item), item.id);
    return true;
  };
  const purge = async (item: DocumentView) => {
    if (!(await confirm({ title: "Ta bort dokumentet för gott?", message: `${item.name} och filen tas bort. Det går inte att ångra.`, confirmLabel: "Ta bort för gott", tone: "danger" }))) return false;
    await act(() => api(`/api/documents/${encodeURIComponent(item.id)}?permanent=1`, { method: "DELETE" }), "Dokumentet är borttaget.", undefined, item.id);
    return true;
  };

  // A file that waits for the virus scan is read again a few times on the customer's page, where it was just uploaded, so its row turns
  // clean (or is removed) without a reload.
  const polls = useRef(0);
  const waiting = Boolean(customer && listing?.scan === "clamav" && listing.items.some((item) => item.scanStatus === "pending"));
  useEffect(() => {
    if (!waiting || polls.current >= POLL_TIMES) return;
    const timer = window.setTimeout(() => { polls.current += 1; void load(pages); }, POLL_MS);
    return () => window.clearTimeout(timer);
  }, [waiting, listing, load, pages]);
  const upload = async (files: readonly File[]) => {
    if (!customer || !files.length) return;
    setBusy(true);
    try { await uploadDocuments(files, { customerId: customer.id, placeId: null }); }
    catch (cause) { announce((cause as Error).message, true); }
    finally {
      polls.current = 0;
      setBusy(false);
      // The new file is seen at once: a search or a filter that would hide it is cleared.
      setFilter("all"); setQuery(""); setPlaceId("");
      await load(pages);
      customer.onChanged();
    }
  };
  const canEdit = Boolean(listing?.canEdit) && !customer?.readOnly;
  const chooser = useRef<HTMLInputElement | null>(null);
  const mayUpload = Boolean(customer) && canEdit;
  const { over, dropProps } = useFileDrop({ closed: !mayUpload || busy, onDrop: (files) => { if (mayUpload && !busy) void upload(files); } });
  /** Byt namn and Ta bort: the customers right on a customer's document, Underhåll's on a machine's. */
  const editable = (item: DocumentView) => item.machinePartId ? Boolean(listing?.canEditMachines) : canEdit;
  const shownFilter: DocumentFilter = canEdit ? filter : filter === "trash" ? "all" : filter;
  const items = listing?.items ?? [];
  const counts = listing?.counts;
  const chips = { label: "Visa dokument", value: shownFilter, onChange: (value: DocumentFilter) => { setFilter(value); setPages(1); }, testId: "documents-chips",
    chips: DOCUMENT_FILTERS.filter((key) => key !== "trash" || canEdit).map((key) => ({ value: key, label: DOCUMENT_FILTER_LABEL[key], count: counts ? key === "all" ? counts.all : key === "pending" ? counts.pending : counts.trash : null })) };
  const customerOptions = useMemo(() => [{ value: "", label: "Alla kunder" }, ...facets.customers.map((item) => ({ value: item.id, label: item.name }))], [facets.customers]);
  const placeOptions = useMemo(() => [{ value: "", label: "Alla anläggningar" }, ...facets.places.map((item) => ({ value: item.id, label: item.name }))], [facets.places]);
  const machineOptions = useMemo(() => [{ value: "", label: "Alla maskiner" }, ...(facets.machines ?? []).map((item) => ({ value: item.id, label: item.name }))], [facets.machines]);
  // Hör till only for whoever may see both kinds; without the machines (the demo, no right to Underhåll) the page is as before.
  const both = Boolean(listing?.sources?.customers && listing.sources.machines);
  const machinesOnly = Boolean(listing?.sources?.machines && !listing.sources.customers);
  const shownSource: DocumentSource = both ? source : machinesOnly ? "machines" : "customers";
  const extras = customer ? facets.places.length ? [{ key: "place", label: "Anläggning", value: placeId, options: placeOptions, onChange: (value: string) => { setPlaceId(value); setPages(1); }, testId: "documents-place" }] : [] : [
    ...(both ? [{ key: "source", label: "Hör till", value: source, options: DOCUMENT_SOURCES.map((value) => ({ value, label: DOCUMENT_SOURCE_LABEL[value] })),
      onChange: (value: string) => { setSource(value as DocumentSource); setMachineId(""); setPages(1); }, testId: "documents-source" }] : []),
    ...(shownSource !== "machines" ? [{ key: "customer", label: "Kund", value: customerId, options: customerOptions, onChange: (value: string) => { setCustomerId(value); setPlaceId(""); setPages(1); }, testId: "documents-customer" }] : []),
    ...(shownSource !== "machines" && customerId ? [{ key: "place", label: "Anläggning", value: placeId, options: placeOptions, onChange: (value: string) => { setPlaceId(value); setPages(1); }, testId: "documents-place" }] : []),
    ...(shownSource === "machines" ? [{ key: "machine", label: "Maskin", value: machineId, options: machineOptions, onChange: (value: string) => { setMachineId(value); setPages(1); }, testId: "documents-machine" }] : []),
  ];
  const filterBar = <ListFilterBar testId="documents-filter" label="Sök och filtrera dokument" chips={chips}
    search={{ label: "Sök dokument", placeholder: customer ? "Sök på namn eller anläggning" : listing?.sources?.machines ? "Sök på namn, kund, anläggning eller maskin" : "Sök på namn, kund eller anläggning", value: query, onChange: (value) => { setQuery(value); setPages(1); }, testId: "documents-search" }}
    extras={extras}
    sort={{ value: sort, options: sorts.map((value) => ({ value, label: DOCUMENT_SORT_LABEL[value] })), onChange: (value) => { prefs.setSort(value); setPages(1); } }}
    view={{ value: prefs.view, onChange: prefs.setView }} />;
  const filtered = customer ? Boolean(search || placeId) : Boolean(search || (shownSource !== "machines" && customerId) || (shownSource === "machines" && machineId) || (both && source !== "all"));
  const emptyText = filtered ? "Inget dokument matchar urvalet" : shownFilter === "trash" ? "Papperskorgen är tom" : shownFilter === "pending" ? "Inget väntar på virussökning" : "Inga dokument ännu";
  const rename = renaming ? <RenameDialog item={renaming} onClose={() => setRenaming(null)} onSaved={() => { setRenaming(null); void load(pages); }} /> : null;
  const inTrash = shownFilter === "trash";
  // Markera flera: the marked documents' buttons over the list. One alone is asked about in its own words.
  const list = useListMarks({ items, idOf: (item) => item.id, nameOf: (item) => item.name, can: (item) => inTrash ? canEdit || Boolean(listing?.canPurge) : item.downloadable || editable(item) });
  const { marked } = list;
  const manyOf = (work: (item: DocumentView) => Promise<unknown>) => (ids: string[]) => removeEach(ids, (id) => work(items.find((item) => item.id === id)!));
  const afterMany = async () => { await load(pages); void loadFacets(); };
  const names = markedNames(marked.map((item) => item.name));
  // One alone: its mark goes with it, also when it was the list's last row (Avbryt keeps it).
  const single = async (work: Promise<unknown>) => { if (await work !== false) list.marks.onChange([]); };
  const trashMarked = () => {
    if (marked.length === 1) return single(trash(marked[0]));
    const machines = marked.filter((item) => item.machinePartId).length;
    const question = machines === marked.length ? { title: `Ta bort ${marked.length} dokument?`, message: "Dokumenten tas bort från maskinerna för gott. Det går inte att ångra.", confirmLabel: "Ta bort" }
      : machines ? { title: `Ta bort ${marked.length} dokument?`, message: `Kundernas dokument hamnar i papperskorgen och kan återställas därifrån. ${machines === 1 ? "Maskinens dokument tas" : `Maskinernas ${machines} dokument tas`} bort för gott, och det går inte att ångra.`, confirmLabel: "Ta bort" }
      : { title: `Flytta ${marked.length} dokument till papperskorgen?`, message: "De kan återställas från papperskorgen.", confirmLabel: "Flytta till papperskorgen" };
    return list.run({ confirm, noun: ["dokument", "dokument"], gender: "ett", word: machines ? "remove" : "delete", after: afterMany, question: { ...question, list: names, tone: "danger" }, work: manyOf((item) => api(documentAddressOf(item), { method: "DELETE" })) });
  };
  const restoreMarked = () => marked.length === 1 ? single(restore(marked[0])) : list.run({ confirm, noun: ["dokument", "dokument"], gender: "ett", word: "restore", after: afterMany,
    question: { title: `Återställ ${marked.length} dokument?`, message: "De hamnar i listan igen.", list: names, confirmLabel: "Återställ" }, work: manyOf((item) => api(`/api/documents/${encodeURIComponent(item.id)}`, { method: "PATCH", body: JSON.stringify({ action: "restore" }) })) });
  const purgeMarked = () => marked.length === 1 ? single(purge(marked[0])) : list.run({ confirm, noun: ["dokument", "dokument"], gender: "ett", after: afterMany,
    question: { title: `Ta bort ${marked.length} dokument för gott?`, message: "Dokumenten och filerna tas bort. Det går inte att ångra.", list: names, confirmLabel: "Ta bort för gott", tone: "danger" }, work: manyOf((item) => api(`/api/documents/${encodeURIComponent(item.id)}?permanent=1`, { method: "DELETE" })) });
  const nothing = marked.length ? null : markFirst("dokument");
  const waits = busy || list.busy;
  const marksHead = (cards: boolean) => listMarksHead({ marks: list.marks, testId: "documents", cards, actions: inTrash ? <>
    {canEdit ? <MarkedButton icon={RotateCcw} reason={nothing} busy={waits} onClick={() => void restoreMarked()} testId="documents-restore-marked">Återställ</MarkedButton> : null}
    {listing?.canPurge ? <MarkedButton danger reason={nothing} busy={waits} onClick={() => void purgeMarked()} testId="documents-purge-marked">Ta bort för gott</MarkedButton> : null}
  </> : <>
    <MarkedButton icon={FileDown} reason={downloadReason(marked)} busy={waits} onClick={() => void downloadMarked(marked)} testId="documents-download-marked">Ladda ner</MarkedButton>
    {canEdit || listing?.canEditMachines ? <MarkedButton icon={Pencil} reason={markOne(marked.length, "ett dokument", "byta namn") ?? (marked.every(editable) ? null : "Du får inte byta namn på det här dokumentet.")} busy={waits}
      onClick={() => setRenaming(marked[0]!)} testId="documents-rename-marked">Byt namn</MarkedButton> : null}
    {canEdit || listing?.canEditMachines ? <MarkedButton danger reason={nothing ?? (marked.every(editable) ? null : "Du får inte ta bort alla de markerade dokumenten. Avmarkera de andra först.")} busy={waits} onClick={() => void trashMarked()} testId="documents-remove-marked">Ta bort</MarkedButton> : null}
  </> });

  const scanOff = listing?.scan === "off" ? <p className="text-xs text-muted-foreground" data-testid="document-scan-off">Virussökning är inte påslagen på den här installationen. Filerna märks Inte virussökt.</p> : null;

  if (native) return <NativePage testId="native-documents">
    {confirmElement}{rename}
    <NativeDocumentsTop />
    {filterBar}
    {error && !listing ? <ListGroup><ListEmpty><span className="text-destructive" role="alert">{error}</span></ListEmpty></ListGroup>
      : !listing ? <ListGroup><ListEmpty>Hämtar dokumenten…</ListEmpty></ListGroup>
      : !items.length ? <ListGroup testId="documents-empty"><ListEmpty>{emptyText}.</ListEmpty></ListGroup>
      // A document has no screen of its own in the app, so the boxes and the head are here too; a tap on the row downloads.
      : <ListGroup testId="documents-list" footer={listing.scan === "off" ? "Virussökning är inte påslagen. Filerna märks Inte virussökt." : undefined}>{marksHead(false)}{items.map((item) => <NativeDocumentRow key={item.id} item={item} marks={list.marks}
        subtitle={[whereLine(item), formatSwedish(item.createdAt, DAY)].filter(Boolean).join(" · ")} onClick={inTrash ? undefined : () => downloadDocument(item)} />)}</ListGroup>}
    {listing && items.length < listing.total ? <ListGroup><ListRow title={<span className="text-primary">Visa fler dokument</span>} chevron={false} onClick={more} testId="documents-more" /></ListGroup> : null}
  </NativePage>;

  // Förhandsvisning (2026-12-19, punkt 3: "Uppgifter och knappar"): a press on a row or a card shows the document beside the
  // list – what it is, where it belongs, Ladda ner, Byt namn and Ta bort. Without the pane the name downloads and the card opens the
  // customer or the machine, as before.
  const pane = (open: ListSplitPane) => <DocumentPreview open={open} onCustomerPage={Boolean(customer)} item={items.find((item) => previewHref(item) === open.href) ?? null} loaded={Boolean(listing)}
    inTrash={inTrash} editable={(item) => editable(item)} canEdit={canEdit} canPurge={Boolean(listing?.canPurge)} busy={busy}
    onRename={setRenaming} onTrash={(item) => void trash(item).then((gone) => { if (gone) open.onClose(); })} onRestore={(item) => void restore(item).then(open.onClose)}
    onPurge={(item) => void purge(item).then((gone) => { if (gone) open.onClose(); })} />;
  // On the customer's page a row says only the place (or the machine): the customer is the page's own.
  const placeOf = (item: DocumentView) => customer ? item.machinePartId ? whereLine(item) : item.placeName ?? "" : whereLine(item);
  const page = <div className={cn("space-y-5", customer && dropAreaClass(over, !mayUpload || busy, "-m-2 p-1.5"))} data-testid={customer ? "customer-document-list" : "documents-page"} data-view={prefs.view} data-drag-over={over ? "" : undefined} {...(mayUpload ? dropProps : {})}>
    {confirmElement}{rename}
    {customer ? <div className="flex min-h-[var(--control-h)] flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p className="min-w-0 max-w-prose text-sm text-muted-foreground">Kundens ritningar, intyg, avtal och andra filer, också de som hör till en plats. En fil kan laddas ner när virussökningen är klar.</p>
      {mayUpload ? <span className="flex items-center gap-2">
        {busy ? null : <DropHint over={over} what="filer" testId="document-drop-hint" />}
        <input ref={chooser} type="file" multiple accept={DOCUMENT_ACCEPT} className="sr-only" tabIndex={-1} aria-label="Välj filer att ladda upp" data-testid="document-file-input"
          onChange={(event) => { const files = [...(event.target.files ?? [])]; void upload(files).then(() => { if (chooser.current) chooser.current.value = ""; }); }} />
        <Button type="button" variant="outline" disabled={busy} onClick={() => chooser.current?.click()} data-testid="document-upload"><Upload aria-hidden="true" />{busy ? "Laddar upp…" : "Ladda upp"}</Button>
      </span> : null}
    </div> : <PageHeader title="Dokument" description={listing?.sources?.machines
      ? "Kundernas, anläggningarnas och maskinernas dokument. Ladda upp nya på kundens sida, vid en plats eller under Dokument på maskinen."
      : "Kundernas och anläggningarnas dokument. Ladda upp nya på kundens sida eller vid en plats."} />}
    {error ? <p className="notice text-destructive" role="alert">{error}</p> : null}
    {filterBar}
    {!listing ? <DelayedSkeleton testId="documents-loading"><div className="rounded-xl border bg-card px-3.5 py-3"><RowsSkeleton rows={5} label="Hämtar dokumenten…" /></div></DelayedSkeleton>
      : !items.length ? (filtered
        ? <div className="notice" data-testid="documents-empty">Inget matchar urvalet. Ändra filter eller sökning.</div>
        : customer && !inTrash ? <div className="rounded-xl border bg-card" data-testid="documents-empty"><Empty title={emptyText}
          description={shownFilter === "pending" ? "Alla filer är genomsökta." : canEdit ? "Ladda upp ritningar, intyg, avtal och andra filer som hör till kunden." : "Kunden har inga dokument ännu."} /></div>
        : <div className="rounded-xl border bg-card" data-testid="documents-empty"><Empty title={emptyText}
          description={inTrash ? "Ett kunddokument som tas bort hamnar här och kan återställas." : shownSource === "machines" ? "Dokument laddas upp under Dokument på maskinens sida i Underhåll." : "Dokument laddas upp under Dokument på kundens sida eller vid en plats i anläggningsträdet."}>
          {inTrash ? null : shownSource === "machines" ? <Button asChild variant="outline"><Link href="/?view=maintenance"><Factory aria-hidden="true" />Öppna Underhåll</Link></Button>
            : <Button asChild variant="outline"><Link href="/?view=customers"><Users aria-hidden="true" />Öppna Kunder</Link></Button>}
        </Empty></div>)
      : prefs.view === "cards" ? <ListCardGrid testId="documents-cards" marks={marksHead(true)}>{items.map((item) => <PreviewOn key={item.id}>{(previewing) => <ListCard testId={`document-row-${item.id}`}
          // Without the preview the card on the customer's own page opens nothing: it would otherwise lead to the page it stands on.
          {...(previewing ? { href: previewHref(item), action: "Visa" } : customer ? {} : { href: ownerHref(item), action: item.machinePartId ? "Öppna maskinen" : "Öppna kunden" })}
          mark={<MarkBox card marks={list.marks} id={item.id} name={item.name} />}
          icon={<AreaIcon area="tools" icon={File} />} title={item.name} subtitle={customer ? [documentKindLabel(item.name), documentSizeLabel(item.size)].filter(Boolean).join(" · ") : whereLine(item)}
          badges={<DocumentScanPill item={item} />}
          facts={[{ icon: UserRound, label: "Uppladdad av", value: item.uploadedBy }, { icon: CalendarClock, label: "Uppladdad", value: formatSwedish(item.createdAt, DAY) },
            ...(item.machinePartId ? [{ icon: Factory, label: "Maskin", value: item.machineName ?? "" }, ...(item.machinePlaceName ? [{ icon: MapPinHouse, label: "Plats", value: item.machinePlaceName }] : [])]
              : item.placeName ? [{ icon: MapPinHouse, label: "Anläggning", value: item.placeName }] : [])]} />}</PreviewOn>)}</ListCardGrid>
      // The shared table (ärende #51): the heading row in the lists' grey. A row is no link (its name downloads), so it has no hover.
      : <ListTable label="Dokument" testId="documents-table" grid={DOCUMENT_GRID} columns={[{ label: "Dokument" }, { label: customer ? "Anläggning" : listing.sources?.machines ? "Hör till" : "Kund och anläggning" }, { label: "Status" }]} marks={marksHead(false)}>
        {items.map((item) => <MarkRow key={item.id} marks={list.marks} id={item.id} name={item.name}><DocumentRowFrame item={item} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3 text-sm ${DOCUMENT_GRID}`}>
          <span role="cell" className="flex min-w-0 items-center gap-3">
            <AreaIcon area="tools" icon={File} />
            <span className="min-w-0">
              <DocumentName item={item} inTrash={inTrash} />
              <span className="block truncate text-xs text-muted-foreground">{metaLine(item)}</span>
              {placeOf(item) ? <span className="block truncate text-xs text-muted-foreground md:hidden"><Link className="tap-above hover:text-primary hover:underline" href={ownerHref(item)}>{placeOf(item)}</Link></span> : null}
            </span>
          </span>
          <span role="cell" className="truncate text-xs max-md:hidden">{placeOf(item) ? <Link className="tap-above hover:text-primary hover:underline" href={ownerHref(item)} data-testid={item.machinePartId ? "document-machine" : customer ? "document-place" : "document-customer"}>{placeOf(item)}</Link> : <span className="text-muted-foreground">–</span>}</span>
          <span role="cell"><DocumentScanPill item={item} /></span>
        </DocumentRowFrame></MarkRow>)}
      </ListTable>}
    {listing && items.length ? <ShowMore always shown={items.length} total={listing.total} onMore={more} label="Visa fler dokument" noun="dokument" testId="documents-more" /> : null}
    {scanOff}
  </div>;
  return <ListSplit list="documents" listAway={customer?.away} personId={personId} pane={pane}>{page}</ListSplit>;
}

/** Whether a press shows the document beside the list now (components/list-preview.tsx), for the row's and the card's own link. */
function PreviewOn({ children }: { children: (previewing: boolean) => ReactNode }) {
  return <>{children(useListPreviewOn())}</>;
}

/** A row of the table: beside the preview the row of the document shown is marked and keeps its place (as ListTableLink's). */
function DocumentRowFrame({ item, className, children }: { item: DocumentView; className: string; children: ReactNode }) {
  const split = useListSplit();
  const href = previewHref(item);
  // With the preview on the name covers the row (as Rapportarkivet's); the customer's link lies over it.
  const pressable = useListPreviewOn();
  return <div role="row" className={cn(className, pressable && "tap-card hover:bg-[var(--surface-hover)] has-[a.stretched-link:focus-visible]:ring-2 has-[a.stretched-link:focus-visible]:ring-inset has-[a.stretched-link:focus-visible]:ring-ring")} data-testid={`document-row-${item.id}`} data-work-key={href} data-open-beside={split.openHref === href || undefined}>{children}</div>;
}

/**
 * The document's name: with the preview on it shows the document beside the list (a link the list takes, components/list-split.tsx);
 * without it the name downloads the file as before, and in the papperskorg it is only the name.
 */
function DocumentName({ item, inTrash }: { item: DocumentView; inTrash: boolean }) {
  const previewing = useListPreviewOn();
  const className = "block max-w-full truncate text-left font-semibold hover:text-primary hover:underline";
  if (previewing) return <Link href={previewHref(item)} className="stretched-link block max-w-full truncate text-left font-semibold outline-none hover:text-primary" data-testid="document-name"
    // Ctrl, Shift or the middle button leave the list's pane out: the name then downloads, as without the preview.
    onClick={(event) => { if (event.defaultPrevented) return; event.preventDefault(); if (!inTrash) downloadDocument(item); }}>{item.name}</Link>;
  return item.downloadable && !inTrash ? <button type="button" className={className} onClick={() => downloadDocument(item)} data-testid="document-name">{item.name}</button>
    : <span className="block truncate font-semibold" data-testid="document-name">{item.name}</span>;
}

/** The pane beside the list: the document's name and status, what it is and where it belongs, and its buttons (ListPreviewPane). */
function DocumentPreview({ open, onCustomerPage, item, loaded, inTrash, editable, canEdit, canPurge, busy, onRename, onTrash, onRestore, onPurge }: {
  open: ListSplitPane; /** The customer's own page: the customer is not said, and only a place or a machine has somewhere to open. */ onCustomerPage: boolean; item: DocumentView | null; loaded: boolean; inTrash: boolean; editable: (item: DocumentView) => boolean; canEdit: boolean; canPurge: boolean; busy: boolean;
  onRename: (item: DocumentView) => void; onTrash: (item: DocumentView) => void; onRestore: (item: DocumentView) => void; onPurge: (item: DocumentView) => void;
}) {
  if (!item) return <ListPreviewPane kind="Dokument" title="Dokument" href={onCustomerPage ? undefined : "/?view=documents"} focusKey={open.focusKey} onClose={open.onClose} testId="document-preview"
    loading={loaded ? undefined : "Hämtar dokumentet…"} error={loaded ? "Dokumentet finns inte i listan längre. Ändra filter eller sökning." : undefined} />;
  const where = onCustomerPage && !item.machinePartId ? item.placeName ?? "" : whereLine(item);
  const owner = where ? <Link className="text-primary hover:underline" href={ownerHref(item)} data-testid="document-preview-owner">{where}</Link> : "–";
  const controls = <div className="flex flex-wrap items-center gap-2" data-testid="document-preview-actions">
    {inTrash ? <>
      {canEdit ? <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onRestore(item)} data-testid="document-preview-restore"><RotateCcw aria-hidden="true" />Återställ</Button> : null}
      {canPurge ? <Button type="button" size="sm" variant="outline" disabled={busy} className="text-destructive" onClick={() => onPurge(item)} data-testid="document-preview-purge"><Trash2 aria-hidden="true" />Ta bort för gott</Button> : null}
    </> : <>
      <Button type="button" size="sm" disabled={!item.downloadable} onClick={() => downloadDocument(item)} data-testid="document-preview-download"><FileDown aria-hidden="true" />Ladda ner</Button>
      {editable(item) ? <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onRename(item)} data-testid="document-preview-rename"><Pencil aria-hidden="true" />Byt namn</Button> : null}
      {editable(item) ? <Button type="button" size="sm" variant="outline" disabled={busy} className="text-destructive" onClick={() => onTrash(item)} data-testid="document-preview-remove"><Trash2 aria-hidden="true" />Ta bort</Button> : null}
    </>}
  </div>;
  return <ListPreviewPane kind="Dokument" title={item.name} href={where ? ownerHref(item) : undefined} focusKey={open.focusKey} onClose={open.onClose} testId="document-preview"
    badges={<DocumentScanPill item={item} />} controls={controls}
    facts={[
      { label: "Typ", value: documentKindLabel(item.name) || "–" },
      { label: "Storlek", value: documentSizeLabel(item.size) || "–" },
      { label: "Uppladdad av", value: item.uploadedBy || "–" },
      { label: "Uppladdad", value: formatSwedish(item.createdAt, DAY) },
      { label: item.machinePartId ? "Maskin" : onCustomerPage ? "Anläggning" : "Kund och anläggning", value: owner },
      item.machinePartId && item.machinePlaceName ? { label: "Plats", value: item.machinePlaceName } : null,
      inTrash && item.deletedAt ? { label: "I papperskorgen sedan", value: formatSwedish(item.deletedAt, DAY) } : null,
    ]} />;
}

/** Level 1 on a phone: the top bar's title and Mer as the way back. */
function NativeDocumentsTop() {
  useNativeTopBar({ title: "Dokument", back: { label: "Mer" } });
  return <NativeLargeTitle inBar>Dokument</NativeLargeTitle>;
}
