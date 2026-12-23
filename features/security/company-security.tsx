"use client";

import { reportSettingsFacts } from "@/features/workflow/settings-facts";
import { useCallback, useEffect, useState } from "react";
import { LogOut, ShieldCheck, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listMarksHead, MarkBox, MarkedButton, markFirst, markOne } from "@/components/list-marks";
import { api } from "@/features/kfid/api";
import { useLoadEffect } from "@/lib/use-load-effect";
import { useConfirm } from "@/features/kfid/confirm";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { Panel, SwitchRow } from "@/features/kfid/ui";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";
import { ActivityLog } from "@/features/workflow/activity-log";
import { SECURITY_LOG_NOTE } from "./security-settings";
import { SupportAccessSection } from "./support-access";

type Member = { id: string; name: string; email: string; role: string; twoFactor: boolean; google: boolean };
type Data = { required: boolean; me: string; members: Member[]; microsoftAvailable?: boolean; microsoftTenantId?: string | null };

/**
 * Lås Microsoft-inloggning till företagets katalog (2026-10-11): with the directory id, members can sign in with
 * Microsoft only through accounts from the company's own Entra directory – nobody from another directory with a
 * similar address. Empty and Spara lifts the lock. The server refuses a lock that would shut the admin out.
 */
function MicrosoftTenantLock({ saved, busy, save }: { saved: string | null | undefined; busy: boolean; save: (tenantId: string | null) => Promise<void> }) {
  const [value, setValue] = useState(saved ?? "");
  const clean = value.trim().toLowerCase();
  // Spara-regeln (2026-12-02): a field saved with Spara is a card of its own (never among the switches that save at once),
  // and a changed id not yet saved asks "Kasta ändringarna?" before a way out.
  const [confirm, confirmElement] = useConfirm();
  useUnsavedGuard(clean !== (saved ?? "") && !busy, confirm);
  // No inner heading with a grey line (UX-punkt 6): the setting's name is a label above it.
  return <div className="space-y-2 rounded-lg border p-3 text-sm" data-testid="company-microsoft-tenant">
    {confirmElement}
    <p className="field-label text-xs font-medium">Microsoft-inloggning bara från företagets katalog</p>
    <p className="text-xs text-muted-foreground">Katalogens id (Directory/tenant ID, finns på översiktssidan i Microsoft Entra). Då kan medarbetarna bara logga in med konton från er egen katalog. Lämnar du fältet tomt fungerar alla Microsoft-konton som installationen tillåter.</p>
    <div className="flex flex-wrap gap-2">
      <Input aria-label="Katalogens id" value={value} onChange={(event) => setValue(event.target.value)} placeholder="00000000-0000-0000-0000-000000000000" className="min-w-0 flex-1 basis-72 font-mono text-xs" autoComplete="off" />
      <Button type="button" variant="outline" disabled={busy || clean === (saved ?? "")} onClick={() => void save(clean || null)}>Spara</Button>
    </div>
  </div>;
}

/**
 * Användare → Säkerhet (2026-10-10), company admin only, for the company you work in: require two-step verification
 * for the members (off by default), see who has it, sign a member out everywhere, turn a member's two-step
 * verification off when the phone is lost, and the company's security log. The server checks every step.
 */
