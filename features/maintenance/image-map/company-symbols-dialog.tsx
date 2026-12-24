"use client";

import { useEffect, useRef, useState } from "react";
import { FileUp, LoaderCircle, Sparkles, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DownloadButton } from "@/components/ui/download-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { listMarksHead, markFirst, MarkBox, MarkedButton } from "@/components/list-marks";
import { useInstance } from "@/components/instance-provider";
import { creditsNote, proposalRequest, useAiCreditsCharged } from "@/features/ai/proposal-client";
import { AI_NAME } from "@/lib/ai/assistant-name";
import { clientExtensions } from "@ee/client";
import { useConfirm } from "@/features/kfid/confirm";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { DialogActions, Modal } from "@/features/kfid/ui";
import { announce } from "@/lib/workflow/toast";
import { SYMBOL, type SymbolKind } from "@/lib/maintenance/image-map";
import { MAX_COMPANY_SYMBOLS, newSymbolId, parseSymbolAnswer, SYMBOL_AI_DESCRIPTION_MAX, type CompanySymbol, type ImportedSymbol } from "@/lib/maintenance/map-symbols";
import { maintenancePost } from "../maintenance-api";
import { PathBadge } from "./symbols";

/**
 * Egna symboler (2026-12-07: "skapa på samma sätt som vi gjorde med formulär"): the company's own map symbols, in one dialog
 * from the symbol chooser, built like "Skapa formulär med AI" (features/workflow/form-ai-skill-dialog.tsx):
 * - Skapa med {operator} AI: describe a symbol, get two to four drawings, keep one (an AI proposal of the kind MAP_SYMBOL through the
 *   shared proposals route, lib/api-handlers/ai-proposals.ts – the same AI rules, credits and key as every other proposal). Shown only
 *   as on when the company's AI is on and the person may change Underhåll; otherwise the reason.
 * - Med extern AI: download the package (app/api/maintenance/symbol-ai-package), give it to any AI, paste or open its JSON answer, see
 *   every drawing on the badge and choose per symbol: add it, replace the built-in picture, or skip it.
 * - The company's own symbols: a box on each and one Ta bort over them (with a question).
 * Every change is saved at once (Spara-regeln for small settings) and checked again by the server; nothing but path data is drawn.
 * A drawing is shown on the same badge as every symbol on the map (PathBadge, ./symbols.tsx).
 */
type Candidate = { name: string; path: string; line?: boolean };
type ImportChoice = "add" | "replace" | "skip";
const PACKAGE_URL = "/api/maintenance/symbol-ai-package";

let statusRead: Promise<{ on: boolean; available: boolean }> | null = null;
/** Whether the company's AI can draw symbols for this person (ai/status's symbolAi), read once per page load. */
function symbolAiStatus() {
  statusRead ??= fetch("/api/ai/status", { cache: "no-store" }).then((response) => (response.ok ? response.json() : null))
    .then((data) => ({ on: Boolean((data as { symbolAi?: unknown } | null)?.symbolAi), available: Boolean((data as { available?: unknown } | null)?.available) })).catch(() => ({ on: false, available: false }));
  return statusRead;
}

