"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { Check, CircleAlert, Minus, RotateCcw, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { proposalRequest } from "@/features/ai/proposal-client";
import { chatPhotoFor, dropChatPhoto } from "@/features/ai/chat-photo-store";
import { intervalText, PLAN_UNIT_LABELS, PLAN_UNITS, type PlanUnit } from "@/lib/maintenance/plan-model";
import type { ActionLine } from "@/lib/tools/field-labels";
import { cn } from "@/lib/utils";

/**
 * Flerstegskortet (#69, beslut 2026-12-11): several linked changes as ONE card with ONE Godkänn – for example plats → maskin → del →
 * underhållsplan. Each step is shown in Workflow's own words, and where a step builds on an earlier one it says so. An interval
 * Workflow AI proposed from general knowledge is marked as its proposal and can be changed here before Godkänn. A photo is saved on
 * the machine only when the person leaves that choice on and approves. A step that fails stops the card: the card says which one,
 * and what the earlier steps made stays with its links. The same frame, buttons and words as the other proposal cards.
 */
type Step = { tool: string; title: string; lines?: ActionLine[]; aiInterval?: { every: number; unit: string; text: string; note: string } };
type StepResult = { status: "done" | "failed" | "skipped" | "undone"; url?: string; message?: string };
type CardPayload = { title?: string; steps?: Step[]; photo?: { step: number } };
type CardOutcome = { always?: boolean; steps?: StepResult[]; failedAt?: number | null; message?: string; photo?: { step: number; wanted: boolean; partId: string | null; saved?: boolean } };
export type CardProposal = { id: string; kind: string; status: string; payload: unknown; result?: unknown };

/** Under a change that was carried out during a run because the person has chosen Tillåt alltid (agenten steg 3, 2026-12-13). */
export const ALWAYS_DONE_TEXT = "Gjordes direkt, eftersom du har valt Tillåt alltid.";

const lineText = (line: ActionLine) => `${line.label}: ${line.from !== undefined ? `${line.from} → ` : ""}${line.to}`.slice(0, 200);

/** Saves the photo on the machine through the ordinary route for a part's pictures, in the person's own session. */
async function savePhoto(partId: string, file: File): Promise<string> {
  const form = new FormData();
  form.set("partId", partId);
  form.set("file", file);
  const response = await fetch("/api/maintenance/images", { method: "POST", body: form });
  const answer = await response.json().catch(() => ({})) as { id?: string; error?: string };
  if (!response.ok || !answer.id) throw new Error(answer.error || "Bilden kunde inte sparas.");
  return answer.id;
}

