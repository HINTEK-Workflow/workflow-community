import { z } from "zod";
import { prisma } from "@/lib/db";
import { AI_PROFILE_IDS } from "@/lib/ai/azure-settings";
import { companyKeySchema } from "@/lib/ai/company-key";
import { AI_NAME } from "@/lib/ai/assistant-name";

/**
 * Vad Workflow AI får göra (2026-10-09: "Vad AI får göra är en admin-inställning, men ju mer den kan desto
 * bättre"): one switch per capability, on from the start for new and existing companies (a policy saved before the
 * switches existed has none and gets them all on). The server checks each switch at every call; the person's own
 * permissions, the sharing choices and the credits still apply on top.
 */
export const AI_ABILITIES = ["chatProposals", "moreToolCalls", "teamOverview", "riskTogether", "backgroundRuns", "allowAlways"] as const;
export type AiAbility = (typeof AI_ABILITIES)[number];
/**
 * The abilities that are off until the company's admin switches them on (2026-12-13). Arbeta i bakgrunden – a run that goes on after
 * the request (lib/agent-runs) – starts off for every company, new and existing: a policy saved before the switch existed has none
 * and reads as off.
 */
export const AI_ABILITIES_OFF_FROM_START: readonly AiAbility[] = ["backgroundRuns"];
/** Every ability as it is from the start: on, except those in AI_ABILITIES_OFF_FROM_START. */
export const allAiAbilities = (): Record<AiAbility, boolean> => ({ chatProposals: true, moreToolCalls: true, teamOverview: true, riskTogether: true, backgroundRuns: false, allowAlways: true });
const abilitiesSchema = z.object({
  /** Förslag från chatten: create/change work orders, material rows, time, planning and quotes – always as a proposal. */
  chatProposals: z.boolean().default(true),
  /** Up to 5 tool calls instead of 3 when the question is a work request. */
  moreToolCalls: z.boolean().default(true),
  /** Lagöversikt (list_team_work) in the chat, API v1 and MCP – only what the person may read in Workflow's lists. */
  teamOverview: z.boolean().default(true),
  /** Riskbedömning tillsammans: hazards and measures for the extended one; never answers the simplified one's questions. */
  riskTogether: z.boolean().default(true),
  /** Arbeta i bakgrunden (2026-12-13): a work request becomes a run that goes on after the request. Off from the start. */
  backgroundRuns: z.boolean().default(false),
  /**
   * Tillåt alltid (steg 3, 2026-12-13): the company's ceiling, on from the start. Off: nobody's Tillåt alltid carries anything out –
   * every change waits for Godkänn, whatever the person has chosen (lib/agent-runs/permissions.ts).
   */
  allowAlways: z.boolean().default(true),
});

