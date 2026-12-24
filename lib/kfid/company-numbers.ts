import { z } from "zod";
import { isExampleOrganizationNumber } from "@/lib/kfid/org-number";

/**
 * Siffrorna på fakturan (granskningen 2026-12-23): a bankgiro "123", a VAT number "ABC" and a postal code "1" were saved without a word
 * and then printed on every invoice. The numbers are checked by their length and check digit, never against a register. A value
 * that was stored before the check keeps the profile readable and may stay until it is changed; only a new value is refused.
 */
const mod10 = (digits: string) => {
  let sum = 0;
  for (let index = 0; index < digits.length; index += 1) {
    const value = Number(digits[digits.length - 1 - index]) * (index % 2 === 0 ? 1 : 2);
    sum += value > 9 ? value - 9 : value;
  }
  return sum % 10 === 0;
};
const giroDigits = (value: string) => /^[0-9][0-9- ]*$/.test(value) ? value.replace(/\D/g, "") : null;

export const CHECKED_COMPANY_KEYS = ["bankgiro", "plusgiro", "vatNumber", "postalCode"] as const;
export type CheckedCompanyKey = (typeof CHECKED_COMPANY_KEYS)[number];

/** Why a number cannot be right, in the words shown under the field; "" for an empty or possible number. */
export function companyNumberProblem(key: CheckedCompanyKey, raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  if (key === "bankgiro") {
    const digits = giroDigits(value);
    if (!digits || digits.length < 7 || digits.length > 8) return "Ett bankgiro har 7 eller 8 siffror.";
    return mod10(digits) ? "" : "Bankgirot stämmer inte. Kontrollera siffrorna.";
  }
  if (key === "plusgiro") {
    const digits = giroDigits(value);
    if (!digits || digits.length < 2 || digits.length > 8) return "Ett plusgiro har 2 till 8 siffror.";
    return mod10(digits) ? "" : "Plusgirot stämmer inte. Kontrollera siffrorna.";
  }
  if (key === "vatNumber") {
    const compact = value.replace(/[\s.-]/g, "").toUpperCase();
    // Another country's number has its own form and is only read for its country letters.
    if (/^[A-Z]{2}[0-9A-Z]{2,12}$/.test(compact) && !compact.startsWith("SE") && /\d/.test(compact)) return "";
    if (!/^SE\d{12}$/.test(compact)) return "Ett svenskt momsnummer skrivs SE och 12 siffror.";
    return mod10(compact.slice(2, 12)) || isExampleOrganizationNumber(compact.slice(2, 12)) ? "" : "Momsnumret stämmer inte. Kontrollera siffrorna.";
  }
  // A foreign postal code is written with its letters or country code; only digits means a Swedish one.
  return /^[\d\s]+$/.test(value) && value.replace(/\s/g, "").length !== 5 ? "Ett postnummer har fem siffror." : /\d/.test(value) ? "" : "Skriv postnumret med siffror.";
}

/** Refuses a new value that cannot be right; one that is stored already and not changed is let through. */
export function checkCompanyNumbers(stored: unknown, next: Record<string, unknown>) {
  const before = (stored && typeof stored === "object" ? stored : {}) as Record<string, unknown>;
  for (const key of CHECKED_COMPANY_KEYS) {
    const value = next[key];
    if (typeof value !== "string" || value.trim() === String(before[key] ?? "").trim()) continue;
    const message = companyNumberProblem(key, value);
    if (message) throw new z.ZodError([{ code: "custom", path: [key], message, input: undefined }]);
  }
}
