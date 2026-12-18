"use client";

import { useCallback, useState } from "react";
import { RotateCcw, ShieldCheck, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/features/integrations/status-pill";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { Field, FoldRow, Panel, SwitchRow } from "@/features/kfid/ui";
import { AdvisorLevelPicker } from "@/features/workflow/flow-guide";
import { useLoadEffect } from "@/lib/use-load-effect";
import { cn } from "@/lib/utils";
import type { AdvisorLevel } from "@/lib/workflow/flow-advisor";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";

/** A built-in agent as the server shows it (lib/agents/system-agents-server.ts listSystemAgents). */
export type SystemAgentView = { id: string; name: string; does: string; never: string; uses: "model" | "rules"; when: { key: string; label: string }[]; whenChosen?: string; on: boolean; focus: string; level: AdvisorLevel; standard: boolean };

/** Where the built-in agents are set (2026-12-09): Inställningar › Arbetssätt › Workflow AI. */
export const SYSTEM_AGENTS_HREF = "/?view=company_features&section=ai";

/**
 * De inbyggda agenterna (2026-11-21; moved 2026-12-09, ärende 62 etapp 3, to Inställningar › Arbetssätt › Workflow AI): Fyll i
 * arbetsordern, Tid, Planering and the others are the company's settings, not agents someone makes. One row per agent with its state;
 * a row opens its settings in place – on/off for the company, when it runs, the extra instruction and Återställ till original (the
 * admin), and each person's own level (Bara för dig). One open at a time, so the page stays short.
 */
export function SystemAgentsPanel({ admin, demo = false }: { admin: boolean; demo?: boolean }) {
  const [agents, setAgents] = useState<SystemAgentView[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setAgents((await api<{ system: SystemAgentView[] }>("/api/agents?part=system", { cache: "no-store" })).system); setError(""); } catch (cause) { setError((cause as Error).message); }
  }, []);
  useLoadEffect(load);
  return <Panel icon={ShieldCheck} title="Inbyggda agenter" collapsible foldKey="system-agents" count={agents?.length} description="Agenterna som finns i Workflow från början: förslagen, Skriv och Granska med AI, tipsen och sammanställningarna. Slå av eller på dem för företaget och ge dem en extra instruktion.">
    <div data-testid="agents-system-list">
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
      {!agents && !error ? <p className="text-sm text-muted-foreground" role="status">Hämtar de inbyggda agenterna…</p> : null}
      {agents ? <ul className="divide-y">{agents.map((agent) => <li key={agent.id} className="py-1">
        <FoldRow open={open === agent.id} onToggle={(next) => setOpen((current) => next ? agent.id : current === agent.id ? null : current)} testId={`agents-system-${agent.id}-row`}
          summary={<span className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid={`agents-system-${agent.id}`}>
            <span className="min-w-0 flex-1"><span className="block font-medium">{agent.name}</span><span className="block text-xs text-muted-foreground">{agent.does}</span></span>
            <StatusPill tone={agent.on ? "success" : "neutral"}>{agent.on ? (agent.standard ? "På" : "På, ändrad") : "Av"}</StatusPill>
          </span>}>
          {open === agent.id ? <SystemAgentEditor agent={agent} admin={admin} demo={demo} onChanged={load} /> : null}
        </FoldRow>
      </li>)}</ul> : null}
    </div>
  </Panel>;
}

/**
 * A built-in agent's settings: on/off, when it runs, the extra instruction and Återställ till original for the company (the admin,
 * each saved at once; the instruction with Spara instruktionen, and every way out asks while it is changed), and each person's own level.
 */
