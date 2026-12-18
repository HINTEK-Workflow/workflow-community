import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { registrationAllowsEmail, setCompanyInvitees, setInvitedMembers, setRegistrationGate } from "@/lib/auth/registration-gate";
import { readLoginRule, setLoginRule, staySignedInList, type LoginRule } from "@/lib/auth/login-rule";
import type { Prisma } from "@prisma/client";
import { LOGIN_RULE_REFUSAL, loginRuleAllows } from "@/lib/auth/access";
import { recordRegistrationAcceptances, registrationDocuments } from "@/lib/legal";
import { formatOrgNumber, looksLikePersonalNumber, maskPersonalNumber, normalizePartyNumber } from "@/lib/kfid/org-number";
import { NEW_COMPANY_DISABLED_MODULES } from "@/lib/workflow/modules";
import { DEFAULT_REPORT_BRANDING } from "@/lib/kfid/report-branding";
import { BETA_TERMS_MISSING, INVITE_GONE, betaAcceptanceRefusal } from "@/lib/beta";
import { betaRulesNow, companyInvite, companyInviteSignInEmails, ensureBetaId, trialEndForNewCompany, useCompanyInvite } from "@/lib/beta-server";

// A new company starts in Cloud (2026-11-20, docs/beslut/local-cloud-och-hwf.md): with the trial where the
// installation sells Cloud, and on the installation's own server in the community edition (2026-10-03). The Local
// start of the price settings is gone (it was off since 2026-11-08); Local itself stays as a storage mode for existing
// companies. Async as before, so the callers are unchanged.
export const registrationStorageMode = async () => "HINTEK_CLOUD" as const;

// Skapa konto (2026-10-03): a company signs itself up – organisation number, company name, the person, one
// "jag har läst" checkbox and an optional yes to news. It starts in Cloud with the trial (2026-11-20). Only while
// "Tillåt nya konton" is on. The acceptances are stored against the exact document versions.

let checkedAt = 0;
/** The read under way, which every caller meanwhile waits for; `generation` drops a read made stale by registrationGateChanged. */
let reading: Promise<void> | null = null;
let generation = 0;
/** Whether a read has succeeded since the process started; until then the checks keep their closed defaults. */
let loaded = false;
/**
 * Whether the rules have been read at least once since the process started (#57, 2026-12-08). Until then a session must not be
 * judged by the closed defaults: lib/auth/config.ts then answers "not known now" (as when the database is away) instead of
 * refusing, so a restart whose first read fails never writes an empty token into the cookie – and the "Hålls inloggade" list,
 * read with the rule, is known before anyone's thirty days are judged by the ordinary hours.
 */
export const registrationGateLoaded = () => loaded;
/**
 * Reads "Tillåt nya konton" and "Vem får logga in" at most every 15 seconds and updates the access checks, so a person
 * who may no longer sign in loses an existing session, API key and MCP access at the next check.
 *
 * Utloggad efter omstart (2026-11-16): every caller waits for the read under way. Before, only the first request after a
 * start waited for the settings; requests arriving meanwhile were judged by the closed defaults, so everyone but the owner
 * was refused – and the session route then wrote an empty token into the cookie, a real sign-out. A read that fails keeps
 * the values last read (the administrator's own choice) and is tried again two seconds later; before the first good read
 * the checks stay closed, as before.
 */
export async function refreshRegistrationGate() {
  if (reading) return reading;
  if (Date.now() - checkedAt < 15_000) return;
  const mine = ++generation;
  const pending = readGate(mine).finally(() => { if (reading === pending) reading = null; });
  reading = pending;
  return pending;
}

