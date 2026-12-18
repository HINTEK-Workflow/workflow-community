"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClipboardList, Play, Repeat } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogActions, Modal, Panel } from "@/features/kfid/ui";
import { api } from "@/features/kfid/api";
import { useNativeTopBar } from "@/components/native";
import { PageHeader } from "@/components/page-shell";
import { cn } from "@/lib/utils";
import { ruleDayText } from "@/lib/workflow/form-schedule";
import { ROUND_SCAN_NONE, ROUND_SCAN_PAUSED, ROUND_SCAN_USAGE_CLOSED, roundScanOutcome, scanStartQuestion, type ScanRound } from "@/lib/workflow/place-scan";
import { indicatorText } from "./indicator-tone";
import { useNativeMode } from "./use-detail-level";

type RoundScanData = { today: string; round: ScanRound; where: string; ruleText: string;
  /** Vid användning (2026-12-07): the control's state and validity in words. */ usage?: { status: { label: string }; text: string } | null };
const ROUNDS_HREF = "/?view=rounds";

/**
 * A round's own QR label (`/r/<id>`, 2026-12-03: "ta fram mobilen, scanna QR-koden och komma till rätt rond direkt"):
 * the round as the scan reads it (GET /api/form-schedules?scan=), with the place scan's rules for that one round
 * (lib/workflow/place-scan.ts roundScanOutcome). An open protocol opens at once (several: a short choice); otherwise the one
 * question "<Rond> ska göras i dag. Starta ronden?" (or "Starta en extra rond?"), and Starta ronden starts it the same way as
 * Starta under Driftronder – the server makes the day's work order when none holds it, then the protocol opens. Avbryt leads
 * to Driftronder. A paused round, one whose form is missing, or one without any more occurrences says so. Nothing is made by
 * the scan itself. Cloud only (the workspace shows the Cloud notice in Local).
 */
