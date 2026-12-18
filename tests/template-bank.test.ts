import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { FORM_SHARE_FORMAT, readFormPackage } from "../lib/kfid/form-share";
import { BUILTIN_FORMS } from "../lib/workflow/builtin-forms";
import { kfidForm } from "../lib/workflow/builtin-kfid-form";
import { riskForm } from "../lib/workflow/builtin-risk-form";
import { ROUND_FORMS } from "../lib/workflow/builtin-rounds";
import { TEMPLATE_ABOUT } from "../lib/workflow/template-about";
import { bankTemplate, bankTemplates, TEMPLATE_FILE_FORMAT, templateFormFile, templateOutline, templatePointCount } from "../lib/workflow/template-bank";
import { isTemplateSlug, TEMPLATE_BANK, TEMPLATE_SLUGS, templateFileName } from "../lib/workflow/template-bank-list";
import { templateFingerprint } from "../scripts/landing/template-fingerprint";
import templatePictures from "../lib/workflow/template-pictures.json";
import { drawingText, pdfDrawing } from "./helpers/pdf-drawing";
import { TEMPLATE_PDF_MARK, templateBlankPdf } from "../lib/workflow/template-bank-pdf";

/**
 * Mallbanken (beslut 2026-12-11, ärende #68): the built-in templates that may be shown on the public site. Public from the start are
 * the ten rounds and supervision templates and Riskbedömning – eleven. The el and measuring templates, Kontroll före idrifttagning and
 * every other form have no public name, and the copyright precaution (tests/framework-precaution.test.ts) holds for everything a
 * visitor can read or download: the page's text, the form file and the PDF.
 */
// The guard's own list of names (tests/framework-precaution.test.ts), kept the same here.
const NAMES = /\bEBR\b|Ymer|Metrel|Eurotest|Megger|Fluke|FLIR|EL-Info|Energiföretagen|Svensk Energi|\bESA\b/;
// The only forms that may be public, by their id. A new one is added here and in the list on purpose, never by accident.
const ALLOWED = [
  "hintek-skyddsrond", "hintek-riskbedomning", "hintek-brandskydd", "hintek-lyft-fallskydd", "hintek-truck-daglig", "hintek-reservkraft",
  "hintek-driftrond-vattenkraft", "hintek-pumpstation", "hintek-ventilation", "hintek-trycksatta", "hintek-hiss",
];
const EVERY_FORM = [kfidForm, riskForm, ...BUILTIN_FORMS, ...ROUND_FORMS];

test("only the eleven allowed templates are on the list: the ten rounds and Riskbedömning", () => {
  assert.equal(TEMPLATE_BANK.length, 11);
  assert.deepEqual([...TEMPLATE_BANK.map((entry) => entry.formId)].sort(), [...ALLOWED].sort());
  assert.deepEqual([...ROUND_FORMS.map((form) => form.id), riskForm.id].sort(), [...ALLOWED].sort(), "exactly the rounds and Riskbedömning");
  assert.equal(new Set(TEMPLATE_SLUGS).size, 11, "every public name once");
  assert.equal(bankTemplates().length, 11, "every name on the list has its form");
  for (const entry of TEMPLATE_BANK) {
    const template = bankTemplate(entry.slug);
    assert.ok(template, entry.slug);
    assert.equal(template.form.id, entry.formId);
    assert.ok(template.name && template.description && template.category, `${entry.slug}: name, line and category`);
  }
});

