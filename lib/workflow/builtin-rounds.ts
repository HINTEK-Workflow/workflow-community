import { formDocumentSchema, type FormDocument } from "./form-document";
import { formMetaSchema } from "./form-publish";
import type { BuiltinForm } from "./builtin-forms";
import { BUILTIN_ROUND_USAGE, type UsageMode } from "./form-schedule";

/**
 * New Workflow controls (2026-09-28, phase 4): Skyddsrond for systematic work environment management, and the rounds
 * module's templates – daily supervision of a hydropower station, a standby generator's test run and a pumping
 * station's supervision. All are ordinary forms drawn by the shared engine: checkpoints judged OK / Ej OK / Ej aktuellt
 * with a camera, deviations registered as rows that can become work orders, numbers with units followed as trends
 * against configurable limits per facility (and unit), and rounds scheduled under Driftronder.
 *
 * No limit values are set here: they depend on the facility, its permit and the manufacturer, and are set per
 * facility under Gränsvärden.
 *
 * Slimmed (2026-10-02: "det är väldigt mycket att kontrollera – ta med det mest relevanta, kunden bygger själv
 * på"): each round holds the points that are looked at every time; a company adds its facility's own points in Skapa
 * formulär. The texts name no standards or sources.
 */
type Extra = Record<string, unknown>;
type Limit = { key: string; label: string; unit: string; source: string };

/** Builds one form: ids from a prefix, limits collected from the measurements that use them. */
function builder(prefix: string) {
  let counter = 0;
  const id = (kind: string) => `${prefix}-${kind}${++counter}`;
  const limits: Limit[] = [];
  const api = {
    limits,
    field: (key: string, label: string, input: string, extra: Extra = {}) => ({ id: id("f"), type: "field", key, label, input, width: input === "textarea" ? "full" : "third", ...extra }),
    /** A measured value with its unit, followed as a trend and judged against a limit whose value comes from `source`. */
    measure: (key: string, label: string, unit: string, source: string, extra: Extra = {}) => {
      limits.push({ key, label, unit, source });
      return { id: id("m"), type: "field", key, label, input: "number", unit, limitKey: key, trend: true, width: "quarter", ...extra };
    },
    count: (key: string, label: string, unit: string, extra: Extra = {}) => ({ id: id("m"), type: "field", key, label, input: "number", unit, trend: true, width: "quarter", ...extra }),
    checks: (key: string, label: string, items: string[], extra: Extra = {}) => ({ id: id("l"), type: "checklist", key, label, mode: "assessment", required: false, photos: true, deviationTable: "avvikelser", items: items.map((text, index) => ({ id: `${key}-${index + 1}`, text })), ...extra }),
    note: (title: string, text: string, style = "notice") => ({ id: id("n"), type: "note", title, text, style }),
    text: (value: string) => ({ id: id("x"), type: "text", text: value }),
    computed: (key: string, label: string, formula: string, extra: Extra = {}) => ({ id: id("r"), type: "computed", key, label, formula, width: "quarter", ...extra }),
    section: (title: string, blocks: unknown[], extra: Extra = {}) => ({ id: id("a"), type: "section", title, blocks, ...extra }),
    signature: (key: string, label: string, extra: Extra = {}) => ({ id: id("s"), type: "signature", key, label, required: true, width: "half", ...extra }),
    /** Deviations found during the round: one card each, with picture, action, responsible and date, and "Skapa arbetsorder". */
    deviations: (label: string, severities: string[], serious: string[], extra: Extra = {}) => ({
      id: id("t"), type: "table", key: "avvikelser", label, layout: "cards", itemLabel: "Avvikelse", itemLabelPlural: "avvikelser", rowMode: "free", startEmpty: true, workOrders: true,
      emptyTitle: "Inga avvikelser registrerade", emptyAction: "Lägg till avvikelse", emptyIcon: "shield-alert",
      help: "En punkt som bedöms Ej OK registreras här med Registrera brist. Lägg till andra avvikelser direkt.", columns: [
        { id: id("c"), key: "punkt", label: "Kontrollpunkt / plats", input: "text", required: true, cardWidth: "half" },
        { id: id("c"), key: "beskrivning", label: "Beskrivning", input: "textarea", required: true, cardWidth: "half" },
        { id: id("c"), key: "allvarlighet", label: "Allvarlighet", input: "choice", options: severities, deviationOptions: serious, required: true, cardWidth: "quarter" },
        { id: id("c"), key: "direkt", label: "Åtgärdad direkt", input: "check", cardWidth: "quarter" },
        { id: id("c"), key: "atgard", label: "Föreslagen åtgärd", input: "textarea", cardWidth: "half" },
        { id: id("c"), key: "ansvarig", label: "Ansvarig", input: "text", group: "Uppföljning", cardWidth: "quarter" },
        { id: id("c"), key: "klart", label: "Klart senast", input: "date", group: "Uppföljning", cardWidth: "quarter" },
        { id: id("c"), key: "atgardad", label: "Åtgärdad den", input: "date", group: "Uppföljning", cardWidth: "quarter" },
        { id: id("c"), key: "kontrollerad", label: "Kontrollerad av", input: "text", group: "Uppföljning", cardWidth: "quarter" },
        { id: id("c"), key: "bild", label: "Bild", input: "images" },
      ], ...extra }),
  };
  return api;
}
const build = (blocks: unknown[], limits: Limit[], extra: Extra = {}): FormDocument => formDocumentSchema.parse({ schema: 2, blocks, limits, ...extra });
const when = (key: string, value = "YES") => ({ showIf: { key, op: "eq", value } });
/**
 * The drift rounds' quick answers (2026-11-30: a daily check must not be slower than ticking boxes in Excel): "Allt i
 * ordning" on the routine checklists, and Förra svaret on what describes the object and rarely changes. Not on Skyddsrond.
 */
