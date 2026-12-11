"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { FlaskConical, Printer, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/list-filter-bar";
import { ListGroup, NativeActions, NativePickerRow } from "@/components/native";
import { DialogActions, Field, Modal, Panel } from "@/features/kfid/ui";
import { useConfirm } from "@/features/kfid/confirm";
import { announce } from "@/lib/workflow/toast";
import { CUSTOM_FORMAT_ID, LABEL_FORMATS, customProblem, customToFormat, formatMm, sanitizeCustom, type LabelFormat } from "@/lib/labels/formats";
import { CSS_PX_PER_MM, MAX_COPIES, contentLayout, pageLayout, paginate, printCss, qrWarning, type LabelContent, type LabelItem, type Orientation } from "@/lib/labels/layout";
import { PADDING_MAX_MM, removeOwnFormat, removeProfile, sanitizeSettings, saveOwnFormat, saveProfile, settingsFormat, settingsFrame, type LabelSettings, type PrinterChoice } from "@/lib/labels/settings";
import { DYMO_DPI, DymoError, dymoLabelXml, dymoPlatformSupported, dymoPrintParamsXml, findDymoService, listDymoPrinters, printDymoLabel, type DymoPrinter } from "@/lib/labels/dymo";
import { qrSvgDataUrl, renderLabelPng } from "./raster";
import { useLabelStore } from "./use-label-store";

/**
 * QR-etiketter – den gemensamma utskriften (2026-12-10). Every page in Workflow that prints QR labels uses this: the round's
 * label sheet (features/workflow/place-labels.tsx) and the operator page's machines (features/operator/operator-accounts-admin.tsx).
 * The page hands over its labels (`LabelItem`); this part has the format, the orientation, how many, the margin, what is
 * shown, the printer, the preview in the right proportions and the printed copy.
 *
 * Two ways to print, and the base needs neither a make nor a program:
 * - Skrivardialogen (always): the operating system's own print dialog and driver – every printer, label printers included, and
 *   on a phone AirPrint or Android's print service, or Spara som PDF. The page is exactly the format's size and has no margin
 *   of its own, so nothing is scaled.
 * - DYMO direkt (a computer with DYMO Connect): straight to the LabelWriter through the program's local service
 *   (lib/labels/dymo.ts), no dialog. Searched for only when the person asks (Chrome asks once for local network access).
 *   Whatever goes wrong, the print dialog opens instead.
 */

type DymoState = { status: "idle" | "searching" | "ready" | "missing" | "no-printer"; origin: string | null; printers: DymoPrinter[] };

const noSubscribe = () => () => {};
/** True once in the browser (never in the server's frame), without a state set in an effect. */
const useInBrowser = () => useSyncExternalStore(noSubscribe, () => true, () => false);
const useDymoPlatform = () => useSyncExternalStore(noSubscribe, () => dymoPlatformSupported({ userAgent: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints }), () => false);

export type LabelPrinting = ReturnType<typeof useLabelPrinting>;

