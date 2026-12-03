import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { formDocumentSchema } from "../lib/workflow/form-document";
import { PAPER_FREE_TABLE_ROWS, paperFooterLine, paperModel, paperRange, paperSheets, roundPaperPdfHref } from "../lib/workflow/round-paper";
import { createRoundPaperPdf, paperRangeCell, paperRuns, paperTable, ROUND_PAPER_KIND, ROUND_PAPER_NOTE } from "../lib/workflow/round-paper-pdf";
import path from "node:path";
import { breadcrumbTrail, roundPaperHref, VIEW_LABEL } from "../lib/workflow/navigation";

const text = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const plain = (value: string) => value.replace(/\s/g, " ");

const form = formDocumentSchema.parse({
  schema: 2,
  blocks: [
    { id: "f0", type: "field", key: "anlaggning", label: "Anläggning", input: "text" },
    { id: "s1", type: "section", title: "Pumpstation", blocks: [
      { id: "c1", type: "checklist", key: "visuellt", label: "Visuell kontroll", items: [{ id: "i1", text: "Inget läckage" }, { id: "i2", text: "Inga onormala ljud" }] },
      { id: "n1", type: "field", key: "tryck", label: "Tryck", input: "number", unit: "bar", min: 2, max: 5 },
      { id: "y1", type: "field", key: "larm", label: "Larm provat", input: "yesno", allowNotApplicable: false },
      { id: "o1", type: "field", key: "lage", label: "Läge", input: "choice", options: ["Auto", "Hand"] },
      { id: "h1", type: "field", key: "dold", label: "Dold i uppgiften", input: "text", visibility: { task: false, pdf: true } },
      { id: "k1", type: "computed", key: "summa", label: "Summa", formula: "tryck * 2" },
      { id: "im", type: "images", key: "bilder", label: "Bilder" },
      { id: "sg", type: "signature", key: "sign", label: "Kontrollerad av" },
    ] },
    { id: "s2", type: "section", title: "Mätningar", blocks: [
      { id: "t1", type: "table", key: "matning", label: "Mätvärden", rowMode: "fixed", fixedRows: ["L1", "L2"], columns: [
        { id: "a", key: "varde", label: "Värde", input: "number", unit: "A" },
        { id: "b", key: "formel", label: "Beräknat", input: "formula", formula: "varde * 2" },
      ] },
      { id: "t2", type: "table", key: "fria", label: "Fria rader", columns: [{ id: "x", key: "notis", label: "Notis", input: "text" }] },
    ] },
    { id: "s3", type: "section", title: "Bara info", blocks: [{ id: "nt", type: "note", title: "Läs först", text: "Text" }] },
  ],
});

// Rondprotokoll på papper (0.92.0): the form's points to tick by hand, in order, with the form's own limits only.
test("round paper: the form's points become rows to fill in by hand, in order", () => {
  const model = paperModel(form, "Pumptillsyn");
  assert.deepEqual(model.sections.map((section) => section.title), ["Pumptillsyn", "Pumpstation", "Mätningar"], "an untitled first part gets the form's name; an empty section is left out");
  const rows = model.sections[1].rows;
  assert.deepEqual(rows.map((row) => row.kind), ["check", "check", "value", "yesno", "choice"], "formulas, pictures and fields hidden in the task are not printed");
  assert.deepEqual(rows.slice(0, 2).map((row) => row.label), ["Inget läckage", "Inga onormala ljud"]);
  const value = rows[2];
  assert.equal(value.kind === "value" && value.unit, "bar");
  assert.equal(value.kind === "value" && value.range, "Godkänt 2–5 bar", "the form's own interval");
  assert.equal(rows[3].kind === "yesno" && rows[3].notApplicable, false);
  assert.deepEqual(rows[4].kind === "choice" ? rows[4].options : null, ["Auto", "Hand"]);
  const [fixed, free] = model.sections[2].rows;
  assert.ok(fixed.kind === "table" && free.kind === "table");
  assert.deepEqual(fixed.kind === "table" ? [fixed.rows, fixed.columns.map((column) => column.label)] : null, [["L1", "L2"], ["Värde"]], "a fixed table keeps its rows; a formula column is left out");
  assert.equal(free.kind === "table" ? free.rows.length : 0, PAPER_FREE_TABLE_ROWS, "a free table gets empty rows");
  assert.deepEqual(model.signatures, [{ label: "Kontrollerad av" }], "the form's own signature");
  assert.equal(model.rowCount, 8);
});

