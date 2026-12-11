import assert from "node:assert/strict";
import test from "node:test";
import QRCode from "qrcode";
import {
  CUSTOM_FORMAT_ID, DEFAULT_FORMAT_ID, LABEL_FORMATS, customProblem, customToFormat, findFormat, formatMm, sanitizeCustom,
} from "../lib/labels/formats";
import {
  CSS_PX_PER_MM, DETAIL_PT_MAX, MAX_COPIES, QR_SMALL_MM, QR_TOO_SMALL_MM, TITLE_PT_MAX, contentLayout, pageLayout, paginate, printCss,
  qrModuleMm, qrWarning, wrapText,
} from "../lib/labels/layout";
import {
  LABEL_STORE_KEY, MAX_PROFILES, defaultSettings, emptyStore, parseStore, removeOwnFormat, removeProfile, sanitizeSettings, saveOwnFormat,
  saveProfile, serializeStore, settingsFormat, settingsFrame,
} from "../lib/labels/settings";
import {
  DYMO_DPI, DYMO_ORIGINS, DymoError, TWIPS_PER_MM, dymoLabelXml, dymoPlatformSupported, dymoPrintParamsXml, findDymoService, listDymoPrinters,
  parseDymoPrinters, printDymoLabel, unwrapAnswer, xmlEscape, type Fetcher,
} from "../lib/labels/dymo";

// QR-etiketter på A4 och etikettskrivare (2026-12-10): formats, layout, settings and the DYMO adapter.

test("the formats: A4 as before by default, label printers of several makes, every size sane", () => {
  assert.equal(DEFAULT_FORMAT_ID, "a4-small");
  const ids = LABEL_FORMATS.map((format) => format.id);
  assert.equal(new Set(ids).size, ids.length, "each id once");
  for (const format of LABEL_FORMATS) {
    assert.ok(format.widthMm >= 10 && format.heightMm >= 10, format.id);
    if (format.kind === "sheet") {
      const layout = pageLayout(format);
      const last = layout.slots[layout.slots.length - 1];
      assert.ok(last.xMm + format.widthMm <= 210 + 0.01 && last.yMm + format.heightMm <= 297 + 0.01, `${format.id}: the grid fits on A4`);
    }
    if (format.dymo) assert.ok(Math.abs(Math.max(format.dymo.acrossMm, format.dymo.alongMm) - Math.max(format.widthMm, format.heightMm)) < 1.5, `${format.id}: the DYMO paper is the label's size`);
  }
  assert.ok(LABEL_FORMATS.some((format) => format.dymo), "DYMO formats");
  assert.ok(LABEL_FORMATS.some((format) => /Brother/.test(format.fits ?? "")) && LABEL_FORMATS.some((format) => /Zebra/.test(format.fits ?? "")));
  // The old two sizes keep their grid: three and two per row with a frame to cut along.
  assert.deepEqual([pageLayout(findFormat("a4-small")).columns, pageLayout(findFormat("a4-large")).columns], [3, 2]);
  assert.equal(findFormat("a4-small").frame, true);
  assert.equal(pageLayout(findFormat("a4-21")).perPage, 21);
  assert.equal(pageLayout(findFormat("a4-8")).perPage, 8);
  // A maker's name only says which labels fit, never in a format's name.
  for (const format of LABEL_FORMATS) assert.doesNotMatch(format.name, /DYMO|Brother|Zebra|TSC|Avery/i, format.id);
});

test("a roll is one label per page, exactly the label's size, turned for Stående", () => {
  const format = findFormat("roll-89x36");
  assert.deepEqual(pick(pageLayout(format, "landscape")), { pageWidthMm: 89, pageHeightMm: 36, perPage: 1 });
  assert.deepEqual(pick(pageLayout(format, "portrait")), { pageWidthMm: 36, pageHeightMm: 89, perPage: 1 });
  assert.match(printCss(pageLayout(format)), /@page \{ size: 89mm 36mm; margin: 0; \}/);
  assert.match(printCss(pageLayout(findFormat("a4-small"))), /size: 210mm 297mm/);
  assert.match(printCss(pageLayout(format)), /body > \*:not\(\.label-print\) \{ display: none !important; \}/, "only the printed copy");
});
const pick = ({ pageWidthMm, pageHeightMm, perPage }: { pageWidthMm: number; pageHeightMm: number; perPage: number }) => ({ pageWidthMm, pageHeightMm, perPage });

