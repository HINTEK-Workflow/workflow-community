import { formLeafBlocks, formOptionalSections, initialFormValues, type FormDocument, type FormValues } from "../../lib/workflow/form-document";
import type { TemplateSlug } from "../../lib/workflow/template-bank-list";

/**
 * The filled-in example of each public template (2026-12-12: "i stället för texterna som ingen orkar läsa är det bättre med en
 * bild av ett protokoll"). Made-up places, people and values – nothing from a customer, a standard or a maker. Everything is named by
 * the form's own labels, so a renamed question stops the script instead of printing an empty line.
 */
type Cell = string | number | boolean;
type Example = {
  /** When the protocol was signed, Swedish time; 14:20 when left out. */ time?: string;
  place: string; order: string; verdict: "APPROVED" | "REMARK" | "REJECTED";
  fields: Record<string, Cell>;
  /** Points that are not OK, or have a comment: by the point's own text. */ points?: Record<string, { state?: "OK" | "NOT_OK" | "NA"; comment: string }>;
  /** The rows of the form's only table. */ rows?: Record<string, Cell>[];
  signatures: string[]; comment: string;
};
const DAY = "2026-12-08";
// The demo's own made-up people (2026-12-23).
const ELNA = "Elna Strömtång", ELON = "Elon Relässon", ELIN = "Elin Kopparlund";
const fault = (point: string, text: string, level: "Observera" | "Åtgärdas" | "Planeras" | "Akut" | "Låg" | "Medel" | "Hög", measure: string, who: string, by: string): Record<string, Cell> => ({ "Kontrollpunkt / plats": point, Beskrivning: text, Allvarlighet: level, "Åtgärdad direkt": false, "Föreslagen åtgärd": measure, Ansvarig: who, "Klart senast": by });

