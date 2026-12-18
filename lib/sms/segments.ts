/**
 * SMS-delar (2026-12-01): how many parts a text is charged as, counted before sending. GSM 03.38 (å, ä, ö, é, Ä, Ö,
 * Å … are in it): 160 characters in one SMS, 153 per part when longer; the extension characters (€ [ ] { } \ ~ ^ |) count
 * twice. Any other character (emoji, many accented letters) makes the whole text UCS-2: 70 in one, 67 per part.
 * The providers' own count (46elks returns `parts`) wins when it is given; this is used where the provider does not say.
 */
const GSM_BASIC = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXTENDED = "^{}\\[~]|€\f";
const BASIC = new Set([...GSM_BASIC]);
const EXTENDED = new Set([...GSM_EXTENDED]);

export type SmsEncoding = "GSM" | "UCS2";
export type SmsCount = { encoding: SmsEncoding; length: number; parts: number };

export function countSms(text: string): SmsCount {
  const chars = [...text];
  if (chars.every((char) => BASIC.has(char) || EXTENDED.has(char))) {
    const length = chars.reduce((sum, char) => sum + (EXTENDED.has(char) ? 2 : 1), 0);
    return { encoding: "GSM", length, parts: length === 0 ? 1 : length <= 160 ? 1 : Math.ceil(length / 153) };
  }
  // UCS-2 counts UTF-16 code units: an emoji is two.
  const length = text.length;
  return { encoding: "UCS2", length, parts: length <= 70 ? 1 : Math.ceil(length / 67) };
}

/** The longest text of `parts` parts in the text's own encoding, ending with "..." (… is not a GSM character). */
export function shortenToParts(text: string, parts = 1): string {
  if (countSms(text).parts <= parts) return text;
  let out = text;
  while (out.length > 1 && countSms(`${out}...`).parts > parts) out = out.slice(0, -1);
  return `${out.trimEnd()}...`;
}