test("own sizes: kept in range, checked in the page's words, a sheet filled with as many as fit", () => {
  assert.deepEqual(sanitizeCustom({ widthMm: 5, heightMm: 900, kind: "roll", name: "  Kabel\n märkning " }), { id: CUSTOM_FORMAT_ID, name: "Kabel märkning", kind: "roll", widthMm: 10, heightMm: 297, marginMm: 10, gapMm: 3 });
  assert.equal(customProblem({ widthMm: 8, heightMm: 20, kind: "roll" }), "Minst 10 mm åt varje håll.");
  assert.equal(customProblem({ widthMm: Number.NaN, heightMm: 20, kind: "roll" }), "Ange bredd och höjd i millimeter.");
  assert.equal(customProblem({ widthMm: 200, heightMm: 20, kind: "sheet", marginMm: 10 }), "Etiketten får inte plats på A4 med den marginalen.");
  assert.equal(customProblem({ widthMm: 50, heightMm: 30, kind: "sheet", marginMm: 10 }), null);
  const sheet = pageLayout(customToFormat(sanitizeCustom({ kind: "sheet", widthMm: 50, heightMm: 30, marginMm: 10, gapMm: 3 })));
  assert.deepEqual([sheet.columns, sheet.rows], [3, 8]);
  assert.equal(formatMm(63.5), "63,5");
  assert.equal(customToFormat(sanitizeCustom({ widthMm: 40, heightMm: 20 })).name, "Eget mått 40 × 20 mm");
});

test("the label's content: the code as large as the label allows, the text beside or under it, sizes never above the old ones", () => {
  const wide = contentLayout(89, 28, 2, { showTitle: true, showDetails: true }, true);
  assert.equal(wide.direction, "row");
  assert.equal(wide.qr.sizeMm, 24);
  assert.ok(wide.text && wide.text.xMm >= wide.qr.xMm + wide.qr.sizeMm, "text beside the code");
  assert.equal(wide.titlePt, TITLE_PT_MAX);
  const square = contentLayout(25, 25, 2, { showTitle: true, showDetails: false }, true);
  assert.equal(square.direction, "column");
  assert.ok(square.text && square.text.yMm >= square.qr.yMm + square.qr.sizeMm, "text under the code");
  const bare = contentLayout(25, 25, 2, { showTitle: false, showDetails: false }, true);
  assert.equal(bare.text, null);
  assert.equal(bare.qr.sizeMm, 21, "without text the code fills the label");
  for (const format of LABEL_FORMATS) {
    const layout = pageLayout(format);
    const content = contentLayout(layout.labelWidthMm, layout.labelHeightMm, 3, { showTitle: true, showDetails: true }, true);
    assert.ok(content.qr.xMm >= 0 && content.qr.yMm >= 0 && content.qr.xMm + content.qr.sizeMm <= layout.labelWidthMm + 0.01 && content.qr.yMm + content.qr.sizeMm <= layout.labelHeightMm + 0.01, `${format.id}: the code lies on the label`);
    assert.ok(content.titlePt <= TITLE_PT_MAX && content.detailPt <= DETAIL_PT_MAX, format.id);
  }
  // The old A4 sizes keep codes of about the old 28 and 45 mm.
  assert.ok(Math.abs(contentLayout(60.6, 36, 3, { showTitle: true, showDetails: true }, true).qr.sizeMm - 28) < 1.5);
  assert.ok(Math.abs(contentLayout(93, 53, 3, { showTitle: true, showDetails: true }, true).qr.sizeMm - 45) < 2);
});

