import assert from "node:assert/strict";
import test from "node:test";
import { choosePage } from "../lib/ai/open-request";
import { searchHelp } from "../lib/help/search-help";
import { customerCandidate } from "../lib/search/candidates";
import { commandCandidates, SEARCH_COMMANDS, SETTING_COMMANDS, type SearchAccess } from "../lib/search/commands";
import { hitLine, hitLook } from "../lib/search/hit-look";
import { baseWord, sameWord } from "../lib/search/normalize";
import { parseSearchQuery } from "../lib/search/query";
import { mergeSearchResponses, rankCandidates, scoreCandidate } from "../lib/search/score";
import { MENU_HIDEABLE } from "../lib/workflow/menu-items";
import { MODULE_KEYS } from "../lib/workflow/modules";
import { parseSettingsSection } from "../lib/workflow/native-mode";
import { ALL_SETTINGS_AREAS, MY_MARK_STEP, settingsAreas } from "../lib/workflow/settings-structure";
import { productTabDefs } from "../lib/workflow/settings-tabs";

// Sök förstår vad man menar (2026-12-24: "statestik eller bessökare … fattar den inte att jag menar att den skall hitta sidan
// beteendeanalys"). The cause was twofold: Beteendeanalys was not in Sök's list of pages at all (lib/search/commands.ts), and the pages
// were only found by the words written there, in the form written there. These tests hold the list complete, the everyday words, the
// endings, the compounds and the typing errors – and that a page the person may not use is never offered by any of them.

const NOW = Date.parse("2026-12-24T12:00:00Z");
const FEATURES = { credits: true, billing: true, ai: true, integrations: true, landingEditor: true, import: true, invoices: true, issues: true };
const access = (values: Partial<SearchAccess> = {}): SearchAccess => ({ admin: false, superadmin: false, local: false, canBuildForms: false, can: () => false, features: FEATURES, ...values });
const everything = access({ admin: true, superadmin: true, canBuildForms: true, can: () => true });
const admin = access({ admin: true, canBuildForms: true, can: () => true });
/** A member who reads and creates work orders and nothing else. */
const member = access({ can: (subject, action) => subject === "work-order" && (action === "read" || action === "create") });
const localAdmin = access({ admin: true, local: true, canBuildForms: true, can: () => true });

const hits = (query: string, who: SearchAccess) => rankCandidates(parseSearchQuery(query), commandCandidates(who), { now: NOW, perGroup: 40 }).groups.flatMap((group) => group.hits);
const titles = (query: string, who: SearchAccess = everything) => hits(query, who).map((hit) => hit.title);
const place = (query: string, title: string, who: SearchAccess = everything) => titles(query, who).indexOf(title) + 1;

test("exemplen: statestik och bessökare hittar Beteendeanalys, liksom de rätta orden, ändelserna och sammansättningen", () => {
  assert.ok(SEARCH_COMMANDS.some((command) => command.href === "/?view=behavior_analytics"), "Beteendeanalys is one of Sök's pages (it was missing)");
  for (const query of ["bessökare", "besökare", "besökarna", "bessökarna", "trafik", "trafiken", "besöksstatistik", "webbstatistik", "sidvisningar", "beteendeanalys", "beteendeanalysen", "beteendanalys", "beteende analys"])
    assert.equal(titles(query)[0], "Beteendeanalys", `"${query}" has Beteendeanalys first`);
  // "Statistik" is also the name of Översikt's own tab, which every member has: both are at the top, for the person to choose.
  for (const query of ["statestik", "statistik", "statistiken", "statestiken", "statisstik", "statisitk"]) {
    assert.deepEqual(titles(query).slice(0, 2).toSorted(), ["Beteendeanalys", "Översikt – Statistik"], `"${query}" has both statistics pages first`);
  }
  // Whoever has no Beteendeanalys (anyone but the superadmin) gets Översikt's statistics, never the page they cannot open.
  for (const query of ["statestik", "statistik", "bessökare", "besökare", "trafik", "beteendeanalys", "beteendanalys"]) assert.ok(!titles(query, admin).includes("Beteendeanalys"), `"${query}" as an admin`);
  assert.equal(titles("statestik", member)[0], "Översikt – Statistik");
  assert.deepEqual(titles("bessökare", member), []);
});

