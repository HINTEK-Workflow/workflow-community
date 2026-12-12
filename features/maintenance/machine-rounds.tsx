"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { CircleDashed, Play, Repeat } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/features/kfid/api";
import { Empty, RowsSkeleton } from "@/features/kfid/ui";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { useLoadEffect } from "@/lib/use-load-effect";
import { roundScanHref } from "@/lib/workflow/navigation";
import type { MachineRound } from "@/lib/workflow/round-work-orders";
import type { MachineCheck } from "./machine-checks";
import { TabTop } from "./part-tab";

/** `rounds` null: not read yet, or the person may not read rounds (`denied`) – then the tab is not shown. */
export type MachineRoundsState = { checks: readonly MachineCheck[] | null; rounds: readonly MachineRound[] | null; denied: boolean };

/**
 * Maskinens ronder (beslut 2026-12-11, "allt om en maskin på ett ställe"): the driftronder with a work order standing at the
 * machine, read once when the machine is opened – in the same answer as its Kontroller vid användning (GET
 * /api/form-schedules?machine=), so the company and the rounds' own read rule and visibility are the server's, as under Driftronder.
 */
export function useMachineRounds(partId: string): MachineRoundsState {
  const [state, setState] = useState<MachineRoundsState>({ checks: null, rounds: null, denied: false });
  const load = useCallback(async () => {
    try {
      const answer = await api<{ checks: MachineCheck[]; rounds?: MachineRound[] | null }>(`/api/form-schedules?machine=${encodeURIComponent(partId)}`);
      setState({ checks: answer.checks, rounds: answer.rounds ?? null, denied: !answer.rounds });
    } catch { setState({ checks: [], rounds: null, denied: true }); }
  }, [partId]);
  useLoadEffect(load);
  return state;
}

const day = (value: string) => value.slice(0, 10);

/** The tab Ronder on a machine: each round with how often it goes, what holds now and the way to it. */
export function MachineRounds({ name, state }: { name: string; state: MachineRoundsState }) {
  const { rounds } = state;
  if (!rounds) return <RowsSkeleton rows={3} label="Hämtar ronderna…" />;
  if (!rounds.length) return <div data-testid="maintenance-rounds-empty"><Empty title="Inga ronder än" description={`Driftronder vars arbetsorder står på ${name} hamnar här. En rond läggs upp under Intervall.`} /></div>;
  return <div className="space-y-3" data-testid="maintenance-rounds">
    <TabTop help="Driftronderna vars arbetsorder står på maskinen. En rad öppnar ronden." />
    <ul className="-mx-4 divide-y border-y text-sm">{rounds.map((round) => {
      const status = !round.active ? { label: "Pausad", tone: "neutral" as const }
        : round.templateMissing ? { label: "Formuläret saknas", tone: "warning" as const }
        : round.current ? { label: `Att göra ${day(round.current)}`, tone: "warning" as const }
        : round.next ? { label: `Nästa ${day(round.next)}`, tone: "info" as const } : null;
      return <li key={round.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-2" data-testid="maintenance-round">
        <Repeat className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 basis-56">
          <Link href={roundScanHref(round.id)} className="font-medium underline-offset-2 hover:underline" data-testid="maintenance-round-open">{round.title}</Link>
          <span className="block text-xs text-muted-foreground">{round.usage ? "Vid användning" : round.ruleText}</span>
        </span>
        {status ? <Badge variant="outline" className={indicatorBadge(status.tone)} data-testid="maintenance-round-status">{status.label}</Badge> : null}
        {round.action && round.action.kind !== "create" ? <Button asChild size="sm" variant="outline"><Link href={round.action.href} data-testid="maintenance-round-start">{round.action.kind === "continue" ? <CircleDashed /> : <Play />}{round.action.label}</Link></Button> : null}
      </li>;
    })}</ul>
  </div>;
}
