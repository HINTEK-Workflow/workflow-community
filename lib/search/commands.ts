import { FORM_PERMISSION_AREAS, type WorkflowPermissionAction, type WorkflowPermissionSubject } from "@/lib/workflow/permissions";
import type { SearchCandidate } from "./types";
import { MODULE_OF_COMMAND, moduleInList, sharedModuleOff } from "@/lib/workflow/modules";
import { AI_NAME } from "@/lib/ai/assistant-name";
import { ALL_SETTINGS_AREAS, settingsPartHref, settingsPlaceNow } from "@/lib/workflow/settings-structure";
import { settingsTabDefs } from "@/lib/workflow/settings-tabs";

/**
 * Pages and actions Sök can open (2026-10-05): "Ny arbetsorder", "Tidrapport", the settings tabs. Only a way
 * there – each page still checks the person's rights on the server – but a page the person cannot use is not offered.
 *
 * The words (2026-12-24: "statestik" and "bessökare" did not find Beteendeanalys): `names` are other names people use
 * for the page itself ("statistik", "jobb", "anställda") and count next to its title; `keywords` are what is on the page or
 * around it and count less. Write them as people type them, in the singular or the plural – other endings, compounds of two of
 * the words and typing errors are understood by the ranking (lib/search/score.ts). The same list is the help search's and
 * HINTEGO's (lib/help/search-help.ts). A page that is missing here cannot be found at all: tests/search-pages.test.ts checks
 * that every menu button and every part of Inställningar and Installation has its entry.
 */
export type SearchAccess = {
  admin: boolean;
  superadmin: boolean;
  local: boolean;
  canBuildForms: boolean;
  can: (subject: WorkflowPermissionSubject, action: WorkflowPermissionAction) => boolean;
  features: { credits: boolean; billing: boolean; ai: boolean; integrations: boolean; landingEditor: boolean; import: boolean;
    /** The company issues invoices in Workflow (the menu's Fakturor) and the installation has the page Ärenden; left out is no. */
    invoices?: boolean; issues?: boolean };
  /** Företagets moduler (0.39.0): the modules that are on; a page of one that is off is not offered. Left out is everything on. */
  modules?: readonly string[] | null;
  /** The public demo, which keeps the older Översikt without tabs. */
  demo?: boolean;
};
type Command = { id: string; label: string; href: string; /** Other names for the page itself. */ names?: string; keywords: string; shown: (access: SearchAccess) => boolean };

const readsTasks = (a: SearchAccess) => (["kfid", "work-order", "risk-assessment", "forms"] as const).some((subject) => a.can(subject, "read"));
const createsTasks = (a: SearchAccess) => (["kfid", "risk-assessment", "forms"] as const).some((subject) => a.can(subject, "create"));
// Driftronder are rounds of forms (lib/workflow/permissions.ts canReadRounds; planning one: canPlanRounds), not of work orders.
const readsRounds = (a: SearchAccess) => FORM_PERMISSION_AREAS.some((area) => a.can(area, "read"));
const plansRounds = (a: SearchAccess) => FORM_PERMISSION_AREAS.some((area) => a.can(area, "create"));