// query, the page meant, and how far down it may be (1 = first). Typing errors, everyday words, other endings and compounds, over the
// whole menu, Inställningar and Installation.
const MEANT: readonly (readonly [string, string, number?])[] = [
  // Typing errors: a doubled or dropped letter, two letters swapped, a wrong vowel.
  ["kudner", "Kunder"], ["kuner", "Kunder"], ["arbetsordar", "Arbetsordrar", 2], ["projket", "Projekt", 2], ["ofert", "Offerter", 2], ["offerterr", "Offerter"], ["fakutra", "Fakturor", 2], ["faktuor", "Fakturor"],
  ["kalneder", "Planering – Kalender"], ["kallender", "Planering – Kalender"], ["tidraport", "Tid"], ["tidrapprt", "Tid"], ["underhål", "Underhåll"], ["undehåll", "Underhåll"], ["avikelse", "Avvikelser"], ["avvikelsser", "Avvikelser"],
  ["dokumnet", "Dokument"], ["dokumet", "Dokument"], ["nyhter", "Nyheter"], ["notisser", "Notiser"], ["hjlp", "Hjälp"], ["kalylator", "Kalkylator"], ["instrumnet", "Instrument"], ["egenkontrol", "Egenkontroll"],
  ["anvädare", "Användare"], ["anvendare", "Användare"], ["instälningar", "Mina inställningar"], ["inställnignar", "Mina inställningar"], ["abonemang", "Abonnemang"], ["bokförnig", "Bokföring"], ["rapportarkv", "Rapportarkiv"],
  ["inköpp", "Inköp"], ["artikklar", "Artiklar"], ["tavlro", "Tavlor"], ["agneter", "Agenter"], ["kunföretag", "Kundföretag"], ["utskik", "Utskick"], ["kapcitet", "Planering – Kapacitet"], ["lössenord", "Mina inställningar"],
  // Everyday words and other names for the page.
  ["anställda", "Användare"], ["personal", "Användare"], ["medarbetare", "Användare"], ["jobb", "Arbetsordrar"], ["nytt jobb", "Ny arbetsorder"], ["anbud", "Offerter"], ["räkning", "Fakturor"], ["räkningar", "Fakturor"],
  ["kundregister", "Kunder"], ["kundlista", "Kunder"], ["schema", "Planering – Kalender"], ["semester", "Planering – Kapacitet"], ["stämpla", "Tid"], ["tidrapport", "Tid"], ["löner", "Lön och export"], ["lager", "Underhåll"],
  ["reservdelar", "Underhåll"], ["tillbud", "Avvikelser"], ["olycka", "Avvikelser", 2], ["kalibrering", "Instrument"], ["räkna", "Kalkylator"], ["filer", "Dokument"], ["ritningar", "Dokument"], ["aviseringar", "Notiser"],
  ["notifikationer", "Notiser"], ["manual", "Hjälp"], ["handbok", "Hjälp"], ["beställningar", "Inköp"], ["material", "Artiklar"], ["prislista", "Artiklar"], ["dashboard", "Tavlor"], ["prenumeration", "Abonnemang"],
  ["hemsida", "Min webbsida"], ["video", "Filmer"], ["anslagstavla", "Nyheter"], ["mallar", "Skapa formulär", 2], ["nyhetsbrev", "Utskick"], ["backup", "Serverjobb"], ["säkerhetskopia", "Serverjobb", 2], ["startsida", "Översikt", 2],
  ["hem", "Översikt"], ["buggar", "Ärenden"], ["felrapport", "Ärenden", 2], ["förslag", "Ärenden", 2], ["rapportera fel", "Nytt ärende"], ["ekonomi", "Översikt – Ekonomi"], ["serviceplan", "Underhållsplaner"], ["integrationer", "Kopplingar"],
  ["redovisning", "Bokföring"], ["automatisering", "Agenter"], ["sociala medier", "Inlägg", 3], ["driftronder", "Intervall", 2], ["mätinstrument", "Instrument"], ["ofakturerat", "Fakturaunderlag"], ["kontroller", "Uppgifter"],
  // Other endings than the list's own.
  ["kunderna", "Kunder"], ["kunden", "Kunder"], ["offerten", "Offerter"], ["offerterna", "Offerter"], ["fakturan", "Fakturor", 3], ["fakturorna", "Fakturor"], ["projekten", "Projekt"], ["projektet", "Projekt"], ["tiden", "Tid"],
  ["notiserna", "Notiser"], ["dokumenten", "Dokument"], ["nyheterna", "Nyheter"], ["avvikelserna", "Avvikelser"], ["instrumenten", "Instrument"], ["artiklarna", "Artiklar"], ["tavlorna", "Tavlor"], ["agenterna", "Agenter"],
  ["användarna", "Användare"], ["användaren", "Användare"], ["inställningarna", "Mina inställningar"], ["inköpen", "Inköp"], ["rapporterna", "Rapportarkiv", 3], ["maskinerna", "Underhåll", 2], ["ärendena", "Ärenden"], ["lönen", "Lön och export"],
  // Two of a page's words written as one.
  ["offertmall", "PDF-mallar"], ["fakturamall", "PDF-mallar"], ["maskinlarm", "Notiser för företaget", 3], ["kundadress", "Kunder", 2], ["besöksstatistik", "Beteendeanalys"],
  // The single settings, by their own words (lib/workflow/settings-structure.ts).
  ["tema", "Tema"], ["mörkt läge", "Tema"], ["nattläge", "Tema"], ["textstorlek", "Textstorlek"], ["större text", "Textstorlek"], ["byta lösenord", "Ditt konto"], ["tvåstegsverifiering", "Tvåstegsverifiering"], ["2fa", "Säkerhet"],
  ["passkey", "Passkeys"], ["timpris", "Timpris (kr)"], ["påslag", "Påslag på material (%)"], ["rot", "ROT-andel"], ["iban", "IBAN"], ["bjud in", "Bjud in"], ["moduler", "Moduler"], ["tysta tider", "Tysta tider"], ["larmansvar", "Larmansvar"],
  ["radera konto", "Radera mitt konto"], ["kalenderlänk", "Kalenderlänk"], ["logotyp", "Företagslogotyp för rapporter", 4], ["lagringstid", "Lagringstid"], ["anpassa menyn", "Anpassa menyn"],
];

