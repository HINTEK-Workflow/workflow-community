import { test } from "node:test";
import assert from "node:assert/strict";
import { ROUND_FORMS } from "../lib/workflow/builtin-rounds";
import { formApprovalTotals, formLeafBlocks, formRowFindingLevel, formRowIsFinding, formRowsWithoutOrder, formValuesSchema, type FormDocument, type FormTableBlock } from "../lib/workflow/form-document";
import { taskRound } from "../lib/workflow/form-schedule";
import { protocolFindings, roundFindings, roundFollowUpCounts } from "../lib/workflow/round-follow-up";
import { documentAfterOrderSave, documentWithProtocolFindings, type StoredOrder } from "../lib/self-inspection/deviation-link";
import { emptySelfInspectionDocument } from "../lib/self-inspection/model";
import { FIXED_ON_SITE_ACTION, protocolDeviationDrafts, protocolDeviationType } from "../lib/self-inspection/protocol-deviations";

// Ärende #20 and #21 (betatestaren, 0.98.1; 2026-12-04): a brist from a round is in Avvikelser too, the counts agree
// everywhere, and a round's points judged OK / Ej OK are counted as kontrollpunkter.

const form = (id: string) => ROUND_FORMS.find((item) => item.id === id)!.document as FormDocument;
const safety = form("hintek-skyddsrond");
const gear = form("hintek-lyft-fallskydd");
const tableOf = (document: FormDocument, key: string) => formLeafBlocks(document).find((block): block is FormTableBlock => block.type === "table" && block.key === key)!;
const brister = tableOf(safety, "avvikelser");
const values = (rows: unknown[], extra: Record<string, unknown> = {}) => formValuesSchema.parse({ tables: { avvikelser: rows }, round: { scheduleId: "s1", occurrence: "2026-12-03" }, ...extra });

// The tester's brist: a point Ej OK, Registrera brist, severity Låg.
const fromPoint = { id: "r1", source: { checklist: "ordning", item: "ordning-4" }, cells: { punkt: "Brandsläckare är kontrollerade och åtkomliga", beskrivning: "Skymd av pall", allvarlighet: "Låg" } };
const freeLow = { id: "r2", cells: { punkt: "Städning", beskrivning: "Lite skräp", allvarlighet: "Låg" } };
const open = { id: "r3", cells: { punkt: "Nödbelysning", beskrivning: "Trasig", allvarlighet: "Hög", atgard: "Byt armatur" } };
const fixed = { id: "r4", cells: { punkt: "Nödutgång", beskrivning: "Blockerad", allvarlighet: "Medel", direkt: true, atgard: "Pallen flyttad" } };
const ordered = { id: "r5", workOrderId: "wo1", cells: { punkt: "Elcentral", beskrivning: "Öppen lucka", allvarlighet: "Medel" } };
const rows = [fromPoint, freeLow, open, fixed, ordered, { id: "r6", cells: {} }, { id: "r7", example: true, cells: { punkt: "Exempel", allvarlighet: "Hög" } }];

test("#20/#33 a brist: a point judged Ej OK and every row added to a list of brister are one, whatever the severity; empty and example rows are not", () => {
  const parsed = values(rows).tables.avvikelser!;
  assert.deepEqual(parsed.map((row) => formRowIsFinding(brister, row)), [true, true, true, true, true, false, false]);
  // Kontroll av lyftredskap: a redskap that is Godkänd is no brist, one that is Kasseras is.
  const redskap = tableOf(gear, "redskap");
  const gearRow = (bedomning: string) => ({ cells: { mark: "S-1", typ: "Sele", band: "OK", bedomning } });
  assert.equal(formRowIsFinding(redskap, gearRow("Godkänd")), false);
  assert.equal(formRowIsFinding(redskap, gearRow("Kasseras")), true);
});

