import { NextResponse } from "next/server";
import { z } from "zod";
import { body, checkOrigin, context, failure } from "@/lib/kfid/server";
import { removeRiskBank, riskQuestionsPage, saveRiskBank, saveRiskDraw, saveRiskStepOff } from "@/lib/workflow/risk-questions-server";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store" };

/**
 * Riskfrågor (2026-11-30), Inställningar → Arbetssätt → Riskfrågor. GET: the company's draw, its default bank and the task
 * types with their own bank, for the company's admin. POST: the admin changes the draw, saves a bank, removes a task type's own or
 * turns the risk step off or on for a task type (Ingen riskbedömning).
 * Cloud only; session, company membership, role, Cloud write access (paused and unpaid companies) and Origin are checked on every call.
 */
export async function GET() {
  try {
    const ctx = await context();
    return NextResponse.json(await riskQuestionsPage(ctx), { headers: noStore });
  } catch (error) {
    return failure(error);
  }
}

const family = z.string().trim().min(1).max(100);
const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("draw"), draw: z.unknown() }),
  z.object({ action: z.literal("bank"), family: family.nullable(), questions: z.unknown() }),
  z.object({ action: z.literal("remove_bank"), family }),
  z.object({ action: z.literal("risk_off"), family, off: z.boolean() }),
]);

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const ctx = await context();
    const input = inputSchema.parse(await body(request));
    if (input.action === "draw") await saveRiskDraw(ctx, input.draw);
    else if (input.action === "bank") await saveRiskBank(ctx, input.family, input.questions);
    else if (input.action === "risk_off") await saveRiskStepOff(ctx, input.family, input.off);
    else await removeRiskBank(ctx, input.family);
    return NextResponse.json(await riskQuestionsPage(ctx));
  } catch (error) {
    return failure(error);
  }
}