const ALL_OK = { allOk: true };
const PREVIOUS = { prefill: "previous" };
/**
 * The object the round checks – the truck, the generator, the vessel, the lift (ärende #15, 2026-12-03): from the machine
 * in Underhåll when the round is done at one ("Truck 2 (T2)"), else from the place as before. It can always be changed.
 */
const MACHINE = { required: true, prefill: "machine" };
const PLANT = "Sätts per anläggning";
const MAKER = "Tillverkarens anvisning";

// ---------------------------------------------------------------------------------------------------------------
// Skyddsrond
// ---------------------------------------------------------------------------------------------------------------
const safetyRound = (() => {
  const b = builder("sr");
  // Each area is a moment that can be switched off, so the round fits the workplace.
  const area = (title: string, key: string, items: string[]) => b.section(title, [b.checks(key, title, items)], { optional: true, defaultOn: true });
  return build([
    b.section("Skyddsrond", [
      b.field("plats", "Arbetsplats / avdelning", "text", { required: true, prefill: "facility" }),
      b.field("datum", "Datum", "date", { required: true, prefill: "today" }),
      b.field("chef", "Arbetsgivarens representant", "text", { required: true }),
      b.field("skyddsombud", "Skyddsombud", "text"),
      b.field("foregaende", "Åtgärder från föregående skyddsrond genomförda", "yesno", { deviationOn: "NO", width: "two_thirds" }),
    ], { newPage: false }),
    area("Ordning och utrymning", "ordning", [
      "Golv, gångytor och transportvägar är fria och utan snubbelrisk", "Material förvaras stabilt",
      "Utrymningsvägar är fria, markerade och öppningsbara", "Brandsläckare är kontrollerade och åtkomliga", "Nödbelysning fungerar",
    ]),
    area("Elsäkerhet", "el", [
      "Elcentraler är stängda, märkta och har fritt utrymme framför", "Kablar, skarvsladdar och uttag är hela",
      "Handhållna elverktyg är hela", "Jordfelsbrytare provas med testknapp",
    ]),
    area("Maskiner och arbetsutrustning", "maskin", [
      "Skydd är hela och inte förbikopplade", "Nödstopp fungerar och är åtkomligt",
      "Utrustningen underhålls och bruksanvisning finns", "Besiktningspliktig utrustning har giltig besiktning",
    ]),
    area("Skyddsutrustning och arbete på höjd", "ppe", [
      "Rätt skyddsutrustning finns, är hel och används", "Stegar och ställningar är hela och används rätt",
      "Öppningar och kanter är skyddade", "Fallskydd används vid arbete på höjd",
    ]),
    area("Kemikalier och första hjälpen", "kemi", [
      "Kemikalier är märkta och rätt förvarade", "Säkerhetsdatablad finns", "Första hjälpen-utrustning är komplett och skyltad", "Ögondusch finns där den behövs",
    ]),
    area("Rutiner och arbetsmiljö", "sam", [
      "Tillbud och olyckor rapporteras och följs upp", "Nyanställda och inhyrda får introduktion",
      "Behörigheter och utbildningsbevis är aktuella", "Arbetsbelastningen är rimlig och ensamarbete är riskbedömt",
    ]),
    b.section("Brister och åtgärder", [
      b.deviations("Brister", ["Låg", "Medel", "Hög"], ["Medel", "Hög"]),
      b.computed("antal", "Antal brister", "ANTAL(avvikelser.punkt)"),
      b.computed("hoga", "Brister med hög risk", "ANTAL.OM(avvikelser.allvarlighet; \"Hög\")"),
    ]),
    b.section("Sammanfattning och signering", [
      { id: "sr-summary", type: "summary", label: "Sammanfattning / avvikelser" },
      b.signature("chef_sign", "Signatur arbetsgivare", { role: "approver", statement: "Skyddsronden är genomförd och bristerna förs in i handlingsplanen" }),
      b.signature("skyddsombud_sign", "Signatur skyddsombud", { role: "reviewer", required: false, distinctFrom: "chef_sign" }),
    ]),
  ], b.limits, { moments: { label: "Områden", requireOne: true, placement: "top" }, report: { title: "Skyddsrond", code: "", taskFacts: true } });
})();

