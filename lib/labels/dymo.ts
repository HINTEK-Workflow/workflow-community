import { DYMO_HOST, DYMO_ORIGINS, DYMO_PORTS } from "./dymo-origins";
import type { DymoPaper } from "./formats";
import { plainName } from "./settings";

/**
 * QR-etiketter – direkt till DYMO (2026-12-10). One of the printer adapters: the base (formats, layout, the print dialog)
 * knows nothing of it. It talks to the web service that the maker's own program DYMO Connect installs on the person's
 * computer: an HTTPS service on 127.0.0.1, ports 41951–41960, with the commands StatusConnected, GetPrinters and PrintLabel
 * under /DYMO/DLS/Printing/ (form-encoded, as the maker's open JavaScript framework sends them). No script of the maker's is
 * loaded; this file builds the few requests itself.
 *
 * The label is sent as one picture: the same drawing as the preview, made at the printer's 300 dpi
 * (features/labels/raster.ts), inside a label file of the program's own format with the paper's technical name. So the
 * label prints as it is seen, whatever fonts the computer has.
 *
 * Safety (the local program is not a third party on the net, but it is a door on the computer):
 * - only https, only 127.0.0.1, only the ten fixed ports; never a host or port from a setting or an answer;
 * - only when the person asks (Sök skrivare, Skriv ut, Testutskrift), never in the background – Chrome asks for local network
 *   access the first time (Local Network Access), and nobody is asked for nothing;
 * - no cookies, no referrer, no redirects followed, a short timeout, answers read as plain text of limited size and never put
 *   in the page as HTML;
 * - what is sent is only the label (the picture of names and a QR address) and the printer's name, which must be one the
 *   program itself listed; every value in the label file is escaped.
 */

export { DYMO_HOST, DYMO_ORIGINS, DYMO_PORTS };
const SERVICE_PATH = "/DYMO/DLS/Printing/";
/** The printers' resolution, dots per inch (LabelWriter 450 and 550). */
export const DYMO_DPI = 300;
export const TWIPS_PER_MM = 1440 / 25.4;
const MAX_ANSWER = 256 * 1024;

export type DymoPrinter = { name: string; model: string; connected: boolean; local: boolean; twinTurbo: boolean };
export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

/** Why direct printing did not work, for the page's words. */
export class DymoError extends Error {
  constructor(readonly reason: "not-found" | "no-printer" | "printer-gone" | "print-failed" | "no-paper", message: string) { super(message); }
}

export const xmlEscape = (value: string) => value.replace(/[<>&'"]/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", "\"": "&quot;" })[char]!);
const xmlUnescape = (value: string) => value.replace(/&(lt|gt|amp|apos|quot);/g, (_, name: string) => ({ lt: "<", gt: ">", amp: "&", apos: "'", quot: "\"" })[name]!);

/** The service answers either a JSON string or the bare text. */
export function unwrapAnswer(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith("\"")) { try { const value: unknown = JSON.parse(trimmed); if (typeof value === "string") return value; } catch { /* the bare text */ } }
  return trimmed;
}

/** The LabelWriter printers in GetPrinters' answer (tape printers cannot print these labels). */
export function parseDymoPrinters(answer: string): DymoPrinter[] {
  const xml = unwrapAnswer(answer);
  const field = (block: string, name: string) => { const match = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(block); return match ? xmlUnescape(match[1]).trim() : ""; };
  const printers: DymoPrinter[] = [];
  for (const match of xml.matchAll(/<LabelWriterPrinter>([\s\S]*?)<\/LabelWriterPrinter>/g)) {
    const name = plainName(field(match[1], "Name"), 120);
    if (!name || printers.some((printer) => printer.name === name)) continue;
    printers.push({ name, model: plainName(field(match[1], "ModelName"), 120), connected: field(match[1], "IsConnected") === "True", local: field(match[1], "IsLocal") === "True", twinTurbo: field(match[1], "IsTwinTurbo") === "True" });
    if (printers.length >= 20) break;
  }
  return printers;
}

/**
 * The label file: the program's own die-cut label format in twips, the paper by its technical name, and one picture covering
 * the whole label. The paper is described across the print head × along the feed; a label read with its text along the feed
 * lies Landscape, otherwise Portrait – the picture's bounds are the label as it is read.
 */
export function dymoLabelXml({ paper, widthMm, heightMm, pngBase64 }: { paper: DymoPaper; widthMm: number; heightMm: number; pngBase64: string }): string {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(pngBase64)) throw new DymoError("print-failed", "Etikettens bild kunde inte göras.");
  const twips = (mm: number) => Math.round(mm * TWIPS_PER_MM);
  const portrait = Math.abs(widthMm - paper.acrossMm) < Math.abs(widthMm - paper.alongMm);
  return `<?xml version="1.0" encoding="utf-8"?>
<DieCutLabel Version="8.0" Units="twips">
  <PaperOrientation>${portrait ? "Portrait" : "Landscape"}</PaperOrientation>
  <Id>Workflow</Id>
  <PaperName>${xmlEscape(paper.paper)}</PaperName>
  <DrawCommands><RoundRectangle X="0" Y="0" Width="${twips(paper.acrossMm)}" Height="${twips(paper.alongMm)}" Rx="0" Ry="0" /></DrawCommands>
  <ObjectInfo>
    <ImageObject>
      <Name>Etikett</Name>
      <ForeColor Alpha="255" Red="0" Green="0" Blue="0" />
      <BackColor Alpha="0" Red="255" Green="255" Blue="255" />
      <LinkedObjectName></LinkedObjectName>
      <Rotation>Rotation0</Rotation>
      <IsMirrored>False</IsMirrored>
      <IsVariable>False</IsVariable>
      <Image>${pngBase64}</Image>
      <ScaleMode>Uniform</ScaleMode>
      <BorderWidth>0</BorderWidth>
      <BorderColor Alpha="255" Red="0" Green="0" Blue="0" />
      <HorizontalAlignment>Center</HorizontalAlignment>
      <VerticalAlignment>Center</VerticalAlignment>
    </ImageObject>
    <Bounds X="0" Y="0" Width="${twips(widthMm)}" Height="${twips(heightMm)}" />
  </ObjectInfo>
</DieCutLabel>`;
}

