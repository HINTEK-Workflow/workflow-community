"use client";

import { useCallback, useState } from "react";
import { Mail, Save, Send, MailCheck, Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { Input } from "@/components/ui/input";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { Panel } from "@/features/kfid/ui";
import { SecretField } from "@/features/kfid/secret-field";
import { KeyCardActions, KeyFields, KeySection, KeyTextField, useKeyCardPart } from "@/features/integrations/key-card";
import type { PublicMailSettings } from "@/lib/mail/settings";
import { useLoadEffect } from "@/lib/use-load-effect";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";

type Form = Omit<PublicMailSettings, "source" | "hasPassword" | "blockedReason"> & { password: string; clearPassword: boolean };

const toForm = (settings: PublicMailSettings): Form => ({
  host: settings.host === "localhost" && settings.source === "server" ? "" : settings.host,
  port: settings.port,
  secure: settings.secure,
  user: settings.user,
  fromName: settings.fromName,
  fromAddress: settings.fromAddress,
  invitations: settings.invitations,
  roundReminders: settings.roundReminders,
  alerts: settings.alerts,
  notices: settings.notices,
  alertEmail: settings.alertEmail,
  password: "",
  clearPassword: false,
});

const field = "grid gap-1.5 text-xs font-medium text-muted-foreground";
/** The two delivery cards' own values: each card's Spara saves only these (2026-12-02). */
const USER_MAILS: readonly (keyof Form)[] = ["invitations", "roundReminders", "notices"];
const ALARM_MAILS: readonly (keyof Form)[] = ["alerts", "alertEmail"];

/**
 * E-post (2026-09-30): the superadmin sets the installation's SMTP server, sender and which mail is sent here
 * instead of in the server's .env. The password is only written; the page shows whether one is saved. Since 2026-10-15
 * the first part of Installation → E-post och utskick. C6 (2026-10-21): every value in one place –
 * `part="server"` is the e-mail server's details, drawn inside the E-post card on Tjänster och nycklar (`bare`, the card
 * has the header), with Spara and the test mail; `part="delivery"` is which mails are sent, a card on Drift och säkerhet.
 * Both read and save the same settings, each sending back what it showed.
 */
export function MailSettings({ notify, part, bare = false }: { notify: (text: string, error?: boolean) => void; part: "server" | "delivery"; bare?: boolean }) {
  const [settings, setSettings] = useState<PublicMailSettings | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "test" | "alarm">("");
  const load = useCallback(async () => {
    try {
      const next = await api<PublicMailSettings>("/api/superadmin/mail-settings", { cache: "no-store" });
      setSettings(next); setForm(toForm(next)); setError("");
    } catch (cause) { setError((cause as Error).message); }
  }, []);
  useLoadEffect(load);
  // Inside the e-mail card on Tjänster och nycklar (2026-11-11) the card's one Spara saves the server's details.
  const dirty = Boolean(settings && form && JSON.stringify(form) !== JSON.stringify(toForm(settings)));
  const inCard = useKeyCardPart(part === "server" && dirty, () => save());
  // Spara-regeln (2026-12-02): outside a key card (whose own guard asks) unsaved changes ask "Kasta ändringarna?" before a way out.
  const [confirm, confirmElement] = useConfirm();
  useUnsavedGuard(dirty && !inCard && !busy, confirm);

  const waiting = (text: React.ReactNode) => bare ? <div className="sm:col-span-2">{text}</div> : <Panel icon={part === "server" ? Mail : MailCheck} title={part === "server" ? "Utgående e-post (SMTP)" : "Mejl till användarna"}>{text}</Panel>;
  if (error) return waiting(<p role="alert" className="text-sm text-destructive">{error}</p>);
  if (!settings || !form) return waiting(<p className="text-sm text-muted-foreground">Hämtar inställningarna…</p>);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((current) => current && { ...current, [key]: value });

  /**
   * `keys`: one card's own values (Spara-regeln, 2026-12-02: one Spara per card, and it saves only that card); the rest is
   * sent as it is saved, and what is changed but not saved in the other card stays in the form.
   */
  async function save(keys?: readonly (keyof Form)[]) {
    if (!form || !settings) return false;
    setBusy("save");
    try {
      const sent: Form = keys ? { ...toForm(settings), ...Object.fromEntries(keys.map((key) => [key, form[key]])) } : form;
      const { password, clearPassword, ...rest } = sent;
      const next = await api<PublicMailSettings>("/api/superadmin/mail-settings", {
        method: "PUT",
        body: JSON.stringify({ ...rest, ...(password ? { password } : {}), clearPassword }),
      });
      setSettings(next);
      setForm((current) => {
        const fresh = toForm(next);
        if (!keys || !current) return fresh;
        const kept = (Object.keys(fresh) as (keyof Form)[]).filter((key) => !keys.includes(key));
        return { ...fresh, ...Object.fromEntries(kept.map((key) => [key, current[key]])) } as Form;
      });
      notify(keys === USER_MAILS ? "Mejlen till användarna är sparade." : keys === ALARM_MAILS ? "Driftlarmen är sparade." : "E-postinställningarna är sparade.");
      return true;
    } catch (cause) { notify((cause as Error).message, true); return false; } finally { setBusy(""); }
  }
  const savedForm = toForm(settings);
  const changedIn = (keys: readonly (keyof Form)[]) => keys.some((key) => form[key] !== savedForm[key]);
  const cardSave = (keys: readonly (keyof Form)[], label: string, testId: string) => <Button onClick={() => void save(keys)} disabled={Boolean(busy)}
    disabledReason={!busy && !changedIn(keys) ? "Inget är ändrat." : null} data-testid={testId} busy={busy === "save"} busyLabel="Sparar…"><Save />{label}</Button>;
  const test = async () => {
    setBusy("test");
    try {
      const result = await api<{ to: string }>("/api/superadmin/mail-settings", { method: "POST", body: "{}" });
      notify(`Testmejlet är skickat till ${result.to}.`);
    } catch (cause) { notify((cause as Error).message, true); } finally { setBusy(""); }
  };
  // Skicka provlarm (2026-11-20): a short mail to the SAVED recipient of Driftlarm, with the same SMTP.
  const testAlarm = async () => {
    setBusy("alarm");
    try {
      const result = await api<{ to: string }>("/api/superadmin/mail-settings", { method: "POST", body: JSON.stringify({ to: "alerts" }) });
      notify(`Provlarmet är skickat till ${result.to}.`);
    } catch (cause) { notify((cause as Error).message, true); } finally { setBusy(""); }
  };
  const alarmBlocked = settings.blockedReason
    || (!settings.alertEmail ? "Spara en mottagare av driftlarm först."
      : form.alertEmail.trim() !== settings.alertEmail ? "Spara den nya mottagaren först." : null);

  const saveButton = <Button onClick={() => void save()} disabled={Boolean(busy)} data-testid="mail-settings-save" busy={busy === "save"} busyLabel="Sparar…"><Save />Spara</Button>;
  // Two cards (2026-11-20, "dela upp kortet så man inte blandar ihop"): the mails that go to the people they
  // concern, and Driftlarm, which goes only to the one saved address. Each card's Spara saves only its own values (2026-12-02).
  if (part === "delivery") return <div className="space-y-6" data-testid="mail-delivery">
    {confirmElement}
    <Panel icon={MailCheck} title="Mejl till användarna" description="Mejl om lösenord och verifiering skickas alltid. De här mejlen går till de personer de gäller.">
      <div className="space-y-3" data-testid="mail-delivery-users">
        <label className="flex items-start gap-3 text-sm"><Checkbox className="mt-0.5" checked={form.invitations} onCheckedChange={(value) => set("invitations", value === true)} />
          <span><span className="font-medium">Inbjudningar</span><span className="block text-muted-foreground">Den som bjuds in får ett mejl med en länk för att gå med.</span></span></label>
        <label className="flex items-start gap-3 text-sm"><Checkbox className="mt-0.5" checked={form.roundReminders} onCheckedChange={(value) => set("roundReminders", value === true)} />
          <span><span className="font-medium">Påminnelser om driftronder</span><span className="block text-muted-foreground">Den som är ansvarig för ronden får ett mejl på morgonen den dag ronden ska göras. Finns ingen ansvarig går mejlet till företagets administratörer.</span></span></label>
        <label className="flex items-start gap-3 text-sm"><Checkbox className="mt-0.5" checked={form.notices} onCheckedChange={(value) => set("notices", value === true)} data-testid="notices-switch" />
          <span><span className="font-medium">Påminnelser med e-post</span><span className="block text-muted-foreground">Påminnelserna i klockan skickas också med e-post till den som har valt det under Mina inställningar › Notiser. Samma påminnelse mejlas aldrig två gånger.</span></span></label>
        <div className="pt-1">{cardSave(USER_MAILS, "Spara mejlen", "mail-delivery-users-save")}</div>
      </div>
    </Panel>
    <Panel icon={Siren} title="Driftlarm" description="Larm om sådant som behöver åtgärdas i driften. De går bara till adressen nedan.">
      <div className="space-y-3" data-testid="mail-delivery-alerts">
        <label className="flex items-start gap-3 text-sm"><Checkbox className="mt-0.5" checked={form.alerts} onCheckedChange={(value) => set("alerts", value === true)} />
          <span><span className="font-medium">Driftlarm</span><span className="block text-muted-foreground">Ett mejl när något i driften behöver åtgärdas, till exempel säkerhetskopian, servrarna eller en nyckel som går ut.</span></span></label>
        {form.alerts ? <div className="space-y-1.5">
          <label className={`${field} max-w-md`}>Mottagare av driftlarm<Input type="email" value={form.alertEmail} onChange={(event) => set("alertEmail", event.target.value)} /></label>
          <DisabledReason id="mail-alarm-reason" reason={alarmBlocked} />
        </div> : null}
        <div className="flex flex-wrap gap-3 pt-1">
          {cardSave(ALARM_MAILS, "Spara driftlarm", "mail-delivery-alerts-save")}
          {form.alerts ? <Button variant="outline" onClick={() => void testAlarm()} disabled={Boolean(busy)} disabledReason={alarmBlocked} aria-describedby="mail-alarm-reason"
            busy={busy === "alarm"} busyLabel="Skickar…" data-testid="mail-test-alarm"><Send />Skicka provlarm</Button> : null}
        </div>
      </div>
    </Panel>
  </div>;

  const testButton = <Button variant="outline" onClick={() => void test()} disabled={Boolean(busy) || Boolean(settings.blockedReason)} busy={busy === "test"} busyLabel="Skickar…" title="Med de sparade inställningarna.">
    {busy === "test" ? <Mail /> : <Send />}Skicka testmejl till mig
  </Button>;
  const server = <div className="@container space-y-3" data-testid="mail-settings-server">
    {confirmElement}
    {settings.blockedReason ? <div className="notice" role="status"><p>{settings.blockedReason}</p></div> : null}
    <KeyFields>
      <KeyTextField id="smtp-user" label="Användarnamn" value={form.user} onChange={(value) => set("user", value)} removeLabel="Töm användarnamnet" />
      <SecretField keepBin id="smtp-password" label="Lösenord" autoComplete="new-password" value={form.password}
        onChange={(text) => { set("password", text); set("clearPassword", false); }}
        stored={settings.hasPassword} removed={form.clearPassword} placeholder="Inget lösenord" removeLabel="Ta bort lösenordet"
        onRemove={() => { set("password", ""); set("clearPassword", true); }} onUndo={() => set("clearPassword", false)} />
    </KeyFields>
    <KeySection>
      <div className="grid gap-3 @xl:grid-cols-2">
        <KeyTextField id="smtp-host" label="Server" value={form.host} placeholder="smtp.exempel.se" onChange={(value) => set("host", value)} removeLabel="Töm servern" />
        <div className="grid grid-cols-2 gap-3">
          <label className={field}>Port<Input type="number" min={1} max={65535} value={form.port} onChange={(event) => set("port", Number(event.target.value) || 0)} /></label>
          <label className={field}>Kryptering<select className="form-select" aria-label="Kryptering" value={form.secure ? "ssl" : "starttls"} onChange={(event) => set("secure", event.target.value === "ssl")}>
            <option value="starttls">STARTTLS (oftast port 587)</option>
            <option value="ssl">SSL/TLS (oftast port 465)</option>
          </select></label>
        </div>
        <KeyTextField id="smtp-from-name" label="Avsändarens namn" value={form.fromName} onChange={(value) => set("fromName", value)} removeLabel="Töm namnet" />
        <KeyTextField id="smtp-from-address" label="Avsändarens e-postadress" type="email" value={form.fromAddress} onChange={(value) => set("fromAddress", value)} removeLabel="Töm adressen" />
      </div>
    </KeySection>
    {/* In a key card the test stands in the card's one action row, after Spara (2026-11-12). */}
    {inCard ? <KeyCardActions>{testButton}</KeyCardActions> : <div className="flex flex-wrap gap-3">{saveButton}{testButton}</div>}
  </div>;
  return bare ? <div className="sm:col-span-2">{server}</div>
    : <Panel icon={Mail} title="Utgående e-post (SMTP)" description="Uppgifterna får du av e-postleverantören. Lösenordet sparas krypterat.">{server}</Panel>;
}

/** Nyhetsutskick (2026-10-03): how many said yes when they created their account or in Mina inställningar, and the list. */
