import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFreshAuth } from "@/lib/auth/fresh-auth";
import { ApiError, body, checkOrigin, context, failure, requireAdmin, requireCloudStorage, type Context } from "@/lib/kfid/server";
import { env } from "@/lib/env";
import { companyRuns } from "@/lib/integrations/engine/run-log";
import { companyView, disconnectActivationOAuth, removeActivation, saveActivation, startActivationOAuth, testActivation, upgradeActivation } from "@/lib/integrations/engine/store";

/**
 * Inställningar › Kopplingar › Fler kopplingar (#77, 2026-12-19): the company's admin switches on a connection the superadmin has
 * published and fills in the company's own values; keys are typed in a field and never shown again. Checked on every call: the
 * session, the active company and its membership, the admin role, Cloud storage, the app's Origin on every change and a fresh
 * sign-in when a key is saved. Never through Workflow AI, MCP or an API key: they are refused here as well as in the spärrlista
 * (lib/tools/blocked.ts, keys and connections). Everything is the company's own: the store names the company in every query.
 * The admin also decides, per connection, whether HINTEGO ai may use it inside Workflow (`aiUse`) and whether information from it
 * may be sent to the AI provider (`aiShare`, which needs the first). Both are off until the admin switches them on here.
 * Del 2 (2026-12-20): a third switch of its own, `mcpUse`, lets the people's own AI apps (MCP) use the connection – off from
 * the start too. The page also reads the connection's run log (never content or keys), and starts and removes the sign-in of a
 * connection that signs in with OAuth 2; the other system's answer comes to ./connectors-oauth-callback.ts.
 */
/** Where the other system sends the admin's browser back after Anslut: the address the company registers at the other system. */
export const connectorRedirectUri = () => `${new URL(env.APP_URL).origin}/api/connectors/oauth/callback`;
export const REFUSED_VIA_KEY = "Kopplingar ändras bara i Workflow, inte via Workflow AI, MCP eller en API-nyckel.";

async function companyAdmin(): Promise<Context> {
  const ctx = await context();
  requireAdmin(ctx);
  if (ctx.integration) throw new ApiError(403, REFUSED_VIA_KEY);
  requireCloudStorage(ctx);
  return ctx;
}

export async function GET(request: Request) {
  try {
    const ctx = await companyAdmin();
    // Körloggen: the company's own latest calls of one connection – time, call, status and duration, never content.
    const runsOf = new URL(request.url).searchParams.get("runs");
    if (runsOf !== null) return NextResponse.json({ runs: await companyRuns(ctx.organizationId, id.parse(runsOf)) }, { headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ connectors: await companyView(ctx.organizationId), redirectUri: connectorRedirectUri() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

const id = z.string().min(1).max(64);
const command = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save"), templateId: id,
    settings: z.record(z.string(), z.unknown()).optional(),
    secrets: z.record(z.string(), z.union([z.string(), z.null()])).optional(),
    enabled: z.boolean().optional(),
    // HINTEGO ai (2026-12-19): the company's two permissions for the connection, both off from the start.
    aiUse: z.boolean().optional(),
    aiShare: z.boolean().optional(),
    // Del 2 (2026-12-20): the people's own AI apps (MCP) may use the connection. Off from the start, independent of the two above.
    mcpUse: z.boolean().optional(),
  }).strict(),
  // OAuth 2 (Del 2): Anslut sends the admin's browser to the other system's sign-in; Koppla från removes the tokens kept here.
  z.object({ action: z.literal("oauth_start"), activationId: id }).strict(),
  z.object({ action: z.literal("oauth_disconnect"), activationId: id }).strict(),
  z.object({ action: z.literal("test"), activationId: id }).strict(),
  z.object({ action: z.literal("upgrade"), activationId: id }).strict(),
  z.object({ action: z.literal("remove"), activationId: id }).strict(),
]);

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const ctx = await companyAdmin();
    const input = command.parse(await body(request));
    const actor = { userId: ctx.user.id, organizationId: ctx.organizationId };
    if (input.action === "save") {
      // A key typed in the field is a change of a key: a fresh sign-in, as for every other key under Kopplingar.
      if (input.secrets && Object.keys(input.secrets).length) await requireFreshAuth(ctx.user.id, ctx.auth);
      await saveActivation(actor, input);
    } else if (input.action === "test") {
      const result = await testActivation(actor, input.activationId);
      return NextResponse.json({ result: { ok: result.ok, status: result.status, message: result.message, durationMs: result.durationMs }, connectors: await companyView(ctx.organizationId) });
    } else if (input.action === "oauth_start") {
      const started = await startActivationOAuth(actor, input.activationId, connectorRedirectUri());
      return NextResponse.json({ url: started.url }, { headers: { "Cache-Control": "no-store" } });
    } else if (input.action === "oauth_disconnect") await disconnectActivationOAuth(actor, input.activationId);
    else if (input.action === "upgrade") await upgradeActivation(actor, input.activationId);
    else await removeActivation(actor, input.activationId);
    return NextResponse.json({ connectors: await companyView(ctx.organizationId) });
  } catch (error) {
    return failure(error);
  }
}
