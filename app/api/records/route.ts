import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  context,
  failure,
  body,
  checkOrigin,
  requireAdmin,
  requireCloudStorage,
  requireCloudWriteAccess,
  requireWorkflowPermission,
  requireModule,
} from "@/lib/kfid/server";
import { customerInvoiceCounts, listRecords, recordQuery } from "@/lib/kfid/records";
import { BULK_LIMIT, planArchive, planBulk } from "@/lib/kfid/bulk-selection";
import { mayPickCustomer, pickerAnswer, PICKER_PAGE_LIMIT, readsCustomerRegister } from "@/lib/kfid/customer-picker-fields";
/** The customer register's list, trash and bulk actions. */
export async function GET(request: Request) {
  try {
    const ctx = await context();
    requireCloudStorage(ctx);
    // Ta bort kund (ärende #37): the invoices of the customers about to be removed, for the warning; only for whoever may remove.
    const usage = new URL(request.url).searchParams.get("usage");
    if (usage !== null) {
      requireAdmin(ctx);
      const ids = z.array(z.string().min(1).max(100)).max(BULK_LIMIT).parse(usage.split(",").filter(Boolean));
      return NextResponse.json({ invoices: await customerInvoiceCounts(ctx.organizationId, ids) });
    }
    const query = recordQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    // Papperskorgen hör till Kunder-sidan (den objektiva analysen 2026-10-24): den som väljer kund i ett jobb utan att ha
    // Kunder (customers:read) får listan att välja ur, men aldrig de borttagna kunderna.
    // Arkiverade (ärende #37) likewise: a page of the register, never the picker's.
    if (query.trash === "true" || query.archived === "true") requireWorkflowPermission(ctx, "customers", "read");
    if (readsCustomerRegister(ctx)) return NextResponse.json(await listRecords(ctx, query));
    // Beslut 10 (2026-11-01): the picker is for someone who can make or change a job; for anyone else the answer is empty.
    if (!mayPickCustomer(ctx)) return NextResponse.json({ items: [], total: 0, page: 1, pages: 1, limit: PICKER_PAGE_LIMIT });
    // Without Kunder (2026-10-24): only the picker's answer – active customers by name that match on the picker's
    // own fields, at most 20, with those fields only (lib/kfid/customer-picker-fields.ts). The register itself is refused.
    const read = await listRecords(ctx, { ...query, sort: "name", direction: "asc", page: 1, limit: 100, counts: undefined });
    return NextResponse.json(pickerAnswer(read as unknown as { items: Record<string, unknown>[]; limit: number }, query.q));
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const ctx = await context();
    requireCloudStorage(ctx);
    await requireCloudWriteAccess(ctx);
    requireModule(ctx, "customers");
    const input = z
      .object({
        kind: z.literal("customers"),
        action: z.enum(["delete", "restore", "purge", "archive", "unarchive"]),
        ids: z.array(z.string().min(1).max(100)).min(1).max(BULK_LIMIT),
      })
      .parse(await body(request));
    requireAdmin(ctx);
    const ids = [...new Set(input.ids)];
    // Arkivera (ärende #37): the customer stays with everything it has; it only leaves the list and the pickers. Ta tillbaka undoes it.
    if (input.action === "archive" || input.action === "unarchive") {
      const archive = input.action === "archive";
      const plan = await prisma.$transaction(async (tx) => {
        const records = await tx.customer.findMany({ where: { id: { in: ids }, organizationId: ctx.organizationId, ownCompany: false }, select: { id: true, deletedAt: true, archivedAt: true } });
        const decided = planArchive(archive, ids, records);
        if (decided.apply.length) await tx.customer.updateMany({ where: { id: { in: decided.apply }, organizationId: ctx.organizationId }, data: { archivedAt: archive ? new Date() : null, version: { increment: 1 } } });
        return decided;
      });
      return NextResponse.json({ ok: true, count: plan.apply.length, failed: plan.failed });
    }
    const action = input.action;
    // Dokument (0.87.0): the files of the customers removed for good go after the commit; the rows go with the customer.
    let documentFiles: string[] = [];
    // Every record is checked on its own (organisation, state); one that does not fit is reported, the rest goes through.
    const plan = await prisma.$transaction(
      async (tx) => {
        const records = await tx.customer.findMany({
          // The company's own record (Eget företag) is not a customer to remove; it is reported as not found.
          where: { id: { in: ids }, organizationId: ctx.organizationId, ownCompany: false },
          select: { id: true, deletedAt: true },
        });
        const decided = planBulk(action, ids, records);
        if (!decided.apply.length) return decided;
        if (action === "purge") {
          // Loaded only here (like app/api/workspace): lib/documents/server is server-only, and the database tests load this route.
          const { documentFilesOfCustomers } = await import("@/lib/documents/server");
          documentFiles = await documentFilesOfCustomers(tx, ctx.organizationId, records.filter((record) => record.deletedAt && decided.apply.includes(record.id)).map((record) => record.id));
          await tx.customer.deleteMany({
            where: {
              id: { in: decided.apply },
              organizationId: ctx.organizationId,
              deletedAt: { not: null },
            },
          });
          // Removed for good: who and how many stands in the company's history, never the names (sluttestet 2026-12-23).
          await tx.administrationEvent.create({ data: { organizationId: ctx.organizationId, actorId: ctx.user.id, action: "customers_purged",
            detail: decided.apply.length === 1 ? "Tog bort en kund för gott." : `Tog bort ${decided.apply.length} kunder för gott.` } });
        } else
          await tx.customer.updateMany({
            where: { id: { in: decided.apply }, organizationId: ctx.organizationId },
            data: {
              deletedAt: action === "delete" ? new Date() : null,
              version: { increment: 1 },
            },
          });
        return decided;
      },
      { timeout: 15000 },
    );
    if (documentFiles.length) {
      const { removeStoredFiles } = await import("@/lib/documents/server");
      await removeStoredFiles(documentFiles);
    }
    return NextResponse.json({ ok: true, count: plan.apply.length, failed: plan.failed });
  } catch (e) {
    return failure(e);
  }
}
