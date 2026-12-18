import { NextResponse } from "next/server";
import { ApiError, body, checkOrigin, context, failure } from "@/lib/kfid/server";
import { describeIssue, type IssueLike } from "@/lib/tools/issue-text";
import { requireFreshAuth } from "@/lib/auth/fresh-auth";
import { recordSecurityEvent } from "@/lib/security/security-log";
import { smsSettingsInput } from "@/lib/sms/settings";
import { SmsSettingsError, checkSms, companyNoticeView, saveAllowed, saveSmsCap, saveSmsSettings, sendTestSms } from "@/lib/sms/server";

export const dynamic = "force-dynamic";

/**
 * Inställningar → Notiser (2026-12-01): the company's notice rules and its own SMS provider. Every request checks the
 * server session and the membership (context(): active company, the login rule, test accounts only where allowed); only the
 * company's admin, signed in themselves (never an API key), reads or changes it, and only in Cloud storage. A change checks
 * Origin, and a pasted or removed key needs a fresh sign-in, like every key. The key never comes back – only its last characters.
 */
async function admin() {
  const ctx = await context();
  if (ctx.integration) throw new ApiError(403, "Notisinställningarna ändras bara av en inloggad administratör.");
  if (!ctx.admin) throw new ApiError(403, "Bara en företagsadministratör kan ändra företagets notiser.");
  if (ctx.organization.storageMode !== "HINTEK_CLOUD") throw new ApiError(400, "Notiser och SMS finns bara när företagets data ligger på servern.");
  return ctx;
}

const noStore = { headers: { "Cache-Control": "private, no-store" } };

export async function GET() {
  try {
    const ctx = await admin();
    return NextResponse.json({ notices: await companyNoticeView(ctx.organizationId, ctx.user.id) }, noStore);
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const ctx = await admin();
    const parsed = smsSettingsInput.safeParse(await body(request));
    if (!parsed.success) throw new ApiError(400, describeIssue(parsed.error.issues[0] as IssueLike));
    const input = parsed.data;
    const actor = { userId: ctx.user.id, label: ctx.user.name || ctx.user.email };
    let reply: Record<string, unknown> = {};
    try {
      if (input.action === "check") reply = await checkSms(ctx.organizationId, actor);
      else if (input.action === "test") reply = await sendTestSms(ctx.organizationId, actor);
      else if (input.action === "cap") await saveSmsCap(ctx.organizationId, actor, input.cap);
      else if (input.action === "allowed") await saveAllowed(ctx.organizationId, actor, input.allowed);
      else {
        const pasted = Boolean(input.secret?.trim());
        // Färsk inloggning (2026-10-10): a new key value needs a password or code within ten minutes, as under Kopplingar.
        if (pasted || input.removeKey) await requireFreshAuth(ctx.user.id, ctx.auth);
        await saveSmsSettings(ctx.organizationId, actor, input);
        if (pasted) await recordSecurityEvent({ type: "api_key_created", actorId: ctx.user.id, organizationId: ctx.organizationId, platform: false, detail: "Extern nyckel", headers: request.headers });
      }
    } catch (error) {
      if (error instanceof SmsSettingsError) throw new ApiError(400, error.message);
      throw error;
    }
    return NextResponse.json({ ...reply, notices: await companyNoticeView(ctx.organizationId, ctx.user.id) }, noStore);
  } catch (error) {
    return failure(error);
  }
}