// ---------------------------------------------------------------------------------------------------------------
// Tillsyn – vattenkraftstation (generell mall)
// ---------------------------------------------------------------------------------------------------------------
const hydropower = (() => {
  const b = builder("vk");
  return build([
    b.section("Rond", [
      b.field("tid", "Datum och tid för ronden", "datetime", { required: true }),
      b.field("station", "Station / anläggning", "text", { required: true, prefill: "facility" }),
      b.field("aggregat", "Aggregat", "choice", { options: ["G1", "G2", "G3", "G4", "Hela stationen"], defaultValue: "G1", help: "Gränsvärden kan sättas per aggregat." }),
      b.field("kontrollant", "Kontrollant", "text", { prefill: "user" }),
    ]),
    b.section("Drift", [
      b.field("driftlage", "Driftläge", "choice", { options: ["Drift", "Stopp", "Reserv", "Avställt"], required: true }),
      b.measure("effekt", "Aktuell effekt", "kW", PLANT),
      b.field("larm", "Aktiva larm i styrsystemet", "yesno", { deviationOn: "YES" }),
      b.field("larm_text", "Vilka larm", "text", { width: "two_thirds", ...when("larm") }),
    ]),
    b.section("Vattennivåer och flöden", [
      b.measure("ovy", "Övre vattennivå", "m", PLANT, { width: "third" }),
      b.measure("nvy", "Nedre vattennivå", "m", PLANT, { width: "third" }),
      b.computed("fallhojd", "Fallhöjd", "ovy - nvy", { unit: "m", trend: true, width: "third" }),
      b.measure("minimitappning", "Minimitappning", "m³/s", PLANT),
      b.checks("niva", "Nivå och flöde", ["Övre nivå inom dämnings- och sänkningsgräns", "Minimitappningen är uppfylld"], ALL_OK),
    ]),
    b.section("Damm, luckor och intag", [
      b.measure("gallerdiff", "Nivådifferens över intagsgaller", "cm", PLANT),
      b.checks("damm", "Damm, luckor och intag", [
        "Dammen utan sättningar, sprickor eller nytt läckage", "Luckor i rätt läge, fria från is och drivgods",
        "Intagsgaller rent och gallerrensaren fungerar", "Fiskvägen är fri och har normalt flöde",
      ], ALL_OK),
    ]),
    b.section("Turbin och generator", [
      b.measure("reglerolja_tryck", "Reglerolja, tryck", "bar", MAKER),
      b.measure("barlager", "Lagertemperatur (högsta)", "°C", MAKER),
      b.measure("vibration", "Vibration vid lager", "mm/s", MAKER),
      b.measure("statorlindning", "Statorlindning, temperatur", "°C", MAKER),
      b.checks("turbin", "Turbin och generator", ["Inget onormalt ljud, lukt eller vibration", "Inget läckage av olja eller vatten", "Oljenivåer normala"], ALL_OK),
    ]),
    b.section("Station och säkerhet", [
      b.checks("sakerhet", "Station och säkerhet", [
        "Dränagegrop och länspumpar fungerar", "Batteri och hjälpkraft utan larm", "Ingen oljefilm på vattnet",
        "Livräddningsutrustning och avspärrningar på plats", "Skalskydd, grindar och lås intakta",
      ], ALL_OK),
    ]),
    b.section("Avvikelser och avslut", [
      b.deviations("Avvikelser", ["Observera", "Planeras", "Akut"], ["Planeras", "Akut"]),
      { id: "vk-summary", type: "summary", label: "Sammanfattning / avvikelser" },
      b.signature("kontrollant_sign", "Ronden utförd av", { role: "performer" }),
    ]),
  ], b.limits, { limitObjectKey: "aggregat", report: { title: "Tillsyn", code: "Vattenkraftstation", taskFacts: true } });
})();

// ---------------------------------------------------------------------------------------------------------------
// Tillsyn och provkörning – reservkraftaggregat
// ---------------------------------------------------------------------------------------------------------------
const standby = (() => {
  const b = builder("rk");
  return build([
    b.section("Aggregat och prov", [
      b.field("datum", "Datum", "date", { required: true, prefill: "today" }),
      b.field("aggregat", "Aggregat", "text", MACHINE),
      b.field("provtyp", "Typ av prov", "choice", { options: ["Tillsyn (utan last)", "Provkörning med last"], required: true }),
      b.field("kontrollant", "Utfört av", "text", { prefill: "user" }),
    ]),
    b.section("Tillsyn", [
      b.measure("bransle", "Bränslenivå", "%", PLANT),
      b.measure("laddspanning", "Laddspänning startbatteri", "V", MAKER),
      b.checks("motor", "Aggregat", [
        "Inget läckage av olja, bränsle eller kylvätska", "Motorolja och kylvätska på rätt nivå", "Batterier hela, poler rena och åtdragna",
        "Inga aktiva larm", "Driftväljaren står i AUTO",
      ], ALL_OK),
    ]),
    b.section("Provkörning med last", [
      b.measure("starttid", "Tid från start till last", "s", PLANT),
      b.measure("last", "Last", "kW", PLANT),
      b.measure("spanning", "Spänning mellan faser", "V", MAKER),
      b.measure("frekvens", "Frekvens", "Hz", MAKER),
      b.count("provtid", "Provets längd", "h"),
      b.count("timmar", "Drifttimräknare efter prov", "h"),
      b.checks("drift", "Under drift", ["Inga avvikande ljud, vibrationer eller rök"], ALL_OK),
    ], { showIf: { key: "provtyp", op: "neq", value: "Tillsyn (utan last)" } }),
    b.section("Avvikelser och signering", [
      b.deviations("Avvikelser", ["Observera", "Åtgärdas", "Akut"], ["Åtgärdas", "Akut"]),
      { id: "rk-summary", type: "summary", label: "Sammanfattning / avvikelser" },
      b.signature("sign", "Utfört av", { role: "performer" }),
    ]),
  ], b.limits, { report: { title: "Reservkraft – tillsyn och provkörning", code: "", taskFacts: true } });
})();

