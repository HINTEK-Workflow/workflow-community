// Flytt M1 (Integrationsmotorn Del 2, 2026-12-20): Meta, LinkedIn and YouTube send through the engine's shared way out
// (lib/integrations/engine/outbound.ts) instead of three transports of their own. The flyttplan's rule: the old and the new way run
// side by side against the same samples until the answers are the same, and only then the old one is removed.
//
// This is that proof, kept as a test. The three OLD transports are below as they were before the move (fetch, no redirects, a time
// and a size limit), changed only so that they can be pointed at a stand-in. Every sample is sent the old way and the new way to
// one and the same stand-in on 127.0.0.1, and the test holds that
//   1. the other system RECEIVES the same request (method, address, the headers that mean something, the body byte for byte), and
//   2. the caller GETS the same back (status, body and headers, or the same error with the same text, kind and status).
// Nothing here reaches a network outside this computer.
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { isLoopbackStandIn, outbound, OutboundError } from "../lib/integrations/engine/outbound";
import { LINKEDIN_VERSION, LinkedInError, transportWith as linkedInTransportWith, type LinkedInAnswer, type LinkedInRequest } from "../lib/linkedin/api";
import { fetchTransport as metaTransport, GRAPH_VERSION, MetaError, type GraphRequest } from "../lib/meta/graph";
import { fetchTransport as youTubeTransport, googleUrl, YouTubeError, type YouTubeAnswer, type YouTubeRequest } from "../lib/youtube/api";
import { siteRequest } from "../lib/website/net";

// ---------------------------------------------------------------- the stand-in: records what it receives, answers by the path

type Received = { method: string; url: string; headers: Record<string, string>; body: Buffer };
/** Headers that say how the connection itself is kept, or what fetch adds on its own; they are no part of what the other system is asked. */
const NOT_COMPARED = new Set(["connection", "keep-alive", "accept-encoding", "accept-language", "sec-fetch-mode", "host"]);
const BIG = Buffer.alloc(2 * 1024 * 1024 + 10, "a");

async function standIn() {
  const received: Received[] = [];
  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(request.headers)) if (!NOT_COMPARED.has(name)) headers[name] = Array.isArray(value) ? value.join(", ") : String(value);
      received.push({ method: request.method ?? "", url: request.url ?? "", headers, body: Buffer.concat(chunks) });
      const path = (request.url ?? "").split("?")[0]!;
      const json = (status: number, value: unknown, extra: Record<string, string> = {}) => { response.writeHead(status, { "content-type": "application/json", ...extra }); response.end(JSON.stringify(value)); };
      if (path.endsWith("/created")) return json(201, { id: "urn:li:share:1" }, { "x-restli-id": "urn:li:share:1" });
      if (path.endsWith("/redirect")) { response.writeHead(302, { location: "http://127.0.0.1:1/elsewhere" }); return response.end(); }
      if (path.endsWith("/resume")) { response.writeHead(308, { range: "bytes=0-1023" }); return response.end(); }
      if (path.endsWith("/empty")) { response.writeHead(204); return response.end(); }
      if (path.endsWith("/text")) { response.writeHead(200, { "content-type": "text/html" }); return response.end("<html>inte json</html>"); }
      if (path.endsWith("/big")) { response.writeHead(200, { "content-type": "application/json" }); return response.end(BIG); }
      if (path.endsWith("/error")) return json(400, { error: { code: 190, error_subcode: 463, type: "OAuthException", message: "expired" } });
      if (path.endsWith("/refused")) return json(401, { error: "invalid_client" });
      if (path.endsWith("/down")) { request.socket.destroy(); return; }
      return json(200, { ok: true, path, bytes: Buffer.concat(chunks).byteLength });
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, received, stop: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }) };
}

