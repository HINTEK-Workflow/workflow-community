"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpCircle, Blocks, History, Link2, Link2Off, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SecretField } from "@/features/kfid/secret-field";
import { Empty, RowsSkeleton, SwitchRow } from "@/features/kfid/ui";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { libraryAreaStatus, type AreaStatus } from "@/lib/integrations/connection-areas";
import { CATEGORY_LABEL, type ConnectorCategory } from "@/lib/integrations/engine/categories";
import { RUN_KIND_LABEL, RUN_OUTCOME_LABEL, RUN_VIA_LABEL, type RunRow } from "@/lib/integrations/engine/run-words";
import { useLoadEffect } from "@/lib/use-load-effect";
import { AI_NAME } from "@/lib/ai/assistant-name";
import { KEY_STATUS, KeyCard, KeyCardGrid, KeyFields, KeyTextField, type KeyCardStatus } from "./key-card";

/**
 * Inställningar › Kopplingar › Fler kopplingar (#77, 2026-12-18 and 2026-12-19): the connections the superadmin has published,
 * one key card each (the same build as every key under Kopplingar). The company's admin fills in the company's own values and keys,
 * switches the connection on and checks it. A key is typed in its field, saved sealed, and only its last characters are shown again.
 * The server checks the session, the company, the admin role and the Origin on every call, and refuses Workflow AI, MCP and API keys.
 * Del 2 (2026-12-20): a third switch lets the people's own AI apps (MCP) use the connection, off from the start; a
 * connection that signs in with OAuth 2 is connected with Anslut (the admin signs in at the other system; no token is ever shown);
 * and Mer shows the connection's latest calls – when, which call, the status and the time, never content or keys.
 */
type Field = { id: string; label: string; kind: "text" | "secret"; required: boolean; help: string | null; placeholder: string | null };
type Activation = {
  id: string; enabled: boolean; version: number; newerVersion: number | null; settings: Record<string, string>;
  /** HINTEGO ai's two permissions for the connection: use it inside Workflow, and send information from it to the AI provider. */
  aiUse: boolean; aiShare: boolean;
  /** The people's own AI apps (MCP) may use the connection: a third permission of its own. */
  mcpUse: boolean;
  /** OAuth 2: whether the connection is signed in – never a token. Null for a connection with a key or no sign-in. */
  oauth: { grant: "client_credentials" | "authorization_code"; connected: boolean; expiresAt: string | null } | null;
  secrets: Record<string, { stored: boolean; hint: string; updatedAt: string }>; missing: string[];
  lastTest: { at: string; ok: boolean; message: string } | null;
};
type Connector = { templateId: string; key: string; name: string; category: ConnectorCategory; description: string; retired: boolean; /** Calls that describe themselves, so the assistant can use them. */ functions: number; /** How it signs in when that is OAuth 2. */ oauthGrant: "client_credentials" | "authorization_code" | null; fields: Field[]; baseUrl: string; activation: Activation | null };
type Notify = (text: string, error?: boolean) => void;