// ---------------------------------------------------------------------------------------------------------------
// Tillsyn – pumpstation
// ---------------------------------------------------------------------------------------------------------------
const pumpStation = (() => {
  const b = builder("ps");
  return build([
    b.section("Pumpstation", [
      b.field("datum", "Datum", "date", { required: true, prefill: "today" }),
      b.field("station", "Pumpstation", "text", { required: true, prefill: "facility" }),
      b.field("pump", "Pump", "choice", { options: ["P1", "P2", "P3", "Hela stationen"], defaultValue: "P1", help: "Gränsvärden kan sättas per pump." }),
      b.field("kontrollant", "Utfört av", "text", { prefill: "user" }),
    ]),
    b.section("Pump", [
      b.count("drifttimmar", "Drifttimräknare", "h"),
      b.measure("strom", "Driftström", "A", MAKER),
      b.checks("pumpkontroll", "Pump", ["Omkopplare i Auto och pumpväxlingen fungerar", "Inga larm från motorskydd eller läckagesensor", "Inget onormalt ljud eller vibration"], ALL_OK),
    ]),
    b.section("Nivåer och larm", [
      b.measure("niva", "Nivå i pumpsumpen", "m", PLANT),
      b.field("bradd", "Bräddning sedan förra tillsynen", "yesno", { deviationOn: "YES", width: "half" }),
      b.checks("nivaer", "Styrning och larm", ["Nivågivare och nivåvippa fungerar", "Larmöverföringen är provad", "Sumpen fri från fett och skräp", "Backventiler och avstängningsventiler täta"], ALL_OK),
    ]),
    b.section("Säkerhet och el", [
      b.field("nedstigning", "Nedstigning i sump eller ventilkammare", "yesno", { allowNotApplicable: false }),
      b.field("gasmatning", "Luftmätning gjord före nedstigning", "yesno", { required: true, deviationOn: "NO", ...when("nedstigning") }),
      b.field("vakt", "En person står vakt ovanför och räddningsutrustning finns på plats", "yesno", { required: true, deviationOn: "NO", ...when("nedstigning") }),
      b.checks("tilltrade", "Säkerhet och el", ["Lock, luckor och stege hela, stationen låst", "Elskåp rent och torrt, jordfelsbrytare provad"], ALL_OK),
    ]),
    b.section("Avvikelser och signering", [
      b.deviations("Avvikelser", ["Observera", "Åtgärdas", "Akut"], ["Åtgärdas", "Akut"]),
      { id: "ps-summary", type: "summary", label: "Sammanfattning / avvikelser" },
      b.signature("sign", "Utfört av", { role: "performer" }),
    ]),
  ], b.limits, { limitObjectKey: "pump", report: { title: "Tillsyn pumpstation", code: "", taskFacts: true } });
})();

// ---------------------------------------------------------------------------------------------------------------
// Daglig tillsyn – truck (2026-11-29: a customer's daily truck check, a QR label on each truck)
// ---------------------------------------------------------------------------------------------------------------
/**
 * The driver's check before the truck is used for the day: the documented check with an assessment of what has to be
 * done (Trucken är säker Nej is a deviation). The driver's written permit is no daily question any more (
 * 2026-11-30): it is a line on the driver's competence card ("Tillstånd att köra truck", with its expiry date and the
 * reminder thirty days before). Answering is quick: "Allt i ordning" on each checklist, the drive and the date of the
 * last inspection from the previous protocol, and the signer's name is the driver's own. The rest are general points in our own words; the company
 * adds or removes points from the truck's manual and its own risk assessment in Skapa formulär (2026-11-29: "viktigt är att
 * det går ändra och anpassa fall till fall"). The power choice shows only the points for that kind of truck.
 */
const truckDaily = (() => {
  const b = builder("tr");
  const POWER = ["El/batteri", "Gasol", "Diesel/bensin"];
  const power = (value: string) => ({ showIf: { key: "drivning", op: "eq", value } });
  return build([
    b.section("Truck och förare", [
      b.field("datum", "Datum", "date", { required: true, prefill: "today" }),
      b.field("truck", "Truck", "text", MACHINE),
      b.field("drivning", "Drivning", "choice", { options: POWER, defaultValue: "El/batteri", required: true, ...PREVIOUS }),
      b.field("forare", "Förare", "text", { required: true, prefill: "user" }),
      b.count("drifttimmar", "Drifttimräknare", "h"),
      b.field("senaste_kontroll", "Senaste återkommande kontroll", "date", { help: "Datumet på kontrollmärkningen eller i underhållsjournalen.", ...PREVIOUS }),
      b.note("Anpassa till er truck", "Kontrollpunkterna är allmänna. Lägg till eller ta bort punkter i Skapa formulär så att de stämmer med truckens bruksanvisning och er riskbedömning. Förarens tillstånd att köra truck förs in på kompetenskortet, med datum för när det går ut.", "folded"),
    ], { newPage: false }),
    b.section("Runt trucken", [
      b.checks("runt", "Runt trucken", [
        "Inga synliga skador på chassi, skydd och förarskydd", "Inget läckage under trucken", "Hjul och däck är hela",
        "Gafflar och gaffelbord är raka och utan sprickor", "Mast, kedjor och slangar utan synliga skador", "Märkning och lastdiagram går att läsa",
      ], ALL_OK),
    ]),
    b.section("Förarplats och funktion", [
      b.checks("funktion", "Förarplats och funktion", [
        "Säte och bälte eller annat förarskydd fungerar", "Färdbroms och parkeringsbroms fungerar", "Styrningen fungerar",
        "Signalhorn, lampor och varningsljus fungerar", "Lyft, sänk och lutning går jämnt", "Speglar och eventuell kamera är hela och rena",
        "Nödstopp fungerar",
      ], ALL_OK),
    ]),
    b.section("Batteri och laddning", [
      b.count("laddniva", "Laddnivå", "%"),
      b.checks("batteri", "Batteri och laddning", ["Batteri, kablar och kontakter är hela", "Batterilocket är stängt", "Laddaren och laddplatsen är i ordning"], ALL_OK),
    ], power("El/batteri")),
    b.section("Gasol", [
      b.count("gasolniva", "Gasolnivå", "%"),
      b.checks("gasol", "Gasol", ["Flaskan sitter fast och är rätt ansluten", "Slangar och kopplingar är hela, ingen gaslukt"], ALL_OK),
    ], power("Gasol")),
    b.section("Bränsle och motor", [
      b.count("bransleniva", "Bränslenivå", "%"),
      b.checks("motor", "Bränsle och motor", ["Olja och kylvätska på rätt nivå", "Inga onormala avgaser eller ljud"], ALL_OK),
    ], power("Diesel/bensin")),
    b.section("Bedömning", [
      b.field("saker", "Trucken är säker att använda", "yesno", { required: true, deviationOn: "NO", allowNotApplicable: false, width: "two_thirds" }),
      // Shown only when the truck is judged unsafe.
      { ...b.note("Ställ av trucken", "Använd inte trucken. Ta ur nyckeln, märk trucken som avställd och säg till den ansvariga. Registrera bristen nedan och skapa en arbetsorder.", "notice"), ...when("saker", "NO") },
    ]),
    b.section("Avvikelser och signering", [
      b.deviations("Brister", ["Observera", "Åtgärdas", "Akut"], ["Åtgärdas", "Akut"]),
      { id: "tr-summary", type: "summary", label: "Sammanfattning / avvikelser" },
      b.signature("sign", "Tillsynen utförd av", { role: "performer" }),
    ]),
  ], b.limits, { report: { title: "Daglig tillsyn – truck", code: "", taskFacts: true } });
})();