/** A multipart body with its boundary replaced, so two encodings of the same form compare equal. */
function normalized(item: Received): { method: string; url: string; headers: Record<string, string>; body: string } {
  const type = item.headers["content-type"] ?? "";
  const boundary = /boundary=(.+)$/.exec(type)?.[1];
  const body = item.body.toString("latin1");
  if (!boundary) return { ...item, body };
  return { ...item, headers: { ...item.headers, "content-type": type.replace(boundary, "BOUNDARY") }, body: body.split(boundary).join("BOUNDARY") };
}
type Outcome = { answer: unknown } | { error: { name: string; message: string; kind: unknown; status: unknown } };
const outcomeOf = async (work: () => Promise<unknown>): Promise<Outcome> => {
  try { return { answer: await work() }; } catch (error) {
    const known = error as { name: string; message: string; kind?: unknown; status?: unknown };
    return { error: { name: known.name, message: known.message, kind: known.kind, status: known.status } };
  }
};
/** The answer's headers that the stand-in set; the date and the connection's own are the server's, not the transport's. */
const answerOf = (outcome: Outcome) => {
  if (!("answer" in outcome)) return outcome;
  const answer = outcome.answer as { status: number; headers?: Record<string, string>; body: unknown };
  const headers = answer.headers ? Object.fromEntries(Object.entries(answer.headers).filter(([name]) => !["date", "connection", "keep-alive", "transfer-encoding"].includes(name))) : undefined;
  return { answer: { status: answer.status, body: answer.body, ...(headers ? { headers } : {}) } };
};

// ---------------------------------------------------------------- the old way, as it was before the move

const TIMEOUT_MS = 30_000;
const MAX_BYTES = 2 * 1024 * 1024;
async function readLimited(response: Response, tooLarge: () => Error) {
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader) for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel().catch(() => undefined); throw tooLarge(); }
    chunks.push(value);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  try { return text ? JSON.parse(text) as unknown : null; } catch { return null; }
}

/** lib/meta/graph.ts before the move. The base is the stand-in (as META_GRAPH_BASE_URL made it). */
const oldMeta = (base: string) => async (request: GraphRequest): Promise<{ status: number; body: unknown }> => {
  const path = request.path.replace(/^\/+/, "");
  if (!/^[A-Za-z0-9_./-]+$/.test(path) || path.includes("..")) throw new MetaError("Ogiltig adress till Meta.", "other", 400);
  const upload = request.host === "rupload";
  const url = new URL(upload ? `${base}/video-upload/${GRAPH_VERSION}/${path}` : `${base}/${GRAPH_VERSION}/${path}`);
  const params = Object.entries(request.params ?? {}).filter(([, value]) => value !== undefined && value !== null).map(([key, value]) => [key, String(value)] as [string, string]);
  let body: BodyInit | undefined;
  if (request.method === "GET" || request.method === "DELETE") for (const [key, value] of params) url.searchParams.set(key, value);
  else if (upload && !params.length && !request.file) body = undefined;
  else if (request.file) {
    const form = new FormData();
    for (const [key, value] of params) form.append(key, value);
    form.append(request.file.field, new Blob([new Uint8Array(request.file.bytes)], { type: request.file.type }), request.file.name);
    body = form;
  } else body = new URLSearchParams(params);
  let response: Response;
  try {
    response = await fetch(url, { method: request.method, body, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { ...(request.headers ?? {}), "user-agent": "Workflow" } });
  } catch (error) {
    const timeout = (error as Error)?.name === "TimeoutError";
    throw new MetaError(timeout ? "Meta svarar inte (tidsgränsen gick ut)." : "Ingen kontakt med Meta.", "network", 504);
  }
  if (response.status >= 300 && response.status < 400) throw new MetaError("Meta svarade med en omdirigering, som inte följs.", "other", 502);
  return { status: response.status, body: await readLimited(response, () => new MetaError("Svaret från Meta är för stort.", "other", 502)) };
};