export const TEMPLATE_EXAMPLES: Record<TemplateSlug, Example> = {
  skyddsrond: {
    place: "Verkstaden", order: "Skyddsrond december", verdict: "REMARK", signatures: [ELNA, ELIN], comment: "En brist. Pallarna flyttades direkt. Golvet märks upp i veckan.",
    fields: { "Arbetsplats / avdelning": "Verkstaden", Datum: DAY, "Arbetsgivarens representant": ELNA, Skyddsombud: ELIN, "Åtgärder från föregående skyddsrond genomförda": "YES" },
    points: { "Utrymningsvägar är fria, markerade och öppningsbara": { state: "NOT_OK", comment: "Pallar framför dörren mot gården" } },
    rows: [{ ...fault("Utrymningsväg, östra dörren", "Två pallar stod framför dörren mot gården. De flyttades direkt.", "Medel", "Märk upp golvet så att ytan hålls fri.", ELON, "2026-12-11"), "Åtgärdad direkt": true, "Åtgärdad den": DAY, "Kontrollerad av": ELIN }],
  },
  riskbedomning: {
    place: "Pumpstation Norra", order: "Byte av pump P2", verdict: "APPROVED", signatures: [ELNA], comment: "",
    fields: { "Arbetet omfattar elarbete": "YES", Arbetsmetod: "Arbete utan spänning", Elsäkerhetsledare: ELON, Elanläggningsansvarig: ELNA, "Instruktioner och dokumentation från anläggningens innehavare mottagna": "YES",
      Frånkopplat: "YES", "Säkrat mot återinkoppling": "YES", "Spänningslöshet verifierad": "YES", "Jordat och kortslutet": "YES", "Skyddat mot närliggande spänningsförande delar": "YES",
      "Gemensamma skyddsåtgärder": "Genomgång före start. Avspärrning runt luckan och två personer på plats under hela bytet.", "Arbetet får påbörjas": "YES" },
    rows: [
      { "Risk eller fara": "Pumpen väger 85 kg och ska lyftas ur sumpen.", Skyddsåtgärd: "Lyft med travers och kontrollerade lyftredskap. Ingen står under lasten.", "Sannolikhet före": 3, "Konsekvens före": 4, "Sannolikhet efter": 1, "Konsekvens efter": 4, Riskkategori: "Lyft och last", "Typ av åtgärd": "Tekniskt skydd", "Allvarlig risk": "YES", "Ansvarig för åtgärd": ELON, "Genomförs senast": DAY, "Genomförd och kontrollerad": true },
      { "Risk eller fara": "Öppen lucka vid sumpen, risk att falla.", Skyddsåtgärd: "Spärra av runt luckan och lägg på galler när ingen arbetar där.", "Sannolikhet före": 3, "Konsekvens före": 4, "Sannolikhet efter": 1, "Konsekvens efter": 3, Riskkategori: "Fall", "Typ av åtgärd": "Tekniskt skydd", "Allvarlig risk": "YES", "Ansvarig för åtgärd": ELIN, "Genomförs senast": DAY, "Genomförd och kontrollerad": true },
      { "Risk eller fara": "Farlig luft i sumpen vid nedstigning.", Skyddsåtgärd: "Mät luften före nedstigning och hela tiden under arbetet. En person står vakt ovanför.", "Sannolikhet före": 2, "Konsekvens före": 5, "Sannolikhet efter": 1, "Konsekvens efter": 5, Riskkategori: "Kemiska ämnen", "Typ av åtgärd": "Instruktion och organisation", "Allvarlig risk": "YES", "Ansvarig för åtgärd": ELON, "Genomförs senast": DAY, "Genomförd och kontrollerad": true },
    ],
  },
  brandskydd: {
    place: "Kontoret, plan 2", order: "Brandskyddsrond december", verdict: "REMARK", signatures: [ELIN], comment: "En brist, anmäld till vaktmästaren.",
    fields: { Datum: DAY, "Byggnad / plan": "Kontoret, plan 2", "Utförd av": ELIN, "Åtgärderna från förra ronden är gjorda": "YES" },
    points: { "Branddörrar stänger och går i lås av sig själva": { state: "NOT_OK", comment: "Dörren till trapphus B går inte i lås" } },
    rows: [fault("Branddörr, trapphus B", "Dörren stänger men går inte i lås av sig själv.", "Åtgärdas", "Justera dörrstängaren och prova igen.", ELON, "2026-12-15")],
  },
  "lyft-och-fallskydd": {
    place: "Förrådet", order: "Kontroll av lyftredskap", verdict: "REMARK", signatures: [ELON], comment: "Ett lyftband är kasserat. Ett nytt är beställt.",
    fields: { Datum: DAY, "Typ av kontroll": "Periodisk kontroll", "Förråd / arbetsplats": "Förrådet", "Kontrollerad av": ELON },
    rows: [
      { "Märkning / serienummer": "SELE-04", Typ: "Sele", "Togs i bruk": "2024-03-11", "Band, sömmar och linor": "OK", "Metalldelar, spärrar och lås": "OK", "Märkning och maxlast går att läsa": "OK", "Har tagit upp ett fall eller skadats": "Nej", Bedömning: "Godkänd", "Nästa kontroll": "2027-12-08" },
      { "Märkning / serienummer": "BAND-11", Typ: "Lyftband", "Togs i bruk": "2022-09-05", "Band, sömmar och linor": "Ej OK", "Metalldelar, spärrar och lås": "Ej aktuellt", "Märkning och maxlast går att läsa": "OK", "Har tagit upp ett fall eller skadats": "Ja", Bedömning: "Kasseras", Anmärkning: "Skärskada i kanten. Kapat och slängt." },
    ],
  },
  "daglig-tillsyn-truck": {
    time: "06:50",
    place: "Lagret", order: "Daglig tillsyn", verdict: "REMARK", signatures: [ELON], comment: "Trucken kan användas. Lampan byts i veckan.",
    fields: { Datum: DAY, Truck: "Truck 2", Drivning: "El/batteri", Förare: ELON, Drifttimräknare: 4312, "Senaste återkommande kontroll": "2026-05-20", Laddnivå: 86, "Trucken är säker att använda": "YES" },
    points: { "Signalhorn, lampor och varningsljus fungerar": { state: "NOT_OK", comment: "Höger baklampa lyser inte" } },
    rows: [fault("Höger baklampa", "Lampan lyser inte.", "Observera", "Byt lampan.", ELIN, "2026-12-11")],
  },
  reservkraft: {
    place: "Vattenverket", order: "Provkörning reservkraft", verdict: "REMARK", signatures: [ELNA], comment: "Provet gick bra. Kylvätska fylls på.",
    fields: { Datum: DAY, Aggregat: "Reservkraft 1", "Typ av prov": "Provkörning med last", "Utfört av": ELNA, Bränslenivå: 78, "Laddspänning startbatteri": 27.2, "Tid från start till last": 11, Last: 62, "Spänning mellan faser": 401, Frekvens: 50.1, "Provets längd": 1, "Drifttimräknare efter prov": 218 },
    points: { "Motorolja och kylvätska på rätt nivå": { state: "NOT_OK", comment: "Kylvätskan står strax under markeringen" } },
    rows: [fault("Kylvätska", "Nivån står strax under markeringen.", "Observera", "Fyll på och kontrollera nivån vid nästa tillsyn.", ELON, "2026-12-10")],
  },
  "tillsyn-vattenkraft": {
    time: "08:15",
    place: "Forsens kraftstation", order: "Veckorond", verdict: "REMARK", signatures: [ELON], comment: "En brist vid intagsgallret. Stationen i drift.",
    fields: { "Datum och tid för ronden": `${DAY}T07:30`, "Station / anläggning": "Forsens kraftstation", Aggregat: "G1", Kontrollant: ELON, Driftläge: "Drift", "Aktuell effekt": 640, "Aktiva larm i styrsystemet": "NO",
      "Övre vattennivå": 112.4, "Nedre vattennivå": 98.1, Minimitappning: 0.9, "Nivådifferens över intagsgaller": 14, "Reglerolja, tryck": 38, "Lagertemperatur (högsta)": 52, "Vibration vid lager": 1.8, "Statorlindning, temperatur": 71 },
    points: { "Intagsgaller rent och gallerrensaren fungerar": { state: "NOT_OK", comment: "Grenar kvar på gallrets vänstra sida" } },
    rows: [fault("Intagsgaller, vänster sida", "Grenar ligger kvar efter rensningen.", "Planeras", "Rensa för hand och kontrollera gallerrensarens läge.", ELIN, "2026-12-09")],
  },
  "tillsyn-pumpstation": {
    place: "Pumpstation Norra", order: "Månadstillsyn", verdict: "REMARK", signatures: [ELIN], comment: "Stationen fungerar. Sumpen spolas i veckan.",
    fields: { Datum: DAY, Pumpstation: "Pumpstation Norra", Pump: "P1", "Utfört av": ELIN, Drifttimräknare: 9120, Driftström: 8.4, "Nivå i pumpsumpen": 1.2, "Bräddning sedan förra tillsynen": "NO", "Nedstigning i sump eller ventilkammare": "NO" },
    points: { "Sumpen fri från fett och skräp": { state: "NOT_OK", comment: "Fett längs kanten" } },
    rows: [fault("Pumpsump", "Fett längs kanten, omkring 10 cm brett.", "Åtgärdas", "Beställ spolning av sumpen.", ELNA, "2026-12-11")],
  },
  "tillsyn-ventilation": {
    place: "Skolan, hus A", order: "Tillsyn ventilation", verdict: "REMARK", signatures: [ELON], comment: "Filtret byts i veckan.",
    fields: { Datum: DAY, Aggregat: "LB01", Betjänar: "Klassrum plan 1–2", "Utförd av": ELON, Driftläge: "Normal drift", "Tryckfall över filter, tilluft": 182, "Tryckfall över filter, frånluft": 96, Tilluftstemperatur: 18.5, "Aktiva larm": "NO", "Senaste OVK": "2025-04-16", "Nästa OVK senast": "2028-04-16", "Det finns anmärkningar från OVK som inte är åtgärdade": "NO" },
    points: { "Filtren är hela, sitter rätt och är inte igensatta": { state: "NOT_OK", comment: "Tilluftsfiltret är smutsigt" } },
    rows: [fault("Tilluftsfilter", "Filtret är smutsigt och tryckfallet har ökat.", "Åtgärdas", "Byt filter.", ELIN, "2026-12-11")],
  },
  "tillsyn-tryckkarl": {
    place: "Kompressorrummet", order: "Tillsyn tryckkärl", verdict: "REMARK", signatures: [ELNA], comment: "Anordningen kan användas. Skylten rengörs i veckan.",
    fields: { Datum: DAY, Anordning: "Tryckluftsbehållare 1", Typ: "Tryckkärl", Klass: "B", "Nästa återkommande kontroll senast": "2027-06-30", "Utförd av": ELNA, Drifttryck: 7.1, Temperatur: 24, "Anordningen får användas": "YES" },
    points: { "Märkskylten går att läsa": { state: "NOT_OK", comment: "Skylten är täckt av smuts" } },
    rows: [fault("Märkskylt", "Skylten är täckt av smuts och går inte att läsa.", "Observera", "Rengör skylten.", ELON, "2026-12-11")],
  },
  "tillsyn-hiss": {
    place: "Storgatan 4", order: "Tillsyn hiss", verdict: "REMARK", signatures: [ELIN], comment: "Hissen kan användas. Lampan är beställd.",
    fields: { Datum: DAY, Hiss: "Hiss 1", "Utförd av": ELIN, "Nästa besiktning senast": "2027-03-31", "Senaste service": "2026-11-03", "Driftstopp sedan förra tillsynen": "NO", "Olycksfall eller tillbud sedan förra tillsynen": "NO", "Hissen kan användas säkert": "YES" },
    points: { "Belysningen i korgen och vid dörrarna fungerar": { state: "NOT_OK", comment: "En av två lampor i korgen är trasig" } },
    rows: [fault("Belysning i korgen", "En av två lampor är trasig.", "Observera", "Byt lampan.", ELON, "2026-12-14")],
  },
};