export const SEARCH_COMMANDS: readonly Command[] = [
  { id: "stats", label: "Översikt", href: "/?view=stats", names: "hem start startsida", keywords: "nyckeltal statistik idag att göra läget sammanfattning", shown: () => true },
  // Översikt's tabs (2026-12-20: Statistik is a tab of its own); Cloud, where Översikt has tabs (Local and the demo keep the older page). Ekonomi by its own right and modules (lib/overview/tabs.ts).
  { id: "overview_statistics", label: "Översikt – Statistik", href: "/?view=stats&tab=statistics", names: "min statistik", keywords: "nyckeltal diagram siffror antal utförda färdigställda timmar vecka månad uppföljning trend", shown: (a) => !a.local && !a.demo },
  { id: "overview_economy", label: "Översikt – Ekonomi", href: "/?view=stats&tab=economy", names: "pengar", keywords: "ofakturerat fakturera omsättning intäkter offerter väntar utkast",
    shown: (a) => !a.local && !a.demo && (a.admin || a.can("economy", "read")) && (moduleInList(a.modules, "quotes") || moduleInList(a.modules, "invoicing")) },
  { id: "new_task", label: "Ny uppgift", href: "/?view=new_task", names: "ny kontroll nytt protokoll", keywords: "skapa kontroll protokoll riskbedömning formulär besiktning checklista", shown: createsTasks },
  { id: "new_work_order", label: "Ny arbetsorder", href: "/?view=workflow_task&taskType=WORK_ORDER", names: "nytt jobb", keywords: "skapa ao arbetsorder jobb uppdrag order", shown: (a) => a.can("work-order", "create") },
  { id: "new_risk", label: "Ny riskbedömning", href: "/?view=workflow_task&taskType=RISK_ASSESSMENT", keywords: "skapa risk riskanalys riskbedömning", shown: (a) => a.can("risk-assessment", "create") },
  { id: "new_project", label: "Nytt projekt", href: "/?view=new_project", keywords: "skapa projekt bygge entreprenad", shown: (a) => a.can("projects", "create") },
  { id: "tasks", label: "Uppgifter", href: "/?view=tasks", names: "kontroller protokoll", keywords: "uppgifter lista att göra checklista besiktning", shown: readsTasks },
  { id: "work_orders", label: "Arbetsordrar", href: "/?view=work_orders", names: "jobb order uppdrag", keywords: "ao arbetsorder lista mina jobb pågående", shown: (a) => a.can("work-order", "read") },
  { id: "projects", label: "Projekt", href: "/?view=projects", keywords: "projekt lista projektlista bygge entreprenad", shown: (a) => a.can("projects", "read") },
  // Offerter (2026-10-09, steg B): Cloud only, with the right Offerter.
  { id: "new_purchase", label: "Nytt inköp", href: "/?view=purchase", keywords: "inköp beställning grossist varukorg material beställa köpa", shown: (a) => !a.local && (a.can("catalogue", "read") || a.can("work-order", "edit") || a.can("quotes", "edit")) },
  { id: "boards", label: "Tavlor", href: "/?view=boards", names: "dashboard", keywords: "tavla tavlor nyckeltal skärm skärmar infoskärm tv tabell diagram presentera statistik uppföljning kpi", shown: (a) => !a.local && (a.can("boards", "read") || a.can("screens", "read")) },
  { id: "screens", label: "Skärmar", href: "/?view=boards&tab=screens", keywords: "skärm skärmar tv infoskärm koppla skärm kiosk spellista monitor", shown: (a) => !a.local && a.can("screens", "read") },
  { id: "maintenance", label: "Underhåll", href: "/?view=maintenance", names: "maskiner förråd lager", keywords: "underhåll anläggning plats platser maskin maskiner komponent del delar förråd förvaring hylla reservdel reservdelar saldo stillestånd felanmälan service reparation utrustning inventarier maskinregister", shown: (a) => !a.local && a.can("maintenance", "read") },
  { id: "purchases", label: "Inköp", href: "/?view=purchases", names: "beställningar", keywords: "inköp grossist leverans order köp material", shown: (a) => !a.local && (a.can("catalogue", "read") || a.can("work-order", "edit") || a.can("quotes", "edit")) },
  { id: "articles", label: "Artiklar", href: "/?view=articles", names: "material prislista", keywords: "artiklar artikel sök pris lagersaldo e-nummer rsk ean artikelregister varor produkter sortiment", shown: (a) => !a.local && (a.can("catalogue", "read") || a.can("work-order", "edit") || a.can("quotes", "edit")) },
  { id: "new_quote", label: "Ny offert", href: "/?view=quote", keywords: "skapa offert anbud kalkyl pris prisförslag", shown: (a) => !a.local && a.can("quotes", "edit") },
  { id: "quotes", label: "Offerter", href: "/?view=quotes", names: "anbud", keywords: "offerter offert lista priser kalkyl prisförslag", shown: (a) => !a.local && a.can("quotes", "read") },
  // Fakturaunderlag (2026-10-28): the company's list, the right of the invoice bases (Offerter – läsa).
  { id: "invoice_bases", label: "Fakturaunderlag", href: "/?view=invoice_bases", names: "ofakturerat", keywords: "fakturaunderlag faktura fakturera underlag att fakturera", shown: (a) => !a.local && a.can("quotes", "read") },
  // Fakturor (2026-11-04): the menu button's own rule – Cloud, the company issues invoices in Workflow, and the right to see them.
  { id: "customer_invoices", label: "Fakturor", href: "/?view=customer_invoices", names: "faktura kundfakturor räkningar räkning", keywords: "fakturera fakturanummer betald obetald förfallen kreditfaktura påminnelse skicka", shown: (a) => !a.local && Boolean(a.features.invoices) && a.can("invoicing", "read") },
  // Planering's views (2026-11-01): Kalender, Tidplan and Kapacitet, each found by its own name.
  { id: "project_planning", label: "Planering – Tidplan", href: "/?view=project_planning", keywords: "planering tidplan gantt etapper hinder projektplanering portfölj tidslinje projektplan", shown: (a) => !a.local && a.can("projects", "read") },
  { id: "planning", label: "Planering – Kalender", href: "/?view=planning", names: "schema", keywords: "kalender planering bemanning bokningar aktiviteter vecka boka möte", shown: (a) => a.can("projects", "read") || readsTasks(a) },
  { id: "capacity", label: "Planering – Kapacitet", href: "/?view=capacity", keywords: "kapacitet beläggning överbokad veckotimmar bokade timmar krock tidskrock frånvaro semester ledighet sjuk tillgänglig resurser arbetsbelastning", shown: (a) => !a.local && (a.can("projects", "read") || readsTasks(a)) },
  { id: "new_round", label: "Ny driftrond", href: "/?view=rounds&new=1", keywords: "skapa rond ronder planera schema återkommande tillsyn", shown: (a) => readsRounds(a) && plansRounds(a) },
  { id: "rounds", label: "Intervall", href: "/?view=rounds", names: "driftronder ronder", keywords: "rond schema återkommande tillsyn rondering underhållsplaner underhållsplan", shown: readsRounds },
  // Intervall's second tab (ärende #25): Underhåll's own rule – Cloud, the module and the right to read it.
  { id: "maintenance_plans", label: "Underhållsplaner", href: "/?view=rounds&tab=plans", names: "underhållsplan serviceplan", keywords: "intervall förebyggande underhåll service återkommande schema plan", shown: (a) => !a.local && a.can("maintenance", "read") },
  { id: "time", label: "Tid", href: "/?view=time", names: "tidrapport tidrapportering", keywords: "tid timmar rapportera min tid stämpla stämpelklocka arbetstid tidkort övertid restid", shown: readsTasks },
  // Tid's tabs (2026-11-01, beslut 13), by the same rights as the tab row (lib/workflow/time-tabs.ts).
  { id: "time_team", label: "Tid – Teamet", href: "/?view=time&tab=team", keywords: "godkänn tid godkänna månad påminn påminnelse inskickad teamets tid attestera attest", shown: (a) => !a.local && (a.admin || a.can("team", "read")) },
  { id: "report_archive", label: "Rapportarkiv", href: "/?view=report_archive", names: "rapporter", keywords: "rapporter pdf excel sparade arkiv exporterade hämta protokoll utskrift", shown: (a) => !a.local && (readsTasks(a) || a.can("projects", "read")) },
  { id: "customers", label: "Kunder", href: "/?view=customers", names: "kundregister kundlista", keywords: "kunder kund register lista anläggningar platser beställare kontakter kontaktperson adress", shown: (a) => a.can("customers", "read") },
  { id: "self_inspection", label: "Egenkontroll", href: "/?view=self_inspection", keywords: "egenkontrollprogram program elsäkerhet regelefterlevnad ere översyn roller kompetenskort utbildningar intyg nivå nivåer krävd nivå riskklass handledning kompetens certifikat", shown: () => true },
  { id: "self_inspection_levels", label: "Krävd nivå per uppgiftstyp", href: "/?view=self_inspection&tab=levels", keywords: "egenkontroll krävd nivå nivåer riskklass roller handledning spärr", shown: (a) => a.admin },
  // Avvikelser (2026-10-30): the company's deviation log, its own page; every active member reports.
  { id: "deviations", label: "Avvikelser", href: "/?view=deviations", names: "tillbud", keywords: "avvikelse avvikelser avvikelselogg olycksfall olycka riskobservation risk brist fel incident skada", shown: () => true },
  { id: "new_deviation", label: "Rapportera avvikelse", href: "/?view=deviations&new=1", keywords: "rapportera avvikelse tillbud olycksfall olycka riskobservation", shown: () => true },
  { id: "instruments", label: "Instrument", href: "/?view=instruments", names: "mätinstrument", keywords: "instrumentregister kalibrering kalibrerad serienummer installationstestare kvalitet mätare", shown: () => true },
  { id: "notifications", label: "Notiser", href: "/?view=notifications", names: "aviseringar notifikationer", keywords: "påminnelser klocka meddelanden olästa händelser", shown: () => true },
  { id: "calculators", label: "Kalkylator", href: "/?view=calculators", names: "räknare", keywords: "kalkylator räkna effekt transformator kortslutning frånkoppling spänningsfall kabel gruppledning kompensering ström beräkna beräkning", shown: () => true },
  { id: "import", label: "Import", href: "/?view=import", names: "importera", keywords: "fil excel csv json läs in flytta data", shown: (a) => a.features.import && !a.local },
  { id: "forms", label: "Skapa formulär", href: "/?view=forms", names: "formulär mallar", keywords: "formulärskaparen mall bygga verktyg eget egna protokoll checklista", shown: (a) => a.canBuildForms },
  // Mer (Verktyg before 2026-11-13): the page of the supporting pages, under Register, Verktyg and Kommunikation (2026-12-21).
  { id: "tools", label: "Mer", href: "/?view=tools", keywords: "verktyg register kommunikation rapportarkiv egenkontroll instrument import formulär kalkylator", shown: () => true },
  { id: "settings", label: "Mina inställningar", href: "/?view=settings", names: "inställningar profil konto", keywords: "lösenord tema visningsnivå meny utseende", shown: () => true },
  { id: "company", label: "Företag", href: "/?view=company", names: "företagsuppgifter företaget", keywords: "inställningar företag avtal villkor logotyp logga rapport färger dokumentprofil organisationsnummer adress bankgiro moms", shown: (a) => a.admin },
  // Användare and Operatörskonton: menu buttons of their own under Företaget (2026-10-31).
  { id: "administration", label: "Användare", href: "/?view=administration", names: "medarbetare personal anställda", keywords: "inställningar företag användare behörighet behörigheter rättigheter roller inbjudan bjud in säkerhet tvåstegsverifiering kollegor konton", shown: (a) => a.admin },
  { id: "operator_accounts", label: "Operatörskonton", href: "/?view=operator_accounts", keywords: "inställningar användare företag operatör operatörer operatörssidan felanmälan qr maskiner microsoft konton", shown: (a) => a.admin && !a.local },
  // The tabs under Inställningar, one page each since 2026-10-15 (lib/workflow/settings-tabs.ts); a part of a page is
  // reached with ?section=<part>, and every older address still lands on its part.
  { id: "quote_settings", label: "Priser och offert", href: "/?view=company_features&section=prices", keywords: "inställningar priser påslag timpris offert villkor giltighet rot", shown: (a) => a.admin && !a.local },
  { id: "company_features", label: "Arbetssätt", href: "/?view=company_features", keywords: "inställningar funktioner objektdata av på hintek ai moduler stäng av slå på", shown: (a) => a.admin },
  { id: "company_values", label: "Värden och referenser", href: "/?view=company_values", keywords: "inställningar arbetssätt gränsvärden gränsvärde gräns gränser gränsprofil gränsprofiler källa standard referens", shown: (a) => a.admin },
  { id: "risk_questions", label: "Riskfrågor", href: "/?view=risk_questions", keywords: "inställningar arbetssätt riskbedömning risk frågor riskfrågor slumpa obligatorisk", shown: (a) => a.admin && !a.local },
  // Notiser (2026-12-01): the company's notice rules, its own SMS provider, recipients and times for machine alarms.
  { id: "company_notices", label: "Notiser för företaget", href: "/?view=company_notices", keywords: "inställningar notiser sms larm maskinlarm larmansvar mottagare tysta tider jour 46elks generic gatewayapi prosms mobilnummer aviseringar", shown: (a) => a.admin && !a.local },
  // The company's pages are the admin's (2026-10-07); a member finds Workflow AI's status in the AI panel.
  { id: "credits", label: "Abonnemang", href: "/?view=company&section=billing", names: "prenumeration betalning", keywords: "inställningar ai krediter köp abonnemang cloud faktura kvitto kort plan uppgradera säg upp", shown: (a) => a.admin && (a.features.credits || a.features.billing) && !a.local },
  { id: "upgrade", label: "Uppgradera till Cloud", href: "/?view=company&section=billing", keywords: "inställningar cloud uppgradera", shown: (a) => a.admin && (a.features.credits || a.features.billing) && a.local },
  { id: "ai_settings", label: AI_NAME, href: "/?view=company_features&section=ai", names: "ai assistent", keywords: "inställningar arbetssätt chatt chatbot", shown: (a) => a.admin && a.features.ai && !a.local },
  { id: "integrations", label: "Kopplingar", href: "/?view=advanced", names: "integrationer", keywords: "inställningar kopplingar nycklar api mcp integration externa chatgpt exportera läs in importera säkerhetskopia lösenordshanterare", shown: (a) => a.admin && !a.local && a.features.integrations },
  // Kopplingar's areas (2026-10-31): one page each (?section=<area>), so a search for bokföring lands on its page. Lön under Tid.
  { id: "connections_accounting", label: "Bokföring", href: "/?view=advanced&section=accounting", keywords: "kopplingar bokföring bokföringskonton konton verifikationsserie sie fortnox ekonomi redovisning", shown: (a) => a.admin && !a.local && a.features.integrations },
  { id: "connections_payroll", label: "Lön och export", href: "/?view=time&tab=payroll", names: "lön löner", keywords: "tid lönesystem löneunderlag löneexport export paxml frånvaro frånvarokod tidstyp tidkod anställningsnummer lönekod exportmall sftp kopplingar", shown: (a) => !a.local && (a.admin || a.can("team", "read")) },
  { id: "connections_machines", label: "Maskiner", href: "/?view=advanced&section=machines", keywords: "kopplingar maskiner larm styrsystem plc node-red källa maskinintag", shown: (a) => a.admin && !a.local && a.features.integrations },
  { id: "connections_api", label: "API och MCP", href: "/?view=advanced&section=api", names: "nycklar", keywords: "kopplingar api mcp chatgpt claude oauth egna system api-nycklar", shown: (a) => a.admin && !a.local && a.features.integrations },
  // Webb och inlägg (2026-11-20): Inlägg and Min webbsida are the tabs of a page under Mer (tabs of Inställningar 2026-11-10 to
  // 2026-11-20), for every company's admin in Cloud, while the module is on (MODULE_OF_COMMAND).
  { id: "web_posts", label: "Webb och inlägg", href: "/?view=company_posts", keywords: "mer verktyg webb inlägg webbsida sociala medier", shown: (a) => a.admin && !a.local },
  { id: "company_website", label: "Min webbsida", href: "/?view=company_website", names: "hemsida webbplats", keywords: "mer verktyg webb och inlägg webbsida wordpress sidor publicera applikationslösenord", shown: (a) => a.admin && !a.local },
  { id: "company_posts", label: "Inlägg", href: "/?view=company_posts", names: "sociala medier", keywords: "mer verktyg webb och inlägg facebook instagram linkedin dela publicera bild", shown: (a) => a.admin && !a.local },
  // Agenter (2026-11-21): every member's own missions and the built-in agents, where Workflow AI is.
  { id: "agents", label: "Agenter", href: "/?view=agents", names: "automatisering", keywords: "mer verktyg agent agenter uppdrag schema automatisk hintek ai mall veckorapport påminnelse inbyggda förslag tips automatiskt", shown: (a) => a.features.ai && !a.local },
  { id: "company_videos", label: "Filmer", href: "/?view=company_videos", names: "video videor", keywords: "mer verktyg webb och inlägg filmer film youtube kanal ladda upp publicera", shown: (a) => a.admin && !a.local },
  // Nyheter (2026-11-21): every member reads them; Ny nyhet for the company's admin. Both stop with the module (MODULE_OF_COMMAND).
  { id: "news", label: "Nyheter", href: "/?view=news", names: "anslagstavla", keywords: "mer verktyg nyheter nyhet internt meddelande information företaget veckans planering", shown: (a) => !a.local },
  { id: "new_news", label: "Ny nyhet", href: "/?view=news&new=1", keywords: "skriv nyhet publicera nyhet meddelande till alla", shown: (a) => a.admin && !a.local },
  // Dokument (0.87.0): the customer register's right, or since 0.98.0 Underhåll's (the machines' documents); it stops when both Kunder
  // and Underhåll are off (MODULES_OF_SHARED).
  { id: "documents", label: "Dokument", href: "/?view=documents", names: "filer ritningar bilagor", keywords: "mer verktyg dokument fil ritning intyg avtal bilaga ladda upp ladda ner kund anläggning maskin manual papperskorg",
    shown: (a) => !a.local && ((a.can("customers", "read") && moduleInList(a.modules, "customers")) || (a.can("maintenance", "read") && moduleInList(a.modules, "upkeep"))) },
  // Ärenden (2026-12-03): every member, where the installation has the page (ee/); the person's own issues are found as records too.
  { id: "issues", label: "Ärenden", href: "/?view=issues", names: "fel förslag felrapport buggar", keywords: "mer ärende support kontakta feedback synpunkter önskemål status svar", shown: (a) => Boolean(a.features.issues) },
  { id: "new_issue", label: "Nytt ärende", href: "/?view=issues&new=1", names: "rapportera fel", keywords: "förslag bugg skicka önskemål support felrapport", shown: (a) => Boolean(a.features.issues) },
  // Parts of the settings pages that had no entry of their own (beslut 2026-12-11, Inställningar som lista): each opens its part
  // (lib/workflow/settings-structure.ts; tests/settings-structure.test.ts checks that every address here names a part that exists).
  { id: "connections_web", label: "Webb och sociala medier", href: "/?view=advanced&section=web", keywords: "kopplingar webbplats wordpress facebook instagram linkedin youtube sociala medier konto", shown: (a) => a.admin && !a.local && a.features.integrations },
  { id: "user_groups", label: "Grupper", href: "/?view=administration&section=groups", keywords: "inställningar användare grupp grupper gruppansvarig yrkesgrupp", shown: (a) => a.admin && !a.local },
  { id: "company_security", label: "Säkerhet", href: "/?view=administration&section=security", keywords: "inställningar användare företaget kräv tvåstegsverifiering supportåtkomst säkerhetslogg logga ut", shown: (a) => a.admin && !a.local },
  { id: "company_goals", label: "Mål", href: "/?view=company_features&section=goals", keywords: "inställningar arbetssätt mål målvärde statistik ekonomi nyckeltal", shown: (a) => a.admin && !a.local },
  { id: "customer_invoicing", label: "Fakturering", href: "/?view=company_features&section=invoicing", keywords: "inställningar arbetssätt fakturor fakturanummer nummerserie betalningsvillkor iban ocr", shown: (a) => a.admin && !a.local },
  { id: "history_retention", label: "Historik och lagring", href: "/?view=company&section=history", keywords: "inställningar företaget historik lagringstid radering", shown: (a) => a.admin && !a.local },
  { id: "administration_log", label: "Administrationshistorik", href: "/?view=administration&section=log", keywords: "användare logg händelser historik", shown: (a) => a.admin && !a.local },
  { id: "help", label: "Hjälp", href: "/?view=help", names: "manual handbok guide", keywords: "hjälp kalkylator instruktion hur gör jag kom igång support nytt i workflow versioner", shown: () => true },
  // Installation in five tabs (C6, 2026-10-21), one page each; the parts keep their own search words.
  { id: "product_overview", label: "Produktöversikt", href: "/?view=product_overview", keywords: "start betalningar misslyckade driftvarning driftlarm nycklar nya företag", shown: (a) => a.superadmin },
  { id: "customer_companies", label: "Kundföretag", href: "/?view=customer_companies", keywords: "kundföretag produktadministration superadmin", shown: (a) => a.superadmin },
  { id: "pricing_admin", label: "Priser", href: "/?view=pricing_admin", keywords: "produktadministration priser prisversion utkast kampanjer erbjudanden planer rabattkoder stripe", shown: (a) => a.superadmin && a.features.billing },
  // AI-kostnad is a part of Priser when the installation sells (settings-tabs: ai_admin → section ai); the search opens the part itself.
  { id: "ai_admin_part", label: "AI-kostnad", href: "/?view=pricing_admin&section=ai", keywords: "produktadministration priser ai valutakurs kostnad lägsta uttag användning", shown: (a) => a.superadmin && a.features.ai && a.features.billing },
  { id: "ai_admin", label: "AI-kostnad", href: "/?view=ai_admin", keywords: "produktadministration priser ai valutakurs kostnad lägsta uttag användning", shown: (a) => a.superadmin && a.features.ai && !a.features.billing },
  { id: "mailings", label: "Utskick", href: "/?view=mailings", names: "nyhetsbrev veckobrev", keywords: "produktadministration webbplats och utskick e-post mejl", shown: (a) => a.superadmin },
  { id: "mail_settings", label: "E-postserver (SMTP)", href: "/?view=server_keys&section=keys-email", names: "mejl mail", keywords: "produktadministration tjänster och nycklar smtp e-post epost avsändare testmejl", shown: (a) => a.superadmin },
  { id: "login_settings", label: "Drift och säkerhet", href: "/?view=login_settings", keywords: "produktadministration inloggning google microsoft registrering nya konton tvåstegsverifiering driftstatus larm", shown: (a) => a.superadmin },
  { id: "server_keys", label: "Tjänster och nycklar", href: "/?view=server_keys", keywords: "produktadministration servernycklar tjänster nycklar stripe google microsoft openai azure solar smtp", shown: (a) => a.superadmin },
  { id: "plc_devices", label: "PLC-apparater", href: "/?view=plc_devices", keywords: "produktadministration plc simulator apparat symbol bild plint komponent", shown: (a) => a.superadmin },
  { id: "pdf_templates", label: "PDF-mallar", href: "/?view=pdf_templates", keywords: "produktadministration pdf dokument mall texter offert faktura protokoll rapport", shown: (a) => a.superadmin },
  { id: "site_contacts", label: "Kontakter", href: "/?view=site_contacts", keywords: "produktadministration webbplats och utskick kontakta oss köpsignal nyckelord frågor besökare", shown: (a) => a.superadmin && a.features.landingEditor },
  // Beteendeanalys (2026-12-24: it was missing here, so no word found it): the superadmin's, where the installation has the public site.
  { id: "behavior_analytics", label: "Beteendeanalys", href: "/?view=behavior_analytics", names: "statistik besökare besöksstatistik webbstatistik trafik analys",
    keywords: "produktadministration webbplats och utskick besök sidvisningar visningar klick demo demobesök tratt konvertering kakor mätning användning appen funktioner", shown: (a) => a.superadmin && a.features.landingEditor },
  { id: "landing_editor", label: "Landningssidan", href: "/?view=landing_editor", keywords: "produktadministration webbplats startsida hemsida publika sidan", shown: (a) => a.superadmin && a.features.landingEditor },
  { id: "services", label: "Företagsuppslag, karta och adresser", href: "/?view=server_keys&section=scb", keywords: "produktadministration tjänster och nycklar scb företagsuppslag karta adress lantmäteriet", shown: (a) => a.superadmin },
  { id: "payments_test", label: "Test av betalningar", href: "/?view=server_keys&section=payments", keywords: "produktadministration tjänster och nycklar sandbox betalning stripe", shown: (a) => a.superadmin && a.features.billing },
  { id: "view_as", label: "Visa som", href: "/?view=login_settings&section=view-as", keywords: "produktadministration kundföretag förhandsgranska kund medarbetare ägare gratisföretag", shown: (a) => a.superadmin },
  { id: "sitemap", label: "Webbplatskarta", href: "/?view=login_settings&section=sitemap", keywords: "produktadministration drift och säkerhet karta sidor navigering menyer flikar vägar roller", shown: (a) => a.superadmin },
  { id: "product_messages", label: "Automatiska mejl och webbpush", href: "/?view=login_settings&section=messages", keywords: "produktadministration drift och säkerhet meddelanden mejl till användarna driftvarning driftlarm push notiser", shown: (a) => a.superadmin },
  { id: "product_log", label: "Säkerhetslogg", href: "/?view=login_settings&section=log", names: "loggar", keywords: "produktadministration drift och säkerhet logg händelser kontroll av loggkedjan", shown: (a) => a.superadmin },
  { id: "servers", label: "Servrar och uppdateringar", href: "/?view=login_settings&section=servers", keywords: "produktadministration drift och säkerhet server serveruppdateringar patchar säkerhetsuppdateringar omstart kärna apt", shown: (a) => a.superadmin },
  { id: "server-jobs", label: "Serverjobb", href: "/?view=login_settings&section=jobs", names: "backup", keywords: "produktadministration drift och säkerhet schemalagda jobb cron pausa kör nu backuper säkerhetskopior säkerhetskopia", shown: (a) => a.superadmin },
];

