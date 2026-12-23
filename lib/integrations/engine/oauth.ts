import { createHash } from "node:crypto";
import { ConnectorRequestError, endpointProblem, LIMITS, type ConnectorAuth, type ConnectorDefinition, type ConnectorValues } from "./definition";
import { networkOutcome, networkText, transportOf, type RunOutcome, type RunTransport } from "./run";

/**
 * OAuth 2 som inloggning (Integrationsmotorn Del 2, 2026-12-20): how a connection whose definition says `auth.type: "oauth2"`
 * gets its token. Two flows and nothing else:
 *
 * - client credentials: the server asks the token address for a token with the company's client id and secret;
 * - the code flow: the company's admin signs in at the other system once (PKCE with S256, a single-use state), the server exchanges
 *   the code and renews the token with the refresh token after that.
 *
 * The token request goes out under the same network rules as every call of the engine (./run.ts: https to a public address, the
 * address checked when the connection is made, no redirects, a time and a size limit). The client secret and the tokens are used
 * here and nowhere else: never in an address, never in a message, never in a log line. What the other system writes in an error is
 * never passed on – only the status and one of the fixed texts below. Where the tokens are kept, sealed, is ./oauth-store.ts.
 *
 * No database here: the functions take the values and a transport, so the tests drive them without a network.
 */
export type OAuthAuth = Extract<ConnectorAuth, { type: "oauth2" }>;
export type TokenSet = {
  accessToken: string;
  refreshToken: string | null;
  /** When the access token stops working; null when the other system did not say. */
  expiresAt: Date | null;
  scope: string | null;
};
export type TokenGrant =
  | { type: "client_credentials" }
  | { type: "authorization_code"; code: string; redirectUri: string; codeVerifier: string }
  | { type: "refresh_token"; refreshToken: string };
export type TokenResult =
  | { ok: true; status: number; outcome: "ok"; durationMs: number; token: TokenSet }
  /** `relogin`: the other system no longer accepts the sign-in (the refresh token or the code): a person must connect again. */
  | { ok: false; status: number | null; outcome: Exclude<RunOutcome, "ok">; durationMs: number; message: string; relogin: boolean };

export const OAUTH_LIMITS = {
  tokenLength: 8_192,
  responseBytes: 65_536,
  timeoutMs: 15_000,
  /** A token is renewed this long before it stops working. */
  marginMs: 60_000,
  /** How long a token is used when the other system did not say how long it lasts. */
  unknownLifeMs: 30 * 60_000,
  /** The single-use state of a sign-in in progress. */
  stateMs: 10 * 60_000,
} as const;

const CONTROL = /[\u0000-\u001f\u007f]/;
const TOKEN = /^[\x21-\x7e]+$/;

export const oauthOf = (definition: ConnectorDefinition): OAuthAuth | null => (definition.auth.type === "oauth2" ? definition.auth : null);

/** The client id and secret out of the company's values; the id may be a text field or a secret one. */
export function clientOf(definition: ConnectorDefinition, auth: OAuthAuth, values: ConnectorValues): { id: string; secret: string } {
  const idField = definition.fields.find((item) => item.id === auth.clientId);
  const id = idField?.kind === "secret" ? values.secrets[auth.clientId] : values.settings[auth.clientId];
  const secret = values.secrets[auth.clientSecret];
  if (!id || !secret) throw new ConnectorRequestError("Klient-id eller klienthemlighet saknas. Fyll i dem och spara först.");
  if (CONTROL.test(id) || CONTROL.test(secret)) throw new ConnectorRequestError("Klient-id eller klienthemligheten har otillåtna tecken.");
  return { id, secret };
}

/** PKCE: the challenge of a verifier (S256). */
export const codeChallenge = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");
/** The hash a state is stored as; the state itself is only ever in the person's browser on its way back. */
export const stateHash = (state: string) => createHash("sha256").update(state).digest("hex");