test("the forms outside the list never get a public name: not by id, not by a guess", () => {
  const excluded = EVERY_FORM.filter((form) => !ALLOWED.includes(form.id));
  assert.deepEqual(excluded.map((form) => form.id).sort(), ["hintek-foljelinematning-ebr", "hintek-fortlopande-kontroll", "hintek-isolationsmatning-ebr", "hintek-kontroll-fore-idrifttagning", "hintek-termografering"]);
  const public_ = bankTemplates();
  for (const form of excluded) {
    assert.equal(bankTemplate(form.id), null, `${form.id} by its id`);
    assert.equal(bankTemplate(form.id.replace(/^hintek-/, "")), null, `${form.id} without the prefix`);
    assert.equal(isTemplateSlug(form.id), false);
    assert.ok(!public_.some((template) => template.form.id === form.id || template.form.meta.name === form.meta.name), `${form.id} is not among the public templates`);
  }
  // An internal id is not a public name either, even for an allowed form: only the neutral names resolve.
  for (const id of ALLOWED) if (!(TEMPLATE_SLUGS as readonly string[]).includes(id)) assert.equal(bankTemplate(id), null, id);
  for (const odd of ["", "-", "planering", "kfid", "../skyddsrond", "Skyddsrond", "skyddsrond/", "__proto__", "constructor", null, undefined, 0, {}]) assert.equal(bankTemplate(odd), null, String(odd));
});

test("the public names and file names are neutral: small letters, digits and dashes, no organisation or maker", () => {
  for (const slug of TEMPLATE_SLUGS) {
    assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, slug);
    assert.ok(slug.length <= 60);
    assert.doesNotMatch(slug, /hintek|ebr|esa/i, slug);
    assert.equal(templateFileName(slug, "pdf"), `mall-${slug}.pdf`);
    assert.equal(templateFileName(slug, "json"), `mall-${slug}.json`);
  }
});

test("what a visitor reads carries no organisation or manufacturer names and no limit values", () => {
  for (const template of bankTemplates()) {
    const outline = templateOutline(template.form.document);
    assert.ok(outline.length >= 2, `${template.slug}: sections`);
    assert.ok(outline.every((section) => section.rows.length > 0 || section.title), template.slug);
    assert.ok(templatePointCount(template.form.document) >= 5, `${template.slug}: points`);
    for (const text of [JSON.stringify(outline), template.name, template.description, template.category, JSON.stringify(template.form.meta), JSON.stringify(template.form.document)]) assert.doesNotMatch(text, NAMES, template.slug);
    // No limit of our own: every limit is empty, to be set per facility by the one who uses the template.
    for (const limit of template.form.document.limits) assert.deepEqual([limit.low, limit.high, limit.warnLow, limit.warnHigh], [null, null, null, null], `${template.slug}: ${limit.key}`);
    // The outline is the form's own words: every checklist point and every field label is in the document.
    const source = JSON.stringify(template.form.document);
    for (const section of outline) for (const row of section.rows) if (row.kind === "checklist") for (const item of row.items) assert.ok(source.includes(JSON.stringify(item)), `${template.slug}: ${item}`);
  }
});

test("the form file is the format Importera reads, unsigned: read as a draft whose publisher is not verified", () => {
  assert.equal(TEMPLATE_FILE_FORMAT, FORM_SHARE_FORMAT);
  for (const template of bankTemplates()) {
    const file = templateFormFile(template, { publisher: "Exempel Workflow", exportedAt: "2026-12-11T10:00:00.000Z" });
    assert.equal("signature" in file, false, "never signed: it is made in the visitor's browser");
    assert.equal(file.exportedBy.hintek, false, "never passed off as a Workflow original");
    assert.equal(file.forms.length, 1);
    assert.equal(file.forms[0].sourceTemplateId, template.form.id);
    const text = JSON.stringify(file);
    assert.doesNotMatch(text, NAMES, template.slug);
    assert.doesNotMatch(text, /organizationId|createdBy|userId|email/i, "nothing of a company or a person");
    const read = readFormPackage(JSON.parse(text));
    assert.equal(read.verified, false, template.slug);
    assert.equal(read.warning, undefined);
    assert.equal(read.pkg.forms[0].meta.name, template.form.meta.name);
    assert.deepEqual(read.pkg.forms[0].document, template.form.document, `${template.slug}: the document survives the file unchanged`);
  }
});