/**
 * Vid användning (release B, 2026-12-07): Daglig tillsyn – truck is the driver's check before the truck is used for the
 * day, so Ny driftrond suggests "Vid användning › En gång per användningsdag" when it is chosen (the suggestion lives with the
 * rule engine, lib/workflow/form-schedule.ts BUILTIN_ROUND_USAGE, so the page does not load every built-in form).
 */
export const TRUCK_DAILY_FORM_ID = "hintek-truck-daglig";
export const truckDailyUsage: UsageMode = BUILTIN_ROUND_USAGE[TRUCK_DAILY_FORM_ID]!;

// ---------------------------------------------------------------------------------------------------------------
// Fem mallar för återkommande tillsyn och kontroll (2026-11-30, utredningens punkt 4, 5, 7, 8 och 9)
// ---------------------------------------------------------------------------------------------------------------
/**
 * Each template is a round a company does again and again on the same object, in our own words (copyright precaution):
 * no text, table or picture from a regulation, a standard, a manual or a publisher, and no limit values – a measurement
 * is judged against the company's or the facility's limit. The regulation is named only by its designation, in a folded
 * "Hänvisning" note (verified on the authorities' own pages 2026-11-30). Every point, choice and note can be changed in
 * Skapa formulär like the other built-in forms. "Allt i ordning" on the routine checklists of the same object (fläktrum,
 * trycksatta anordningar, hiss); brandskydd and lyft och fallskydd are judged point by point.
 */
const reference = (b: ReturnType<typeof builder>, text: string) => b.note("Hänvisning", text, "folded");
const SEVERITIES = ["Observera", "Åtgärdas", "Akut"];
const SERIOUS = ["Åtgärdas", "Akut"];
const closing = (b: ReturnType<typeof builder>, prefix: string, signLabel: string) => b.section("Avvikelser och signering", [
  b.deviations("Avvikelser", SEVERITIES, SERIOUS),
  { id: `${prefix}-summary`, type: "summary", label: "Sammanfattning / avvikelser" },
  b.signature("sign", signLabel, { role: "performer" }),
]);
/** The safety question with the stop notice shown only when the answer is Nej, like Trucken är säker. */
const safeToUse = (b: ReturnType<typeof builder>, label: string, stopTitle: string, stopText: string) => b.section("Bedömning", [
  b.field("saker", label, "yesno", { required: true, deviationOn: "NO", allowNotApplicable: false, width: "two_thirds" }),
  { ...b.note(stopTitle, stopText, "notice"), ...when("saker", "NO") },
]);

// Egenkontroll – brandskydd: the systematic fire safety work's recurring round, areas chosen per building like Skyddsrond.
const fireSafety = (() => {
  const b = builder("bs");
  const area = (title: string, key: string, items: string[]) => b.section(title, [b.checks(key, title, items)], { optional: true, defaultOn: true });
  return build([
    b.section("Brandskyddsrond", [
      b.field("datum", "Datum", "date", { required: true, prefill: "today" }),
      b.field("plats", "Byggnad / plan", "text", { required: true, prefill: "facility" }),
      b.field("kontrollant", "Utförd av", "text", { required: true, prefill: "user" }),
      b.field("foregaende", "Åtgärderna från förra ronden är gjorda", "yesno", { deviationOn: "NO", width: "two_thirds" }),
      b.note("Anpassa till er verksamhet", "Kontrollpunkterna är allmänna. Stäng av de områden som inte gäller och lägg till egna punkter i Skapa formulär, så att ronden stämmer med er brandskyddsdokumentation. Skyddsronden har några liknande punkter, men brandskyddsronden har en egen ansvarig och ett eget syfte.", "folded"),
      reference(b, "Lag (2003:778) om skydd mot olyckor, 2 kap. 2 §. Allmänna råd om systematiskt brandskyddsarbete: SRVFS 2004:3."),
    ], { newPage: false }),
    area("Utrymning", "utrymning", [
      "Utrymningsvägar är fria och dörrarna går lätt att öppna", "Utrymningsskyltar och nödbelysning lyser",
      "Utrymningsplanen och återsamlingsplatsen är uppsatta och aktuella",
    ]),
    area("Släckutrustning", "slack", [
      "Brandsläckare och brandposter finns på sin plats och är lätta att nå", "Släckutrustningen är hel och har aktuell kontrollmärkning",
      "Brandfiltar finns där de behövs",
    ]),
    area("Brandcellsgränser", "brandcell", [
      "Branddörrar stänger och går i lås av sig själva", "Inga branddörrar står uppställda med kil eller annat föremål",
      "Genomföringar i väggar och bjälklag är tätade",
    ]),
    area("Larm och tekniska system", "larm", [
      "Brandlarmet visar inga fel", "Detektorerna är fria och inte övertäckta", "Senaste provet av larmet är gjort och noterat",
    ]),
    area("Brandrisker", "risker", [
      "Brännbart material och avfall står inte vid fasad, i trapphus eller vid elcentraler", "Heta arbeten görs bara med tillstånd",
      "Batterier och fordon laddas på avsedd plats", "Brandfarliga varor förvaras rätt och i rätt mängd",
    ]),
    area("Organisation", "organisation", [
      "Alla vet vem som ansvarar för brandskyddet", "Personalen har fått utbildning och övning i brandskydd",
      "Nya i verksamheten har fått en introduktion i brandskyddet",
    ]),
    closing(b, "bs", "Ronden utförd av"),
  ], b.limits, { moments: { label: "Områden", requireOne: true, placement: "top" }, report: { title: "Egenkontroll – brandskydd", code: "", taskFacts: true } });
})();