/** The print parameters: copies, the job's name, best quality for codes and pictures, the roll the printer chooses. */
export function dymoPrintParamsXml({ copies, jobTitle }: { copies: number; jobTitle: string }): string {
  const count = Math.min(50, Math.max(1, Math.floor(copies) || 1));
  return `<LabelWriterPrintParams><Copies>${count}</Copies><JobTitle>${xmlEscape(plainName(jobTitle, 80) || "Workflow")}</JobTitle><FlowDirection>LeftToRight</FlowDirection><PrintQuality>BarcodeAndGraphics</PrintQuality><TwinTurboRoll>Auto</TwinTurboRoll></LabelWriterPrintParams>`;
}

/**
 * Whether direct printing can be offered here: the DYMO program exists for Windows and macOS only, so not on a phone or a
 * tablet (an iPad tells it is a Mac with a touch screen) and not on Linux, where the print dialog is the way.
 */
export function dymoPlatformSupported({ userAgent, platform = "", maxTouchPoints = 0 }: { userAgent: string; platform?: string; maxTouchPoints?: number }): boolean {
  if (/Android|iPhone|iPad|iPod|Mobile|CrOS/i.test(userAgent)) return false;
  if (/Mac/i.test(platform || userAgent) && maxTouchPoints > 1) return false;
  return /Windows|Macintosh|Mac OS X/i.test(userAgent);
}

const ownOrigin =(origin: string) => { if (!DYMO_ORIGINS.includes(origin)) throw new DymoError("not-found", "Fel adress till DYMO-programmet."); return origin; };

async function call(fetcher: Fetcher, origin: string, command: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 10_000);
  try {
    const response = await fetcher(`${ownOrigin(origin)}${SERVICE_PATH}${command}`, {
      method: init.method ?? "GET", body: init.body, headers: init.headers, signal: controller.signal,
      mode: "cors", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", redirect: "error",
    });
    const text = await response.text();
    if (!response.ok || text.length > MAX_ANSWER) throw new DymoError("print-failed", "DYMO-programmet svarade med ett fel.");
    return text;
  } finally { clearTimeout(timer); }
}

/**
 * Finds the program: every port at once, the first that says it is running. Null when none answers (not installed, not
 * started, the browser refused the local connection or does not trust the program's certificate).
 */
export async function findDymoService(fetcher: Fetcher, timeoutMs = 3000): Promise<string | null> {
  const tries = DYMO_ORIGINS.map(async (origin) => {
    const answer = await call(fetcher, origin, "StatusConnected", { timeoutMs });
    if (unwrapAnswer(answer).toLowerCase() !== "true") throw new Error("not running");
    return origin;
  });
  try { return await Promise.any(tries); } catch { return null; }
}

export async function listDymoPrinters(fetcher: Fetcher, origin: string): Promise<DymoPrinter[]> {
  return parseDymoPrinters(await call(fetcher, origin, "GetPrinters", { timeoutMs: 5000 }));
}

/** Prints one label file; the printer must be one the program listed. */
export async function printDymoLabel(fetcher: Fetcher, origin: string, { printer, known, labelXml, paramsXml }: { printer: string; known: readonly DymoPrinter[]; labelXml: string; paramsXml: string }): Promise<void> {
  if (!known.some((item) => item.name === printer)) throw new DymoError("printer-gone", "Skrivaren finns inte längre i DYMO-programmet. Sök skrivare igen.");
  const body = new URLSearchParams({ printerName: printer, printParamsXml: paramsXml, labelXml, labelSetXml: "" }).toString();
  const answer = await call(fetcher, origin, "PrintLabel", { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" }, timeoutMs: 20_000 });
  if (unwrapAnswer(answer).toLowerCase() === "false") throw new DymoError("print-failed", "DYMO-programmet kunde inte skriva ut.");
}
