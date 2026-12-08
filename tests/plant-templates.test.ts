// Ärende #13, Ny maskin (2026-12-03): "Maskin skall byggas på och anpassas efter de uppgifter som finns i programmet och stödja de
// verksamheter som systemet är tänkt att användas till, risk att det blir många så gör en förbättrad urvalfunktion och sökfunktion".
// The catalogue (lib/maintenance/plant-templates.ts): unique keys, every template in a trade, the trades the built-in rounds serve,
// no manufacturer names, no values; the picker's search, chips and Senast använda; the facts in the notes; the page and the server.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  isSingleTemplate, notesWithFacts, pickPlantTemplates, PLANT_CATEGORIES, PLANT_CATEGORY_LABELS, PLANT_FACT_MAX, PLANT_TEMPLATE_KEYS, PLANT_TEMPLATES, plantTemplate, plantTemplateNotes,
  plantTemplateRank, recentPlantTemplateKeys, rememberPlantTemplate, RECENT_TEMPLATE_LIMIT,
} from "../lib/maintenance/plant-templates";

// Makers of machines and installations in the trades the catalogue covers: none of them may appear anywhere in it.
const MAKERS = /\b(ABB|Siemens|Schneider|Eaton|Legrand|Hager|Danfoss|Grundfos|Flygt|Xylem|Wilo|KSB|Atlas Copco|Kaeser|Ingersoll|Systemair|Swegon|Flexit|IV Produkt|Fläkt ?Woods|Daikin|Carrier|Trane|Nibe|Thermia|IVT|CTC|Bosch|Vaillant|Viessmann|Kone|Otis|Schindler|TK Elevator|Thyssen|Toyota|Linde|Jungheinrich|Still|Crown|Hyster|Caterpillar|Volvo|Cummins|Kohler|Perkins|Mitsubishi|Haas|Mazak|DMG|Fanuc|KUKA|Yaskawa|Sandvik|Alfa Laval|Esab|Hörmann|Crawford|Assa|Dorma|Geze|Autronica|Consilium|Tyco|Electrolux|Miele|Wascator|Nilfisk|Kärcher|Huawei|SMA|Fronius|Easee|Zaptec|Garo|Ctek|Tesla|Vestas)\b/i;
const everything = (template: (typeof PLANT_TEMPLATES)[number]) => [template.name, template.description, ...template.synonyms, ...template.facts, ...template.parts, ...template.roundPoints].join(" | ");

test("the catalogue: unique keys and names, a trade each, plants and single objects in every trade", () => {
  assert.ok(PLANT_TEMPLATES.length >= 50, `${PLANT_TEMPLATES.length} templates`);
  assert.equal(new Set(PLANT_TEMPLATE_KEYS).size, PLANT_TEMPLATES.length, "unique keys");
  assert.equal(new Set(PLANT_TEMPLATES.map((template) => template.name.toLocaleLowerCase("sv"))).size, PLANT_TEMPLATES.length, "unique names");
  for (const template of PLANT_TEMPLATES) {
    assert.match(template.key, /^[a-z_]+$/, template.key);
    assert.ok(template.key.length <= 60, "fits the route's template field");
    assert.ok((PLANT_CATEGORIES as readonly string[]).includes(template.category), `${template.name}: a known trade`);
    assert.ok(template.name.length <= 80, `${template.name}: fits Typ`);
    assert.ok(template.description.endsWith("."), `${template.name}: the description is a sentence`);
    assert.ok(template.roundPoints.length >= 3, `${template.name}: round points`);
    assert.ok(template.facts.length >= 1, `${template.name}: facts to note`);
    assert.equal(new Set(template.facts).size, template.facts.length, `${template.name}: each fact once`);
    assert.equal(new Set(template.parts).size, template.parts.length, `${template.name}: each part once`);
    assert.ok(template.parts.every((part) => part.length <= 120), `${template.name}: the parts fit a name`);
  }
  for (const category of PLANT_CATEGORIES) {
    const of = PLANT_TEMPLATES.filter((template) => template.category === category);
    assert.ok(of.length >= 3, `${PLANT_CATEGORY_LABELS[category]}: ${of.length}`);
  }
  assert.ok(PLANT_TEMPLATES.filter(isSingleTemplate).length >= 15, "many single objects");
  assert.ok(PLANT_TEMPLATES.filter((template) => !isSingleTemplate(template)).length >= 25, "many plants with parts");
});

