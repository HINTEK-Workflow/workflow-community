"use client";

import { AreaIcon } from "@/components/area-icon";
import { useCallback, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Archive, CalendarDays, ExternalLink, FileDown, FileSpreadsheet, FileText, FolderKanban, Trash2, Users, File } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useEntryState } from "@/components/history-nav";
import { cn } from "@/lib/utils";
import { LIST_OPEN_COLUMN, LIST_TABLE_ROW, ListCard, ListCardGrid, ListFilterBar, ListTable, useListPrefs } from "@/components/list-filter-bar";
import { listMarksHead, MarkBox, MarkedButton, MarkRow } from "@/components/list-marks";
import { ListPreviewOn, useListPreviewOn } from "@/components/list-preview";
import { ListPreviewPane } from "@/components/list-preview-pane";
import { ListSplit, type ListSplitPane } from "@/components/list-split";
import { useListSplit } from "@/components/list-split-context";
import { useAddressEntryState } from "@/components/use-address-filter";
import { listChipText, listSortOptions } from "@/lib/list-filter";
import { allowedFilter } from "@/lib/url-filters";
import type { WorkListScope } from "@/lib/workflow/work-list";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { Empty, Panel, ShowMore } from "@/features/kfid/ui";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { RowChevron } from "@/components/row-chevron";
import { downloadEach } from "@/lib/download";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { announceRemoved } from "@/lib/workflow/shell-events";
import { formatSwedish } from "@/lib/swedish-time";
import { ARCHIVE_FILTER_LABEL, ARCHIVE_FILTERS, ARCHIVE_KIND_LABELS, ARCHIVE_KINDS, ARCHIVE_PERIOD_LABEL, ARCHIVE_PERIODS, ARCHIVE_SORTS, archiveDetail, archiveFormatLabel, archiveKindLabel, archiveMarkedReasons, archiveRetentionText, archiveSizeText, type ArchiveFilter, type ArchivePeriod } from "@/lib/workflow/report-archive";
import { useLoadEffect } from "@/lib/use-load-effect";
import { PageHeader } from "@/components/page-shell";
import { ListEmpty, ListGroup, ListRow, NativeLargeTitle, NativePage, NativePickerRow, NativeSearch, NativeSegmented, useNativeTopBar } from "@/components/native";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { RemoveButton } from "@/components/ui/remove-button";
import { DownloadButton } from "@/components/ui/download-button";
import { useSearchText } from "@/components/use-search-text";

type Entry = { id: string; kind: string; title: string; format: "PDF" | "XLSX"; filename: string; size: number; createdAt: string; createdByName: string; mine: boolean; canDelete: boolean; customerName?: string; projectName?: string };
type Page = { items: Entry[]; hasMore: boolean; total: number; retentionMonths: number | null; counts?: Record<ArchiveFilter, number> };
const SCOPES: readonly WorkListScope[] = ["mine", "all"];
const SORT_OPTIONS = listSortOptions(ARCHIVE_SORTS);
const KIND_OPTIONS = [{ value: "", label: "Alla typer" }, ...ARCHIVE_KINDS.map((kind) => ({ value: kind, label: ARCHIVE_KIND_LABELS[kind] }))];
const PERIOD_OPTIONS = ARCHIVE_PERIODS.map((value) => ({ value, label: ARCHIVE_PERIOD_LABEL[value] }));
/** A kept report has no page of its own: the list's own address with the report is what the preview shows (as Dokument's). */
const previewHref = (entry: Entry) => `/?view=report_archive&report=${encodeURIComponent(entry.id)}`;
const fileHref = (entry: Entry) => `/api/report-archive/${encodeURIComponent(entry.id)}`;
/** The report itself: a PDF in a tab of its own, an Excel file as a download – as the phone's rows do. */
const openFile = (entry: Entry) => { if (entry.format === "PDF") window.open(`${fileHref(entry)}?inline=1`, "_blank", "noopener"); else void downloadEach([{ href: fileHref(entry), name: entry.filename }]); };
const savedText = (entry: Entry) => `${formatSwedish(entry.createdAt, { dateStyle: "medium", timeStyle: "short" })}${entry.mine ? "" : ` av ${entry.createdByName}`}`;

