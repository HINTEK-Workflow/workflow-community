import { NextResponse } from "next/server";
import { z } from "zod";
import { choicesOf, switchCompany } from "@/lib/auth/company-switch";
import { ApiError } from "@/lib/kfid/errors";
import { body, checkOrigin, failure, signedInUser } from "@/lib/kfid/server";

/**
 * Byt företag i profilmenyn (2026-12-18): the signed-in person's companies, and the switch to one of them. A person signed
 * in only – never an API or MCP key or Workflow AI (the security group is blocked for them, lib/tools/route-register.ts) – and only
 * to a company they are an active member of, or – a superadmin – one that has asked for support (lib/auth/company-switch.ts). Origin is checked on the switch.
 */
async function person() {
  const user = await signedInUser();
  if (!user) throw new ApiError(401, "Logga in för att fortsätta.");
  return user;
}

export async function GET() {
  try {
    const user = await person();
    return NextResponse.json({ active: user.activeOrganizationId ?? null, companies: await choicesOf(user) });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await person();
    const input = z.object({ organizationId: z.string().trim().min(1).max(64) }).parse(await body(request));
    await switchCompany(user.id, input.organizationId, user.role);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
