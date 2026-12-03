import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ApiError, requireModule, type Context } from "@/lib/kfid/server";
import { callerOf, requireMaintenance } from "./server";

/**
 * Var (2026-12-02, beslut 2): a work order may be done at a machine in Underhåll instead of a customer's place. The machine
 * is chosen anew only by someone who may see Underhåll, in a company that has it on, and only among the company's own machines;
 * the machine's place is then where the work is done and the work order shows in the machine's history. A machine set before
 * (an alarm's work order, Från ronden) stays on a save by anyone. The registers stay separate: nothing is copied between them.
 * Where such work orders are shown: ./machine-places-server.ts.
 */
type Db = Prisma.TransactionClient | typeof prisma;

export async function requireWorkOrderMachine(ctx: Context, machinePartId: string, db: Db = prisma) {
  requireModule(ctx, "upkeep");
  requireMaintenance(callerOf(ctx), "read");
  const part = await db.machinePart.findFirst({ where: { id: machinePartId, organizationId: ctx.organizationId }, select: { id: true, name: true, customerId: true, placeId: true } });
  if (!part) throw new ApiError(400, "Maskinen hittades inte i Underhåll.");
  return part;
}
