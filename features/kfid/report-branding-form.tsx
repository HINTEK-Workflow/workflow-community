/* eslint-disable @next/next/no-img-element -- The company's logo is a private, signed-in image: it must bypass the image optimizer. */
"use client";

import { useState } from "react";
import { LoaderCircle, Palette, RotateCcw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ColorField } from "@/features/kfid/ui";
import { useConfirm } from "@/features/kfid/confirm";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";
import { DEFAULT_REPORT_BRANDING, type ReportBranding } from "@/lib/kfid/report-branding";

const FIELDS = [
  ["primary", "Huvudfärg", "Titel, rubriker, tabellhuvudets text, linjer och summan. I Excel rubrikbandet."],
  ["accent", "Accentfärg", "De viktigaste beloppen i betalningsrutan. I Excel företagsnamnet."],
  ["soft", "Ljus bakgrund", "Bakom tabellhuvudet och betalningsrutan."],
] as const;

const same = (a: ReportBranding, b: ReportBranding) => FIELDS.every(([key]) => a[key].toUpperCase() === b[key].toUpperCase());

/**
 * Dokumentprofilen (Logotyp och dokumentprofil, Inställningar › Företag): the report colours and a small sample of what the PDF and
 * Excel reports draw with them. A form, so it has Spara (Spara-regeln, 2026-12-02; 2026-12-16: "Spara-knapp när en färg ändrats"):
 * a changed colour is shown in the sample at once and saved first on Spara; leaving with a change asks "Kasta ändringarna?".
 * Standard puts Workflow's colours in the fields, to be saved the same way.
 */
export function ReportBrandingForm({ saved, admin, logoPath, companyName, onSave }: {
  /** What the company has saved (Workflow's colours until it chooses its own). */
  saved: ReportBranding;
  admin: boolean;
  logoPath?: string | null;
  companyName?: string | null;
  /** Saves the colours; true when the server took them. */
  onSave: (next: ReportBranding) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<ReportBranding>(saved);
  const [base, setBase] = useState<ReportBranding>(saved);
  // What was saved changes (a save, a new read): the fields follow it unless something is being changed.
  if (!same(saved, base)) { setBase(saved); if (same(draft, base)) setDraft(saved); }
  const [busy, setBusy] = useState(false);
  const dirty = !same(draft, saved);
  const [confirm, confirmElement] = useConfirm();
  useUnsavedGuard(admin && dirty && !busy, confirm);
  const save = async () => {
    setBusy(true);
    try { if (await onSave(draft)) setBase(draft); } finally { setBusy(false); }
  };
  return <div>
    {confirmElement}
    <div className="mb-4 flex items-center justify-between gap-3">
      <p className="flex items-center gap-2 text-sm font-medium"><Palette className="size-4 text-primary" />Dokumentprofil</p>
      <Button type="button" size="sm" variant="ghost" disabled={!admin || busy || same(draft, DEFAULT_REPORT_BRANDING)} onClick={() => setDraft({ ...DEFAULT_REPORT_BRANDING })} data-testid="report-branding-default">
        <RotateCcw />Standard
      </Button>
    </div>
    <div className="grid gap-4 sm:grid-cols-3">
      {FIELDS.map(([key, label, help]) => <ColorField key={key} id={`report-${key}`} label={label} info={help} value={draft[key]} disabled={!admin || busy}
        onChange={(value) => setDraft((current) => ({ ...current, [key]: value.toUpperCase() }))} />)}
    </div>
    {/* The row's room is always there, so nothing under it moves when a colour is changed (2026-12-10). */}
    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="report-branding-save-row">
      <Button type="button" size="sm" disabled={!admin || busy || !dirty} onClick={() => void save()} data-testid="report-branding-save">
        {busy ? <LoaderCircle className="animate-spin" /> : <Save />}Spara
      </Button>
      <span className={dirty ? "text-xs font-medium text-amber-700 dark:text-amber-300" : "invisible text-xs"} aria-hidden={!dirty || undefined} data-testid="report-branding-unsaved">Inte sparat</span>
    </div>
    {/* Exemplet ritar det som rapporterna gör (lib/workflow/report-kit.ts och form-excel.ts), i miniatyr: PDF:ens sidhuvud med
        logotypen och titeln, ett tabellhuvud och betalningsrutan; Excel-flikens rubrikband, företagsnamn och tabellhuvud. */}
    <div className="mt-4 grid gap-3 sm:grid-cols-2" aria-label="Förhandsvisning av dokumentfärger" data-testid="report-branding-sample">
      <figure className="m-0">
        <div className="space-y-2 rounded-lg border bg-white p-3 text-[10px] leading-tight text-slate-700 shadow-xs">
          <div className="flex items-end justify-between gap-2 border-b border-slate-300 pb-2">
            {logoPath
              ? <img src="/api/files/logo" alt="" className="h-6 max-w-20 object-contain" />
              : <span className="flex h-6 w-16 items-center justify-center rounded-sm border border-dashed border-slate-300 text-[9px] text-slate-400">Logotyp</span>}
            <span className="text-right">
              <span className="block text-xs font-bold" style={{ color: draft.primary }}>Protokoll</span>
              <span className="text-slate-500">Nr 1024 · 2026-12-15</span>
            </span>
          </div>
          <p className="font-bold" style={{ color: draft.primary }}>Kontrollpunkter</p>
          <div>
            <div className="flex justify-between border-b px-1.5 py-1 font-bold" style={{ backgroundColor: draft.soft, color: draft.primary, borderColor: draft.primary }}>
              <span>Punkt</span><span>Resultat</span>
            </div>
            <div className="flex justify-between border-b border-slate-200 px-1.5 py-1"><span>Skyddsjord</span><span>OK</span></div>
            <div className="flex justify-between border-b border-slate-200 px-1.5 py-1"><span>Isolation</span><span>OK</span></div>
          </div>
          <div className="flex gap-4 rounded border border-slate-300 px-2 py-1.5" style={{ backgroundColor: draft.soft }}>
            <span><span className="block text-[9px] text-slate-500">Att betala</span><b style={{ color: draft.accent }}>12 500 kr</b></span>
            <span><span className="block text-[9px] text-slate-500">Förfallodag</span><b style={{ color: draft.primary }}>2027-01-14</b></span>
          </div>
        </div>
        <figcaption className="mt-1 text-xs text-muted-foreground">PDF: protokoll, rapporter, offerter och fakturor</figcaption>
      </figure>
      <figure className="m-0">
        <div className="overflow-hidden rounded-lg border bg-white text-[10px] leading-tight text-slate-700 shadow-xs">
          <div className="px-2 py-1.5 text-xs font-bold text-white" style={{ backgroundColor: draft.primary }}>Protokoll</div>
          <div className="px-2 py-1 font-bold" style={{ color: draft.accent }}>{companyName || "Företaget"}</div>
          <div className="grid grid-cols-2 border-y border-slate-200 px-2 py-1 font-bold" style={{ backgroundColor: draft.soft, color: draft.primary }}>
            <span>Punkt</span><span>Resultat</span>
          </div>
          <div className="grid grid-cols-2 border-b border-slate-200 px-2 py-1"><span>Skyddsjord</span><span>OK</span></div>
          <div className="grid grid-cols-2 px-2 py-1"><span>Isolation</span><span>OK</span></div>
        </div>
        <figcaption className="mt-1 text-xs text-muted-foreground">Excel: formulärens protokoll</figcaption>
      </figure>
    </div>
    <p className="mt-3 text-xs text-muted-foreground">Workflows färger används tills företaget väljer egna.</p>
  </div>;
}
