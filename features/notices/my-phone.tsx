"use client";

import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/features/kfid/api";
import { KeyTextField } from "@/features/integrations/key-card";
import { useConfirm } from "@/features/kfid/confirm";
import { useLoadEffect } from "@/lib/use-load-effect";
import type { MyPhoneView } from "@/lib/sms/phone-server";

/**
 * Mitt mobilnummer (2026-12-01) under Mina inställningar → Notiser: the person's own number in the active company,
 * verified with a six-digit code sent by SMS through the company's own provider. Only the person sees the number; an admin
 * sees only whether it is verified. Labels above the fields, the shared field and button; the server checks everything again.
 */
export function MyPhone({ notify, onChange }: { notify: (message: string, error?: boolean) => void; onChange?: (phone: MyPhoneView) => void }) {
  const [phone, setPhone] = useState<MyPhoneView | null>(null);
  const [number, setNumber] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirm, confirmElement] = useConfirm();
  const take = useCallback((next: MyPhoneView) => { setPhone(next); onChange?.(next); }, [onChange]);
  const load = useCallback(async () => {
    try { take((await api<{ phone: MyPhoneView }>("/api/notice-settings/phone", { cache: "no-store" })).phone); }
    catch { setPhone(null); }
  }, [take]);
  useLoadEffect(load);
  // Without SMS in the company there is nothing to verify; a number already verified can still be seen and removed.
  if (!phone || (!phone.smsReady && !phone.verified)) return null;

  const post = async (payload: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      const result = await api<{ phone: MyPhoneView }>("/api/notice-settings/phone", { method: "POST", body: JSON.stringify(payload) });
      take(result.phone); notify(done); return true;
    } catch (error) { notify((error as Error).message, true); return false; } finally { setBusy(false); }
  };
  const start = async () => { if (await post({ action: "start", number }, "Koden är skickad. Skriv in den här.")) setCode(""); };
  const verify = async () => { if (await post({ action: "verify", code }, "Numret är verifierat.")) { setEditing(false); setNumber(""); setCode(""); } };
  const remove = async () => {
    if (!(await confirm({ title: "Ta bort mobilnumret?", message: "Du får inga SMS från företaget förrän du lägger in och verifierar ett nummer igen.", confirmLabel: "Ta bort", tone: "danger" }))) return;
    await post({ action: "remove" }, "Mobilnumret är borttaget.");
  };

  const showForm = editing || !phone.verified;
  return <div className="ml-7 space-y-3" data-testid="my-phone">
    {confirmElement}
    {phone.verified && phone.number ? <p className="text-xs text-muted-foreground" data-testid="my-phone-verified">Verifierat nummer: <span className="font-medium text-foreground tabular-nums">{phone.number}</span></p> : null}
    {showForm && phone.smsReady ? <div className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_auto] sm:items-end">
      <KeyTextField id="my-phone-number" label="Mobilnummer" value={number} onChange={setNumber} placeholder="070-123 45 67" inputMode="tel" autoComplete="tel" maxLength={32} testId="my-phone-number" />
      <Button type="button" variant="outline" disabled={busy || !number.trim()} onClick={() => void start()} data-testid="my-phone-send-code">Skicka kod</Button>
    </div> : null}
    {phone.pending && phone.smsReady ? <div className="grid gap-3 sm:grid-cols-[minmax(0,10rem)_auto] sm:items-end">
      <KeyTextField id="my-phone-code" label="Koden i SMS:et" value={code} onChange={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} testId="my-phone-code"
        hint="Sex siffror. Koden gäller i 10 minuter." />
      <Button type="button" disabled={busy || code.length !== 6} onClick={() => void verify()} data-testid="my-phone-verify">Verifiera</Button>
    </div> : null}
    {phone.verified ? <div className="flex flex-wrap gap-2">
      {!editing && phone.smsReady ? <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)} data-testid="my-phone-change">Byt nummer</Button> : null}
      {editing ? <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setEditing(false); setNumber(""); setCode(""); }}>Avbryt</Button> : null}
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void remove()} data-testid="my-phone-remove">Ta bort numret</Button>
    </div> : null}
  </div>;
}
