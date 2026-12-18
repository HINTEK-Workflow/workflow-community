// The card's steps, safe to carry out again (HINTEGO ai som agent, steg 2, 2026-12-13; docs/agent-design.md avsnitt 11.1). A
// Godkänn on a card runs several writing tools in a row. Were the server stopped in the middle – or the request cut – a new Godkänn
// once ran every step again and made the first records twice. So every step is marked "started" on the proposal BEFORE its tool
// runs and "done" – with what it made – afterwards, and the step's key follows the write into the change history (RecordChange,
// through runAsRunStep). A new Godkänn then:
//   - takes a step marked done as it is, and never runs it again;
//   - for a step marked started whose tool writes its change row in the SAME transaction as the record (CHECKABLE_CARD_TOOLS):
//     looks the key up – the row there means the record was made (it is taken with its id), no row means nothing was saved, and
//     the step runs;
//   - for a step marked started whose tool does not write such a row: does NOT run it again. Nobody can tell whether it was
//     saved, so the card stops there and the person is asked to look in Workflow.
// The marks live in the proposal's `result` while it is claimed (status ACCEPTED), and are replaced by the card's result when the
// card is done.
import "server-only";
import { prisma } from "@/lib/db";
import { runAsRunStep } from "@/lib/integrations/principal";
import { CardStepUnclear } from "@/lib/ai/chat-card";

type Row = Record<string, unknown>;
export type CardStepMade = { created: Row; before: Row | null; url: string };
type Mark = { state: "started" } | ({ state: "done" } & CardStepMade);
type Progress = Record<string, Mark>;

/** The key of step `n` (1-based) of a card: unique for the proposal, so it is the same when the step is tried again. */
export const cardStepKey = (proposalId: string, n: number) => `card:${proposalId}:${n}`;

/**
 * Tools whose route writes the created record's row in RecordChange in the same transaction as the record, with the record's own
 * id: the entity type the row has. For every other tool a step that was started cannot be checked afterwards.
 */
export const CHECKABLE_CARD_TOOLS: Readonly<Record<string, string>> = { create_work_order: "TASK", create_maintenance_part: "MACHINE", create_maintenance_plan: "MAINTENANCE_PLAN" };

export const CARD_STEP_UNCLEAR_TEXT = "Det går inte att se om steget hann sparas förra gången. Kontrollera i Workflow om det finns, innan du gör något mer.";

const readProgress = (result: unknown): Progress => {
  const saved = (result as { progress?: unknown } | null)?.progress;
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
  const out: Progress = {};
  for (const [key, value] of Object.entries(saved as Record<string, unknown>)) {
    const mark = value as { state?: unknown; created?: unknown; before?: unknown; url?: unknown } | null;
    if (mark?.state === "started") out[key] = { state: "started" };
    else if (mark?.state === "done" && mark.created && typeof mark.created === "object") out[key] = { state: "done", created: mark.created as Row, before: (mark.before as Row | null) ?? null, url: typeof mark.url === "string" ? mark.url : "" };
  }
  return out;
};

/**
 * Runs one step of a claimed card with its marks. `run` is the step itself (the tool, as the person). Throws CardStepUnclear
 * when the step was started before and nobody can tell whether it was saved.
 */
export function cardStepRunner(proposal: { id: string; organizationId: string; agentRunId: string | null; result: unknown }) {
  const progress = readProgress(proposal.result);
  // Only while this request's claim stands: a card that is decided keeps its result.
  const save = () => prisma.aiProposal.updateMany({ where: { id: proposal.id, organizationId: proposal.organizationId, status: "ACCEPTED" }, data: { result: { progress } as never } });
  return async function step(tool: string, index: number, run: () => Promise<CardStepMade>): Promise<CardStepMade> {
    const n = String(index + 1);
    const stepKey = cardStepKey(proposal.id, index + 1);
    const mark = progress[n];
    if (mark?.state === "done") return { created: mark.created, before: mark.before, url: mark.url };
    if (mark?.state === "started") {
      const entityType = CHECKABLE_CARD_TOOLS[tool];
      if (!entityType) throw new CardStepUnclear(CARD_STEP_UNCLEAR_TEXT);
      const row = await prisma.recordChange.findFirst({ where: { organizationId: proposal.organizationId, stepKey, entityType, action: "CREATED" }, orderBy: { createdAt: "asc" }, select: { entityId: true } });
      if (row) {
        // Made the last time: taken with its id (no version: Ångra then leaves it, and says so, instead of guessing).
        const made: CardStepMade = { created: { id: row.entityId, recovered: true }, before: null, url: "" };
        progress[n] = { state: "done", ...made };
        await save();
        return made;
      }
    }
    progress[n] = { state: "started" };
    await save();
    let made: CardStepMade;
    try {
      made = await runAsRunStep({ runId: proposal.agentRunId, stepKey }, run);
    } catch (error) {
      // The tool itself said no: nothing of the step was saved, so it may be tried again.
      delete progress[n];
      await save().catch(() => undefined);
      throw error;
    }
    progress[n] = { state: "done", ...made };
    await save();
    return made;
  };
}
