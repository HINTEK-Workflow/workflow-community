import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/errors";
import { openCompanyKey, sealCompanyKey } from "@/lib/integrations/company-keys";
import { ConnectorRequestError, type ConnectorDefinition, type ConnectorValues } from "./definition";
import { authorizationUrl, clientOf, codeChallenge, OAUTH_LIMITS, oauthOf, requestToken, stateHash, type TokenSet } from "./oauth";
import { logRun, type RunSource } from "./run-log";
import type { RunTransport } from "./run";

/**
 * OAuth 2-token för ett företags koppling (Integrationsmotorn Del 2, 2026-12-20): where the tokens of ./oauth.ts are kept.
 *
 * - Sealed like the keys: the access token, the refresh token and the PKCE verifier of a sign-in in progress are each sealed with the
 *   company's own data key, bound to the company, the activation and what it is (`connector:<activation>:oauth:<part>`). They are
 *   stored in the activation's `oauth` column and never returned to a page, logged or exported. A page is told only whether the
 *   connection is signed in and when the token runs out (oauthView).
 * - The company's own: every read and write names the company (`where: { id, organizationId }`).
 * - Renewed on the server: a token is fetched or renewed just before a call that needs it, one at a time per connection in this
 *   process. A renewal the other system refuses clears the tokens, and the admin connects again.
 * - The code flow's answer is accepted only with a single-use state this person started in this company within ten minutes.
 */
type Stored = {
  access?: string; refresh?: string; expiresAt?: string | null; obtainedAt?: string; scope?: string | null;
  pending?: { stateHash: string; verifier: string; userId: string; expiresAt: string };
};
export type OAuthRow = { id: string; organizationId: string; templateId: string; oauth: unknown };
export type OAuthActor = { userId: string; organizationId: string };

const storedOf = (value: unknown): Stored => (value && typeof value === "object" && !Array.isArray(value) ? value as Stored : {});
const keyId = (activationId: string, part: "access" | "refresh" | "verifier") => `connector:${activationId}:oauth:${part}`;
const write = (row: OAuthRow, next: Stored) =>
  prisma.connectorActivation.updateMany({ where: { id: row.id, organizationId: row.organizationId }, data: { oauth: Object.keys(next).length ? next as unknown as Prisma.InputJsonValue : Prisma.DbNull } });

/** Whether a stored access token can still be used at `now`. */
function usable(stored: Stored, now: number) {
  if (!stored.access) return false;
  if (stored.expiresAt) return new Date(stored.expiresAt).getTime() - OAUTH_LIMITS.marginMs > now;
  return stored.obtainedAt ? new Date(stored.obtainedAt).getTime() + OAUTH_LIMITS.unknownLifeMs > now : false;
}

/** What a page may know about the sign-in: never a token, only whether there is one and when it runs out. */
export function oauthView(definition: ConnectorDefinition, value: unknown): { grant: "client_credentials" | "authorization_code"; connected: boolean; expiresAt: string | null; obtainedAt: string | null } | null {
  const auth = oauthOf(definition);
  if (!auth) return null;
  const stored = storedOf(value);
  // The code flow is signed in while there is a refresh token (or a token still running); client credentials need no sign-in by a person.
  const connected = auth.grant === "authorization_code" ? Boolean(stored.refresh || usable(stored, Date.now())) : Boolean(stored.access);
  return { grant: auth.grant, connected, expiresAt: stored.access ? stored.expiresAt ?? null : null, obtainedAt: stored.access ? stored.obtainedAt ?? null : null };
}

/** Seals and stores a token answer. A renewal that gives no new refresh token keeps the one there is. */
async function keep(row: OAuthRow, token: TokenSet, previous: Stored, now: number): Promise<void> {
  const next: Stored = {
    access: await sealCompanyKey(row.organizationId, keyId(row.id, "access"), token.accessToken),
    expiresAt: token.expiresAt?.toISOString() ?? null, obtainedAt: new Date(now).toISOString(), scope: token.scope ?? previous.scope ?? null,
  };
  if (token.refreshToken) next.refresh = await sealCompanyKey(row.organizationId, keyId(row.id, "refresh"), token.refreshToken);
  else if (previous.refresh) next.refresh = previous.refresh;
  await write(row, next);
}

/** Removes the connection's tokens (and a sign-in in progress): after a new key, a new version, Koppla från or a refused renewal. */
export async function clearOAuth(row: OAuthRow): Promise<void> {
  await write(row, {});
}

const inFlight = new Map<string, Promise<string>>();

/**
 * The access token for one call, opened on the server for that call only. Uses the stored one while it runs, otherwise fetches
 * (client credentials) or renews (the code flow) it and stores the new one sealed. `force`: the other system just refused the
 * stored token (401), so a new one is fetched whatever the clock says. Throws ApiError with a plain text when no token can be had.
 */
