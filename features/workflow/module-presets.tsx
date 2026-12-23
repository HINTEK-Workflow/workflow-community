"use client";

import { useState } from "react";
import { DialogActions, Modal } from "@/features/kfid/ui";
import { api } from "@/features/kfid/api";
import { applyModuleChanges, MODULE_EFFECTS, MODULE_PRESETS, modulePresetChanges, modulePresetOf, moduleTitle, type ModuleChanges, type ModuleKey, type ModulePreset } from "@/lib/workflow/modules";
import type { ModuleImpactRow } from "@/lib/workflow/modules-server";
import { choiceButtonClass } from "./in-page-tabs";

export type ModuleImpact = { key: ModuleKey; rows: ModuleImpactRow[] };
/** What the modules hold right now, asked before they go off; the server answers the company's admin only. */
export const readModuleImpact = async (keys: readonly ModuleKey[]) =>
  (await api<{ impact: ModuleImpact[] }>(`/api/workspace?action=module_impact&${keys.map((key) => `module=${encodeURIComponent(key)}`).join("&")}`)).impact;

type Question = { preset: ModulePreset; turnedOff: ModuleKey[]; turnedOn: ModuleKey[]; impact: ModuleImpact[] };

/**
 * Snabbval av moduler (2026-12-21): "Vad ska Workflow användas till?" as four choices, the same under Arbetssätt › Moduler and
 * in Kom igång. A choice changes many modules at once, so nothing is saved before the admin has seen the whole difference: what goes on,
 * what goes off and what is under way there. It is saved the way one switch is (`onChange`): one change, locked and logged by the server,
 * which also keeps what a module needs. Nothing is deleted, and every module can still be chosen by itself.
 */
export function ModulePresets({ disabled, busy, local, notify, onChange }: {
  disabled: readonly string[]; busy: boolean;
  /** The data is in a file on the computer: the server has nothing to count. */
  local: boolean;
  notify: (text: string, error?: boolean) => void;
  /** Saves the change and says whether it went well; the text is said when it did. */
  onChange: (changes: ModuleChanges, message: string) => Promise<boolean>;
}) {
  const [question, setQuestion] = useState<Question | null>(null);
  const [asking, setAsking] = useState(false);
  const current = modulePresetOf(disabled);
  const ask = async (preset: ModulePreset) => {
    if (preset.key === current) return;
    const { turnedOff, turnedOn } = applyModuleChanges(disabled, modulePresetChanges(preset.key));
    setAsking(true);
    try { setQuestion({ preset, turnedOff, turnedOn, impact: turnedOff.length && !local ? await readModuleImpact(turnedOff) : [] }); }
    catch (cause) { notify((cause as Error).message, true); }
    finally { setAsking(false); }
  };
  const save = async (asked: Question) => {
    if (await onChange(modulePresetChanges(asked.preset.key), `Snabbvalet ${asked.preset.title} är sparat.`)) setQuestion(null);
  };
  return <div className="space-y-2" data-testid="module-presets">
    <p className="text-sm font-medium" id="module-presets-label">Vad ska Workflow användas till?</p>
    <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="module-presets-label">
      {MODULE_PRESETS.map((preset) => <button key={preset.key} type="button" aria-pressed={preset.key === current} disabled={busy || asking} onClick={() => void ask(preset)} className={choiceButtonClass(preset.key === current)} data-testid={`module-preset-${preset.key}`}>{preset.title}</button>)}
    </div>
    <p className="text-xs text-muted-foreground">Ett val ändrar flera moduler på en gång. Du ser skillnaden innan något sparas.</p>
    <Modal open={Boolean(question)} onOpenChange={(open) => { if (!open) setQuestion(null); }} title={question ? `Snabbval: ${question.preset.title}` : ""} size="form">
      {question ? <div className="space-y-4 text-sm" data-testid="module-preset-confirm">
        {question.turnedOn.length ? <section aria-label="Slås på" data-testid="module-preset-on">
          <h3 className="text-xs font-semibold text-muted-foreground">Slås på ({question.turnedOn.length})</h3>
          <p className="mt-1">{question.turnedOn.map(moduleTitle).join(", ")}</p>
        </section> : null}
        {question.turnedOff.length ? <section aria-label="Stängs av" data-testid="module-preset-off">
          <h3 className="text-xs font-semibold text-muted-foreground">Stängs av ({question.turnedOff.length})</h3>
          <ul className="mt-1 divide-y rounded-lg border">{question.turnedOff.map((key) => {
            const told = question.impact.find((part) => part.key === key)?.rows ?? [];
            const rows = told.filter((row) => row.count > 0);
            return <li key={key} className="flex items-baseline justify-between gap-3 px-3 py-2" data-testid={`module-preset-off-${key}`}>
              <span className="min-w-0 font-medium">{moduleTitle(key)}</span>
              <span className="min-w-0 text-right text-muted-foreground">{rows.length ? rows.map((row) => <span key={row.label} className="block">{row.label}: <span className="font-medium tabular-nums text-foreground">{row.count.toLocaleString("sv-SE")}</span></span>) : told.length ? "Inget pågår" : ""}</span>
            </li>;
          })}</ul>
          <details className="mt-3">
            <summary className="touch-target flex w-fit cursor-pointer items-center text-xs text-primary hover:underline">Vad händer med det som stängs av?</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">{question.turnedOff.flatMap((key) => MODULE_EFFECTS[key]).map((line) => <li key={line}>{line}</li>)}</ul>
          </details>
        </section> : null}
        <p>Inget raderas. Det som finns går att läsa och exportera, och slår du på en modul igen finns allt kvar.</p>
        <DialogActions cancel={{ onClick: () => setQuestion(null) }} primary={{ label: "Spara valet", busy, testId: "module-preset-yes", onClick: () => void save(question) }} />
      </div> : null}
    </Modal>
  </div>;
}
