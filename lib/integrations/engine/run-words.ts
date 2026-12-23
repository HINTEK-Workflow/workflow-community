import { AI_NAME } from "@/lib/ai/assistant-name";

/**
 * Körloggen (Integrationsmotorn Del 2): the closed lists a row of the run log is written in, and the words the page shows for them.
 * Kept apart from ./run-log.ts and ./run.ts, which read the database and the network, so a page can import them.
 */
export const RUN_OUTCOMES = ["ok", "http", "blocked", "dns", "timeout", "too-large", "network", "request"] as const;
export type RunOutcome = (typeof RUN_OUTCOMES)[number];
export const RUN_KINDS = ["call", "test", "token"] as const;
export type RunKind = (typeof RUN_KINDS)[number];
export const RUN_VIAS = ["person", "ai", "mcp", "system"] as const;
export type RunVia = (typeof RUN_VIAS)[number];

export const RUN_KIND_LABEL: Record<RunKind, string> = { call: "Anrop", test: "Kontrollera", token: "Inloggning" };
export const RUN_VIA_LABEL: Record<RunVia, string> = { person: "En person", ai: AI_NAME, mcp: "En AI-app (MCP)", system: "Workflow" };
export const RUN_OUTCOME_LABEL: Record<RunOutcome, string> = {
  ok: "Gick bra", http: "Tjänsten svarade med ett fel", blocked: "Adressen får inte nås", dns: "Namnet kunde inte slås upp", timeout: "Inget svar inom tidsgränsen",
  "too-large": "Svaret var för stort", network: "Ingen kontakt", request: "Anropet gjordes inte",
};

/** One row as the page gets it: nothing but what the log holds. */
export type RunRow = { id: string; at: string; templateId: string; connector: string; operationId: string; kind: RunKind; via: RunVia; ok: boolean; status: number | null; outcome: RunOutcome; durationMs: number };
