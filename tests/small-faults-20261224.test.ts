import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import ExcelJS from "exceljs";

process.env.STORAGE_ROOT = mkdtempSync(join(tmpdir(), "wf-small-faults-"));

/** Småfelen ur granskningen 2026-12-23, del D (2026-12-24: "Hjälptexterna och småfelen"). */

test("a renamed text file is no Word or Excel file; a real workbook is kept", async () => {
  const { isOfficeFile } = await import("../lib/import/zip-entry");
  const fake = Buffer.from("PK detta är bara text");
  assert.equal(isOfficeFile(fake, "docx"), false);
  assert.equal(isOfficeFile(fake, "xlsx"), false);
  const book = new ExcelJS.Workbook();
  book.addWorksheet("Blad").addRow(["Rad"]);
  const real = Buffer.from(await book.xlsx.writeBuffer());
  assert.equal(isOfficeFile(real, "xlsx"), true);
  assert.equal(isOfficeFile(real, "docx"), false, "a workbook named docx is refused");
  assert.equal(isOfficeFile(real.subarray(0, real.length / 2), "xlsx"), false, "half a file is refused");
});

test("a stored file that is gone answers 404", async () => {
  const { read, store } = await import("../lib/kfid/storage");
  const key = await store(new Uint8Array([1, 2, 3]), "txt");
  assert.deepEqual([...await read(key)], [1, 2, 3]);
  await assert.rejects(read("finns-inte.txt"), (error: Error & { status?: number }) => error.status === 404 && error.message === "Filen saknas.");
});

test("a place named by its address is written once in the quote", async () => {
  const { placeText } = await import("../lib/quotes/quote-report");
  assert.equal(placeText({ name: "Provgatan 5", address: "Provgatan 5, 123 45 Provstad" }), "Provgatan 5, 123 45 Provstad");
  assert.equal(placeText({ name: "Provgatan 5", address: "Provgatan 55, 123 45 Provstad" }), "Provgatan 5, Provgatan 55, 123 45 Provstad");
  assert.equal(placeText({ name: "Verkstaden", address: "Provgatan 5" }), "Verkstaden, Provgatan 5");
  assert.equal(placeText({ name: "Verkstaden", address: "" }), "Verkstaden");
});

test("the days before a person came into the company are not missing time", async () => {
  const { weekGap } = await import("../features/overview/me-tab");
  const { timeGaps } = await import("../lib/overview/team-followup");
  const days = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"].map((date) => ({ date, minutes: 0 }));
  assert.equal(weekGap({ ordinaryMinutes: 2400, days, since: "2026-11-04" }, "2026-11-04"), null, "a new account");
  assert.equal(weekGap({ ordinaryMinutes: 2400, days, since: "2026-11-03" }, "2026-11-06"), "Ons–Tors saknar 16 h");
  assert.equal(weekGap({ ordinaryMinutes: 2400, days }, "2026-11-04"), "Mån–Tis saknar 16 h");
  const team = (since?: string) => timeGaps({ members: [{ id: "a", name: "A", dayMinutes: 480, since }], entries: [], days: ["2026-11-02", "2026-11-03"], swedishDay: String });
  assert.equal(team("2026-11-04").length, 0);
  assert.equal(team("2026-11-02")[0].missingMinutes, 480);
  assert.equal(team()[0].missingMinutes, 960);
});
