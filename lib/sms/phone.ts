/**
 * Mobilnummer i E.164 (SMS, 2026-12-01): every number is kept and sent as +<landsnummer><nummer>, 8–15 digits after
 * the plus. A Swedish number written the usual way (070-123 45 67) becomes +46701234567; 0046… and 46… with a plus become the
 * same. Pure, so the settings page, the server and the tests read the same rule. A number is never written to a log.
 */
export const DEFAULT_COUNTRY_CODE = "46";

/** The number in E.164, or null when it cannot be one. `defaultCountry` is used for a number written with a leading 0. */
export function normalizeE164(raw: string | null | undefined, defaultCountry = DEFAULT_COUNTRY_CODE): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 32) return null;
  // Only digits and the usual separators; letters or anything else is not a phone number.
  if (!/^[+\d\s\-().]+$/.test(trimmed)) return null;
  const plus = trimmed.startsWith("+");
  if (trimmed.indexOf("+", 1) !== -1) return null;
  let digits = trimmed.replace(/\D/g, "");
  if (plus) {
    // +46 (0)70… – a national 0 written after the country code is dropped.
    if (digits.startsWith(`${defaultCountry}0`) && /\(0\)/.test(trimmed)) digits = defaultCountry + digits.slice(defaultCountry.length + 1);
  } else if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = defaultCountry + digits.slice(1);
  else return null;
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  return `+${digits}`;
}

/** Whether a stored value is already a valid E.164 number. */
export const isE164 = (value: string | null | undefined) => typeof value === "string" && /^\+[1-9]\d{7,14}$/.test(value);

/** The number as the person sees it on their own page: the last digits only elsewhere (never in a log or to an admin). */
export const phoneTail = (e164: string) => `…${e164.slice(-2)}`;