/** The labels, the remembered settings and the two ways to print. */
export function useLabelPrinting({ items, jobTitle }: { items: LabelItem[]; jobTitle: string }) {
  const [store, update] = useLabelStore();
  const settings = store.last;
  const format = settingsFormat(settings, store);
  const layout = pageLayout(format, settings.orientation);
  const frame = settingsFrame(settings, format);
  const content: LabelContent = { showTitle: settings.showTitle, showDetails: settings.showDetails };
  const dymoPlatform = useDymoPlatform();
  const direct = dymoPlatform && settings.printer === "dymo";
  const [testItem, setTestItem] = useState<LabelItem | null>(null);
  const [printRequest, setPrintRequest] = useState(0);
  const [busy, setBusy] = useState(false);
  const [dymo, setDymo] = useState<DymoState>({ status: "idle", origin: null, printers: [] });
  const set = (patch: Partial<LabelSettings>) => update((current) => ({ ...current, last: sanitizeSettings({ ...current.last, ...patch }, current.formats) }));
  const pages = useMemo(() => paginate(items, settings.copies, layout.perPage), [items, settings.copies, layout.perPage]);
  const printedPages = useMemo(() => (testItem ? [[testItem]] : pages), [testItem, pages]);
  const sample = contentLayout(layout.labelWidthMm, layout.labelHeightMm, settings.paddingMm, content, items.some((item) => item.details.length > 0));

  // The print dialog opens once the printed copy holds what is asked for and its pictures are ready.
  useEffect(() => {
    if (!printRequest) return;
    let cancelled = false;
    const images = [...document.querySelectorAll<HTMLImageElement>("body > .label-print img")];
    void Promise.all(images.map((image) => image.decode().catch(() => undefined))).then(() => {
      if (cancelled) return;
      const done = () => { window.removeEventListener("afterprint", done); setTestItem(null); };
      window.addEventListener("afterprint", done);
      window.print();
    });
    return () => { cancelled = true; };
  }, [printRequest]);

  const systemPrint = (test: LabelItem | null) => { setTestItem(test); setPrintRequest((count) => count + 1); };

  async function searchDymo(): Promise<DymoState> {
    setDymo((current) => ({ ...current, status: "searching" }));
    const origin = await findDymoService((input, init) => fetch(input, init));
    if (!origin) { const next: DymoState = { status: "missing", origin: null, printers: [] }; setDymo(next); return next; }
    let printers: DymoPrinter[] = [];
    try { printers = await listDymoPrinters((input, init) => fetch(input, init), origin); } catch { printers = []; }
    const next: DymoState = { status: printers.length ? "ready" : "no-printer", origin, printers };
    setDymo(next);
    if (printers.length && !printers.some((printer) => printer.name === settings.dymoPrinter)) set({ dymoPrinter: (printers.find((printer) => printer.connected) ?? printers[0]).name });
    return next;
  }

  async function printDirect(list: LabelItem[], copies: number, paper: NonNullable<LabelFormat["dymo"]>) {
    const state = dymo.status === "ready" ? dymo : await searchDymo();
    if (!state.origin) throw new DymoError("not-found", "Hittade inget DYMO-program på den här datorn.");
    if (!state.printers.length) throw new DymoError("no-printer", "DYMO-programmet hittar ingen LabelWriter.");
    const printer = state.printers.find((item) => item.name === settings.dymoPrinter) ?? state.printers.find((item) => item.connected) ?? state.printers[0];
    const unique = list.filter((item, index) => list.findIndex((other) => other.key === item.key) === index);
    for (const item of unique) {
      const png = await renderLabelPng(item, { widthMm: layout.labelWidthMm, heightMm: layout.labelHeightMm, paddingMm: settings.paddingMm, content, frame: false, dpi: DYMO_DPI });
      await printDymoLabel((input, init) => fetch(input, init), state.origin, {
        printer: printer.name, known: state.printers,
        labelXml: dymoLabelXml({ paper, widthMm: layout.labelWidthMm, heightMm: layout.labelHeightMm, pngBase64: png }),
        paramsXml: dymoPrintParamsXml({ copies, jobTitle }),
      });
    }
    return { printer: printer.name, count: unique.length * copies };
  }

  /** Skriv ut, or Testutskrift with one test label: straight to DYMO when chosen, otherwise (and whenever that fails) the dialog. */
  async function print(test: LabelItem | null = null) {
    const list = test ? [test] : items;
    if (!list.length) return;
    if (!direct) { systemPrint(test); return; }
    if (!format.dymo) { announce("Formatet är inget DYMO-format, så skrivardialogen öppnas."); systemPrint(test); return; }
    setBusy(true);
    try {
      const sent = await printDirect(list, test ? 1 : settings.copies, format.dymo);
      announce(sent.count === 1 ? `En etikett skickad till ${sent.printer}.` : `${sent.count} etiketter skickade till ${sent.printer}.`);
    } catch (issue) {
      const message = issue instanceof DymoError ? issue.message : "Det gick inte att skriva ut direkt till DYMO.";
      announce(`${message} Skrivardialogen öppnas i stället.`, true);
      systemPrint(test);
    } finally { setBusy(false); }
  }

  async function testPrint() {
    const qrSrc = await qrSvgDataUrl(window.location.origin);
    await print({ key: "test", title: "Testetikett", details: [format.name, "Linjen ska vara 20 mm."], qrSrc, qrAlt: "", scaleBarMm: 20 });
  }

  return { items, store, update, settings, set, format, layout, frame, content, pages, printedPages, sample, dymo, dymoPlatform, direct, busy, searchDymo, print, testPrint };
}