export function RoundScanPage({ roundId }: { roundId: string }) {
  const router = useRouter();
  const native = useNativeMode();
  const [data, setData] = useState<RoundScanData | null>(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState("");
  const opened = useRef(false);
  useNativeTopBar(native ? { title: data?.round.title || "Skannad rond", back: { label: "Driftronder" } } : null);
  useEffect(() => {
    let active = true;
    api<RoundScanData>(`/api/form-schedules?scan=${encodeURIComponent(roundId)}`)
      .then((result) => { if (active) setData(result); })
      .catch((issue) => { if (active) setError((issue as Error).message); });
    return () => { active = false; };
  }, [roundId]);
  const outcome = useMemo(() => data ? roundScanOutcome(data.round, data.today) : null, [data]);
  // One open protocol opens at once, in place of this page (Bakåt then leads to where the person was before the scan).
  useEffect(() => {
    if (outcome?.kind !== "open" || opened.current) return;
    opened.current = true;
    router.replace(outcome.job.href);
  }, [outcome, router]);
  const start = async (date: string) => {
    if (!data || starting) return;
    setStarting(true); setStartError("");
    try {
      const { href } = await api<{ href: string }>("/api/form-schedules", { method: "POST", body: JSON.stringify({ action: "start_round", scheduleId: data.round.id, occurrence: date }) });
      router.replace(href);
    } catch (issue) { setStartError((issue as Error).message); setStarting(false); }
  };
  const cancel = () => router.replace(ROUNDS_HREF);
  const header = native ? null : <PageHeader title={data?.round.title || "Skannad rond"} description={data ? [data.where && `Var: ${data.where}`, data.ruleText].filter(Boolean).join(" · ") : "Hämtar ronden…"} />;
  if (error) return <>{header}<Panel title="Ronden kunde inte öppnas" icon={Repeat}><p role="alert" className="text-sm text-destructive" data-testid="round-scan-error">{error}</p></Panel></>;
  if (!data || !outcome || outcome.kind === "open") return <>{header}<Panel title="Skannad rond" icon={Repeat}><p role="status" className="text-sm text-muted-foreground" data-testid="round-scan-loading">{outcome?.kind === "open" ? "Öppnar rondens protokoll…" : "Läser ronden…"}</p></Panel></>;
  const where = data.where ? <p className="text-sm text-muted-foreground" data-testid="round-scan-where">Var: {data.where}</p> : null;
  const toRounds = <Button asChild variant="outline"><Link href={ROUNDS_HREF} data-testid="round-scan-to-rounds"><Repeat />Driftronder</Link></Button>;
  // Vid användning (2026-12-07): the control's validity and latest check stand on the page, so the person sees what holds now.
  const validity = data.usage ? <p className="mt-1 text-sm" data-testid="round-scan-usage">{data.usage.text}</p> : null;
  const usageStart = outcome.kind === "choose" ? outcome.start : undefined;
  return <div className="space-y-6" data-testid="round-scan">
    {header}
    {outcome.kind === "choose" ? <Panel title={usageStart || data.usage ? "Fortsätt eller gör en ny kontroll" : "Vilket protokoll öppnar du?"} icon={ClipboardList} description={data.usage ? "En kontroll är påbörjad i dag. Fortsätt den, eller gör en egen." : "Ronden har flera protokoll som inte är färdigställda."}>
      {validity}
      <ul className="mt-2 grid gap-2" data-testid="round-scan-jobs">{outcome.jobs.map((job) => <li key={job.taskId}>
        <Button asChild variant="outline" className="h-auto min-h-11 w-full justify-start whitespace-normal py-2 text-left">
          <Link href={job.href} data-testid="round-scan-job"><ClipboardList /><span className="min-w-0"><span className="block font-medium">{job.title}</span><span className="block text-xs text-muted-foreground">{ruleDayText(job.date)}</span></span></Link>
        </Button>
      </li>)}</ul>
      {usageStart ? <div className="mt-3"><Button type="button" disabled={starting} onClick={() => void start(usageStart.date)} data-testid="round-scan-new-check"><Play />{starting ? "Startar…" : "Ny kontroll"}</Button></div> : null}
      {startError ? <p role="alert" className="mt-2 text-sm text-destructive" data-testid="round-scan-start-error">{startError}</p> : null}
    </Panel>
    : outcome.kind === "start" ? <Panel title={data.round.title} icon={Repeat}>
      {where}
      {validity ?? <p role="status" className="mt-1 text-sm text-muted-foreground">Ingen rond är påbörjad.</p>}
      <Modal open onOpenChange={(open) => { if (!open) cancel(); }} title={outcome.starts[0]!.usage ? "Starta kontrollen?" : outcome.starts[0]!.today ? "Starta ronden?" : "Starta en extra rond?"} size="compact" className="max-w-lg">
        <div className="space-y-4" data-testid="round-scan-start">
          <p className="text-sm" data-testid="round-scan-start-question">{scanStartQuestion(outcome.starts[0]!)}</p>
          {outcome.starts[0]!.today ? null : <p className="text-sm text-muted-foreground">{data.round.title}</p>}
          {startError ? <p role="alert" className="text-sm text-destructive" data-testid="round-scan-start-error">{startError}</p> : null}
          <DialogActions cancel={{ onClick: cancel }} primary={{ label: outcome.starts[0]!.usage ? "Starta kontrollen" : "Starta ronden", icon: <Play />, busy: starting, busyLabel: "Startar…", onClick: () => void start(outcome.starts[0]!.date), testId: "round-scan-start-go" }} />
        </div>
      </Modal>
    </Panel>
    : <Panel title={data.round.title} icon={Repeat} actions={toRounds}>
      {where}
      {validity}
      <p role={outcome.kind === "none" ? "status" : "alert"} className={cn("mt-1 text-sm", outcome.kind === "none" ? "text-muted-foreground" : cn("font-medium", indicatorText("warning")))} data-testid={`round-scan-${outcome.kind}`}>
        {outcome.kind === "paused" ? ROUND_SCAN_PAUSED : outcome.kind === "blocked" ? (outcome.notice === ROUND_SCAN_USAGE_CLOSED ? outcome.notice : `${outcome.notice}. Publicera eller byt formuläret under Intervall › Driftronder.`) : ROUND_SCAN_NONE}
      </p>
    </Panel>}
  </div>;
}
