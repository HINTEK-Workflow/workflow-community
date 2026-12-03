// "Tillåt nya konton" (2026-10-03): whether the installation is open to everyone with an account, not only the
// owner and the pilot list. The value lives in the database (lib/auth/registration.ts reads it); this module only holds
// the last value read, so the synchronous access checks can use it without a database import.

let open = false;

export const registrationGateOpen = () => open;
export function setRegistrationGate(value: boolean) { open = value; }

/**
 * Invited members (lib/auth/registration.ts reads them): those who accepted an invitation and still are active members of an
 * active company. They may sign in although the installation is closed to everyone else: being let in by a company's admin is
 * not self-registration, and nothing here lets anyone create an account.
 */
let invitedMembers: ReadonlySet<string> = new Set();
export const isInvitedMember = (email: string) => invitedMembers.has(email.trim().toLowerCase());
export function setInvitedMembers(emails: Iterable<string>) { invitedMembers = new Set([...emails].map((email) => email.trim().toLowerCase())); }

/**
 * Bjud in kundföretag (0.98.0; in place of the beta testers list): the addresses the product administration's invitations let in
 * whatever "Vem får logga in" says – an open invitation (so its account can be created), and the owner of a company created from
 * one while both are active. Read with the other values (lib/auth/registration.ts); always empty without ee/.
 */
let companyInvitees: ReadonlySet<string> = new Set();
export const isCompanyInvitee = (email: string) => companyInvitees.has(email.trim().toLowerCase());
export function setCompanyInvitees(emails: Iterable<string>) { companyInvitees = new Set([...emails].map((email) => email.trim().toLowerCase())); }

/** On a loopback test instance only synthetic addresses may register or sign in this way; never a real identity. */
export function registrationAllowsEmail(email: string, appUrl = process.env.APP_URL ?? "") {
  let loopback = false;
  try { loopback = ["localhost", "127.0.0.1", "::1"].includes(new URL(appUrl).hostname); } catch { loopback = true; }
  return loopback ? /\.invalid$/i.test(email.trim()) : true;
}