test("every template can be drawn as an empty PDF with the site's own typefaces, marked as a template", async () => {
  const font = (name: string) => new Uint8Array(readFileSync(path.join(__dirname, "..", "public", "fonts", name)));
  const fontBytes = { regular: font("Manrope-Regular.ttf"), bold: font("Manrope-Bold.ttf"), fallback: font("DejaVuSans.ttf") };
  assert.equal(TEMPLATE_PDF_MARK, "MALL");
  for (const template of bankTemplates()) {
    const bytes = await templateBlankPdf(template, { company: "Exempel Workflow", fontBytes, createdAt: new Date("2026-12-11T10:00:00Z") });
    assert.equal(Buffer.from(bytes.subarray(0, 5)).toString("latin1"), "%PDF-", template.slug);
    assert.ok(bytes.length > 5_000, `${template.slug}: ${bytes.length} bytes`);
  }
});

test("the empty PDF can be filled in by hand: the answers to tick, every column, the scales and when a text applies (2026-12-12)", async () => {
  const font = (name: string) => new Uint8Array(readFileSync(path.join(__dirname, "..", "public", "fonts", name)));
  const fontBytes = { regular: font("Manrope-Regular.ttf"), bold: font("Manrope-Bold.ttf"), fallback: font("DejaVuSans.ttf") };
  const textOf = async (slug: "lyft-och-fallskydd" | "riskbedomning" | "daglig-tillsyn-truck" | "tillsyn-vattenkraft") => JSON.stringify(drawingText(await pdfDrawing(await templateBlankPdf(bankTemplate(slug)!, { company: "Exempel AB", fontBytes }))));
  const lift = await textOf("lyft-och-fallskydd");
  for (const word of ["Märkning / serienummer", "Rundslinga", "Kasseras", "Redskap 3", "Periodisk kontroll"]) assert.ok(lift.includes(word), word);
  // A template with a date of its own does not ask for Workflow's own words as well.
  assert.ok(!lift.includes("Uppgift") && !lift.includes("Projekt"));
  const risk = await textOf("riskbedomning");
  for (const word of ["1 – Mycket osannolik", "5 – Katastrofal", "Instruktion och organisation", "Projekt"]) assert.ok(risk.includes(word), word);
  const truck = await textOf("daglig-tillsyn-truck");
  for (const word of ["Om Nej: Ställ av trucken", "Diesel/bensin", "Observera"]) assert.ok(truck.includes(word), word);
  // No limit is set, so no table of "ej angivet".
  assert.ok(!(await textOf("tillsyn-vattenkraft")).includes("ej angivet"));
});

test("every template has a search title and a text beside the picture: ordinary sentences, no foreign names", () => {
  for (const slug of TEMPLATE_SLUGS) {
    const { title, about } = TEMPLATE_ABOUT[slug];
    assert.ok(title.length <= 60 && /mall|checklista/.test(title), title);
    assert.ok(about.length >= 180 && about.length <= 600, `${slug}: ${about.length}`);
    assert.doesNotMatch(`${title} ${about}`, NAMES);
  }
  assert.equal(new Set(Object.values(TEMPLATE_ABOUT).map((item) => item.title)).size, TEMPLATE_SLUGS.length);
});

test("the pictures of a filled-in protocol belong to today's templates: run scripts/landing/template-pictures.ts after a change", () => {
  // The public pages and their pictures are Cloud's (public/landing); the core edition has neither.
  const pictures = path.join(__dirname, "..", "public", "landing", "mallar");
  const cloud = existsSync(path.join(__dirname, "..", "public", "landing"));
  for (const template of bankTemplates()) {
    const entry = templatePictures[template.slug];
    assert.equal(entry?.form, templateFingerprint(template.form.document), template.slug);
    if (cloud) for (let page = 1; page <= entry.pages; page++) assert.ok(existsSync(path.join(pictures, `${template.slug}-${page}.webp`)), `${template.slug} ${page}`);
  }
});

test("the page's code makes the files in the browser: no server route, nothing from outside the site", () => {
  const read = (file: string) => readFileSync(path.join(__dirname, "..", file), "utf8");
  // The list file is safe for every bundle: it carries no form.
  assert.doesNotMatch(read("lib/workflow/template-bank-list.ts"), /^import /m);
  // The PDF helper and the bank do not reach for a server, a database or the network.
  for (const file of ["lib/workflow/template-bank.ts", "lib/workflow/template-bank-pdf.ts"]) assert.doesNotMatch(read(file), /server-only|prisma|node:|fetch\(|https?:\/\//, file);
});
