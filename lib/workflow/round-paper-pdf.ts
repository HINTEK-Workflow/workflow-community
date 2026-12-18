import { createReportKit, mm, CONTENT_WIDTH, type KitColumn, type KitIdentity, type KitRow } from "./report-kit";
import type { ReportFontBytes } from "./report-fonts";
import { formatFormulaValue } from "./form-formula";
import type { PaperModel, PaperRow } from "./round-paper";
import { formatSwedish } from "@/lib/swedish-time";
import { pdfTexts } from "@/lib/pdf-templates/catalog";
import { untraced, type PdfTexts } from "@/lib/pdf-templates/model";

/**
 * Rondprotokoll på papper som PDF (2026-12-01, issue #12; was a printed web page since 0.92.0): the same sheet – the
 * round's points to tick by hand when the service cannot be reached – drawn with the report kit, so it has the head and the
 * footer of every other protocol (docs/rapportprinciper.md): the company's logo or name, the kind and the round's name, and the
 * quiet two-line footer with the company's legal line and "Sida n av N". One sheet per chosen point (each starts on a new
 * page), or one for the round. Only the form's own texts and limits are printed. A PDF opens and shares well on a phone, where
 * printing the web page did not work. Nothing is saved.
 *
 * PDF-mallar (2026-12-03): the sheet's fixed words – the kind, the facts' labels, the columns, the notes heading, the
 * signature and the footer's note – are the document "Rondprotokoll på papper" (lib/pdf-templates/catalog.ts, `round_paper`),
 * so the product owner changes them like the other documents' texts; the defaults are the words the sheet had before.
 */
export const ROUND_PAPER_KIND = pdfTexts("round_paper").text("kind");
export const ROUND_PAPER_NOTE = pdfTexts("round_paper").text("footer");

/** A sheet: one chosen point ("Punkt"), or the round at its place ("Plats"); `where` empty: no such line. */
export type RoundPaperSheet = { kind: "point" | "place"; where: string };
export type RoundPaperPdfInput = {
  identity: KitIdentity;
  fontBytes: ReportFontBytes;
  createdAt?: Date;
  round: { title: string; ruleText: string; workOrderTitle: string; assignedToName: string };
  formName: string;
  paper: PaperModel;
  sheets: readonly RoundPaperSheet[];
};

/** A row's point as the table's text: the label, with the form's own help after it. */
const pointText = (row: Pick<PaperRow, "label" | "help">) => row.help ? `${row.label} (${row.help})` : row.label;

/** The rows of a section in runs of the same kind, in order, so each run is drawn as one table. */
export function paperRuns(rows: readonly PaperRow[]): PaperRow[][] {
  const runs: PaperRow[][] = [];
  for (const row of rows) {
    const last = runs.at(-1);
    if (last && last[0].kind === row.kind && row.kind !== "table" && row.kind !== "text" && row.kind !== "choice") last.push(row);
    else runs.push([row]);
  }
  return runs;
}

/** The form's own approved interval in the Godkänt column ("2–5 bar", "minst 2 bar"); empty without one. Never a limit of ours. */
export function paperRangeCell(row: { min: number | null; max: number | null; unit: string }, t: PdfTexts = pdfTexts("round_paper")): string {
  const value = (number: number) => `${formatFormulaValue(number)}${row.unit ? ` ${row.unit}` : ""}`;
  if (row.min !== null && row.max !== null) return `${formatFormulaValue(row.min)}–${value(row.max)}`;
  if (row.min !== null) return t.text("range.min", { värde: value(row.min) });
  if (row.max !== null) return t.text("range.max", { värde: value(row.max) });
  return "";
}

const BOX = mm(13);
const NUMBER = mm(8);
const NOTE = mm(45);