test("felstavningar, vardagsord, ändelser och sammansättningar leder till rätt sida, över hela menyn och inställningarna", () => {
  const missed = MEANT.map(([query, title, within = 1]) => ({ query, title, within, at: place(query, title) })).filter((row) => !row.at || row.at > row.within);
  assert.deepEqual(missed.map((row) => `"${row.query}" → ${row.title}: plats ${row.at || "saknas"} (högst ${row.within}); först ${titles(row.query).slice(0, 3).join(" | ")}`), []);
});

test("ändelser och sammansättningar: samma ord i en annan form, aldrig ett annat ord", () => {
  for (const [a, b] of [["kunderna", "kund"], ["kunden", "kunder"], ["fakturor", "faktura"], ["fakturan", "fakturor"], ["besokarna", "besokare"], ["statistiken", "statistik"], ["offerterna", "offert"], ["tider", "tid"], ["lonen", "lon"],
    ["installningarna", "installningar"], ["fakturera", "fakturering"], ["bestallning", "bestallningar"], ["anvandarna", "anvandare"]]) assert.equal(sameWord(a, b), true, `${a} = ${b}`);
  for (const [a, b] of [["lager", "lagen"], ["kund", "kunskap"], ["mal", "mall"], ["tid", "tidplan"], ["projekt", "protokoll"], ["volvo", "volym"], ["bil", "bild"], ["rond", "runda"], ["andersson", "anderberg"]]) assert.equal(sameWord(a, b), false, `${a} ≠ ${b}`);
  assert.equal(baseWord("statestiken"), "statestik");
  assert.equal(baseWord("besokarna"), "besok");
  assert.equal(baseWord("tid"), "tid");
  // Only pages are read this way: a record's name is a name, found as before (here with a typing error allowed, marked as such).
  const customer = customerCandidate({ id: "c1", name: "Kunder & Co" });
  assert.equal(scoreCandidate(parseSearchQuery("kunderna"), customer, NOW)?.fuzzy, true);
  assert.equal(scoreCandidate(parseSearchQuery("kundlista"), customer, NOW), null, "no compound is read into a record's name");
});