// Ärende #33 (Dot, 0.99.1; 2026-12-05): a brist added by hand with Observera in a truck protocol of its own (no round) was
// in the locked protocol but not in Avvikelser. Every row of a list of brister is one, Observera too – in a protocol of its own and,
// on the owner's word the same day ("Ja, samma i driftronder"), in a round as well – and the counts still agree.
test("#33 a protocol of its own: every brist added to its list counts, Observera too, on the same way to Avvikelser", () => {
  const truck = form("hintek-truck-daglig");
  const list = tableOf(truck, "avvikelser");
  const observe = { id: "t1", cells: { punkt: "Gaffel", beskrivning: "Liten spricka i lacken", allvarlighet: "Observera" } };
  const serious = { id: "t2", cells: { punkt: "Broms", beskrivning: "Tar sent", allvarlighet: "Åtgärdas" } };
  const standalone = formValuesSchema.parse({ tables: { avvikelser: [observe, serious, { id: "t3", cells: {} }] } });
  assert.equal(formRowIsFinding(list, observe, { standalone: true }), true, "Observera in a protocol of its own");
  assert.equal(formRowIsFinding(list, observe), true, "the same in a round");
  assert.deepEqual(roundFindings(truck, standalone).map((finding) => [finding.rowId, finding.level]), [["t1", "LOW"], ["t2", "NORMAL"]], "Observera is Låg in the log");
  assert.equal(formRowsWithoutOrder(truck, standalone), 2, "Färdigställ counts the same two");
  const drafts = protocolDeviationDrafts({ kind: "FORM", data: { details: { document: truck, values: standalone } } }, { hasProgram: false, logged: new Set() });
  assert.deepEqual(drafts.map((draft) => [draft.rowId, draft.severity]), [["t1", "LOW"], ["t2", "NORMAL"]], "both go to Avvikelser when it is färdigställt");
  // The same truck protocol in a round: Observera is a brist there too, and every count says the same.
  const inRound = formValuesSchema.parse({ tables: { avvikelser: [observe, serious] }, round: { scheduleId: "s1", occurrence: "2026-12-05" } });
  assert.deepEqual(roundFindings(truck, inRound).map((finding) => finding.rowId), ["t1", "t2"]);
  assert.equal(formRowsWithoutOrder(truck, inRound), 2);
  assert.deepEqual(protocolDeviationDrafts({ kind: "FORM", data: { details: { document: truck, values: inRound } } }, { hasProgram: false, logged: new Set() }).map((draft) => draft.rowId), ["t1", "t2"]);
  // A table of checked objects (not a list of brister) is unchanged in a protocol of its own: Godkänd is no brist.
  const redskap = tableOf(gear, "redskap");
  assert.equal(formRowIsFinding(redskap, { cells: { mark: "S-1", typ: "Sele", band: "OK", bedomning: "Godkänd" } }, { standalone: true }), false);
});

test("#20 the counts agree: Driftronder, the round's work order (Från ronden) and Färdigställ read the same number", () => {
  const all = values(rows);
  const counts = roundFollowUpCounts(roundFindings(safety, all));
  assert.deepEqual(counts, { total: 5, fixedOnSite: 1, withOrder: 1, open: 3, handled: 2 });
  assert.equal(formRowsWithoutOrder(safety, all), counts.open, "Färdigställ and Driftronder");
  const round = taskRound({ id: "p1", status: "COMPLETED", data: { kind: "FORM", details: { document: safety, values: all } } });
  assert.equal(round?.openDeviations, counts.open, "Driftronder's Brister utan arbetsorder");
  // The tester's own case: one Låg brist from a point, nothing else – 1 everywhere (it was 1 on the work order and 0 on Driftronder).
  const one = values([fromPoint]);
  assert.equal(roundFollowUpCounts(roundFindings(safety, one)).open, 1);
  assert.equal(formRowsWithoutOrder(safety, one), 1);
  assert.equal(taskRound({ id: "p1", status: "COMPLETED", data: { kind: "FORM", details: { document: safety, values: one } } })?.openDeviations, 1);
});

