import { activeTab, settingsTabDefs, type SettingsTabDef, type SettingsTabOptions } from "./settings-tabs";
import { AI_NAME } from "@/lib/ai/assistant-name";

/**
 * Inställningar som lista med sök (beslut 2026-12-11, förslag 1 "Lista med sök" plus en statusrad per område och några
 * guidade uppgifter): the areas of `settingsTabDefs` in a list to the left – Mina and Företagets – each with its parts, and
 * ONE part at a time to the right. This file is the one source for that structure: the areas' parts, the single settings a
 * person can search for in each part, the guided tasks and the status lines. The list, the search, the breadcrumbs, the search
 * commands (lib/search/commands.ts) and the tests read it; a `SettingsPart`/`SettingsGroup` id on a settings page that is
 * missing here fails tests/settings-structure.test.ts.
 *
 * A part is `?view=<area>&section=<part>` – the same address the parts had as anchors on the long pages, so every older
 * address still lands right. Pure: no React, no fetch.
 */

/** One setting a person can search for: its label as the page writes it, the help text and a few everyday words. */
export type SettingsItem = {
  id: string;
  label: string;
  help?: string;
  words?: string;
  /** The text to look for on the page when it is not the label (a setting inside a dialog is marked by the button that opens it). */
  find?: string;
};
/**
 * What a part needs to be listed: `cloud`, `ai`, `prices` and `credits` are the tab options; any other word is a key of
 * `SettingsTabOptions.has`, where only an explicit false hides the part (so the widest structure lists everything).
 */
export type SettingsPartDef = { id: string; title: string; needs?: readonly string[]; items: readonly SettingsItem[] };
export type SettingsArea = { key: string; label: string; intro: string; scope: "mine" | "company"; parts: SettingsPartDef[] };

const item = (id: string, label: string, help = "", words = "", find?: string): SettingsItem => ({ id, label, ...(help ? { help } : {}), ...(words ? { words } : {}), ...(find ? { find } : {}) });

