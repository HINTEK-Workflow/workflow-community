"use client";

import { useCallback, useState } from "react";
import { Bot, ListChecks, LoaderCircle, Sparkles, Eye, Wand2, PauseCircle, ShieldCheck } from "lucide-react";
import { HelpInDialog } from "@/features/ai/help-in-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ChoiceCard } from "@/components/ui/choice-card";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { Panel, SwitchRow } from "@/features/kfid/ui";
import { api } from "@/features/kfid/api";
import { useConfirm, type ConfirmOptions } from "@/features/kfid/confirm";
import { cn } from "@/lib/utils";
import { useLoadEffect } from "@/lib/use-load-effect";
import { PageHeader } from "@/components/page-shell";
import { AdvancedFold } from "@/features/workflow/section-tabs";
import { AiProfileChoice } from "@/features/ai/ai-profile-choice";
import { AiUsagePanel } from "@/features/ai/ai-usage-panel";
import { CompanyKeyPanel } from "@/features/ai/company-key-panel";
import { useInstance } from "@/components/instance-provider";
import { announce, notice } from "@/lib/workflow/toast";
import { WEB_SEARCH_CONFIRM, WEB_SEARCH_HELP } from "@/lib/ai/web-search-words";
import { AI_ALWAYS, AI_READ_LEVELS, MCP_OFF_CONFIRM, OWN_KEY_CONFIRM, aiChatChoiceCards, aiChatChoiceOf, aiChatChoiceSteps, aiReadLevelOf, aiReadLevelPatch, type AiChatChoice } from "@/lib/ai/ai-choice";
import { AI_NAME } from "@/lib/ai/assistant-name";
import { RunPermissionsSettings } from "@/features/ai/run-permissions";

/** A card's message as a toast: a success briefly (beslut 12), an error until it is read; an empty message says nothing. */
const toast = (text: string, error = false) => { if (!text) return; if (error) announce(text, true); else notice(text); };

/** The company's own AI key as the AI choices hold it (never the key itself: that is sealed apart and never sent to the page). */
type OwnKey = { on: boolean; provider: "azure-openai" | "openai"; endpoint: string; model: string; euAttested: boolean };
const OWN_KEY_OFF: OwnKey = { on: false, provider: "azure-openai", endpoint: "", model: "", euAttested: false };

type Policy = {
  enabled: boolean;
  shareChatContent: boolean;
  shareWork: boolean;
  shareCustomers: boolean;
  shareControls: boolean;
  shareDocuments: boolean;
  shareConversationHistory: boolean;
  dailyDigest?: boolean;
  shareMachines?: boolean;
  requireEu?: boolean;
  profile?: "standard" | "eu";
  allowedModules: "KFID"[];
  abilities?: Partial<Record<AbilityKey, boolean>>;
  /** Webbsökning (#69): the admin's choice; whether it can be on comes from the server (webSearch beside the policy). */
  webSearch?: boolean;
  /** Workflow has switched the company's AI off (2026-12-08); only the superadmin changes it. */
  pausedByOperator?: boolean;
  /** Egen AI-nyckel (2026-11-27): written only through /api/ai/company-key; every other save keeps it. */
  ownKey?: Partial<OwnKey>;
};
type AbilityKey = "chatProposals" | "moreToolCalls" | "teamOverview" | "riskTogether" | "backgroundRuns" | "allowAlways";
type ShareKey = "shareChatContent" | "shareWork" | "shareCustomers" | "shareDocuments" | "shareConversationHistory";
type Status = { conditions: { provider: { ready: boolean; reason?: string; companyKey?: boolean }; availableCredits: { available: boolean; balance: number } }; weeklyQuota?: { usedPercent: number; warn: boolean; full: boolean; quota: boolean } };
type WebSearch = { ready: boolean; possible: boolean; reason: string | null };
type Ask = (options: ConfirmOptions) => Promise<boolean>;

