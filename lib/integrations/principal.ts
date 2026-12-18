import { AsyncLocalStorage } from "node:async_hooks";
import { AI_NAME } from "@/lib/ai/assistant-name";

/**
 * The API/MCP server (2026-09-30: one core, the same permissions everywhere). A call with an issued key runs
 * the ordinary route handlers inside this scope; `context()` then loads the member the key acts for instead of the
 * browser session, so every existing tenant, role, permission, legal and write check applies unchanged. The scope is
 * only ever set by the tool dispatcher after the key has been verified – never from a request header.
 */
export type IntegrationPrincipal = {
  keyId: string;
  keyName: string;
  /**
   * AGENT (Agenter, 2026-11-21): a mission's run, acting as its owner; the owner's own rights decide everything.
   * AI (#62, 2026-12-09): Workflow AI's own tool calls in the chat, acting as the signed-in person. The routes then see a
   * caller that is not the person (`ctx.integration` set, no fresh sign-in), so every guard against keys also holds for the AI.
   */
  kind: "API" | "MCP" | "AGENT" | "AI";
  organizationId: string;
  actingUserId: string;
  scopes: string[];
  /** An app connected through OAuth (2026-10-02) rather than an issued key; only changes how it is named in logs. */
  via?: "oauth";
};

const storage = new AsyncLocalStorage<IntegrationPrincipal>();

export function runAsPrincipal<T>(principal: IntegrationPrincipal, work: () => Promise<T>) {
  return storage.run(principal, work);
}

export function currentPrincipal() {
  return storage.getStore() ?? null;
}

/** Workflow AI's tool calls in the chat: the person's own rights, as a caller that is not the person (#62). */
export function aiPrincipal(person: { organizationId: string; userId: string }): IntegrationPrincipal {
  return { keyId: "ai:chat", keyName: AI_NAME, kind: "AI", organizationId: person.organizationId, actingUserId: person.userId, scopes: [] };
}

/** Runs Workflow AI's own tool work as the AI principal (#62). */
export function runAsAi<T>(person: { organizationId: string; userId: string }, work: () => Promise<T>) {
  return runAsPrincipal(aiPrincipal(person), work);
}

/**
 * Where a change came from (#62, 2026-12-09): "via Workflow AI", "via MCP", "via API-nyckel" or "via agent" in a record's
 * Ändringshistorik. A key, an app or an agent is its principal; a change the person approved in the chat (Godkänn) runs in the
 * person's own session inside `runVia("AI")`. Null: the person did it in Workflow.
 */
export type ChangeVia = IntegrationPrincipal["kind"];
const viaStorage = new AsyncLocalStorage<ChangeVia>();

export function runVia<T>(via: ChangeVia, work: () => Promise<T>) {
  return viaStorage.run(via, work);
}

export function currentVia(): ChangeVia | null {
  return currentPrincipal()?.kind ?? viaStorage.getStore() ?? null;
}

/**
 * The agent run and the step a piece of work belongs to (lib/agent-runs, 2026-12-13): it follows the work to the change history
 * (RecordChange.runId and stepKey) the same way `via` does, so a change can be traced to its run and a step is never made twice.
 * A card approved outside a run has its steps' keys too (lib/ai/card-steps.ts); then `runId` is null.
 */
export type RunStep = { runId: string | null; stepKey: string };
const runStepStorage = new AsyncLocalStorage<RunStep>();

export function runAsRunStep<T>(step: RunStep, work: () => Promise<T>) {
  return runStepStorage.run(step, work);
}

export function currentRunStep(): RunStep | null {
  return runStepStorage.getStore() ?? null;
}