export function ChatCard({ proposal, onNavigate, onDecided }: { proposal: CardProposal; onNavigate?: () => void; /** Told after Godkänn, Avvisa or Ångra. */ onDecided?: () => void }) {
  const id = useId();
  const payload = (proposal.payload ?? {}) as CardPayload;
  const steps = payload.steps ?? [];
  const [state, setState] = useState({ status: proposal.status, result: (proposal.result ?? {}) as CardOutcome });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // The person's own change of an interval the AI proposed, by step number; nothing is sent for a step left as it was.
  const [intervals, setIntervals] = useState<Record<string, { every: string; unit: PlanUnit }>>({});
  const photo = payload.photo ?? null;
  const [file] = useState(() => (photo ? chatPhotoFor(proposal.id) : null));
  const [withPhoto, setWithPhoto] = useState(true);
  const pending = state.status === "PENDING";
  const applied = state.status === "APPLIED";
  const outcome = state.result;
  const stopped = typeof outcome.failedAt === "number";
  // Tillåt alltid (agenten steg 3, 2026-12-13): the steps were carried out during a run without Godkänn; Ångra is still here.
  const always = outcome.always === true && (applied || state.status === "UNDONE");

  const edited = () => Object.fromEntries(Object.entries(intervals).flatMap(([step, value]) => {
    const every = Number(value.every);
    const from = steps[Number(step) - 1]?.aiInterval;
    return Number.isInteger(every) && every >= 1 && from && (every !== from.every || value.unit !== from.unit) ? [[step, { every, unit: value.unit }]] : [];
  }));
  const invalid = Object.values(intervals).some((value) => !Number.isInteger(Number(value.every)) || Number(value.every) < 1);

  const run = async (action: "apply" | "dismiss" | "undo") => {
    setBusy(true); setMessage("");
    try {
      const changes = edited();
      const answer = await proposalRequest<unknown>(action === "apply"
        ? { action, id: proposal.id, card: { ...(Object.keys(changes).length ? { intervals: changes } : {}), ...(photo ? { photo: Boolean(file) && withPhoto } : {}) } }
        : { action, id: proposal.id });
      let next = answer.proposal as unknown as { status: string; result?: CardOutcome } | null;
      let said = action === "undo" ? "Ångrat." : "";
      // The photo goes on the machine only now, after Godkänn, and only when the person left the choice on.
      const wanted = action === "apply" ? next?.result?.photo : null;
      if (wanted?.wanted && wanted.partId && file) {
        try {
          const imageId = await savePhoto(wanted.partId, file);
          const noted = await proposalRequest<unknown>({ action: "photo", id: proposal.id, imageId }).catch(() => null);
          if (noted?.proposal) next = noted.proposal as unknown as { status: string; result?: CardOutcome };
          else if (next?.result?.photo) next = { ...next, result: { ...next.result, photo: { ...next.result.photo, saved: true } } };
        } catch (issue) {
          said = `Bilden sparades inte: ${issue instanceof Error ? issue.message : "det gick inte just nu."} Lägg till den på maskinen under Underhåll.`;
        }
      }
      if (action !== "undo") dropChatPhoto(proposal.id);
      setState({ status: next?.status ?? state.status, result: next?.result ?? state.result });
      setMessage(said);
      onDecided?.();
    } catch (issue) {
      setMessage(issue instanceof Error ? issue.message : "Det gick inte just nu.");
    } finally { setBusy(false); }
  };

  const photoTarget = photo ? String(steps[photo.step - 1]?.lines?.[0]?.to ?? "maskinen") : "";
  return <div className={cn("rounded-xl border bg-background p-3 text-sm", !pending && !applied && "opacity-70")} data-testid="chat-proposal" data-kind="CARD">
    <p className="flex items-center gap-1.5 text-xs font-semibold text-primary"><Sparkles className="size-4" />{always ? "Utfört" : "Förslag"}: {payload.title || "Flera steg"}</p>
    {always ? <p className="mt-1 text-xs text-muted-foreground" data-testid="chat-proposal-always">{ALWAYS_DONE_TEXT}</p> : null}
    <ol className="mt-2 space-y-2" data-testid="chat-card-steps">
      {steps.map((step, index) => {
        const done = outcome.steps?.[index];
        const number = String(index + 1);
        const own = intervals[number];
        const ai = step.aiInterval;
        return <li key={index} className="rounded-lg border bg-muted/30 p-2" data-testid="chat-card-step" data-status={done?.status ?? "pending"}>
          <p className="flex items-start gap-1.5 font-medium">
            {done?.status === "done" ? <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /> : done?.status === "failed" ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden /> : done ? <Minus className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
            <span>{number}. {step.title}</span>
          </p>
          <ul className="mt-1 space-y-0.5 break-words text-sm leading-5 text-muted-foreground">{(step.lines ?? []).map((line, at) => <li key={at}>{lineText(line)}</li>)}</ul>
          {ai ? <div className="mt-1.5 rounded-md border border-dashed p-2" data-testid="chat-card-ai-interval">
            <p className="text-xs font-medium">{ai.note}</p>
            {pending ? <div className="mt-1.5 flex flex-wrap items-end gap-2">
              <div className="grid gap-1">
                <Label htmlFor={`${id}-every-${number}`} className="text-xs">Intervall</Label>
                <Input id={`${id}-every-${number}`} type="number" inputMode="numeric" min={1} className="w-24" value={own?.every ?? String(ai.every)} disabled={busy}
                  onChange={(event) => setIntervals((current) => ({ ...current, [number]: { every: event.target.value, unit: current[number]?.unit ?? (ai.unit as PlanUnit) } }))} data-testid="chat-card-every" />
              </div>
              <div className="grid gap-1">
                <Label htmlFor={`${id}-unit-${number}`} className="text-xs">Enhet</Label>
                <select id={`${id}-unit-${number}`} className="form-select w-auto" value={own?.unit ?? ai.unit} disabled={busy}
                  onChange={(event) => setIntervals((current) => ({ ...current, [number]: { every: current[number]?.every ?? String(ai.every), unit: event.target.value as PlanUnit } }))} data-testid="chat-card-unit">
                  {PLAN_UNITS.map((unit) => <option key={unit} value={unit}>{PLAN_UNIT_LABELS[unit]}</option>)}
                </select>
              </div>
              {own && Number.isInteger(Number(own.every)) && Number(own.every) >= 1 ? <p className="pb-2 text-xs text-muted-foreground">{intervalText(own.unit, Number(own.every))}</p> : null}
            </div> : null}
          </div> : null}
          {done?.status === "failed" ? <p className="mt-1 text-xs font-medium text-destructive" data-testid="chat-card-failed">Gick inte: {done.message}</p> : null}
          {done?.status === "skipped" ? <p className="mt-1 text-xs text-muted-foreground">Inte gjort.</p> : null}
          {done?.status === "undone" ? <p className="mt-1 text-xs text-muted-foreground">Ångrat.</p> : null}
          {done?.status === "done" && done.url && applied ? <p className="mt-1"><Link href={done.url} onClick={onNavigate} className="text-xs font-medium text-primary underline-offset-2 hover:underline" data-testid="chat-card-step-open">Öppna</Link></p> : null}
        </li>;
      })}
    </ol>
    {photo && pending ? (file
      ? <CheckboxRow textSize="xs" className="mt-2" checked={withPhoto} disabled={busy} onCheckedChange={(value) => setWithPhoto(value === true)} label={`Spara bilden på ${photoTarget}`} description="Bilden sparas först när du godkänner. Utan krysset sparas den inte alls." data-testid="chat-card-photo" />
      : <p className="mt-2 text-xs text-muted-foreground" data-testid="chat-card-photo-gone">Bilden finns inte kvar i chatten och sparas inte. Lägg till den på maskinen under Underhåll om du vill ha den där.</p>) : null}
    {applied && outcome.photo?.saved ? <p className="mt-2 text-xs text-muted-foreground" data-testid="chat-card-photo-saved">Bilden är sparad på maskinen.</p> : null}
    {pending ? <p className="mt-2 text-xs text-muted-foreground">Inget sparas förrän du klickar på Godkänn. Stegen görs då i tur och ordning.</p> : null}
    {applied && outcome.message ? <p className={cn("mt-2 text-sm", stopped && "font-medium text-destructive")} role="status" data-testid="chat-card-result">{outcome.message}</p> : null}
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {pending ? <>
        <Button type="button" size="sm" disabled={busy || invalid} onClick={() => void run("apply")} data-testid="chat-proposal-apply"><Check className={busy ? "animate-pulse" : undefined} />Godkänn</Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void run("dismiss")} data-testid="chat-proposal-dismiss"><X />Avvisa</Button>
      </> : applied
        ? <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void run("undo")} data-testid="chat-proposal-undo"><RotateCcw className={busy ? "animate-pulse" : undefined} />Ångra</Button>
        : <span className="text-xs text-muted-foreground">{state.status === "UNDONE" ? "Ångrat" : state.status === "REJECTED" ? "Avvisat" : "Inte längre aktuellt"}</span>}
      {message ? <span role="status" className="text-xs">{message}</span> : null}
    </div>
  </div>;
}
