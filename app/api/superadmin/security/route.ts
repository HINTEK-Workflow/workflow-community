import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireFreshAuth } from "@/lib/auth/fresh-auth";
import { clearTwoFactorRequiredCache } from "@/lib/auth/two-factor";
import { ApiError, body, checkOrigin, failure, signedInAuth } from "@/lib/kfid/server";
import { ACTIVITY_PAGE, activityQuery } from "@/lib/activity-log/model";
import { pageRequest } from "@/lib/paged-list";
import { platformSecurityLog, recordSecurityEvent } from "@/lib/security/security-log";

export const dynamic = "force-dynamic";

/**
 * Installation → Inloggning → Säkerhet (2026-10-10): whether superadmins must use two-factor, and the
 * installation-level security log – superadmin accounts and the installation's rules only, never a customer's members.
 */
async function superadmin() {
  const auth = await signedInAuth();
  if (!auth) throw new ApiError(401, "Logga in för att fortsätta.");
  if (auth.user.role !== "SUPERADMIN") throw new ApiError(403, "Bara installationens administratör kan göra det.");
  return auth;
}

const noStore = { headers: { "Cache-Control": "private, no-store" } };

export async function GET(request: Request) {
  try {
    await superadmin();
    const params = new URL(request.url).searchParams;
    if (params.get("part") === "log") return NextResponse.json(await platformSecurityLog(activityQuery(params), pageRequest(params, ACTIVITY_PAGE)), noStore);
    // Always on since the security review 2026-11-24 (G-10); `fixed` tells the page it is not a choice.
    return NextResponse.json({ required: true, fixed: true }, noStore);
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const auth = await superadmin();
    const { required } = z.object({ required: z.boolean() }).strict().parse(await body(request));
    if (!required) throw new ApiError(409, "Tvåstegsverifiering krävs alltid för superadmin och kan inte stängas av.");
    await requireFreshAuth(auth.user.id, auth);
    await prisma.systemSettings.upsert({ where: { id: "global" }, update: { requireTwoFactorSuperadmin: required }, create: { id: "global", requireTwoFactorSuperadmin: required } });
    clearTwoFactorRequiredCache();
    await recordSecurityEvent({ type: "two_factor_policy", actorId: auth.user.id, platform: true, detail: required ? "Krävs för superadmin" : "Krävs inte för superadmin", headers: request.headers });
    return NextResponse.json({ ok: true, required });
  } catch (error) {
    return failure(error);
  }
}