/** The labels on their pages, as large as the room allows, in the format's real proportions; the paper is always white. */
export function LabelPreview({ printing, testId = "label-sheet", maxPages = 12 }: { printing: LabelPrinting; testId?: string; maxPages?: number }) {
  const { layout, pages } = printing;
  const ref = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setRoom(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const pageWidthPx = layout.pageWidthMm * CSS_PX_PER_MM;
  const roll = layout.kind === "roll";
  // A sheet fills the width; a label is shown up to one and a half times its size, several side by side.
  const scale = room ? Math.min(roll ? 1.5 : 1, (roll ? Math.min(room, 480) : room) / pageWidthPx) : 0;
  const warning = qrWarning(printing.sample.qr.sizeMm);
  return <div className="space-y-2">
    <div ref={ref} data-testid={testId} className={roll ? "flex flex-wrap gap-3" : "grid gap-3"} style={{ minHeight: scale ? undefined : "8rem" }}>
      {scale ? pages.slice(0, maxPages).map((page, index) => <div key={index} className="qr-surface overflow-hidden rounded-sm border shadow-none" style={{ width: pageWidthPx * scale, height: layout.pageHeightMm * CSS_PX_PER_MM * scale }}>
        <div style={{ transform: `scale(${scale})`, transformOrigin: "0 0" }}><LabelPage page={page} printing={printing} print={false} /></div>
      </div>) : null}
    </div>
    {pages.length > maxPages ? <p className="text-xs text-muted-foreground">Och {pages.length - maxPages} sidor till.</p> : null}
    {warning ? <p className="text-xs text-muted-foreground" data-testid="labels-qr-warning">{warning}</p> : null}
  </div>;
}

/** One page: each label at its place, its code and its text where the layout puts them, in mm. */
function LabelPage({ page, printing, print }: { page: LabelItem[]; printing: LabelPrinting; print: boolean }) {
  const { layout, content, frame, settings } = printing;
  return <div className="label-page relative overflow-hidden bg-white text-black" style={{ width: `${layout.pageWidthMm}mm`, height: `${layout.pageHeightMm - (print ? 0.1 : 0)}mm` }}>
    {page.map((item, index) => {
      const slot = layout.slots[index];
      const box = contentLayout(layout.labelWidthMm, layout.labelHeightMm, settings.paddingMm, content, item.details.length > 0);
      const at = (x: number, y: number, width: number, height: number): CSSProperties => ({ position: "absolute", left: `${x}mm`, top: `${y}mm`, width: `${width}mm`, height: `${height}mm` });
      return <div key={index} data-testid={print ? undefined : item.testId} style={{ ...at(slot.xMm, slot.yMm, layout.labelWidthMm, layout.labelHeightMm), boxSizing: "border-box", overflow: "hidden", border: frame ? "0.25mm solid rgba(0,0,0,0.3)" : undefined, borderRadius: frame ? "1mm" : undefined }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- an SVG from our own server or made here, printed as it is */}
        <img src={item.qrSrc} alt={print ? "" : item.qrAlt} style={at(box.qr.xMm, box.qr.yMm, box.qr.sizeMm, box.qr.sizeMm)} />
        {box.text ? <div style={{ ...at(box.text.xMm, box.text.yMm, box.text.widthMm, box.text.heightMm), display: "flex", flexDirection: "column", justifyContent: "center", overflow: "hidden" }}>
          {content.showTitle ? <p style={{ ...clampLines(3), fontSize: `${box.titlePt}pt`, fontWeight: 700, lineHeight: 1.15 }}>{item.title}</p> : null}
          {content.showDetails ? item.details.map((detail, line) => <p key={line} data-testid={print ? undefined : item.detailTestIds?.[line]} style={{ ...clampLines(2), fontSize: `${box.detailPt}pt`, lineHeight: 1.2, marginTop: "0.6mm", color: "rgba(0,0,0,0.72)" }}>{detail}</p>) : null}
          {item.scaleBarMm ? <div style={{ marginTop: "1mm", width: `${Math.min(item.scaleBarMm, box.text.widthMm)}mm`, height: "0.35mm", background: "#000" }} /> : null}
        </div> : null}
      </div>;
    })}
  </div>;
}

const clampLines = (lines: number): CSSProperties => ({ display: "-webkit-box", WebkitLineClamp: lines, WebkitBoxOrient: "vertical", overflow: "hidden", overflowWrap: "anywhere" });

/**
 * The printed copy: directly in <body>, the only thing printed (the app's frame neither shows nor cuts it), each page exactly
 * the format's size. Drawn only in the browser and only when there is something to print.
 */
export function LabelPrintCopy({ printing }: { printing: LabelPrinting }) {
  const inBrowser = useInBrowser();
  if (!inBrowser || !printing.printedPages.length) return null;
  return createPortal(<div className="label-print hidden" aria-hidden="true">
    <style>{printCss(printing.layout)}</style>
    {printing.printedPages.map((page, index) => <LabelPage key={index} page={page} printing={printing} print />)}
  </div>, document.body);
}

const COPY_CHOICES = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, MAX_COPIES];
const ORIENTATION_LABEL: Record<Orientation, string> = { landscape: "Liggande", portrait: "Stående" };