// Kontroll – lyftredskap och fallskydd: one card per redskap, so a whole box can be checked at once; Kasseras is a deviation.
const liftingGear = (() => {
  const b = builder("lf");
  const state = (key: string, label: string) => ({ id: `lf-c-${key}`, key, label, input: "choice", options: ["OK", "Ej OK", "Ej aktuellt"], deviationOptions: ["Ej OK"], cardWidth: "quarter" });
  return build([
    b.section("Kontroll", [
      b.field("datum", "Datum", "date", { required: true, prefill: "today" }),
      b.field("kontrolltyp", "Typ av kontroll", "choice", { options: ["Periodisk kontroll", "Kontroll före användning", "Efter fall eller skada"], defaultValue: "Periodisk kontroll", required: true }),
      b.field("plats", "Förråd / arbetsplats", "text", { prefill: "facility" }),
      b.field("kontrollant", "Kontrollerad av", "text", { required: true, prefill: "user" }),
      b.note("Anpassa till era redskap", "Kontrollpunkterna är allmänna. Kontrollera alltid mot tillverkarens anvisning för varje redskap, och ändra typer, punkter och val i Skapa formulär. Ett redskap som har tagit upp ett fall eller bedöms Kasseras tas ur bruk direkt.", "folded"),
      reference(b, "AFS 2023:11, 11 kap. (lyftanordningar och lyftredskap) och 15 kap. (personlig skyddsutrustning)."),
    ], { newPage: false }),
    b.section("Redskap", [
      { id: "lf-t1", type: "table", key: "redskap", label: "Kontrollerade redskap", layout: "cards", itemLabel: "Redskap", itemLabelPlural: "redskap", rowMode: "free", required: true, workOrders: true,
        cardTitle: "{typ} · {mark}", help: "Ett kort per sele, lina, block, stropp eller schackel. Kasseras räknas som en avvikelse och kan bli en arbetsorder.", columns: [
          { id: "lf-c-mark", key: "mark", label: "Märkning / serienummer", input: "text", required: true, cardWidth: "half" },
          { id: "lf-c-typ", key: "typ", label: "Typ", input: "choice", required: true, cardWidth: "half",
            options: ["Sele", "Falldämparlina", "Fallskyddsblock", "Kopplingsanordning", "Förankringsanordning", "Lyftband", "Rundslinga", "Kättingsling", "Schackel", "Annat"] },
          { id: "lf-c-ibruk", key: "ibruk", label: "Togs i bruk", input: "date", cardWidth: "quarter" },
          state("band", "Band, sömmar och linor"),
          state("metall", "Metalldelar, spärrar och lås"),
          state("markning", "Märkning och maxlast går att läsa"),
          { id: "lf-c-fall", key: "fall", label: "Har tagit upp ett fall eller skadats", input: "choice", options: ["Nej", "Ja"], deviationOptions: ["Ja"], cardWidth: "quarter" },
          { id: "lf-c-bedomning", key: "bedomning", label: "Bedömning", input: "choice", options: ["Godkänd", "Kasseras"], deviationOptions: ["Kasseras"], required: true, cardWidth: "quarter", placement: "header" },
          { id: "lf-c-nasta", key: "nasta", label: "Nästa kontroll", input: "date", cardWidth: "quarter" },
          { id: "lf-c-anmarkning", key: "anmarkning", label: "Anmärkning", input: "textarea", cardWidth: "full" },
          { id: "lf-c-bild", key: "bild", label: "Bild", input: "images" },
        ] },
      b.computed("antal", "Antal kontrollerade", "ANTAL(redskap.mark)"),
      b.computed("kasseras", "Kasseras", "ANTAL.OM(redskap.bedomning; \"Kasseras\")"),
    ]),
    b.section("Sammanfattning och signering", [
      { id: "lf-summary", type: "summary", label: "Sammanfattning / avvikelser" },
      b.signature("sign", "Kontrollen utförd av", { role: "performer" }),
    ]),
  ], b.limits, { report: { title: "Kontroll – lyftredskap och fallskydd", code: "", taskFacts: true } });
})();