test("#20 the severity on the log's scale: below the deviation options Låg, the last of them Hög, the rest Normal", () => {
  assert.equal(formRowFindingLevel(brister, { cells: { allvarlighet: "Låg" } }), "LOW");
  assert.equal(formRowFindingLevel(brister, { cells: { allvarlighet: "Medel" } }), "NORMAL");
  assert.equal(formRowFindingLevel(brister, { cells: { allvarlighet: "Hög" } }), "HIGH");
  assert.equal(formRowFindingLevel(brister, { cells: {} }), "NORMAL");
  // Several columns: the most serious counts (a redskap OK on the band but Kasseras).
  assert.equal(formRowFindingLevel(tableOf(gear, "redskap"), { cells: { band: "OK", bedomning: "Kasseras" } }), "NORMAL");
});

test("#20 the entries: title from the point, the comment as Åtgärd, Åtgärdad direkt closed, rows already in the log left out", () => {
  const protocol = { kind: "FORM", data: { kind: "FORM", details: { document: safety, values: values(rows) } } };
  const drafts = protocolDeviationDrafts(protocol, { hasProgram: false, logged: new Set(["r5"]) });
  assert.deepEqual(drafts.map((item) => item.rowId), ["r1", "r2", "r3", "r4"]);
  assert.deepEqual(drafts[0], { rowId: "r1", title: "Brandsläckare är kontrollerade och åtkomliga", description: "Skymd av pall", action: "", severity: "LOW", category: "ROUTINE", type: "OTHER", fixedOnSite: false });
  assert.equal(drafts[1]!.severity, "LOW", "a row added with Låg is a brist, Låg in the log");
  assert.deepEqual([drafts[2]!.severity, drafts[2]!.category, drafts[2]!.action], ["HIGH", "IMMEDIATE", "Byt armatur"]);
  assert.deepEqual([drafts[3]!.fixedOnSite, drafts[3]!.action], [true, "Pallen flyttad"]);
  assert.deepEqual(protocolDeviationDrafts({ kind: "WORK_ORDER", data: protocol.data }, { hasProgram: false, logged: new Set() }), [], "only a protocol");
  assert.equal(protocolFindings({ details: { document: { nonsense: true } } }).length, 0, "an unreadable protocol has none");
  // Åtgärdad direkt without a comment still says what happened.
  const bare = protocolDeviationDrafts({ kind: "FORM", data: { details: { document: safety, values: values([{ id: "x", cells: { punkt: "Skylt", allvarlighet: "Låg", direkt: true } }]) } } }, { hasProgram: false, logged: new Set() });
  assert.equal(bare[0]!.action, FIXED_ON_SITE_ACTION);
  assert.equal(protocolDeviationType({ formArea: "kfid", hasProgram: true }), "SELF_INSPECTION");
  assert.equal(protocolDeviationType({ formArea: "kfid", hasProgram: false }), "OTHER");
  assert.equal(protocolDeviationType({ formArea: "forms", hasProgram: true }), "OTHER");
});