/**
 * Rapportarkiv (2026-10-07): the PDF and Excel reports a person chose to keep when exporting ("Spara i
 * rapportarkivet"), found and fetched again here. Mina = the ones the person kept, Alla = every one they may read (the
 * server checks the permission for what each report is of). A page at a time with "Visa fler"; kept as long as the
 * company's history. The reports are the files exactly as they were made. The shared toppvisning (2026-10-31): Mina |
 * Alla, the format as chips with counts over every report (not only the page read), the search, Typ and Period (the plan's
 * DO17), the sort and Rader | Kort; each report says its customer and project. The phone keeps its own rows with the format.
 * Markera flera (2026-12-21, 0.99.27): a box on every report and one Visa, Hämta and Ta bort over the list, instead of the
 * three buttons on every row. The name opens the report (or shows it beside the list, with Förhandsvisning on).
 */
export function ReportArchive({ notify, cloud, personId = "" }: { notify: (text: string, error?: boolean) => void; cloud: boolean; personId?: string }) {
  const prefs = useListPrefs("report-archive", personId, { sorts: ARCHIVE_SORTS, scopes: SCOPES, scope: "mine" });
  const scope = prefs.scope ?? "mine";
  const [format, setFormat] = useAddressEntryState<ArchiveFilter>("report-archive.format", "filter", (raw) => allowedFilter(raw, ARCHIVE_FILTERS), "all");
  const [kind, setKind] = useEntryState("report-archive.kind", "");
  const [period, setPeriod] = useEntryState<ArchivePeriod>("report-archive.period", "all");
  const [query, setQuery] = useEntryState("report-archive.q", "");
  // The search waits for a pause in the typing; an emptied field counts at once.
  const search = useSearchText(query, 300);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, confirmElement] = useConfirm();
  const request = useRef(0);
  const native = useNativeMode();
  // Level 1: Ta bort is shown on the rows only while Redigera is on, as in the phone's own lists.
  const [removing, setRemoving] = useState(false);

  const load = useCallback(async (cursor?: string) => {
    const id = ++request.current;
    setBusy(true);
    try {
      const params = new URLSearchParams({ scope, format, sort: prefs.sort, period, ...(kind ? { kind } : {}), ...(search ? { q: search } : {}), ...(cursor ? { cursor } : {}) });
      const next = await api<Page>(`/api/report-archive?${params}`, { cache: "no-store" });
      // A slower, older answer never replaces a newer one.
      if (id !== request.current) return;
      setPage((current) => cursor && current ? { ...next, items: [...current.items, ...next.items] } : next);
      setError("");
    } catch (cause) { if (id === request.current) setError((cause as Error).message); } finally { if (id === request.current) setBusy(false); }
  }, [scope, search, format, kind, period, prefs.sort]);
  useLoadEffect(load, cloud);
  // Redigera/Klar in the top bar, plain text as on Kunder (level 1): the rows show Ta bort only while it is on.
  const deletable = Boolean(page?.items.some((entry) => entry.canDelete));
  useNativeTopBar(native && cloud ? { title: "Rapportarkiv", back: { label: "Mer" }, save: deletable ? { label: removing ? "Klar" : "Redigera", plain: true, onClick: () => setRemoving((value) => !value) } : null } : null);

  const remove = async (entry: Entry): Promise<boolean> => {
    if (!(await confirm({ title: "Ta bort rapporten?", message: `”${entry.title}” (${entry.format === "XLSX" ? "Excel" : "PDF"}) tas bort ur Rapportarkivet. Uppgiften och dess innehåll påverkas inte. Det går inte att ångra.`, confirmLabel: "Ta bort", tone: "danger" }))) return false;
    try { await api(`/api/report-archive/${encodeURIComponent(entry.id)}`, { method: "DELETE" }); announceRemoved([entry.id]); notify("Rapporten är borttagen ur arkivet."); await load(); return true; }
    catch (cause) { notify((cause as Error).message, true); return false; }
  };

  // One marked is asked about in its own words, as in the pane; several are counted and named.
  const list = useListMarks({ items: page?.items ?? [], idOf: (entry) => entry.id, nameOf: (entry) => entry.title });
  const { marked } = list;
  const reasons = archiveMarkedReasons(marked);
  const removeMarked = () => marked.length === 1 ? remove(marked[0]) : list.run({ confirm, noun: ["rapport", "rapporter"], after: () => load(),
    question: { title: `Ta bort ${marked.length} rapporter?`, message: "Rapporterna tas bort ur Rapportarkivet. Uppgifterna och deras innehåll påverkas inte. Det går inte att ångra.", list: markedNames(marked.map((entry) => entry.title)), confirmLabel: "Ta bort", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => api(`/api/report-archive/${encodeURIComponent(id)}`, { method: "DELETE" })) });
  const marksHead = (cards: boolean) => listMarksHead({ marks: list.marks, testId: "report-archive", cards, actions: <>
    <MarkedButton icon={ExternalLink} reason={reasons.show} busy={list.busy} onClick={() => openFile(marked[0])} testId="report-archive-show">Visa</MarkedButton>
    <MarkedButton icon={FileDown} reason={reasons.download} busy={list.busy} onClick={() => void downloadEach(marked.map((entry) => ({ href: fileHref(entry), name: entry.filename })))} testId="report-archive-download">Hämta</MarkedButton>
    <MarkedButton danger reason={reasons.remove} busy={list.busy} onClick={() => void removeMarked()} testId="report-archive-remove">Ta bort</MarkedButton>
  </> });

  const narrowed = Boolean(search || kind || period !== "all" || format !== "all");
  const actionsOf = (entry: Entry, onRemoved?: () => void) => <div className="flex flex-wrap gap-2">
      {entry.format === "PDF" ? <Button asChild variant="outline"><a href={`/api/report-archive/${encodeURIComponent(entry.id)}?inline=1`} target="_blank" rel="noopener noreferrer"><ExternalLink />Visa</a></Button> : null}
      <DownloadButton href={`/api/report-archive/${encodeURIComponent(entry.id)}`} download={entry.filename}>Hämta</DownloadButton>
      {entry.canDelete ? <Button type="button" variant="ghost" aria-label={`Ta bort ${entry.title}`} onClick={() => void remove(entry).then((gone) => { if (gone) onRemoved?.(); })}><Trash2 />Ta bort</Button> : null}
      </div>;
  const heading = <PageHeader title="Rapportarkiv" description="PDF- och Excel-rapporter som du sparat vid export, så att du kan hämta dem igen." />;
  if (!cloud) return <div className="space-y-6">{heading}<p className="notice" role="status" data-testid="report-archive">Rapportarkivet finns för Cloud. Med lokal lagring sparas rapporten som fil på din dator.</p></div>;

  // Nivå 1 på mobil (2026-10-09): a large title, Mina/Alla, a search field and the reports as rows; a PDF opens in
  // the phone's viewer and an Excel file is fetched with a tap. One page that scrolls, no button rows.
  if (native) return <NativePage testId="report-archive">
    {confirmElement}
    <NativeLargeTitle inBar>Rapportarkiv</NativeLargeTitle>
    <NativeSearch value={query} onChange={setQuery} label="Sök i rapporterna" placeholder="Sök på rubrik" />
    <NativeSegmented label="Mina eller alla" testId="report-archive-scope" value={scope} onChange={prefs.setScope} options={[["mine", "Mina"], ["all", "Alla"]]} />
    <ListGroup testId="report-archive-filter">
      <NativePickerRow label="Format" display={listChipText(ARCHIVE_FILTER_LABEL[format], page?.counts?.[format])}>
        <select aria-label="Format" value={format} onChange={(event) => setFormat(event.target.value as ArchiveFilter)}>
          {ARCHIVE_FILTERS.map((value) => <option key={value} value={value}>{listChipText(ARCHIVE_FILTER_LABEL[value], page?.counts?.[value])}</option>)}
        </select>
      </NativePickerRow>
    </ListGroup>
    {error ? <p role="alert" className="notice text-destructive">{error}</p> : null}
    <ListGroup testId="report-archive-list" footer={page ? archiveRetentionText(page.retentionMonths) : undefined}>
      {!page ? <ListEmpty>{error ? "Kunde inte hämta rapporterna." : "Hämtar…"}</ListEmpty>
        : !page.items.length ? <ListEmpty>{narrowed ? "Inga rapporter hittades." : "Inga sparade rapporter ännu."}</ListEmpty>
        : page.items.map((entry) => <ListRow key={entry.id} type={entry.format === "XLSX" ? "round" : "control"} icon={entry.format === "XLSX" ? FileSpreadsheet : FileText} title={entry.title} twoLines testId="report-archive-row"
          subtitle={[archiveDetail(entry), entry.customerName, formatSwedish(entry.createdAt, { dateStyle: "medium" }) + (entry.mine ? "" : ` av ${entry.createdByName}`)].filter(Boolean).join(" · ")}
          value={entry.format === "XLSX" ? "Excel" : "PDF"}
          onClick={() => openFile(entry)}
          accessory={removing && entry.canDelete ? <RemoveButton size="icon-sm" label={`Ta bort ${entry.title}`} onClick={() => void remove(entry)} /> : undefined} />)}
      {page && page.items.length < page.total ? <ListRow title={<span className="text-primary">{busy ? "Hämtar…" : "Visa fler"}</span>} chevron={false} onClick={() => { if (!busy) void load(page.items.at(-1)?.id); }} /> : null}
    </ListGroup>
  </NativePage>;
  // Förhandsvisning (2026-12-20, beslut 2026-12-13; Dokument's model): a press on the report's name or card shows it beside the
  // list – what it is, its file, who kept it and when – with Visa, Hämta and Ta bort. Without the pane the press opens the report.
  const pane = (open: ListSplitPane) => <ReportPreview open={open} entry={page?.items.find((entry) => previewHref(entry) === open.href) ?? null} loaded={Boolean(page)} actions={(entry) => actionsOf(entry, open.onClose)} />;
  return <ListSplit list="report_archive" personId={personId} pane={pane}><div className="space-y-5" data-testid="report-archive">
    {confirmElement}
    {heading}
    <ListFilterBar testId="report-archive" label="Sök och filtrera rapporter"
      scope={{ value: scope, scopes: SCOPES, onChange: prefs.setScope }}
      chips={{ label: "Format", chips: ARCHIVE_FILTERS.map((value) => ({ value, label: ARCHIVE_FILTER_LABEL[value], count: page?.counts?.[value] ?? null })), value: format, onChange: setFormat, testId: "report-archive-format" }}
      search={{ label: "Sök i rapporterna", placeholder: "Sök på rubrik", value: query, onChange: setQuery }}
      extras={[
        { key: "kind", label: "Typ", value: kind, options: KIND_OPTIONS, onChange: setKind, testId: "report-archive-kind", className: "sm:w-40 sm:flex-none" },
        { key: "period", label: "Period", value: period, options: PERIOD_OPTIONS, onChange: (value) => setPeriod(value as ArchivePeriod), testId: "report-archive-period", className: "sm:w-40 sm:flex-none" },
      ]}
      sort={{ value: prefs.sort, options: SORT_OPTIONS, onChange: prefs.setSort }}
      view={{ value: prefs.view, onChange: prefs.setView }} />
    {error ? <p role="alert" className="notice text-destructive">{error}</p> : null}
    {!page && !error ? <p role="status" className="text-sm text-muted-foreground">Hämtar…</p> : null}
    {page && !page.items.length ? <Panel icon={Archive} title="Sparade rapporter"><Empty title={narrowed ? "Inga rapporter hittades" : scope === "mine" ? "Du har inga sparade rapporter" : "Inga sparade rapporter"} description={narrowed ? "Ändra filter eller sökning." : "Välj Spara i rapportarkivet när du exporterar."} /></Panel> : null}
    {page?.items.length ? <>
      {prefs.view === "cards" ? <ListCardGrid testId="report-archive-list" busy={busy} marks={marksHead(true)}>{page.items.map((entry) => <ListPreviewOn key={entry.id}>{(previewing) => <ListCard testId="report-archive-row"
        {...previewing ? { href: previewHref(entry) } : { onOpen: () => openFile(entry) }}
        mark={<MarkBox card marks={list.marks} id={entry.id} name={entry.title} />}
        icon={<AreaIcon area="tools" icon={entry.format === "XLSX" ? FileSpreadsheet : File} />} title={entry.title} subtitle={archiveDetail(entry)}
        facts={[
          entry.customerName ? { icon: Users, label: "Kund", value: entry.customerName } : null,
          entry.projectName ? { icon: FolderKanban, label: "Projekt", value: entry.projectName } : null,
          { icon: CalendarDays, label: "Sparad", value: savedText(entry) },
        ]} />}</ListPreviewOn>)}</ListCardGrid>
      : <ListTable label="Sparade rapporter" fluid rowsTestId="report-archive-list" busy={busy} grid={REPORT_GRID} columns={[{ label: "Rapport" }, LIST_OPEN_COLUMN]} marks={marksHead(false)}>
        {page.items.map((entry) => {
          const Icon = entry.format === "XLSX" ? FileSpreadsheet : File;
          return <MarkRow key={entry.id} marks={list.marks} id={entry.id} name={entry.title}><ReportRow entry={entry}>
            <span role="cell" className="flex min-w-0 items-center gap-3"><AreaIcon area="tools" icon={Icon} />
            <span className="min-w-0 flex-1">
              <ReportName entry={entry} />
              <span className="block truncate text-xs text-muted-foreground">{[archiveDetail(entry), entry.customerName, entry.projectName].filter(Boolean).join(" · ")} · sparad {savedText(entry)}</span>
            </span></span>
            <span role="cell" className="hidden justify-end @2xl:flex"><RowChevron /></span>
          </ReportRow></MarkRow>;
        })}
      </ListTable>}
      <ShowMore shown={page.items.length} total={page.total} busy={busy} onMore={() => void load(page.items.at(-1)?.id)} />
    </> : null}
    {page ? <p className="text-xs text-muted-foreground" data-testid="report-archive-retention">{archiveRetentionText(page.retentionMonths)}</p> : null}
  </div></ListSplit>;
}

