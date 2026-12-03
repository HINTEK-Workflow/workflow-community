"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { api } from "@/features/kfid/api";
import { SwitchRow } from "@/features/kfid/ui";
import { useLoadEffect } from "@/lib/use-load-effect";
import { announce } from "@/lib/workflow/toast";
import { riskQuestionsHref, type RiskQuestionsView } from "@/lib/workflow/risk-questions";

/**
 * Riskbedömning före arbetet in the form editor (2026-11-30): the company's own choice for the form, like Krävd nivå – set at
 * once, not part of the form's version, and only by the company's admin (the server checks it again). Ingen riskbedömning takes the
 * step away from the form's protocols; otherwise the link leads to the form's own risk questions under Inställningar.
 */
export function RiskStepFormSetting({ family }: { family: string | null }) {
  const [view, setView] = useState<RiskQuestionsView | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (!family) return;
    try { setView(await api<RiskQuestionsView>("/api/risk-questions", { cache: "no-store" })); setNote(""); }
    catch (cause) { setNote(cause instanceof Error ? cause.message : "Inställningen kunde inte läsas."); }
  }, [family]);
  useLoadEffect(load);
  if (!family) return <p className="text-xs text-muted-foreground" data-testid="form-risk-step-unsaved">Spara utkastet först, så kan ni välja riskbedömningen för formuläret.</p>;
  if (!view) return <p className="text-xs text-muted-foreground" data-testid="form-risk-step-note">{note || "Läser…"}</p>;
  const off = view.off.some((item) => item.family === family);
  const own = view.banks.find((bank) => bank.family === family);
  const change = async (next: boolean) => {
    setBusy(true);
    try {
      setView(await api<RiskQuestionsView>("/api/risk-questions", { method: "POST", body: JSON.stringify({ action: "risk_off", family, off: next }) }));
      announce(next ? "Formuläret har ingen riskbedömning." : "Formuläret har riskbedömning igen.");
    } catch (cause) { announce(cause instanceof Error ? cause.message : "Det gick inte att spara.", true); }
    finally { setBusy(false); }
  };
  return <div className="grid gap-2" data-testid="form-risk-step">
    {/* Saved at once for the whole company, so a switch (Spara-regeln, 2026-12-02: the documented variant inside the form
        editor, whose draft is otherwise saved by itself – "Gäller direkt" says it is not part of the draft). */}
    <SwitchRow id="form-no-risk-step" testId="form-no-risk-step" title="Ingen riskbedömning" checked={off} disabled={busy || !view.canEdit} onCheckedChange={(on) => void change(on)}
      text={off ? "Protokollen har ingen riskbedömning före arbetet, och en arbetsorder med bara sådana protokoll har ingen heller. Gäller direkt för hela företaget."
        : "Protokollen följer arbetsorderns korta riskbedömning. Gäller direkt för hela företaget."} />
    {off ? null : <p className="text-xs text-muted-foreground" data-testid="form-risk-questions-link">{own ? `Formuläret har ${own.questions.length} egna riskfrågor: ` : "Formuläret använder företagets riskfrågor: "}
      <Link href={riskQuestionsHref(family)} className="text-primary underline underline-offset-4">{view.canEdit ? "Ändra riskfrågorna" : "Visa riskfrågorna"}</Link>.</p>}
  </div>;
}