// What AI may read, at Workflow's level rather than per task type (2026-10-01: Workflow began as Kontroll före
// idrifttagning and now has many kinds of tasks). Each choice governs its own sources on the server.
const reads: { key: ShareKey; title: string; help: string }[] = [
  { key: "shareChatContent", title: "Frågor i chatten", help: "Krävs för att frågor ska nå AI-modellen." },
  { key: "shareWork", title: "Uppgifter och projekt", help: "Rubrik, status, datum och antal – för den som frågar." },
  { key: "shareCustomers", title: "Kunder och anläggningar", help: "Det sökningen hittar, som källor till svaret." },
  { key: "shareDocuments", title: "Dokument och bilagor", help: "Filnamn, och filer någon själv låter AI analysera i Import." },
  { key: "shareConversationHistory", title: "Tidigare frågor i samma konversation", help: "Gör att följdfrågor som ”ja, gör det” förstås, och att var och en kan be AI leta i sina egna äldre samtal. Bara personens egna frågor, svaren och vad personen godkände." },
];

// Vad Workflow AI får göra (2026-10-09: "Vad AI får göra är en admin-inställning, men ju mer den kan desto
// bättre"): one switch per capability, all on from the start. The server checks each one at every call.
// Förslag från chatten and Riskbedömning tillsammans are built-in agents (2026-11-21: "alla sådana AI-funktioner ska vara
// redigerbara agenter"): they are switched under Inbyggda agenter on this page (#62); what is left here is what the company's AI may do as a whole.
const abilities: { key: AbilityKey; title: string; help: string }[] = [
  { key: "moreToolCalls", title: "Fler steg när någon ber om arbete", help: "Upp till 5 saker i stället för 3 per svar. Det tar lite mer av veckans kvot." },
  { key: "teamOverview", title: "Lagöversikt", help: "Lagets förfallna och väntande arbetsordrar – bara det personen får se." },
  // Arbeta i bakgrunden (2026-12-13): off until the admin switches it on (lib/ai/sharing-policy.ts, AI_ABILITIES_OFF_FROM_START).
  { key: "backgroundRuns", title: "Arbeta i bakgrunden", help: "När någon ber om ett större arbete gör AI en plan och arbetar vidare även om chatten stängs. Varje ändring väntar på Godkänn. Arbetet kostar krediter." },
  // Tillåt alltid (agenten steg 3, 2026-12-13): the company's ceiling, on from the start. Off: nobody's Tillåt alltid carries anything out.
  { key: "allowAlways", title: "Tillåt alltid", help: "Var och en får välja ändringar som AI gör direkt när den arbetar i bakgrunden, utan Godkänn. Bara sådant som går att ångra. Av: varje ändring väntar på Godkänn för alla." },
];
const OFF_FROM_START: readonly AbilityKey[] = ["backgroundRuns"];
/** What costs quota or credits, or changes something without Godkänn, is read before the choice and never behind an (i). */
const ABILITY_SHOWN: readonly AbilityKey[] = ["moreToolCalls", "backgroundRuns", "allowAlways"];
const abilityOn = (policy: Policy, key: AbilityKey) => OFF_FROM_START.includes(key) ? policy.abilities?.[key] === true : policy.abilities?.[key] !== false;
const normal = (value: Policy): Policy => ({ ...value, shareWork: value.shareWork || (value.shareControls && value.allowedModules.includes("KFID")) });
const failed = (cause: unknown, fallback: string) => cause instanceof Error && cause.message ? cause.message : fallback;