test("QR readability: a size warning, and every format's code has dots large enough at 300 dpi", async () => {
  assert.equal(qrWarning(QR_SMALL_MM), null);
  assert.match(qrWarning(QR_SMALL_MM - 1) ?? "", /nära håll/);
  assert.match(qrWarning(QR_TOO_SMALL_MM - 1) ?? "", /svår att skanna/);
  // A place's address of the usual length, the error correction the server uses and its margin of one module.
  const svg = await QRCode.toString(`https://app.example.se/p/${"c".repeat(25)}`, { type: "svg", errorCorrectionLevel: "M", margin: 1 });
  const modules = Number(/viewBox="0 0 (\d+) \1"/.exec(svg)?.[1]);
  assert.ok(modules >= 21 && modules <= 45, `modules ${modules}`);
  for (const format of LABEL_FORMATS) {
    const layout = pageLayout(format);
    const { qr } = contentLayout(layout.labelWidthMm, layout.labelHeightMm, 3, { showTitle: true, showDetails: true }, true);
    const dot = qrModuleMm(qr.sizeMm, modules);
    assert.ok(dot >= 0.25, `${format.id}: a module of ${dot.toFixed(2)} mm`);
    assert.ok(Math.floor(qr.sizeMm / 25.4 * DYMO_DPI / modules) >= 3, `${format.id}: at least three dots per module`);
  }
});

test("pages: every label as many times as asked, cut into pages; copies within limits", () => {
  assert.deepEqual(paginate(["a", "b"], 2, 3), [["a", "a", "b"], ["b"]]);
  assert.deepEqual(paginate(["a"], 0, 1), [["a"]]);
  assert.equal(paginate(["a"], 999, 100)[0].length, MAX_COPIES);
  assert.deepEqual(paginate([], 1, 21), []);
});

test("text wrapping: within the width, at most the lines asked, a long word broken, a cut line ends with …", () => {
  const measure = (value: string) => value.length;
  assert.deepEqual(wrapText("Pump P1 i källaren", 8, 3, measure), ["Pump P1", "i", "källaren"]);
  assert.deepEqual(wrapText("Ventilationsaggregat", 8, 3, measure), ["Ventilat", "ionsaggr", "egat"]);
  assert.deepEqual(wrapText("a b c d e f", 3, 2, measure), ["a b", "c …"]);
  assert.deepEqual(wrapText("  ", 5, 2, measure), []);
});

test("settings: the defaults, a damaged store gives the defaults, a wrong field only its own default", () => {
  assert.equal(LABEL_STORE_KEY, "workflow.labels.v1");
  assert.deepEqual(parseStore(null), emptyStore());
  assert.deepEqual(parseStore("{not json"), emptyStore());
  assert.deepEqual(parseStore(JSON.stringify({ version: 2 })), emptyStore());
  const settings = sanitizeSettings({ formatId: "nope", copies: 500, paddingMm: -3, printer: "zebra", dymoPrinter: "DYMO\u0007 LabelWriter 450", showTitle: "yes", orientation: "portrait" });
  assert.equal(settings.formatId, DEFAULT_FORMAT_ID);
  assert.equal(settings.copies, MAX_COPIES);
  assert.equal(settings.paddingMm, 0);
  assert.equal(settings.printer, "system");
  assert.equal(settings.dymoPrinter, "DYMO LabelWriter 450");
  assert.equal(settings.showTitle, true);
  assert.equal(settings.orientation, "portrait");
  assert.equal(settingsFrame(defaultSettings(), findFormat("a4-small")), true);
  assert.equal(settingsFrame({ ...defaultSettings(), frame: false }, findFormat("a4-small")), false);
  assert.equal(settingsFrame(defaultSettings(), findFormat("roll-89x36")), false);
});