/** lib/linkedin/api.ts before the move. The address is rewritten to the stand-in (LinkedIn has no stand-in setting of its own). */
const oldLinkedIn = (base: string) => async (request: LinkedInRequest): Promise<LinkedInAnswer> => {
  const real = new URL(request.url);
  const url = new URL(`${real.pathname}${real.search}`, base);
  const headers: Record<string, string> = { "user-agent": "Workflow" };
  if (request.token) headers.authorization = `Bearer ${request.token}`;
  if (request.rest) { headers["linkedin-version"] = LINKEDIN_VERSION; headers["x-restli-protocol-version"] = "2.0.0"; }
  let body: BodyInit | undefined;
  if (request.form) { body = new URLSearchParams(request.form); headers["content-type"] = "application/x-www-form-urlencoded"; }
  else if (request.json !== undefined) { body = JSON.stringify(request.json); headers["content-type"] = "application/json"; }
  else if (request.bytes) { body = new Blob([new Uint8Array(request.bytes.data)], { type: request.bytes.type }); headers["content-type"] = request.bytes.type; }
  let response: Response;
  try {
    response = await fetch(url, { method: request.method, body, headers, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    const timeout = (error as Error)?.name === "TimeoutError";
    throw new LinkedInError(timeout ? "LinkedIn svarar inte (tidsgränsen gick ut)." : "Ingen kontakt med LinkedIn.", "network", 504);
  }
  if (response.status >= 300 && response.status < 400) throw new LinkedInError("LinkedIn svarade med en omdirigering, som inte följs.", "other", 502);
  const parsed = await readLimited(response, () => new LinkedInError("Svaret från LinkedIn är för stort.", "other", 502));
  const out: Record<string, string> = {};
  response.headers.forEach((value, key) => { out[key.toLowerCase()] = value; });
  return { status: response.status, headers: out, body: parsed };
};

/** lib/youtube/api.ts before the move. The address is the stand-in's (as YOUTUBE_API_BASE_URL made it). */
const oldYouTube = async (request: YouTubeRequest): Promise<YouTubeAnswer> => {
  const url = googleUrl(request.url);
  if (!url) throw new YouTubeError("Ogiltig adress till Google.", "other", 400);
  const headers: Record<string, string> = { "user-agent": "Workflow", ...(request.headers ?? {}) };
  if (request.token) headers.authorization = `Bearer ${request.token}`;
  let body: BodyInit | undefined;
  if (request.form) { body = new URLSearchParams(request.form); headers["content-type"] = "application/x-www-form-urlencoded"; }
  else if (request.json !== undefined) { body = JSON.stringify(request.json); headers["content-type"] = "application/json; charset=UTF-8"; }
  else if (request.bytes) { body = new Blob([new Uint8Array(request.bytes.data)], { type: request.bytes.type }); headers["content-type"] = request.bytes.type; }
  let response: Response;
  try {
    response = await fetch(url, { method: request.method, body, headers, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    const timeout = (error as Error)?.name === "TimeoutError";
    throw new YouTubeError(timeout ? "YouTube svarar inte (tidsgränsen gick ut)." : "Ingen kontakt med YouTube.", "network", 504);
  }
  if (response.status >= 300 && response.status < 400 && response.status !== 308) throw new YouTubeError("Google svarade med en omdirigering, som inte följs.", "other", 502);
  const parsed = await readLimited(response, () => new YouTubeError("Svaret från YouTube är för stort.", "other", 502));
  const out: Record<string, string> = {};
  response.headers.forEach((value, key) => { out[key.toLowerCase()] = value; });
  return { status: response.status, headers: out, body: parsed };
};

// ---------------------------------------------------------------- the samples

const picture = new Uint8Array(3000).map((_, index) => index % 251);
const TOKEN = "EAAtoken0123456789";

const metaSamples: [string, GraphRequest][] = [
  ["a read with the token and fields in the address", { method: "GET", path: "me/accounts", params: { fields: "id,name,access_token,instagram_business_account{id,username}", limit: 100, access_token: TOKEN } }],
  ["a post as a form, with Swedish letters and what is empty left out", { method: "POST", path: "111/feed", params: { message: "Hej åäö & 100 % – klart!", published: true, skipped: undefined, none: null, access_token: TOKEN } }],
  ["a picture as a multipart form", { method: "POST", path: "111/photos", params: { caption: "Bild åäö", published: false, access_token: TOKEN }, file: { bytes: picture, name: "inlagg.jpg", type: "image/jpeg", field: "source" } }],
  ["a film handed to the upload host with headers of its own and no body", { method: "POST", host: "rupload", path: "9876543210", headers: { authorization: `OAuth ${TOKEN}`, file_url: "https://app.example.com/film/abc.mp4?t=1" } }],
  ["a removal", { method: "DELETE", path: "222_333", params: { access_token: TOKEN } }],
  ["Meta's own error object", { method: "GET", path: "error", params: { access_token: TOKEN } }],
  ["a redirect, never followed", { method: "GET", path: "redirect" }],
  ["an answer that is not JSON", { method: "GET", path: "text" }],
  ["an empty answer", { method: "POST", path: "empty", params: { a: 1 } }],
  ["an answer over the size limit", { method: "GET", path: "big" }],
  ["a connection that is cut", { method: "GET", path: "down" }],
];
const linkedInSamples: [string, LinkedInRequest][] = [
  ["the versioned API with a JSON body", { method: "POST", url: "https://api.linkedin.com/rest/created", token: TOKEN, rest: true, json: { author: "urn:li:person:1", commentary: "Hej åäö" } }],
  ["the token exchange as a form", { method: "POST", url: "https://www.linkedin.com/oauth/v2/accessToken", form: { grant_type: "authorization_code", code: "c/1+2", redirect_uri: "https://app.example.com/api/linkedin/callback", client_id: "id", client_secret: "hemlig åäö" } }],
  ["a read with a query", { method: "GET", url: "https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED", token: TOKEN, rest: true }],
  ["a picture's bytes to the upload address LinkedIn handed out", { method: "PUT", url: "https://www.linkedin.com/dms-uploads/abc/created", token: TOKEN, bytes: { data: picture, type: "image/jpeg" } }],
  ["a refusal", { method: "POST", url: "https://www.linkedin.com/oauth/v2/refused", form: { grant_type: "refresh_token", refresh_token: "r" } }],
  ["a redirect, never followed", { method: "GET", url: "https://api.linkedin.com/v2/redirect", token: TOKEN }],
  ["an answer over the size limit", { method: "GET", url: "https://api.linkedin.com/v2/big", token: TOKEN }],
  ["a connection that is cut", { method: "GET", url: "https://api.linkedin.com/v2/down", token: TOKEN }],
  ["an action without a body", { method: "POST", url: "https://api.linkedin.com/rest/videos/urn%3Ali%3Avideo%3A1/created?action=finalizeUpload", token: TOKEN, rest: true }],
];
const youTubeSamples = (base: string): [string, YouTubeRequest][] => [
  ["the token exchange as a form", { method: "POST", url: `${base}/token`, form: { grant_type: "refresh_token", refresh_token: "1//r", client_id: "id.apps.example", client_secret: "hemlig" } }],
  ["a read with the token", { method: "GET", url: `${base}/youtube/v3/channels?part=snippet&mine=true`, token: TOKEN }],
  ["the start of an upload: JSON with the charset and the upload's own headers", { method: "POST", url: `${base}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`, token: TOKEN, json: { snippet: { title: "Laddbox åäö" } }, headers: { "x-upload-content-type": "video/mp4", "x-upload-content-length": "3000" } }],
  ["a piece of the film, answered 308 with how far it came", { method: "PUT", url: `${base}/upload/youtube/v3/resume`, token: TOKEN, bytes: { data: picture, type: "video/mp4" }, headers: { "content-range": "bytes 0-2999/9000" } }],
  ["the question how far an upload came: a PUT without a body", { method: "PUT", url: `${base}/upload/youtube/v3/resume`, token: TOKEN, headers: { "content-range": "bytes */9000" } }],
  ["a removal", { method: "DELETE", url: `${base}/youtube/v3/empty?id=abc`, token: TOKEN }],
  ["a redirect that is not the upload's own, never followed", { method: "GET", url: `${base}/youtube/v3/redirect`, token: TOKEN }],
  ["an answer over the size limit", { method: "GET", url: `${base}/youtube/v3/big`, token: TOKEN }],
  ["a connection that is cut", { method: "GET", url: `${base}/youtube/v3/down`, token: TOKEN }],
];

async function compare<Request>(label: string, fake: Awaited<ReturnType<typeof standIn>>, samples: [string, Request][], oldWay: (request: Request) => Promise<unknown>, newWay: (request: Request) => Promise<unknown>) {
  for (const [name, request] of samples) {
    fake.received.length = 0;
    const before = answerOf(await outcomeOf(() => oldWay(request)));
    const sentOld = fake.received.map(normalized);
    fake.received.length = 0;
    const after = answerOf(await outcomeOf(() => newWay(request)));
    const sentNew = fake.received.map(normalized);
    assert.equal(sentOld.length, 1, `${label} – ${name}: the old way sends one request`);
    assert.deepEqual(sentNew, sentOld, `${label} – ${name}: the other system receives the same request`);
    assert.deepEqual(after, before, `${label} – ${name}: the caller gets the same back`);
  }
}

test("Meta: the old transport and the shared way out send the same and answer the same", async (t) => {
  const fake = await standIn();
  const previous = process.env.META_GRAPH_BASE_URL;
  process.env.META_GRAPH_BASE_URL = fake.url;
  t.after(async () => { if (previous === undefined) delete process.env.META_GRAPH_BASE_URL; else process.env.META_GRAPH_BASE_URL = previous; await fake.stop(); });
  await compare("Meta", fake, metaSamples, oldMeta(fake.url), metaTransport);
});

test("LinkedIn: the old transport and the shared way out send the same and answer the same", async (t) => {
  const fake = await standIn();
  t.after(() => fake.stop());
  // The real transport, with LinkedIn's own hosts checked as always; only the socket is pointed at the stand-in.
  const transport = linkedInTransportWith((target, options) => siteRequest(new URL(`${target.pathname}${target.search}`, fake.url), { ...options, policy: { allowLocal: true } }));
  await compare("LinkedIn", fake, linkedInSamples, oldLinkedIn(fake.url), transport);
});

test("YouTube: the old transport and the shared way out send the same and answer the same", async (t) => {
  const fake = await standIn();
  const previous = process.env.YOUTUBE_API_BASE_URL;
  process.env.YOUTUBE_API_BASE_URL = fake.url;
  t.after(async () => { if (previous === undefined) delete process.env.YOUTUBE_API_BASE_URL; else process.env.YOUTUBE_API_BASE_URL = previous; await fake.stop(); });
  await compare("YouTube", fake, youTubeSamples(fake.url), oldYouTube, youTubeTransport);
});

test("the shared way out: https to public addresses only, a stand-in only on this computer, and never a redirect followed", async (t) => {
  const fake = await standIn();
  t.after(() => fake.stop());
  const base = { method: "GET", timeoutMs: 5_000, maxBytes: 1_000 };
  // Without `standIn` nothing but https leaves, and the engine's rule (never the local network) is what the sender is given.
  await assert.rejects(outbound({ ...base, url: new URL(`${fake.url}/x`) }), (error: unknown) => error instanceof OutboundError && error.kind === "blocked");
  for (const inner of ["https://127.0.0.1/x", "https://10.0.0.5/x", "https://169.254.169.254/latest", "https://localhost/x", "https://[::1]/x"])
    await assert.rejects(outbound({ ...base, url: new URL(inner) }), (error: unknown) => error instanceof OutboundError && error.kind === "blocked", inner);
  let policy: unknown;
  await outbound({ ...base, url: new URL("https://api.example.com/x") }, async (_target, options) => { policy = options.policy; return { status: 200, headers: {}, body: Buffer.from("{}") }; });
  assert.deepEqual(policy, { allowLocal: false });
  // `standIn` is taken for a loopback address over http and nothing else: it can never open the local network or another host.
  for (const other of ["http://10.0.0.5:8080/x", "http://192.168.1.10/x", "http://example.com/x", "https://127.0.0.1/x", "http://user:pw@127.0.0.1:1/x", "http://169.254.169.254/x"]) {
    assert.equal(isLoopbackStandIn(new URL(other)), false, other);
    await assert.rejects(outbound({ ...base, url: new URL(other), standIn: true }), (error: unknown) => error instanceof OutboundError && error.kind === "blocked", other);
  }
  assert.equal(fake.received.length, 0, "none of them was sent");
  // A redirect is an answer; nothing is asked of where it points.
  const redirect = await outbound({ ...base, url: new URL(`${fake.url}/redirect`), standIn: true });
  assert.equal(redirect.status, 302);
  assert.equal(fake.received.length, 1);
  await assert.rejects(outbound({ ...base, url: new URL(`${fake.url}/big`), standIn: true }), (error: unknown) => error instanceof OutboundError && error.kind === "too-large");
});