export function CompanySymbolsDialog({ open, onClose, symbols, version, canEdit, onSaved }: {
  open: boolean; onClose: () => void; symbols: readonly CompanySymbol[]; version: number; canEdit: boolean; onSaved: () => Promise<void>;
}) {
  const { operator } = useInstance();
  // Cloud's assistant has a name of its own (HINTEGO ai); another installation's is the operator's.
  const ai = clientExtensions.assistantName ? AI_NAME : `${operator} AI`;
  const charged = useAiCreditsCharged();
  const [confirm, confirmElement] = useConfirm();
  const [status, setStatus] = useState<{ on: boolean; available: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [keeping, setKeeping] = useState<number | null>(null);
  // Skapa med AI
  const [description, setDescription] = useState("");
  const [proposal, setProposal] = useState<{ id: string; candidates: Candidate[] } | null>(null);
  const [aiReason, setAiReason] = useState("");
  // Importera
  const fileInput = useRef<HTMLInputElement>(null);
  const [answerText, setAnswerText] = useState("");
  const [read, setRead] = useState<{ items: ImportedSymbol[]; errors: string[] } | null>(null);
  const [choices, setChoices] = useState<Record<string, ImportChoice>>({});

  useEffect(() => { if (!open) return; let active = true; void symbolAiStatus().then((value) => { if (active) setStatus(value); }); return () => { active = false; }; }, [open]);
  const aiOff = !status ? "Läser in…" : status.on ? null : !status.available ? `${ai} är inte påslagen för företaget. Använd en extern AI nedan i stället.`
    : `Företagets administratör har inte slagit på ${ai} för det här, eller så saknar du behörighet att ändra i Underhåll.`;

  const save = async (next: CompanySymbol[], message: string) => {
    setBusy(true);
    try {
      await maintenancePost({ action: "save_map_symbols", version, symbols: next });
      await onSaved();
      announce(message);
      return true;
    } catch (cause) { announce((cause as Error).message, true); return false; } finally { setBusy(false); }
  };
  // The whole list is what is saved, so the marked leave it in one save.
  const list = useListMarks({ items: symbols, idOf: (symbol) => symbol.id, nameOf: (symbol) => symbol.name, can: () => canEdit });
  const { marked } = list;
  const removeMarked = () => list.run({ confirm, noun: ["symbol", "symboler"], after: onSaved,
    question: marked.length === 1 ? { title: `Ta bort ${marked[0]!.name}?`, message: marked[0]!.replaces ? `Den inbyggda bilden för ${SYMBOL[marked[0]!.replaces].label} används igen.` : "Symboler med den här bilden på kartorna visas som en Givare tills du väljer en ny.", confirmLabel: "Ta bort", tone: "danger" }
      : { title: `Ta bort ${marked.length} symboler?`, message: [marked.some((symbol) => symbol.replaces) ? "De inbyggda bilderna som ersattes används igen." : "", marked.some((symbol) => !symbol.replaces) ? "Symboler med de egna bilderna på kartorna visas som en Givare tills du väljer en ny." : ""].filter(Boolean).join(" "),
        list: markedNames(marked.map((symbol) => symbol.name)), confirmLabel: "Ta bort", tone: "danger" },
    work: async (ids) => { await maintenancePost({ action: "save_map_symbols", version, symbols: symbols.filter((symbol) => !ids.includes(symbol.id)) }); return { ok: ids.length, failed: [] }; } });
  const marksHead = listMarksHead({ marks: list.marks, testId: "image-map-own", cards: true, actions: <MarkedButton danger reason={marked.length ? null : markFirst("symboler")} busy={busy || list.busy} onClick={() => void removeMarked()} testId="image-map-own-remove-marked">Ta bort</MarkedButton> });

  // ---------- Skapa med AI ----------
  const askAi = async () => {
    setBusy(true);
    setDrawing(true);
    setAiReason("");
    setProposal(null);
    try {
      const answer = await proposalRequest<{ candidates: Candidate[] }>({ action: "create", kind: "MAP_SYMBOL", description: description.trim() });
      if (!answer.proposal) { setAiReason(answer.reason ?? `${ai} kunde inte rita den just nu.`); return; }
      setProposal({ id: answer.proposal.id, candidates: answer.proposal.payload.candidates });
    } catch (cause) { setAiReason((cause as Error).message); } finally { setBusy(false); setDrawing(false); }
  };
  const keep = async (index: number) => {
    if (!proposal) return;
    setBusy(true);
    setKeeping(index);
    try {
      await proposalRequest({ action: "apply", id: proposal.id, selected: [index] });
      await onSaved();
      announce(`${proposal.candidates[index].name} finns nu bland företagets egna symboler.`);
      setProposal(null);
      setDescription("");
    } catch (cause) { announce((cause as Error).message, true); } finally { setBusy(false); setKeeping(null); }
  };

  // ---------- Importera ----------
  const readAnswer = (text: string) => {
    setAnswerText(text);
    const result = parseSymbolAnswer(text);
    setRead(result);
    setChoices(Object.fromEntries(result.items.map((item) => [item.key, item.builtin ? "replace" : "add"])));
  };
  const importNow = async () => {
    if (!read) return;
    let next = [...symbols];
    let added = 0;
    for (const item of read.items) {
      const choice = choices[item.key] ?? "skip";
      if (choice === "skip") continue;
      if (choice === "replace" && item.builtin) next = next.filter((symbol) => symbol.replaces !== item.builtin);
      next.push({ id: newSymbolId(), name: item.name, path: item.path, replaces: choice === "replace" ? item.builtin : null, ...(item.line ? { line: true } : {}) });
      added += 1;
    }
    if (!added) { announce("Välj minst en symbol att lägga till eller ersätta.", true); return; }
    if (next.length > MAX_COMPANY_SYMBOLS) { announce(`Högst ${MAX_COMPANY_SYMBOLS} egna symboler per företag. Ta bort några först.`, true); return; }
    if (await save(next, added === 1 ? "En symbol är sparad." : `${added} symboler är sparade.`)) { setRead(null); setAnswerText(""); }
  };

  return <Modal open={open} onOpenChange={(value) => { if (!value) onClose(); }} title="Egna symboler" size="form">
    {confirmElement}
    <div className="space-y-6" data-testid="image-map-symbols-dialog">
      <section className="space-y-2" aria-labelledby="own-symbols-title">
        <h3 id="own-symbols-title" className="section-title">Företagets egna symboler</h3>
        {symbols.length ? <div>{marksHead}<ul className="grid gap-1.5 sm:grid-cols-2" data-testid="image-map-own-list">
          {symbols.map((symbol) => <li key={symbol.id} className="flex items-center gap-2 rounded-lg border p-1.5" data-marked={list.marks.selected.includes(symbol.id) || undefined}>
            <MarkBox marks={list.marks} id={symbol.id} name={symbol.name} />
            <PathBadge path={symbol.path} line={symbol.line} className="size-9 shrink-0" />
            <span className="min-w-0 flex-1 text-sm"><span className="block truncate font-medium">{symbol.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{symbol.replaces ? `Ersätter ${SYMBOL[symbol.replaces].label}` : "Egen symbol"}</span></span>
          </li>)}
        </ul></div> : <p className="text-sm text-muted-foreground">Inga egna symboler än. Skapa dem med AI eller importera dem nedan.</p>}
      </section>

      {canEdit ? <>
        <section className="space-y-3 rounded-lg border p-3" aria-labelledby="own-symbols-ai-title" data-testid="image-map-symbol-ai">
          <div><h3 id="own-symbols-ai-title" className="text-sm font-semibold">Skapa med {ai}</h3>
            <p className="mt-1 text-sm text-muted-foreground">Beskriv vad symbolen ska visa, till exempel pumpstation eller värmeväxlare. Du får några förslag och behåller det du vill ha.</p></div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid min-w-0 flex-1 gap-1.5">
              <Label htmlFor="image-map-symbol-ai-text" className="field-label text-xs font-medium">Beskrivning</Label>
              <Input id="image-map-symbol-ai-text" value={description} maxLength={SYMBOL_AI_DESCRIPTION_MAX} onChange={(event) => setDescription(event.target.value)} placeholder="Till exempel pumpstation" disabled={Boolean(aiOff)} data-testid="image-map-symbol-ai-text" />
            </div>
            <Button type="button" onClick={() => void askAi()} busy={drawing} busyLabel="Ritar…" disabledReason={aiOff ?? (description.trim().length < 2 ? "Beskriv symbolen först." : null)}
              title={`Ritar förslag med ${ai}.${creditsNote(charged)}`} data-testid="image-map-symbol-ai-ask">{drawing ? <LoaderCircle className="animate-spin motion-reduce:animate-none" /> : <Sparkles />}{proposal ? "Nya förslag" : "Skapa förslag"}</Button>
          </div>
          {aiOff && status ? <p className="text-xs text-muted-foreground" data-testid="image-map-symbol-ai-off">{aiOff}</p> : null}
          {aiReason ? <p className="text-xs text-danger" role="alert">{aiReason}</p> : null}
          {drawing ? <div className="space-y-2" role="status" data-testid="image-map-symbol-ai-drawing">
            <p className="text-sm text-muted-foreground">{ai} ritar tre förslag. Det brukar ta 10–30 sekunder.</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-hidden="true">
              {[0, 1, 2].map((tile) => <div key={tile} className="grid animate-pulse justify-items-center gap-2 rounded-lg border p-3 motion-reduce:animate-none"><span className="size-14 rounded-full bg-muted" /><span className="h-3 w-20 rounded bg-muted" /><span className="h-7 w-16 rounded bg-muted" /></div>)}
            </div>
          </div> : null}
          {proposal ? <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="image-map-symbol-ai-candidates">
            {proposal.candidates.map((candidate, index) => <li key={index} className="grid justify-items-center gap-1.5 rounded-lg border p-2 text-center">
              <PathBadge path={candidate.path} line={candidate.line} className="size-14" />
              <span className="w-full text-xs font-medium">{candidate.name}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => void keep(index)} busy={keeping === index} busyLabel="Sparar…" disabled={busy} data-testid="image-map-symbol-ai-keep">Behåll</Button>
            </li>)}
          </ul> : null}
        </section>

        <section className="space-y-3" aria-labelledby="own-symbols-external-title" data-testid="image-map-symbol-import">
          <div><h3 id="own-symbols-external-title" className="text-sm font-semibold">Med extern AI</h3>
            <p className="mt-1 text-sm text-muted-foreground">Ladda ner paketet och ge det till en AI som ChatGPT, Claude, Gemini eller Copilot. Klistra sedan in AI:ns svar här eller öppna det som en fil. Paketet innehåller inga uppgifter om ert företag.</p></div>
          <div className="flex flex-wrap gap-2">
            <DownloadButton href={PACKAGE_URL} download data-testid="image-map-symbol-package">Ladda ner AI-paket</DownloadButton>
            <input ref={fileInput} type="file" accept=".json,application/json,text/plain" className="hidden" data-testid="image-map-symbol-file" onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              if (file.size > 1_000_000) { announce("Filen är för stor. Högst 1 MB.", true); return; }
              void file.text().then(readAnswer);
            }} />
            <Button type="button" variant="outline" onClick={() => fileInput.current?.click()} data-testid="image-map-symbol-open"><FileUp />Öppna svaret</Button>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="image-map-symbol-answer" className="field-label text-xs font-medium">AI:ns svar (JSON)</Label>
            <textarea id="image-map-symbol-answer" className="form-textarea h-24 font-mono text-xs" spellCheck={false} value={answerText} onChange={(event) => readAnswer(event.target.value)}
              placeholder='{ "pumpstation": { "line": true, "path": "M…", "name": "Pumpstation" } }' data-testid="image-map-symbol-answer" />
          </div>
          {read?.errors.length ? <ul className="space-y-0.5 text-xs text-danger" role="alert" data-testid="image-map-symbol-errors">{read.errors.slice(0, 12).map((error) => <li key={error}>{error}</li>)}</ul> : null}
          {read?.items.length ? <>
            <ul className="grid gap-1.5" data-testid="image-map-symbol-preview">
              {read.items.map((item) => <li key={item.key} className="flex flex-wrap items-center gap-2 rounded-lg border p-1.5">
                <PathBadge path={item.path} line={item.line} className="size-9 shrink-0" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{item.name}</span>
                <select aria-label={`Vad ska hända med ${item.name}`} className="form-select h-8 w-auto py-0 text-sm" value={choices[item.key] ?? "skip"}
                  onChange={(event) => setChoices({ ...choices, [item.key]: event.target.value as ImportChoice })} data-testid="image-map-symbol-choice">
                  {item.builtin ? <option value="replace">Ersätt den inbyggda {SYMBOL[item.builtin as SymbolKind].label}</option> : null}
                  <option value="add">Lägg till som egen symbol</option>
                  <option value="skip">Hoppa över</option>
                </select>
              </li>)}
            </ul>
            <div className="flex justify-end"><Button type="button" onClick={() => void importNow()} busy={busy} busyLabel="Sparar…" data-testid="image-map-symbol-import-save"><Upload />Spara symbolerna</Button></div>
          </> : null}
        </section>
      </> : null}
      <DialogActions cancel={{ label: "Stäng", onClick: onClose }} />
    </div>
  </Modal>;
}