test("round paper: without a signature in the form the sheet still asks who did the round", () => {
  const bare = formDocumentSchema.parse({ schema: 2, blocks: [{ id: "c", type: "checklist", key: "lista", label: "Lista", items: [{ id: "a", text: "Dörr stängd" }] }] });
  const model = paperModel(bare, "Kvällsrond");
  assert.deepEqual(model.signatures, [{ label: "Utförd av", standard: true }], "the PDF template's own signature (round_paper sign.done)");
  assert.equal(model.sections[0].title, "Kvällsrond");
  assert.equal(paperModel(formDocumentSchema.parse({ schema: 2, blocks: [] }), "Tom").rowCount, 0, "an empty form has no rows, the sheet only date and signature");
});

test("round paper: ranges, sheets and the footer line", () => {
  assert.equal(paperRange(null, null, "bar"), "", "no limit of our own invention");
  assert.equal(paperRange(2, null, ""), "Godkänt minst 2");
  assert.equal(plain(paperRange(null, 1.5, "MΩ")), "Godkänt högst 1,5 MΩ");
  const points = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(paperSheets(points, new Set(["c", "a"])), [{ id: "a" }, { id: "c" }], "one sheet per chosen point, in the tree's order");
  assert.deepEqual(paperSheets(points, new Set()), [null], "nothing chosen: one sheet for the round");
  assert.deepEqual(paperSheets([], new Set()), [null]);
  const line = paperFooterLine({ sheet: 2, sheets: 3, printedAt: "2026-11-28 10:15" });
  assert.match(line, /Blad 2 av 3/);
  assert.match(line, /Utskrivet 2026-11-28 10:15 i Workflow/);
});

