/**
 * Addresses that never get mail (2026-12-03): every address on the reserved top-level domain .invalid (RFC 6761), where
 * the made-up addresses of the tests, the QA identities and the test agent Dot's company live (example.invalid,
 * role-test.invalid). Such a domain can never exist, so nothing real is lost; the guard keeps a made-up address from ever
 * reaching the mail server, whatever sends it. Pure: lib/mail/mailer.ts applies it to every mail Workflow sends.
 */
export const NEVER_MAILED_DOMAIN = "invalid";

/** The address part of "Name <a@b>" or "a@b", in small letters. */
export function mailAddressOf(value: string): string {
  const inner = /<([^<>]*)>\s*$/.exec(value);
  return (inner ? inner[1] : value).trim().toLowerCase();
}

/** True when the address is on .invalid (example.invalid, any.example.invalid, role-test.invalid …). */
export function neverMailed(value: string): boolean {
  const address = mailAddressOf(value);
  const at = address.lastIndexOf("@");
  if (at < 0) return false;
  const domain = address.slice(at + 1).replace(/\.+$/, "");
  return domain === NEVER_MAILED_DOMAIN || domain.endsWith(`.${NEVER_MAILED_DOMAIN}`);
}

/** The recipients that may get the mail: the receiver unless it is never mailed, and the copies that may be. */
export function deliverableRecipients(to: string, bcc: readonly string[] = []): { to: string | null; bcc: string[]; held: number } {
  const keptTo = neverMailed(to) ? null : to;
  const keptBcc = bcc.filter((address) => !neverMailed(address));
  return { to: keptTo, bcc: keptBcc, held: (keptTo ? 0 : 1) + bcc.length - keptBcc.length };
}
