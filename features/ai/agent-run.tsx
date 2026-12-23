"use client";

import { Check, CircleHelp, Minus, Play, Sparkles, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AnswerBody, CHAT_ANSWER, ChatChip, ThinkingBubble } from "@/features/ai/chat-parts";
import type { RunBusy } from "@/features/ai/use-agent-run";
import { StatusPill } from "@/features/integrations/status-pill";
import { FoldRow } from "@/features/kfid/ui";
import { PLAN_STEP_WORDS, runControls, runCreditText, runPhase, runStatusMark, runToolRows, type FollowedRun } from "@/lib/agent-runs/panel";
import { cn } from "@/lib/utils";

/**
 * A run in the chat (HINTEGO ai som agent, steg 1 och 2, 2026-12-13; docs/agent-design.md avsnitt 4). Built from what Workflow
 * already has: the frame and the heading of the chat's proposal cards (features/ai/chat-proposals.tsx, chat-card.tsx), the status
 * mark and the foldable row of the missions' run history (StatusPill, FoldRow – features/agents/agents-page.tsx), and the chat's own
 * parts for the answer, the thinking lines and the chips (features/ai/chat-parts.tsx).
 *
 * AgentRunCard stands on the message that started the run: the plan with a mark per step, the credit ceiling and what is used, and
 * one row per tool that has been run. AgentRunTail stands last in the thread, where the next thing happens: the answer while it is
 * written, the run's question with its choices, the buttons of the run's state and, when it is over, how it ended. The run's own
 * answers are ordinary messages in the thread, with their proposals and cards as always.
 */
const FRAME = "rounded-xl border bg-background p-3 text-sm";
const HEADING = "flex min-w-0 items-center gap-1.5 text-xs font-semibold text-primary";

function PlanMark({ status }: { status: keyof typeof PLAN_STEP_WORDS }) {
  if (status === "done") return <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />;
  if (status === "skipped") return <Minus className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />;
  // The step in progress: a filled dot that breathes (never a spinner in the chat); still under reduced motion.
  return <span aria-hidden className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
    <span className={cn("rounded-full", status === "doing" ? "size-2.5 bg-primary motion-safe:animate-pulse" : "size-2.5 border border-muted-foreground/60")} />
  </span>;
}

export function AgentRunCard({ run }: { run: FollowedRun }) {
  const mark = runStatusMark(run);
  const rows = runToolRows(run.events);
  const credits = runCreditText(run);
  return <section aria-label="Arbete i bakgrunden" className={FRAME} data-testid="agent-run" data-status={run.status}>
    <div className="flex items-center justify-between gap-2">
      <p className={HEADING}><Sparkles className="size-4 shrink-0" aria-hidden /><span className="truncate">Arbete i bakgrunden</span></p>
      <span role="status" className="flex shrink-0" data-testid="agent-run-status"><StatusPill tone={mark.tone}>{mark.label}</StatusPill></span>
    </div>
    {run.plan ? <ol className="mt-2 space-y-1.5" aria-label="Plan" data-testid="agent-run-plan">
      {run.plan.map((step) => <li key={step.id} className="flex items-start gap-2 leading-5" aria-current={step.status === "doing" ? "step" : undefined} data-status={step.status} data-testid="agent-run-plan-step">
        <PlanMark status={step.status} />
        <span className={cn("min-w-0 break-words", step.status === "doing" && "font-medium", step.status === "pending" && "text-muted-foreground", step.status === "skipped" && "text-muted-foreground line-through")}>
          {step.title}<span className="sr-only"> – {PLAN_STEP_WORDS[step.status]}</span>
        </span>
      </li>)}
    </ol> : null}
    {credits ? <p className="mt-2 text-xs text-muted-foreground" data-testid="agent-run-credits">{credits}</p> : null}
    {rows.length ? <FoldRow className="mt-1" testId="agent-run-steps" summary={<span className="flex min-w-0 items-baseline gap-2 text-xs">
      <span className="shrink-0 font-medium">Gjort hittills ({rows.length})</span>
      <span className="min-w-0 truncate text-muted-foreground" data-testid="agent-run-latest">{rows[rows.length - 1]!.text}{rows[rows.length - 1]!.note ? ` – ${rows[rows.length - 1]!.note}` : ""}</span>
    </span>}>
      <ol className="space-y-1 text-xs leading-5 text-muted-foreground" aria-live="off">
        {rows.map((row) => <li key={row.seq} className="break-words" data-testid="agent-run-step">{row.text}{row.note ? <span data-testid="agent-run-step-note"> – {row.note}</span> : null}{row.ok ? null : <span className="text-destructive"> – gick inte</span>}</li>)}
      </ol>
    </FoldRow> : null}
  </section>;
}

