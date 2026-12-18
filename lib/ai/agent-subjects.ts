/**
 * What an AI run may be about, per agent (lib/ai/run-ledger.ts). The reviewer reviews only a verified protocol. The assistant answers in a
 * verified conversation, and since Agenter (2026-11-21) also runs a mission's AI step (lib/agent-runs/start-from-schedule.ts) – before 2026-12-08 that
 * step was refused here, so every mission that let Workflow AI work with tools failed. Pure, so the rule is tested without a database.
 * Returns the refusal in Swedish, or null when the subject is allowed.
 */
export function agentSubjectAllowed(agentId: string, subjectType: string): string | null {
  if (agentId === "kfid-control-review" && subjectType !== "WORKFLOW_TASK") return "Granskaren kräver ett verifierat protokoll.";
  // AGENT_RUN (2026-12-13): a round of a run the person started with a message (lib/agent-runs).
  if (agentId === "workflow-assistant" && subjectType !== "WORKFLOW_ASSISTANT" && subjectType !== "AGENT_MISSION" && subjectType !== "AGENT_RUN")
    return "Workflow-assistenten kräver en verifierad konversation.";
  return null;
}