// ---------- the single settings of Inställningar ----------

/**
 * Inställningar's single settings (lib/workflow/settings-structure.ts: each with its label, help text and everyday words, the
 * list the settings pages' own search uses) are found by Sök too (2026-12-24), so "mörkt läge" and "2fa" lead to the
 * setting itself, marked on its page. One word list for both searches. Who is offered a setting:
 * - a part that a command above opens (Säkerhet, Priser och offert, Abonnemang …) follows the first such command's own rule;
 * - any other part follows its area's command (Mina inställningar, Företag, Användare …) and what the part needs, as far as Sök
 *   can decide it itself (`PART_NEED`). A part with a need Sök cannot decide is not offered through its settings at all.
 * A part's only setting is not a hit of its own: its words count for the command that opens the part. Either way the part's
 * needs that Sök can decide (Cloud, a module) must be met.
 */
const PART_NEED: Readonly<Record<string, (a: SearchAccess) => boolean>> = {
  cloud: (a) => !a.local,
  ai: (a) => a.features.ai && !a.local,
  tips: (a) => a.local || !a.features.ai,
  machines: (a) => moduleInList(a.modules, "upkeep"),
  web: (a) => moduleInList(a.modules, "web_posts"),
};
const partKey = (area: string, part: string) => `${area}:${part}`;
const SETTINGS_TABS = settingsTabDefs({ admin: true, cloud: true, ai: true, integrations: true, credits: true });
/** The commands that open an area's own address, and those that open one part of it (an older address of a part counts). */
const AREA_COMMAND = new Map<string, Command>();
const PART_COMMANDS = new Map<string, Command[]>();
for (const command of SEARCH_COMMANDS) {
  const address = new URL(command.href, "http://workflow.local").searchParams;
  const place = settingsPlaceNow(ALL_SETTINGS_AREAS, SETTINGS_TABS, address.get("view") ?? "", address.get("section"));
  if (!place) continue;
  if (place.named) PART_COMMANDS.set(partKey(place.area.key, place.named.id), [...(PART_COMMANDS.get(partKey(place.area.key, place.named.id)) ?? []), command]);
  else if (!AREA_COMMAND.has(place.area.key)) AREA_COMMAND.set(place.area.key, command);
}
/** A part's settings as words for the command that opens it. */
const partWords = (command: Command) => ALL_SETTINGS_AREAS.flatMap((area) => area.parts.filter((part) => PART_COMMANDS.get(partKey(area.key, part.id))?.includes(command))
  .flatMap((part) => part.items.map((item) => `${item.label} ${item.words ?? ""}`))).join(" ");
