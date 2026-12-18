import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, body, checkOrigin, context, failure } from "@/lib/kfid/server";
import { describeIssue, type IssueLike } from "@/lib/tools/issue-text";
import { PhoneError, confirmPhoneVerification, myPhoneView, removePhone, startPhoneVerification } from "@/lib/sms/phone-server";

export const dynamic = "force-dynamic";

/**
 * Mina inställningar → Notiser → Mobilnummer (2026-12-01): the signed-in person's own number in their active company.
 * context() checks the session, the membership and the login rule; the row is always the person's own (their id from the
 * session, never one from the request), never through an API key, and only in Cloud storage. A change checks Origin. The
 * number is never written to a log; the answer carries it only back to its owner.
 */
async function me() {
  const ctx = await context();
  if (ctx.integration) throw new ApiError(403, "Mobilnumret ändras bara av personen själv.");
  if (ctx.organization.storageMode !== "HINTEK_CLOUD") throw new ApiError(400, "SMS finns bara när företagets data ligger på servern.");
  return ctx;
}

const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), number: z.string().trim().min(1).max(32) }).strict(),
  z.object({ action: z.literal("verify"), code: z.string().trim().regex(/^\d{6}$/, "Koden är sex siffror.") }).strict(),
  z.object({ action: z.literal("remove") }).strict(),
]);

const noStore = { headers: { "Cache-Control": "private, no-store" } };

export async function GET() {
  try {
    const ctx = await me();
    return NextResponse.json({ phone: await myPhoneView(ctx.organizationId, ctx.user.id) }, noStore);
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const ctx = await me();
    const parsed = input.safeParse(await body(request));
    if (!parsed.success) throw new ApiError(400, describeIssue(parsed.error.issues[0] as IssueLike));
    try {
      if (parsed.data.action === "start") await startPhoneVerification(ctx.organizationId, ctx.user.id, parsed.data.number);
      else if (parsed.data.action === "verify") await confirmPhoneVerification(ctx.organizationId, ctx.user.id, parsed.data.code);
      else await removePhone(ctx.organizationId, ctx.user.id);
    } catch (error) {
      if (error instanceof PhoneError) throw new ApiError(400, error.message);
      throw error;
    }
    return NextResponse.json({ phone: await myPhoneView(ctx.organizationId, ctx.user.id) }, noStore);
  } catch (error) {
    return failure(error);
  }
}
