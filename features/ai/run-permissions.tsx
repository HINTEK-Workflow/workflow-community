"use client";

import { useCallback, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Segmented } from "@/components/list-filter-bar";
import { FoldRow } from "@/features/kfid/ui";
import type { RunChoice, RunPermissionRow, RunPermissions } from "@/lib/agent-runs/permissions";
import { AI_NAME } from "@/lib/ai/assistant-name";
import { useLoadEffect } from "@/lib/use-load-effect";
import { announce, notice } from "@/lib/workflow/toast";

/**
 * Tillåt alltid, Fråga, Blockera (HINTEGO ai som agent, steg 3, 2026-12-13): the person's own choice per kind of change, the same
 * part in the chat's menu and under Inställningar → Arbetssätt. One row per kind with the shared segmented choice
 * (components/list-filter-bar.tsx); a kind that can never be Tillåt alltid has only Fråga and Blockera and says why. Each choice is
 * saved the moment it is made (Spara-regeln) through /api/ai/run-permissions, which only the person's own session may call; the
 * list of what may be Tillåt alltid is the server's (lib/agent-runs/permissions.ts) and comes with the answer.
 */
type View = { permissions: RunPermissions; rows: RunPermissionRow[]; labels: Record<RunChoice, string>; companyAllows: boolean; background: boolean };
const ORDER: readonly RunChoice[] = ["always", "ask", "block"];
const chosen = (view: View, row: RunPermissionRow): RunChoice => (row.type === "kind" ? view.permissions.kinds : view.permissions.tools)[row.key] ?? "ask";

export function RunPermissionsSettings({ testId = "run-permissions", version = "" }: { testId?: string;
  /** Changes when what the company allows has changed beside this part: the choices are read again, and stay drawn meanwhile. */
  version?: string }) {
  const [view, setView] = useState<View | null>(null);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/ai/run-permissions", { cache: "no-store" });
      const data = await response.json().catch(() => ({})) as View & { error?: string };
      if (!response.ok || !Array.isArray(data.rows)) throw new Error(data.error || "Valen kunde inte hämtas.");
      setView(data);
    } catch (cause) { setFailed(cause instanceof Error && cause.message ? cause.message : "Valen kunde inte hämtas."); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` is the reason to read again, not a value the reading uses.
  }, [version]);
  useLoadEffect(load);

  // One choice, saved at once; on an error the choice goes back and the error is said.
  async function choose(row: RunPermissionRow, choice: RunChoice) {
    if (!view || busy || chosen(view, row) === choice) return;
    const before = view;
    const part = row.type === "kind" ? "kinds" : "tools";
    setView({ ...view, permissions: { ...view.permissions, [part]: { ...view.permissions[part], [row.key]: choice } } });
    setBusy(true);
    try {
      const response = await fetch("/api/ai/run-permissions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: row.type, key: row.key, choice }) });
      const data = await response.json().catch(() => ({})) as View & { error?: string };
      if (!response.ok || !Array.isArray(data.rows)) throw new Error(data.error || "Valet kunde inte sparas.");
      setView(data);
      notice("Sparat");
    } catch (cause) {
      setView(before);
      announce(cause instanceof Error && cause.message ? cause.message : "Valet kunde inte sparas.", true);
    } finally { setBusy(false); }
  }

  if (!view) return failed
    ? <p className="text-sm text-destructive" role="alert" data-testid={`${testId}-error`}>{failed}</p>
    : <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><LoaderCircle className="size-4 animate-spin" /> Hämtar valen…</p>;

  const line = (row: RunPermissionRow) => {
    const options = ORDER.filter((choice) => choice !== "always" || row.always).map((choice) => ({ value: choice, label: view.labels[choice] }));
    return <li key={`${row.type}:${row.key}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5" data-testid={`${testId}-row`} data-key={row.key} data-choice={chosen(view, row)}>
      <div className="min-w-0 flex-1 basis-44">
        <p className="break-words text-sm font-medium leading-5">{row.label}</p>
        {row.reason ? <p className="text-xs leading-5 text-muted-foreground" data-testid={`${testId}-reason`}>{row.reason}</p> : null}
      </div>
      <Segmented label={row.label} value={chosen(view, row)} options={options} onChange={(choice) => void choose(row, choice)} testId={`${testId}-${row.key}`} />
    </li>;
  };
  const kinds = view.rows.filter((row) => row.type === "kind");
  const tools = view.rows.filter((row) => row.type === "tool");
  return <div data-testid={testId} aria-busy={busy}>
    <ul className="space-y-1 text-xs leading-5 text-muted-foreground" data-testid={`${testId}-help`}>
      <li><span className="font-medium text-foreground">{view.labels.always}:</span> ändringen görs direkt när {AI_NAME} arbetar i bakgrunden. Den visas som utförd och du kan ångra den.</li>
      <li><span className="font-medium text-foreground">{view.labels.ask}:</span> du får ett förslag och inget sparas förrän du klickar på Godkänn.</li>
      <li><span className="font-medium text-foreground">{view.labels.block}:</span> {AI_NAME} lägger inget sådant förslag.</li>
    </ul>
    {!view.companyAllows ? <p className="mt-2 rounded-md border bg-muted/40 px-3 py-2 text-xs leading-5" role="note" data-testid={`${testId}-company-off`}>Företagets admin har stängt av {view.labels.always}. Dina val sparas, men varje ändring väntar på Godkänn.</p>
      : !view.background ? <p className="mt-2 rounded-md border bg-muted/40 px-3 py-2 text-xs leading-5" role="note" data-testid={`${testId}-background-off`}>{view.labels.always} gäller när {AI_NAME} arbetar i bakgrunden. Det är inte påslaget för företaget, så varje ändring väntar på Godkänn.</p> : null}
    <ul className="mt-2 divide-y" data-testid={`${testId}-kinds`}>{kinds.map(line)}</ul>
    {tools.length ? <FoldRow className="border-t" testId={`${testId}-tools`} summary={<span className="text-sm font-medium">Enskilda ändringar ({tools.length})</span>}>
      <p className="text-xs leading-5 text-muted-foreground">Ändringar som {AI_NAME} föreslår en i taget eller som steg i ett kort. Ett kort med flera steg görs direkt bara när alla dess steg står på {view.labels.always}.</p>
      <ul className="mt-1 divide-y">{tools.map(line)}</ul>
    </FoldRow> : null}
  </div>;
}