const PART_WORDS = new Map(SEARCH_COMMANDS.map((command) => [command.id, partWords(command)]));

/** A command the person may use in this company: its own rule, and its module on. */
const inCompany = (id: string, access: SearchAccess) => !sharedModuleOff(id, access.modules) && (!MODULE_OF_COMMAND[id] || moduleInList(access.modules, MODULE_OF_COMMAND[id]));
const offered = (command: Command, access: SearchAccess) => command.shown(access) && inCompany(command.id, access);

export type SettingCommand = { id: string; label: string; href: string; where: string; words: string; shown: (access: SearchAccess) => boolean };
/** Every single setting Sök offers, with the rule that decides who gets it. */
export const SETTING_COMMANDS: readonly SettingCommand[] = ALL_SETTINGS_AREAS.flatMap((area) => area.parts.flatMap((part) => {
  const openers = PART_COMMANDS.get(partKey(area.key, part.id)) ?? [];
  const areaCommand = AREA_COMMAND.get(area.key);
  const needs = part.needs ?? [];
  if (openers.length ? part.items.length < 2 : !areaCommand || !needs.every((need) => PART_NEED[need])) return [];
  const opener = openers[0] ?? areaCommand!;
  const shown = (access: SearchAccess) => offered(opener, access) && needs.every((need) => !PART_NEED[need] || PART_NEED[need](access));
  // A setting called as the page that opens it ("Användare", "Abonnemang") is that page's hit, not one more.
  return part.items.filter((item) => item.label !== opener.label && !openers.some((command) => command.label === item.label)).map((item) => ({
    id: `setting-${area.key}-${item.id}`, label: item.label, href: `${settingsPartHref(area.key, part.id)}&mark=${item.id}`, where: `${area.label} › ${part.title}`,
    words: [item.help ?? "", item.words ?? "", part.title].join(" "), shown,
  }));
}));

/** The commands this person is offered, as candidates for the same ranking as everything else. */
export function commandCandidates(access: SearchAccess): SearchCandidate[] {
  const pages = SEARCH_COMMANDS.filter((command) => offered(command, access)).map((command): SearchCandidate => ({
    type: "command", id: command.id, title: command.label, subtitle: "", href: command.href,
    fields: [{ label: "Sida", text: command.label, weight: "title" }, { label: "Sida", text: command.names ?? "", weight: "name" }, { label: "Sida", text: `${command.keywords} ${PART_WORDS.get(command.id) ?? ""}`, weight: "meta" }],
  }));
  // A setting's label counts next to a page's title and its other words as long text, so the page itself comes first when both
  // have the word. No field label: the line under the hit already says where the setting is.
  const settings = SETTING_COMMANDS.filter((setting) => setting.shown(access)).map((setting): SearchCandidate => ({
    type: "command", id: setting.id, title: setting.label, subtitle: `Inställning · ${setting.where}`, href: setting.href,
    fields: [{ label: "", text: setting.label, weight: "name" }, { label: "", text: setting.words, weight: "body" }],
  }));
  return [...pages, ...settings];
}
