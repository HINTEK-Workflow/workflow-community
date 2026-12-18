import { AI_NAME } from "@/lib/ai/assistant-name";
/**
 * Hur vill ni använda AI? (#62 etapp 3, 2026-12-09): the company admin's choice on Inställningar → Arbetssätt → Workflow AI,
 * read from and written to the choices that are already saved – no field of its own:
 *
 * - "hintek": Workflow AI (Cloud) – aiPolicy.enabled on and the company's own key off (aiPolicy.ownKey.on false). In Community the same
 *   saved state is the installation's own AI, which the one who runs the installation has set up (it is never called Workflow AI there).
 * - "own": Egen AI-nyckel – aiPolicy.enabled on and aiPolicy.ownKey.on (lib/ai/company-key.ts; switched through /api/ai/company-key).
 * - "off": Ingen AI-chatt – aiPolicy.enabled off. The own key's switch is left as it is (the price with an own key follows that switch).
 *
 * Låt er egen AI arbeta i Workflow (MCP) is another, independent choice: aiPolicy.mcpAllowed, written only by
 * lib/integrations/mcp-access.ts through /api/integration-keys. Pure and without Prisma, so the page and the tests read the same rules.
 */
export const AI_CHAT_CHOICES = ["hintek", "own", "off"] as const;
export type AiChatChoice = (typeof AI_CHAT_CHOICES)[number];

type ChoicePolicy = { enabled: boolean; ownKey?: { on?: boolean } | null };

/** The choice as saved. While Workflow has AI off (pausedByOperator) the page reads the policy as it applies, so it reads as off. */
export const aiChatChoiceOf = (policy: ChoicePolicy): AiChatChoice => !policy.enabled ? "off" : policy.ownKey?.on ? "own" : "hintek";

/** The cards, in order. Cloud offers Workflow AI; Community offers the installation's own AI in its place. */
export function aiChatChoiceCards(input: { community: boolean; credits: boolean }): { value: AiChatChoice; title: string; text: string }[] {
  const first = input.community
    ? { value: "hintek" as const, title: "Installationens AI", text: "AI-tjänsten som den som driver installationen har lagt in." }
    : { value: "hintek" as const, title: AI_NAME, text: `Körs på Microsoft Azure.${input.credits ? " Vanliga frågor och förslag ingår i abonnemanget, inom veckans kvot." : ""}` };
  return [
    first,
    { value: "own", title: "Egen AI-nyckel", text: "Företagets egen nyckel hos Azure OpenAI eller OpenAI. Leverantören fakturerar er direkt." },
    { value: "off", title: "Ingen AI-chatt", text: "Inget skickas till en AI-modell. Chatten svarar ändå på enkla frågor om Workflow." },
  ];
}

/**
 * What a change of choice writes, in order: first the own key's switch (undefined = unchanged), then the AI choices (undefined =
 * unchanged). Switching AI on also lets the chat's questions and the company's tasks and projects through, the least AI needs.
 */
export function aiChatChoiceSteps(current: ChoicePolicy, next: AiChatChoice): { ownKeyOn?: boolean; policy?: { enabled: boolean; shareChatContent?: true; shareWork?: true } } {
  const ownOn = Boolean(current.ownKey?.on);
  if (next === "off") return current.enabled ? { policy: { enabled: false } } : {};
  const wantOwn = next === "own";
  return {
    ...(ownOn !== wantOwn ? { ownKeyOn: wantOwn } : {}),
    ...(current.enabled ? {} : { policy: { enabled: true, shareChatContent: true, shareWork: true } }),
  };
}

/** Vad får AI läsa? The same two levels as the Kom igång guide (lib/setup-guide.ts); the single switches stay under Avancerat. */
export type AiReadLevel = "basic" | "full";
export const AI_READ_LEVELS: readonly { value: AiReadLevel; title: string; text: string }[] = [
  { value: "basic", title: "Frågor och arbete", text: "AI får läsa frågor i chatten och företagets uppgifter och projekt." },
  { value: "full", title: "Även kunder och dokument", text: "AI får dessutom läsa kunder, anläggningar och bifogade dokument." },
];
/** Kunder or Dokument let through is the full level. (shareControls is not read: the page saves it as a copy of shareWork.) */
export const aiReadLevelOf = (policy: { shareCustomers: boolean; shareDocuments: boolean }): AiReadLevel =>
  policy.shareCustomers || policy.shareDocuments ? "full" : "basic";
export const aiReadLevelPatch = (level: AiReadLevel) => ({ shareWork: true, shareCustomers: level === "full", shareDocuments: level === "full" });

/**
 * Det här gäller alltid: plain words for what no choice changes, each line true for what it names (#62, 2026-12-09). Godkänn holds in
 * the chat and, since #62 etapp 6, for an own AI app through MCP too (lib/mcp/approval.ts); an API key still writes within its own
 * scope, so the line names the chat and MCP only. The placeholders are the chat's: an own AI app through MCP sees real names. The
 * third line is the block list's areas (lib/tools/blocked.ts, BLOCK_AREAS), true for all.
 */
export const AI_ALWAYS: readonly string[] = [
  "AI ser bara det personen själv får se.",
  "Ändringar och borttagningar väntar alltid på att en person trycker Godkänn – i chatten och för er egen AI via MCP.",
  "Roller, behörigheter, nycklar, säkerhetskopior, loggar och säkerhetsinställningar kan varken AI, MCP eller en API-nyckel ändra.",
  "I chatten byts namn, adresser och kontaktuppgifter mot platshållare innan något lämnar Workflow.",
];

/** The questions before the switches, the same on this page and where each switch has its own home. */
export const OWN_KEY_CONFIRM = {
  title: "Använda företagets egen AI-nyckel?",
  message: "All AI i företaget går då via er egen nyckel, även agenter som körs på schema. Saknas nyckeln eller fungerar den inte pausas AI med ett besked. Workflows nyckel används aldrig i stället.",
  confirmLabel: "Slå på",
} as const;
export const MCP_OFF_CONFIRM = {
  title: "Stäng av egna AI-appar?",
  message: "MCP-nycklar och anslutna appar slutar fungera direkt för alla i företaget, tills du slår på det igen.",
  confirmLabel: "Stäng av",
  tone: "danger",
} as const;