export function SystemAgentEditor({ agent, admin, demo, onChanged }: { agent: SystemAgentView; admin: boolean; demo: boolean; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [focus, setFocus] = useState(agent.focus);
  const [level, setLevel] = useState<AdvisorLevel | null>(null);
  const [confirm, confirmElement] = useConfirm();
  useUnsavedGuard(Boolean(admin && !demo && !busy && focus.trim() !== agent.focus), confirm);
  const post = async (body: Record<string, unknown>, done: string) => {
    setBusy(true); setMessage(null);
    try { await api("/api/agents", { method: "POST", body: JSON.stringify({ agentId: agent.id, ...body }) }); await onChanged(); setMessage({ text: done }); return true; }
    catch (cause) { setMessage({ text: (cause as Error).message, error: true }); return false; } finally { setBusy(false); }
  };
  const reset = async () => {
    if (!(await confirm({ title: "Återställ till original?", message: `${agent.name} går tillbaka till Workflows original: på, utan extra instruktion och med standardvalet för när den körs.`, confirmLabel: "Återställ" }))) return;
    if (await post({ action: "system_company", reset: true }, `${agent.name} är återställd till original.`)) setFocus("");
  };
  return <div className="space-y-4" data-testid="agents-system-editor">
    {confirmElement}
    {message ? <p className={cn("notice", message.error && "text-destructive")} role="status" data-testid="agents-message">{message.text}</p> : null}
    <section className="space-y-3" aria-label="För hela företaget">
      <p className="flex items-center gap-1.5 text-xs font-medium"><ShieldCheck className="size-3.5" aria-hidden="true" />För hela företaget</p>
      <SwitchRow id={`system-${agent.id}-on`} testId={`agents-system-${agent.id}-on`} title="På för företaget" text="Av: agenten föreslår och tipsar inget för någon i företaget." checked={agent.on} disabled={!admin || busy || demo}
        onCheckedChange={(on) => void post({ action: "system_company", on }, on ? `${agent.name} är på.` : `${agent.name} är av för företaget.`)} />
      {agent.when.length > 1 ? <Field id={`system-${agent.id}-when`} label="När körs agenten?" value={agent.whenChosen ?? agent.when[0]!.key} options={agent.when.map((item) => item.key)} optionLabels={Object.fromEntries(agent.when.map((item) => [item.key, item.label]))} disabled={!admin || busy || demo}
        onChange={(when) => void post({ action: "system_company", when }, "Sparat.")} /> : agent.when[0] ? <p className="text-sm text-muted-foreground">Agenten körs {agent.when[0].label.toLocaleLowerCase("sv")}.</p> : null}
      {agent.uses === "model" ? <div className="space-y-2">
        <Field id={`system-${agent.id}-focus`} label="Extra instruktion: hur agenten ska tänka och skriva" multiline value={focus} onChange={setFocus} disabled={!admin || demo}
          help="Till exempel: Vi arbetar mest med belysning i skolor, skriv kort och enkelt. Den läggs efter agentens egna regler och kan aldrig ändra vad agenten får göra." placeholder="Ingen extra instruktion" />
        {admin ? <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busy || focus.trim() === agent.focus || demo} onClick={() => void post({ action: "system_company", focus }, "Den extra instruktionen är sparad.")} data-testid={`agents-system-${agent.id}-focus-save`}>Spara instruktionen</Button>
        </div> : null}
      </div> : <p className="text-sm text-muted-foreground">Agenten följer Workflows egna regler och använder ingen AI, så den har ingen extra instruktion.</p>}
      <p className="text-xs text-muted-foreground">{agent.never} Vad agenten får göra, och det ingen agent någonsin gör, finns i Workflows kod och går inte att ändra.</p>
      {admin ? <Button type="button" size="sm" variant="outline" disabled={busy || agent.standard || demo} disabledReason={agent.standard ? "Agenten är redan Workflows original." : null} onClick={() => void reset()} data-testid={`agents-system-${agent.id}-reset`}><RotateCcw />Återställ till original</Button> : null}
    </section>
    <section className="space-y-1" aria-label="Bara för dig">
      <p className="flex items-center gap-1.5 text-xs font-medium"><UserCheck className="size-3.5" aria-hidden="true" />Bara för dig: hur ofta vill du själv få förslag och tips?</p>
      <AdvisorLevelPicker level={level ?? agent.level} name={`system-${agent.id}-level`} onChange={(next) => {
        setLevel(next);
        void post({ action: "system_person", level: next }, "Ditt val är sparat.").finally(() => setLevel(null));
      }} />
    </section>
  </div>;
}