/** The hand-filled table of a run of rows: the boxes or the line to write the value on, and a column for the comment. */
export function paperTable(run: readonly PaperRow[], t: PdfTexts = pdfTexts("round_paper")): { columns: KitColumn[]; rows: KitRow[] } | null {
  const kind = run[0]?.kind;
  const numbered = (index: number) => ({ text: String(index + 1), muted: true });
  const nr: KitColumn = { key: "n", label: t.text("col.nr"), width: NUMBER, align: "center" };
  const na: KitColumn = { key: "na", label: t.text("col.na"), width: BOX, align: "center" };
  const note: KitColumn = { key: "note", label: t.text("col.note"), width: NOTE };
  if (kind === "check") {
    const columns: KitColumn[] = [nr, { key: "point", label: t.text("check.col.point"), width: CONTENT_WIDTH - NUMBER - BOX * 3 - NOTE },
      { key: "ok", label: t.text("check.col.ok"), width: BOX, align: "center" }, { key: "fault", label: t.text("check.col.fault"), width: BOX, align: "center" }, na, note];
    return { columns, rows: run.map((row, index) => [numbered(index), pointText(row), { box: "off" }, { box: "off" }, { box: "off" }, ""]) };
  }
  if (kind === "yesno") {
    const columns: KitColumn[] = [nr, { key: "point", label: t.text("yesno.col.point"), width: CONTENT_WIDTH - NUMBER - BOX * 3 - NOTE },
      { key: "yes", label: t.text("yesno.col.yes"), width: BOX, align: "center" }, { key: "no", label: t.text("yesno.col.no"), width: BOX, align: "center" }, na, note];
    return { columns, rows: run.map((row, index) => [numbered(index), pointText(row), { box: "off" }, { box: "off" }, row.kind === "yesno" && row.notApplicable ? { box: "off" } : "", ""]) };
  }
  if (kind === "value") {
    const range = mm(34); const value = mm(24); const unit = mm(14);
    const columns: KitColumn[] = [nr, { key: "point", label: t.text("value.col.point"), width: CONTENT_WIDTH - NUMBER - range - value - unit - NOTE },
      { key: "range", label: t.text("value.col.range"), width: range }, { key: "value", label: t.text("value.col.value"), width: value }, { key: "unit", label: t.text("value.col.unit"), width: unit }, note];
    return { columns, rows: run.map((row, index) => row.kind === "value" ? [numbered(index), pointText(row), { text: paperRangeCell(row, t), muted: true }, "", row.unit, ""] : [numbered(index), pointText(row), "", "", "", ""]) };
  }
  if (kind === "table" && run[0].kind === "table") {
    const table = run[0];
    const labelled = table.rows.some(Boolean);
    const first = labelled ? [{ key: "row", label: t.text("table.col.row"), width: mm(30) }] : [];
    const width = (CONTENT_WIDTH - (labelled ? mm(30) : 0)) / table.columns.length;
    const columns: KitColumn[] = [...first, ...table.columns.map((column, index) => ({ key: `c${index}`, label: column.unit ? `${column.label} (${column.unit})` : column.label, width }))];
    return { columns, rows: table.rows.map((label) => [...(labelled ? [{ text: label, bold: true }] : []), ...table.columns.map(() => "")]) };
  }
  return null;
}

/** The round's paper protocol as a PDF: one sheet per chosen point, or one for the round. */
export async function createRoundPaperPdf(input: RoundPaperPdfInput) {
  const t = pdfTexts("round_paper", input.identity.templates);
  const createdAt = input.createdAt ?? new Date();
  const printed = formatSwedish(createdAt, { dateStyle: "short", timeStyle: "short" });
  const kind = t.shown("kind") ? t.text("kind") : "";
  const title = input.round.title || t.text("title.none");
  const kit = await createReportKit({
    identity: input.identity, fontBytes: input.fontBytes, createdAt,
    head: { kind, title, number: input.formName, dates: [[t.text("head.printed"), printed]], continuation: input.formName || kind },
  });
  // The file's own properties are plain text: the editor's click marks never reach them.
  const plainKind = untraced(t.text("kind"));
  kit.pdf.setTitle(`${untraced(title)} – ${plainKind.toLowerCase()}`);
  kit.pdf.setAuthor(input.identity.company || "Workflow");
  kit.pdf.setCreator("Workflow");
  kit.pdf.setProducer("Workflow");
  kit.pdf.setSubject(`${plainKind} · ${input.formName}`);
  kit.pdf.setCreationDate(createdAt);
  const sheets = input.sheets.length ? input.sheets : [{ kind: "place" as const, where: "" }];
  sheets.forEach((sheet, index) => {
    if (index === 0) kit.firstPage(); else kit.addPage();
    kit.facts([
      ...(sheet.where ? [{ label: t.text(sheet.kind === "point" ? "fact.point" : "fact.place"), value: sheet.where, span: 12 }] : []),
      { label: t.text("fact.rule"), value: input.round.ruleText || "–", span: 4 },
      { label: t.text("fact.work-order"), value: input.round.workOrderTitle || t.text("work-order.none"), span: 4 },
      { label: t.text("fact.responsible"), value: input.round.assignedToName || "–", span: 4 },
      { label: t.text("fact.date"), blank: true, span: 4 }, { label: t.text("fact.time"), blank: true, span: 4 }, { label: t.text("fact.done-by"), blank: true, span: 4 },
    ], { cols: 3 });
    if (!input.paper.rowCount) kit.paragraph(t.text("empty"), { color: kit.colors.muted, size: 9 });
    for (const section of input.paper.sections) {
      kit.section(section.title);
      for (const run of paperRuns(section.rows)) {
        const row = run[0];
        if (row.kind === "text") { kit.handLines(pointText(row), mm(7.2) * Math.max(1, row.lines)); continue; }
        if (row.kind === "choice") { kit.facts([{ label: pointText(row), choices: row.options.map((text) => ({ text, checked: false })), span: 12 }], { cols: 2 }); continue; }
        const table = paperTable(run, t);
        if (!table) continue;
        // A table of the form is named by its own heading; the runs of points belong to the section's.
        if (row.kind === "table") kit.subTitle(pointText(row), 40);
        kit.table({ title: row.kind === "table" ? row.label : section.title, hand: true, columns: table.columns, rows: table.rows });
      }
    }
    // The notes keep their heading with their lines on one page.
    kit.keep(() => { kit.section(t.text("section.notes")); kit.handLines("", mm(21.6)); });
    kit.signatures(input.paper.signatures.map((signature) => ({ label: signature.standard ? t.text("sign.done") : signature.label })));
  });
  kit.footer({ note: t.text("footer") });
  return kit.pdf.save();
}