export function CompanySecurity({ notify }: { notify: (message: string, error?: boolean) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  // Moves when a change here has written to the log, so the log reads again.
  const [revision, setRevision] = useState(0);
  const [confirm, confirmElement] = useConfirm();
  const load = useCallback(async () => {
    try { setData(await api<Data>("/api/security/company", { cache: "no-store" })); } catch (error) { notify((error as Error).message, true); }
  }, [notify]);
  useLoadEffect(load);
  // The settings list's status line (Kräv tvåstegsverifiering: På/Av) reads what this card has read.
  const required = data?.required;
  useEffect(() => { if (required !== undefined) reportSettingsFacts({ requireTwoStep: required }); }, [required]);
  async function post(input: Record<string, unknown>, done: string) {
    setBusy(true);
    try { await api("/api/security/company", { method: "POST", body: JSON.stringify(input) }); notify(done); setRevision((value) => value + 1); await load(); }
    catch (error) { notify((error as Error).message, true); }
    finally { setBusy(false); }
  }
  // Markera flera (2026-12-21): Logga ut överallt for the marked. Stäng av koden stays one person at a time: it is for one lost phone.
  const list = useListMarks({ items: data?.members ?? [], idOf: (member) => member.id, nameOf: (member) => member.name });
  const { marks, marked } = list;
  const waiting = busy || list.busy;
  const me = marked.some((member) => member.id === data?.me);
  const codeOff = async () => {
    const member = marked[0]!;
    if (!(await confirm({ title: "Stäng av tvåstegsverifiering?", message: `${member.name} loggar sedan in med bara lösenordet, tills tvåstegsverifieringen slås på igen. Gör så när telefonen har tappats och reservkoderna saknas.`, confirmLabel: "Stäng av", tone: "danger" }))) return;
    await post({ action: "member_two_factor_off", userId: member.id }, "Tvåstegsverifieringen är avstängd för personen.");
  };
  const signOut = () => list.run({ confirm, noun: ["person", "personer"], done: ["utloggad överallt", "utloggade överallt"], after: () => { setRevision((value) => value + 1); return load(); },
    question: marked.length === 1 ? { title: "Logga ut överallt?", message: `Alla ${me ? "dina" : `${marked[0]!.name}s`} inloggningar avslutas. Kontot finns kvar och personen kan logga in igen.`, confirmLabel: "Logga ut överallt", tone: "danger" }
      : { title: `Logga ut ${marked.length} personer överallt?`, message: `Alla deras inloggningar avslutas${me ? ", också dina egna" : ""}. Kontona finns kvar och de kan logga in igen.`, list: markedNames(marked.map((member) => member.name)), confirmLabel: "Logga ut överallt", tone: "danger" },
    // Yourself last: your own sign-in ends with it, and the rest could not be sent.
    work: (ids) => removeEach([...ids.filter((id) => id !== data?.me), ...ids.filter((id) => id === data?.me)], (userId) => api("/api/security/company", { method: "POST", body: JSON.stringify({ action: "member_signout", userId }) })) });
  return <Panel title="Säkerhet" foldKey="company-security" description="Tvåstegsverifiering, supportåtkomst, utloggning och säkerhetslogg." collapsible defaultCollapsed
    icon={ShieldCheck}>
    {confirmElement}
    {!data ? <p className="text-sm text-muted-foreground" role="status">Hämtar…</p> : <div className="space-y-6" data-testid="company-security">
      {/* Saved at once, so a switch (Spara-regeln, 2026-12-02; UX-granskningen C4). */}
      <SwitchRow id="company-require-two-factor" testId="company-require-two-factor" title="Kräv tvåstegsverifiering" checked={data.required} disabled={busy}
        text="Av från början. På: alla måste ha en kod från en autentiseringsapp, också de som loggar in med Google eller Microsoft. Den som saknar koden får lägga in den vid nästa inloggning, innan arbetsytan öppnas. Passkey räknas som två steg, och Microsoft när Microsoft har bekräftat sitt eget tvåsteg."
        onCheckedChange={(on) => void post({ action: "require", on }, on ? "Tvåstegsverifiering krävs nu för medarbetarna." : "Tvåstegsverifiering krävs inte längre.")} />

      <SupportAccessSection notify={notify} />

      {data.microsoftAvailable || data.microsoftTenantId ? <MicrosoftTenantLock key={data.microsoftTenantId ?? "none"} saved={data.microsoftTenantId} busy={busy} save={(tenantId) => post({ action: "microsoft_tenant", tenantId }, tenantId ? "Microsoft-inloggning är låst till företagets katalog." : "Microsoft-inloggning är inte längre låst.")} /> : null}

      <div className="space-y-2">
        <p className="text-sm font-medium">Medarbetare</p>
        <div className="overflow-hidden rounded-lg border text-sm">
          {listMarksHead({ marks, testId: "company-members", actions: <>
            <MarkedButton icon={LogOut} reason={marked.length ? null : markFirst("personer")} busy={waiting} onClick={() => void signOut()} testId="company-members-signout-marked">Logga ut överallt</MarkedButton>
            <MarkedButton icon={ShieldOff} reason={markOne(marked.length, "en person", "stänga av koden") ?? (me ? "Din egen tvåstegsverifiering ändrar du under Mina inställningar." : marked[0]!.twoFactor ? null : "Personen har inte tvåstegsverifiering på.")} busy={waiting} onClick={() => void codeOff()} testId="company-members-code-off-marked">Stäng av koden</MarkedButton>
          </> })}
          <ul className="divide-y">
            {data.members.map((member) => <li key={member.id} className="flex items-center gap-1 py-1 pr-3" data-marked={marks.selected.includes(member.id) || undefined}>
              <MarkBox marks={marks} id={member.id} name={member.name} />
              <span className="min-w-0"><span className="block font-medium">{member.name}</span>
                <span className="block text-xs text-muted-foreground">{member.twoFactor ? "Tvåstegsverifiering på" : "Tvåstegsverifiering av"}{member.google ? " · Google kopplat" : ""}</span></span>
            </li>)}
          </ul>
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Företagets säkerhetslogg</p>
        <p className="text-xs text-muted-foreground">Företagets nycklar och regler och medarbetarnas inloggningar sedan de gick med. {SECURITY_LOG_NOTE}</p>
        <ActivityLog source="/api/security/company?part=log" testId="company-security-log" searchLabel="Sök i företagets säkerhetslogg" revision={revision} />
      </div>
    </div>}
  </Panel>;
}
