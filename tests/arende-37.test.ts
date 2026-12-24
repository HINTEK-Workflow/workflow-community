// Ärende #37 (beta_c, 0.99.1; 2026-12-05): ÄTA-beloppet says which amount is which, removing a customer that has invoices
// warns with the number and offers Arkivera instead, and Avsluta projekt says what happens and takes an optional reason.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ataAmountSummary, quoteChangeWithVat } from "../lib/quotes/model";
import { archiveOutcomeMessage, customerRemovalWarning, planArchive } from "../lib/kfid/bulk-selection";
import { PROJECT_CLOSE_EFFECTS, PROJECT_CLOSE_REASON_MAX, projectClosedSummary } from "../lib/workflow/project-status";

const text = (file: string) => readFileSync(file, "utf8");

test("ÄTA: the sum replaces the accepted version, the change is what is added, with and without VAT", () => {
  const change = { netBefore: 1774.4, netAfter: 2218, netDelta: 443.6 };
  const summary = ataAmountSummary(change, { ofVersion: 1, vatPercent: 25, reverseVat: false, rot: false });
  assert.match(summary.text, /ersätter version 1/);
  assert.match(summary.text, /inte ett tillägg/);
  assert.deepEqual(summary.rows.map((row) => row.label), ["Accepterad version 1, exkl. moms", "Ny summa för hela offerten, exkl. moms", "Ändring exkl. moms", "Ändring inkl. moms"]);
  assert.equal(summary.rows[2]!.value, "+443,60 kr");
  assert.equal(summary.rows[3]!.value, `+${(quoteChangeWithVat(change, 25)).toFixed(2).replace(".", ",")} kr`);
  // Reverse charge: no VAT row; ROT: the change before the deduction; a smaller ÄTA has a real minus sign.
  assert.equal(ataAmountSummary(change, { ofVersion: 1, vatPercent: 0, reverseVat: true, rot: false }).rows.length, 3);
  assert.equal(ataAmountSummary(change, { ofVersion: 2, vatPercent: 25, reverseVat: false, rot: true }).rows[3]!.label, "Ändring inkl. moms, före ROT-avdrag");
  assert.equal(ataAmountSummary({ netBefore: 1000, netAfter: 800, netDelta: -200 }, { ofVersion: 1, vatPercent: 25, reverseVat: false, rot: false }).rows[2]!.value, "−200,00 kr");
  // The editor and the customer's page read the same words.
  assert.match(text("features/quotes/quote-editor.tsx"), /ataAmountSummary\(/);
  assert.match(text("features/quotes/customer-quote.tsx"), /ataAmountSummary\(/);
});

test("removing customers that have invoices: the number, the invoices kept, and Arkivera offered", () => {
  assert.equal(customerRemovalWarning("delete", { a: 0 }, ["a"]), null, "no invoices, the ordinary question");
  const one = customerRemovalWarning("delete", { a: 3 }, ["a"])!;
  assert.equal(one.title, "Kunden har 3 fakturor");
  assert.match(one.message, /bokföringsreglerna/);
  assert.match(one.message, /Arkivera kunden i stället/);
  const many = customerRemovalWarning("delete", { a: 1, b: 0, c: 2 }, ["a", "b", "c"])!;
  assert.equal(many.title, "2 av kunderna har 3 fakturor");
  assert.match(many.message, /Arkivera kunderna i stället/);
  assert.equal(customerRemovalWarning("purge", { a: 1 }, ["a"])!.title, "Kunden har 1 faktura");
  assert.match(customerRemovalWarning("purge", { a: 1 }, ["a"])!.message, /fakturorna står kvar med köparens namn/);
  // The shared confirmation card, with Arkivera i stället as its third choice, in the register and on the customer's page.
  for (const file of ["features/kfid/record-archive.tsx", "features/kfid/customer-card.tsx"]) {
    const source = text(file);
    assert.match(source, /customerRemovalWarning\(/, file);
    assert.match(source, /alternative: \{ label: "Arkivera i stället" \}/, file);
  }
});

test("Arkivera and Ta tillbaka: one at a time per state, nothing skipped silently", () => {
  const now = new Date();
  const found = [{ id: "a", deletedAt: null, archivedAt: null }, { id: "b", deletedAt: null, archivedAt: now }, { id: "c", deletedAt: now, archivedAt: null }];
  assert.deepEqual(planArchive(true, ["a", "b", "c", "x"], found), { apply: ["a"], failed: [
    { id: "b", reason: "Kunden är redan arkiverad." }, { id: "c", reason: "Posten ligger i papperskorgen. Återställ den först." }, { id: "x", reason: "Posten finns inte." },
  ] });
  assert.deepEqual(planArchive(false, ["a", "b"], found).apply, ["b"]);
  assert.deepEqual(archiveOutcomeMessage("archive", { ok: 2, failed: [] }), { text: "2 kunder arkiverade.", error: false });
  assert.equal(archiveOutcomeMessage("unarchive", { ok: 1, failed: [] }).text, "1 kund tillbaka i kundlistan.");
  // An archived customer is never a choice, and the register has Arkiverade beside Papperskorg.
  assert.match(text("lib/kfid/job-access.ts"), /deletedAt: null, archivedAt: null/);
  assert.match(text("lib/kfid/records.ts"), /"archivedAt" IS NULL/);
  assert.match(text("features/kfid/customer-register-layout.tsx"), /data-testid="customer-archived-toggle"><Archive \/>Arkiverade/);
  assert.match(text("prisma/migrations/20261205100000_customer_archive/migration.sql"), /ADD COLUMN IF NOT EXISTS "archivedAt"/);
});

test("Avsluta projekt: what stops, what stays, and an optional reason in Händelser", () => {
  assert.equal(projectClosedSummary(""), "Projektet avslutades");
  assert.equal(projectClosedSummary(null), "Projektet avslutades");
  assert.equal(projectClosedSummary("  Godkänt av\nbeställaren "), "Projektet avslutades. Skäl: Godkänt av beställaren");
  assert.equal(projectClosedSummary("x".repeat(500)).length, "Projektet avslutades. Skäl: ".length + PROJECT_CLOSE_REASON_MAX);
  assert.match(PROJECT_CLOSE_EFFECTS.stops, /lägga till eller koppla arbetsordrar/);
  assert.match(PROJECT_CLOSE_EFFECTS.stays, /blir kvar/);
  const page = text("features/kfid/workflow-projects.tsx");
  assert.match(page, /data-testid="project-close-dialog"/);
  assert.match(page, /label="Skäl \(valfritt\)"/);
  assert.match(text("app/api/projects/route.ts"), /reason: z\.string\(\)\.trim\(\)\.max\(PROJECT_CLOSE_REASON_MAX\)\.optional\(\)/);
  assert.match(text("features/kfid/local-workspace-store.ts"), /projectClosedSummary\(reason\)/, "Local keeps the reason the same way");
});
