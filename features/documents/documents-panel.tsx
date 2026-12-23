"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Pencil, RotateCcw, Upload, FileDown, File } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { listMarksHead, markFirst, markOne, MarkBox, MarkedButton, type ListMarks } from "@/components/list-marks";
import { ListEmpty, ListGroup, ListRow } from "@/components/native";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { downloadEach } from "@/lib/download";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { cn } from "@/lib/utils";
import { DialogActions, Field, Modal, RowsSkeleton, ShowMore } from "@/features/kfid/ui";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { announce } from "@/lib/workflow/toast";
import { DropHint, dropAreaClass, useFileDrop } from "@/components/file-drop";
import { formatSwedish } from "@/lib/swedish-time";
import { useWorkspaceDataScope } from "@/features/kfid/use-workspace-data";
import { readWorkspaceCache, workspaceCacheNeedsRead, writeWorkspaceCache } from "@/lib/workflow/workspace-cache";
import { useLoadEffect } from "@/lib/use-load-effect";
import {
  DOCUMENT_SCAN_PILL, DOCUMENT_SCAN_TONE, documentAddresses, documentAddressOf, documentKindLabel, documentSizeLabel, isMachineOwner, type DocumentOwner, type DocumentView,
} from "@/lib/documents/model";

/**
 * Dokument (0.87.0): the documents of a place, a machine or a machine's owner as a part of its card (`variant="inline"`) and on level 1
 * on a phone (`"native"`, the app's rows; there also the customer's own). On a computer the customer's page has the whole list with
 * search and sort in its tab Dokument (./documents-page.tsx, 2026-12-21). Ladda upp top right of the card; a box per row, and Ladda ner, Byt namn and
 * Ta bort (to the papperskorg, with Ångra) once in the list's head. A file is downloaded only once the virus scan says it is clean; until then its row says so.
 * The server decides every call (lib/documents/server.ts); without the right to edit the buttons are simply not drawn.
 * Dokument på maskinen (0.98.0): with `machinePartId` the same list shows a machine's own documents (lib/documents/machine-server.ts);
 * there Ta bort removes the file for good after the question, since a machine's files have no papperskorg.
 */
export type DocumentListing = {
  items: DocumentView[]; total: number; page: number; pages: number; counts: { all: number; pending: number; trash: number }; canEdit: boolean; canPurge?: boolean; scan: "clamav" | "off";
  /** Mer › Dokument (0.98.0): Byt namn and Ta bort on a machine's row, and which kinds the person may see (absent in the demo). */
  canEditMachines?: boolean; sources?: { customers: boolean; machines: boolean };
};

export const DOCUMENT_ACCEPT = ".jpg,.jpeg,.png,.webp,.pdf,.txt,.docx,.xlsx";
const DAY = { dateStyle: "medium" } as const;
/** How often a list with a waiting file is read again, and how many times. */
export const POLL_MS = 4000;
export const POLL_TIMES = 15;

export function documentMeta(item: DocumentView, options: { place?: boolean; customer?: boolean } = {}) {
  return [documentKindLabel(item.name), documentSizeLabel(item.size), options.customer ? item.customerName : "", options.place && item.placeName ? item.placeName : "", item.uploadedBy, formatSwedish(item.createdAt, DAY)].filter(Boolean).join(" · ");
}

/** The scan's pill, shown only when the file is not simply clean. */
export function DocumentScanPill({ item }: { item: DocumentView }) {
  if (item.scanStatus === "clean") return null;
  return <Badge variant="outline" className={indicatorBadge(DOCUMENT_SCAN_TONE[item.scanStatus])} title={item.scanLabel} data-testid="document-scan">{DOCUMENT_SCAN_PILL[item.scanStatus]}</Badge>;
}