async function readGate(mine: number) {
  const row = await prisma.systemSettings.findUnique({ where: { id: "global" }, select: { registrationOpen: true, loginAccess: true } }).catch(() => undefined);
  const rule = row === undefined ? null : readLoginRule(row?.loginAccess);
  // Only asked for where it decides anything: a chosen rule, or open registration, already says who may sign in.
  const invited = row === undefined || !rule ? null : rule.mode || row?.registrationOpen ? [] : await readInvitedMembers();
  // Bjud in kundföretag (0.98.0): the product administration's invitations decide whatever the rule; empty without ee/.
  const invitees = row === undefined || !rule ? null : await companyInviteSignInEmails();
  if (mine !== generation) return;
  if (row === undefined || !rule || invited === null) {
    if (!loaded) { setRegistrationGate(false); setInvitedMembers([]); }
    checkedAt = Date.now() - 13_000; // tried again in two seconds, not at every request while the database is away
    return;
  }
  setRegistrationGate(Boolean(row?.registrationOpen));
  setLoginRule(rule);
  setInvitedMembers(invited);
  // Invitations that cannot be read keep the addresses last read (none before the first good read: the set starts empty); the
  // rest still applies, so a missing table or a passing error never closes the installation.
  if (invitees) setCompanyInvitees(invitees);
  loaded = true;
  checkedAt = Date.now();
}

/** After an accepted invitation: the next access check reads again, so the new member need not wait for the 15 seconds. */
export function registrationGateChanged() { checkedAt = 0; reading = null; generation++; }

/**
 * The addresses of those who accepted an invitation and still are active members of an active company; null when unreadable.
 * The owner of a beta company (2026-12-02) is let in the same way, also when the address has left the beta testers list and
 * after the beta has ended, so the owner can always choose what happens to the company.
 */
async function readInvitedMembers(): Promise<string[] | null> {
  const rows = await prisma.$queryRaw<{ email: string }[]>`
    SELECT DISTINCT lower(u.email) AS email
    FROM "OrganizationInvitation" i
    JOIN "OrganizationMember" m ON m."organizationId" = i."organizationId" AND m."userId" = i."acceptedUserId" AND m."isActive" = true
    JOIN "User" u ON u.id = i."acceptedUserId" AND u."isActive" = true
    JOIN "Organization" o ON o.id = i."organizationId" AND o."isActive" = true
    WHERE i.status = 'ACCEPTED'
    UNION
    SELECT lower(u.email) AS email
    FROM "Organization" o
    JOIN "OrganizationMember" m ON m."organizationId" = o.id AND m.role = 'OWNER' AND m."isActive" = true
    JOIN "User" u ON u.id = m."userId" AND u."isActive" = true
    WHERE o."isActive" = true AND (o."betaSince" IS NOT NULL OR o."betaEndedAt" IS NOT NULL)
    LIMIT 20000`.catch(() => null);
  return rows ? rows.map((row) => row.email) : null;
}

/** The saved "Vem får logga in" (mode null = not chosen yet). */
export async function savedLoginRule(): Promise<LoginRule> {
  const row = await prisma.systemSettings.findUnique({ where: { id: "global" }, select: { loginAccess: true } });
  return readLoginRule(row?.loginAccess);
}

export async function saveLoginRule(rule: LoginRule) {
  // The old beta testers list (2026-12-02) is no longer read – the invitations replaced it (0.98.0) – but it is left in the
  // saved value as it was, so an earlier version still finds it after a rollback.
  const row = await prisma.systemSettings.findUnique({ where: { id: "global" }, select: { loginAccess: true } });
  const old = row?.loginAccess && typeof row.loginAccess === "object" && !Array.isArray(row.loginAccess) ? (row.loginAccess as Record<string, unknown>).beta : undefined;
  // Hålls inloggade (2026-12-05) is saved on its own (saveStaySignedIn); the rule keeps the list that is there.
  const stay = staySignedInList(row?.loginAccess && typeof row.loginAccess === "object" && !Array.isArray(row.loginAccess) ? (row.loginAccess as Record<string, unknown>).stay : undefined);
  const loginAccess = { mode: rule.mode, allow: rule.allow, block: rule.block, ...(stay.length ? { stay } : {}), ...(Array.isArray(old) ? { beta: old.filter((item): item is string => typeof item === "string") } : {}) };
  await prisma.systemSettings.upsert({ where: { id: "global" }, update: { loginAccess }, create: { id: "global", loginAccess } });
  setLoginRule(readLoginRule(loginAccess));
  checkedAt = Date.now();
}