test("profiles and own formats: saved, replaced by name, removed, read back after a round trip", () => {
  let store = emptyStore();
  const own = saveOwnFormat(store, "Kabelmärkning", sanitizeSettings({}).custom);
  store = own.store;
  assert.match(own.id, /^own-/);
  const settings = { ...defaultSettings(), formatId: own.id, copies: 3, printer: "dymo" as const, dymoPrinter: "DYMO LabelWriter 550" };
  const saved = saveProfile(store, "Lagret", settings);
  store = saved.store;
  assert.equal(saveProfile(store, "lagret", { ...settings, copies: 4 }).store.profiles.length, 1, "the same name replaces");
  const back = parseStore(serializeStore({ ...store, last: settings }));
  assert.deepEqual(back.profiles.map((profile) => [profile.name, profile.settings.copies, profile.settings.formatId]), [["Lagret", 3, own.id]]);
  assert.equal(back.last.formatId, own.id, "an own format is remembered");
  assert.equal(settingsFormat(back.last, back).name, "Kabelmärkning (50 × 25 mm)");
  const removed = removeOwnFormat(back, own.id);
  assert.equal(removed.last.formatId, DEFAULT_FORMAT_ID, "a removed format falls back to the default");
  assert.equal(removed.profiles[0].settings.formatId, DEFAULT_FORMAT_ID);
  assert.equal(removeProfile(store, saved.id).profiles.length, 0);
  assert.throws(() => saveProfile(store, "  ", settings), /namn/);
  let full = emptyStore();
  for (let index = 0; index < MAX_PROFILES; index += 1) full = saveProfile(full, `P${index}`, settings).store;
  assert.throws(() => saveProfile(full, "En till", settings), /Högst/);
});

test("DYMO: the label file, the print parameters, the printers' list and the answers", () => {
  const paper = findFormat("roll-89x36").dymo!;
  const xml = dymoLabelXml({ paper, widthMm: 89, heightMm: 36, pngBase64: "iVBORw0KGgo=" });
  assert.match(xml, /^<\?xml version="1\.0" encoding="utf-8"\?>\n<DieCutLabel Version="8\.0" Units="twips">/);
  assert.match(xml, /<PaperName>30321 Large Address<\/PaperName>/);
  assert.match(xml, /<PaperOrientation>Landscape<\/PaperOrientation>/, "the text along the feed");
  assert.match(xml, new RegExp(`<Bounds X="0" Y="0" Width="${Math.round(89 * TWIPS_PER_MM)}" Height="${Math.round(36 * TWIPS_PER_MM)}" />`));
  assert.match(dymoLabelXml({ paper, widthMm: 36, heightMm: 89, pngBase64: "AA==" }), /<PaperOrientation>Portrait<\/PaperOrientation>/);
  assert.match(dymoLabelXml({ paper: findFormat("roll-57x32").dymo!, widthMm: 57, heightMm: 32, pngBase64: "AA==" }), /Portrait/, "a label read across the head");
  assert.throws(() => dymoLabelXml({ paper, widthMm: 89, heightMm: 36, pngBase64: "<x/>" }), DymoError);
  assert.equal(dymoPrintParamsXml({ copies: 0, jobTitle: "Rond <A&B>" }), "<LabelWriterPrintParams><Copies>1</Copies><JobTitle>Rond &lt;A&amp;B&gt;</JobTitle><FlowDirection>LeftToRight</FlowDirection><PrintQuality>BarcodeAndGraphics</PrintQuality><TwinTurboRoll>Auto</TwinTurboRoll></LabelWriterPrintParams>");
  assert.equal(xmlEscape(`"a"&'b'`), "&quot;a&quot;&amp;&apos;b&apos;");
  assert.equal(unwrapAnswer("\"true\""), "true");
  assert.equal(unwrapAnswer(" true "), "true");
  const list = JSON.stringify(`<Printers><LabelWriterPrinter><Name>DYMO LabelWriter 450</Name><ModelName>DYMO LabelWriter 450</ModelName><IsConnected>True</IsConnected><IsLocal>True</IsLocal><IsTwinTurbo>False</IsTwinTurbo></LabelWriterPrinter><TapePrinter><Name>LabelManager</Name></TapePrinter><LabelWriterPrinter><Name>LW &amp; 550</Name><ModelName>DYMO LabelWriter 550</ModelName><IsConnected>False</IsConnected><IsLocal>True</IsLocal></LabelWriterPrinter></Printers>`);
  assert.deepEqual(parseDymoPrinters(list), [
    { name: "DYMO LabelWriter 450", model: "DYMO LabelWriter 450", connected: true, local: true, twinTurbo: false },
    { name: "LW & 550", model: "DYMO LabelWriter 550", connected: false, local: true, twinTurbo: false },
  ], "only LabelWriters; a tape printer cannot print these labels");
  assert.deepEqual(parseDymoPrinters("<html>nothing</html>"), []);
});

