import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { ApiError, context, requireAdmin, requireCloudStorage } from "@/lib/kfid/server";
import { completeActivationOAuth } from "@/lib/integrations/engine/store";
import type { OAuthCallbackResult } from "@/lib/integrations/engine/oauth-store";
import { connectorRedirectUri } from "./connectors";

/**
 * The other system's answer to Anslut under Fler kopplingar (Integrationsmotorn Del 2, 2026-12-20):
 * GET /api/connectors/oauth/callback?code=…&state=… (or error=…), the address the company registers at the other system.
 *
 * The browser comes from the other system, so there is no Origin to check: the session, the active company and its membership, the
 * admin role and Cloud are checked as everywhere, a key, an app and HINTEGO ai are refused, and the single-use state must be one
 * this person started in this company within ten minutes – that, with PKCE, is the protection against a forged answer
 * (lib/integrations/engine/oauth-store.ts). The browser is sent back to Kopplingar with one result word. The code and the state
 * never reach the page or a log, nothing the other system wrote is shown, and no referrer is sent on.
 */
const BACK = "/?view=advanced&section=library";
const back = (result: OAuthCallbackResult) => {
  const response = NextResponse.redirect(new URL(`${BACK}&connector=${result}`, new URL(env.APP_URL).origin), 303);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
};

export async function GET(request: Request) {
  try {
    const ctx = await context();
    requireAdmin(ctx);
    if (ctx.integration) throw new ApiError(403, "Kopplingar ansluts bara av en person i Workflow.");
    requireCloudStorage(ctx);
    const params = new URL(request.url).searchParams;
    return back(await completeActivationOAuth({ userId: ctx.user.id, organizationId: ctx.organizationId }, {
      state: params.get("state"), code: params.get("code"), error: params.get("error"), redirectUri: connectorRedirectUri(),
    }));
  } catch {
    return back("failed");
  }
}
