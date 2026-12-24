import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { keyRing } from "@/lib/security/key-ring";
import { clientIp } from "@/lib/security/client-ip";
import { coarseClient, ipHash, type SecurityEventType } from "@/lib/security/security-log-core";
import { sendSecurityNotice } from "@/lib/security/security-notice";
import { pruneSecurityEvents } from "@/lib/traceability/retention-server";
import { ACTIVITY_PAGE, activitySince, activityWords, actorName, EMPTY_ACTIVITY_QUERY, hasWord, type ActivityPage, type ActivityQuery } from "@/lib/activity-log/model";
import { securityDetailText, securityMatches, securityTypeLabel } from "@/lib/activity-log/security-words";
import { pageAnswer, pageRequest, type PageRequest } from "@/lib/paged-list";

export { SECURITY_EVENT_TYPES, type SecurityEventType } from "@/lib/security/security-log-core";

type HeaderSource = Headers | Record<string, string | string[] | undefined>;

// The current secret of the key ring (2026-10-25): an address's hash changes with a rotation, as it does each new year.
const secret = () => keyRing().current;

/**
 * The caller's address and browser, minimised. The IP goes through lib/security/client-ip.ts (the one place that
 * decides which proxy headers to trust) and is stored only as a keyed hash.
 */
export function requestFingerprint(headers: HeaderSource | null | undefined, now = new Date()) {
  if (!headers) return { client: "", ipHash: null as string | null };
  const userAgent = headers instanceof Headers ? headers.get("user-agent") : (([] as (string | undefined)[]).concat(headers["user-agent"])[0] ?? null);
  return { client: coarseClient(userAgent), ipHash: ipHash(clientIp(headers), secret(), now) };
}

export type SecurityEventInput = {
  type: SecurityEventType;
  userId?: string | null;
  actorId?: string | null;
  /** Only for company events: API keys, the company's rule and an admin's sign-out of a member. */
  organizationId?: string | null;
  /** Installation-level, visible to the superadmin. Unset: true when the person is a superadmin. */
  platform?: boolean;
  /** Fixed words from the code only, never free text from a person. */
  detail?: string;
  headers?: HeaderSource | null;
};

/**
 * Writes one event. Never throws: a log that cannot be written must not stop a sign-in. A change of the person's own ways to sign
 * in is also told by e-mail (lib/security/security-notice.ts); the answer never waits for the mail server.
 */
export async function recordSecurityEvent(input: SecurityEventInput) {
  void sendSecurityNotice({ type: input.type, userId: input.userId, actorId: input.actorId, client: requestFingerprint(input.headers).client, at: new Date() });
  try {
    const platform = input.platform ?? (input.userId
      ? (await prisma.user.findUnique({ where: { id: input.userId }, select: { role: true } }))?.role === "SUPERADMIN"
      : false);
    const fingerprint = requestFingerprint(input.headers);
    await prisma.securityEvent.create({ data: {
      type: input.type, userId: input.userId ?? null, actorId: input.actorId ?? null, organizationId: input.organizationId ?? null,
      platform, client: fingerprint.client, ipHash: fingerprint.ipHash, detail: (input.detail ?? "").slice(0, 120),
    } });
  } catch (error) {
    console.warn(`Security log could not be written (${input.type}, ${error instanceof Error ? error.name : "Unknown"}).`);
  }
}

const select = { id: true, type: true, userId: true, actorId: true, client: true, detail: true, createdAt: true } as const;
const nameOf = (user: { name: string | null; email: string }) => user.name || user.email;

/**
 * A page of a security log (2026-12-14: search and filters over the whole log, not over the rows already read). `scope` is
 * what the viewer may see and always stands beside the choices (AND), so no choice reaches outside it; `names` are the people the
 * viewer may already see – nobody else is named, found by name or offered in the filter. The search finds what is shown: the
 * type's name and the detail in words (the log holds only fixed words, so its different types and details are few), the browser
 * and the names.
 */
async function logPage(scope: Prisma.SecurityEventWhereInput, names: ReadonlyMap<string, string>, query: ActivityQuery, page: PageRequest, people = true): Promise<ActivityPage> {
  const since = activitySince(query.period);
  const filters: Prisma.SecurityEventWhereInput[] = [scope];
  if (query.type) filters.push({ type: query.type });
  if (query.person) filters.push(names.has(query.person) ? { OR: [{ userId: query.person }, { actorId: query.person }] } : { id: { in: [] } });
  if (since) filters.push({ createdAt: { gte: since } });
  const words = activityWords(query.q);
  if (words.length) {
    const kinds = await prisma.securityEvent.groupBy({ by: ["type", "detail"], where: { AND: [...filters] } });
    for (const word of words) {
      const ids = [...names].filter(([, name]) => hasWord(name, word)).map(([id]) => id);
      filters.push({ OR: [...securityMatches(kinds, word), { client: { contains: word, mode: "insensitive" } }, { userId: { in: ids } }, { actorId: { in: ids } }] });
    }
  }
  const where = { AND: filters } satisfies Prisma.SecurityEventWhereInput;
  const [rows, total, types] = await Promise.all([
    prisma.securityEvent.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: page.skip, take: page.take, select }),
    prisma.securityEvent.count({ where }),
    page.skip ? null : prisma.securityEvent.groupBy({ by: ["type"], where: scope }),
  ]);
  const items = rows.map((row) => ({
    // The keyed IP hash never leaves the server; it is there for investigating a series of tries.
    id: row.id, title: securityTypeLabel(row.type), detail: securityDetailText(row.type, row.detail), client: row.client, at: row.createdAt.toISOString(),
    person: row.userId ? names.get(row.userId) ?? "Borttagen användare" : null,
    actor: row.actorId !== row.userId ? actorName(row.actorId, names) : null,
  }));
  const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, "sv");
  return { ...pageAnswer(items, page), total, ...(types ? {
    types: types.map(({ type }) => ({ value: type, label: securityTypeLabel(type) })).sort(byLabel),
    people: people ? [...names].map(([value, label]) => ({ value, label })).sort(byLabel) : [],
  } : {}) };
}
const firstPage = () => pageRequest(null, ACTIVITY_PAGE);