/** Loads the company's AI policy and saves every change at once (UX-granskningen C4, 2026-10-22: no Spara valen). */
function usePolicy() {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [canManage, setCanManage] = useState(false);
  // Låt er egen AI arbeta i Workflow (MCP): as it applies, or null when the server did not say (an older answer).
  const [mcpAllowed, setMcpAllowed] = useState<boolean | null>(null);
  const [web, setWeb] = useState<WebSearch | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/ai/policy", { cache: "no-store" });
      if (!response.ok) throw new Error("AI-inställningarna kunde inte hämtas.");
      const data = await response.json() as { policy: Policy; canManage: boolean; mcpAllowed?: boolean; webSearch?: WebSearch };
      setPolicy(normal(data.policy)); setWeb(data.webSearch ?? null); setCanManage(data.canManage); setMcpAllowed(typeof data.mcpAllowed === "boolean" ? data.mcpAllowed : null);
      const statusResponse = await fetch("/api/ai/status", { cache: "no-store" });
      if (statusResponse.ok) setStatus(await statusResponse.json() as Status);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "AI-inställningarna kunde inte hämtas.");
    }
  }, []);
  useLoadEffect(load);
  // One change, saved at once; on an error the choice goes back. The server logs every change in the administration history.
  // `base`: the policy as it is now, when a step before this one has changed it (the own key's switch in chooseChat).
  async function change(next: Partial<Policy>, saidText = "Sparat", base: Policy | null = policy) {
    if (!base || !canManage || base.pausedByOperator) return;
    const before = base;
    const wanted = { ...base, ...next };
    setPolicy(wanted); setBusy(true); setError("");
    try {
      const response = await fetch("/api/ai/policy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...wanted, shareControls: wanted.shareWork, allowedModules: wanted.shareWork ? ["KFID"] : [] }) });
      const data = await response.json() as { policy?: Policy; webSearch?: WebSearch; error?: string };
      if (!response.ok || !data.policy) throw new Error(data.error || "AI-inställningarna kunde inte sparas.");
      setPolicy(normal(data.policy)); setWeb(data.webSearch ?? null);
      // Spara-regeln (2026-12-02; beslut 12): a choice saved at once says so with a short toast.
      notice(saidText);
    } catch (cause) {
      setPolicy(before);
      setError(failed(cause, "AI-inställningarna kunde inte sparas."));
    } finally { setBusy(false); }
  }
  /**
   * Hur vill ni använda AI? (#62 etapp 3, 2026-12-09): first the own key's switch through its own route (admin, Origin and the
   * price with an own key, as on its card), then AI on or off through the AI choices' route (lib/ai/ai-choice.ts says which).
   */
  async function chooseChat(next: AiChatChoice, ask: Ask, backText: string) {
    if (!policy || !canManage || busy || policy.pausedByOperator) return;
    const steps = aiChatChoiceSteps(policy, next);
    if (steps.ownKeyOn === undefined && !steps.policy) return;
    if (steps.ownKeyOn === true && !(await ask({ ...OWN_KEY_CONFIRM }))) return;
    let said = "Sparat";
    let base = policy;
    if (steps.ownKeyOn !== undefined) {
      const own = { ...OWN_KEY_OFF, ...policy.ownKey };
      setBusy(true); setError("");
      try {
        const result = await api<{ companyKey: { on: boolean }; billingNote?: string }>("/api/ai/company-key", { method: "POST",
          body: JSON.stringify({ action: "save", on: steps.ownKeyOn, provider: own.provider, endpoint: own.endpoint, model: own.model, euAttested: own.euAttested }) });
        base = { ...policy, ownKey: { ...own, on: result.companyKey.on } };
        setPolicy(base);
        said = `${steps.ownKeyOn ? "Företagets egen AI-nyckel används nu för all AI." : backText}${result.billingNote ? ` ${result.billingNote}` : ""}`;
      } catch (cause) {
        setError(failed(cause, "Valet kunde inte sparas."));
        return;
      } finally { setBusy(false); }
    }
    if (steps.policy) await change(steps.policy, said, base); else notice(said);
  }
  /** Låt er egen AI arbeta i Workflow (MCP): the same switch and route as under Kopplingar → API och MCP. */
  async function changeMcp(on: boolean, ask: Ask) {
    if (!canManage || busy || mcpAllowed === null) return;
    if (!on && !(await ask({ ...MCP_OFF_CONFIRM }))) return;
    setBusy(true); setError("");
    try {
      await api("/api/integration-keys", { method: "POST", body: JSON.stringify({ action: "set_mcp_allowed", on }) });
      setMcpAllowed(on);
      notice(on ? "Egna AI-appar är tillåtna." : "Egna AI-appar är avstängda.");
    } catch (cause) {
      setError(failed(cause, "Valet kunde inte sparas."));
    } finally { setBusy(false); }
  }
  return { policy, status, web, canManage, mcpAllowed, busy, error, change, chooseChat, changeMcp };
}

/**
 * Workflow AI under Inställningar → Arbetssätt (2026-10-01; a part of Arbetssätt since 2026-10-15; switches since
 * UX-granskningen C4, 2026-10-22). Since #62 etapp 3 (2026-12-09) the admin chooses here how the company uses AI: Workflow AI
 * (Cloud; the installation's own AI in Community), Egen AI-nyckel or Ingen AI-chatt, then what AI may read and whether the data must
 * stay in the EU – the same questions as the Kom igång guide, which is left as it is. Låt er egen AI arbeta i Workflow (MCP) is a box
 * of its own, independent of the chat. The single switches stay under Avancerat. Every choice is saved the moment it is made and
 * checked again on the server at each call. Maskinanalys is chosen under Kopplingar → Maskiner (`AiMachineExplainSwitch`).
 */
