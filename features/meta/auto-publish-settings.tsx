"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { AUTO_CHANNELS, CAP_MAX, keyRuleProblem, type AutoChannel, type Caps } from "@/lib/content-assignments/auto-publish";
import type { KeyAutoPublishView } from "@/lib/content-assignments/server";
import { useLoadEffect } from "@/lib/use-load-effect";
import { notice } from "@/lib/workflow/toast";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";
import { cn } from "@/lib/utils";

/**
 * Får publicera inlägg utan godkännande (2026-11-25; moved 2026-12-01 from Inlägg to each key under Kopplingar → API och MCP):
 * OFF by default. Off: every innehållsuppdrag from the key waits for Godkänn under Inlägg → Schemalagt. On: the key gets the scope and
 * its own channels and caps per day and week; turning it on needs a fresh sign-in. Every automatic approval is logged and shown in
 * Schemalagt with the key's name. The setting is shown only to the company's admin in Cloud with Webb och inlägg on (the API answers).
 */
type State = { keys: KeyAutoPublishView[] };
const LABEL: Record<AutoChannel, string> = { linkedin: "LinkedIn", facebook: "Facebook", instagram: "Instagram" };
const Context = createContext<{ state: State | null; setState: (state: State) => void } | null>(null);

/** Reads the keys' settings once for the whole list; nothing is shown when the company may not use it. */
export function KeyAutoPublishProvider({ children, keys }: { children: ReactNode; /** The keys shown: read again when one is added or revoked. */ keys: string }) {
  const [state, setState] = useState<State | null>(null);
  const load = useCallback(async () => {
    void keys;
    try { setState(await api<State>("/api/meta/posts?autopublish=1", { cache: "no-store" })); } catch { setState(null); }
  }, [keys]);
  useLoadEffect(load);
  return <Context.Provider value={{ state, setState }}>{children}</Context.Provider>;
}

export function KeyAutoPublish({ keyId }: { keyId: string }) {
  const context = useContext(Context);
  const key = context?.state?.keys.find((one) => one.id === keyId) ?? null;
  if (!context || !key) return null;
  return <KeyAutoPublishForm key={`${key.id}:${key.on}`} view={key} onSaved={context.setState} />;
}

function KeyAutoPublishForm({ view, onSaved }: { view: KeyAutoPublishView; onSaved: (state: State) => void }) {
  const [on, setOn] = useState(view.on);
  const [channels, setChannels] = useState<AutoChannel[]>(view.channels);
  const [caps, setCaps] = useState<Caps>(view.caps);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = on !== view.on || JSON.stringify([channels, caps]) !== JSON.stringify([view.channels, view.caps]);
  // Spara-regeln (2026-12-02): an unsaved rule asks "Kasta ändringarna?" before a link, a tab or Hem.
  const [confirm, confirmElement] = useConfirm();
  useUnsavedGuard(dirty && !busy, confirm);
  const problem = keyRuleProblem({ on, channels, caps });
  const toggle = (channel: AutoChannel, value: boolean) => {
    setChannels((current) => (value ? [...new Set([...current, channel])] : current.filter((one) => one !== channel)));
    if (value && !caps[channel]) setCaps((current) => ({ ...current, [channel]: { day: 1, week: 3 } }));
  };
  const cap = (channel: AutoChannel, part: "day" | "week", value: string) => setCaps((current) => ({
    ...current, [channel]: { ...(current[channel] ?? { day: 0, week: 0 }), [part]: Math.max(0, Math.min(CAP_MAX[part], Number(value) || 0)) },
  }));
  const save = async () => {
    if (problem) { setError(problem); return; }
    setBusy(true); setError(null);
    try {
      onSaved(await api<State>("/api/meta/posts", { method: "POST", body: JSON.stringify({ action: "autopublish-key", rule: { keyId: view.id, on, channels, caps } }) }));
      notice(on ? "Sparat. Nyckeln får publicera inlägg utan godkännande." : "Sparat. Nyckelns uppdrag väntar på godkännande.");
    } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  };
  return <div className="space-y-2 border-t pt-2 sm:col-span-full" data-testid={`key-autopublish-${view.id}`}>
    {confirmElement}
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"><Checkbox checked={on} onCheckedChange={(value) => setOn(value === true)} data-testid="key-autopublish-on" />Får publicera inlägg utan godkännande</label>
    <p className="text-xs text-muted-foreground">{on ? "Innehållsuppdrag från nyckeln publiceras vid sin tid utan att någon godkänner dem, inom taken. Allt loggas och syns under Inlägg → Schemalagt med nyckelns namn."
      : "Av: innehållsuppdrag från nyckeln väntar under Inlägg → Schemalagt tills du godkänner dem."}</p>
    {on ? <fieldset className="space-y-1" data-testid="key-autopublish-channels"><legend className="text-xs font-medium">Kanaler och tak</legend>
      {AUTO_CHANNELS.map((channel) => <div key={channel} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <label className="flex min-h-11 w-28 cursor-pointer items-center gap-2"><Checkbox checked={channels.includes(channel)} onCheckedChange={(value) => toggle(channel, value === true)} data-testid={`key-autopublish-${channel}`} />{LABEL[channel]}</label>
        <label className={cn("flex items-center gap-2", !channels.includes(channel) && "text-muted-foreground")}>Per dag <Input type="number" min={0} max={CAP_MAX.day} className="w-20" disabled={!channels.includes(channel)} value={caps[channel]?.day ?? 0} onChange={(event) => cap(channel, "day", event.target.value)} data-testid={`key-autopublish-${channel}-day`} /></label>
        <label className={cn("flex items-center gap-2", !channels.includes(channel) && "text-muted-foreground")}>Per vecka <Input type="number" min={0} max={CAP_MAX.week} className="w-20" disabled={!channels.includes(channel)} value={caps[channel]?.week ?? 0} onChange={(event) => cap(channel, "week", event.target.value)} data-testid={`key-autopublish-${channel}-week`} /></label>
      </div>)}
    </fieldset> : null}
    {error ? <p role="alert" className="text-xs text-destructive" data-testid="key-autopublish-error">{error}</p> : null}
    {dirty ? <Button type="button" size="sm" variant="outline" busy={busy} busyLabel="Sparar…" onClick={() => void save()} data-testid="key-autopublish-save"><Save />Spara regeln</Button> : null}
  </div>;
}
