import type { RecordKind, ValueType } from "./definition";

/**
 * Fältmappning (Integrationsmotorn Del 2, 2026-12-20): how a field of another system's answer becomes one of Workflow's own
 * fields. A closed mapping: the definition names where the value is in the answer (`path`), which of Workflow's fields it is (`to`)
 * and, when the other system writes it differently, ONE of the fixed conversions below (`transform`). No expressions, no formulas,
 * no regular expressions of the definition's own and no code – what is not in these two lists cannot be said in a definition.
 *
 * Pure: no database, no network. ./definition.ts checks a definition against the lists, ./register.ts applies them to an answer.
 */

/**
 * Workflow's own fields per kind of record (the common inner model of #77): what a mapped answer can be read as by Workflow's own
 * code, whatever the other system calls it. Only names and types – the records themselves are read from their own tables.
 */
export const RECORD_FIELDS: Record<RecordKind, Record<string, { label: string; type: ValueType }>> = {
  none: {},
  customer: {
    name: { label: "Namn", type: "text" }, company: { label: "Företag", type: "text" }, organizationNumber: { label: "Organisationsnummer", type: "text" },
    customerNumber: { label: "Kundnummer", type: "text" }, email: { label: "E-post", type: "text" }, phone: { label: "Telefon", type: "text" }, mobile: { label: "Mobil", type: "text" },
    address: { label: "Adress", type: "text" }, postalCode: { label: "Postnummer", type: "text" }, city: { label: "Ort", type: "text" }, notes: { label: "Anteckning", type: "text" },
  },
  article: {
    articleNumber: { label: "Artikelnummer", type: "text" }, eNumber: { label: "E-nummer", type: "text" }, name: { label: "Benämning", type: "text" }, unit: { label: "Enhet", type: "text" },
    price: { label: "Pris", type: "number" }, supplier: { label: "Leverantör", type: "text" }, description: { label: "Beskrivning", type: "text" },
  },
  workOrder: {
    number: { label: "Nummer", type: "text" }, title: { label: "Rubrik", type: "text" }, description: { label: "Beskrivning", type: "text" }, status: { label: "Status", type: "text" },
    startDate: { label: "Startdatum", type: "date" }, dueDate: { label: "Klart senast", type: "date" }, customerNumber: { label: "Kundnummer", type: "text" },
  },
  time: {
    date: { label: "Datum", type: "date" }, hours: { label: "Timmar", type: "number" }, description: { label: "Beskrivning", type: "text" }, person: { label: "Person", type: "text" },
    workOrderNumber: { label: "Arbetsordernummer", type: "text" },
  },
  invoice: {
    number: { label: "Nummer", type: "text" }, date: { label: "Fakturadatum", type: "date" }, dueDate: { label: "Förfallodatum", type: "date" }, amount: { label: "Belopp", type: "number" },
    vat: { label: "Moms", type: "number" }, currency: { label: "Valuta", type: "text" }, customerNumber: { label: "Kundnummer", type: "text" }, status: { label: "Status", type: "text" },
    paid: { label: "Betald", type: "boolean" },
  },
  supplier: {
    name: { label: "Namn", type: "text" }, organizationNumber: { label: "Organisationsnummer", type: "text" }, supplierNumber: { label: "Leverantörsnummer", type: "text" },
    email: { label: "E-post", type: "text" }, phone: { label: "Telefon", type: "text" }, address: { label: "Adress", type: "text" }, postalCode: { label: "Postnummer", type: "text" }, city: { label: "Ort", type: "text" },
  },
};

/**
 * The fixed conversions. Each takes one value and gives one value of the type it names; a value it cannot read gives nothing, and
 * the field is then left out of the row (never guessed).
 */
export const TRANSFORMS = ["trim", "upper", "lower", "digits", "decimalComma", "minorUnits", "dateOnly", "epochSeconds", "epochMillis", "yesNo"] as const;
export type Transform = (typeof TRANSFORMS)[number];
/** The type each conversion gives; the field's declared type must be this one. */
export const TRANSFORM_GIVES: Record<Transform, ValueType> = {
  trim: "text", upper: "text", lower: "text", digits: "text", decimalComma: "number", minorUnits: "number", dateOnly: "date", epochSeconds: "date", epochMillis: "date", yesNo: "boolean",
};
export const TRANSFORM_LABEL: Record<Transform, string> = {
  trim: "Text utan mellanslag först och sist", upper: "Versaler", lower: "Gemener", digits: "Bara siffrorna", decimalComma: "Tal skrivet med decimalkomma",
  minorUnits: "Belopp i ören till kronor", dateOnly: "Datum ur datum och tid", epochSeconds: "Datum ur sekunder sedan 1970", epochMillis: "Datum ur millisekunder sedan 1970", yesNo: "Ja eller nej ur text eller 1/0",
};

const YES = new Set(["true", "1", "ja", "j", "yes", "y"]);
const NO = new Set(["false", "0", "nej", "n", "no"]);
const day = (ms: number) => (Number.isFinite(ms) && ms > -62_000_000_000_000 && ms < 253_000_000_000_000 ? new Date(ms).toISOString().slice(0, 10) : undefined);
const line = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value) : undefined);
const numberOf = (value: unknown) => (typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value.trim()) : NaN);

/** One value through one of the fixed conversions; undefined when the value is not something the conversion reads. Pure. */
export function applyTransform(value: unknown, transform: Transform): string | number | boolean | undefined {
  if (value === null || value === undefined) return undefined;
  if (transform === "yesNo") {
    if (typeof value === "boolean") return value;
    const word = line(value)?.trim().toLowerCase();
    return word === undefined ? undefined : YES.has(word) ? true : NO.has(word) ? false : undefined;
  }
  if (transform === "epochSeconds" || transform === "epochMillis") {
    const number = numberOf(value);
    return Number.isFinite(number) ? day(transform === "epochSeconds" ? number * 1000 : number) : undefined;
  }
  if (transform === "minorUnits") {
    const number = numberOf(value);
    return Number.isFinite(number) ? Math.round(number) / 100 : undefined;
  }
  const text = line(value);
  if (text === undefined) return undefined;
  if (transform === "trim") return text.trim();
  if (transform === "upper") return text.trim().toLocaleUpperCase("sv");
  if (transform === "lower") return text.trim().toLocaleLowerCase("sv");
  if (transform === "digits") return text.replace(/\D+/g, "");
  if (transform === "decimalComma") {
    if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
    // "1 234,50" and "1.234,50": spaces and thousand dots go, the comma is the decimal sign. Without a comma the text is read as it is.
    const compact = text.replace(/[\s  ]+/g, "");
    const plain = compact.includes(",") ? compact.replace(/\./g, "").replace(",", ".") : compact;
    return /^[-+]?\d+(\.\d+)?$/.test(plain) ? Number(plain) : undefined;
  }
  // dateOnly: "2026-12-20T08:15:00Z" and "20261220" both give 2026-12-20.
  const trimmed = text.trim();
  const dashed = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(trimmed);
  if (!dashed) return undefined;
  const iso = `${dashed[1]}-${dashed[2]}-${dashed[3]}`;
  return Number.isNaN(Date.parse(`${iso}T00:00:00Z`)) ? undefined : iso;
}