test("the catalogue serves the trades of the built-in rounds and the objects the issue names", () => {
  const expect = {
    pump_station: "vatten", reserve_power: "kraft", power_station: "kraft", forklift: "lyft", elevator: "lyft", ventilation_unit: "ventilation", pressure_vessel: "varme", steam_boiler: "varme",
    fire_alarm: "brand", sprinkler: "brand", switchboard: "el", switchgear: "el", boiler_room: "varme", chiller: "ventilation", compressor: "industri", compressed_air: "industri",
    pump: "vatten", fan: "ventilation", door: "fastighet", charger: "el",
  } as const;
  for (const [key, category] of Object.entries(expect)) assert.equal(plantTemplate(key)?.category, category, key);
  assert.deepEqual(plantTemplate("ventilation_unit")?.parts.filter((part) => /fläkt|filter|värmeväxlare/i.test(part)), ["Tilluftsfläkt", "Frånluftsfläkt", "Tilluftsfilter", "Frånluftsfilter", "Värmeväxlare"]);
  assert.ok(plantTemplate("pump_station")?.parts.includes("Nivågivare"));
  for (const key of ["forklift", "compressor", "pump", "fan", "door", "charger", "fire_alarm"]) assert.ok(isSingleTemplate(plantTemplate(key)!), `${key}: a single object`);
  // The facts are generic labels the rounds and controls ask about.
  const facts = new Set(PLANT_TEMPLATES.flatMap((template) => template.facts));
  for (const fact of ["Serienummer", "Tillverkningsår", "Tillverkare och modell", "Effekt (kW)"]) assert.ok(facts.has(fact), fact);
});

test("in our own words: no manufacturer names, no values and no intervals", () => {
  for (const template of PLANT_TEMPLATES) {
    const all = everything(template);
    assert.doesNotMatch(all, MAKERS, `${template.name}: no maker`);
    // A unit in a fact's label says what to write; a number anywhere would be a value of ours.
    assert.doesNotMatch(all, /\d/, `${template.name}: no numbers`);
    assert.doesNotMatch([template.description, ...template.parts, ...template.roundPoints].join(" "), /\b(dagligen|veckovis|månadsvis|årligen|varje (dag|vecka|månad|år)|minst|högst|max|min)\b/i, `${template.name}: no intervals or limits`);
    assert.ok(plantTemplateNotes(template).length <= 2000, `${template.name}: fits the notes`);
  }
});

test("the search: name first, then other words, the trade and the parts; case and accents ignored; every word must match", () => {
  const names = (q: string) => pickPlantTemplates(PLANT_TEMPLATES, { q, category: "all", recent: [] }).rest.map((template) => template.name);
  assert.equal(names("fläkt")[0], "Fläkt", "the name from its start first");
  assert.ok(names("fläkt").includes("Ventilationsaggregat"), "a part matches too");
  assert.ok(names("fläkt").indexOf("Fläkt") < names("fläkt").indexOf("Ventilationsaggregat"));
  assert.equal(names("gaffeltruck")[0], "Truck", "another word for it");
  assert.equal(names("ANG")[0], "Ångpanna", "case and accents ignored");
  assert.ok(names("varme").includes("Värmecentral"));
  assert.ok(names("brand").includes("Brandsläckare") && names("brand").includes("Nödbelysning"), "the trade's name");
  assert.deepEqual(names("pump vatten").slice(0, 2), ["Pumpstation", "Pump"], "both words; another word for it beats the trade");
  assert.deepEqual(names("xyzzy"), []);
  assert.equal(plantTemplateRank(plantTemplate("forklift")!, ""), 0);
  assert.equal(plantTemplateRank(plantTemplate("forklift")!, "truck"), 0);
  assert.equal(plantTemplateRank(plantTemplate("forklift")!, "palldragare"), 2);
  assert.equal(plantTemplateRank(plantTemplate("forklift")!, "palldragare ventil"), null, "every word must be found");
});

