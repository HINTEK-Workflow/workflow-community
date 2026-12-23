"use client";

import { useCallback, useState } from "react";
import { Calculator } from "lucide-react";
import { Panel, SwitchRow } from "@/features/kfid/ui";
import { api } from "@/features/kfid/api";
import { useLoadEffect } from "@/lib/use-load-effect";
import { forgetCalculatorVisibility } from "./calculator-visibility";

/**
 * Installation → Drift och säkerhet → Kalkylatorer (2026-12-18): "Dölj alla andra kalkylatorer till dessa
 * verkligen är verifierade, lägg en visning av på under superadmin". Off: every company sees only Effekt och ström. Saved at once,
 * so a switch (Spara-regeln).
 */
export function CalculatorProductSettings({ notify }: { notify: (message: string, error?: boolean) => void }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setOn((await api<{ all: boolean }>("/api/superadmin/calculators", { cache: "no-store" })).all); } catch (error) { notify((error as Error).message, true); }
  }, [notify]);
  useLoadEffect(load);
  const save = async (next: boolean) => {
    setBusy(true);
    try {
      await api("/api/superadmin/calculators", { method: "POST", body: JSON.stringify({ all: next }) });
      setOn(next);
      forgetCalculatorVisibility();
      notify(next ? "Alla kalkylatorer visas." : "Bara de verifierade kalkylatorerna visas.");
    } catch (error) { notify((error as Error).message, true); }
    finally { setBusy(false); }
  };
  return <Panel icon={Calculator} title="Kalkylatorer" description="Vilka kalkylatorer företagen ser under Kalkylator." collapsible defaultCollapsed>
    {on === null ? <p className="text-sm text-muted-foreground" role="status">Hämtar…</p>
      : <SwitchRow id="calculator-product-all" title="Visa alla kalkylatorer" checked={on} disabled={busy} onCheckedChange={(next) => void save(next)}
        text="När det är av visas bara Effekt och ström, som är verifierad. Slå på när de övriga kalkylatorerna är verifierade." testId="calculator-product-all" />}
  </Panel>;
}