test("exakta träffar trängs inte undan: en gissning visas bara när ingen sida har ordet som det står", () => {
  // "beställning" is one typing error from "inställning": with pages that have the word itself, none of the eighteen settings pages is guessed.
  for (const query of ["beställning", "tema", "kunder", "mallar", "offert", "schema", "inköp"]) assert.ok(hits(query, everything).every((hit) => !hit.fuzzy), `"${query}" has no guesses`);
  assert.ok(!titles("beställning").includes("Mina inställningar"));
  // A word written as it stands in a page's words counts more than any guess, in every field.
  const exact = Math.min(...hits("statistik", everything).map((hit) => hit.score));
  const guessed = Math.max(...hits("statestik", everything).map((hit) => hit.score));
  assert.ok(hits("statestik", everything).every((hit) => hit.fuzzy) && hits("statestik", everything).length > 0);
  assert.ok(guessed < 60 && exact >= 60, `a guess (${guessed}) is below a page's own word (${exact})`);
  // A record with the word comes before a page that is only guessed, when the groups are put together.
  const record = rankCandidates(parseSearchQuery("ofert"), [customerCandidate({ id: "c1", name: "Ofert Bygg AB" })], { now: NOW });
  const merged = mergeSearchResponses(rankCandidates(parseSearchQuery("ofert"), commandCandidates(everything), { now: NOW }), record);
  assert.equal(merged.groups[0]?.type, "customer");
  assert.equal(merged.groups[1]?.type, "command");
});

test("vanliga sökningar efter poster ger inga sidor som skräp: kundnamn, ordernummer, märkningar, AO och JFB", () => {
  for (const query of ["Volvo", "volvo cars", "AO-1042", "ao 1042", "2026-0153", "Lindqvist", "Björkgatan 12", "E12", "JFB", "jordfelsbrytare", "Andersson", "Svensson Bygg", "pump 3", "Torslanda", "elcentral", "kund:volvo brytare",
    "byte av brytare", "Nordic Kraft AB", "hall 4", "Karlsson", "Eriksson El", "faktura 1023", "O-0031", "isolationsmätning", "Bergström", "Besöksgruppen", "kfid", "rcd", "Måleriet", "skåp 4B", "070-123 45 67"])
    assert.deepEqual(titles(query), [], `"${query}" offers no page`);
  // AO still means work orders, as a whole word only.
  assert.deepEqual(titles("ao", member).slice(0, 2), ["Arbetsordrar", "Ny arbetsorder"]);
  assert.equal(titles("ny ao", member)[0], "Ny arbetsorder");
  assert.deepEqual(titles("kaos", member), []);
});

/** One typing error in a word: its third letter left out. */
const misspelt = (text: string) => text.split(" ").map((word) => (word.length >= 6 ? word.slice(0, 2) + word.slice(3) : word)).join(" ");

