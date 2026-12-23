"use client";

import { useCallback, useState } from "react";
import { LifeBuoy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { useLoadEffect } from "@/lib/use-load-effect";
import { formatSwedish } from "@/lib/swedish-time";
import { SUPPORT_ACCESS_HOURS_LABEL, type SupportAccessHours, type SupportScope } from "@/lib/security/access-rules";

type Read = { id: string; label: string; detail: string; at: string; by: string | null };
type Grant = { id: string; hours: number; scope: SupportScope; createdAt: string; expiresAt: string; state: "active" | "expired" | "revoked"; grantedBy: string | null; revokedAt: string | null };
type Data = { open: { expiresAt: string; grantedBy: string | null; scope: SupportScope } | null; grants: Grant[]; reads: Read[] };

const when = (iso: string) => formatSwedish(iso, { dateStyle: "medium", timeStyle: "short" });
const STATE_LABEL: Record<Grant["state"], string> = { active: "Öppen", expired: "Gick ut", revoked: "Återkallad" };

/**
 * Supportåtkomst (K2.3, beslut 2026-11-28; Begär support, 2026-12-19), a part of Användare → Säkerhet: the admin asks for
 * support, and for 24 hours the installation's support may open the company as its admin. The admin sees everything support
 * opened and changed, and takes it back at any time. Nothing is open until the admin asks. The server checks every step
 * (app/api/security/support-access).
 */
export function SupportAccessSection({ notify }: { notify: (message: string, error?: boolean) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmElement] = useConfirm();
  const load = useCallback(async () => {
    try { setData(await api<Data>("/api/security/support-access", { cache: "no-store" })); } catch (error) { notify((error as Error).message, true); }
  }, [notify]);
  useLoadEffect(load);
  async function post(input: Record<string, unknown>, done: string) {
    setBusy(true);
    try { await api("/api/security/support-access", { method: "POST", body: JSON.stringify(input) }); notify(done); await load(); }
    catch (error) { notify((error as Error).message, true); }
    finally { setBusy(false); }
  }
  return <div className="space-y-3" data-testid="support-access">
    {confirmElement}
    <div className="flex items-center gap-2"><LifeBuoy className="size-4 text-muted-foreground" aria-hidden="true" /><p className="text-sm font-medium">Supportåtkomst</p></div>
    <p className="text-xs text-muted-foreground">Supporten kan inte se era uppgifter. Behöver ni hjälp trycker du Begär support. Då kan supporten öppna företaget som administratör i 24 timmar. Allt supporten öppnar och ändrar visas här, och du kan återkalla åtkomsten när som helst.</p>
    {!data ? <p className="text-sm text-muted-foreground" role="status">Hämtar…</p> : data.open ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm" data-testid="support-access-open">
      <span className="min-w-0"><span className="block font-medium">{data.open.scope === "ADMIN" ? "Supporten kan öppna företaget som administratör" : "Supporten kan läsa"} till {when(data.open.expiresAt)}</span>
        <span className="block text-xs text-muted-foreground">{data.open.scope === "ADMIN" ? "Begärd" : "Bara läsning. Gavs"} av {data.open.grantedBy ?? "en administratör"}.</span></span>
      <Button type="button" variant="destructive" disabled={busy} data-testid="support-access-revoke" onClick={async () => {
        if (!(await confirm({ title: "Återkalla supportåtkomsten?", message: "Supporten kan inte öppna eller läsa något mer från och med nu.", confirmLabel: "Återkalla", tone: "danger" }))) return;
        await post({ action: "revoke" }, "Supportåtkomsten är återkallad.");
      }}>Återkalla</Button>
    </div> : <div className="flex flex-wrap items-end gap-3">
      <Button type="button" variant="outline" disabled={busy} data-testid="support-access-request" onClick={async () => {
        if (!(await confirm({ title: "Begär support?", message: "Workflows support kan öppna företaget som administratör i 24 timmar och se och ändra det en administratör kan. Allt supporten öppnar och ändrar visas här, och du kan återkalla åtkomsten när som helst.", confirmLabel: "Begär support" }))) return;
        await post({ action: "request" }, "Supporten kan hjälpa er i 24 timmar.");
      }}>Begär support</Button>
    </div>}
    {data?.reads.length ? <div className="space-y-1">
      <p className="field-label text-xs font-medium">Det supporten har öppnat och ändrat</p>
      <ul className="divide-y rounded-lg border text-sm" data-testid="support-access-reads">
        {data.reads.map((read) => <li key={read.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-3 py-2">
          <span className="min-w-0">{read.label}<span className="block text-xs text-muted-foreground">{read.by ?? "Supporten"} · {read.detail}</span></span>
          <time dateTime={read.at} className="text-xs text-muted-foreground">{when(read.at)}</time>
        </li>)}
      </ul>
    </div> : null}
    {data?.grants.length ? <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Tidigare åtkomst</summary>
      <ul className="mt-2 space-y-1" data-testid="support-access-grants">{data.grants.map((grant) => <li key={grant.id}>{when(grant.createdAt)}, {grant.scope === "ADMIN" ? "Begärd support, " : "Läsåtkomst, "}{SUPPORT_ACCESS_HOURS_LABEL[grant.hours as SupportAccessHours] ?? `${grant.hours} timmar`} · {STATE_LABEL[grant.state]}{grant.grantedBy ? ` · ${grant.grantedBy}` : ""}</li>)}</ul>
    </details> : null}
  </div>;
}
