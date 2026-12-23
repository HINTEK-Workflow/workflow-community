import { parseDefinition, type ConnectorDefinition, type ConnectorValues } from "./definition";
import { oauthOf, requestToken, type TokenResult } from "./oauth";
import { describesItself, mappedRows, projectAnswer, type MappedRow } from "./register";
import { runOperation, type RunResult, type RunTransport } from "./run";

/**
 * Systemkopplingar (flytt M3, Integrationsmotorn Del 2, 2026-12-20): the installation's OWN connections to outside services
 * – the ones Workflow itself needs for every company, such as looking a company up by its organisation number – written as
 * definitions and run by the engine, instead of each having its own request code.
 *
 * - A definition here is data in the same closed form as a connection in Kopplingsbiblioteket, checked by the same rules
 *   (parseDefinition) and run by the same call (runOperation): https to a public address, the address checked at the connection,
 *   no redirects, a time and a size limit, the key only in the sign-in. It follows with Workflow like the rest of the program.
 * - The KEY stays where it is: a system connection is the installation's, not a company's, so its key is a central key under
 *   Installation › Tjänster och nycklar (lib/secrets/central-store.ts). It is handed to the call by the code that owns
 *   the service and never stored here. There is no activation, no company and no row in a company's run log.
 * - The answer is read through the definition's own fältmappning, so the calling code gets Workflow's field names and never the
 *   other system's.
 * - OAuth 2 (client credentials) for a system connection keeps its token in this process's memory until it runs out, as the
 *   services' own code did before the move; nothing is written to the database.
 *
 * Not for HINTEGO ai: nothing here is in the register, and no assistant or app can run a system connection.
 */
const checked = new WeakMap<object, ConnectorDefinition>();

/** A definition written in code, checked by the engine's own rules the first time it is used. Throws for one that breaks them. */
export function systemDefinition(definition: ConnectorDefinition): ConnectorDefinition {
  const known = checked.get(definition);
  if (known) return known;
  const parsed = parseDefinition(definition);
  if (!parsed.ok) throw new Error(`En systemkoppling bryter mot motorns regler: ${parsed.problems.join(" ")}`);
  checked.set(definition, parsed.definition);
  return parsed.definition;
}

/** One call of a system connection: the engine's own call, nothing else. */
export function runSystemOperation(input: { definition: ConnectorDefinition; operationId: string; values: ConnectorValues; transport?: RunTransport; now?: () => number }): Promise<RunResult> {
  return runOperation({ ...input, definition: systemDefinition(input.definition) });
}

/** The answer of a call that reads, as rows keyed by Workflow's own field names (the definition's fältmappning). */
export function systemRows(definition: ConnectorDefinition, operationId: string, json: unknown): MappedRow[] {
  const op = systemDefinition(definition).operations.find((item) => item.id === operationId);
  if (!op || !describesItself(op)) return [];
  return mappedRows(op.returns, projectAnswer(op.returns, json));
}

export type SystemTokens = Map<string, { value: string; expiresAt: number }>;
const sharedTokens: SystemTokens = new Map();
export const clearSystemTokens = () => sharedTokens.clear();

/**
 * The OAuth 2 token of a system connection (client credentials): the one in memory while it runs, otherwise a new one. `cacheKey`
 * names whose token it is (never the secret itself). A token is used until a minute before it runs out, at least half a minute,
 * and for an hour when the other system does not say.
 */
export async function systemAccessToken(input: { definition: ConnectorDefinition; values: ConnectorValues; cacheKey: string; transport?: RunTransport; tokens?: SystemTokens; now?: () => number }): Promise<{ ok: true; token: string } | { ok: false; result: Extract<TokenResult, { ok: false }> }> {
  const definition = systemDefinition(input.definition);
  const now = input.now ?? Date.now;
  const tokens = input.tokens ?? sharedTokens;
  const cached = tokens.get(input.cacheKey);
  if (cached && cached.expiresAt > now()) return { ok: true, token: cached.value };
  if (oauthOf(definition)?.grant !== "client_credentials") throw new Error("En systemkoppling loggar in med klientuppgifter.");
  const result = await requestToken({ definition, values: input.values, grant: { type: "client_credentials" }, transport: input.transport, now });
  if (!result.ok) return { ok: false, result };
  const seconds = result.token.expiresAt ? Math.round((result.token.expiresAt.getTime() - now()) / 1000) : 3600;
  tokens.set(input.cacheKey, { value: result.token.accessToken, expiresAt: now() + Math.max(30, seconds - 60) * 1000 });
  return { ok: true, token: result.token.accessToken };
}