/** Every part of every area, in the order the pages draw them. The ids are the pages' `SettingsPart`/`SettingsGroup` ids. */
const PARTS: Readonly<Record<string, readonly SettingsPartDef[]>> = {
  settings: [
    { id: "appearance", title: "Utseende", items: [
      item("theme", "Tema", "Ljust, Mörkt eller Som enheten.", "mörkt ljust färg dark mode nattläge utseende"),
      item("text-size", "Textstorlek", "Standard, Större eller Störst.", "större text font zoom förstora läsbarhet"),
      item("colour-wash", "Färgtoning", "Rubriker och kort tonar från Workflow-blått till områdets färg.", "färg färger toning gradient utseende av på"),
      item("menu", "Anpassa menyn", "Välj vilka knappar menyn visar.", "meny knappar sidomeny dölj visa", "Meny och visning"),
      item("display", "Visning per enhet", "Hur mycket som visas på mobil, surfplatta och dator.", "visning enkel lagom allt nivå mobil surfplatta dator yrkesprofil arbetsvy", "Meny och visning"),
    ] },
    { id: "account", title: "Konto", items: [
      item("profile", "Ditt konto", "Namn, lösenord och kopplade konton.", "namn profil lösenord byt lösenord google microsoft e-post"),
      item("news-mail", "Nyheter i Workflow", "Om du får nyhetsbrevet.", "nyhetsbrev utskick e-post veckobrev", "Ditt konto"),
      item("install", "Installera som app", "Lägg Workflow på hemskärmen.", "app hemskärm installera pwa mobil"),
    ] },
    { id: "signin", title: "Inloggningssätt", items: [
      item("two-step", "Tvåstegsverifiering", "En kod från en autentiseringsapp när du loggar in.", "tvåsteg 2fa mfa totp kod autentiseringsapp säkerhet"),
      item("passkeys", "Passkeys", "Logga in med fingeravtryck, ansikte eller säkerhetsnyckel.", "passkey lösennyckel fingeravtryck ansikte säkerhetsnyckel"),
      item("sessions", "Aktiva inloggningar", "Var du är inloggad, och logga ut andra enheter.", "enheter sessioner logga ut inloggad"),
      item("security-log", "Min säkerhetslogg", "Dina senaste inloggningar och ändringar.", "logg inloggningar historik säkerhet"),
    ] },
    { id: "notices", title: "Notiser", items: [
      item("channels", "Kanaler", "Klockan, e-post, push och SMS.", "notiser e-post push sms klocka avisering påminnelse", "Notiser"),
      item("phone", "Mobilnummer", "Numret som SMS skickas till.", "sms telefon mobil nummer verifiera"),
      item("kinds", "Vad du får besked om", "En rad per sorts notis.", "kräver åtgärd tilldelad arbetsorder maskinlarm påminnelse", "Notiser"),
    ] },
    { id: "calendar", title: "Kalender", needs: ["cloud"], items: [
      item("calendar-link", "Kalenderlänk", "Visa dina bokningar i din egen kalender.", "kalender ical outlook google kalender prenumerera länk"),
    ] },
    { id: "tips", title: "Tips och förslag", needs: ["tips"], items: [
      item("advisor", "Tips i arbetsflödet", "Hur ofta tips om nästa steg visas.", "tips förslag nästa steg råd beslutsstöd", "Tips och förslag"),
      item("ai-autofill", `${AI_NAME} fyller i tomma fält direkt`, "Av: du väljer själv bland förslagen.", "ai förslag fyll i automatiskt"),
    ] },
    { id: "apps", title: "Anslutna appar", needs: ["cloud", "apps"], items: [
      item("my-apps", "Anslutna appar", "AI-appar som du har kopplat till Workflow.", "chatgpt claude copilot mcp app koppla återkalla"),
    ] },
    { id: "start", title: "Startsida och konto", items: [
      item("start-page", "Startsida efter inloggning", "Sidan som öppnas när du loggar in.", "startsida start första sidan översikt uppgifter"),
      item("erase", "Radera mitt konto", "Tar bort ditt konto och dina personuppgifter.", "radera ta bort konto gdpr avsluta"),
    ] },
  ],
  company: [
    { id: "details", title: "Företagsuppgifter", items: [
      item("company-details", "Företagsuppgifter", "Namn, organisationsnummer, adress, moms och betaluppgifter.", "företagsnamn organisationsnummer orgnr adress postnummer ort säte moms momsnummer bankgiro plusgiro f-skatt telefon e-post kontakt", "Företagsuppgifter"),
    ] },
    { id: "places", title: "Platser", needs: ["cloud", "places"], items: [
      item("places", "Företagets platser", "Kontor, lager, fordon och andra egna adresser och objekt.", "plats platser kontor lager verkstad fordon adress objekt", "Anläggningar"),
    ] },
    { id: "legal", title: "Avtal", items: [
      item("legal", "Juridiska dokument", "Avtalen som företaget har godkänt.", "avtal villkor personuppgiftsbiträdesavtal användarvillkor godkänn"),
    ] },
    { id: "brand", title: "Logotyp och dokumentprofil", items: [
      item("logo", "Företagslogotyp för rapporter", "Bilden överst i PDF-rapporterna.", "logotyp logga logo bild rapport pdf ladda upp"),
      item("logo-variants", "Fler varianter av loggan", "Till exempel en ljus variant för mörk bakgrund.", "logotyp logga variant mörk ljus"),
      item("main-colour", "Huvudfärg", "Rapporternas rubriker och linjer.", "färg färger dokumentprofil rapport", "Dokumentprofil"),
      item("accent-colour", "Accentfärg", "Rapporternas markeringar.", "färg färger dokumentprofil rapport", "Dokumentprofil"),
      item("soft-colour", "Ljus bakgrund", "Bakom rapporternas tabellhuvud och betalningsruta.", "färg färger dokumentprofil rapport bakgrund", "Dokumentprofil"),
    ] },
    { id: "billing", title: "Abonnemang och fakturor", needs: ["credits", "billing"], items: [
      item("subscription", "Abonnemang", "Företagets plan, betalning och fakturor.", "abonnemang plan cloud betalning kort faktura kvitto uppgradera säg upp", "Abonnemang och fakturor"),
      item("credits", "Köp krediter", "AI-krediter: saldo, köp och historik.", "krediter ai saldo köp", "Kreditsaldo"),
    ] },
    { id: "history", title: "Historik och lagring", items: [
      item("retention", "Lagringstid", "Hur länge historiken sparas.", "historik lagring spara radera gallring år"),
      item("log-retention", "Lagringstid för loggar", "Hur länge loggarna sparas.", "logg loggar lagring spara"),
      item("erase-history", "Radera historik för hand", "Ta bort gammal historik nu.", "radera historik rensa gallra"),
    ] },
    { id: "setup", title: "Ställ in Workflow", items: [
      item("setup", "Ställ in Workflow", "Guiden går igenom de första stegen igen.", "kom igång guide start installation"),
    ] },
  ],
  administration: [
    { id: "users", title: "Användare", items: [
      item("invite", "Bjud in", "Skicka en inbjudan till en medarbetare.", "bjud in inbjudan ny användare medarbetare kollega lägg till"),
      item("user-list", "Användare", "Medarbetare, inbjudningar, roller och behörigheter.", "roll roller behörighet rättigheter pausa ta bort administratör medlem", "Sök användare"),
    ] },
    { id: "operators", title: "Operatörskonton", needs: ["cloud", "operators"], items: [
      item("operators", "Operatörskonton", "Konton för operatörssidan.", "operatör operatörer felanmälan qr maskin"),
    ] },
    { id: "groups", title: "Grupper", needs: ["cloud", "groups"], items: [
      item("work-groups", "Grupper", "Vem som får en uppgift, med en gruppansvarig om ni vill.", "grupp grupper gruppansvarig yrkesgrupp team lag"),
    ] },
    { id: "security", title: "Säkerhet", needs: ["cloud"], items: [
      item("require-two-step", "Kräv tvåstegsverifiering", "Alla i företaget måste ha en kod från en autentiseringsapp.", "tvåsteg 2fa mfa krav tvinga säkerhet", "Säkerhet"),
      item("support-access", "Supportåtkomst", "Om supporten får se företagets uppgifter.", "support åtkomst medgivande hjälp", "Säkerhet"),
      item("sign-out-all", "Logga ut medarbetare", "Avsluta en medarbetares inloggningar.", "logga ut sessioner säkerhetslogg microsoft katalog", "Säkerhet"),
    ] },
    { id: "review", title: "Granska behörigheter", needs: ["cloud"], items: [
      item("access-review", "Granska behörigheter", "Vem som kan vad, som lista och CSV.", "granska behörighet rättigheter exportera csv påminn kvartal revision"),
    ] },
    { id: "log", title: "Administrationshistorik", needs: ["cloud"], items: [
      item("admin-log", "Administrationshistorik", "Vem som ändrade användare, roller och inställningar.", "logg historik händelser ändringar vem"),
    ] },
  ],
  company_features: [
    { id: "functions", title: "Valfria funktioner", items: [
      item("object-data", "Objektdata på platser", "Maskiner och objekt på kundens platser.", "objekt objektdata platser anläggning"),
      item("risk-exception", "Hoppa över riskbedömning i undantagsfall", "Om en uppgift får startas utan riskbedömning.", "riskbedömning undantag hoppa över"),
    ] },
    { id: "modules", title: "Moduler", items: [
      item("modules", "Moduler", "Välj vad företaget använder. Det du stänger av döljs, men allt finns kvar.", "modul moduler stäng av slå på kunder projekt planering driftronder underhåll tid lön offerter fakturaunderlag inköp artiklar personalliggare egenkontroll tavlor skärmar webb inlägg nyheter"),
    ] },
    { id: "prices", title: "Priser och offert", needs: ["prices"], items: [
      item("hourly-rate", "Timpris (kr)", "Det som fylls i från början på nya prisrader.", "timpris timkostnad timdebitering pris per timme arbetskostnad"),
      item("markup", "Påslag på material (%)", "Påslaget på inköpspriset.", "påslag marginal material procent"),
      item("quote-validity", "Offerten gäller (dagar)", "Hur länge en ny offert gäller.", "offert giltighet giltig dagar"),
      item("rot", "ROT-andel", "Andel och tak för ROT-avdraget.", "rot rotavdrag avdrag tak"),
      item("quote-terms", "Era villkor i offerter", "Texten som följer med varje offert.", "villkor offert text betalningsvillkor"),
      item("quote-mail", "Meddelande i e-post med offert", "Texten i mejlet som offerten skickas med.", "offert e-post mejl meddelande"),
    ] },
    { id: "invoicing", title: "Fakturering", needs: ["cloud", "invoicing"], items: [
      item("issue-invoices", "Utfärda fakturor i Workflow", "Om Workflow skriver fakturor åt företaget.", "faktura fakturor fakturera utfärda"),
      item("invoice-number", "Startnummer", "Nummerserien och dess prefix.", "fakturanummer nummerserie prefix startnummer"),
      item("payment-terms", "Betalningsvillkor", "Antal dagar till förfallodagen.", "betalningsvillkor förfallodag dagar netto"),
      item("payment-details", "IBAN", "IBAN, BIC och OCR på fakturan.", "iban bic swift ocr bankuppgifter betalning"),
    ] },
    { id: "goals", title: "Mål", needs: ["cloud"], items: [
      item("goals", "Mål", "Företagets egna mål för statistik och ekonomi.", "mål målvärde statistik nyckeltal ekonomi debiteringsgrad"),
    ] },
    { id: "ai", title: AI_NAME, needs: ["ai"], items: [
      item("ai-use", "Hur vill ni använda AI?", `${AI_NAME}, er egen nyckel eller ingen AI.`, "ai hintek ai egen nyckel av på assistent"),
      item("ai-read", "Vad får AI läsa?", "Vilka uppgifter AI får läsa och göra.", "ai läsa dela uppgifter kunddata sekretess"),
      item("ai-eu", "Bara inom EU", "Om uppgifterna ska stanna inom EU.", "eu gdpr region dataskydd", "Hur vill ni använda AI?"),
      item("ai-agents", "Inbyggda agenter", "Agenterna som Workflow kör åt företaget.", "agent agenter veckorapport påminnelse automatisk"),
    ] },
    { id: "risk", title: "Riskfrågor", needs: ["cloud"], items: [
      item("risk-questions", "Riskfrågor", "Frågorna i den korta riskbedömningen före arbetet.", "riskbedömning risk frågor obligatorisk slumpa"),
    ] },
    { id: "values", title: "Gränsvärden", items: [
      item("limits", "Gränsvärden", "Företagets egna gränser för mätningarna i formulären.", "gränsvärde gräns gränsprofil värden referenser mätning"),
    ] },
  ],
  company_notices: [
    { id: "sms", title: "Leverantör och nyckel", items: [
      item("send-sms", "Skicka SMS", "Slår på SMS för företaget.", "sms på av skicka"),
      item("sms-provider", "Leverantör", "SMS-leverantören och företagets nyckel hos den.", "sms leverantör nyckel konto avsändare testläge"),
    ] },
    { id: "events", title: "Vilka händelser", items: [
      item("events", "Vilka händelser", "Vad företaget tillåter per kanal.", "händelser maskinlarm notiser kanal e-post push sms tillåt"),
    ] },
    { id: "recipients", title: "Mottagare", items: [
      item("recipients", "Mottagare", "Vem som har ett verifierat mobilnummer.", "mottagare mobilnummer verifierad"),
      item("alarm-duty", "Larmansvar", "Vem som får maskinlarmen först.", "larmansvar jour maskinlarm ordning"),
    ] },
    { id: "quiet", title: "Tysta tider", items: [
      item("quiet-hours", "Tysta tider", "När maskinlarm får gå ut.", "tysta tider natt helg jour stör ej"),
    ] },
    { id: "log", title: "Logg och kostnad", items: [
      item("sms-log", "Logg och kostnad", "SMS de senaste 30 dagarna och månadens tak.", "sms logg kostnad tak antal skickade"),
    ] },
  ],
  advanced: [
    { id: "accounting", title: "Bokföring", items: [
      item("accounts", "Bokföringskonton", "Konton och verifikationsserie för SIE-filen.", "bokföring konto konton sie verifikationsserie fortnox ekonomi", "Bokföring"),
    ] },
    { id: "payroll", title: "Lön och export", items: [
      item("payroll-system", "Lönesystem", "Lönesystem, dess nyckel, koder och mallar.", "lön lönesystem löneexport paxml tidkod frånvarokod sftp", "Lön och export"),
    ] },
    { id: "machines", title: "Maskiner", needs: ["machines"], items: [
      item("machine-sources", "Maskinkällor", "Styrsystem som skickar larm, driftläge och diagnoser.", "maskin maskiner larm styrsystem plc källa nyckel", "Maskiner"),
    ] },
    { id: "api", title: "API och MCP", items: [
      item("api-keys", "API-nycklar", "Nycklar till egna system som läser och skriver i Workflow.", "api nyckel nycklar integration egna system", "API och MCP"),
      item("mcp", "Er egen AI-app (MCP)", "AI-appar som får läsa och skriva i Workflow.", "mcp chatgpt claude copilot ai-app oauth", "API och MCP"),
    ] },
    { id: "web", title: "Webb och sociala medier", needs: ["web"], items: [
      item("website", "Webbplats", "WordPress-webbplatsen för Min webbsida.", "wordpress webbplats hemsida applikationslösenord", "Webb och sociala medier"),
      item("social", "Sociala medier", "Kontona som Inlägg publicerar på.", "facebook instagram linkedin youtube sociala medier konto", "Webb och sociala medier"),
    ] },
    // Integrationsmotorn (#77, 2026-12-19): the connections from the library.
    { id: "library", title: "Fler kopplingar", items: [
      item("connectors", "Fler kopplingar", "Färdiga kopplingar till andra system och era nycklar till dem.", "koppling kopplingar integration system nyckel api bibliotek", "Fler kopplingar"),
    ] },
  ],
};