test("round paper: its own page under Driftronder, read within the round's visibility, printed alone", () => {
  assert.equal(roundPaperHref("r 1"), "/?view=round_paper&roundId=r%201");
  assert.equal(VIEW_LABEL.round_paper, "Rondprotokoll på papper");
  assert.deepEqual(breadcrumbTrail({ view: "round_paper", params: { roundId: "r1" } }).map((crumb) => crumb.label), ["Översikt", "Driftronder", "Rondprotokoll på papper"]);
  const server = text("lib/kfid/rounds-server.ts");
  assert.match(server, /export async function loadRoundPaper[\s\S]*?loadRoundLabelPlaces\(ctx, roundId\)/, "the round as its QR sheet reads it: within the round's visibility");
  assert.match(server, /formSchedule\.findFirst\(\{ where: \{ id: roundId, organizationId: ctx\.organizationId/, "only the company's own round");
  assert.match(text("app/api/form-schedules/route.ts"), /params\.get\("paper"\)/);
  const page = text("features/workflow/round-paper.tsx");
  // A PDF since issue #12 (2026-12-01): opened in the browser's or phone's own viewer, or downloaded – no printed web page.
  assert.match(page, /roundPaperPdfHref\(roundId, chosenIds, true\)/, "Öppna PDF");
  assert.match(page, /roundPaperPdfHref\(roundId, chosenIds, false\)/, "Ladda ner PDF");
  assert.doesNotMatch(page, /window\.print\(\)/, "no printing of the web page");
  assert.doesNotMatch(page, /https?:\/\//, "nothing from outside");
  assert.match(text("app/api/form-schedules/route.ts"), /params\.get\("format"\) === "pdf"/);
  assert.equal(roundPaperPdfHref("r 1", ["a", "b"], true), "/api/form-schedules?paper=r+1&format=pdf&points=a%2Cb&inline=1");
  assert.equal(roundPaperPdfHref("r1", [], false), "/api/form-schedules?paper=r1&format=pdf");
  assert.match(text("features/workflow/form-rounds.tsx"), /roundPaperHref\(schedule\.id\)/, "reached from the round");
});

// Issue #12 (2026-12-01): the paper protocol is a PDF with the same head and footer as the other protocols.
const fontBytes = () => {
  const load = (name: string) => new Uint8Array(readFileSync(path.join(process.cwd(), "public/fonts", name)));
  return { regular: load("Manrope-Regular.ttf"), bold: load("Manrope-Bold.ttf"), fallback: load("DejaVuSans.ttf") };
};
async function textOf(bytes: Uint8Array) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, disableFontFace: true, verbosity: 0 }).promise;
  let all = "";
  for (let number = 1; number <= doc.numPages; number += 1) all += `${(await (await doc.getPage(number)).getTextContent()).items.map((item) => "str" in item ? item.str : "").join(" ")}\n`;
  return { text: all.replace(/\s+/g, " "), pages: doc.numPages };
}

test("round paper PDF: runs of the same kind become hand-filled tables with boxes", () => {
  const model = paperModel(form, "Pumptillsyn");
  const runs = paperRuns(model.sections[1].rows);
  assert.deepEqual(runs.map((run) => [run[0].kind, run.length]), [["check", 2], ["value", 1], ["yesno", 1], ["choice", 1]]);
  const checks = paperTable(runs[0])!;
  assert.deepEqual(checks.columns.map((column) => column.label), ["Nr", "Kontrollpunkt", "OK", "Brist", "Ej aktuellt", "Kommentar"]);
  assert.deepEqual(checks.rows[0], [{ text: "1", muted: true }, "Inget läckage", { box: "off" }, { box: "off" }, { box: "off" }, ""]);
  const values = paperTable(runs[1])!;
  assert.deepEqual(values.columns.map((column) => column.label), ["Nr", "Mätpunkt", "Godkänt", "Värde", "Enhet", "Kommentar"]);
  assert.equal((values.rows[0] as { text: string }[])[2].text, "2–5 bar", "the form's own interval, never one of ours");
  const yesno = paperTable(runs[2])!;
  assert.equal((yesno.rows[0] as unknown[])[4], "", "no Ej aktuellt box when the form does not allow it");
  assert.equal(paperTable(runs[3]), null, "a choice is drawn as its own boxes, not a table");
  const fixed = paperTable(paperRuns(model.sections[2].rows)[0])!;
  assert.deepEqual(fixed.columns.map((column) => column.label), ["Rad", "Värde (A)"], "a fixed table keeps its row labels");
  assert.equal(fixed.rows.length, 2);
});

test("round paper PDF: the protocols' head and footer, one sheet per chosen point", async () => {
  const bytes = await createRoundPaperPdf({
    identity: { company: "Driftbolaget AB" }, fontBytes: fontBytes(), createdAt: new Date("2026-12-01T09:00:00Z"),
    round: { title: "Pumprond", ruleText: "Veckovis någon dag", workOrderTitle: "Pumprond 2026-12-01", assignedToName: "Anna" },
    formName: "Pumptillsyn", paper: paperModel(form, "Pumptillsyn"),
    sheets: [{ kind: "point", where: "Kund › Station 1" }, { kind: "point", where: "Kund › Station 2" }],
  });
  const { text: all, pages } = await textOf(bytes);
  assert.ok(pages >= 2, "each chosen point starts its own sheet");
  for (const expected of [ROUND_PAPER_KIND, "Pumprond", "Driftbolaget AB", "Station 1", "Station 2", "Inget läckage", "Kontrollpunkt", "Brist", "Godkänt", "Kontrollerad av", "Övriga anteckningar och brister", "Veckovis någon dag", "Sida 1 av"])
    assert.ok(all.includes(expected), `the PDF says ${expected}`);
  assert.ok(!all.includes("Dold i uppgiften"), "a field hidden in the task is not printed");
});

// PDF-mallar (2026-12-03): the sheet's fixed words are the document "Rondprotokoll på papper"; the defaults are today's words.
test("round paper PDF: the fixed words come from the PDF template, word for word as before", () => {
  assert.equal(ROUND_PAPER_KIND, "Rondprotokoll på papper");
  assert.equal(ROUND_PAPER_NOTE, "Fylls i för hand när tjänsten inte nås. För in resultatet i Workflow efteråt.");
  assert.equal(paperRangeCell({ min: 2, max: 5, unit: "bar" }), "2–5 bar");
  assert.equal(paperRangeCell({ min: 2, max: null, unit: "" }), "minst 2");
  assert.equal(plain(paperRangeCell({ min: null, max: 1.5, unit: "MΩ" })), "högst 1,5 MΩ");
  assert.equal(paperRangeCell({ min: null, max: null, unit: "bar" }), "", "no limit of our own invention");
  const source = text("lib/workflow/round-paper-pdf.ts");
  for (const word of ["\"Hur ofta\"", "\"Kontrollpunkt\"", "\"Övriga anteckningar och brister\"", "\"Utskrivet\""]) assert.ok(!source.includes(word), `${word} is the template's, not the generator's`);
});
