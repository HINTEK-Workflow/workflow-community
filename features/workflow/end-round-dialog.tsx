"use client";

import { useState } from "react";
import { Square } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { DialogActions, Modal } from "@/features/kfid/ui";
import { roundEndQuestion } from "@/lib/workflow/round-work-orders";

/**
 * Avsluta driftronden (2026-12-03, the chosen options): on a round's work order whose period is still running, Färdigställ
 * is "Avsluta driftronden" and asks "Ronden gäller till och med [datum]. Vill du avsluta den i dag?". The question also holds the
 * work order's signing – Namn på den som signerar and Jag intygar att dokumentationen är granskad – since "Signering och avslut" is
 * hidden while the round runs (each occurrence is signed in its own protocol). Ja ends the period today, signs and färdigställer
 * the work order and stops the round (the server does it in one save); Nej changes nothing. A refusal is shown in the dialog.
 */
export function EndRoundDialog({ open, onOpenChange, to, signerName, onEnd }: {
  open: boolean; onOpenChange: (open: boolean) => void;
  /** The period's last day (the work order's Klart senast). */
  to: string;
  /** The person's own name, filled in from the start as on the signing panel. */
  signerName: string;
  /** Ends the round with this signer: true when done, otherwise the reason. */
  onEnd: (signer: string) => Promise<true | string>;
}) {
  const [name, setName] = useState(signerName);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // Each opening starts afresh (React's "adjust state when a value changes").
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) { setName(signerName); setConfirmed(false); setProblem(""); setBusy(false); }
  }
  const missing = !name.trim() ? "Skriv namnet på den som signerar." : !confirmed ? "Kryssa i att dokumentationen är granskad." : "";
  const end = async () => {
    if (missing || busy) return;
    setBusy(true); setProblem("");
    const result = await onEnd(name.trim());
    setBusy(false);
    if (result === true) onOpenChange(false); else setProblem(result);
  };
  return <Modal open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }} title="Avsluta driftronden?" size="compact" className="max-w-lg">
    <div className="space-y-4" data-testid="end-round-dialog">
      <p className="text-sm" data-testid="end-round-question">{roundEndQuestion(to)}</p>
      <p className="text-sm text-muted-foreground">Arbetsordern signeras och färdigställs, och ronden stoppas. Varje rondtillfälle är redan signerat i sitt eget protokoll.</p>
      <label className="block space-y-2 text-xs font-medium text-muted-foreground">Namn på den som signerar
        <Input id="end-round-signer" value={name} maxLength={160} onChange={(event) => setName(event.target.value)} data-testid="end-round-signer" />
      </label>
      <label className="flex items-center gap-2.5 text-sm"><Checkbox id="end-round-confirmed" checked={confirmed} onCheckedChange={(value) => setConfirmed(value === true)} data-testid="end-round-confirmed" />Jag intygar att dokumentationen är granskad</label>
      {problem ? <p role="alert" className="text-sm text-destructive" data-testid="end-round-problem">{problem}</p> : null}
      <DialogActions cancel={{ label: "Nej", onClick: () => onOpenChange(false) }}
        primary={{ label: "Ja, avsluta", icon: <Square />, busy, busyLabel: "Avslutar…", disabledReason: missing || null, onClick: () => void end(), testId: "end-round-confirm" }} />
    </div>
  </Modal>;
}
