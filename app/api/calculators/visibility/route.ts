import { NextResponse } from "next/server";
import { failure } from "@/lib/kfid/server";
import { calculatorVisibility } from "@/lib/calculators/visibility-server";

export const dynamic = "force-dynamic";

/**
 * Which calculators the Kalkylator shows (2026-12-18): the product owner's switch, read by the app and by the public demo, so
 * it needs no sign-in. It says only on or off; the calculators run in the browser and send nothing, so this is what is shown, not a
 * permission.
 */
export async function GET() {
  try {
    return NextResponse.json(await calculatorVisibility(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return failure(error);
  }
}