test("en sida personen inte får använda erbjuds aldrig – inte med sitt namn, ett vardagsord, en ändelse eller en felstavning", () => {
  const modulesOff = access({ admin: true, canBuildForms: true, can: () => true, modules: MODULE_KEYS.filter((key) => !["invoicing", "upkeep", "web_posts", "time"].includes(key)) });
  const noFlags = access({ admin: true, superadmin: true, canBuildForms: true, can: () => true, features: { ...FEATURES, invoices: false, issues: false, landingEditor: false, ai: false, integrations: false, credits: false, billing: false } });
  const profiles: [string, SearchAccess][] = [["a member", member], ["a member without rights", access()], ["an admin", admin], ["an admin in Local", localAdmin], ["modules off", modulesOff], ["an installation without the parts", noFlags]];
  for (const [who, profile] of profiles) {
    const offered = new Set(commandCandidates(profile).map((candidate) => candidate.id));
    const denied = [...SEARCH_COMMANDS.map((command) => ({ id: command.id, label: command.label, names: command.names ?? "" })), ...SETTING_COMMANDS.map((setting) => ({ id: setting.id, label: setting.label, names: "" }))].filter((entry) => !offered.has(entry.id));
    assert.ok(denied.length > 0, `${who} is denied something`);
    for (const entry of denied) {
      const queries = [entry.label, misspelt(entry.label), `${entry.label}na`, ...entry.names.split(" ").filter(Boolean).flatMap((name) => [name, misspelt(name), `${name}en`])];
      for (const query of queries) assert.ok(!hits(query, profile).some((hit) => hit.id === entry.id), `${who} searching "${query}" is not offered ${entry.label} (${entry.id})`);
    }
  }
  // Named, so the rule cannot hide behind the loop: a member has no company page, no product page and no settings but Mina.
  const forMember = commandCandidates(member).map((candidate) => candidate.id);
  for (const id of ["behavior_analytics", "administration", "company", "customer_companies", "customer_invoices", "credits", "setting-administration-invite", "setting-company_features-hourly-rate", "setting-company_notices-quiet-hours"]) assert.ok(!forMember.includes(id), id);
  assert.ok(forMember.includes("setting-settings-theme") && forMember.includes("settings") && forMember.includes("new_work_order"));
  // The admin has the company's pages, never Installation.
  const forAdmin = commandCandidates(admin).map((candidate) => candidate.id);
  for (const id of ["behavior_analytics", "customer_companies", "site_contacts", "server_keys"]) assert.ok(!forAdmin.includes(id), id);
  for (const id of ["administration", "customer_invoices", "issues", "setting-administration-invite", "setting-company_features-hourly-rate"]) assert.ok(forAdmin.includes(id), id);
  // Fakturor and Ärenden follow the menu's own rule, handed in by the shell: without it, no page.
  assert.ok(!commandCandidates(noFlags).some((candidate) => ["customer_invoices", "issues", "new_issue", "behavior_analytics"].includes(candidate.id)));
  assert.ok(!commandCandidates(access({ can: (subject) => subject !== "invoicing" })).some((candidate) => candidate.id === "customer_invoices"), "Fakturor needs the right to see invoices");
  assert.ok(!commandCandidates(modulesOff).some((candidate) => ["customer_invoices", "maintenance_plans", "connections_web", "setting-advanced-website", "setting-advanced-machine-sources", "time"].includes(candidate.id)), "a module that is off takes its pages and settings with it");
  // Local has no Cloud page and no Cloud setting.
  const inLocal = commandCandidates(localAdmin).map((candidate) => candidate.id);
  for (const id of ["overview_statistics", "customer_invoices", "maintenance_plans", "setting-settings-calendar-link", "setting-administration-require-two-step", "setting-company_notices-quiet-hours", "setting-company_features-hourly-rate"]) assert.ok(!inLocal.includes(id), id);
  assert.ok(inLocal.includes("setting-settings-theme"));
  // The public demo keeps the older Översikt, without tabs.
  assert.ok(!commandCandidates({ ...admin, demo: true }).some((candidate) => candidate.id === "overview_statistics" || candidate.id === "overview_economy"));
});