/** Min säkerhetslogg: the person's own events, newest first. */
export async function personalSecurityLog(userId: string, query: ActivityQuery = EMPTY_ACTIVITY_QUERY, page: PageRequest = firstPage()) {
  const actors = await prisma.securityEvent.groupBy({ by: ["actorId"], where: { userId, actorId: { not: null } } });
  const people = await prisma.user.findMany({ where: { id: { in: actors.flatMap((row) => row.actorId && row.actorId !== userId ? [row.actorId] : []) } }, select: { id: true, name: true, email: true } });
  const log = await logPage({ userId }, new Map(people.map((user) => [user.id, nameOf(user)] as const)), query, page, false);
  // Every row is the person's own: the name on each would say nothing.
  return { ...log, items: log.items.map((item) => ({ ...item, person: null })) };
}

/**
 * The company's security log for its admin: the company's own events, and the personal events (sign-ins, two-factor,
 * password, sessions) of its current members from the day they joined – never anything from before, never another
 * company's events, never people who are not members.
 */
export async function companySecurityLog(organizationId: string, query: ActivityQuery = EMPTY_ACTIVITY_QUERY, page: PageRequest = firstPage()) {
  const members = await prisma.organizationMember.findMany({ where: { organizationId }, select: { userId: true, createdAt: true, user: { select: { name: true, email: true } } } });
  return logPage({ OR: [
    { organizationId },
    ...members.map((member) => ({ organizationId: null, userId: member.userId, createdAt: { gte: member.createdAt } })),
  ] }, new Map(members.map((member) => [member.userId, nameOf(member.user)] as const)), query, page);
}

/**
 * The superadmin's view: installation-level events only (superadmin accounts and the installation's rules) – metadata,
 * never a customer's members or business data.
 */
export async function platformSecurityLog(query: ActivityQuery = EMPTY_ACTIVITY_QUERY, page: PageRequest = firstPage()) {
  const people = await prisma.user.findMany({ where: { role: "SUPERADMIN" }, select: { id: true, name: true, email: true } });
  return logPage({ platform: true }, new Map(people.map((user) => [user.id, nameOf(user)] as const)), query, page);
}

/**
 * Nightly: events older than their retention, and session rows ended or unused for longer than a session can live + 30 days.
 * Spårbarhet (K3, 2026-11-27): the log is chained, so its rows leave through the chain's retention (lib/traceability/
 * retention-server.ts): a person's events without a company after 12 months, a company's after the company's log retention.
 */
export async function pruneSecurityLog(now = new Date(), sessionMaxAgeHours = env.SESSION_MAX_AGE_HOURS, options: { dryRun?: boolean } = {}) {
  const sessionsBefore = new Date(now.getTime() - (sessionMaxAgeHours * 3600_000 + 30 * 86_400_000));
  const securityEvents = await pruneSecurityEvents(now, { dryRun: options.dryRun });
  const sessionsWhere = { OR: [{ revokedAt: { lt: new Date(now.getTime() - 30 * 86_400_000) } }, { lastSeenAt: { lt: sessionsBefore } }] } satisfies Prisma.UserSessionWhereInput;
  // Passkey ceremonies never finished (2026-10-11); they expire after five minutes.
  const challengesWhere = { expiresAt: { lt: now } } satisfies Prisma.WebAuthnChallengeWhereInput;
  // Operatörernas inloggningar (2026-10-30): a row lives at most 24 hours; it goes 30 days after it started (counted with the sessions).
  const operatorWhere = { createdAt: { lt: new Date(now.getTime() - 31 * 86_400_000) } } satisfies Prisma.OperatorSessionWhereInput;
  // Torrkörning (T5, 2026-10-24): the same rows counted, nothing deleted.
  const [userSessions, passkeyChallenges, operatorSessions] = options.dryRun ? await Promise.all([
    prisma.userSession.count({ where: sessionsWhere }), prisma.webAuthnChallenge.count({ where: challengesWhere }), prisma.operatorSession.count({ where: operatorWhere }),
  ]) : (await Promise.all([
    prisma.userSession.deleteMany({ where: sessionsWhere }), prisma.webAuthnChallenge.deleteMany({ where: challengesWhere }), prisma.operatorSession.deleteMany({ where: operatorWhere }),
  ])).map((result) => result.count);
  return { securityEvents, sessions: userSessions + operatorSessions, passkeyChallenges };
}
