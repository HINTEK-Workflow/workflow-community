import { NextResponse } from "next/server";
import { publicInstance } from "@/lib/instance";
import { prisma } from "@/lib/db";
import { aiSharingPolicySchema, getAiSharingPolicy, getStoredAiSharingPolicy, historyDefault, operatorPausedText } from "@/lib/ai/sharing-policy";
import { ApiError, body, checkOrigin, context, failure } from "@/lib/kfid/server";
import { azureSettings } from "@/lib/ai/azure-settings-server";
import { parseCompanyKey } from "@/lib/ai/company-key";
import { webSearchRefusal, webSearchStatusFor } from "@/lib/ai/web-search-server";
import { mcpAllowedOf } from "@/lib/integrations/mcp-access";
import { AI_NAME } from "@/lib/ai/assistant-name";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await context();
    // As it applies: while Workflow has AI off (pausedByOperator) the page says so and its switches are locked (2026-12-08).
    const policy = await getAiSharingPolicy(ctx.organizationId);
    return NextResponse.json({
      policy,
      canManage: ctx.admin,
      webSearch: await webSearchStatusFor(ctx.organizationId, policy),
      // Låt er egen AI arbeta i Workflow (MCP) (#62 etapp 3, 2026-12-09): as it applies (off in Cloud until the admin turns it
      // on, on in Community), read here so the AI page shows it; it is still changed only through /api/integration-keys.
      mcpAllowed: mcpAllowedOf(policy, publicInstance().community),
    });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const ctx = await context();
    if (!ctx.admin) throw new ApiError(403, "Bara en företagsadministratör kan göra det.");
    const sent = aiSharingPolicySchema.parse(await body(request));
    // As saved: the admin's own choices, and whether Workflow has switched AI off for the company.
    const before = await getStoredAiSharingPolicy(ctx.organizationId);
    // Workflow AI för företaget (2026-12-08): while Workflow has AI off, the company can neither switch it on nor change its choices.
    if (before.pausedByOperator) throw new ApiError(409, operatorPausedText(publicInstance().operator));
    if (sent.enabled && !sent.shareChatContent)
      throw new ApiError(400, "Chattinnehåll måste vara godkänt för att AI ska kunna aktiveras.");
    // Only a profile Workflow has released can be chosen (2026-10-24); EU is released when Azure is switched on.
    const azureOn = (await azureSettings()).requested;
    if (sent.profile === "eu" && before.profile !== "eu" && !azureOn)
      throw new ApiError(400, `AI-profilen EU är inte släppt av ${publicInstance().operator} ännu.`);
    const profileChosen = before.profileChosen || sent.profile !== before.profile;
    // F4 (2026-11-21): a Cloud company that switches AI on without having chosen a profile gets EU, the safest default.
    const euByDefault = !publicInstance().community && sent.enabled && !before.enabled && !profileChosen && azureOn;
    // The MCP switch is changed only through /api/integration-keys (API och MCP, and the AI page's own box): this save keeps what is
    // saved, whatever it sends.
    // So is the company's own weekly quota, which only the superadmin sets, and the company's own AI key (its own card and endpoint).
    // Tidigare frågor i samma konversation is on from the start when AI is switched on (#69, beslut 2026-12-11), unless the admin has
    // chosen it themselves; a company whose AI is already on keeps its saved choice.
    const policy = { ...sent, ...historyDefault(before, sent), profile: euByDefault ? "eu" as const : sent.profile, profileChosen, mcpAllowed: before.mcpAllowed, weeklyQuotaKr: before.weeklyQuotaKr, continueOnCredits: before.continueOnCredits, ownKey: before.ownKey, pausedByOperator: before.pausedByOperator };

    // EU-kravet med egen AI-nyckel (2026-11-27): the requirement switched on pauses an OpenAI key or an unattested Azure resource; the
    // history says so, and every AI call says it too.
    const own = parseCompanyKey(before.ownKey);
    const ownKeyEuStop = policy.requireEu && !before.requireEu && own.on
      ? own.provider === "openai" ? "egen AI-nyckel pausad: OpenAI är spärrad med EU-kravet" : !own.euAttested ? "egen AI-nyckel pausad tills admin intygat att Azure-resursen ligger i EU och modellen körs inom EU" : null
      : null;
    // Webbsökning (#69): never on together with the EU requirement, an own key or AI off, and only once Workflow has tried it.
    if (policy.webSearch) {
      const refusal = await webSearchRefusal(ctx.organizationId, policy);
      if (refusal && !before.webSearch) throw new ApiError(409, `Webbsökning kan inte slås på. ${refusal}`);
      if (refusal) policy.webSearch = false;
    }
    await prisma.$transaction(async (tx) => {
      await tx.workspaceSettings.upsert({
        where: { organizationId: ctx.organizationId },
        create: { organizationId: ctx.organizationId, aiPolicy: policy },
        update: { aiPolicy: policy },
      });
      await tx.administrationEvent.create({
        data: {
          actorId: ctx.user.id,
          organizationId: ctx.organizationId,
          action: "ai_sharing_policy_updated",
          detail: policy.enabled
            ? `Uppdaterade företagets val för delning med ${AI_NAME} (AI-profil ${policy.profile === "eu" ? "EU" : "Standard"}${policy.requireEu ? ", kräver EU" : ""}${policy.webSearch ? ", webbsökning på" : ""}${ownKeyEuStop ? `; ${ownKeyEuStop}` : ""}).`
            : `Stängde av företagets delning med ${AI_NAME}.`,
        },
      });
    });
    return NextResponse.json({ policy, webSearch: await webSearchStatusFor(ctx.organizationId, policy), ...(ownKeyEuStop ? { notice: `Företagets ${ownKeyEuStop}.` } : {}) });
  } catch (error) {
    return failure(error);
  }
}
