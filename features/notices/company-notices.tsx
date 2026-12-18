"use client";

import { reportSettingsFacts } from "@/features/workflow/settings-facts";
import { useCallback, useEffect, useState } from "react";
import { BellRing, History, MessageSquare, Send, SlidersHorizontal, Users } from "lucide-react";
import { ListCardGrid, ListFilterBar, useListPrefs } from "@/components/list-filter-bar";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { findNoticeKinds } from "@/lib/workflow/notice-channels";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Panel, RowsSkeleton, SwitchRow } from "@/features/kfid/ui";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { SecretField } from "@/features/kfid/secret-field";
import { KEY_STATUS, KeyCard, KeyFields, KeySection, KeyTextField, type KeyCardStatus } from "@/features/integrations/key-card";
import { MachineAlarmSection } from "@/features/integrations/machine-alarm-responsibility";
import { SettingsGroup } from "@/features/workflow/section-tabs";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { formatSwedish } from "@/lib/swedish-time";
import { useLoadEffect } from "@/lib/use-load-effect";
import { SMS_STATUS_LABEL } from "@/lib/sms/log";
import {
  CAP_MAX, COMPANY_NOTICE_KINDS, RULE_CHANNELS, RULE_CHANNEL_LABEL, SENDER_HINT, SMS_DRY_RUN, SMS_PROVIDERS, SMS_PROVIDER_LABEL, SMS_SECRET_LABEL, SMS_USERNAME_LABEL,
  type SmsProviderId,
} from "@/lib/sms/settings";
import type { CompanyNoticeView } from "@/lib/sms/server";

const NO_SORTS = ["list"] as const;
type Draft = { provider: SmsProviderId; username: string; sender: string; testMode: boolean; secret: string; removeKey: boolean };
const draftOf = (view: CompanyNoticeView["sms"]): Draft => ({ provider: view.provider, username: view.username, sender: view.sender, testMode: view.testMode, secret: "", removeKey: false });
const when = (at: string) => formatSwedish(at, { dateStyle: "short", timeStyle: "short" });

/**
 * Inställningar → Notiser (2026-12-01; mallen Inställning, docs/ui-system.md): the company's rules for who is disturbed,
 * by what and when, for the admin only, in Cloud only. Leverantör och nyckel (the shared key card: the company's OWN SMS provider
 * – SMS is not included in Cloud), Vilka händelser (kind × channel, saved at once), Mottagare and Tider för maskinlarm (moved here
 * from Kopplingar → Maskiner), and Logg och kostnad (the last 30 days, the month's parts and the cap). The server checks all of it.
 */
export function CompanyNotices({ notify, personId }: { notify: (text: string, error?: boolean) => void; personId: string }) {
  const [view, setView] = useState<CompanyNoticeView | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { setView((await api<{ notices: CompanyNoticeView }>("/api/notice-settings/company", { cache: "no-store" })).notices); setError(""); }
    catch (cause) { setError((cause as Error).message); }
  }, []);
  useLoadEffect(load);
  // The settings list's status line (SMS: På/Av) reads what this page has read.
  const smsOn = view?.sms.on;
  useEffect(() => { if (smsOn !== undefined) reportSettingsFacts({ sms: smsOn }); }, [smsOn]);
  const post = useCallback(async (payload: Record<string, unknown>) => {
    const result = await api<{ notices: CompanyNoticeView; ok?: boolean | null; message?: string }>("/api/notice-settings/company", { method: "POST", body: JSON.stringify(payload) });
    setView(result.notices);
    return result;
  }, []);
  if (error && !view) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (!view) return <RowsSkeleton rows={4} label="Hämtar notisinställningarna…" />;
  return <div className="space-y-6" data-testid="company-notices">
    <SettingsGroup id="sms" title="Leverantör och nyckel" description="SMS går via företagets eget konto hos en SMS-leverantör. SMS ingår inte i abonnemanget, leverantören fakturerar er direkt.">
      <SmsKeyCard sms={view.sms} post={post} notify={notify} />
    </SettingsGroup>
    <SettingsGroup id="events" title="Vilka händelser" description="Vad företaget tillåter per kanal. Var och en väljer sedan själv inom det under Mina inställningar → Notiser.">
      <EventRules personId={personId} allowed={view.allowed} post={post} notify={notify} />
    </SettingsGroup>
    <SettingsGroup id="recipients" title="Mottagare" description="Vem som har ett verifierat mobilnummer, och vem som får maskinlarmen först.">
      <Recipients members={view.members} />
      <MachineAlarmSection notify={notify} part="contacts" />
    </SettingsGroup>
    <SettingsGroup id="quiet" title="Tysta tider" description="När maskinlarm får gå ut. Övriga notiser skickas dagtid.">
      <MachineAlarmSection notify={notify} part="hours" />
    </SettingsGroup>
    <SettingsGroup id="log" title="Logg och kostnad" description="SMS de senaste 30 dagarna och månadens tak.">
      <UsageAndLog view={view} post={post} notify={notify} />
    </SettingsGroup>
  </div>;
}