test("#20 Local and the demo: Färdigställ logs the brister once, linked to the row's work order, by the person who färdigställde", () => {
  const by = { id: "u1", name: "Elna Strömtång" };
  const now = "2026-12-03T20:56:00.000Z";
  const protocol: StoredOrder = { id: "p1", kind: "FORM", title: "Skyddsrond 3 dec", status: "COMPLETED", data: { kind: "FORM", details: { document: safety, values: values(rows) } } };
  const order: StoredOrder = { id: "wo1", kind: "WORK_ORDER", title: "Åtgärda: Elcentral", status: "PLANNED", createdAt: now, data: { kind: "WORK_ORDER", details: { source: { taskId: "p1", rowId: "r5" } } } };
  const ids = ["d1", "d2", "d3", "d4", "d5", "d6"];
  const doc = documentAfterOrderSave(emptySelfInspectionDocument(), { order: protocol, previousStatus: "IN_PROGRESS", by, now, tasks: [protocol, order], newId: () => ids.shift()! });
  const entries = doc.deviations;
  assert.deepEqual(entries.map((item) => [item.number, item.source?.rowId, item.status, item.severity, item.workOrderId ?? null]), [
    [1, "r1", "OPEN", "LOW", null], [2, "r2", "OPEN", "LOW", null], [3, "r3", "OPEN", "HIGH", null], [4, "r4", "DONE", "NORMAL", null], [5, "r5", "IN_PROGRESS", "NORMAL", "wo1"],
  ]);
  assert.deepEqual([entries[3]!.closedAt, entries[3]!.closedByName, entries[3]!.action], [now, "Elna Strömtång", "Pallen flyttad"]);
  assert.ok(entries.every((item) => item.reportedById === "u1" && item.source?.taskId === "p1" && item.source.title === "Skyddsrond 3 dec" && item.kind === "DEVIATION"));
  // Reopened and färdigställt again: nothing twice; a new brist is added after the others.
  const again = documentWithProtocolFindings(doc, { protocol, previousStatus: "IN_PROGRESS", by, now, tasks: [protocol, order], newId: () => "d9" });
  assert.equal(again, doc);
  const more: StoredOrder = { ...protocol, data: { kind: "FORM", details: { document: safety, values: values([...rows, { id: "r8", cells: { punkt: "Stege", beskrivning: "Sprucken", allvarlighet: "Medel" } }]) } } };
  const added = documentWithProtocolFindings(doc, { protocol: more, previousStatus: "IN_PROGRESS", by, now, tasks: [more, order], newId: () => "d9" });
  assert.deepEqual(added.deviations.slice(5).map((item) => [item.id, item.number, item.source?.rowId]), [["d9", 6, "r8"]]);
  // Only when it is färdigställt now: a save of a finished one, or one still in progress, logs nothing.
  assert.equal(documentWithProtocolFindings(emptySelfInspectionDocument(), { protocol, previousStatus: "COMPLETED", by, now, tasks: [] }).deviations.length, 0);
  assert.equal(documentWithProtocolFindings(emptySelfInspectionDocument(), { protocol: { ...protocol, status: "IN_PROGRESS" }, previousStatus: "PLANNED", by, now, tasks: [] }).deviations.length, 0);
  // Without the tasks (an older caller) a protocol changes nothing, as before.
  assert.equal(documentAfterOrderSave(emptySelfInspectionDocument(), { order: protocol, previousStatus: "IN_PROGRESS", by, now }).deviations.length, 0);
});

test("#21 a round's points judged OK / Ej OK count: 25 kontrollpunkter, 24 godkända; Ej aktuellt is left out", () => {
  const checklists = formLeafBlocks(safety).filter((block) => block.type === "checklist");
  const answers = (state: (index: number) => string) => {
    let index = 0;
    return Object.fromEntries(checklists.map((block) => [block.key, Object.fromEntries((block.type === "checklist" ? block.items : []).map((item) => [item.id, { state: state(index++) }]))]));
  };
  const totals = (state: (index: number) => string) => {
    const list = formApprovalTotals(safety, formValuesSchema.parse({ checklists: answers(state) }));
    return [list.reduce((sum, item) => sum + item.total, 0), list.reduce((sum, item) => sum + item.ok, 0)];
  };
  assert.deepEqual(totals((index) => index === 3 ? "NOT_OK" : "OK"), [25, 24]);
  assert.deepEqual(totals((index) => index < 5 ? "NA" : "OK"), [20, 20], "a moment all Ej aktuellt adds nothing");
  // Before anything is answered every point counts, none approved.
  assert.deepEqual([formApprovalTotals(safety, formValuesSchema.parse({})).reduce((sum, item) => sum + item.total, 0)], [25]);
});