/**
 * Hålls inloggade (2026-12-05, "Bara testagenterna"): the addresses whose sign-in lasts thirty days. Saved beside the rule
 * in the same value; everything else in it stays as it was.
 */
export async function saveStaySignedIn(addresses: string[]) {
  const row = await prisma.systemSettings.findUnique({ where: { id: "global" }, select: { loginAccess: true } });
  const saved = row?.loginAccess && typeof row.loginAccess === "object" && !Array.isArray(row.loginAccess) ? { ...(row.loginAccess as Record<string, unknown>) } : {};
  const stay = staySignedInList(addresses);
  if (stay.length) saved.stay = stay; else delete saved.stay;
  const loginAccess = saved as Prisma.InputJsonObject;
  await prisma.systemSettings.upsert({ where: { id: "global" }, update: { loginAccess }, create: { id: "global", loginAccess } });
  setLoginRule(readLoginRule(loginAccess));
  checkedAt = Date.now();
}

export async function registrationOpen() {
  const row = await prisma.systemSettings.findUnique({ where: { id: "global" }, select: { registrationOpen: true } });
  return Boolean(row?.registrationOpen);
}

export async function setRegistrationOpen(value: boolean) {
  await prisma.systemSettings.upsert({ where: { id: "global" }, update: { registrationOpen: value }, create: { id: "global", registrationOpen: value } });
  setRegistrationGate(value);
  checkedAt = Date.now();
}

export class RegistrationError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const companyInputSchema = z.object({
  // Aktiebolag eller annat företag, or enskild firma (2026-11-04): a sole trader signs up with its personal number in the same place.
  companyType: z.enum(["company", "soleTrader"]).default("company"),
  // Betatestare (2026-12-02): a beta tester may leave the number and the name empty; checkCompany decides from the invitation and
  // the beta rules (0.98.0), never the form. Otherwise the number and the name are required as before.
  organizationNumber: z.string().trim().max(20),
  companyName: z.string().trim().max(200),
  name: z.string().trim().min(2, "Ange ditt namn.").max(200).optional(),
  accepted: z.array(z.object({ id: z.string().max(60), contentHash: z.string().max(200) })).max(10),
  newsletter: z.boolean().default(false),
  address: z.string().trim().max(200).optional(),
  postalCode: z.string().trim().max(20).optional(),
  city: z.string().trim().max(100).optional(),
  // Optional at sign-up (2026-11-04): the person's own number; everything else a document needs is asked in Kom igång.
  phone: z.string().trim().max(40).optional(),
});
export type CompanyInput = z.infer<typeof companyInputSchema>;

/**
 * The documents a sign-up accepts: with the beta terms instead of the terms for an invited beta tester while that beta rule is
 * on (`betaTerms`). Refuses plainly when the beta terms are not published yet, never falling back on the terms.
 */
export async function documentsFor(betaTerms: boolean) {
  const documents = await registrationDocuments(await registrationStorageMode(), betaTerms);
  if (betaTerms && !documents.some((document) => document.type === "BETA")) throw new RegistrationError(409, BETA_TERMS_MISSING);
  return documents;
}

/**
 * Checks everything that does not need the person yet: open, a valid and unused number, the current documents.
 * Bjud in kundföretag (0.98.0, in place of the beta testers list): with `email` known, an address with an open invitation may
 * register although "Tillåt nya konton" is off; an invited beta tester follows the beta rules (the beta terms, the number
 * optional). Before Google has said who the person is (`email` null; the page sends the typed address when there is one) the
 * accepted documents tell which kind of sign-up it is, and registerAccount checks the Google address itself afterwards.
 */