const partShown = (part: SettingsPartDef, options: SettingsTabOptions) => (part.needs ?? []).every((need) =>
  need === "cloud" ? options.cloud
    : need === "ai" ? options.ai && options.cloud
    : need === "prices" ? options.cloud && options.prices !== false
    : need === "credits" ? options.credits
    : options.has?.[need] !== false);

/** The parts' names that change with the installation (Local sells Cloud where Cloud shows the subscription). */
const partTitle = (areaKey: string, part: SettingsPartDef, options: SettingsTabOptions) =>
  areaKey === "company" && part.id === "billing" && !options.cloud ? "Uppgradera till Cloud" : part.title;

/** The areas this person has, each with the parts this installation shows. The same options as the tab row had. */
export function settingsAreas(options: SettingsTabOptions): SettingsArea[] {
  // An area the installation has but this place cannot show (the demo has no Notiser page) is left out by its key in `has`.
  return settingsTabDefs(options).filter((tab) => options.has?.[tab.key] !== false).map((tab) => ({
    key: tab.key, label: tab.label, intro: tab.intro, scope: tab.key === "settings" ? "mine" as const : "company" as const,
    parts: (PARTS[tab.key] ?? []).filter((part) => partShown(part, options)).map((part) => ({ ...part, title: partTitle(tab.key, part, options) })),
  }));
}

