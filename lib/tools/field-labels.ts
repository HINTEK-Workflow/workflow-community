/**
 * Godkänn-kortet (#62, 2026-12-09): a change Workflow AI proposes is shown in the words of Workflow's own fields – "Klart
 * senast: 12 dec → 19 dec" – never as the tool's internal names. Pure, so the server (when it saves the proposal), the card and the
 * tests read the same labels. Ids are never shown; the record they name is the card's heading.
 */
const LABELS: Readonly<Record<string, string>> = {
  title: "Rubrik", name: "Namn", description: "Beskrivning", note: "Anteckning", comment: "Kommentar", text: "Text",
  status: "Status", priority: "Prioritet", dueDate: "Klart senast", plannedStartDate: "Start", startDate: "Start", endDate: "Slut",
  startsAt: "Börjar", endsAt: "Slutar", startedAt: "Började", endedAt: "Slutade", date: "Datum", minutes: "Minuter", hours: "Timmar",
  estimatedMinutes: "Uppskattad tid", stage: "Etapp", kind: "Sort", type: "Typ", reason: "Skäl", cancelReason: "Skäl till Utgår",
  waitingOn: "Väntar på", obstacle: "Hinder", decision: "Beslut", email: "E-post", phone: "Telefon", address: "Adress",
  postalCode: "Postnummer", city: "Ort", organizationNumber: "Organisationsnummer", contactName: "Kontaktperson", customerType: "Kundtyp",
  objectType: "Objekttyp", operatingState: "Driftläge", manufacturer: "Fabrikat", model: "Modell", serialNumber: "Serienummer",
  installedOn: "Installerad", attributes: "Egenskaper", rows: "Rader", materials: "Material", quantity: "Antal", unit: "Enhet",
  proposal: "Förslag", query: "Sökning",
  // #62 etapp 5 (2026-12-09): Underhåll, förrådet, offerterna och driftronderna.
  partType: "Typ", marking: "Märkning", notes: "Anteckningar", runHours: "Drifttimmar", level: "Nivå", fault: "Fel", criticality: "Kritikalitet",
  cause: "Orsak", causeNote: "Om orsaken", reportedAt: "Felanmäld", stoppedAt: "Ur drift", restoredAt: "Åter i drift", stopped: "Maskinen står",
  every: "Intervall", firstRunHours: "Första vid (drifttimmar)", checklist: "Checklista", intervalMode: "Räkna från", isActive: "Aktiv", active: "Aktiv",
  day: "Ny dag", shelfText: "Hyllplats", articleNo: "Artikelnummer", supplierName: "Leverantör", minQuantity: "Lägsta saldo",
  validUntil: "Giltig till", terms: "Villkor", lines: "Rader", addLines: "Nya rader", to: "Ny status", occurrence: "Tillfälle",
  frequency: "Hur ofta", interval: "Var", weekdays: "Veckodagar", time: "Klockslag", durationMinutes: "Beräknad tid", anyDay: "Någon dag i veckan",
};

/** The field's name as the person sees it in Workflow; an unknown field gets its own name split into words. */
export function fieldLabel(key: string) {
  const known = LABELS[key];
  if (known) return known;
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return words ? words[0]!.toUpperCase() + words.slice(1) : key;
}

/** A value in short words: a list or an object as its count, an empty value as "–". */
export function fieldValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "–";
  if (typeof value === "boolean") return value ? "Ja" : "Nej";
  if (Array.isArray(value)) return value.length === 1 ? "1 rad" : `${value.length} rader`;
  if (typeof value === "object") return "ändras";
  return String(value).slice(0, 140);
}

export type ActionLine = { label: string; from?: string; to: string };

/**
 * The lines of a proposed change: each field the change sets, with what it is now when the server could read it. Ids are left out
 * (except none: the record is named in the heading).
 */
export function actionLines(input: Record<string, unknown>, before: Record<string, unknown> | null): ActionLine[] {
  return Object.entries(input).filter(([key]) => !/Id$/.test(key)).slice(0, 10).map(([key, value]) => {
    const to = fieldValue(value);
    const had = before && key in before ? fieldValue(before[key]) : undefined;
    return had !== undefined && had !== to ? { label: fieldLabel(key), from: had, to } : { label: fieldLabel(key), to };
  });
}
