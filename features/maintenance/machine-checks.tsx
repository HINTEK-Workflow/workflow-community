"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleDashed, ClipboardCheck, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/features/kfid/api";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { useLoadEffect } from "@/lib/use-load-effect";
import { announce } from "@/lib/workflow/toast";

type Check = {
  id: string; title: string; ruleText: string; active: boolean; templateMissing: boolean;
  status: { label: string; tone: "success" | "warning" | "danger" | "neutral" }; text: string;
  action: { href: string; label: string; kind: "continue" | "start" | "create"; date: string } | null; newCheck: string | null;
};

/**
 * Kontroller vid användning on the machine's card (release B, 2026-12-07: a usage-driven check, e.g. the daily check of a
 * truck, "kan startas från utrustningen"): the controls whose work order stands at the machine today, each with what holds now
 * (godkänd i dag, underkänd, no check today) and Starta kontroll – the same start as under Driftronder and on the round's QR label
 * (GET/POST /api/form-schedules). Nothing shows when the machine has none; nothing is made until the person presses Starta.
 */
export function MachineChecks({ partId }: { partId: string }) {
  const router = useRouter();
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [starting, setStarting] = useState(false);
  const load = useCallback(async () => {
    try { setChecks((await api<{ checks: Check[] }>(`/api/form-schedules?machine=${encodeURIComponent(partId)}`)).checks); } catch { setChecks([]); }
  }, [partId]);
  useLoadEffect(load);
  // Without a work order holding today, Starta makes it (as Starta rond does), then the protocol opens.
  const start = async (check: Check) => {
    if (starting || !check.action) return;
    setStarting(true);
    try { const { href } = await api<{ href: string }>("/api/form-schedules", { method: "POST", body: JSON.stringify({ action: "start_round", scheduleId: check.id, occurrence: check.action.date }) }); router.push(href); }
    catch (cause) { announce((cause as Error).message, true); setStarting(false); }
  };
  if (!checks?.length) return null;
  return <section className="space-y-2 rounded-lg border p-3" aria-label="Kontroller vid användning" data-testid="machine-checks">
    <h3 className="flex items-center gap-1.5 text-sm font-semibold"><ClipboardCheck className="size-4 text-muted-foreground" aria-hidden="true" />Kontroller vid användning</h3>
    <ul className="divide-y">{checks.map((check) => <li key={check.id} className="flex flex-wrap items-start gap-2 py-2" data-testid="machine-check">
      <span className="min-w-0 flex-1 basis-56">
        <span className="flex flex-wrap items-center gap-2 text-sm font-medium">{check.title}<Badge variant="outline" className={indicatorBadge(check.status.tone)} data-testid="machine-check-status">{check.status.label}</Badge></span>
        <span className="block text-xs text-muted-foreground">{check.ruleText}</span>
        {check.text ? <span className="mt-0.5 block text-xs" data-testid="machine-check-validity">{check.text}</span> : null}
      </span>
      <span className="flex flex-wrap items-center gap-1.5">
        {check.action?.kind === "create" ? <Button type="button" size="sm" disabled={starting} onClick={() => void start(check)} data-testid="machine-check-start"><Play />Starta kontroll</Button>
          : check.action ? <Button asChild size="sm"><Link href={check.action.href} data-testid="machine-check-start">{check.action.kind === "continue" ? <CircleDashed /> : <Play />}{check.action.label}</Link></Button> : null}
        {check.newCheck ? <Button asChild size="sm" variant="outline"><Link href={check.newCheck} data-testid="machine-check-new"><Play />Ny kontroll</Link></Button> : null}
      </span>
    </li>)}</ul>
  </section>;
}