/** The widest structure: every area and part, whatever the installation has (breadcrumbs, search, tests). */
export const ALL_SETTINGS_AREAS = settingsAreas({ admin: true, cloud: true, ai: true, integrations: true, credits: true });
/** Every part id of an area in the widest structure. */
export const settingsPartIds = (areaKey: string): string[] => (PARTS[areaKey] ?? []).map((part) => part.id);

export const SETTINGS_SCOPE_LABEL: Record<SettingsArea["scope"], string> = { mine: "Mina", company: "Företagets" };

/** A part's address. The first part of an area is also what the area's own address shows on a wide screen. */
export const settingsPartHref = (areaKey: string, partId: string) => `/?view=${areaKey}&section=${partId}`;
export const settingsAreaHref = (areaKey: string) => `/?view=${areaKey}`;

/**
 * The phone's screen (?step=) for each setting of Mina inställningar, so a setting found in Sök opens there and not the list of rows
 * (2026-12-24). tests/search-pages.test.ts checks that every setting has one.
 */
export const MY_MARK_STEP: Readonly<Record<string, string>> = {
  theme: "theme", "text-size": "theme", "colour-wash": "theme", menu: "sidemenu", display: "display", profile: "profile", "news-mail": "profile",
  install: "install", "two-step": "security", passkeys: "security", sessions: "security", "security-log": "security", channels: "notices",
  phone: "notices", kinds: "notices", "calendar-link": "calendar", advisor: "advisor", "ai-autofill": "ai", "my-apps": "apps",
  "start-page": "start", erase: "erase",
};

