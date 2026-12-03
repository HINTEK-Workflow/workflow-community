import { z } from "zod";
import { tempPlaceIsEmpty, tempPlaceOf } from "./temp-place";

/**
 * Riskbedömningen gäller tills något ändras (2026-12-02, beslut 4): the risk assessment on a round's work order remembers
 * what it was made for – its grund – and holds until that changes. The grund is
 *  - the round's form and the version of it that is published (a new version may ask for other work),
 *  - where the work is done: the customer's place, the machine in Underhåll or the temporary place (another place has other risks),
 *  - the work order's description of the work (Beskrivning: what is to be done).
 * Not the title, the dates, the status or the responsible person: they change with every period and say nothing about the
 * risks of the work (who may do it is the form's level, Krävd nivå). The grund is set by the persistence boundary when the risk
 * assessment is confirmed, never taken from a client. A confirmed assessment without one (every round before 0.98) is valid from
 * its latest confirmation, as before. Pure rules shared by Cloud and the tests.
 */
export const riskBasisSchema = z.object({
  form: z.string().max(140),
  place: z.string().max(300),
  work: z.string().max(20),
});
export type RiskBasis = z.output<typeof riskBasisSchema>;

/** FNV-1a, 32 bits: a short, stable fingerprint of a text (the description may be long; only a change matters). */
export function shortHash(text: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export type RiskBasisInput = {
  /** The round's form and its published version (null when it is gone or not published). */
  templateId: string | null; formVersion: number | null;
  customerId?: string | null; facilityId?: string | null; machinePartId?: string | null;
  /** The work order's data, for its temporary place. */
  data?: unknown;
  description?: string | null;
};

/** The grund of a round's work order as it is now. */
export function roundRiskBasis(input: RiskBasisInput): RiskBasis {
  const temp = tempPlaceOf(input.data);
  const tempKey = temp && !tempPlaceIsEmpty(temp) ? `temp:${shortHash([temp.address, temp.postalCode, temp.city, temp.latitude ?? "", temp.longitude ?? ""].join("|"))}` : "";
  const place = input.machinePartId ? `machine:${input.machinePartId}` : input.facilityId ? `facility:${input.facilityId}` : tempKey || (input.customerId ? `customer:${input.customerId}` : "");
  return {
    form: `${input.templateId ?? ""}@${input.formVersion ?? ""}`.slice(0, 140),
    place: place.slice(0, 300),
    work: shortHash((input.description ?? "").trim()),
  };
}

/** What has changed since the risk assessment was confirmed, in the page's words; empty when nothing has (or no grund is known). */
export function riskBasisChanges(stored: RiskBasis | null | undefined, current: RiskBasis | null | undefined): string[] {
  if (!stored || !current) return [];
  const changes: string[] = [];
  if (stored.form !== current.form) changes.push("rondens formulär har en ny version eller har bytts");
  if (stored.place !== current.place) changes.push("platsen har ändrats");
  if (stored.work !== current.work) changes.push("arbetsorderns beskrivning har ändrats");
  return changes;
}

/** The sentence for a risk assessment that needs to be looked over again ("Behöver ses över"). */
export function riskReviewHint(changes: readonly string[], extended = false): string {
  const list = changes.length > 1 ? `${changes.slice(0, -1).join(", ")} och ${changes[changes.length - 1]}` : changes[0] ?? "något har ändrats";
  return extended
    ? `Riskbedömningen behöver ses över: ${list} sedan den utökade riskbedömningen färdigställdes. Gå igenom den och bekräfta igen.`
    : `Riskbedömningen behöver ses över: ${list} sedan den bekräftades. Gå igenom svaren och bekräfta igen.`;
}

/** Whether a stored risk assessment can be used for a new period of the same round (Använd gällande riskbedömning): same grund. */
export const sameRiskBasis = (a: RiskBasis | null | undefined, b: RiskBasis | null | undefined) => Boolean(a && b && a.form === b.form && a.place === b.place && a.work === b.work);