test("the chips: counts per trade follow the search, the chosen trade narrows the list, the trades' order without a search", () => {
  const all = pickPlantTemplates(PLANT_TEMPLATES, { q: "", category: "all", recent: [] });
  assert.equal(all.counts.all, PLANT_TEMPLATES.length);
  assert.equal(PLANT_CATEGORIES.reduce((sum, category) => sum + all.counts[category], 0), all.counts.all, "each template in one trade");
  const order = all.rest.map((template) => PLANT_CATEGORIES.indexOf(template.category));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "grouped by trade in the chip row's order");
  const el = pickPlantTemplates(PLANT_TEMPLATES, { q: "", category: "el", recent: [] });
  assert.ok(el.rest.length > 0 && el.rest.every((template) => template.category === "el"));
  assert.equal(el.counts.all, PLANT_TEMPLATES.length, "the chip does not change the counts");
  const searched = pickPlantTemplates(PLANT_TEMPLATES, { q: "pump", category: "brand", recent: [] });
  assert.equal(searched.counts.all, PLANT_TEMPLATES.filter((template) => plantTemplateRank(template, "pump") !== null).length);
  assert.ok(searched.rest.every((template) => template.category === "brand"));
});

test("Senast använda: first, in their order, filtered like the rest; this device first, then what the company's machines are", () => {
  const pick = pickPlantTemplates(PLANT_TEMPLATES, { q: "", category: "all", recent: ["forklift", "pump_station"] });
  assert.deepEqual(pick.recent.map((template) => template.key), ["forklift", "pump_station"]);
  assert.ok(!pick.rest.some((template) => template.key === "forklift" || template.key === "pump_station"), "not twice");
  assert.equal(pick.recent.length + pick.rest.length, PLANT_TEMPLATES.length);
  assert.deepEqual(pickPlantTemplates(PLANT_TEMPLATES, { q: "", category: "vatten", recent: ["forklift", "pump_station"] }).recent.map((template) => template.key), ["pump_station"]);
  assert.deepEqual(pickPlantTemplates(PLANT_TEMPLATES, { q: "hiss", category: "all", recent: ["forklift"] }).recent, []);

  assert.deepEqual(recentPlantTemplateKeys(["fan", "nope", 3, "fan"], ["Truck", "truck ", "Pumpstation", "Press", "", "Egen typ"]), ["fan", "forklift", "pump_station", "press"]);
  assert.deepEqual(recentPlantTemplateKeys("broken", []), [], "a broken store gives nothing");
  assert.deepEqual(recentPlantTemplateKeys(null, ["Hiss", "Truck", "Truck"]), ["forklift", "elevator"], "the most used first");
  assert.equal(recentPlantTemplateKeys(PLANT_TEMPLATE_KEYS, []).length, RECENT_TEMPLATE_LIMIT);
  assert.deepEqual(rememberPlantTemplate(["fan", "pump", 7], "pump"), ["pump", "fan"]);
  assert.deepEqual(rememberPlantTemplate(undefined, "fan"), ["fan"]);
  assert.equal(rememberPlantTemplate(PLANT_TEMPLATE_KEYS, "fan").length, 8);
});