type Post = (payload: Record<string, unknown>) => Promise<{ notices: CompanyNoticeView; ok?: boolean | null; message?: string }>;

function SmsKeyCard({ sms, post, notify }: { sms: CompanyNoticeView["sms"]; post: Post; notify: (text: string, error?: boolean) => void }) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(sms));
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [testing, setTesting] = useState(false);
  const [confirm, confirmElement] = useConfirm();
  const saved = { provider: sms.provider, username: sms.username, sender: sms.sender, testMode: sms.testMode };
  const toggle = async (on: boolean) => {
    if (on && !(await confirm({ title: "Slå på SMS?", message: "SMS går då via företagets eget konto hos leverantören, för de händelser företaget tillåter och bara till personer som verifierat sitt nummer. Varje SMS kostar enligt leverantörens pris.", confirmLabel: "Slå på" }))) return;
    setBusy(true);
    try { await post({ action: "save", on, ...saved }); notify(on ? "SMS är påslaget." : "SMS är avstängt."); }
    catch (cause) { notify((cause as Error).message, true); } finally { setBusy(false); }
  };
  const dirty = draft.provider !== sms.provider || draft.username.trim() !== sms.username || draft.sender.trim() !== sms.sender || draft.testMode !== sms.testMode || Boolean(draft.secret.trim()) || draft.removeKey;
  const save = async () => {
    if (draft.removeKey && !(await confirm({ title: "Ta bort nyckeln?", message: sms.on ? "Inga SMS går ut förrän en ny nyckel läggs in." : "Nyckeln raderas.", confirmLabel: "Ta bort", tone: "danger" }))) return false;
    if (!draft.testMode && sms.testMode && !(await confirm({ title: "Stänga av testläget?", message: "Notiserna skickas då som riktiga SMS och kostar enligt leverantörens pris.", confirmLabel: "Stäng av testläget" }))) return false;
    try {
      const next = await post({ action: "save", on: sms.on, provider: draft.provider, username: draft.username.trim(), sender: draft.sender.trim(), testMode: draft.testMode,
        ...(draft.secret.trim() ? { secret: draft.secret.trim() } : {}), ...(draft.removeKey ? { removeKey: true } : {}) });
      setDraft(draftOf(next.notices.sms));
      notify("SMS: sparat.");
      return true;
    } catch (cause) { notify((cause as Error).message, true); return false; }
  };
  const check = async () => {
    setChecking(true);
    try { const result = await post({ action: "check" }); notify(result.message ?? "", result.ok === false); }
    catch (cause) { notify((cause as Error).message, true); } finally { setChecking(false); }
  };
  const test = async () => {
    setTesting(true);
    try { const result = await post({ action: "test" }); notify(result.message ?? "", result.ok === false); }
    catch (cause) { notify((cause as Error).message, true); } finally { setTesting(false); }
  };
  const problem = sms.blocked ?? sms.problem;
  const status: KeyCardStatus = !sms.key ? (sms.on ? { ...KEY_STATUS.failed, problem } : KEY_STATUS.missing)
    : sms.on && problem ? { ...KEY_STATUS.failed, problem }
      : sms.check.status === "failed" ? { ...KEY_STATUS.failed, problem: sms.check.message }
        : !sms.on ? { label: "Av", tone: "neutral" } : sms.testMode ? { label: "Testläge", tone: "warning" } : sms.check.status === "ok" ? KEY_STATUS.works : { label: "På", tone: "success" };
  const username = SMS_USERNAME_LABEL[draft.provider];
  return <div data-testid="company-sms">
    {confirmElement}
    <KeyCard icon={MessageSquare} title="SMS" status={status} statusTestId="company-sms-status" problemTestId="company-sms-problem"
      check={{ onClick: () => void check(), busy: checking, disabled: dirty || !sms.key, disabledReason: dirty ? "Spara först." : !sms.key ? "Lägg in nyckeln först." : null, label: "Kontrollera SMS-nyckeln", testId: "company-sms-check" }}
      save={{ dirty, onSave: save }} saveTestId="company-sms-save" moreTestId="company-sms-more"
      actions={<Button type="button" variant="outline" disabled={testing || dirty || !sms.on || !sms.ownPhoneVerified} onClick={() => void test()} data-testid="company-sms-test"
        title={!sms.ownPhoneVerified ? "Verifiera ditt eget mobilnummer under Mina inställningar → Notiser först." : undefined}><Send />Skicka test-SMS</Button>}
      settings={<SwitchRow id="company-sms-test-mode" testId="company-sms-test-mode" title="Testläge" checked={draft.testMode} onCheckedChange={(testMode) => setDraft({ ...draft, testMode })}
        text={SMS_DRY_RUN[draft.provider] ? "Notiserna provas hos 46elks utan att skickas. Test-SMS och verifieringskoder skickas alltid." : "Notiserna loggas här men skickas inte. Test-SMS och verifieringskoder skickas alltid."} />}
      more={<>
        <p>Av från början. Varje företag använder sitt eget konto hos leverantören, även med serverlagring, och leverantören fakturerar företaget direkt. Workflow skickar inga SMS åt er.</p>
        <p>SMS går bara till företagets egen personal, aldrig till kunder, och bara till den som själv verifierat sitt nummer och valt SMS. Ingen SMS-text och inget telefonnummer sparas i loggarna.</p>
        <p>Med Testläge på skickas notiserna inte på riktigt. Test-SMS och koder för att verifiera ett nummer skickas alltid, eftersom någon bett om dem till sitt eget nummer.</p>
        {sms.receiptUrl && !sms.receiptPerMessage ? <p data-testid="company-sms-receipt">Leveransrapporter: lägg in den här adressen som webhook i {SMS_PROVIDER_LABEL[sms.provider]}s kontrollpanel: <span className="break-all font-mono text-xs">{sms.receiptUrl}</span></p> : null}
        {sms.updatedAt ? <p>Senast ändrad {when(sms.updatedAt)}{sms.updatedBy ? ` av ${sms.updatedBy}` : ""}.</p> : null}
      </>}>
      <SwitchRow id="company-sms-on" testId="company-sms-on" title="Skicka SMS" checked={sms.on} disabled={busy || Boolean(sms.blocked)} reason={sms.blocked}
        text={sms.on ? "SMS går ut för de händelser företaget tillåter." : "Av: inga SMS skickas."} onCheckedChange={(on) => void toggle(on)} />
      <div className="grid gap-1.5">
        <Label htmlFor="company-sms-provider" className="field-label text-xs font-medium">Leverantör</Label>
        <select id="company-sms-provider" className="form-select" value={draft.provider} data-testid="company-sms-provider"
          onChange={(event) => setDraft({ ...draft, provider: event.target.value as SmsProviderId, secret: "", removeKey: false })}>
          {SMS_PROVIDERS.map((provider) => <option key={provider} value={provider}>{SMS_PROVIDER_LABEL[provider]}</option>)}
        </select>
      </div>
      <KeyFields testId="company-sms-fields">
        {username ? <KeyTextField id="company-sms-username" label={username} value={draft.username} mono onChange={(value) => setDraft({ ...draft, username: value })} testId="company-sms-username" /> : null}
        <SecretField keepBin id="company-sms-secret" label={SMS_SECRET_LABEL[draft.provider]} value={draft.secret} stored={Boolean(sms.key) && draft.provider === sms.provider} tail={sms.key?.hint.replace(/^[•.]+/, "") ?? null}
          removed={draft.removeKey} onRemove={() => setDraft({ ...draft, secret: "", removeKey: true })} onUndo={() => setDraft({ ...draft, removeKey: false })}
          onChange={(secret) => setDraft({ ...draft, secret, removeKey: false })} placeholder="Klistra in nyckeln från leverantören" mono removeLabel="Ta bort nyckeln"
          hint="Sparas krypterad för företaget. Efteråt visas bara de sista tecknen." testId="company-sms-secret" />
        <KeyTextField id="company-sms-sender" label="Avsändare" value={draft.sender} maxLength={16} placeholder="Till exempel Foretaget" onChange={(value) => setDraft({ ...draft, sender: value })} hint={SENDER_HINT} testId="company-sms-sender" />
      </KeyFields>
      {!sms.ownPhoneVerified ? <KeySection title="Test-SMS"><p className="text-xs text-muted-foreground" data-testid="company-sms-own-phone">Test-SMS går till ditt eget nummer. Verifiera det under Mina inställningar → Notiser.</p></KeySection> : null}
    </KeyCard>
  </div>;
}

