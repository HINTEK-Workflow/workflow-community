"use client";

import { useMemo, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { LoaderCircle, FileDown } from "lucide-react";
import { Popover } from "radix-ui";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { cn } from "@/lib/utils";
import { announce } from "@/lib/workflow/toast";
import { Modal } from "@/features/kfid/ui";
import { useNativeMode } from "./use-detail-level";
import { DownloadButton } from "@/components/ui/download-button";

/** One way out of the menu: a format (PDF, Excel, CSV …), a preview or an empty template. */
export type ExportFormat = {
  id: string;
  label: string;
  icon?: LucideIcon;
  /** The filled button; the others are outlined. One per menu. */
  primary?: boolean;
  disabled?: boolean;
  /** Why the format is unavailable, shown under the buttons. */
  hint?: string;
  /** An empty template: available whatever is picked. */
  ignoresSelection?: boolean;
  run: (selection: ExportSelection) => void | Promise<void>;
};
/** `archive`: "Spara i rapportarkivet" was ticked (2026-10-07); only offered where a report can be kept. */
export type ExportSelection = { sections: Record<string, boolean>; selected: string[]; archive: boolean };
export type ExportChoice = { id: string; title: string; detail?: string };
/** `defaultOn: false` starts a part unticked ("Visa priser", 2026-10-09); every other part starts ticked. */
export type ExportSection = { key: string; label: string; defaultOn?: boolean };

/**
 * Exportera (2026-10-01: "exportknappen och det lilla fönstret som visar vad som exporteras ser olika ut på
 * olika ställen"): every export in Workflow – tasks, protocols, the control, projects, the time report and forms – is
 * this one button and this one window. It opens on click, says what is exported, lets the person pick what to
 * include and ends with the formats as a row of equal buttons. On a computer the window stays over the content area,
 * never over the side menu; at level 1 on a phone it is a screen of its own, one column, closed with × (2026-10-10).
 *
 * Samma ruta överallt (2026-12-16): "Ta med" with tick boxes (in a list: its records), then Format as large buttons.
 * A format that is not available here (`disabled`) is not shown; its reason (`hint`) stays as a line under the buttons.
 */
export function ExportMenu({ label = "Exportera", title = "Exportera", description, choices, choicesLabel, sections, formats, disabled, note, onOpen, size, variant, testId = "export-menu", archivable }: {
  label?: string;
  title?: string;
  description?: string;
  /** Offers "Spara i rapportarkivet" (2026-10-07): a copy of the PDF or Excel is kept under Rapportarkiv. Off by default. */
  archivable?: boolean;
  /** Items to pick (the records of a list, tasks of a project, forms to share); all are picked from the start. `null` while they load. */
  choices?: ExportChoice[] | null;
  /** The heading over the choices: "Ta med", or e.g. "Uppgifter" when the window also has parts to include. */
  choicesLabel?: string;
  /** Parts of the report to include; all are on from the start. */
  sections?: ExportSection[];
  formats: ExportFormat[];
  disabled?: boolean;
  /** A short line under the buttons (what is needed first, where the file is made). */
  note?: string;
  onOpen?: () => void;
  size?: "sm";
  /** "ghost" among a phone's NativeActions; outline otherwise. */
  variant?: "outline" | "ghost";
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const native = useNativeMode();
  // The window stays within the content area beside the menu (it opened to the left over the menu, 2026-10-10).
  const [boundary, setBoundary] = useState<Element | null>(null);
  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState("");
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [included, setIncluded] = useState<Record<string, boolean>>({});
  // Never ticked from the start, and not remembered: keeping a copy is a choice made each time.
  const [keep, setKeep] = useState(false);
  const selected = useMemo(() => (choices ?? []).filter((choice) => picked ? picked.has(choice.id) : true).map((choice) => choice.id), [choices, picked]);
  const sectionValues = Object.fromEntries((sections ?? []).map((section) => [section.key, included[section.key] ?? section.defaultOn ?? true]));
  const nothingPicked = Boolean(choices && choices.length && !selected.length) || Boolean(sections?.length && !Object.values(sectionValues).some(Boolean)) || (choices !== undefined && (!choices || !choices.length));
  const toggle = (id: string, checked: boolean) => setPicked((current) => {
    const next = new Set(current ?? (choices ?? []).map((choice) => choice.id));
    if (checked) next.add(id); else next.delete(id);
    return next;
  });
  // A format that is not available is not shown (2026-12-16); why stays under the buttons.
  const shown = formats.filter((format) => !format.disabled);
  const hints = formats.filter((format) => format.disabled && format.hint).map((format) => format.hint!);
  const allChosen = Boolean(choices?.length) && selected.length === choices?.length;
  async function run(format: ExportFormat) {
    setBusy(format.id); setFailure("");
    // A failure stays in the window, so the person sees it where they clicked.
    try { await format.run({ sections: sectionValues, selected, archive: Boolean(archivable) && keep }); setOpen(false); } catch (issue) {
      const message = issue instanceof Error ? issue.message : "Exporten misslyckades.";
      // The demo makes no files: its notice is told as a toast, not shown as an error (2026-10-11).
      if ((window as typeof window & { __workflowDemo?: boolean }).__workflowDemo) { announce(message); setOpen(false); } else setFailure(message);
    } finally { setBusy(""); }
  }
  const trigger = (onClick?: () => void) => <DownloadButton size={size} variant={variant} disabled={disabled} onClick={onClick} data-testid={testId}>{label}</DownloadButton>;
  const opened = (next: boolean) => { setOpen(next); if (next) { setPicked(null); setFailure(""); setKeep(false); onOpen?.(); } };
  const body = <>
        {native ? null : <p className="flex items-center gap-2 text-sm font-semibold"><span className="flex size-7 items-center justify-center rounded-lg bg-secondary text-primary"><FileDown className="size-4" /></span>{title}</p>}
        {description ? <p className={cn(native ? "text-sm leading-6" : "mt-2 text-xs leading-5", "text-muted-foreground")}>{description}</p> : null}
        {choices !== undefined ? <fieldset className="mt-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <legend className="text-xs font-semibold">{choicesLabel ?? "Ta med"}</legend>
            {choices && choices.length > 1 ? <button type="button" className="text-xs font-medium text-primary hover:underline" data-testid={`${testId}-choices-all`}
              onClick={() => setPicked(allChosen ? new Set() : null)}>{allChosen ? "Avmarkera alla" : "Markera alla"}</button> : null}
          </div>
          {!choices ? <p role="status" className="mt-2 flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle className="size-3.5 animate-spin" />Hämtar…</p>
            : !choices.length ? <p className="mt-2 text-xs text-muted-foreground">Det finns inget att exportera ännu.</p>
            : <div className={cn("mt-2 space-y-1.5", !native && "max-h-48 overflow-y-auto pr-1")}>{choices.map((choice) => <CheckboxRow key={choice.id} textSize="xs" className="rounded-lg border p-2.5" checked={selected.includes(choice.id)} onCheckedChange={(checked) => toggle(choice.id, checked === true)} labelClassName="truncate font-medium" label={choice.title} description={choice.detail || undefined} />)}</div>}
        </fieldset> : null}
        {sections?.length ? <fieldset className="mt-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <legend className="text-xs font-semibold">Ta med</legend>
            <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => { const all = !Object.values(sectionValues).every(Boolean); setIncluded(Object.fromEntries(sections.map((section) => [section.key, all]))); }}>
              {Object.values(sectionValues).every(Boolean) ? "Avmarkera alla" : "Markera alla"}
            </button>
          </div>
          {/* One line per part, in even rows of two (2026-10-01). */}
          <div className={cn("mt-2 grid gap-x-3 gap-y-1", native ? "grid-cols-1" : "grid-cols-2")}>{sections.map((section) => <CheckboxRow key={section.key} textSize={native ? "base" : "sm"} className={cn("min-w-0 rounded-md px-1.5 hover:bg-muted", native ? "h-11" : "h-8")} checked={sectionValues[section.key]} onCheckedChange={(checked) => setIncluded((current) => ({ ...current, [section.key]: checked === true }))} labelClassName="truncate" label={section.label} />)}</div>
        </fieldset> : null}
        {archivable ? <CheckboxRow rowTestId={`${testId}-archive`} textSize="xs" className="mt-4 rounded-lg border p-2.5" checked={keep} onCheckedChange={(checked) => setKeep(checked === true)} aria-label="Spara i rapportarkivet" labelClassName="font-medium" label="Spara i rapportarkivet" description="En kopia av PDF eller Excel sparas, så att du kan hämta den igen under Rapportarkiv." /> : null}
        {shown.length ? <>
          <p className="mt-4 text-xs font-semibold">Format</p>
          <div className={cn("mt-2 grid gap-2", native ? "grid-cols-1" : "grid-cols-2")}>
            {shown.map((format) => {
              const Icon = format.icon ?? FileDown;
              return <Button key={format.id} type="button" variant={format.primary ? "default" : "outline"} className={cn("justify-start", !native && shown.length % 2 === 1 && format === shown[shown.length - 1] && "col-span-2")}
                disabled={Boolean(busy) || (nothingPicked && !format.ignoresSelection)} onClick={() => void run(format)} data-testid={`export-${format.id}`} busy={busy === format.id} busyLabel="Skapar…">
                {busy === format.id ? <LoaderCircle className="animate-spin" /> : <Icon />}{format.label}
              </Button>;
            })}
          </div>
        </> : null}
        {failure ? <p role="alert" className="mt-3 text-xs text-destructive">{failure}</p> : null}
        {note || hints.length ? <p className="mt-3 text-xs leading-5 text-muted-foreground">{[note, ...new Set(hints)].filter(Boolean).join(" ")}</p> : null}
  </>;
  if (native) return <>
    {/* Nivå 1 på mobil: a screen with the title in the top bar and × (Stäng); the formats end it as full-width buttons. */}
    {trigger(() => opened(true))}
    <Modal open={open} onOpenChange={opened} title={title} size="form"><div className="export-menu" data-testid={`${testId}-content`}>{body}</div></Modal>
  </>;
  return <Popover.Root open={open} onOpenChange={opened}>
    <Popover.Trigger asChild onPointerDown={() => setBoundary(document.getElementById("main-content"))} onKeyDown={() => setBoundary(document.getElementById("main-content"))}>
      {trigger()}
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content align="end" sideOffset={8} collisionPadding={16} collisionBoundary={boundary ?? undefined} className="export-menu z-50 max-h-(--radix-popover-content-available-height) w-[min(24rem,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-xl border bg-popover p-4 text-popover-foreground shadow-lg" data-testid={`${testId}-content`}>
        <Popover.Arrow className="fill-border" />
        {body}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