/** Rader's columns: Rapport and the arrow. */
const REPORT_GRID = "@2xl:grid-cols-[minmax(0,1fr)_2.5rem]";
/** A row of Rader: beside the preview the shown report's row is marked and keeps its place (as Dokument's). */
function ReportRow({ entry, children }: { entry: Entry; children: ReactNode }) {
  const split = useListSplit();
  const href = previewHref(entry);
  return <div role="row" className={cn(LIST_TABLE_ROW, "tap-card relative", REPORT_GRID)} data-testid="report-archive-row" data-work-key={href} data-open-beside={split.openHref === href || undefined}>{children}</div>;
}

/** The report's name, which covers its row: with the preview on it shows the report beside the list (a link the list takes); without it the report opens. */
function ReportName({ entry }: { entry: Entry }) {
  const className = "stretched-link block max-w-full truncate text-left text-sm font-semibold hover:text-primary";
  return useListPreviewOn() ? <Link href={previewHref(entry)} className={className} data-testid="report-archive-name">{entry.title}</Link>
    : <button type="button" className={className} onClick={() => openFile(entry)} data-testid="report-archive-name">{entry.title}</button>;
}

/** The pane beside the list: what the report is, its file, what it is of, who kept it and when, and Visa, Hämta and Ta bort (ListPreviewPane). */
function ReportPreview({ open, entry, loaded, actions }: { open: ListSplitPane; entry: Entry | null; loaded: boolean; actions: (entry: Entry) => ReactNode }) {
  if (!entry) return <ListPreviewPane kind="Rapport" title="Rapport" focusKey={open.focusKey} onClose={open.onClose} testId="report-archive-pane"
    loading={loaded ? undefined : "Hämtar rapporten…"} error={loaded ? "Rapporten finns inte i listan längre. Ändra filter eller sökning." : undefined} />;
  return <ListPreviewPane kind="Rapport" title={entry.title} focusKey={open.focusKey} onClose={open.onClose} testId="report-archive-pane"
    controls={<div data-testid="report-archive-pane-actions">{actions(entry)}</div>}
    facts={[
      { label: "Typ", value: archiveKindLabel(entry.kind) },
      { label: "Format och storlek", value: `${archiveFormatLabel(entry.format)} · ${archiveSizeText(entry.size)}` },
      { label: "Kund", value: entry.customerName || "–" },
      { label: "Projekt", value: entry.projectName || "–" },
      { label: "Sparad", value: formatSwedish(entry.createdAt, { dateStyle: "medium", timeStyle: "short" }) },
      { label: "Sparad av", value: entry.mine ? "Du" : entry.createdByName || "–" },
      { label: "Filnamn", value: entry.filename },
    ]} />;
}
