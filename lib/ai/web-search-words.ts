import { AI_NAME } from "@/lib/ai/assistant-name";
/**
 * Jordgloben i chattens fält (2026-12-12: "en liten jordglob som dyker upp om man @sök eller webb eller liknande, gäller per
 * session"): `asks` – the words ask for a web search, so it is switched on for the conversation when the question is sent; `offers` –
 * the globe is shown so the person may press it. Pure, shared by the field and the server.
 */
const ASKS = /(?:^|\s)@(?:sök|sok|webb|webben|web|nätet)(?![\p{L}\p{N}])|(?:^|[^\p{L}])(?:sök|leta|kolla|titta|googla)(?:\s+(?:upp|efter|fram))?(?:\s+\S+){0,8}?\s+på\s+(?:webben|nätet|internet)(?![\p{L}])|(?:^|[^\p{L}])(?:googla|webbsök)(?![\p{L}])/iu;
const OFFERS = /(?:^|[^\p{L}])(?:@\p{L}*|webb|webben|nätet|internet|google)(?![\p{L}])/iu;
export const asksForWeb = (text: string) => ASKS.test(text);
export const offersWeb = (text: string) => asksForWeb(text) || OFFERS.test(text);
/** The question without its "@sök". */
export const withoutWebMark = (text: string) => text.replace(/(^|\s)@(?:sök|sok|webb|webben|web|nätet)(?![\p{L}\p{N}])/giu, "$1").replace(/ {2,}/g, " ").trim() || text;

/** What the admin reads before switching it on. */
export const WEB_SEARCH_CONFIRM = {
  title: "Slå på webbsökning?",
  message: `${AI_NAME} får då söka på webben när någon ber om det i chatten. Bara sökorden skickas, aldrig konversationen eller filer. Kända kund- och projektnamn, e-postadresser och telefonnummer tas bort först, men det en person själv skriver i frågan kan följa med. Sökorden går till Microsofts söktjänst, kan lämna EU och omfattas inte av personuppgiftsbiträdesavtalet. Varje sökning räknas mot veckans kvot.`,
  confirmLabel: "Slå på",
} as const;
export const WEB_SEARCH_HELP = "När någon ber om det i chatten. Svaret blir en kort sammanfattning med länkar.";