export const aiSharingPolicySchema = z.object({
  enabled: z.boolean().default(false),
  shareChatContent: z.boolean().default(false),
  shareCustomers: z.boolean().default(false),
  shareControls: z.boolean().default(false),
  shareDocuments: z.boolean().default(false),
  // Tidigare frågor i samma konversation. On from the start when a company switches AI on (#69, beslut 2026-12-11; historyDefault below):
  // without it a follow-up ("ja, gör det") reaches the model alone. A policy saved before that keeps what it has.
  shareConversationHistory: z.boolean().default(false),
  /** The admin has chosen Tidigare frågor themselves (then switching AI on never changes it). Set by the server. */
  historyChosen: z.boolean().optional(),
  // The person own tasks, work orders and projects in numbers and short rows, names as aliases (2026-10-01).
  shareWork: z.boolean().default(false),
  // Dagsammanställningen (2026-10-02): the one thing Workflow AI does while nobody uses the app – a short digest of the
  // day, written at night. Off until the company's admin chooses it.
  dailyDigest: z.boolean().default(false),
  // Maskinanalys (0.19.0): the company lets Workflow AI word an explanation of a machine suggestion (code, counts and the machine's own short text, source as alias). Off until chosen.
  shareMachines: z.boolean().default(false),
  // EU (2026-10-19): all AI for this company is processed in the EU only, or not at all.
  requireEu: z.boolean().default(false),
  // AI-profil (2026-10-24): the profile the company's admin chose among those Workflow released. In Cloud a company that switches
  // AI on without having chosen a profile gets EU (2026-11-21, F4); the admin may switch to Standard.
  profile: z.enum(AI_PROFILE_IDS).catch("standard").default("standard"),
  /** The admin has chosen a profile themselves (then F4's default never changes it). Set by the server. */
  profileChosen: z.boolean().default(false),
  // Tillåt egna AI-appar (MCP) (2026-11-21, F6): the company's own AI (ChatGPT, Claude, Copilot …) may connect over MCP. Off in
  // Cloud until the admin turns it on; Community keeps MCP on. Changed only under Inställningar → API och MCP (mcp-access.ts).
  mcpAllowed: z.boolean().optional(),
  // Fortsätt med krediter när veckans kvot är slut (2026-11-21): the admin's choice; off from the start.
  continueOnCredits: z.boolean().default(false),
  // The company's own weekly quota in kr (the superadmin's, under Kundföretag); none = the installation's. Kept by the admin's saves.
  weeklyQuotaKr: z.number().int().min(0).max(10_000).optional(),
  // Använd företagets egen AI-nyckel (2026-11-27): written only by lib/ai/company-key-server.ts; kept by the other saves.
  ownKey: companyKeySchema.optional().catch(undefined),
  // Workflow AI för företaget (2026-12-08): the superadmin has switched the company's AI off. Written only by setAiPausedByOperator
  // (Kundföretag, Cloud); kept by every other save. While it is set the policy is read as AI off (effectiveAiPolicy), and `enabled`
  // keeps the admin's own choice for when Workflow switches AI on again.
  pausedByOperator: z.boolean().optional().catch(undefined),
  // Webbsökning (#69, beslut 2026-12-12): the admin's choice, off from the start; whether it may be used is lib/ai/web-search.ts.
  webSearch: z.boolean().default(false),
  allowedModules: z.array(z.enum(["KFID"])).max(1).default([]),
  abilities: abilitiesSchema.default(allAiAbilities),
});

export type AiSharingPolicy = z.infer<typeof aiSharingPolicySchema>;

export const disabledAiSharingPolicy: AiSharingPolicy = {
  enabled: false,
  shareChatContent: false,
  shareCustomers: false,
  shareControls: false,
  shareDocuments: false,
  shareConversationHistory: false,
  shareWork: false,
  dailyDigest: false,
  shareMachines: false,
  requireEu: false,
  profile: "standard",
  profileChosen: false,
  continueOnCredits: false,
  webSearch: false,
  allowedModules: [],
  abilities: allAiAbilities(),
};

/**
 * Tidigare frågor i samma konversation – på från början (#69, beslut 2026-12-11). When a save switches the company's AI on (it was
 * off as saved) and the admin has never chosen Tidigare frågor themselves, it is switched on with it; the admin sees the tick and may
 * take it away. A company whose AI is already on keeps what it has saved – nothing is changed for it here or by any data fill – and
 * once the admin has changed the choice, switching AI off and on again leaves it alone. Pure.
 */
export function historyDefault(before: Pick<AiSharingPolicy, "enabled" | "shareConversationHistory" | "historyChosen">, sent: Pick<AiSharingPolicy, "enabled" | "shareConversationHistory">) {
  const historyChosen = Boolean(before.historyChosen) || sent.shareConversationHistory !== before.shareConversationHistory;
  const byDefault = sent.enabled && !before.enabled && !historyChosen;
  return { shareConversationHistory: byDefault ? true : sent.shareConversationHistory, historyChosen };
}

/** Whether the company's admin lets Workflow AI do this: on unless switched off – or, for an ability that starts off, only when switched on. */
export function aiMay(policy: { abilities?: Partial<Record<AiAbility, boolean>> } | null | undefined, ability: AiAbility) {
  if (AI_ABILITIES_OFF_FROM_START.includes(ability)) return policy?.abilities?.[ability] === true;
  return policy?.abilities?.[ability] !== false;
}