/** The format list: A4 sheets, label printers (with what fits in grey), own formats, Eget mått. */
function FormatSelect({ printing, id, labelled }: { printing: LabelPrinting; id?: string; labelled?: boolean }) {
  const { settings, store, set } = printing;
  const option = (format: LabelFormat) => <option key={format.id} value={format.id}>{format.fits && format.kind === "roll" ? `${format.name} – ${format.fits}` : format.name}</option>;
  return <select id={id} aria-label={labelled ? undefined : "Format"} className={labelled ? "form-select" : undefined} value={settings.formatId} onChange={(event) => set({ formatId: event.target.value })} data-testid="labels-format">
    <optgroup label="A4">{LABEL_FORMATS.filter((format) => format.kind === "sheet").map(option)}</optgroup>
    <optgroup label="Etikettskrivare">{LABEL_FORMATS.filter((format) => format.kind === "roll").map(option)}</optgroup>
    {store.formats.length ? <optgroup label="Egna format">{store.formats.map((format) => option(customToFormat(format)))}</optgroup> : null}
    <option value={CUSTOM_FORMAT_ID}>Eget mått…</option>
  </select>;
}

/** Eget mått: the numbers are kept as typed and used once they make a label. */
function CustomFields({ printing }: { printing: LabelPrinting }) {
  const { settings, set } = printing;
  const [draft, setDraft] = useState(() => ({ width: formatMm(settings.custom.widthMm), height: formatMm(settings.custom.heightMm), margin: formatMm(settings.custom.marginMm), gap: formatMm(settings.custom.gapMm) }));
  const number = (value: string) => Number(value.replace(",", "."));
  const kind = settings.custom.kind;
  const problem = customProblem({ widthMm: number(draft.width), heightMm: number(draft.height), kind, marginMm: number(draft.margin) });
  const change = (patch: Partial<typeof draft>, nextKind = kind) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    const values = { widthMm: number(next.width), heightMm: number(next.height), kind: nextKind, marginMm: number(next.margin), gapMm: number(next.gap) };
    if (!customProblem(values) && Number.isFinite(values.gapMm)) set({ custom: sanitizeCustom(values) });
  };
  return <div className="grid gap-3 sm:grid-cols-2" data-testid="labels-custom">
    <Field id="labels-custom-width" label="Bredd (mm)" type="number" value={draft.width} onChange={(value) => change({ width: value })} />
    <Field id="labels-custom-height" label="Höjd (mm)" type="number" value={draft.height} onChange={(value) => change({ height: value })} error={problem ?? undefined} />
    <Field id="labels-custom-kind" label="Skrivs ut på" value={kind} options={["roll", "sheet"]} optionLabels={{ roll: "Etikettskrivare, en per sida", sheet: "A4-ark, så många som får plats" }} onChange={(value) => change({}, value === "sheet" ? "sheet" : "roll")} />
    {kind === "sheet" ? <>
      <Field id="labels-custom-margin" label="Marginal på arket (mm)" type="number" value={draft.margin} onChange={(value) => change({ margin: value })} />
      <Field id="labels-custom-gap" label="Mellanrum (mm)" type="number" value={draft.gap} onChange={(value) => change({ gap: value })} />
    </> : null}
  </div>;
}

