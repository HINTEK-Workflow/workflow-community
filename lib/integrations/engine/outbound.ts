import { siteRequest, WpError, type SiteAnswer, type SiteRequest } from "@/lib/website/net";

/**
 * En gemensam väg ut för kopplingar med fasta värdar (flytt M1, Integrationsmotorn Del 2, 2026-12-20): Meta, LinkedIn and
 * YouTube each had a transport of their own with the same rules written three times. They now send through here, under the same
 * rules as every call of the engine (./run.ts) and of Min webbsida (lib/website/net.ts):
 *
 * - https on port 443 to a public address; the name is resolved by the socket's own lookup, every address it gives is checked and
 *   the connection is made to the checked address, so a name that is made to point inward never reaches an inner address;
 * - no redirect is ever followed: a 3xx is an answer, and the caller decides what it means (an upload's 308 is its own answer);
 * - a time limit for the whole answer and a size limit while it is read.
 *
 * Each connection still decides WHICH hosts it may ask (its own fixed list) before it comes here, builds its own request and reads
 * the other system's errors in its own words. Only the sending is shared.
 *
 * The tests and the QA instances point a connection at a stand-in on this computer (http://127.0.0.1:<port>, as each connection's
 * own setting allows and nothing else). That is said by the caller with `standIn`, and is taken only for a loopback address over
 * http – anything else with `standIn` is refused, so the setting can never open the local network.
 *
 * tests/outbound-parity.test.ts sends the same requests the old way (fetch) and through here to the same stand-in and holds that
 * what the other system receives and what the caller gets back are the same.
 */
export type OutboundBody = string | Uint8Array | URLSearchParams | FormData;
export type OutboundRequest = {
  url: URL; method: string; headers?: Record<string, string>; body?: OutboundBody; timeoutMs: number; maxBytes: number;
  /** The address is the connection's own loopback stand-in (tests, QA): http to this computer only. */
  standIn?: boolean;
};
export type OutboundAnswer = { status: number; headers: Record<string, string>; text: string };
export type OutboundFailure = "timeout" | "too-large" | "blocked" | "network";
export class OutboundError extends Error {
  constructor(readonly kind: OutboundFailure) { super(`outbound: ${kind}`); this.name = "OutboundError"; }
}
/** How a request leaves; the tests give their own. */
export type OutboundSender = (target: URL, options: SiteRequest) => Promise<SiteAnswer>;

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);
/** Whether an address is a stand-in on this computer: http to a loopback name, without a sign-in in it. */
export const isLoopbackStandIn = (url: URL) => url.protocol === "http:" && LOOPBACK.has(url.hostname) && !url.username && !url.password;

/** The body as bytes or text, and the content type it brings with it when the caller has not said one. */
async function encode(body: OutboundBody | undefined): Promise<{ body?: string | Uint8Array; type?: string }> {
  if (body === undefined) return {};
  if (typeof body === "string" || body instanceof Uint8Array) return { body };
  if (body instanceof URLSearchParams) return { body: body.toString(), type: "application/x-www-form-urlencoded;charset=UTF-8" };
  // A form with a file: the platform's own multipart encoding, with the boundary it chose.
  const encoded = new Response(body);
  return { body: new Uint8Array(await encoded.arrayBuffer()), type: encoded.headers.get("content-type") ?? undefined };
}

/** One request to a fixed host. Throws OutboundError when there is no answer; every answer, also a 3xx or a 5xx, is returned. */
export async function outbound(request: OutboundRequest, send: OutboundSender = siteRequest): Promise<OutboundAnswer> {
  const standIn = request.standIn === true;
  if (standIn ? !isLoopbackStandIn(request.url) : request.url.protocol !== "https:") throw new OutboundError("blocked");
  const encoded = await encode(request.body);
  const headers: Record<string, string> = { accept: "*/*" };
  for (const [name, value] of Object.entries(request.headers ?? {})) headers[name.toLowerCase()] = value;
  if (encoded.type && !headers["content-type"]) headers["content-type"] = encoded.type;
  // A POST or PUT without a body says so (Content-Length: 0), as fetch did; without it the other system is told a body of unknown
  // length is coming. A GET or DELETE says nothing about a body, as before.
  if (encoded.body === undefined && ["POST", "PUT", "PATCH"].includes(request.method.toUpperCase())) headers["content-length"] = "0";
  let answer: SiteAnswer;
  try {
    answer = await send(request.url, { method: request.method, headers, body: encoded.body, timeoutMs: request.timeoutMs, maxBytes: request.maxBytes, policy: { allowLocal: standIn } });
  } catch (error) {
    const code = error instanceof WpError ? error.code : null;
    throw new OutboundError(code === "timeout" || code === "too-large" || code === "blocked" ? code : "network");
  }
  return { status: answer.status, headers: answer.headers, text: answer.body.toString("utf8") };
}
