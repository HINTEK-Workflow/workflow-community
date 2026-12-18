// The narrow way (HINTEGO ai som agent, steg 3, 2026-12-13; docs/agent-design.md avsnitt 7): a proposal carried out without the
// person's Godkänn, because the person has chosen Tillåt alltid for that kind of change. It is a function of its own, apart from
// POST /api/ai/proposals – `applyProposal` there still refuses every caller that is not the person, and nothing here sets the
// caller aside: the work runs as the run runs, as the AI acting for the person, so a route that refuses such a caller refuses
// here too, and the proposal then simply stays where it is, with Godkänn.
//
// A proposal is carried out only when ALL of this holds, read anew at this very moment:
//   1. it belongs to the run that calls, for the step that calls, and is made by the run's owner – the person the call acts for;
//   2. the run was started by the person's own message (a schedule or an event never carries anything out);
//   3. the company has Tillåt alltid on (the ability allowAlways);
//   4. the person's choice for the kind – or for EVERY tool of a card – is Tillåt alltid;
//   5. the kind and the tools are in the list (lib/agent-runs/permissions.ts), remove nothing and pass the agents' deny list;
//   6. the run has not reached its limit of changes under Tillåt alltid.
// The change is marked as every change the AI makes for a person (RecordChange.via "AI", with the run's id and the step's key,
// which the caller's scope carries), an AdministrationEvent `ai_action` names the run and says "Tillåt alltid", and the proposal
// becomes APPLIED with `always: true` in its result – shown in the panel as done, with Ångra, which is the person's own act.
import "server-only";
import { prisma } from "@/lib/db";
import { AI_NAME } from "@/lib/ai/assistant-name";
import { chatProposalSummary } from "@/lib/ai/chat-proposals";
import { claimProposal, releaseProposal } from "@/lib/ai/proposal-claim";
import { aiMay, getAiSharingPolicy } from "@/lib/ai/sharing-policy";
import { currentPrincipal, currentRunStep } from "@/lib/integrations/principal";
import { ApiError, type Context } from "@/lib/kfid/server";
import { isMcpPayload } from "@/lib/mcp/approval";
import { ToolError } from "@/lib/tools/call-route";
import { RUN_ALWAYS_CHANGES } from "./limits";
import { mayApplyAlways, proposalChanges, type AlwaysRefusal } from "./permissions";
import { readPersonRunPermissions } from "./permissions-server";

type Row = Record<string, unknown>;
export type AlwaysProposal = { id: string; kind: string; status: string; payload: unknown; result: unknown };
export type AlwaysOutcome =
  | { applied: true; proposal: AlwaysProposal }
  /** `refused`: the tool or its route said no (its own words in `reason`); `caller` and `state`: not this run's to carry out now. */
  | { applied: false; why: AlwaysRefusal | "caller" | "state" | "refused"; reason?: string };

/** Changes the run has made under Tillåt alltid so far (what was undone since still counts: it was made). */
export async function alwaysChangesOfRun(run: { id: string; organizationId: string }): Promise<number> {
  const rows = await prisma.aiProposal.findMany({
    where: { agentRunId: run.id, organizationId: run.organizationId, status: { in: ["APPLIED", "UNDONE"] }, result: { path: ["always"], equals: true } },
    select: { kind: true, payload: true }, take: 200,
  });
  return rows.reduce((sum, row) => sum + proposalChanges(row.kind, row.payload), 0);
}

export async function applyUnderAlways(ctx: Context, input: { proposalId: string; runId: string; stepKey: string; now?: Date }): Promise<AlwaysOutcome> {
  const now = input.now ?? new Date();
  // 1. The caller is the run itself: the AI acting for this person in this company, inside the very step that laid the proposal.
  const principal = currentPrincipal();
  const step = currentRunStep();
  if (!principal || principal.kind !== "AI" || principal.actingUserId !== ctx.user.id || principal.organizationId !== ctx.organizationId) return { applied: false, why: "caller" };
  if (!step || step.runId !== input.runId || step.stepKey !== input.stepKey) return { applied: false, why: "caller" };
  const proposal = await prisma.aiProposal.findFirst({ where: { id: input.proposalId, organizationId: ctx.organizationId, createdById: ctx.user.id, agentRunId: input.runId, stepKey: input.stepKey } });
  if (!proposal) return { applied: false, why: "caller" };
  if (proposal.status !== "PENDING") return { applied: false, why: "state" };
  // What a key or an app proposed over MCP is never the run's own.
  if (isMcpPayload(proposal.payload)) return { applied: false, why: "list" };
  const run = await prisma.agentRun.findFirst({ where: { id: input.runId, organizationId: ctx.organizationId, ownerId: ctx.user.id, missionId: null }, select: { id: true, organizationId: true, trigger: true, status: true } });
  if (!run) return { applied: false, why: "caller" };
  if (run.status !== "running") return { applied: false, why: "state" };

  // 2–6. Read anew now: the company's ceiling, the person's choices and what the run has already made.
  const person = { organizationId: ctx.organizationId, userId: ctx.user.id };
  const [policy, permissions, changesSoFar] = await Promise.all([getAiSharingPolicy(ctx.organizationId), readPersonRunPermissions(person), alwaysChangesOfRun(run)]);
  const may = mayApplyAlways({ trigger: run.trigger, companyAllows: policy.enabled && aiMay(policy, "allowAlways"), permissions, kind: proposal.kind, payload: proposal.payload, changesSoFar, limit: RUN_ALWAYS_CHANGES });
  if (!may.ok) return { applied: false, why: may.why };

  // One carrying-out at a time, as for Godkänn: the claim; a Godkänn at the same moment finds the proposal taken.
  if (!(await claimProposal(prisma, { id: proposal.id, organizationId: ctx.organizationId, userId: ctx.user.id, now }))) return { applied: false, why: "state" };
  let done: { id: string; kind: string; status: string; result: unknown };
  try {
    const { carryOutClaimedProposal } = await import("@/lib/api-handlers/ai-proposals");
    done = (await carryOutClaimedProposal(ctx, proposal, { always: { runId: run.id } })).proposal;
  } catch (error) {
    // The tool, its route or the person's rights said no: nothing is carried out, and the proposal waits for Godkänn as usual.
    await releaseProposal(prisma, { id: proposal.id, organizationId: ctx.organizationId, now }).catch(() => undefined);
    const said = error instanceof ApiError || error instanceof ToolError ? error.message : undefined;
    if (!said) console.warn(`[agent-run ${run.id}] always: ${error instanceof Error ? error.name : "error"}`);
    return { applied: false, why: "refused", ...(said ? { reason: said } : {}) };
  }
  // A card whose first step is refused throws like any refusal (lib/ai/chat-card.ts) and waits for Godkänn; one that stops at a later
  // step is carried out as far as it came, exactly as after a Godkänn, and its answer says where it stopped.
  if (proposal.kind !== "CARD" && proposal.kind !== "ACTION") {
    // One change and a card write their own line with the tools they ran (lib/api-handlers/ai-proposals.ts); the other kinds get theirs here.
    await prisma.administrationEvent.create({ data: { organizationId: ctx.organizationId, actorId: ctx.user.id, action: "ai_action",
      detail: `${AI_NAME} sparade under Tillåt alltid (körning ${run.id}): ${chatProposalSummary(proposal.kind, proposal.payload as Row)}`.slice(0, 500) } }).catch(() => undefined);
  }
  return { applied: true, proposal: { id: done.id, kind: done.kind, status: done.status, payload: proposal.payload, result: done.result } };
}