test("de enskilda inställningarna erbjuds bara där inställningssidan själv har delen", () => {
  // What Sök can decide itself is decided as the settings pages do (features/kfid/workspace.tsx); what it cannot (Anslutna appar,
  // Företagets platser: the page's own rule) is never offered as a setting.
  const cases: [string, SearchAccess, Parameters<typeof settingsAreas>[0]][] = [
    ["admin", admin, { admin: true, cloud: true, ai: true, integrations: true, credits: true, has: { apps: false, places: false, tips: false } }],
    ["member", member, { admin: false, cloud: true, ai: true, integrations: true, credits: true, has: { apps: false, places: false, tips: false } }],
    ["local admin", localAdmin, { admin: true, cloud: false, ai: true, integrations: true, credits: true, has: { apps: false, places: false, tips: true } }],
    ["no AI or integrations", access({ admin: true, can: () => true, features: { ...FEATURES, ai: false, integrations: false } }), { admin: true, cloud: true, ai: false, integrations: false, credits: true, has: { apps: false, places: false, tips: true } }],
    ["Underhåll and Webb och inlägg off", access({ admin: true, can: () => true, modules: MODULE_KEYS.filter((key) => key !== "upkeep" && key !== "web_posts") }), { admin: true, cloud: true, ai: true, integrations: true, credits: true, has: { apps: false, places: false, tips: false, machines: false, web: false } }],
  ];
  for (const [who, profile, options] of cases) {
    const listed = new Set(settingsAreas(options).flatMap((area) => area.parts.flatMap((part) => part.items.map((item) => `setting-${area.key}-${item.id}`))));
    const offered = commandCandidates(profile).filter((candidate) => candidate.id.startsWith("setting-"));
    assert.ok(offered.length >= 5, `${who} has settings to find`);
    for (const candidate of offered) assert.ok(listed.has(candidate.id), `${who}: ${candidate.title} (${candidate.id}) is on the settings page`);
  }
  // A setting opens its part with the setting marked, and says where it is.
  const theme = commandCandidates(member).find((candidate) => candidate.id === "setting-settings-theme")!;
  assert.equal(theme.href, "/?view=settings&section=appearance&mark=theme");
  const hit = { type: "command" as const, id: theme.id, title: theme.title, subtitle: theme.subtitle, href: theme.href };
  assert.equal(hitLine(hit, hitLook(hit), false), "Inställning · Mina inställningar › Utseende");
  assert.equal(hitLine({ ...hit, subtitle: "" }, hitLook(hit), false), "Sida · Inställningar", "a page keeps its own line");
  // No setting twice: a part's only setting, or one called as its page, is the page's hit.
  const all = commandCandidates(everything);
  assert.equal(new Set(all.map((candidate) => candidate.id)).size, all.length);
  assert.equal(titles("grupper").filter((title) => title === "Grupper").length, 1);
  assert.equal(titles("användare").filter((title) => title === "Användare").length, 1);
});