/**
 * Mina inställningar's older ?step= addresses (the phone's rows, links in e-mails and help) and the part each is in. On a
 * phone at level 1 the rows are unchanged and read ?step= themselves.
 */
export const MY_STEP_PART: Readonly<Record<string, string>> = {
  theme: "appearance", sidemenu: "appearance", display: "appearance", home: "appearance", profile: "account", install: "account",
  security: "signin", notices: "notices", calendar: "calendar", advisor: "tips", ai: "tips", apps: "apps", start: "start", erase: "start",
};

export type SettingsPlaceNow = {
  area: SettingsArea;
  /** The part the address names (?section=, an older address, ?step=), or null when it names none. */
  named: SettingsPartDef | null;
  /** The part shown: the named one, otherwise the area's first. */
  shown: SettingsPartDef | null;
  /** The part the list marks. */
  marked: SettingsPartDef | null;
};

/**
 * Where an address is in the list: its area and the part it shows. `section` is ?section=, `step` Mina inställningar's
 * ?step=. An unknown or hidden part falls back to the area's first, so nothing is ever an empty page.
 */
export function settingsPlaceNow(areas: readonly SettingsArea[], tabs: readonly SettingsTabDef[], view: string, section?: string | null, step?: string | null): SettingsPlaceNow | null {
  const active = activeTab(tabs, view);
  const area = active ? areas.find((candidate) => candidate.key === active.tab.key) : null;
  if (!active || !area) return null;
  const part = (id: string | null | undefined) => (id ? area.parts.find((candidate) => candidate.id === id) ?? null : null);
  const alias = active.tab.aliases && Object.hasOwn(active.tab.aliases, view) ? active.tab.aliases[view] : null;
  const named = part(section) ?? part(alias) ?? (area.key === "settings" && step ? part(MY_STEP_PART[step]) : null);
  const shown = named ?? area.parts[0] ?? null;
  return { area, named, shown, marked: shown };
}