/** The form's values with the example filled in; stops on a label or a point the form does not have. */
export function exampleValues(slug: TemplateSlug, document: FormDocument): FormValues {
  const example = TEMPLATE_EXAMPLES[slug];
  const values = initialFormValues(document);
  for (const section of formOptionalSections(document)) values.sections[section.id] = true;
  const usedFields = new Set<string>(), usedPoints = new Set<string>();
  let signer = 0;
  const signedAt = new Date(`${DAY}T${example.time ?? "14:20"}:00+01:00`).toISOString();
  for (const block of formLeafBlocks(document)) {
    if (block.type === "field" && block.label in example.fields) {
      const value = example.fields[block.label];
      if (block.input === "choice" && !block.options.includes(String(value))) throw new Error(`${slug}: "${value}" finns inte för ${block.label}`);
      values.fields[block.key] = value as never;
      usedFields.add(block.label);
    }
    if (block.type === "checklist") values.checklists[block.key] = Object.fromEntries(block.items.map((item) => {
      const point = example.points?.[item.text];
      if (point) usedPoints.add(item.text);
      return [item.id, { state: point?.state ?? "OK", comment: point?.comment ?? "" }];
    }));
    if (block.type === "table") values.tables[block.key] = (example.rows ?? []).map((row, index) => ({ id: `rad-${index + 1}`, label: "", cells: Object.fromEntries(Object.entries(row).map(([label, value]) => {
      const column = block.columns.find((item) => item.label === label);
      if (!column) throw new Error(`${slug}: kolumnen ${label} finns inte`);
      const cell = column.input === "choice" && typeof value === "number" ? column.options[value] : value;
      if (column.input === "choice" && !column.options.includes(String(cell))) throw new Error(`${slug}: "${cell}" finns inte för ${label}`);
      return [column.key, cell];
    })) }));
    if (block.type === "signature") values.signatures[block.key] = { name: example.signatures[signer++] ?? "", confirmed: true, signedAt };
  }
  for (const label of Object.keys(example.fields)) if (!usedFields.has(label)) throw new Error(`${slug}: fältet ${label} finns inte`);
  for (const text of Object.keys(example.points ?? {})) if (!usedPoints.has(text)) throw new Error(`${slug}: punkten ${text} finns inte`);
  values.deviationComment = example.comment;
  values.finalVerdict = { choice: example.verdict, by: example.signatures[0], at: signedAt };
  return values;
}
