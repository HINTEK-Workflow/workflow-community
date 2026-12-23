import { prisma } from "@/lib/db";
import type { CalculatorVisibility } from "@/lib/calculators/kalkylator/list";

/**
 * Kalkylatorer (2026-12-18): "Dölj alla andra kalkylatorer till dessa verkligen är verifierade, lägg en visning av på under
 * superadmin". The product owner's switch in SystemSettings.calculators; empty or unreadable = only the verified calculators.
 */
export async function calculatorVisibility(): Promise<CalculatorVisibility> {
  const row = await prisma.systemSettings.findUnique({ where: { id: "global" }, select: { calculators: true } });
  const value = (row?.calculators ?? {}) as { all?: unknown };
  return { all: value.all === true };
}

export async function saveCalculatorVisibility(next: CalculatorVisibility) {
  await prisma.systemSettings.upsert({ where: { id: "global" }, update: { calculators: next }, create: { id: "global", calculators: next } });
}