export async function checkCompany(input: CompanyInput, email: string | null = null) {
  const betaIds = new Set((await registrationDocuments(await registrationStorageMode(), true)).filter((document) => document.type === "BETA").map((document) => document.id));
  const acceptedBeta = input.accepted.some((item) => betaIds.has(item.id));
  const invite = email ? await companyInvite(email) : null;
  const rules = await betaRulesNow();
  const beta = email ? Boolean(invite?.beta) : acceptedBeta;
  const betaTerms = email ? beta && rules.betaTerms : acceptedBeta;
  if (betaTerms && !betaIds.size) throw new RegistrationError(409, BETA_TERMS_MISSING);
  const mismatch = betaAcceptanceRefusal({ betaTerms, acceptedBeta });
  if (mismatch) throw new RegistrationError(409, mismatch);
  const invited = email ? Boolean(invite) : acceptedBeta;
  if (!invited && !(await registrationOpen())) throw new RegistrationError(403, "Nya konton kan inte skapas just nu.");
  // A beta tester may leave both empty (2026-12-02; while the rule is on, 0.98.0): the company is named after the invitation or the
  // person, and the number is asked for where it is needed (Företagsuppgifter, Kom igång, before a purchase).
  const optional = beta && rules.orgNumberOptional;
  const blankNumber = !input.organizationNumber;
  if (!optional && blankNumber) throw new RegistrationError(400, "Ange organisationsnumret.");
  if (!optional && input.companyName.length < 2) throw new RegistrationError(400, "Ange företagets namn.");
  if (input.companyName && input.companyName.length < 2) throw new RegistrationError(400, "Ange företagets namn.");
  // The refusals never repeat the number (a personal number is sensitive).
  const number = blankNumber ? "" : normalizePartyNumber(input.organizationNumber, input.companyType);
  if (number === null) throw new RegistrationError(400, input.companyType === "soleTrader"
    ? "Personnumret stämmer inte. Kontrollera siffrorna (ÅÅMMDD-NNNN)."
    : looksLikePersonalNumber(input.organizationNumber)
      ? "Det här är ett personnummer. Välj Enskild firma om du driver företaget som privatperson."
      : "Organisationsnumret stämmer inte. Kontrollera siffrorna (NNNNNN-NNNN).");
  const taken = number ? await prisma.$queryRaw<{ organizationId: string }[]>`
    SELECT "organizationId" FROM "WorkspaceSettings"
    WHERE regexp_replace(lower(coalesce(profile->>'organizationNumber', '')), '[^a-z0-9]', '', 'g') = ${number}
    LIMIT 1` : [];
  if (taken.length) throw new RegistrationError(409, "Företaget finns redan i Workflow. Be företagets administratör bjuda in dig.");
  const documents = await documentsFor(betaTerms);
  const accepted = new Set(input.accepted.map((item) => `${item.id}:${item.contentHash}`));
  if (!documents.every((document) => accepted.has(`${document.id}:${document.contentHash}`)))
    throw new RegistrationError(409, "Villkoren har ändrats sedan sidan öppnades. Ladda om sidan och kryssa i rutan igen.");
  return { number, documents, beta, invite, free: beta && rules.free };
}