export function AiSharingPolicyPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const { policy, status, web, canManage, mcpAllowed, busy, error, change, chooseChat, changeMcp } = usePolicy();
  const [confirm, confirmElement] = useConfirm();
  const instance = useInstance();
  // Credits are Cloud's (2026-11-20): without Workflow's credit system the panel never mentions them.
  const credits = instance.features.credits;
  const modelOn = Boolean(status?.conditions.provider.ready);
  const quota = status?.weeklyQuota?.quota ? status.weeklyQuota : null;
  // Workflow AI för företaget (2026-12-08): while Workflow has AI off, nobody in the company can switch it on; the server refuses too.
  const paused = Boolean(policy?.pausedByOperator);
  const locked = !canManage || busy || paused;
  const cards = aiChatChoiceCards({ community: instance.community, credits });
  const chat = policy ? aiChatChoiceOf(policy) : "off";
  const backText = `${cards[0].title} används igen.`;
  const level = policy ? aiReadLevelOf(policy) : "basic";
  const euNo = chat === "own" ? "AI körs hos företagets egen leverantör och kan behandlas utanför EU."
    : instance.community ? "AI körs via den leverantör installationen använder." : "AI körs via Microsoft Azure och kan behandlas utanför EU.";
  return <div className="space-y-6" data-testid="ai-permissions">
    {confirmElement}
    {embedded ? null : <PageHeader title={AI_NAME} description={<>Hur företaget använder AI och vad AI får läsa. {canManage ? "Du är företagsadmin och bestämmer valen." : "Företagets admin bestämmer valen. Här ser du vad som gäller."}</>} />}
    {embedded && policy && !canManage ? <p className="text-sm text-muted-foreground">Företagets admin bestämmer valen. Här ser du vad som gäller.</p> : null}
    {!policy ? <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><LoaderCircle className="size-4 animate-spin" /> Hämtar AI-inställningar…</p> : <>
      {/* One chat (2026-11-21): no tile tells direct answers from AI answers; the week's quota stands where credits stood. */}
      <div className={cn("grid gap-3 sm:grid-cols-2", quota ? "xl:grid-cols-3" : "xl:grid-cols-2")} data-testid="ai-permissions-status">
        <StatusTile label="Företagets AI" ok={policy.enabled && policy.shareChatContent} text={paused ? "Av – avstängt av Workflow" : policy.enabled && policy.shareChatContent ? "På" : "Av"} />
        <StatusTile label={status?.conditions.provider.companyKey ? "Företagets egen AI-nyckel" : "AI-modellen på servern"} ok={modelOn} text={status ? (modelOn ? "Påslagen" : "Inte påslagen än") : "…"} hint={modelOn ? undefined : status?.conditions.provider.reason} />
        {quota ? <StatusTile label="Veckans kvot" ok={!quota.warn} text={quota.full ? "Slut – öppnar måndag 00:00" : `${quota.usedPercent} % använd`} /> : null}
      </div>

      <Panel icon={Sparkles} title="Hur vill ni använda AI?" info="Gäller chatten och de andra AI-funktionerna i företaget.">
        {paused ? <Alert className="mb-3" data-testid="ai-operator-paused"><PauseCircle /><AlertTitle>Workflow har stängt av AI för företaget</AlertTitle>
          <AlertDescription>Företagets admin kan inte slå på det själv. Chatten svarar fortfarande på enkla frågor om Workflow. Kontakta installationens administratör om ni vill att AI slås på igen.</AlertDescription></Alert> : null}
        <div className="grid gap-2.5" role="radiogroup" aria-label="Hur vill ni använda AI?" data-testid="ai-chat-choice">
          {cards.map((card) => <ChoiceCard key={card.value} name="ai-chat" value={card.value} checked={chat === card.value} disabled={locked} testId={`ai-chat-${card.value}`}
            onChange={() => void chooseChat(card.value, confirm, backText)} title={card.title} description={card.text} />)}
        </div>
        {chat !== "off" ? <>
          {/* The same two questions as the Kom igång guide's AI step; the single switches are under Avancerat below. */}
          <div className="mt-5" data-testid="ai-read-level">
            <p className="mb-2 text-sm font-medium" id="ai-read-level-label">Vad får AI läsa?</p>
            <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-labelledby="ai-read-level-label">
              {AI_READ_LEVELS.map((item) => <ChoiceCard key={item.value} name="ai-read-level" value={item.value} checked={level === item.value} disabled={locked} testId={`ai-read-${item.value}`}
                onChange={() => void change(aiReadLevelPatch(item.value))} title={item.title} description={item.text} />)}
            </div>
          </div>
          <div className="mt-5" data-testid="ai-eu">
            <p className="mb-2 text-sm font-medium" id="ai-eu-label">Måste uppgifterna behandlas inom EU?</p>
            <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-labelledby="ai-eu-label">
              <ChoiceCard name="ai-eu" value="no" checked={!policy.requireEu} disabled={locked} testId="ai-requireEu-no" onChange={() => void change({ requireEu: false })} title="Nej" description={euNo} />
              <ChoiceCard name="ai-eu" value="yes" checked={Boolean(policy.requireEu)} disabled={locked} testId="ai-requireEu-yes" onChange={() => void change({ requireEu: true })} title="Ja"
                description="AI körs bara på modeller i EU. Med egen AI-nyckel bara på företagets egen Azure-resurs, där ni intygat att modellen körs inom EU. Finns ingen sådan är AI avstängd." />
            </div>
          </div>
          {/* Webbsökning (#69, beslut 2026-12-12): off from the start; what it means is told before it is switched on. */}
          {web ? <div className="mt-5 border-t" data-testid="ai-web-search">
            <SwitchRow id="ai-webSearch" testId="ai-webSearch" title="Låt AI söka på webben" text={WEB_SEARCH_HELP} checked={Boolean(policy.webSearch) && web.possible}
              disabled={locked || !web.possible} reason={web.possible ? null : web.reason}
              onCheckedChange={(on) => void (async () => { if (!on || await confirm({ ...WEB_SEARCH_CONFIRM })) await change({ webSearch: on }); })()} />
          </div> : null}
        </> : null}
        <div className="mt-5" data-testid="ai-always">
          <p className="mb-2 text-sm font-medium">Det här gäller alltid</p>
          <ul className="space-y-1.5 text-xs leading-5 text-muted-foreground">
            {AI_ALWAYS.map((text) => <li key={text} className="flex gap-2"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />{text}</li>)}
          </ul>
        </div>
      </Panel>
      {chat === "hintek" ? <AiProfileChoice key={String(Boolean(policy.requireEu))} requireEu={Boolean(policy.requireEu)} locked={locked} onChoose={(profile) => change({ profile })} /> : null}
      {/* Egen AI-nyckel (2026-11-27): the key itself, once the choice above is Egen AI-nyckel; it reads the EU choice again when that changes. */}
      {/* Spara-regeln (2026-12-02): the card says what was saved, and what failed, with a toast. */}
      {canManage && chat === "own" ? <CompanyKeyPanel key={`own-key-${Boolean(policy.requireEu)}`} notify={toast} chosenAbove /> : null}

      {/* Låt er egen AI arbeta i Workflow (MCP) (#62 etapp 3, 2026-12-09): the company's own AI app, independent of the chat
          above, saved at once through the same route as under Kopplingar › API och MCP. Paused AI does not stop it: it is the company's own. */}
      {mcpAllowed !== null && instance.features.integrations ? <Panel icon={Bot} title="Er egen AI-app" info="Till exempel Claude eller ChatGPT. Valet gäller oberoende av valet ovan.">
        <div data-testid="ai-mcp">
          <CheckboxRow id="ai-mcp-allowed" data-testid="ai-mcp-allowed" rowTestId="ai-mcp-allowed-row" checked={mcpAllowed} disabled={!canManage || busy}
            onCheckedChange={(value) => void changeMcp(value === true, confirm)} label="Låt er egen AI arbeta i Workflow (MCP)"
            description="Er AI-tjänst får läsa det personen själv får se, med riktiga namn och värden, och behandlar det under ert eget avtal. Tjänsten kan ligga utanför EU. Av: MCP-nycklar och anslutna appar fungerar inte." />
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            {canManage ? <><span data-testid="ai-mcp-keys-link">Nycklar och anslutna appar finns i menyn under Kopplingar › API och MCP.</span> </> : null}
            <HelpInDialog topic="own-ai" title="Din egen AI-app" testId="ai-mcp-guide-link">Så kopplar ni Claude eller ChatGPT</HelpInDialog>
          </p>
        </div>
      </Panel> : null}
      {/* Användning (2026-11-21): the one place to follow Workflow AI; ?section=ai-usage leads here from the chat. */}
      {quota || credits ? <div id="ai-usage"><AiUsagePanel notify={toast} /></div> : null}

      {policy.enabled ? <AdvancedFold summary="Vad AI får läsa och göra, och dagsammanställningen" testId="ai-advanced">
        <Panel icon={Eye} title="Vad AI får läsa" description="AI får bara det den som frågar själv får se.">
          <div className="divide-y">
            {reads.map((item) => <SwitchRow key={item.key} id={`ai-${item.key}`} testId={`ai-${item.key}`} title={item.title} info={item.help}
              checked={policy[item.key]} disabled={locked || item.key === "shareChatContent"}
              reason={item.key === "shareChatContent" ? "Krävs när AI är på." : null}
              onCheckedChange={(on) => void change({ [item.key]: on })} />)}
          </div>
        </Panel>
        <Panel icon={Wand2} title={`Vad ${AI_NAME} får göra`} description="Personens behörighet gäller alltid och inget sparas utan bekräftelse.">
          <div className="divide-y" data-testid="ai-abilities">
            {abilities.map((item) => <SwitchRow key={item.key} id={`ai-ability-${item.key}`} testId={`ai-ability-${item.key}`} title={item.title} {...(ABILITY_SHOWN.includes(item.key) ? { text: item.help } : { info: item.help })}
              checked={abilityOn(policy, item.key)} disabled={locked} onCheckedChange={(on) => void change({ abilities: { ...policy.abilities, [item.key]: on } })} />)}
          </div>
        </Panel>
        {/* Tillåt alltid, Fråga, Blockera (agenten steg 3, 2026-12-13): the admin's OWN choices, the same part as in the chat's menu; read
            again when the company's two switches above change. */}
        <Panel icon={ListChecks} title={`Vad ${AI_NAME} får göra utan att fråga dig`} info="Dina egna val. Var och en väljer sina i chattens meny under AI-status och minne.">
          <RunPermissionsSettings version={`${abilityOn(policy, "allowAlways")}:${abilityOn(policy, "backgroundRuns")}`} testId="ai-run-permissions" />
        </Panel>
      </AdvancedFold> : null}
      {/* De inbyggda agenterna (2026-11-21) ligger sedan #62 (2026-12-09) under Inbyggda agenter på den här sidan; företagets
          egna agenter skapas i chatten och listas under Agenter. */}
      <p className="text-xs leading-5 text-muted-foreground"><HelpInDialog topic="rules" title={AI_NAME} testId="ai-rules-link">Vad AI gör och aldrig gör, och hur namn byts mot alias</HelpInDialog>. Hur ofta tips visas väljer var och en under Mina inställningar.</p>
    </>}
    {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
  </div>;
}