/** A name for a profile or an own format. */
function NameDialog({ title, label, initial, onSave, onClose }: { title: string; label: string; initial: string; onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState("");
  const save = () => { try { onSave(name); onClose(); } catch (issue) { setError((issue as Error).message); } };
  return <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title={title} size="compact">
    <form noValidate className="space-y-4" onSubmit={(event) => { event.preventDefault(); save(); }}>
      <Field id="labels-name" label={label} value={name} onChange={(value) => { setName(value); setError(""); }} error={error || undefined} />
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: "Spara", type: "submit", testId: "labels-name-save", disabledReason: name.trim() ? null : "Skriv ett namn." }} />
    </form>
  </Modal>;
}

/** The printer: the print dialog, or straight to DYMO with its search, its printers and what to do when it is not found. */
function PrinterPart({ printing }: { printing: LabelPrinting }) {
  const { settings, set, dymo, format, dymoPlatform } = printing;
  if (!dymoPlatform) return <p className="text-xs leading-5 text-muted-foreground" data-testid="labels-printer-help">{MOBILE_HELP}</p>;
  return <div className="space-y-3" data-testid="labels-printer">
    <div className="grid gap-1.5">
      <span className="field-label text-xs font-medium">Skrivare</span>
      <Segmented<PrinterChoice> label="Skrivare" value={settings.printer} onChange={(printer) => set({ printer })} testId="labels-printer-choice"
        options={[{ value: "system", label: "Skrivardialogen" }, { value: "dymo", label: "DYMO direkt" }]} />
    </div>
    {settings.printer === "system" ? <p className="text-xs leading-5 text-muted-foreground">{SYSTEM_HELP}</p> : <>
      {!format.dymo ? <p className="notice" data-testid="labels-dymo-format">Formatet skrivs ut med skrivardialogen. Välj ett format för DYMO under Etikettskrivare för att skriva ut direkt.</p> : null}
      {dymo.status === "ready" ? <Field id="labels-dymo-printer" label="DYMO-skrivare" value={settings.dymoPrinter} options={dymo.printers.map((printer) => printer.name)}
        optionLabels={Object.fromEntries(dymo.printers.map((printer) => [printer.name, printer.connected ? printer.name : `${printer.name} (inte ansluten)`]))} onChange={(dymoPrinter) => set({ dymoPrinter })} /> : null}
      {dymo.status === "idle" ? <p className="text-xs leading-5 text-muted-foreground">Sök efter DYMO-programmet på den här datorn. Webbläsaren kan fråga om lov att ansluta till enheter i det lokala nätverket – tillåt det.</p> : null}
      {dymo.status === "no-printer" ? <p className="notice" role="status" data-testid="labels-dymo-no-printer">DYMO-programmet är igång men hittar ingen LabelWriter. Anslut skrivaren med USB, vänta en stund och sök igen.</p> : null}
      {dymo.status === "missing" ? <div className="notice space-y-1.5" role="status" data-testid="labels-dymo-missing">
        <p>Hittade inget DYMO-program på den här datorn. Etiketterna skrivs ut med skrivardialogen tills det fungerar.</p>
        <ol className="list-decimal space-y-0.5 pl-5">
          <li>Installera DYMO Connect för Windows eller macOS från DYMO:s webbplats och anslut skrivaren.</li>
          <li>Kontrollera att DYMO Connect Web Service är igång (ikonen i aktivitetsfältet eller menyraden).</li>
          <li>Tillåt anslutningen om webbläsaren frågar om det lokala nätverket.</li>
          <li>Välj Sök skrivare igen.</li>
        </ol>
        <p className="text-xs leading-5">Fungerar det ändå inte kan webbläsaren sakna förtroende för programmets certifikat. Starta om DYMO Connect, eller välj Skrivardialogen och DYMO-skrivaren där.</p>
      </div> : null}
      <Button type="button" variant="outline" onClick={() => void printing.searchDymo()} busy={dymo.status === "searching"} busyLabel="Söker…" data-testid="labels-dymo-search"><Search />{dymo.status === "idle" ? "Sök skrivare" : "Sök igen"}</Button>
    </>}
  </div>;
}