/** Creates the company and its owner in one transaction. Returns the new user's id. */
export async function registerAccount(input: CompanyInput, person: { email: string; name: string; passwordHash?: string; emailVerified: boolean }) {
  const email = person.email.trim().toLowerCase();
  const { number, documents, beta, invite, free } = await checkCompany(input, email);
  if (!registrationAllowsEmail(email)) throw new RegistrationError(403, "Den här adressen kan inte registreras här.");
  checkedAt = 0;
  await refreshRegistrationGate();
  const mode = await registrationStorageMode();
  if (!loginRuleAllows(email)) throw new RegistrationError(403, LOGIN_RULE_REFUSAL);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(8216647)`;
    if (await tx.user.findUnique({ where: { email }, select: { id: true } }))
      throw new RegistrationError(409, "Det finns redan ett konto med den e-postadressen. Logga in i stället.");
    const again = number ? await tx.$queryRaw<{ organizationId: string }[]>`
      SELECT "organizationId" FROM "WorkspaceSettings"
      WHERE regexp_replace(lower(coalesce(profile->>'organizationNumber', '')), '[^a-z0-9]', '', 'g') = ${number} LIMIT 1` : [];
    if (again.length) throw new RegistrationError(409, "Företaget finns redan i Workflow. Be företagets administratör bjuda in dig.");
    const now = new Date();
    // Webb och inlägg is off from the start (2026-11-20); the admin turns it on under Arbetssätt.
    // An invited beta tester's company (2026-12-02; 0.98.0) is a beta company with the beta rules, until the beta ends.
    const companyName = input.companyName || invite?.companyName || person.name;
    // Provperiodens slut (0.99.3): a new Cloud company's own trial end from the length in force now; a beta company gets its trial
    // when the beta ends (lib/beta-server.ts setCompanyBeta). Null without ee/ and outside Cloud.
    const trialEndsAt = beta ? null : await trialEndForNewCompany(mode, now);
    const organization = await tx.organization.create({ data: { name: companyName, slug: `company-${randomUUID()}`, storageMode: mode, disabledModules: [...NEW_COMPANY_DISABLED_MODULES], wallet: { create: {} }, betaSince: beta ? now : null, trialEndsAt } });
    const user = await tx.user.create({ data: {
      email, name: person.name, passwordHash: person.passwordHash ?? null, role: "STAFF", isActive: true,
      emailVerifiedAt: person.emailVerified ? now : null, activeOrganizationId: organization.id,
      newsletterOptInAt: input.newsletter ? now : null,
    } });
    if (beta) await ensureBetaId(tx, organization.id);
    // Workflow's report colours from the start (färgregeln 2026-12-05), the same as the code's and the database's defaults.
    await tx.workspaceSettings.create({ data: {
      organizationId: organization.id, companyName, contactEmail: email,
      reportPrimary: DEFAULT_REPORT_BRANDING.primary, reportAccent: DEFAULT_REPORT_BRANDING.accent, reportSoft: DEFAULT_REPORT_BRANDING.soft,
      profile: { companyType: input.companyType, organizationNumber: number ? formatOrgNumber(number) : "", contactName: person.name, email, address: input.address ?? "", postalCode: input.postalCode ?? "", city: input.city ?? "", phone: input.phone ?? "" },
    } });
    await tx.organizationMember.create({ data: { organizationId: organization.id, userId: user.id, role: "OWNER" } });
    // The invitation is used now (Konto skapat); one revoked or run out meanwhile stops the sign-up, and nothing is saved.
    if (invite && !(await useCompanyInvite(tx, { email, organizationId: organization.id, userId: user.id, now }))) throw new RegistrationError(409, INVITE_GONE);
    // The guide opens by itself at the first sign-in (Kom igång, 2026-10-03).
    await tx.userPreferences.create({ data: { userId: user.id, data: { tours: { setupPending: now.toISOString() } } } });
    await recordRegistrationAcceptances(tx, { userId: user.id, organizationId: organization.id, documents });
    await tx.administrationEvent.create({ data: {
      actorId: user.id, organizationId: organization.id, action: "self_registration",
      detail: `Kontot skapades av ${email} (${person.passwordHash ? "e-post och lösenord" : "Google"})${beta ? ` som inbjuden betatestare, betaföretag${free ? " (gratis, ingen betalning)" : ""}` : invite ? " efter inbjudan" : ""}, ${!number ? "utan organisationsnummer (lämnas senare)" : input.companyType === "soleTrader" ? `enskild firma, personnummer ${maskPersonalNumber(number)}` : `organisationsnummer ${formatOrgNumber(number)}`}. Godkände: ${documents.map((document) => `${document.title} version ${document.version}`).join(", ") || "inga publicerade villkor"}.${input.newsletter ? " Ja till nyhetsutskick." : ""}`,
    } });
    return user.id;
  });
}

// ---------- Google: the company details wait in a short-lived, signed cookie while the person signs in with Google ----------
export const REGISTRATION_COOKIE = "wf-register";
const sign = (payload: string) => createHmac("sha256", env.AUTH_SECRET).update(`register:${payload}`).digest("base64url");

export function createRegistrationIntent(input: CompanyInput) {
  const payload = Buffer.from(JSON.stringify({ ...input, exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url");
  return { value: `${payload}.${sign(payload)}`, maxAge: 900 };
}

export function readRegistrationIntent(value: string | undefined): CompanyInput | null {
  const [payload, signature] = (value ?? "").split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as CompanyInput & { exp: number };
    if (data.exp * 1000 < Date.now()) return null;
    return companyInputSchema.parse(data);
  } catch { return null; }
}
