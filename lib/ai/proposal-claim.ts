import type { Prisma, PrismaClient } from "@prisma/client";

type Db = Pick<PrismaClient, "aiProposal"> | Prisma.TransactionClient;

/** How long a claim holds before a crashed request's claim may be taken again. */
export const APPLY_CLAIM_MS = 2 * 60 * 1_000;

/**
 * One Godkänn at a time (2026-12-08; fixed 2026-12-10): a double click, two tabs or two devices once made two work orders, so a proposal is
 * claimed before it is carried out. The claim is the status ACCEPTED with who and when – a PENDING proposal may not carry a reviewer
 * (the database's AiProposal_review_shape), which is what made every Godkänn fail when the claim was written on a PENDING row. A claim
 * older than APPLY_CLAIM_MS was left by a request that crashed and may be taken again. True: this request holds it.
 */
export async function claimProposal(db: Db, input: { id: string; organizationId: string; userId: string; now: Date }) {
  const claimed = await db.aiProposal.updateMany({
    where: { id: input.id, organizationId: input.organizationId, OR: [{ status: "PENDING" }, { status: "ACCEPTED", reviewedAt: { lt: new Date(input.now.getTime() - APPLY_CLAIM_MS) } }] },
    data: { status: "ACCEPTED", reviewedAt: input.now, reviewedById: input.userId },
  });
  return claimed.count === 1;
}

/** A failed Godkänn frees its claim at once, so the person can try again; only the claim this request made. */
export async function releaseProposal(db: Db, input: { id: string; organizationId: string; now: Date }) {
  await db.aiProposal.updateMany({ where: { id: input.id, organizationId: input.organizationId, status: "ACCEPTED", reviewedAt: input.now }, data: { status: "PENDING", reviewedAt: null, reviewedById: null } });
}

/** Whether a proposal in this state may be claimed now (PENDING, or a claim left by a crashed request). */
export const claimable = (proposal: { status: string; reviewedAt: Date | null }, now = Date.now()) =>
  proposal.status === "PENDING" || (proposal.status === "ACCEPTED" && Boolean(proposal.reviewedAt) && now - proposal.reviewedAt!.getTime() > APPLY_CLAIM_MS);