export function AgentRunTail({ run, busy, problem, onStop, onContinue, onEnd, onApproveAll, onAnswer }: {
  run: FollowedRun; busy: RunBusy; problem: string;
  onStop: () => void; onContinue: () => void; onEnd: () => void; onApproveAll: () => void; onAnswer: (text: string) => void;
}) {
  const controls = runControls(run);
  const phase = runPhase(run.status);
  const mark = runStatusMark(run);
  // What runs right now before what was done last: a slow tool is seen while it works, not only when it is over.
  const latest = run.doing ?? runToolRows(run.events).at(-1)?.text;
  const waits = run.waitingFor?.kind;
  return <div className="space-y-2" data-testid="agent-run-tail" data-phase={phase}>
    {phase === "working" ? (run.draftText
      // The answer while it is written: the same look as an answer that streams, replaced by the saved message when it is done.
      ? <div className={CHAT_ANSWER} aria-live="off" data-testid="agent-run-draft"><AnswerBody text={run.draftText} /><p className="mt-1.5 text-xs leading-4 text-muted-foreground">Skriver…</p></div>
      : <ThinkingBubble label={run.status === "queued" ? "Väntar på tur" : latest} />) : null}
    {controls.question ? <div className={FRAME} data-testid="agent-run-question">
      <p className={HEADING}><CircleHelp className="size-4 shrink-0" aria-hidden />Fråga</p>
      <p className="mt-1.5 break-words font-medium leading-5">{controls.question.text}</p>
      {controls.question.options.length ? <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Svarsalternativ">
        {controls.question.options.map((option) => <ChatChip key={option} disabled={busy !== null} onClick={() => onAnswer(option)}
          className="h-auto max-w-full whitespace-normal break-words py-1.5 text-left touch:min-h-11" data-testid="agent-run-option">{option}</ChatChip>)}
      </div> : null}
      <p className="mt-2 text-xs text-muted-foreground">{controls.question.options.length ? "Välj ett svar, eller skriv ditt eget i fältet nedanför." : "Skriv ditt svar i fältet nedanför."}</p>
    </div> : null}
    {waits === "approval" ? <p className="text-xs leading-5 text-muted-foreground" data-testid="agent-run-waits">När du har godkänt eller avvisat förslagen fortsätter arbetet. Klicka på Fortsätt om det ska gå vidare utan de förslag du inte har avgjort.</p> : null}
    {waits === "credits" ? <p className="text-xs leading-5 text-muted-foreground" data-testid="agent-run-waits">{run.message || "Arbetet har nått sitt tak för krediter. Välj Fortsätt för att ge det mer, eller Avsluta."}</p> : null}
    {controls.stop || controls.stopping || controls.goOn || controls.approveAll || controls.end ? <div className="flex flex-wrap items-center gap-2" data-testid="agent-run-controls">
      {controls.stop || controls.stopping ? <Button type="button" size="sm" variant="outline" disabled={controls.stopping || busy !== null} onClick={onStop} data-testid="agent-run-stop"><Square />{controls.stopping || busy === "stop" ? "Stoppar…" : "Stoppa"}</Button> : null}
      {controls.approveAll ? <Button type="button" size="sm" disabled={busy !== null} onClick={onApproveAll} data-testid="agent-run-approve-all"><Check className={busy === "approve-all" ? "animate-pulse" : undefined} />Godkänn alla ({controls.approveAll})</Button> : null}
      {controls.goOn ? <Button type="button" size="sm" variant={controls.approveAll ? "outline" : "default"} disabled={busy !== null} onClick={onContinue} data-testid="agent-run-continue"><Play />Fortsätt</Button> : null}
      {controls.end ? <Button type="button" size="sm" variant="ghost" disabled={busy !== null} onClick={onEnd} data-testid="agent-run-end-button">Avsluta</Button> : null}
    </div> : null}
    {phase === "ended" ? <p role="status" className="flex flex-wrap items-center gap-2 text-xs leading-5 text-muted-foreground" data-testid="agent-run-end">
      <StatusPill tone={mark.tone}>{mark.label}</StatusPill>
      {run.message ? <span className="min-w-0 break-words">{run.message}</span> : null}
    </p> : null}
    {problem ? <p role="alert" className="text-xs leading-5 text-destructive" data-testid="agent-run-problem">{problem}</p> : null}
  </div>;
}
