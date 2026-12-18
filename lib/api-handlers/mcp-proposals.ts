import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { ApiError, context, failure } from "@/lib/kfid/server";
import { currentPrincipal } from "@/lib/integrations/principal";
import { companyAllowsMcp } from "@/lib/integrations/mcp-access";
import { MCP_PENDING_MAX, MCP_PROPOSAL_FRESH_MS, MCP_PROPOSAL_RESOURCE } from "@/lib/mcp/approval";

export const dynamic = "force-dynamic";

/** How long a decided proposal is still listed, so its card keeps Öppna and Ångra while the page is open. */
const DECIDED_SHOWN_MS = 10 * 60 * 1000;

/**
 * Väntar på Godkänn (#62 etapp 6, 2026-12-09): the signed-in person's own proposals from their AI app over MCP, for the Workflow
 * AI chat (features/ai/mcp-approvals.tsx). Those that wait (from the last day, which is as long as Godkänn takes them) and those
 * decided in the last minutes. Godkänn, Avvisa and Ångra go through /api/ai/proposals like every proposal. Only the person's own,
 * in their company, and never inside a key's or an app's call. `enabled`: whether the company allows its own AI apps now.
 */
export async function GET() {
  try {
    const ctx = await context();
    if (currentPrincipal()) throw new ApiError(403, "Förslag godkänns av en person i Workflow.");
    if (ctx.organization.storageMode !== "HINTEK_CLOUD") return NextResponse.json({ enabled: false, proposals: [] }, { headers: { "Cache-Control": "private, no-store" } });
    const now = Date.now();
    const rows = await prisma.aiProposal.findMany({
      where: {
        organizationId: ctx.organizationId, createdById: ctx.user.id, resourceType: MCP_PROPOSAL_RESOURCE, kind: "ACTION",
        OR: [
          { status: "PENDING", createdAt: { gte: new Date(now - MCP_PROPOSAL_FRESH_MS) } },
          { status: { not: "PENDING" }, reviewedAt: { gte: new Date(now - DECIDED_SHOWN_MS) } },
        ],
      },
      orderBy: { createdAt: "asc" }, take: MCP_PENDING_MAX,
      select: { id: true, kind: true, status: true, payload: true, result: true, createdAt: true },
    });
    return NextResponse.json({
      enabled: await companyAllowsMcp(ctx.organizationId),
      proposals: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return failure(error);
  }
}