/** The events and their channels: a table, or cards, with the lists' own search and Rader | Kort (2026-12-14), as Mina inställningar › Notiser. */
function EventRules({ personId, allowed, post, notify }: { personId: string; allowed: CompanyNoticeView["allowed"]; post: Post; notify: (text: string, error?: boolean) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const native = useNativeMode();
  const prefs = useListPrefs("company-notices", personId, { sorts: NO_SORTS });
  const found = findNoticeKinds(COMPANY_NOTICE_KINDS, query);
  const change = async (kind: string, channel: string, on: boolean) => {
    const current = allowed[kind] ?? [];
    const next = on ? [...new Set([...current, channel])] : current.filter((item) => item !== channel);
    setBusy(kind);
    try { await post({ action: "allowed", allowed: { [kind]: next } }); notify("Sparat."); }
    catch (cause) { notify((cause as Error).message, true); } finally { setBusy(null); }
  };
  const box = (kind: (typeof COMPANY_NOTICE_KINDS)[number], channel: (typeof RULE_CHANNELS)[number]) =>
    <Checkbox aria-label={`${kind.label}: ${RULE_CHANNEL_LABEL[channel]}`} checked={(allowed[kind.key] ?? []).includes(channel)} disabled={busy === kind.key}
      onCheckedChange={(value) => void change(kind.key, channel, value === true)} data-testid={`notice-rule-${kind.key}-${channel}`} />;
  return <Panel icon={SlidersHorizontal} title="Händelser och kanaler" description="Klockan visar alltid allt. SMS är förvalt bara för maskinlarm och akuta arbetsordrar.">
    <div className="space-y-3">
    <ListFilterBar testId="notice-rules" label="Sök bland händelserna" search={{ label: "Sök händelse", placeholder: "Sök händelse", value: query, onChange: setQuery, testId: "notice-rules-search" }}
      view={{ value: prefs.view, onChange: prefs.setView }} />
    {!found.length ? <p className="notice" role="status" data-testid="notice-rules-none">Ingen händelse matchar ”{query.trim()}”. Valen är kvar.</p>
      : prefs.view === "cards" && !native ? <ListCardGrid testId="notice-rules">{found.map((kind) => <div key={kind.key} role="group" aria-label={kind.label} className="space-y-2 rounded-lg border p-3 text-sm" data-testid={`notice-rule-${kind.key}`}>
        <div><p className="font-medium">{kind.label}</p><p className="text-xs leading-5 text-muted-foreground">{kind.description}</p></div>
        <div className="flex flex-wrap gap-x-4 gap-y-1">{RULE_CHANNELS.map((channel) => <span key={channel} className="touch-target flex items-center gap-2">{box(kind, channel)}<span aria-hidden="true" className="text-xs">{RULE_CHANNEL_LABEL[channel]}</span></span>)}</div>
      </div>)}</ListCardGrid>
      : <div className="overflow-x-auto">
      <table className="w-full text-sm sm:min-w-[28rem]" data-testid="notice-rules">
        <thead><tr className="text-left text-xs text-muted-foreground">
          <th scope="col" className="py-2 pr-3 font-medium">Händelse</th>
          {RULE_CHANNELS.map((channel) => <th key={channel} scope="col" className="w-14 px-1 py-2 text-center font-medium sm:w-20 sm:px-2">{RULE_CHANNEL_LABEL[channel]}</th>)}
        </tr></thead>
        <tbody className="divide-y">{found.map((kind) => <tr key={kind.key} data-testid={`notice-rule-${kind.key}`}>
          <th scope="row" className="py-2 pr-3 text-left font-normal"><span className="font-medium">{kind.label}</span></th>
          {RULE_CHANNELS.map((channel) => <td key={channel} className="px-1 py-2 sm:px-2">
            <span className="flex justify-center">{box(kind, channel)}</span>
          </td>)}
        </tr>)}</tbody>
      </table>
    </div>}
    </div>
  </Panel>;
}

function Recipients({ members }: { members: CompanyNoticeView["members"] }) {
  const verified = members.filter((member) => member.verified).length;
  return <Panel icon={Users} title="Mobilnummer" description={`${verified} av ${members.length} har verifierat ett mobilnummer. Numren visas bara för personen själv.`} collapsible defaultCollapsed foldKey="notice-members" count={members.length}>
    <ul className="divide-y rounded-lg border" aria-label="Medlemmar och mobilnummer" data-testid="notice-members">
      {members.map((member) => <li key={member.userId} className="flex items-center justify-between gap-3 p-3 text-sm" data-testid="notice-member">
        <span className="min-w-0 [overflow-wrap:anywhere]">{member.name}</span>
        <span className="flex shrink-0 gap-2">
          {member.sms ? <Badge variant="outline" className={indicatorBadge("neutral")}>Valt SMS</Badge> : null}
          <Badge variant="outline" className={indicatorBadge(member.verified ? "success" : "neutral")} data-testid="notice-member-verified">{member.verified ? "Verifierat nummer" : "Inget nummer"}</Badge>
        </span>
      </li>)}
    </ul>
  </Panel>;
}

function UsageAndLog({ view, post, notify }: { view: CompanyNoticeView; post: Post; notify: (text: string, error?: boolean) => void }) {
  const [cap, setCap] = useState(String(view.sms.cap));
  const [busy, setBusy] = useState(false);
  const usage = view.sms.usage;
  const parsed = Number(cap.replace(/\s/g, ""));
  const valid = Number.isInteger(parsed) && parsed >= 0 && parsed <= CAP_MAX;
  const saveCap = async () => {
    setBusy(true);
    try { await post({ action: "cap", cap: parsed }); notify("Månadens tak är sparat."); }
    catch (cause) { notify((cause as Error).message, true); } finally { setBusy(false); }
  };
  const tone = usage.level === 100 ? "text-destructive" : usage.level === 80 ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground";
  return <div className="space-y-4">
    <Panel icon={BellRing} title="Månadens SMS" description="Antal SMS-delar den här månaden mot företagets tak. Testläget räknas inte.">
      <div className="space-y-3">
        <p className="text-2xl font-semibold tabular-nums" data-testid="sms-usage">{usage.used} <span className="text-sm font-normal text-muted-foreground">av {usage.cap} SMS-delar</span></p>
        {usage.level ? <p role="status" className={`text-sm ${tone}`} data-testid="sms-usage-warning">{usage.level === 100 ? "Taket är nått. Inga fler SMS går ut den här månaden." : "Över 80 % av taket är använt."}</p> : null}
        <form className="grid gap-3 sm:grid-cols-[10rem_auto] sm:items-end" onSubmit={(event) => { event.preventDefault(); if (valid) void saveCap(); }}>
          <div className="grid gap-1.5"><label htmlFor="sms-cap" className="field-label text-xs font-medium">Tak per månad (SMS-delar)</label>
            <Input id="sms-cap" inputMode="numeric" value={cap} onChange={(event) => setCap(event.target.value)} data-testid="sms-cap" /></div>
          <Button type="submit" size="sm" className="justify-self-start" disabled={busy || !valid || parsed === view.sms.cap} data-testid="sms-cap-save">Spara</Button>
        </form>
        <p className="text-xs text-muted-foreground">Ett långt SMS räknas som flera delar. Varning i administrationshistoriken vid 80 % och 100 %. 0 stoppar alla SMS.</p>
      </div>
    </Panel>
    <Panel icon={History} title="SMS-logg" description="De senaste 30 dagarna. Ingen text och inga nummer sparas." collapsible defaultCollapsed foldKey="sms-log" count={view.log.length}>
      {view.log.length ? <div className="overflow-x-auto"><table className="w-full min-w-[32rem] text-sm" data-testid="sms-log">
        <thead><tr className="text-left text-xs text-muted-foreground"><th scope="col" className="py-2 pr-3 font-medium">Tid</th><th scope="col" className="py-2 pr-3 font-medium">Händelse</th><th scope="col" className="py-2 pr-3 font-medium">Mottagare</th><th scope="col" className="py-2 pr-3 font-medium">Status</th><th scope="col" className="py-2 text-right font-medium">Delar</th></tr></thead>
        <tbody className="divide-y">{view.log.map((row) => <tr key={row.id} data-testid="sms-log-row">
          <td className="py-2 pr-3 tabular-nums">{when(row.at)}</td>
          <td className="py-2 pr-3">{row.kind}{row.test ? " (test)" : ""}</td>
          <td className="py-2 pr-3 [overflow-wrap:anywhere]">{row.recipient}</td>
          <td className="py-2 pr-3">{SMS_STATUS_LABEL[row.status] ?? row.status}</td>
          <td className="py-2 text-right tabular-nums">{row.parts}</td>
        </tr>)}</tbody>
      </table></div> : <p className="text-sm text-muted-foreground" data-testid="sms-log-empty">Inga SMS de senaste 30 dagarna.</p>}
    </Panel>
  </div>;
}