export function ConnectorLibraryArea({ notify, onStatus }: { notify: Notify; onStatus?: (status: AreaStatus) => void }) {
  const [connectors, setConnectors] = useState<Connector[] | null>(null);
  const [redirectUri, setRedirectUri] = useState("");
  const load = useCallback(async () => {
    try { const read = await api<{ connectors: Connector[]; redirectUri?: string }>("/api/connectors", { cache: "no-store" }); setConnectors(read.connectors); setRedirectUri(read.redirectUri ?? ""); } catch (cause) { notify((cause as Error).message, true); setConnectors([]); }
  }, [notify]);
  useLoadEffect(load);
  // Back from the other system's sign-in (Anslut): say how it went once, and take the word out of the address.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const word = params.get("connector");
    if (!word) return;
    const said = CALLBACK[word] ?? CALLBACK.failed;
    notify(said.text, said.error);
    params.delete("connector");
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${params.size ? `?${params}` : ""}${window.location.hash}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once when the list opens
  }, []);
  // The list's status line follows what the page has read; the parent's handler is kept in a ref, so a new one never reads again.
  const report = useRef(onStatus);
  useEffect(() => { report.current = onStatus; });
  useEffect(() => { if (connectors) report.current?.(libraryAreaStatus(connectors)); }, [connectors]);
  if (!connectors) return <RowsSkeleton rows={1} dense label="Hämtar kopplingarna…" />;
  if (!connectors.length) return <Empty compact title="Inga kopplingar finns än" description="När en färdig koppling finns visas den här, och ni slår på den med era egna nycklar." />;
  return <KeyCardGrid label="Fler kopplingar" testId="connector-library">
    {connectors.map((connector) => <li key={connector.templateId} className="min-w-0"><ConnectorCard connector={connector} redirectUri={redirectUri} notify={notify} onChanged={setConnectors} /></li>)}
  </KeyCardGrid>;
}

const CALLBACK: Record<string, { text: string; error?: boolean }> = {
  connected: { text: "Kopplingen är ansluten. Kontrollera den." },
  denied: { text: "Inloggningen hos tjänsten avbröts. Kopplingen är inte ansluten.", error: true },
  expired: { text: "Inloggningen tog för lång tid eller startades av någon annan. Tryck Anslut igen.", error: true },
  failed: { text: "Tjänsten godtog inte inloggningen. Kontrollera klient-id, klienthemlighet och omdirigeringsadressen hos tjänsten.", error: true },
};
const moment = (value: string) => new Date(value).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm", dateStyle: "short", timeStyle: "medium" });

function cardStatus(connector: Connector): KeyCardStatus {
  const activation = connector.activation;
  if (connector.retired) return { label: "Tillbakadragen", tone: "warning", problem: "Kopplingen finns inte längre. Ta bort den så att nycklarna försvinner." };
  if (!activation) return KEY_STATUS.missing;
  if (!activation.enabled) return { label: "Av", tone: "neutral", problem: activation.missing.length ? `Saknas: ${activation.missing.join(", ")}.` : null };
  // The code flow: switched on, but nobody has signed in at the other system yet (or the sign-in was refused and removed).
  if (activation.oauth?.grant === "authorization_code" && !activation.oauth.connected) return { label: "Inte ansluten", tone: "warning", problem: "Tryck Anslut och logga in hos tjänsten." };
  if (!activation.lastTest) return KEY_STATUS.untested;
  return activation.lastTest.ok ? KEY_STATUS.works : { ...KEY_STATUS.failed, problem: activation.lastTest.message };
}