/**
 * Maskinanalys (C4, 2026-10-22: under Kopplingar → Maskiner, where the machines are): whether AI may explain a rule's
 * observation when someone presses Förklara med AI. Saved at once; only while Workflow AI is on for the company.
 */
export function AiMachineExplainSwitch() {
  const { policy, canManage, busy, error, change } = usePolicy();
  if (!policy) return null;
  return <div data-testid="ai-machine-explain">
    <SwitchRow id="ai-shareMachines" testId="ai-shareMachines" title="Låt AI förklara en observation om en maskin" text="Observationen skickas först när någon trycker på Förklara med AI. Källans namn skickas aldrig."
      checked={Boolean(policy.shareMachines)} disabled={!canManage || busy || !policy.enabled} reason={!policy.enabled ? `Slå på ${AI_NAME} i menyn under Arbetssätt först.` : null}
      onCheckedChange={(on) => void change({ shareMachines: on })} />
    {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
  </div>;
}

function StatusTile({ label, ok, text, hint }: { label: string; ok: boolean; text: string; hint?: string }) {
  return <div className="rounded-xl border bg-card p-4"><p className="flex items-center gap-2 text-xs text-muted-foreground"><Sparkles className="size-3.5 text-primary" />{label}</p><p className={cn("mt-1 text-sm font-semibold", ok ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300")}>{text}</p>{hint ? <p className="mt-1 text-xs text-muted-foreground" data-testid="ai-model-reason">{hint}</p> : null}</div>;
}