/** The part an address names in the widest structure, for the breadcrumbs: its title, or null. */
export function settingsPartTitle(view: string, section: string | null | undefined): string | null {
  const tabs = settingsTabDefs({ admin: true, cloud: true, ai: true, integrations: true, credits: true });
  const place = settingsPlaceNow(ALL_SETTINGS_AREAS, tabs, view, section);
  return place?.named?.title ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Search

export type SettingsHit = { area: SettingsArea; part: SettingsPartDef; item: SettingsItem | null; href: string };

const fold = (text: string) => text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * Search over single settings: the label, the help text, a few everyday words, the part and the area. Every word of the
 * question must be found; a word in the label weighs most. A part whose own name matches is a hit of its own (when no setting in it has that very name), after the settings whose labels have the word.
 */
export function searchSettings(areas: readonly SettingsArea[], query: string, limit = 12): SettingsHit[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored: { hit: SettingsHit; score: number }[] = [];
  for (const area of areas) for (const part of area.parts) {
    const title = fold(part.title);
    const href = settingsPartHref(area.key, part.id);
    if (words.every((word) => title.includes(word)) && !part.items.some((entry) => fold(entry.label) === title))
      scored.push({ hit: { area, part, item: null, href }, score: words.length * 2 - 0.5 });
    for (const entry of part.items) {
      const label = fold(entry.label);
      const rest = fold([entry.help, entry.words, part.title, area.label].filter(Boolean).join(" "));
      if (!words.every((word) => label.includes(word) || rest.includes(word))) continue;
      scored.push({ hit: { area, part, item: entry, href: `${href}&mark=${entry.id}` }, score: words.reduce((sum, word) => sum + (label.startsWith(word) ? 3 : label.includes(word) ? 2 : 1), 0) });
    }
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((entry) => entry.hit);
}

/** The setting an address marks (&mark=<id>) in a part, or null. */
export const markedItem = (part: SettingsPartDef | null, mark: string | null | undefined): SettingsItem | null =>
  (mark && part ? part.items.find((entry) => entry.id === mark) ?? null : null);

// ---------------------------------------------------------------------------------------------------------------------
// Guided tasks

export type SettingsTaskStep = { area: string; part: string; text: string; mark?: string };
export type SettingsTask = { id: string; title: string; steps: readonly SettingsTaskStep[] };

/**
 * A few common tasks, each a short walk through the real parts in order. A step is one part and what to do there. A task with one step
 * is a short cut (2026-12-14: the walk "känns mer som ett hinder än hjälp"): it opens the part with the setting marked, no bar.
 */
const TASKS: readonly SettingsTask[] = [
  { id: "invite", title: "Bjud in en medarbetare", steps: [
    { area: "administration", part: "users", text: "Välj Bjud in uppe till höger. Skriv e-postadressen, välj roll och skicka inbjudan.", mark: "invite" },
  ] },
  { id: "sms", title: "Slå på SMS-notiser", steps: [
    { area: "company_notices", part: "sms", text: "Välj leverantör, spara nyckeln och slå på Skicka SMS.", mark: "send-sms" },
    { area: "company_notices", part: "events", text: "Välj vilka händelser som får gå ut som SMS." },
    { area: "company_notices", part: "recipients", text: "Se efter att mottagarna har ett verifierat mobilnummer." },
    { area: "settings", part: "notices", text: "Slå på SMS för dig själv och fyll i ditt mobilnummer.", mark: "phone" },
  ] },
  { id: "two-step", title: "Kräv tvåstegsverifiering", steps: [
    { area: "settings", part: "signin", text: "Slå på tvåstegsverifiering för dig själv först.", mark: "two-step" },
    { area: "administration", part: "security", text: "Slå på Kräv tvåstegsverifiering, så gäller det alla i företaget.", mark: "require-two-step" },
  ] },
  { id: "rate", title: "Ändra timpris", steps: [
    { area: "company_features", part: "prices", text: "Ändra Timpris. Det sparas när du lämnar fältet.", mark: "hourly-rate" },
  ] },
  { id: "logo", title: "Byt logotyp på rapporterna", steps: [
    { area: "company", part: "brand", text: "Välj bild under Företagslogotyp för rapporter.", mark: "logo" },
  ] },
];
/** A task's main step: without it the task is not offered (a walk that only says "start with yourself" helps no one). */
const TASK_NEEDS: Readonly<Record<string, readonly [string, string]>> = {
  invite: ["administration", "users"], sms: ["company_notices", "sms"], "two-step": ["administration", "security"], rate: ["company_features", "prices"], logo: ["company", "brand"],
};

/** The guided tasks this person can do, each with the steps whose parts are there. */
export function settingsTasks(areas: readonly SettingsArea[]): SettingsTask[] {
  const has = (areaKey: string, partId: string) => Boolean(areas.find((area) => area.key === areaKey)?.parts.some((part) => part.id === partId));
  return TASKS.filter((task) => has(...TASK_NEEDS[task.id])).map((task) => ({ ...task, steps: task.steps.filter((step) => has(step.area, step.part)) }));
}

/** A step's address: the part, the task and the step (from 1), with the step's setting marked. */
export const settingsTaskHref = (task: SettingsTask, index: number) => {
  const step = task.steps[Math.min(Math.max(index, 0), task.steps.length - 1)];
  return `${settingsPartHref(step.area, step.part)}${task.steps.length > 1 ? `&guide=${task.id}&gstep=${index + 1}` : ""}${step.mark ? `&mark=${step.mark}` : ""}`;
};

/** The task and step an address is in (&guide=<id>&gstep=<n>), or null. */
export function settingsTaskNow(tasks: readonly SettingsTask[], guide: string | null | undefined, gstep: string | null | undefined): { task: SettingsTask; index: number } | null {
  const task = guide ? tasks.find((candidate) => candidate.id === guide) : null;
  if (!task || task.steps.length < 2) return null;
  const asked = Number(gstep);
  return { task, index: Number.isInteger(asked) && asked >= 1 && asked <= task.steps.length ? asked - 1 : 0 };
}

// ---------------------------------------------------------------------------------------------------------------------
// Status lines

/**
 * What is known right now without asking the server anything extra: the page's own data (theme, modules, the company's name)
 * and what a settings card has already read while it was open (two-step verification, SMS, the number of users).
 */
export type SettingsFacts = {
  theme?: string;
  twoStep?: boolean;
  company?: string;
  users?: number;
  requireTwoStep?: boolean;
  modules?: { on: number; total: number };
  sms?: boolean;
  /** Kopplingar: each area's state as its page has read it (the part's row shows it, as the area list of Kopplingar did). */
  connections?: Readonly<Record<string, SettingsPartStatus>>;
};

/** A part's own state in the list: a short word (Påslagen, Av, Behöver åtgärd) and its tone. */
export type SettingsPartStatus = { label: string; tone: "success" | "neutral" | "warning"; detail?: string };

/** The state a part's row shows, when its page has read one (only Kopplingar's areas do). */
export const settingsPartStatus = (areaKey: string, partId: string, facts: SettingsFacts): SettingsPartStatus | null =>
  (areaKey === "advanced" ? facts.connections?.[partId] : null) ?? null;

const onOff = (on: boolean) => (on ? "På" : "Av");

/** One short line per area on how things stand; an area with nothing known says what it is for (its intro). */
export function settingsAreaStatus(area: Pick<SettingsArea, "key" | "intro">, facts: SettingsFacts): string {
  const parts: string[] = [];
  if (area.key === "settings") {
    if (facts.theme) parts.push(`Tema: ${facts.theme}`);
    if (facts.twoStep !== undefined) parts.push(`Tvåstegsverifiering: ${onOff(facts.twoStep)}`);
  } else if (area.key === "company") {
    if (facts.company) parts.push(facts.company);
  } else if (area.key === "administration") {
    if (facts.users !== undefined) parts.push(`${facts.users} användare`);
    if (facts.requireTwoStep !== undefined) parts.push(`Kräv tvåstegsverifiering: ${onOff(facts.requireTwoStep)}`);
  } else if (area.key === "company_features") {
    if (facts.modules) parts.push(`${facts.modules.total} moduler, ${facts.modules.on} på`);
  } else if (area.key === "company_notices") {
    if (facts.sms !== undefined) parts.push(`SMS: ${onOff(facts.sms)}`);
  } else if (area.key === "advanced") {
    const states = Object.values(facts.connections ?? {});
    const on = states.filter((state) => state.tone === "success").length;
    const act = states.filter((state) => state.tone === "warning").length;
    if (states.length) parts.push(`${on} ${on === 1 ? "påslagen" : "påslagna"}`);
    if (act) parts.push(`${act} behöver åtgärd`);
  }
  return parts.length ? parts.join(" · ") : area.intro;
}