/** Where the admin's browser is sent to sign in. Holds the client id, never the secret. */
export function authorizationUrl(auth: OAuthAuth, input: { clientId: string; redirectUri: string; state: string; codeChallenge: string }): string {
  if (auth.grant !== "authorization_code" || !auth.authorizeUrl || endpointProblem(auth.authorizeUrl)) throw new ConnectorRequestError("Kopplingen har ingen adress för inloggning.");
  const url = new URL(auth.authorizeUrl);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  if (auth.scope) url.searchParams.set("scope", auth.scope);
  if (auth.audience) url.searchParams.set("audience", auth.audience);
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

/** The token request: a form to the definition's token address, the client signed in as the definition says. Pure. */
export function tokenRequest(auth: OAuthAuth, client: { id: string; secret: string }, grant: TokenGrant): { url: URL; headers: Record<string, string>; body: string } {
  const problem = endpointProblem(auth.tokenUrl);
  if (problem) throw new ConnectorRequestError(`Tokenadressen kan inte användas: ${problem}`);
  const form = new URLSearchParams();
  form.set("grant_type", grant.type);
  if (grant.type === "authorization_code") { form.set("code", grant.code); form.set("redirect_uri", grant.redirectUri); form.set("code_verifier", grant.codeVerifier); }
  if (grant.type === "refresh_token") form.set("refresh_token", grant.refreshToken);
  // The scope is asked for when a token is first fetched; a renewal keeps what was given.
  if (grant.type === "client_credentials" && auth.scope) form.set("scope", auth.scope);
  if (grant.type === "client_credentials" && auth.audience) form.set("audience", auth.audience);
  const headers: Record<string, string> = { accept: "application/json", "content-type": "application/x-www-form-urlencoded" };
  if (auth.clientAuth === "body") { form.set("client_id", client.id); form.set("client_secret", client.secret); }
  // Basic with the id and the secret as they are (what a client id and secret look like in practice, and how most token addresses
  // read the header). Neither may hold a colon in the id, which no system hands out.
  else headers.authorization = `Basic ${Buffer.from(`${client.id}:${client.secret}`, "utf8").toString("base64")}`;
  return { url: new URL(auth.tokenUrl), headers, body: form.toString() };
}

const REFUSED = "Tjänsten godtog inte inloggningen. Kontrollera klient-id, klienthemlighet och behörighet hos tjänsten.";
const RELOGIN = "Inloggningen hos tjänsten gäller inte längre. Anslut kopplingen igen.";

/** The other system's token answer as a TokenSet, or null when it is not one. Pure; never keeps anything else of the answer. */
export function parseTokenAnswer(json: unknown, now: number): TokenSet | null {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const data = json as Record<string, unknown>;
  const access = data.access_token;
  if (typeof access !== "string" || !access || access.length > OAUTH_LIMITS.tokenLength || !TOKEN.test(access)) return null;
  if (data.token_type !== undefined && (typeof data.token_type !== "string" || data.token_type.toLowerCase() !== "bearer")) return null;
  const refresh = typeof data.refresh_token === "string" && data.refresh_token && data.refresh_token.length <= OAUTH_LIMITS.tokenLength && TOKEN.test(data.refresh_token) ? data.refresh_token : null;
  const seconds = typeof data.expires_in === "number" ? data.expires_in : typeof data.expires_in === "string" && /^\d{1,9}$/.test(data.expires_in) ? Number(data.expires_in) : NaN;
  const expiresAt = Number.isFinite(seconds) && seconds > 0 ? new Date(now + Math.min(seconds, 366 * 86_400) * 1000) : null;
  const scope = typeof data.scope === "string" && data.scope.length <= 500 && !CONTROL.test(data.scope) ? data.scope : null;
  return { accessToken: access, refreshToken: refresh, expiresAt, scope };
}

/**
 * Asks the token address for a token. Never throws for the other system's answer or the network, and never returns anything the
 * other system wrote except the token itself.
 */
export async function requestToken(input: { definition: ConnectorDefinition; values: ConnectorValues; grant: TokenGrant; transport?: RunTransport; now?: () => number }): Promise<TokenResult> {
  const now = input.now ?? Date.now;
  const started = now();
  const failed = (status: number | null, outcome: Exclude<RunOutcome, "ok">, message: string, relogin = false): TokenResult => ({ ok: false, status, outcome, durationMs: Math.max(0, now() - started), message, relogin });
  const auth = oauthOf(input.definition);
  if (!auth) return failed(null, "request", "Kopplingen loggar inte in med OAuth 2.");
  let request;
  try { request = tokenRequest(auth, clientOf(input.definition, auth, input.values), input.grant); } catch (error) {
    if (error instanceof ConnectorRequestError) return failed(null, "request", error.message);
    throw error;
  }
  let answer;
  try {
    answer = await transportOf(input.transport)(request.url, { method: "POST", headers: request.headers, body: request.body, timeoutMs: Math.min(input.definition.timeoutMs ?? LIMITS.timeoutMs.standard, OAUTH_LIMITS.timeoutMs), maxBytes: OAUTH_LIMITS.responseBytes, policy: { allowLocal: false } });
  } catch (error) {
    const outcome = networkOutcome(error);
    return failed(null, outcome, `Inloggningen hos tjänsten: ${networkText(outcome)}`);
  }
  let json: unknown = null;
  try { json = JSON.parse(answer.body.toString("utf8")); } catch { json = null; }
  if (answer.status < 200 || answer.status >= 300) {
    // The standard's own error word (RFC 6749 §5.2) decides only which of our texts is shown; it is never shown itself.
    const word = json && typeof json === "object" && typeof (json as { error?: unknown }).error === "string" ? (json as { error: string }).error : "";
    const relogin = input.grant.type !== "client_credentials" && (word === "invalid_grant" || answer.status === 400 || answer.status === 401);
    if (answer.status >= 300 && answer.status < 400) return failed(answer.status, "http", `Tjänstens inloggning svarade ${answer.status} (omdirigering). Omdirigeringar följs inte – kontrollera tokenadressen.`);
    if (answer.status === 400 || answer.status === 401 || answer.status === 403) return failed(answer.status, "http", relogin ? RELOGIN : REFUSED, relogin);
    return failed(answer.status, "http", `Tjänstens inloggning svarade ${answer.status}.`);
  }
  const token = parseTokenAnswer(json, now());
  if (!token) return failed(answer.status, "http", "Tjänstens inloggning gav ingen åtkomstnyckel som Workflow kan använda.");
  return { ok: true, status: answer.status, outcome: "ok", durationMs: Math.max(0, now() - started), token };
}