test("DYMO: only 127.0.0.1 on the ten ports over https, nothing personal sent, the printer must be one the program listed", async () => {
  assert.equal(DYMO_ORIGINS.length, 10);
  for (const origin of DYMO_ORIGINS) assert.match(origin, /^https:\/\/127\.0\.0\.1:419(5[1-9]|60)$/);
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetcher: Fetcher = async (url, init) => {
    calls.push({ url, init });
    if (url === "https://127.0.0.1:41953/DYMO/DLS/Printing/StatusConnected") return new Response("true");
    if (url.endsWith("/GetPrinters")) return new Response("<Printers><LabelWriterPrinter><Name>LW</Name><ModelName>DYMO LabelWriter 550</ModelName><IsConnected>True</IsConnected></LabelWriterPrinter></Printers>");
    if (url.endsWith("/PrintLabel")) return new Response("true");
    throw new TypeError("connection refused");
  };
  const origin = await findDymoService(fetcher, 200);
  assert.equal(origin, "https://127.0.0.1:41953");
  assert.ok(calls.every((call) => call.init?.credentials === "omit" && call.init?.referrerPolicy === "no-referrer" && call.init?.redirect === "error"), "no cookies, no referrer, no redirects");
  const printers = await listDymoPrinters(fetcher, origin!);
  assert.equal(printers[0].name, "LW");
  await printDymoLabel(fetcher, origin!, { printer: "LW", known: printers, labelXml: "<DieCutLabel/>", paramsXml: "<LabelWriterPrintParams/>" });
  const sent = calls[calls.length - 1];
  assert.equal(sent.init?.method, "POST");
  assert.deepEqual([...new URLSearchParams(String(sent.init?.body)).keys()], ["printerName", "printParamsXml", "labelXml", "labelSetXml"]);
  await assert.rejects(printDymoLabel(fetcher, origin!, { printer: "Någon annan", known: printers, labelXml: "", paramsXml: "" }), /finns inte längre/);
  await assert.rejects(listDymoPrinters(fetcher, "https://evil.example"), /Fel adress/);
  assert.equal(await findDymoService(async () => { throw new TypeError("refused"); }, 200), null, "no program: null, never an exception");
  const refused: Fetcher = async (url) => (url.endsWith("/PrintLabel") ? new Response("false") : new Response("true"));
  await assert.rejects(printDymoLabel(refused, origin!, { printer: "LW", known: printers, labelXml: "", paramsXml: "" }), /kunde inte skriva ut/);
});

test("DYMO is offered on Windows and macOS only, never on a phone or tablet", () => {
  assert.equal(dymoPlatformSupported({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/142" }), true);
  assert.equal(dymoPlatformSupported({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 0 }), true);
  assert.equal(dymoPlatformSupported({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 5 }), false, "an iPad");
  assert.equal(dymoPlatformSupported({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile" }), false);
  assert.equal(dymoPlatformSupported({ userAgent: "Mozilla/5.0 (Linux; Android 15) Mobile" }), false);
  assert.equal(dymoPlatformSupported({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)" }), false);
});

test("the preview's scale: a mm is 96/25.4 css px", () => {
  assert.equal(Math.round(CSS_PX_PER_MM * 25.4), 96);
});
