/**
 * The pictures of a filled-in protocol on the public template pages: the very PDF Workflow makes of the example answers
 * (./template-examples.ts), drawn page by page by pdf.js in a local browser and saved as webp under public/landing/mallar, with the
 * sizes in lib/workflow/template-pictures.json. Run again after a change of a template or of the protocol's look:
 *   node --import tsx scripts/landing/template-pictures.ts
 */
import { readFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";
import { formLeafBlocks, type FormDocument } from "../../lib/workflow/form-document";
import { formDisplayName } from "../../lib/workflow/form-publish";
import { createWorkflowPdfReport, defaultWorkflowReportOptions, protocolNumberOf } from "../../lib/workflow/report";
import { bankTemplates } from "../../lib/workflow/template-bank";
import { exampleValues, TEMPLATE_EXAMPLES } from "./template-examples";
import { templateFingerprint } from "./template-fingerprint";

const ROOT = path.join(__dirname, "..", "..");
const OUT = path.join(ROOT, "public", "landing", "mallar");
const WIDTH = 1100;

/** The example shows the measured values; the templates carry no limits, and none are made up here. */
const withoutLimits = (document: FormDocument): FormDocument => {
  const plain = structuredClone({ ...document, limits: [] });
  for (const block of formLeafBlocks(plain)) if (block.type === "field") block.limitKey = "";
  return plain;
};

async function main() {
  const only = process.argv[2];
  const font = (name: string) => new Uint8Array(readFileSync(path.join(ROOT, "public", "fonts", name)));
  const fontBytes = { regular: font("Manrope-Regular.ttf"), bold: font("Manrope-Bold.ttf"), fallback: font("DejaVuSans.ttf") };
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  let current = new Uint8Array();
  await page.route("http://mallar.test/**", (route) => {
    const name = new URL(route.request().url()).pathname;
    if (name === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><canvas></canvas>" });
    if (name === "/fil.pdf") return route.fulfill({ contentType: "application/pdf", body: Buffer.from(current) });
    return route.fulfill({ contentType: "text/javascript", body: readFileSync(path.join(ROOT, "node_modules", "pdfjs-dist", "build", path.basename(name))) });
  });
  await page.goto("http://mallar.test/");
  const file = path.join(ROOT, "lib", "workflow", "template-pictures.json");
  const list: Record<string, unknown> = only ? JSON.parse(readFileSync(file, "utf8")) : {};
  for (const template of bankTemplates()) {
    if (only && template.slug !== only) continue;
    const example = TEMPLATE_EXAMPLES[template.slug];
    const document = withoutLimits(template.form.document);
    const signed = Date.parse(exampleValues(template.slug, document).finalVerdict?.at ?? "");
    // Numbers without a word in them, so the protocol's number reads as one.
    const id = `mall-${String(10421 + 137 * Object.keys(TEMPLATE_EXAMPLES).indexOf(template.slug)).padStart(8, "0")}`;
    const name = formDisplayName(template.form.meta);
    current = new Uint8Array(await createWorkflowPdfReport({
      company: "Exempelbolaget AB", fontBytes, options: { ...defaultWorkflowReportOptions, time: false }, createdAt: new Date("2026-12-08T13:30:00Z"),
      tasks: [{ id, kind: "FORM", title: name, description: "", status: "COMPLETED", progress: 100, customerName: "Exempelkunden AB", projectName: "Drift och underhåll", facilityName: example.place, workOrderTitle: example.order,
        assignedToName: example.signatures[0], dueDate: "", totalDurationSec: 0, protocolNumber: protocolNumberOf(id), completedAt: new Date(signed).toISOString(), customerReceipt: { name: "Elana Strömberg", at: new Date(signed + 300_000).toISOString() }, attachments: [],
        data: { kind: "FORM", details: { templateName: name, templateVersion: 1, document, values: exampleValues(template.slug, document) } } }],
    }));
    const pages: string[] = await page.evaluate(async (width) => {
      const pdfjs = await import(/* @vite-ignore */ "http://mallar.test/pdf.min.mjs" as string);
      pdfjs.GlobalWorkerOptions.workerSrc = "http://mallar.test/pdf.worker.min.mjs";
      const pdf = await pdfjs.getDocument({ url: `/fil.pdf?${Math.random()}` }).promise;
      const result: string[] = [];
      for (let number = 1; number <= pdf.numPages; number++) {
        const sheet = await pdf.getPage(number);
        const viewport = sheet.getViewport({ scale: width / sheet.getViewport({ scale: 1 }).width });
        const canvas = window.document.createElement("canvas");
        canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
        await sheet.render({ canvas, viewport }).promise;
        result.push(canvas.toDataURL("image/png"));
      }
      return result;
    }, WIDTH);
    for (const old of readdirSync(OUT)) if (old.startsWith(`${template.slug}-`)) rmSync(path.join(OUT, old));
    let height = 0;
    for (const [index, data] of pages.entries()) {
      const info = await sharp(Buffer.from(data.split(",")[1], "base64")).webp({ quality: 82 }).toFile(path.join(OUT, `${template.slug}-${index + 1}.webp`));
      height = info.height;
    }
    list[template.slug] = { pages: pages.length, width: WIDTH, height, form: templateFingerprint(template.form.document) };
    console.log(`${template.slug}: ${pages.length} sidor`);
  }
  writeFileSync(file, `${JSON.stringify(list, null, 2)}\n`);
  await browser.close();
}
main().catch((error) => { console.error(error); process.exit(1); });