/** Ladda ner: the browser fetches the file itself (an attachment, never shown in the page). */
export function downloadDocument(item: DocumentView) {
  if (!item.href) {
    announce(item.scanStatus === "infected" ? "Filen innehöll skadlig kod och har tagits bort." : item.scanStatus === "pending" ? "Filen väntar på virussökning och kan laddas ner när den är klar." : "Filen kan inte laddas ner här.", true);
    return;
  }
  const link = document.createElement("a");
  link.href = item.href;
  link.download = item.name;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** Why Ladda ner waits: nothing marked, or a marked file that cannot be downloaded (the scan). */
export const downloadReason = (marked: readonly DocumentView[]) => !marked.length ? markFirst("dokument") : marked.every((item) => item.downloadable && item.href) ? null
  : marked.length === 1 ? "Dokumentet kan inte laddas ner." : "Ett av de markerade dokumenten kan inte laddas ner. Avmarkera det först.";
export const downloadMarked = (marked: readonly DocumentView[]) => downloadEach(marked.map((item) => ({ href: item.href!, name: item.name })));

/** A document in the app's lists: its box before the row, and the row downloads the file. A list with nothing to mark has only the row. */
export function NativeDocumentRow({ item, marks, subtitle, onClick }: { item: DocumentView; marks: ListMarks; subtitle: string; onClick?: () => void }) {
  const boxes = marks.ids.length > 0;
  const row = <ListRow type="customer" icon={File} title={item.name} twoLines subtitle={subtitle} testId={`document-row-${item.id}`} className={boxes ? "min-w-0 flex-1 !pl-1" : undefined}
    pill={item.scanStatus === "clean" ? null : { label: DOCUMENT_SCAN_PILL[item.scanStatus], tone: DOCUMENT_SCAN_TONE[item.scanStatus] }} onClick={onClick} chevron={false} />;
  if (!boxes) return row;
  return <div className="flex items-center border-b last:border-b-0">{marks.ids.includes(item.id) ? <MarkBox marks={marks} id={item.id} name={item.name} /> : <span className="w-11 shrink-0" aria-hidden="true" />}{row}</div>;
}

/** Uploads the chosen files one at a time to a customer, a place or a machine, and says how it went. */
export async function uploadDocuments(files: readonly File[], target: DocumentOwner) {
  const addresses = documentAddresses(target);
  let waiting = 0, done = 0;
  for (const file of files) {
    const form = new FormData();
    for (const [key, value] of addresses.fields) form.set(key, value);
    form.set("file", file);
    const saved = await api<DocumentView>(addresses.upload, { method: "POST", body: form });
    done += 1;
    if (saved.scanStatus === "pending") waiting += 1;
    if (saved.scanStatus === "infected") announce(`${file.name} innehöll skadlig kod och togs bort.`, true);
  }
  if (done) announce(waiting ? `${done === 1 ? "Filen är uppladdad" : `${done} filer är uppladdade`} och virussöks. Den kan laddas ner när sökningen är klar.` : done === 1 ? "Filen är uppladdad." : `${done} filer är uppladdade.`);
}

/** The list of one customer (all its documents, with the place on each row), one place, or one machine. */
function useDocumentList(customerId: string, placeId: string | null, machinePartId: string | null) {
  const scope = useWorkspaceDataScope();
  const address = useCallback((upTo: number) => documentAddresses(machinePartId ? { machinePartId } : { customerId, placeId }).list(Math.min(100, upTo * 25)), [customerId, placeId, machinePartId]);
  // The latest list is kept in the workspace's memory (2026-12-14): a list opened again shows at once and is read again meanwhile.
  const [listing, setListing] = useState<DocumentListing | null>(() => readWorkspaceCache<DocumentListing>(scope, address(1))?.value ?? null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const load = useCallback(async (upTo = page) => {
    const key = address(upTo);
    try { const next = await api<DocumentListing>(key, { cache: "no-store" }); writeWorkspaceCache(scope, key, next); setListing(next); setError(""); }
    catch (cause) { setError((cause as Error).message); }
  }, [address, page, scope]);
  const open = useCallback(async () => { if (workspaceCacheNeedsRead(readWorkspaceCache(scope, address(page)))) await load(); }, [scope, address, page, load]);
  useLoadEffect(open);
  // A waiting file is read again a few times, so its row turns clean (or is removed) without a reload.
  const polls = useRef(0);
  const waiting = Boolean(listing?.items.some((item) => item.scanStatus === "pending")) && listing?.scan === "clamav";
  useEffect(() => {
    if (!waiting || polls.current >= POLL_TIMES) return;
    const timer = window.setTimeout(() => { polls.current += 1; void load(); }, POLL_MS);
    return () => window.clearTimeout(timer);
  }, [waiting, listing, load]);
  const more = () => { const next = page + 1; setPage(next); void load(next); };
  return { listing, error, load: () => { polls.current = 0; return load(); }, more };
}

export function DocumentsSection({ customerId = "", placeId = null, machinePartId = null, variant, readOnly = false, title = "Dokument", description, empty }: {
  /** The customer whose documents are shown (not with `machinePartId`). */
  customerId?: string;
  /** One place's documents; without it the customer's, with the place on each row. */
  placeId?: string | null;
  /** Dokument på maskinen (0.98.0): a machine's own documents instead of a customer's. */
  machinePartId?: string | null;
  variant: "inline" | "native";
  /** The customer is in the papperskorg: the documents are read, nothing is added or changed. */
  readOnly?: boolean;
  title?: string;
  description?: string;
  /** The words of an empty list ("Inga dokument här ännu." by default). */
  empty?: string;
}) {
  const owner: DocumentOwner = machinePartId ? { machinePartId } : { customerId, placeId };
  const machine = isMachineOwner(owner);
  const { listing, error, load, more } = useDocumentList(customerId, placeId, machinePartId);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<DocumentView | null>(null);
  const [confirm, confirmElement] = useConfirm();
  const chooser = useRef<HTMLInputElement | null>(null);
  const canEdit = Boolean(listing?.canEdit) && !readOnly;
  const items = listing?.items ?? [];
  const list = useListMarks({ items, idOf: (item) => item.id, nameOf: (item) => item.name, can: (item) => item.downloadable || canEdit });
  const { marked } = list;

  const upload = async (files: FileList | readonly File[] | null) => {
    if (!files?.length) return;
    setBusy(true);
    try { await uploadDocuments([...files], owner); }
    catch (cause) { announce((cause as Error).message, true); }
    finally { setBusy(false); await load(); }
  };
  const remove = async (item: DocumentView) => {
    // A machine's file has no papperskorg: the question says it goes for good.
    const question = machine
      ? { title: "Ta bort dokumentet?", message: `${item.name} tas bort från maskinen för gott. Det går inte att ångra.`, confirmLabel: "Ta bort", tone: "danger" as const }
      : { title: "Flytta dokumentet till papperskorgen?", message: `${item.name} kan återställas från papperskorgen under Mer › Dokument.`, confirmLabel: "Flytta till papperskorgen", tone: "danger" as const };
    if (!(await confirm(question))) return;
    setBusy(true);
    try {
      await api(documentAddressOf(item), { method: "DELETE" });
      if (machine) announce("Dokumentet togs bort.");
      else announce("Dokumentet ligger i papperskorgen.", false, [{ label: "Ångra", run: () => void restore(item) }]);
    } catch (cause) { announce((cause as Error).message, true); }
    finally { setBusy(false); await load(); }
  };
  const restore = async (item: DocumentView) => {
    try { await api(`/api/documents/${encodeURIComponent(item.id)}`, { method: "PATCH", body: JSON.stringify({ action: "restore" }) }); announce("Dokumentet är återställt."); }
    catch (cause) { announce((cause as Error).message, true); }
    finally { await load(); }
  };
  // One alone keeps its own question and Ångra.
  const removeMarked = () => marked.length === 1 ? remove(marked[0]!) : list.run({ confirm, noun: ["dokument", "dokument"], gender: "ett", word: machine ? "remove" : "delete", after: () => load(),
    question: { ...(machine ? { title: `Ta bort ${marked.length} dokument?`, message: "Dokumenten tas bort från maskinen för gott. Det går inte att ångra.", confirmLabel: "Ta bort" }
      : { title: `Flytta ${marked.length} dokument till papperskorgen?`, message: "De kan återställas från papperskorgen under Mer › Dokument.", confirmLabel: "Flytta till papperskorgen" }), list: markedNames(marked.map((item) => item.name)), tone: "danger" },
    work: (ids) => removeEach(ids, (id) => api(documentAddressOf(items.find((item) => item.id === id)!), { method: "DELETE" })) });
  const waits = busy || list.busy;
  const marksHead = listMarksHead({ marks: list.marks, testId: "documents-section", actions: <>
    <MarkedButton icon={FileDown} reason={downloadReason(marked)} busy={waits} onClick={() => void downloadMarked(marked)} testId="documents-section-download-marked">Ladda ner</MarkedButton>
    {canEdit ? <MarkedButton icon={Pencil} reason={markOne(marked.length, "ett dokument", "byta namn")} busy={waits} onClick={() => setRenaming(marked[0]!)} testId="documents-section-rename-marked">Byt namn</MarkedButton> : null}
    {canEdit ? <MarkedButton danger reason={marked.length ? null : markFirst("dokument")} busy={waits} onClick={() => void removeMarked()} testId="documents-section-remove-marked">Ta bort</MarkedButton> : null}
  </> });

  // Dra och släpp (2026-12-07): the same drop as the pictures' picker (components/file-drop.tsx), on a computer only.
  const { over, dropProps } = useFileDrop({ closed: !canEdit || busy, onDrop: (files) => { if (canEdit && !busy) void upload(files); } });
  const dropHint = canEdit && !busy ? <DropHint over={over} what="filer" testId="document-drop-hint" /> : null;
  const picker = <input ref={chooser} type="file" multiple accept={DOCUMENT_ACCEPT} className="sr-only" tabIndex={-1} aria-label="Välj filer att ladda upp" data-testid="document-file-input"
    onChange={(event) => { const files = event.target.files; void upload(files).then(() => { if (chooser.current) chooser.current.value = ""; }); }} />;
  const uploadButton = canEdit ? <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => chooser.current?.click()} data-testid="document-upload"><Upload aria-hidden="true" />{busy ? "Laddar upp…" : "Ladda upp"}</Button> : null;
  const scanOff = listing?.scan === "off" ? <p className="text-xs text-muted-foreground" data-testid="document-scan-off">Virussökning är inte påslagen på den här installationen. Filerna märks Inte virussökt.</p> : null;
  const rename = renaming ? <RenameDialog item={renaming} onClose={() => setRenaming(null)} onSaved={() => { setRenaming(null); void load(); }} /> : null;

  // On a phone a list with its own title (a machine's tab shows two lists) has it over its first group; the customer's page has none.
  const nativeTitle = title === "Dokument" ? undefined : title;
  if (variant === "native") return <div data-testid="documents-section">
    {confirmElement}{picker}{rename}
    {canEdit ? <ListGroup title={nativeTitle}><ListRow type="new" icon={Upload} title={busy ? "Laddar upp…" : "Ladda upp"} chevron={false} onClick={() => { if (!busy) chooser.current?.click(); }} testId="document-upload" /></ListGroup> : null}
    <ListGroup testId="documents-list" title={canEdit ? undefined : nativeTitle} footer={[description ?? "", listing?.scan === "off" ? "Virussökning är inte påslagen. Filerna märks Inte virussökt." : "En fil kan laddas ner när virussökningen är klar."].filter(Boolean).join(" ")}>
      {error && !listing ? <ListEmpty><span className="text-destructive" role="alert">{error}</span></ListEmpty>
        : !listing ? <ListEmpty>Hämtar dokumenten…</ListEmpty>
        : items.length ? <>{marksHead}{items.map((item) => <NativeDocumentRow key={item.id} item={item} marks={list.marks} subtitle={documentMeta(item, { place: !placeId })} onClick={() => downloadDocument(item)} />)}</>
        : <ListEmpty>{empty ?? "Inga dokument ännu."}</ListEmpty>}
      {listing && items.length < listing.total ? <ListRow title={<span className="text-primary">Visa fler</span>} chevron={false} onClick={more} testId="documents-more" /> : null}
    </ListGroup>
  </div>;

  const content = error && !listing ? <p role="alert" className="text-sm text-destructive">{error}</p>
    : !listing ? <RowsSkeleton rows={2} dense label="Hämtar dokumenten…" />
    : items.length ? <div className={cn(marksHead && "overflow-hidden rounded-lg border")}>{marksHead}<ul className="divide-y" data-testid="documents-list">{items.map((item) => <li key={item.id} className={cn("flex items-center", marksHead ? "pr-3" : "gap-x-3 py-2 first:pt-0 last:pb-0")} data-marked={list.marks.selected.includes(item.id) || undefined} data-testid={`document-row-${item.id}`}>
        <MarkBox marks={list.marks} id={item.id} name={item.name} />
        <span className={cn("flex min-w-0 flex-1 items-center gap-2", marksHead && "py-2 pl-1", marksHead && !list.marks.ids.includes(item.id) && "pl-12")}>
          <FileText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0">
            {item.downloadable ? <button type="button" className="block max-w-full truncate text-left text-sm font-medium hover:text-primary hover:underline" onClick={() => downloadDocument(item)} data-testid="document-name">{item.name}</button>
              : <span className="block truncate text-sm font-medium" data-testid="document-name">{item.name}</span>}
            <span className="block truncate text-xs text-muted-foreground">{documentMeta(item, { place: !placeId })}</span>
          </span>
        </span>
        <span className="flex shrink-0"><DocumentScanPill item={item} /></span>
      </li>)}</ul></div>
    : <p className="mt-1 text-sm text-muted-foreground">{empty ?? "Inga dokument här ännu."}</p>;
  return <section aria-label={title} data-testid="documents-section" className={dropAreaClass(over, !canEdit || busy, "-m-1.5 space-y-1.5 p-1.5")} data-drag-over={over ? "" : undefined} {...(canEdit ? dropProps : {})}>
    {confirmElement}{picker}{rename}
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-xs font-semibold text-muted-foreground">{title}{listing?.total ? ` (${listing.total})` : ""}</h4><span className="flex items-center gap-2">{dropHint}{uploadButton}</span></div>
    {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
    {content}{listing ? <ShowMore shown={items.length} total={listing.total} onMore={more} testId="documents-more" /> : null}{items.length ? scanOff : null}
  </section>;
}

/** Byt namn: a small dialog with the name; the extension stays (the server keeps it too). */
export function RenameDialog({ item, onClose, onSaved }: { item: DocumentView; onClose: () => void; onSaved: (document: DocumentView) => void }) {
  const [name, setName] = useState(item.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    if (!name.trim()) { setError("Skriv ett namn på dokumentet."); return; }
    setBusy(true);
    try {
      const answer = await api<{ document: DocumentView }>(documentAddressOf(item), { method: "PATCH", body: JSON.stringify({ action: "rename", name }) });
      announce("Namnet är ändrat.");
      onSaved(answer.document);
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  };
  return <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title="Byt namn" size="compact" nativeScreen>
    <form noValidate className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save(); }} data-testid="document-rename-dialog">
      <Field label="Namn" value={name} onChange={(value) => { setName(String(value)); setError(""); }} id="document-name" error={error} help="Filens ändelse behålls, så att den öppnas med rätt program." />
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: "Spara", type: "submit", busy, busyLabel: "Sparar…", testId: "document-rename-save" }} />
    </form>
  </Modal>;
}

/** Återställ from the papperskorg (Mer › Dokument). */
export function RestoreButton({ onRestore, busy }: { onRestore: () => void; busy: boolean }) {
  return <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onRestore} data-testid="document-restore"><RotateCcw aria-hidden="true" />Återställ</Button>;
}