export async function accessToken(row: OAuthRow, definition: ConnectorDefinition, values: ConnectorValues, options: { force?: boolean; transport?: RunTransport; source: RunSource; now?: () => number }): Promise<string> {
  const auth = oauthOf(definition);
  if (!auth) throw new ApiError(409, "Kopplingen loggar inte in med OAuth 2.");
  const now = options.now ?? Date.now;
  const open = (part: "access" | "refresh", cipher: string) => openCompanyKey(row.organizationId, keyId(row.id, part), cipher).catch(() => { throw new ApiError(409, "Den sparade inloggningen kan inte läsas. Anslut kopplingen igen."); });
  const current = async () => {
    const fresh = await prisma.connectorActivation.findFirst({ where: { id: row.id, organizationId: row.organizationId }, select: { oauth: true } });
    return storedOf(fresh?.oauth);
  };
  const first = storedOf(row.oauth);
  if (!options.force && usable(first, now())) return open("access", first.access!);
  // One fetch at a time per connection: a second caller waits for the first one's token instead of spending the refresh token twice.
  const running = inFlight.get(row.id);
  if (running) return running;
  const work = (async () => {
    const stored = await current();
    if (!options.force && usable(stored, now())) return open("access", stored.access!);
    if (auth.grant === "authorization_code" && !stored.refresh) throw new ApiError(409, "Kopplingen är inte ansluten. Tryck Anslut och logga in hos tjänsten.");
    const grant = auth.grant === "client_credentials" ? { type: "client_credentials" as const } : { type: "refresh_token" as const, refreshToken: await open("refresh", stored.refresh!) };
    const result = await requestToken({ definition, values, grant, transport: options.transport, now });
    await logRun({ organizationId: row.organizationId, templateId: row.templateId, operationId: "oauth", kind: "token", via: options.source.via, actorId: options.source.actorId, ok: result.ok, status: result.status, outcome: result.outcome, durationMs: result.durationMs });
    if (!result.ok) {
      // A sign-in the other system no longer takes is not kept: the admin connects again, and nothing stale is ever sent.
      if (result.relogin) await write(row, stored.pending ? { pending: stored.pending } : {});
      throw new ApiError(result.relogin ? 409 : 502, result.message);
    }
    await keep(row, result.token, stored, now());
    return result.token.accessToken;
  })();
  inFlight.set(row.id, work);
  try { return await work; } finally { inFlight.delete(row.id); }
}

/**
 * Anslut (the code flow): a single-use state and a PKCE verifier for this person in this company, and the address the admin's
 * browser goes to. Only the state's hash and the sealed verifier are stored, for ten minutes.
 */
export async function startAuthorization(actor: OAuthActor, row: OAuthRow, definition: ConnectorDefinition, values: ConnectorValues, redirectUri: string): Promise<{ url: string }> {
  const auth = oauthOf(definition);
  if (!auth || auth.grant !== "authorization_code") throw new ApiError(409, "Kopplingen ansluts inte genom inloggning hos tjänsten.");
  let clientId: string;
  try { clientId = clientOf(definition, auth, values).id; } catch (error) {
    if (error instanceof ConnectorRequestError) throw new ApiError(400, error.message);
    throw error;
  }
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const stored = storedOf(row.oauth);
  await write(row, { ...stored, pending: { stateHash: stateHash(state), verifier: await sealCompanyKey(row.organizationId, keyId(row.id, "verifier"), verifier), userId: actor.userId, expiresAt: new Date(Date.now() + OAUTH_LIMITS.stateMs).toISOString() } });
  return { url: authorizationUrl(auth, { clientId, redirectUri, state, codeChallenge: codeChallenge(verifier) }) };
}

export type OAuthCallbackResult = "connected" | "denied" | "expired" | "failed";
const STATE = /^[A-Za-z0-9_-]{20,200}$/;
const CODE = /^[\x21-\x7e]{1,2000}$/;

/** The company's activation whose sign-in in progress has this state, or null. The company is always part of the question. */
export async function pendingActivation(organizationId: string, state: string | null) {
  if (!state || !STATE.test(state)) return null;
  return prisma.connectorActivation.findFirst({ where: { organizationId, oauth: { path: ["pending", "stateHash"], equals: stateHash(state) } } });
}

/**
 * The other system's answer to Anslut. The state is spent whatever happens; the code is exchanged only when this person started
 * the sign-in in this company and the ten minutes have not passed. Neither the code nor the state is stored or logged.
 */
export async function completeAuthorization(actor: OAuthActor, row: OAuthRow, definition: ConnectorDefinition, values: ConnectorValues, input: { code: string | null; error: string | null; redirectUri: string }, transport?: RunTransport): Promise<OAuthCallbackResult> {
  const stored = storedOf(row.oauth);
  const pending = stored.pending;
  const rest: Stored = { ...stored };
  delete rest.pending;
  await write(row, rest);
  if (!pending || pending.userId !== actor.userId || new Date(pending.expiresAt).getTime() < Date.now()) return "expired";
  if (input.error || !input.code) return "denied";
  if (!CODE.test(input.code)) return "failed";
  let codeVerifier: string;
  try { codeVerifier = await openCompanyKey(row.organizationId, keyId(row.id, "verifier"), pending.verifier); } catch { return "failed"; }
  const result = await requestToken({ definition, values, grant: { type: "authorization_code", code: input.code, redirectUri: input.redirectUri, codeVerifier }, transport });
  await logRun({ organizationId: row.organizationId, templateId: row.templateId, operationId: "oauth", kind: "token", via: "person", actorId: actor.userId, ok: result.ok, status: result.status, outcome: result.outcome, durationMs: result.durationMs });
  if (!result.ok) return "failed";
  await keep(row, result.token, rest, Date.now());
  return "connected";
}