const SYSTEM_HELP = "Fungerar med alla skrivare som har en drivrutin, också etikettskrivare. Välj skrivaren, etikettens storlek som papper, skala 100 % och marginaler Inga.";
const MOBILE_HELP = "Telefonen skriver ut med sin egen utskrift: AirPrint på iPhone och iPad, Androids utskriftstjänst på Android. Etikettskrivare med bara en egen app: välj Spara som PDF eller Dela och skriv ut i skrivarens app.";

/** The person's choices, the profiles and the buttons; on the phone as rows of the app. */
export function LabelPrintSettings({ printing, native = false, inDialog = false, children }: { printing: LabelPrinting; native?: boolean; inDialog?: boolean; children?: ReactNode }) {
  const { settings, set, store, update, format, layout, pages, items, busy } = printing;
  const [confirm, confirmElement] = useConfirm();
  const [naming, setNaming] = useState<"profile" | "format" | null>(null);
  const [profileId, setProfileId] = useState("");
  const profile = store.profiles.find((item) => item.id === profileId) ?? null;
  const roll = layout.kind === "roll";
  const own = store.formats.find((item) => item.id === settings.formatId) ?? null;
  const count = items.length * settings.copies;
  const summary = `${formatMm(layout.labelWidthMm)} × ${formatMm(layout.labelHeightMm)} mm · ${count === 1 ? "1 etikett" : `${count} etiketter`} på ${pages.length === 1 ? "1 sida" : `${pages.length} sidor`}`;
  const noItems = items.length ? null : "Välj minst en etikett.";
  const printButton = <Button type="button" onClick={() => void printing.print()} disabledReason={noItems} busy={busy} busyLabel="Skriver ut…" data-testid="labels-print"><Printer />Skriv ut</Button>;
  const testButton = <Button type="button" variant="outline" onClick={() => void printing.testPrint()} disabled={busy} data-testid="labels-test-print"><FlaskConical />Testutskrift</Button>;
  const chooseProfile = (id: string) => {
    setProfileId(id);
    const chosen = store.profiles.find((item) => item.id === id);
    if (chosen) update((current) => ({ ...current, last: { ...chosen.settings } }));
  };
  const dialogs = <>
    {confirmElement}
    {naming === "profile" ? <NameDialog title="Spara profil" label="Profilens namn" initial={profile?.name ?? ""} onClose={() => setNaming(null)}
      onSave={(name) => { const saved = saveProfile(store, name, settings); update(() => saved.store); setProfileId(saved.id); announce("Profilen är sparad."); }} /> : null}
    {naming === "format" ? <NameDialog title="Spara format" label="Formatets namn" initial="" onClose={() => setNaming(null)}
      onSave={(name) => { const saved = saveOwnFormat(store, name, settings.custom); update(() => ({ ...saved.store, last: { ...saved.store.last, formatId: saved.id } })); announce("Formatet är sparat."); }} /> : null}
  </>;
  const removeFormat = async () => {
    if (!own || !(await confirm({ title: "Ta bort formatet?", message: `${own.name} tas bort från den här enheten.`, confirmLabel: "Ta bort", tone: "danger" }))) return;
    update((current) => removeOwnFormat(current, own.id));
  };
  const removeChosenProfile = async () => {
    if (!profile || !(await confirm({ title: "Ta bort profilen?", message: `${profile.name} tas bort från den här enheten.`, confirmLabel: "Ta bort", tone: "danger" }))) return;
    update((current) => removeProfile(current, profile.id));
    setProfileId("");
  };
  const checks: { key: "showTitle" | "showDetails" | "frame"; label: string; checked: boolean }[] = [
    { key: "showTitle", label: "Namn", checked: settings.showTitle },
    { key: "showDetails", label: "Detaljer", checked: settings.showDetails },
    { key: "frame", label: "Ram att klippa efter", checked: printing.frame },
  ];
  const check = (key: (typeof checks)[number]["key"], on: boolean) => set(key === "frame" ? { frame: on } : { [key]: on });

  if (native) return <>
    {dialogs}
    <ListGroup title="Utskrift" footer={summary} testId="labels-settings">
      <NativePickerRow label="Format" display={format.name}><FormatSelect printing={printing} /></NativePickerRow>
      {roll ? <NativePickerRow label="Orientering" display={ORIENTATION_LABEL[settings.orientation]}>
        <select aria-label="Orientering" value={settings.orientation} onChange={(event) => set({ orientation: event.target.value as Orientation })}>{(["landscape", "portrait"] as const).map((value) => <option key={value} value={value}>{ORIENTATION_LABEL[value]}</option>)}</select>
      </NativePickerRow> : null}
      <NativePickerRow label="Antal av varje" display={String(settings.copies)}>
        <select aria-label="Antal av varje" value={settings.copies} onChange={(event) => set({ copies: Number(event.target.value) })} data-testid="labels-copies">{COPY_CHOICES.map((value) => <option key={value} value={value}>{value}</option>)}</select>
      </NativePickerRow>
      <NativePickerRow label="Marginal i etiketten" display={`${formatMm(settings.paddingMm)} mm`}>
        <select aria-label="Marginal i etiketten" value={settings.paddingMm} onChange={(event) => set({ paddingMm: Number(event.target.value) })}>{Array.from({ length: PADDING_MAX_MM + 1 }, (_, value) => <option key={value} value={value}>{value} mm</option>)}</select>
      </NativePickerRow>
      {store.profiles.length ? <NativePickerRow label="Profil" display={profile?.name ?? "Ingen vald"}>
        <select aria-label="Profil" value={profileId} onChange={(event) => chooseProfile(event.target.value)}><option value="">Ingen vald</option>{store.profiles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      </NativePickerRow> : null}
    </ListGroup>
    {settings.formatId === CUSTOM_FORMAT_ID ? <ListGroup title="Eget mått"><div className="p-3"><CustomFields printing={printing} /></div></ListGroup> : null}
    <ListGroup title="På etiketten">
      {checks.map((item) => <label key={item.key} role="listitem" className="native-row" data-plain>
        <Checkbox checked={item.checked} onCheckedChange={(value) => check(item.key, value === true)} aria-label={item.label} />
        <span className="min-w-0 flex-1 truncate text-[0.9375rem] leading-5">{item.label}</span>
      </label>)}
    </ListGroup>
    {children}
    <NativeActions footer={printing.dymoPlatform ? "Skrivardialogen kan också spara etiketterna som PDF." : MOBILE_HELP}>{printButton}{testButton}</NativeActions>
  </>;

  const fields = <div className={inDialog ? "grid gap-4" : "grid gap-4 lg:grid-cols-2"} data-testid="labels-settings">
      <div className="space-y-3">
        <div className="grid min-w-0 content-start gap-1.5">
          <Label htmlFor="labels-format" className="field-label text-xs font-medium">Format</Label>
          <FormatSelect printing={printing} id="labels-format" labelled />
          {format.fits ? <p className="text-xs leading-5 text-muted-foreground">Passar {format.fits}.</p> : null}
        </div>
        {settings.formatId === CUSTOM_FORMAT_ID ? <>
          <CustomFields printing={printing} />
          <Button type="button" variant="outline" onClick={() => setNaming("format")} data-testid="labels-format-save">Spara formatet</Button>
        </> : null}
        {own ? <Button type="button" variant="outline" onClick={() => void removeFormat()} data-testid="labels-format-remove"><Trash2 />Ta bort formatet</Button> : null}
        {roll ? <div className="grid gap-1.5">
          <span className="field-label text-xs font-medium">Orientering</span>
          <Segmented<Orientation> label="Orientering" value={settings.orientation} onChange={(orientation) => set({ orientation })} testId="labels-orientation"
            options={[{ value: "landscape", label: "Liggande" }, { value: "portrait", label: "Stående" }]} />
        </div> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="labels-copies" label="Antal av varje" value={String(settings.copies)} options={COPY_CHOICES.map(String)} onChange={(value) => set({ copies: Number(value) })} />
          <Field id="labels-padding" label="Marginal i etiketten" value={String(settings.paddingMm)} options={Array.from({ length: PADDING_MAX_MM + 1 }, (_, value) => String(value))}
            optionLabels={Object.fromEntries(Array.from({ length: PADDING_MAX_MM + 1 }, (_, value) => [String(value), `${value} mm`]))} onChange={(value) => set({ paddingMm: Number(value) })} />
        </div>
        <div className="grid gap-1.5">
          <span className="field-label text-xs font-medium">På etiketten</span>
          {checks.map((item) => <CheckboxRow key={item.key} checked={item.checked} onCheckedChange={(value) => check(item.key, value === true)} label={item.label} rowTestId={`labels-show-${item.key}`} />)}
        </div>
      </div>
      <div className="space-y-3">
        <PrinterPart printing={printing} />
        <div className="grid gap-1.5" data-testid="labels-profiles">
          <Field id="labels-profile" label="Profil" value={profileId} options={["", ...store.profiles.map((item) => item.id)]}
            optionLabels={{ "": store.profiles.length ? "Ingen vald" : "Inga sparade profiler", ...Object.fromEntries(store.profiles.map((item) => [item.id, item.name])) }} onChange={chooseProfile}
            help="Inställningarna sparas på den här enheten. En profil sparar format, skrivare och val under ett namn." />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setNaming("profile")} data-testid="labels-profile-save">Spara profil</Button>
            {profile ? <Button type="button" variant="outline" onClick={() => void removeChosenProfile()} data-testid="labels-profile-remove"><Trash2 />Ta bort profil</Button> : null}
          </div>
        </div>
      </div>
    </div>;
  // In a dialog the choices stand in one column and the buttons in a row of their own under them, with the summary.
  if (inDialog) return <div className="space-y-4">
    {dialogs}
    {fields}
    {children}
    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
      <p className="text-xs text-muted-foreground">{summary}</p>
      <div className="flex flex-wrap gap-2">{testButton}{printButton}</div>
    </div>
  </div>;
  return <Panel icon={Printer} title="Utskrift" description={summary} actions={<div className="flex flex-wrap gap-2">{testButton}{printButton}</div>}>
    {dialogs}
    {fields}
    {children}
  </Panel>;
}

/** Everything in one: the settings, the preview and the printed copy (a dialog with labels, such as the operator page's machines). */
export function LabelPrinter({ items, jobTitle, native = false, inDialog = false, before }: { items: LabelItem[]; jobTitle: string; native?: boolean; inDialog?: boolean; before?: ReactNode }) {
  const printing = useLabelPrinting({ items, jobTitle });
  return <div className="space-y-4" data-testid="label-printer">
    <LabelPrintCopy printing={printing} />
    {before}
    <LabelPrintSettings printing={printing} native={native} inDialog={inDialog} />
    <LabelPreview printing={printing} />
  </div>;
}
