/* eslint-disable @typescript-eslint/no-explicit-any -- the answers are read as plain JSON, as the routes return them */
// For database tests: call an app route handler directly, as the page does (the page's own origin, JSON in and out), and throw an
// error with the route's status like callRoute. Unlike callRoute (lib/tools/call-route.ts) it does not check the spärrlista
// (#62, lib/tools/blocked.ts): a test of the superadmin's own routes or the AI's own rules is not a tool call.
type Handler = (request: Request) => Promise<Response>;

export async function invokeRoute(handler: Handler, method: string, path: string, body?: unknown): Promise<any> {
  const { env } = await import("../lib/env");
  const origin = new URL(env.APP_URL).origin;
  const response = await handler(new Request(new URL(path, origin), { method, headers: { origin, "content-type": "application/json", accept: "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await response.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!response.ok) throw Object.assign(new Error(data?.error ?? "Åtgärden kunde inte slutföras."), { status: response.status });
  return data;
}