// Tillsyn – fläktrum och ventilationsaggregat: the care between the OVK inspections, and OVK remarks followed as deviations.
const ventilation = (() => {
  const b = builder("ve");
  return build([
    b.section("Aggregat", [
      b.field("datum", "Datum", "date", { required: true, prefill: "today" }),
      b.field("aggregat", "Aggregat", "text", MACHINE),
      b.field("betjanar", "Betjänar", "text", { help: "T.ex. kontor plan 2–4.", ...PREVIOUS }),
      b.field("kontrollant", "Utförd av", "text", { required: true, prefill: "user" }),
      b.field("driftlage", "Driftläge", "choice", { options: ["Normal drift", "Reducerad drift", "Stopp"], defaultValue: "Normal drift" }),
      b.note("Anpassa till ert aggregat", "Kontrollpunkterna är allmänna. Lägg till eller ta bort punkter i Skapa formulär efter aggregatets skötselinstruktion. Gränserna för tryckfall och temperatur sätts per aggregat under Gränsvärden. Själva OVK-besiktningen görs av en certifierad funktionskontrollant med ett eget protokoll.", "folded"),
      reference(b, "Plan- och byggförordningen (2011:338) 5 kap. och BFS 2011:16 om funktionskontroll av ventilationssystem."),
    ], { newPage: false }),
    b.section("Mätvärden och larm", [
      b.measure("tryckfall_till", "Tryckfall över filter, tilluft", "Pa", MAKER),
      b.measure("tryckfall_fran", "Tryckfall över filter, frånluft", "Pa", MAKER),
      b.measure("tilluft_temp", "Tilluftstemperatur", "°C", PLANT),
      b.field("larm", "Aktiva larm", "yesno", { deviationOn: "YES" }),
      b.field("larm_text", "Vilka larm", "text", { width: "two_thirds", ...when("larm") }),
    ]),
    b.section("Fläktrum och aggregat", [
      b.checks("aggregat_kontroll", "Fläktrum och aggregat", [
        "Filtren är hela, sitter rätt och är inte igensatta", "Fläktarna går utan onormalt ljud eller vibration", "Remmarna är hela och rätt spända",
        "Värmeåtervinningen fungerar", "Dräneringen är fri och vattenlåsen är fyllda", "Spjäll och ställdon står i rätt läge",
        "Fläktrummet är rent och används inte som förråd",
      ], ALL_OK),
    ]),
    b.section("OVK", [
      b.field("senaste_ovk", "Senaste OVK", "date", PREVIOUS),
      b.field("nasta_ovk", "Nästa OVK senast", "date", PREVIOUS),
      b.field("ovk_anm", "Det finns anmärkningar från OVK som inte är åtgärdade", "yesno", { deviationOn: "YES", width: "two_thirds" }),
      { ...b.note("Registrera anmärkningarna", "Lägg till varje anmärkning från OVK som en avvikelse nedan, så kan den bli en arbetsorder.", "notice"), ...when("ovk_anm") },
    ]),
    closing(b, "ve", "Tillsynen utförd av"),
  ], b.limits, { report: { title: "Tillsyn – fläktrum och ventilationsaggregat", code: "", taskFacts: true } });
})();

// Tillsyn – trycksatta anordningar: the continuous supervision of a vessel, compressor or boiler between the inspections.
const pressureEquipment = (() => {
  const b = builder("tk");
  return build([
    b.section("Anordning", [
      b.field("datum", "Datum", "date", { required: true, prefill: "today" }),
      b.field("anordning", "Anordning", "text", MACHINE),
      b.field("typ", "Typ", "choice", { options: ["Tryckkärl", "Kompressor", "Panna", "Expansionskärl", "Annan"], ...PREVIOUS }),
      b.field("klass", "Klass", "choice", { options: ["A", "B", "Övrig"], help: "Klassen anges av företaget utifrån anordningens dokumentation.", ...PREVIOUS }),
      b.field("nasta_kontroll", "Nästa återkommande kontroll senast", "date", { help: "Datumet från det senaste kontrollintyget.", ...PREVIOUS }),
      b.field("kontrollant", "Utförd av", "text", { required: true, prefill: "user" }),
      b.note("Anpassa till er anordning", "Kontrollpunkterna är allmänna. Tillsynens innehåll och hur ofta den görs bestäms av er riskbedömning och tillverkarens anvisning. Lägg till eller ta bort punkter i Skapa formulär. Gränserna för tryck och temperatur sätts per anordning under Gränsvärden.", "folded"),
      reference(b, "AFS 2023:11, 9 kap. (användning) och 10 kap. (kontroll av trycksatta anordningar)."),
    ], { newPage: false }),
    b.section("Drift", [
      b.measure("tryck", "Drifttryck", "bar", MAKER),
      b.measure("temperatur", "Temperatur", "°C", MAKER),
    ]),
    b.section("Tillsyn", [
      b.checks("tillsyn", "Tillsyn", [
        "Manometer och termometer är hela och går att läsa", "Säkerhetsventilen är hel och inte blockerad, och utloppet är riktat så att ingen kan skadas",
        "Inget läckage, ingen korrosion och inga skador på kärl och rör", "Kondensvattnet är avtappat", "Märkskylten går att läsa",
        "Utrymmet runt anordningen är fritt", "Ventiler och nödstopp är märkta och går att komma åt",
      ], ALL_OK),
      // Only for a boiler (2026-12-12).
      b.checks("panna", "Panna", ["Vattennivån är rätt", "Nivåvakt eller torrkokningsskydd fungerar"], { ...ALL_OK, ...when("typ", "Panna") }),
    ]),
    safeToUse(b, "Anordningen får användas", "Ta anordningen ur drift", "Använd inte anordningen. Gör den trycklös om det går att göra säkert, märk den och säg till den ansvariga. Registrera bristen nedan och skapa en arbetsorder."),
    closing(b, "tk", "Tillsynen utförd av"),
  ], b.limits, { report: { title: "Tillsyn – trycksatta anordningar", code: "", taskFacts: true } });
})();

