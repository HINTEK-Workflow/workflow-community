import { siteRequest, WpError, type SiteAnswer, type SiteRequest } from "@/lib/website/net";
import { buildRequest, ConnectorRequestError, LIMITS, redact, secretForms, type ConnectorDefinition, type ConnectorValues, type PageValue } from "./definition";
import type { RunOutcome } from "./run-words";

export { RUN_OUTCOMES, type RunOutcome } from "./run-words";

/**
 * Integrationsmotorn (#77): one call of a connection, made under the network rules every outbound call to an address someone typed
 * follows (lib/website/net.ts, the same guard as Min webbsida):
 *
 * - https on port 443 only, never the local network: the engine passes `allowLocal: false` whatever the installation's setting for
 *   WordPress says;
 * - the host is resolved by the socket's own lookup, every address it resolves to is checked (private, loopback, link-local and the
 *   cloud metadata address, CGNAT, multicast, reserved and their IPv6 forms) and the connection is made to the checked address, so a
 *   name that changes between check and connection (DNS rebinding) never reaches an inner address;
 * - redirects are never followed: a 3xx is an answer, reported as one, so a redirect cannot lead to an inner address either;
 * - a time limit for the whole answer and a size limit while it is read.
 *
 * Nothing secret is logged: the result holds the status, the time and a short preview of the answer with every form of the secrets
 * replaced; the request's headers are never returned.
 */
export type RunTransport = (target: URL, options: SiteRequest) => Promise<SiteAnswer>;
export type RunResult = {
  ok: boolean;
  status: number | null;
  /**
   * How the call ended, for the run log (./run-log.ts): `ok`, `http` (an answer, but not the expected one), why there was no answer
   * (blocked, dns, timeout, too-large, network), or `request` (the call was never made: a value was missing). Never any content.
   */
  outcome: RunOutcome;
  durationMs: number;
  /** One line in Swedish: what happened. Never a secret. */
  message: string;
  /** The start of the answer, redacted; empty when there was none. */
  preview: string;
  contentType: string | null;
  /** The parsed JSON answer when it was JSON and small enough; redacted values are not parsed back. */
  json?: unknown;
};

const NETWORK_TEXT: Record<string, string> = {
  blocked: "Adressen får inte nås. Bara https till publika adresser är tillåtet.",
  dns: "Adressens namn kunde inte slås upp.",
  timeout: "Tjänsten svarade inte inom tidsgränsen.",
  "too-large": "Svaret från tjänsten var för stort.",
  network: "Ingen kontakt med tjänsten.",
};

const statusText = (status: number) =>
  status >= 300 && status < 400 ? `Tjänsten svarade ${status} (omdirigering). Omdirigeringar följs inte – kontrollera grundadressen.`
    : status === 401 || status === 403 ? `Tjänsten svarade ${status}: nyckeln godtogs inte eller saknar behörighet.`
      : status === 404 ? "Tjänsten svarade 404: adressen eller sökvägen finns inte."
        : status === 429 ? "Tjänsten svarade 429: för många anrop. Försök igen senare."
          : status >= 500 ? `Tjänsten svarade ${status}: fel hos tjänsten.`
            : `Tjänsten svarade ${status}.`;

/**
 * Tests only: a stand-in for the network, so a database test that goes through the tools (which take no transport of their own)
 * never reaches a real service. Nothing in the app calls this (tests/connector-register.test.ts holds that); without it every call
 * goes through the guarded request above.
 */
let standIn: RunTransport | null = null;
export function setStandInTransportForTests(transport: RunTransport | null) { standIn = transport; }
/** The transport a call uses: the one handed in (a test), the tests' stand-in, or the guarded request – the only way out. */
export const transportOf = (given?: RunTransport): RunTransport => given ?? standIn ?? ((target, options) => siteRequest(target, options));
/** The outcome word for a failed request, from the guard's own error code. */
export const networkOutcome = (error: unknown): Exclude<RunOutcome, "ok" | "http" | "request"> => {
  const code = error instanceof WpError ? error.code : null;
  return code === "blocked" || code === "dns" || code === "timeout" || code === "too-large" ? code : "network";
};
export const networkText = (outcome: RunOutcome) => NETWORK_TEXT[outcome] ?? NETWORK_TEXT.network;

/** Runs one call of a definition with the values. Never throws for the other system's answer or the network; only for a bug. */
export async function runOperation(input: {
  definition: ConnectorDefinition; operationId: string; values: ConnectorValues;
  transport?: RunTransport; now?: () => number;
  /** One page of a list (returns.paging); set by the engine's own list reader (./list.ts). */
  page?: PageValue;
}): Promise<RunResult> {
  const now = input.now ?? Date.now;
  const started = now();
  const secrets = secretForms(input.definition, input.values);
  const done = (result: Omit<RunResult, "durationMs">): RunResult => ({ ...result, message: redact(result.message, secrets), preview: redact(result.preview, secrets), durationMs: Math.max(0, now() - started) });
  let request;
  try { request = buildRequest(input.definition, input.operationId, input.values, input.page); } catch (error) {
    if (error instanceof ConnectorRequestError) return done({ ok: false, status: null, outcome: "request", message: error.message, preview: "", contentType: null });
    throw error;
  }
  const op = input.definition.operations.find((item) => item.id === input.operationId)!;
  const transport = transportOf(input.transport);
  let answer: SiteAnswer;
  try {
    answer = await transport(request.url, {
      method: request.method, headers: request.headers, body: request.body,
      timeoutMs: input.definition.timeoutMs ?? LIMITS.timeoutMs.standard,
      maxBytes: input.definition.maxResponseBytes ?? LIMITS.responseBytes.standard,
      policy: { allowLocal: false },
    });
  } catch (error) {
    const outcome = networkOutcome(error);
    return done({ ok: false, status: null, outcome, message: networkText(outcome), preview: "", contentType: null });
  }
  const contentType = answer.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() ?? null;
  const text = answer.body.toString("utf8");
  const preview = redact(text.slice(0, LIMITS.preview * 2), secrets).slice(0, LIMITS.preview);
  const expected = op.expect ? op.expect.includes(answer.status) : answer.status >= 200 && answer.status < 300;
  let json: unknown;
  // JSON when the other system says so, and also when it says something else but answers with a JSON object or list (some do).
  // What is read from it is still only the fields a definition names.
  const jsonLike = Boolean(contentType && /[/+]json$/.test(contentType)) || /^\s*[[{]/.test(text);
  if (expected && jsonLike && !secrets.some((secret) => text.includes(secret))) {
    try { json = JSON.parse(text); } catch { json = undefined; }
  }
  return done({
    ok: expected, status: answer.status, outcome: expected ? "ok" : "http", contentType, preview,
    message: expected ? `Tjänsten svarade ${answer.status}.` : statusText(answer.status),
    ...(json !== undefined ? { json } : {}),
  });
}