/**
 * Whether this company's work requests may become runs in the background (lib/agent-runs): the company's AI is on, it shares the
 * chat and the work, and its admin has switched Arbeta i bakgrunden on. Pure.
 */
export function mayRunInBackground(policy: AiSharingPolicy) {
  return policy.enabled && policy.shareChatContent && sharesWork(policy) && aiMay(policy, "backgroundRuns");
}

/**
 * The policy as every AI call reads it: when Workflow has switched the company's AI off (pausedByOperator), AI is off – the same path as
 * when the company's admin switches it off, so the chat, the agents, the proposals, the digest, import, voice and every other AI call
 * stop, and the chat's rule answers without a model go on as before. Pure.
 */
export function effectiveAiPolicy(policy: AiSharingPolicy): AiSharingPolicy {
  return policy.pausedByOperator ? { ...policy, enabled: false } : policy;
}

/** What the company is told while the operator (Workflow in Cloud) has its AI off: why, and that the admin cannot change it. */
export const operatorPausedText = (operator: string) =>
  `${operator} har stängt av ${AI_NAME} för företaget. Företagets admin kan inte slå på det själv. Kontakta ${operator} om ni vill att det slås på igen.`;

/** The policy as saved: for the code that writes it (it keeps the admin's own `enabled` while Workflow has AI off). */
export function parseStoredAiSharingPolicy(value: unknown): AiSharingPolicy {
  const parsed = aiSharingPolicySchema.safeParse(value);
  return parsed.success ? parsed.data : disabledAiSharingPolicy;
}

/** The policy as it applies (effectiveAiPolicy). */
export function parseAiSharingPolicy(value: unknown): AiSharingPolicy {
  return effectiveAiPolicy(parseStoredAiSharingPolicy(value));
}

async function storedRow(organizationId: string) {
  return (await prisma.workspaceSettings.findUnique({ where: { organizationId }, select: { aiPolicy: true } }))?.aiPolicy;
}

/** The policy as it applies to every AI call. */
export async function getAiSharingPolicy(organizationId: string) {
  return parseAiSharingPolicy(await storedRow(organizationId));
}

/** The policy as saved, for a save that changes one part of it and keeps the rest. */
export async function getStoredAiSharingPolicy(organizationId: string) {
  return parseStoredAiSharingPolicy(await storedRow(organizationId));
}

/**
 * Workflow AI för företaget (2026-12-08): the superadmin switches a company's AI off, or on again. Only the flag changes; the
 * company's own choices stay as they are. The caller checks the superadmin and logs it in the company's history.
 */
export async function setAiPausedByOperator(organizationId: string, paused: boolean) {
  const current = await getStoredAiSharingPolicy(organizationId);
  const aiPolicy = { ...current, pausedByOperator: paused ? true : undefined };
  await prisma.workspaceSettings.upsert({ where: { organizationId }, create: { organizationId, aiPolicy }, update: { aiPolicy } });
}

/**
 * Uppgifter och projekt (2026-10-01: "från början var Workflow bara kontroll före idrifttagning"): one choice
 * for every kind of task – work orders, risk assessments, controls and protocols – and projects. A policy saved before
 * that choice existed shares them when it shared the controls.
 */
export function sharesWork(policy: AiSharingPolicy) {
  return policy.shareWork || (policy.shareControls && policy.allowedModules.includes("KFID"));
}

/** Whether a search hit of this kind may be sent to the AI model as a source: each choice governs its own kind. */
export function sourceAllowed(policy: AiSharingPolicy, resourceType: string) {
  if (resourceType === "CUSTOMER") return policy.shareCustomers;
  if (resourceType === "DOCUMENT") return policy.shareDocuments;
  if (resourceType === "PROJECT" || resourceType === "TASK" || resourceType === "CONTROL" || resourceType === "NOTIFICATION") return sharesWork(policy);
  return resourceType === "VIEW";
}