test("the facts land first in the notes, only those written, cut to a sensible length", () => {
  const truck = plantTemplate("forklift")!;
  const notes = plantTemplateNotes(truck);
  assert.equal(notesWithFacts(truck, {}, notes), notes, "nothing written: the notes as they are");
  assert.equal(notesWithFacts(null, { Serienummer: "A1" }, "x"), "x");
  const made = notesWithFacts(truck, { Serienummer: "  SN 1234 ", Tillverkningsår: "2019", Okänd: "x", Drivning: "" }, notes);
  assert.ok(made.startsWith("Uppgifter:\nSerienummer: SN 1234\nTillverkningsår: 2019\n\nFörslag på rondpunkter:"), made);
  assert.ok(!made.includes("Okänd") && !made.includes("Drivning"));
  assert.equal(notesWithFacts(truck, { Serienummer: "A" }, "  "), "Uppgifter:\nSerienummer: A");
  assert.equal(notesWithFacts(truck, { Serienummer: "x".repeat(500) }, "").length, "Uppgifter:\nSerienummer: ".length + PLANT_FACT_MAX);
  const longest = [...PLANT_TEMPLATES].sort((a, b) => b.facts.length - a.facts.length)[0];
  const full = notesWithFacts(longest, Object.fromEntries(longest.facts.map((fact) => [fact, "x".repeat(PLANT_FACT_MAX)])), plantTemplateNotes(longest));
  assert.ok(full.length <= 2000, `${longest.name}: every fact written still fits the notes (${full.length})`);
});

test("Ny maskin: the shared search, chips and choice cards, Ensamt objekt, the place chosen in the tree, and the server's same fields", () => {
  const picker = readFileSync("features/maintenance/plant-template-picker.tsx", "utf8");
  // The search and the chips through the lists' own top (ListFilterBar, 2026-12-08), not as loose parts.
  for (const part of ["<ListFilterBar", "chips={{", "search={{", "ChoiceCard", "role=\"radiogroup\"", "Ensamt objekt", "Senast använda", "event.key === \"Enter\"", "event.key === \"Escape\""]) assert.ok(picker.includes(part), part);
  assert.match(picker, /try \{ return JSON\.parse\(window\.localStorage/, "the store is read in a try");
  const page = readFileSync("features/maintenance/maintenance-page.tsx", "utf8");
  assert.match(page, /<PlantTemplatePicker value=\{templateKey\} onChange=\{chooseTemplate\} recent=\{recent\} \/>/);
  assert.match(page, /placeId: current\?\.placeId \?\? place\?\.id \?\? ""/, "a new machine starts on the place chosen in the tree");
  assert.match(page, /<PartForm mode=\{form === "new" \? "machine" : form\} detail=\{part\} place=\{realPlace\}/);
  assert.match(page, /const short = mode === "machine" && templateKey === SINGLE_OBJECT && !more/);
  assert.match(page, /notesWithFacts\(template, facts, draft\.notes\)/);
  assert.doesNotMatch(page, /PLANT_TEMPLATES\.map/, "no long drop-down of templates any more");
  const server = readFileSync("lib/maintenance/server.ts", "utf8");
  const from = server.slice(server.indexOf("export async function createPartFromTemplate"), server.indexOf("export async function updatePart"));
  assert.match(from, /nextPosition\(/, "the map pin as Ny maskin");
  assert.match(from, /runHours: hours/, "the run hours as Ny maskin");
  assert.match(from, /const hours = input\.runHours \?\? null;/, "ärende #19: the run hours written in Ny maskin are what is saved");
  // ärende #19: the form sends the Drifttimmar written on a new machine (nothing to compare with, so any value is a change), also from a template.
  assert.match(page, /const hoursEdited = draft\.runHours\.trim\(\) !== \(current\?\.runHours === null \|\| current\?\.runHours === undefined \? "" : String\(current\.runHours\)\);/);
  assert.match(page, /\.\.\.\(hoursEdited \? \{ runHours \} : \{\}\)/);
  assert.match(page, /action: "create_from_template", template: template\.key, part: body/);
  assert.match(from, /recordChange\(tx, \{[^}]*action: "CREATED"/, "the change history as Ny maskin");
  assert.match(from, /for \(const \[position, name\] of template\.parts\.entries\(\)\)/, "a single object simply has no parts");
});