test("ingen sida saknas i Sök: varje menyknapp, varje flik i Installation och varje del av Inställningar har sin väg", () => {
  const viewOf = (href: string) => new URL(href, "http://x").searchParams.get("view") ?? "";
  const views = new Set(SEARCH_COMMANDS.map((command) => viewOf(command.href)));
  const ids = new Set(SEARCH_COMMANDS.map((command) => command.id));
  // HINTEGO ai is the chat, no page of its own (the floating button); its settings are found as HINTEGO ai under Arbetssätt.
  for (const key of MENU_HIDEABLE) if (key !== "ai") assert.ok(ids.has(key), `the menu button ${key} is a page in Sök`);
  for (const tab of productTabDefs({ landingEditor: true, pricing: true, ai: true, serverKeys: true, landingPublished: true })) for (const section of tab.sections)
    assert.ok(views.has(section.view), `Installation › ${tab.label} › ${section.label} (${section.view}) is a page in Sök`);
  // Every part of Inställningar: a page of its own, its settings, or – named here with the reason – neither.
  const NOT_OFFERED: Readonly<Record<string, string>> = {
    "settings:apps": "Anslutna appar finns bara där installationen har dem, vilket sidan själv avgör",
    "company:places": "Företagets platser visas inte i demot, vilket sidan själv avgör",
  };
  const opened = new Set(SEARCH_COMMANDS.map((command) => { const address = new URL(command.href, "http://x").searchParams; return `${address.get("view")}:${address.get("section") ?? ""}`; }));
  const older: Readonly<Record<string, string>> = { "company_features:risk": "risk_questions:", "company_features:values": "company_values:", "administration:operators": "operator_accounts:" };
  const missing: string[] = [];
  for (const area of ALL_SETTINGS_AREAS) {
    assert.ok(opened.has(`${area.key}:`), `Inställningar › ${area.label} is a page in Sök`);
    for (const part of area.parts) {
      const key = `${area.key}:${part.id}`;
      const found = opened.has(key) || opened.has(older[key] ?? "-") || SETTING_COMMANDS.some((setting) => setting.id.startsWith(`setting-${area.key}-`) && part.items.some((item) => setting.id === `setting-${area.key}-${item.id}`));
      if (!found) missing.push(key);
    }
  }
  assert.deepEqual(missing.toSorted(), Object.keys(NOT_OFFERED).toSorted(), "a part without a way in Sök is named above with its reason");
});

test("HINTEGO hittar sidor med samma lista: öppna en sida vid namn eller vardagsord, och hjälpsökningen förstår felstavningen", () => {
  assert.deepEqual(choosePage("beteendeanalysen", everything), { one: { href: "/?view=behavior_analytics", label: "Beteendeanalys" } });
  assert.deepEqual(choosePage("besökare", everything), { one: { href: "/?view=behavior_analytics", label: "Beteendeanalys" } });
  assert.deepEqual(choosePage("statistiken", admin), { one: { href: "/?view=stats&tab=statistics", label: "Översikt – Statistik" } });
  // A typing error is a guess: the person chooses among the pages that fit, nothing is opened.
  for (const query of ["statestik", "bessökare", "besökarna"]) {
    const chosen = choosePage(query, everything);
    assert.ok(chosen && "several" in chosen && chosen.several.some((page) => page.label === "Beteendeanalys"), `"${query}" gives a choice with Beteendeanalys`);
  }
  // Only what the person is offered, and nothing for a name that is no page.
  assert.equal(choosePage("beteendeanalys", admin), null);
  assert.equal(choosePage("bessökare", member), null);
  for (const query of ["Björkgatan 12", "Övre stationen", "senaste arbetsordern för Volvo", "pumpen"]) assert.equal(choosePage(query, everything), null, query);
  assert.deepEqual(choosePage("anställda", admin), { one: { href: "/?view=administration", label: "Användare" } });

  const pages = (query: string, who: SearchAccess | null) => searchHelp(query, { access: who, sources: ["page"], limit: 5 }).hits.map((hit) => hit.title);
  assert.ok(pages("var hittar jag statestik över bessökare", everything).includes("Beteendeanalys"));
  assert.ok(pages("var ser jag besöksstatistik", everything).includes("Beteendeanalys"));
  assert.ok(!pages("var hittar jag statestik över bessökare", admin).includes("Beteendeanalys"));
  assert.ok(pages("var ändrar jag anvädare", admin).includes("Användare"));
});

test("telefonen: varje inställning under Mina inställningar har en egen skärm som träffen öppnar", () => {
  const items = ALL_SETTINGS_AREAS.find((area) => area.key === "settings")!.parts.flatMap((part) => part.items.map((item) => item.id));
  assert.ok(items.length > 15);
  for (const id of items) assert.ok(parseSettingsSection(MY_MARK_STEP[id]), `${id}: a screen of its own`);
});
