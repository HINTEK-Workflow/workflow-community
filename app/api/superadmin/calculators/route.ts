import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, body, checkOrigin, failure, signedInAuth } from "@/lib/kfid/server";
import { calculatorVisibility, saveCalculatorVisibility } from "@/lib/calculators/visibility-server";

export const dynamic = "force-dynamic";

/**
 * Installation → Drift och säkerhet → Kalkylatorer (2026-12-18): the product owner's switch for the calculators
 * that are not yet verified. Off by default: only Effekt och ström is shown.
 */
async function superadmin() {
  const auth = await signedInAuth();
  if (!auth) throw new ApiError(401, "Logga in för att fortsätta.");
  if (auth.user.role !== "SUPERADMIN") throw new ApiError(403, "Bara installationens administratör kan göra det.");
  return auth;
}

export async function GET() {
  try {
    await superadmin();
    return NextResponse.json(await calculatorVisibility(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    await superadmin();
    const input = z.object({ all: z.boolean() }).strict().parse(await body(request));
    await saveCalculatorVisibility(input);
    return NextResponse.json(input);
  } catch (error) {
    return failure(error);
  }
}
