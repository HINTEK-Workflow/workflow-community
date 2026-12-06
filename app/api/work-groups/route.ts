import { NextResponse } from "next/server";
import { z } from "zod";
import { body, checkOrigin, context, failure, requireAdmin, requireCloudStorage, requireCloudWriteAccess } from "@/lib/kfid/server";
import { deleteWorkGroup, ledWorkGroupIds, listWorkGroups, myWorkGroupIds, saveWorkGroup } from "@/lib/workflow/work-groups-server";

export const dynamic = "force-dynamic";

/**
 * Grupper (2026-12-04, lib/workflow/work-groups.ts). GET: the company's groups for every active member (the pickers of
 * Ansvarig, Mina and "Jag tar den"), with the groups the person is in and leads. POST: Ny grupp, Ändra and Ta bort – only an admin,
 * from the app's own pages (Origin), in Cloud with write access. Every call is bound to the session's company (context).
 */
const noStore = { "Cache-Control": "private, no-store" };
const id = z.string().trim().min(1).max(100);

export async function GET() {
  try {
    const ctx = await context();
    if (ctx.organization.storageMode !== "HINTEK_CLOUD") return NextResponse.json({ groups: [], mine: [], leads: [], canEdit: false }, { headers: noStore });
    const [groups, mine, leads] = await Promise.all([listWorkGroups(ctx.organizationId), myWorkGroupIds(ctx.organizationId, ctx.user.id), ledWorkGroupIds(ctx.organizationId, ctx.user.id)]);
    return NextResponse.json({ groups, mine, leads, canEdit: ctx.admin }, { headers: noStore });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const ctx = await context();
    requireCloudStorage(ctx);
    requireAdmin(ctx);
    await requireCloudWriteAccess(ctx);
    const input = z.discriminatedUnion("action", [
      z.object({ action: z.literal("save"), group: z.unknown() }),
      z.object({ action: z.literal("delete"), id }),
    ]).parse(await body(request));
    const caller = { organizationId: ctx.organizationId, userId: ctx.user.id, admin: ctx.admin };
    if (input.action === "delete") return NextResponse.json(await deleteWorkGroup(caller, input.id));
    return NextResponse.json(await saveWorkGroup(caller, input.group));
  } catch (error) {
    return failure(error);
  }
}