// Tillsyn – hiss: the owner's ongoing supervision; the protocols at the lift are its journal.
const elevator = (() => {
  const b = builder("hi");
  return build([
    b.section("Hiss", [
      b.field("datum", "Datum", "date", { required: true, prefill: "today" }),
      b.field("hiss", "Hiss", "text", MACHINE),
      b.field("kontrollant", "Utförd av", "text", { required: true, prefill: "user" }),
      b.field("nasta_besiktning", "Nästa besiktning senast", "date", PREVIOUS),
      b.field("senaste_service", "Senaste service", "date", PREVIOUS),
      b.note("Anpassa till er hiss", "Kontrollpunkterna är allmänna. Lägg till eller ta bort punkter i Skapa formulär. Protokollen kan ingå i hissens journal. Där ska också service, ändringar och hur mycket hissen används stå.", "folded"),
      reference(b, "Plan- och byggförordningen (2011:338) och BFS 2025:11 om användning av motordrivna anordningar."),
    ], { newPage: false }),
    b.section("Sedan förra tillsynen", [
      b.field("stopp", "Driftstopp sedan förra tillsynen", "yesno", { deviationOn: "YES", width: "half" }),
      b.field("stopp_text", "Orsak till driftstoppet", "text", { width: "two_thirds", ...when("stopp") }),
      b.field("tillbud", "Olycksfall eller tillbud sedan förra tillsynen", "yesno", { deviationOn: "YES", width: "half" }),
      b.field("tillbud_text", "Vad hände", "textarea", when("tillbud")),
    ]),
    b.section("Korg och dörrar", [
      b.checks("korg", "Korg och dörrar", [
        "Larmknappen och talförbindelsen fungerar (provat)", "Korgen stannar i nivå med planen",
        "Dörrarna öppnas och stängs som de ska och vänder vid hinder", "Belysningen i korgen och vid dörrarna fungerar", "Knappar, skärmar och skyltar är hela",
      ], ALL_OK),
    ]),
    b.section("Maskinrum och schakt", [
      b.checks("maskinrum", "Maskinrum och schakt", [
        "Maskinrummet och schaktdörrarna är låsta", "Maskinrummet är fritt från förråd och skräp", "Besiktningsskylten är uppsatt och datumet för nästa besiktning har inte passerat",
        "Hissen går utan onormala ljud, lukter eller ryck",
      ], ALL_OK),
    ]),
    safeToUse(b, "Hissen kan användas säkert", "Ställ av hissen", "Ta hissen ur drift och sätt upp en skylt vid varje plan. Säg till hisserviceföretaget och den ansvariga. Registrera bristen nedan och skapa en arbetsorder."),
    closing(b, "hi", "Tillsynen utförd av"),
  ], b.limits, { report: { title: "Tillsyn – hiss", code: "", taskFacts: true } });
})();

export const ROUND_FORMS: BuiltinForm[] = [
  { id: "hintek-skyddsrond", document: safetyRound, meta: formMetaSchema.parse({
    name: "Skyddsrond", icon: "shield-check", color: "amber", category: "SAFETY",
    description: "Arbetsmiljörond: bedöm områdena, registrera brister och följ upp åtgärderna.",
  }) },
  { id: "hintek-driftrond-vattenkraft", document: hydropower, meta: formMetaSchema.parse({
    name: "Tillsyn – vattenkraft", icon: "gauge", color: "cyan", category: "ROUNDS",
    description: "Generell mall: drift, nivåer, damm, turbin och säkerhet med gränsvärden per anläggning.",
  }) },
  { id: "hintek-reservkraft", document: standby, meta: formMetaSchema.parse({
    // Short enough for one line on a card at the narrowest width the cards are three across (card-titles-one-line).
    name: "Reservkraft – tillsyn och prov", icon: "zap", color: "violet", category: "ROUNDS",
    description: "Tillsyn och provkörning med last: bränsle, batteri, larm, spänning och frekvens.",
  }) },
  { id: "hintek-pumpstation", document: pumpStation, meta: formMetaSchema.parse({
    name: "Tillsyn – pumpstation", icon: "wrench", color: "blue", category: "ROUNDS",
    description: "Tillsyn av pumpstation: pump, nivåer, larm, bräddning och säker nedstigning.",
  }) },
  { id: "hintek-truck-daglig", document: truckDaily, meta: formMetaSchema.parse({
    name: "Daglig tillsyn – truck", icon: "clipboard-check", color: "amber", category: "ROUNDS",
    description: "Förarens kontroll före dagens körning: skador, funktion, drivning och om trucken är säker.",
  }) },
  { id: "hintek-brandskydd", document: fireSafety, meta: formMetaSchema.parse({
    name: "Egenkontroll – brandskydd", icon: "flame", color: "rose", category: "SAFETY",
    description: "Brandskyddsrond: utrymning, släckutrustning, brandceller, larm och brandrisker, med brister som följs upp.",
  }) },
  { id: "hintek-lyft-fallskydd", document: liftingGear, meta: formMetaSchema.parse({
    name: "Kontroll – lyft och fallskydd", icon: "shield-check", color: "amber", category: "SAFETY",
    description: "Kontroll av selar, linor, stroppar och schacklar: ett kort per redskap, Godkänd eller Kasseras och nästa kontroll.",
  }) },
  { id: "hintek-ventilation", document: ventilation, meta: formMetaSchema.parse({
    name: "Tillsyn – ventilationsaggregat", icon: "gauge", color: "cyan", category: "PROPERTY",
    description: "Skötsel av fläktrum och aggregat mellan OVK-besiktningarna: filter, fläktar, larm och anmärkningar som följs upp.",
  }) },
  { id: "hintek-trycksatta", document: pressureEquipment, meta: formMetaSchema.parse({
    name: "Tillsyn – tryckkärl och pannor", icon: "gauge", color: "violet", category: "SUPERVISION",
    description: "Fortlöpande tillsyn av trycksatta anordningar: tryck, säkerhetsventil, läckage och nästa återkommande kontroll.",
  }) },
  { id: "hintek-hiss", document: elevator, meta: formMetaSchema.parse({
    name: "Tillsyn – hiss", icon: "building", color: "blue", category: "PROPERTY",
    description: "Ägarens löpande tillsyn av hissen: larm, dörrar, nivå, driftstopp och tillbud. Protokollen kan ingå i hissens journal.",
  }) },
];
