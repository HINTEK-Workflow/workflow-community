import { z } from "zod";
import { QUOTE_CUSTOMER_TYPES, QUOTE_LINE_KINDS, quantityProblem } from "@/lib/quotes/model";

// Offerter i verktygskatalogen (#62 etapp 5, 2026-12-09): skapa och ändra utkast, markera kundens svar, ny version,
// arbetsorder ur en accepterad offert och ta bort ett utkast – i samma form som lib/tools/catalog.ts och utspridda i TOOL_CATALOG
// där. Varje verktyg kör offertroutens egna åtgärder (app/api/quotes) i personens session, så Offerter – redigera, Cloud och
// modulen är routens (lib/tools/registry-quotes.ts). Att skicka en offert till kunden (Skicka, länk till kunden) är aldrig ett
// verktyg: det gör en person i Workflow. Workflow AI och agenter föreslår; personen trycker Godkänn.

const id = z.string().trim().min(1).max(100);
const day = z.iso.date();
const text = (max: number) => z.string().trim().max(max);
/** The API scope of the quote changes: its own, off until chosen on a key (reading stays in quotes:read). */
export const QUOTES_WRITE_SCOPE = "quotes:write";
const quoteId = id.describe("Id för offerten (från list_quotes eller get_quote).");

const line = z.object({
  kind: z.enum(QUOTE_LINE_KINDS).describe("MATERIAL material, LABOUR arbete eller OTHER övrigt."),
  name: z.string().trim().min(1).max(300).describe("Benämning."),
  quantity: z.string().trim().min(1).max(40).refine((value) => !quantityProblem(value), "Antal måste vara ett tal större än 0, till exempel 12 eller 2,5.").describe("Antal, till exempel 2 eller 2,5."),
  unit: text(40).optional().describe("Enhet, till exempel st, m eller tim."),
  unitPrice: text(40).optional().describe("À-pris exkl. moms i kronor, som det står i företagets artiklar (search_articles) eller som personen angav; tomt om det inte är känt."),
  markupPercent: text(20).optional().describe("Påslag i procent; tomt = inget."),
  articleNo: text(60).optional().describe("Artikelnummer."),
}).describe("En offertrad.");
const lines = (what: string) => z.array(line).max(200).optional().describe(what);

export const QUOTE_TOOL_CATALOG = {
  create_quote: { title: "Skapa offert", effect: "create", apiScope: QUOTES_WRITE_SCOPE,
    description: "Skapa ett utkast till offert med rubrik och valfritt kund, plats, projekt, giltig till (utelämnat = företagets giltighetstid), villkor (utelämnat = företagets) och rader (material, arbete, övrigt). Priser exkl. moms; tomt à-pris fylls i Workflow. Offerten får nästa nummer och skickas aldrig av verktyget – en person skickar den i Workflow. Kräver Offerter – redigera. Finns bara med serverlagring.",
    input: z.object({ title: z.string().trim().min(1).max(200).describe("Offertens rubrik."), description: text(5000).optional().describe("Beskrivning av arbetet."),
      customerId: id.optional(), facilityId: id.optional().describe("Id för kundens plats (anläggning)."), projectId: id.optional(), validUntil: day.optional().describe("Giltig till, ÅÅÅÅ-MM-DD."),
      customerType: z.enum(QUOTE_CUSTOMER_TYPES).optional().describe("COMPANY företag (förval) eller PRIVATE privatperson."), terms: text(5000).optional().describe("Villkor."),
      lines: lines("Offertens rader.") }) },
  update_quote: { title: "Ändra offert", effect: "update", apiScope: QUOTES_WRITE_SCOPE,
    description: "Ändra ett utkast till offert: rubrik, beskrivning, kund, plats, projekt, giltig till, villkor och rader. lines ersätter alla rader; addLines lägger till rader sist och behåller de som finns. Fält som utelämnas behålls. En skickad, accepterad eller avslutad offert ändras inte (gör en ny version med new_quote_version). Kräver Offerter – redigera.",
    input: z.object({ quoteId, title: z.string().trim().min(1).max(200).optional().describe("Ny rubrik."), description: text(5000).optional().describe("Beskrivning av arbetet."),
      customerId: id.nullable().optional().describe("Id för kunden; null tar bort."), facilityId: id.nullable().optional().describe("Id för kundens plats; null tar bort."), projectId: id.nullable().optional().describe("Id för projektet; null tar bort."),
      validUntil: z.union([z.literal(""), day]).optional().describe("Giltig till, ÅÅÅÅ-MM-DD."), terms: text(5000).optional().describe("Villkor."),
      lines: lines("Alla rader; ersätter de som finns."), addLines: lines("Rader som läggs till sist.") })
      .refine((value) => !(value.lines && value.addLines), { message: "Ange lines (ersätter alla rader) eller addLines (lägger till), inte båda.", path: ["addLines"] }) },
  set_quote_status: { title: "Markera kundens svar på offert", effect: "update", apiScope: QUOTES_WRITE_SCOPE,
    description: "Markera en offert som accepterad (accept), avböjd (decline) eller utgången (expire), när kunden har svarat på annat sätt än via länken. Offerten låses; ändringar görs sedan som en ny version. Att skicka offerten görs av en person i Workflow. Kräver Offerter – redigera.",
    input: z.object({ quoteId, to: z.enum(["accept", "decline", "expire"]).describe("accept accepterad, decline avböjd eller expire utgången.") }) },
  new_quote_version: { title: "Ny version av offert", effect: "create", apiScope: QUOTES_WRITE_SCOPE,
    description: "Gör en ny version av en skickad, avböjd, utgången eller accepterad offert: ett nytt utkast med samma nummer och rader (en ÄTA när offerten var accepterad). Den tidigare versionen finns kvar oförändrad. Bara den senaste versionen kan få en ny. Kräver Offerter – redigera.",
    input: z.object({ quoteId }) },
  create_work_order_from_quote: { title: "Arbetsorder från offert", effect: "create", apiScope: "tasks:write",
    description: "Skapa en arbetsorder från en accepterad offert, med offertens material, utgifter och uppskattade tid. Kräver Offerter – läsa och rätten att skapa arbetsordrar.",
    input: z.object({ quoteId }) },
  delete_quote: { title: "Ta bort offertutkast", effect: "delete", apiScope: "delete",
    description: "Ta bort ett utkast till offert. En skickad eller avslutad offert tas aldrig bort. Var utkastet en ny version blir den förra versionen den senaste igen. Kräver Offerter – redigera.",
    input: z.object({ quoteId }) },
} as const;