function ConnectorCard({ connector, redirectUri, notify, onChanged }: { connector: Connector; redirectUri: string; notify: Notify; onChanged: (connectors: Connector[]) => void }) {
  const activation = connector.activation;
  const [settings, setSettings] = useState<Record<string, string>>(activation?.settings ?? {});
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [removed, setRemoved] = useState<Record<string, boolean>>({});
  const [checking, setChecking] = useState(false);
  const [runs, setRuns] = useState<RunRow[] | null>(null);
  const [confirm, confirmElement] = useConfirm();
  const saved = activation?.settings ?? {};
  const textFields = connector.fields.filter((field) => field.kind === "text");
  const secretFields = connector.fields.filter((field) => field.kind === "secret");
  const dirty = textFields.some((field) => (settings[field.id] ?? "") !== (saved[field.id] ?? "")) || Object.values(secrets).some((value) => value.trim()) || Object.values(removed).some(Boolean);
  const post = async (payload: Record<string, unknown>) => {
    const result = await api<{ connectors: Connector[]; result?: { ok: boolean; message: string } }>("/api/connectors", { method: "POST", body: JSON.stringify(payload) });
    onChanged(result.connectors);
    return result;
  };
  const save = async (enabled?: boolean) => {
    try {
      const changes: Record<string, string | null> = {};
      for (const field of secretFields) { if (removed[field.id]) changes[field.id] = null; else if (secrets[field.id]?.trim()) changes[field.id] = secrets[field.id].trim(); }
      await post({ action: "save", templateId: connector.templateId, settings, ...(Object.keys(changes).length ? { secrets: changes } : {}), ...(enabled === undefined ? {} : { enabled }) });
      setSecrets({}); setRemoved({});
      notify(enabled === true ? `${connector.name} är påslagen.` : enabled === false ? `${connector.name} är avstängd.` : "Sparat.");
      return true;
    } catch (cause) { notify((cause as Error).message, true); return false; }
  };
  // The assistant's two permissions are small settings of their own: saved at once, never together with a key.
  const permit = async (change: { aiUse?: boolean; aiShare?: boolean; mcpUse?: boolean }, said: string) => {
    try { await post({ action: "save", templateId: connector.templateId, ...change }); notify(said); } catch (cause) { notify((cause as Error).message, true); }
  };
  const check = async () => {
    if (!activation) return;
    setChecking(true);
    try { const result = await post({ action: "test", activationId: activation.id }); if (result.result) notify(result.result.message, !result.result.ok); }
    catch (cause) { notify((cause as Error).message, true); } finally { setChecking(false); }
  };
  // Anslut (OAuth 2, the code flow): the server answers with the other system's sign-in address, and the browser goes there.
  const connect = async () => {
    if (!activation) return;
    try { const started = await api<{ url: string }>("/api/connectors", { method: "POST", body: JSON.stringify({ action: "oauth_start", activationId: activation.id }) }); window.location.assign(started.url); }
    catch (cause) { notify((cause as Error).message, true); }
  };
  const disconnect = async () => {
    if (!activation || !(await confirm({ title: `Koppla från ${connector.name}?`, message: "Inloggningen hos tjänsten tas bort här. Era nycklar och inställningar ligger kvar, och ni kan ansluta igen.", confirmLabel: "Koppla från", tone: "danger" }))) return;
    try { await post({ action: "oauth_disconnect", activationId: activation.id }); notify("Inloggningen hos tjänsten är borttagen."); } catch (cause) { notify((cause as Error).message, true); }
  };
  const showRuns = async () => {
    try { setRuns((await api<{ runs: RunRow[] }>(`/api/connectors?runs=${encodeURIComponent(connector.templateId)}`, { cache: "no-store" })).runs); } catch (cause) { notify((cause as Error).message, true); }
  };
  const codeFlow = activation?.oauth?.grant === "authorization_code";
  const upgrade = async () => {
    if (!activation) return;
    try { await post({ action: "upgrade", activationId: activation.id }); notify("Kopplingen använder nu den nya versionen. Kontrollera den igen."); } catch (cause) { notify((cause as Error).message, true); }
  };
  const remove = async () => {
    if (!activation || !(await confirm({ title: `Ta bort ${connector.name}?`, message: "Kopplingen stängs av och företagets nycklar till den tas bort. Det går inte att ångra.", confirmLabel: "Ta bort", tone: "danger" }))) return;
    try { await post({ action: "remove", activationId: activation.id }); setSettings({}); notify("Kopplingen och nycklarna är borttagna."); } catch (cause) { notify((cause as Error).message, true); }
  };
  return <KeyCard icon={Blocks} title={connector.name} status={cardStatus(connector)} statusTestId="connector-status"
    check={activation && !connector.retired ? { onClick: () => void check(), busy: checking, disabled: checking || !activation.enabled, disabledReason: !activation.enabled ? "Slå på kopplingen först." : dirty ? "Spara först." : null, label: `Kontrollera ${connector.name}`, testId: "connector-check" } : undefined}
    save={connector.retired ? undefined : { dirty, onSave: () => save() }}
    actions={activation && codeFlow && !connector.retired ? <>
      <Button type="button" variant="outline" size="sm" disabled={dirty || activation.missing.length > 0} disabledReason={dirty ? "Spara först." : activation.missing.length ? `Fyll i ${activation.missing.join(", ")} först.` : null} onClick={() => void connect()} data-testid="connector-oauth-connect"><Link2 />{activation.oauth?.connected ? "Anslut igen" : "Anslut"}</Button>
      {activation.oauth?.connected ? <Button type="button" variant="outline" size="sm" onClick={() => void disconnect()} data-testid="connector-oauth-disconnect"><Link2Off />Koppla från</Button> : null}
    </> : undefined}
    settings={connector.retired ? null : <>
      <SwitchRow id={`connector-on-${connector.templateId}`} title="Påslagen" text="Workflow får använda kopplingen för företaget."
        checked={Boolean(activation?.enabled)} disabled={dirty} reason={dirty ? "Spara ändringarna först." : null} onCheckedChange={(on) => void save(on)} testId="connector-enabled" />
      {/* HINTEGO ai (2026-12-19): two separate permissions, both off from the start. Shown when the connection has calls the assistant can use. */}
      {activation && connector.functions > 0 ? <>
        <SwitchRow id={`connector-ai-use-${connector.templateId}`} title={`${AI_NAME} får använda kopplingen`} text="Svaren stannar i Workflow och visas för den som frågar. Ändringar i det andra systemet väntar alltid på Godkänn."
          checked={activation.aiUse} disabled={dirty || !activation.enabled} reason={dirty ? "Spara ändringarna först." : !activation.enabled ? "Slå på kopplingen först." : null}
          onCheckedChange={(on) => void permit({ aiUse: on }, on ? `${AI_NAME} får använda ${connector.name}.` : `${AI_NAME} får inte längre använda ${connector.name}.`)} testId="connector-ai-use" />
        <SwitchRow id={`connector-ai-share-${connector.templateId}`} title="Uppgifter får skickas till AI-leverantören" text="När den är av får AI:n bara veta att ett svar visades och hur många rader det hade."
          checked={activation.aiShare} disabled={dirty || !activation.aiUse} reason={dirty ? "Spara ändringarna först." : !activation.aiUse ? `Låt ${AI_NAME} använda kopplingen först.` : null}
          onCheckedChange={(on) => void permit({ aiShare: on }, on ? "Uppgifter från kopplingen får skickas till AI-leverantören." : "Uppgifter från kopplingen skickas inte till AI-leverantören.")} testId="connector-ai-share" />
        {/* Del 2 (2026-12-20): the third permission, of its own and off from the start – the answer then leaves Workflow. */}
        <SwitchRow id={`connector-mcp-use-${connector.templateId}`} title="Egna AI-appar (MCP) får använda kopplingen" text="Svaren går då till den AI-app som personen själv har anslutit, och lämnar Workflow. Ändringar i det andra systemet väntar alltid på Godkänn."
          checked={activation.mcpUse} disabled={dirty || !activation.enabled} reason={dirty ? "Spara ändringarna först." : !activation.enabled ? "Slå på kopplingen först." : null}
          onCheckedChange={(on) => void permit({ mcpUse: on }, on ? `Egna AI-appar (MCP) får använda ${connector.name}.` : `Egna AI-appar (MCP) får inte längre använda ${connector.name}.`)} testId="connector-mcp-use" />
      </> : null}
    </>}
    more={<div className="space-y-2" data-testid="connector-more">
      {connector.description ? <p>{connector.description}</p> : null}
      <p>{CATEGORY_LABEL[connector.category] ?? connector.category} · anropar {connector.baseUrl}{activation ? ` · version ${activation.version}` : ""}</p>
      <p>Nycklarna sparas krypterade med företagets egen nyckel och visas aldrig igen. Workflow anropar bara tjänstens adress över https.</p>
      {connector.oauthGrant === "authorization_code" ? <p data-testid="connector-oauth-redirect">Inloggningen hos tjänsten sker med OAuth 2. Registrera den här omdirigeringsadressen hos tjänsten: <span className="font-mono [overflow-wrap:anywhere]">{redirectUri}</span>{activation?.oauth?.connected ? ". Inloggningen förnyas av sig själv." : ""}</p> : null}
      {connector.oauthGrant === "client_credentials" ? <p data-testid="connector-oauth-client">Inloggningen hos tjänsten sker med OAuth 2. Workflow hämtar och förnyar åtkomsten själv med ert klient-id och er klienthemlighet.</p> : null}
      {activation ? <div className="space-y-2" data-testid="connector-runs">
        <Button type="button" variant="outline" size="sm" onClick={() => void showRuns()} data-testid="connector-runs-show"><History />{runs ? "Uppdatera senaste anrop" : "Visa senaste anrop"}</Button>
        {runs ? runs.length ? <>
          <p>De senaste {runs.length} anropen. Loggen har tid, anrop, status och svarstid – aldrig innehåll eller nycklar.</p>
          <ul className="divide-y rounded-lg border" data-testid="connector-runs-list">{runs.map((run) => <li key={run.id} className="grid gap-x-3 gap-y-0.5 px-2 py-1.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]" data-testid="connector-run">
            <span className="tabular-nums">{moment(run.at)}</span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{RUN_KIND_LABEL[run.kind] ?? run.kind}{run.kind === "call" ? ` ${run.operationId}` : ""} · {RUN_VIA_LABEL[run.via] ?? run.via}</span>
            <span className={run.ok ? "" : "text-danger"}>{run.status ?? RUN_OUTCOME_LABEL[run.outcome] ?? run.outcome}{run.status && !run.ok ? ` – ${RUN_OUTCOME_LABEL[run.outcome]}` : ""} · {run.durationMs} ms</span>
          </li>)}</ul>
        </> : <p data-testid="connector-runs-empty">Inga anrop är gjorda än.</p> : null}
      </div> : null}
      {activation?.newerVersion ? <Button type="button" variant="outline" size="sm" onClick={() => void upgrade()} data-testid="connector-upgrade"><ArrowUpCircle />Använd version {activation.newerVersion}</Button> : null}
      {activation ? <div><Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => void remove()} data-testid="connector-remove"><Unplug />Ta bort kopplingen</Button></div> : null}
    </div>}
    moreOpenWhen={connector.retired}>
    {confirmElement}
    {connector.retired ? null : <KeyFields testId="connector-fields">
      {textFields.map((field) => <KeyTextField key={field.id} id={`connector-${connector.templateId}-${field.id}`} label={field.required ? field.label : `${field.label} (valfritt)`} value={settings[field.id] ?? ""}
        placeholder={field.placeholder ?? undefined} hint={field.help ?? undefined} maxLength={500} onChange={(value) => setSettings((current) => ({ ...current, [field.id]: value }))} />)}
      {secretFields.map((field) => {
        const stored = activation?.secrets[field.id];
        return <SecretField key={field.id} keepBin id={`connector-${connector.templateId}-${field.id}`} label={field.label} hint={field.help ?? undefined} value={secrets[field.id] ?? ""}
          onChange={(value) => { setSecrets((current) => ({ ...current, [field.id]: value })); setRemoved((current) => ({ ...current, [field.id]: false })); }}
          stored={Boolean(stored)} tail={stored?.hint?.replace(/^…/, "") || null} removed={Boolean(removed[field.id])} placeholder={field.placeholder ?? "Klistra in"} removeLabel={`Ta bort ${field.label.toLowerCase()}`}
          onRemove={() => { setSecrets((current) => ({ ...current, [field.id]: "" })); setRemoved((current) => ({ ...current, [field.id]: true })); }} onUndo={() => setRemoved((current) => ({ ...current, [field.id]: false }))} />;
      })}
    </KeyFields>}
  </KeyCard>;
}
