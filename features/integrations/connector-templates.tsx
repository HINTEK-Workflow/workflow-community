"use client";
import { useCallback, useMemo, useRef, useState } from "react";
import { Blocks, FileDown, FileJson, Pencil, Plus, Send, Stethoscope, Undo2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listMarksHead, MarkBox, MarkedButton, markFirst, markOne } from "@/components/list-marks";
import { DialogPage } from "@/features/kfid/dialog-page";
import { DialogActions, Empty, Panel, RowsSkeleton } from "@/features/kfid/ui";
import { api } from "@/features/kfid/api";
import { useConfirm, type ConfirmOptions } from "@/features/kfid/confirm";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { ExportMenu } from "@/features/workflow/export-menu";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { saveBlob } from "@/lib/download";
import { CATEGORY_LABEL, CONNECTOR_CATEGORIES, TEMPLATE_STATUS_LABEL, type ConnectorCategory, type TemplateStatus } from "@/lib/integrations/engine/categories";
import { removeEach, type BulkDone } from "@/lib/kfid/bulk-selection";
import { useLoadEffect } from "@/lib/use-load-effect";
import { AI_NAME } from "@/lib/ai/assistant-name";
import { useServerKeySectionStatus } from "./server-key-status";

/**
 * Kopplingsbiblioteket (#77, 2026-12-18 and 2026-12-19, "Grunden"): the superadmin builds a connection to another system as a
 * definition (JSON in a closed form, checked on the server), tries it with values typed for the test only, and publishes it; a
 * company's admin then switches it on under Inställningar › Kopplingar › Fler kopplingar. A published version is never changed:
 * Redigera makes a new draft. The same build as Formatprofiler under Maskiner (a list in a card, the editor on a page of its own).
 * HINTEGO ai and an AI app (MCP) can make a draft (Del 1, 2026-12-20): it is marked here as theirs until a person saves it, and
 * publishing is always a person here.
 * Del 2 (2026-12-20): Exportera saves a connection as a JSON file (its definition and names – never a company, a key or a log), and
 * Importera reads such a file in as a draft, checked on the server like every draft and never published by the import. The same two
 * buttons as Formatprofiler.
 */
/** Who made a draft, when it was not a person: the marking a reviewer reads before publishing. */
const DRAFT_BY: Record<string, string> = { ai: `Utkast från ${AI_NAME}`, mcp: "Utkast från en AI-app" };
type Version = { version: number; status: "draft" | "published"; createdVia: string; definition: unknown; publishedAt: string | null };
type Template = { id: string; key: string; name: string; category: ConnectorCategory; description: string; status: TemplateStatus; publishedVersion: number | null; companies: number; versions: Version[] };
type TestResult = { ok: boolean; status: number | null; message: string; durationMs: number; preview: string };
type Notify = (text: string, error?: boolean) => void;

const pretty = (value: unknown) => JSON.stringify(value, null, 2);
const STATUS_TONE: Record<TemplateStatus, "neutral" | "success" | "warning"> = { draft: "neutral", published: "success", retired: "warning" };

export function ConnectorTemplatesPanel({ notify }: { notify: Notify }) {
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [editing, setEditing] = useState<Template | "new" | null>(null);
  const [confirm, confirmElement] = useConfirm();
  const load = useCallback(async () => {
    try { setTemplates((await api<{ templates: Template[] }>("/api/superadmin/connectors", { cache: "no-store" })).templates); } catch (cause) { notify((cause as Error).message, true); setTemplates([]); }
  }, [notify]);
  useLoadEffect(load);
  const published = templates?.filter((item) => item.status === "published").length ?? 0;
  useServerKeySectionStatus("connectors", templates ? { label: published ? `${published} publicerade` : "Inga publicerade", tone: published ? "success" : "neutral", name: "Kopplingsbiblioteket" } : null);
  const post = async (payload: Record<string, unknown>) => {
    const result = await api<{ templates: Template[] }>("/api/superadmin/connectors", { method: "POST", body: JSON.stringify(payload) });
    setTemplates(result.templates);
    return result;
  };
  const file = useRef<HTMLInputElement>(null);
  const list = useListMarks({ items: templates ?? [], idOf: (item) => item.id, nameOf: (item) => item.name });
  const { marked } = list;
  const names = markedNames(marked.map((item) => item.name));
  // In the shared Exportera window, a file for each marked; a failure stays in the window. The pause lets the browser take every file.
  const exportMarked = async () => {
    for (const [index, template] of marked.entries()) {
      if (index) await new Promise((resolve) => setTimeout(resolve, 600));
      await exportFile(template);
    }
  };
  const exportFile = async (template: Template) => {
    const exported = await api<{ fileName: string; file: unknown }>("/api/superadmin/connectors", { method: "POST", body: JSON.stringify({ action: "export", templateId: template.id }) });
    saveBlob(pretty(exported.file), exported.fileName, "application/json");
  };
  const importFile = async (picked: File | undefined) => {
    if (!picked) return;
    try {
      if (picked.size > 96 * 1024) throw new Error("Filen är för stor (högst 64 kB).");
      let parsed: unknown;
      try { parsed = JSON.parse(await picked.text()); } catch { throw new Error("Filen är inte giltig JSON."); }
      const result = await api<{ imported: { key: string; version: number; created: boolean }; templates: Template[] }>("/api/superadmin/connectors", { method: "POST", body: JSON.stringify({ action: "import", file: parsed }) });
      setTemplates(result.templates);
      notify(result.imported.created ? `${result.imported.key} är importerad som ett utkast. Granska och prova det innan du publicerar.` : `Utkast ${result.imported.version} av ${result.imported.key} är importerat. Granska och prova det innan du publicerar.`);
    } catch (cause) { notify((cause as Error).message, true); } finally { if (file.current) file.current.value = ""; }
  };
  const draftOf = (template: Template) => template.versions.find((item) => item.status === "draft");
  const act = (action: "publish" | "retire" | "delete", question: ConfirmOptions, done?: BulkDone) => list.run({ confirm, question, done, noun: ["koppling", "kopplingar"],
    work: (ids) => removeEach(ids, (templateId) => post({ action, templateId })) });
  // One at a time: a published version is never changed, so each is read before it goes out.
  const publishMarked = () => act("publish", { title: `Publicera ${marked[0]!.name}?`, message: `Version ${draftOf(marked[0]!)?.version ?? ""} blir den som företagen slår på. En publicerad version ändras aldrig; nästa ändring blir en ny version.`, confirmLabel: "Publicera" }, ["publicerad", "publicerade"]);
  const retireMarked = () => act("retire", marked.length === 1
    ? { title: `Dra tillbaka ${marked[0]!.name}?`, message: `Inget företag kan slå på den längre, och den stängs av hos ${marked[0]!.companies} företag. Deras nycklar ligger kvar tills de tar bort dem.`, confirmLabel: "Dra tillbaka", tone: "danger" }
    : { title: `Dra tillbaka ${marked.length} kopplingar?`, message: "Inget företag kan slå på dem längre, och de stängs av hos företagen som använder dem. Företagens nycklar ligger kvar tills de tar bort dem.", list: names, confirmLabel: "Dra tillbaka", tone: "danger" }, ["tillbakadragen", "tillbakadragna"]);
  const removeMarked = () => act("delete", marked.length === 1
    ? { title: `Ta bort ${marked[0]!.name}?`, message: "Utkastet har aldrig publicerats och tas bort helt.", confirmLabel: "Ta bort", tone: "danger" }
    : { title: `Ta bort ${marked.length} kopplingar?`, message: "Utkasten har aldrig publicerats och tas bort helt.", list: names, confirmLabel: "Ta bort", tone: "danger" });
  const retired = marked.some((item) => item.status === "retired") ? "Kopplingen är tillbakadragen." : null;
  const marksHead = listMarksHead({ marks: list.marks, testId: "connector-templates", actions: <>
    <MarkedButton icon={Pencil} reason={markOne(marked.length, "en koppling") ?? retired} busy={list.busy} onClick={() => setEditing(marked[0]!)} testId="connector-templates-edit-marked">Redigera</MarkedButton>
    <MarkedButton icon={Send} reason={markOne(marked.length, "en koppling", "publicera") ?? retired ?? (draftOf(marked[0]!) ? null : "Kopplingen har inget utkast att publicera.")} busy={list.busy} onClick={() => void publishMarked()} testId="connector-templates-publish-marked">Publicera</MarkedButton>
    <MarkedButton icon={Undo2} reason={!marked.length ? markFirst("kopplingar") : marked.some((item) => item.status !== "published") ? "Bara publicerade kopplingar går att dra tillbaka." : null} busy={list.busy} onClick={() => void retireMarked()} testId="connector-templates-retire-marked">Dra tillbaka</MarkedButton>
    {marked.length ? <ExportMenu size="sm" disabled={list.busy} testId="connector-templates-export-marked" title={marked.length === 1 ? `Exportera ${marked[0]!.name}` : `Exportera ${marked.length} kopplingar`}
      description={`${marked.length === 1 ? "Kopplingens senaste version som en JSON-fil" : "Kopplingarnas senaste versioner, en JSON-fil för varje"}, utan företagsdata och utan nycklar. Går att importera igen med Importera.`}
      formats={[{ id: "connector-template-json", label: "JSON", icon: FileJson, primary: true, run: exportMarked }]} />
      : <MarkedButton icon={FileDown} reason={markFirst("kopplingar")} onClick={() => undefined} testId="connector-templates-export-marked">Exportera</MarkedButton>}
    <MarkedButton danger reason={!marked.length ? markFirst("kopplingar") : marked.some((item) => item.status !== "draft") ? "Bara kopplingar som aldrig har publicerats går att ta bort." : null} busy={list.busy} onClick={() => void removeMarked()} testId="connector-templates-remove-marked">Ta bort</MarkedButton>
  </> });
  return <Panel icon={Blocks} title="Kopplingsbiblioteket" description="Kopplingar till andra system som företagen kan slå på under Inställningar › Kopplingar › Fler kopplingar."
    actions={<>
      <Button type="button" variant="outline" size="sm" disabled={!templates} onClick={() => file.current?.click()} data-testid="connector-template-import"><Upload />Importera</Button>
      <input ref={file} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => void importFile(event.target.files?.[0])} data-testid="connector-template-file" />
      <Button type="button" size="sm" disabled={!templates} onClick={() => setEditing("new")} data-testid="connector-template-new"><Plus />Ny koppling</Button>
    </>}>
    {confirmElement}
    <div data-testid="connector-templates">
      {!templates ? <RowsSkeleton rows={1} dense label="Hämtar kopplingarna…" />
        : !templates.length ? <Empty compact title="Inga kopplingar ännu" description="En ny koppling börjar med ett exempel utan riktiga adresser." />
        : <div className="rounded-lg border">{marksHead}<ul className="divide-y">{templates.map((template) => {
          const draft = draftOf(template);
          return <li key={template.id} className="flex items-center pr-3 text-sm" data-testid="connector-template" data-key={template.key}>
            <MarkBox marks={list.marks} id={template.id} name={template.name} />
            <div className="min-w-0 flex-1 pb-2 pl-1 [overflow-wrap:anywhere]">
              <div className="flex flex-wrap items-center gap-x-2">{template.status === "retired" ? <span className="flex min-h-11 items-center font-medium">{template.name}</span>
                : <button type="button" className="min-h-11 text-left font-medium hover:text-primary" onClick={() => setEditing(template)} data-testid="connector-template-edit">{template.name}</button>}
                <Badge variant="outline" className={indicatorBadge(STATUS_TONE[template.status])}>{TEMPLATE_STATUS_LABEL[template.status]}{template.publishedVersion ? ` v${template.publishedVersion}` : ""}</Badge>
                {draft && template.status !== "draft" ? <Badge variant="outline">Utkast v{draft.version}</Badge> : null}
                {draft && DRAFT_BY[draft.createdVia] ? <Badge variant="outline" className={indicatorBadge("warning")} data-testid="connector-template-made-by">{DRAFT_BY[draft.createdVia]}</Badge> : null}</div>
              <p className="text-xs text-muted-foreground">{CATEGORY_LABEL[template.category] ?? template.category} · {template.key} · {template.companies} företag</p>
            </div>
          </li>;
        })}</ul></div>}
    </div>
    {editing ? <TemplateEditor template={editing === "new" ? null : editing} notify={notify} onClose={() => setEditing(null)}
      onSaved={(next) => { setTemplates(next); setEditing(null); }} /> : null}
  </Panel>;
}

/** The editor: name, kind and description, the definition as JSON, and a test with values used for that call only. */
function TemplateEditor({ template, notify, onClose, onSaved }: { template: Template | null; notify: Notify; onClose: () => void; onSaved: (templates: Template[]) => void }) {
  const newest = template?.versions[0] ?? null;
  const [key, setKey] = useState("");
  const [name, setName] = useState(template?.name ?? "");
  const [category, setCategory] = useState<ConnectorCategory>(template?.category ?? "other");
  const [description, setDescription] = useState(template?.description ?? "");
  const [definition, setDefinition] = useState(newest ? pretty(newest.definition) : "");
  const [testValues, setTestValues] = useState<Record<string, string>>({});
  const [result, setResult] = useState<TestResult | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const fields = useMemo(() => {
    try { return ((JSON.parse(definition) as { fields?: { id: string; label: string; kind: string }[] }).fields ?? []).filter((item) => item && typeof item.id === "string"); } catch { return []; }
  }, [definition]);
  const parsed = () => { try { return JSON.parse(definition) as unknown; } catch { throw new Error("Definitionen är inte giltig JSON."); } };
  const label = "field-label text-xs font-medium";
  const save = async () => {
    setBusy(true); setProblems([]);
    try {
      if (!template) {
        const made = await api<{ templateId: string; templates: Template[] }>("/api/superadmin/connectors", { method: "POST", body: JSON.stringify({ action: "create", key, name, category, description }) });
        notify("Kopplingen är skapad med ett exempel. Ändra definitionen och spara utkastet.");
        onSaved(made.templates);
        return;
      }
      const check = await api<{ ok: boolean; problems: string[] }>("/api/superadmin/connectors", { method: "POST", body: JSON.stringify({ action: "validate", definition: parsed() }) });
      if (!check.ok) { setProblems(check.problems); return; }
      const saved = await api<{ version: number; templates: Template[] }>("/api/superadmin/connectors", { method: "POST", body: JSON.stringify({ action: "save_draft", templateId: template.id, name, category, description, definition: parsed() }) });
      notify(`Utkast ${saved.version} är sparat. Publicera det från listan när det är provat.`);
      onSaved(saved.templates);
    } catch (cause) { setProblems([(cause as Error).message]); } finally { setBusy(false); }
  };
  // Kontrollera tries the newest saved version (the draft when there is one): save first, then try.
  const test = async () => {
    if (!template) return;
    setBusy(true); setResult(null);
    try {
      const settings: Record<string, string> = {};
      const secrets: Record<string, string> = {};
      for (const field of fields) { const value = testValues[field.id]?.trim(); if (value) (field.kind === "secret" ? secrets : settings)[field.id] = value; }
      setResult((await api<{ result: TestResult }>("/api/superadmin/connectors", { method: "POST", body: JSON.stringify({ action: "test", templateId: template.id, settings, secrets }) })).result);
    } catch (cause) { notify((cause as Error).message, true); } finally { setBusy(false); }
  };
  const dirty = !template ? Boolean(key || name) : name !== template.name || category !== template.category || description !== template.description || definition !== (newest ? pretty(newest.definition) : "");
  return <DialogPage pageKey="koppling" size="page" open onOpenChange={(next) => { if (!next) onClose(); }} title={template ? `Redigera ${template.name}` : "Ny koppling"} panelTitle="Koppling"
    description="Grundadress (bara https), inloggning (nyckel eller OAuth 2), fälten som företaget fyller i, anropen och hur svarets fält hör ihop med Workflows fält. Hemliga fält används bara i inloggningen. Inga uttryck eller skript.">
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save(); }} data-testid="connector-template-editor">
      {!template ? <div className="grid gap-1.5"><label htmlFor="connector-key" className={label}>Kortnamn (a–z, siffror och -, ändras aldrig)</label>
        <Input id="connector-key" value={key} maxLength={48} onChange={(event) => setKey(event.target.value.toLowerCase())} data-testid="connector-template-key" /></div> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5"><label htmlFor="connector-name" className={label}>Namn</label>
          <Input id="connector-name" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} data-testid="connector-template-name" /></div>
        <div className="grid gap-1.5"><label htmlFor="connector-category" className={label}>Kategori</label>
          <select id="connector-category" className="form-select" value={category} onChange={(event) => setCategory(event.target.value as ConnectorCategory)} data-testid="connector-template-category">
            {CONNECTOR_CATEGORIES.map((item) => <option key={item} value={item}>{CATEGORY_LABEL[item]}</option>)}
          </select></div>
      </div>
      <div className="grid gap-1.5"><label htmlFor="connector-description" className={label}>Beskrivning (visas för företagen)</label>
        <Input id="connector-description" value={description} maxLength={500} onChange={(event) => setDescription(event.target.value)} data-testid="connector-template-description" /></div>
      {template ? <>
        {newest?.status === "draft" && DRAFT_BY[newest.createdVia] ? <p role="note" className="notice text-sm" data-testid="connector-template-made-by-note">{DRAFT_BY[newest.createdVia]}. Granska adressen, inloggningen och varje anrop, och prova det, innan du publicerar. När du sparar blir utkastet ditt.</p> : null}
        <div className="grid gap-1.5"><label htmlFor="connector-definition" className={label}>Definition (JSON){newest ? ` – version ${newest.version}${newest.status === "published" ? ", publicerad: sparas som ny version" : ", utkast"}` : ""}</label>
          <textarea id="connector-definition" className="form-textarea min-h-64 font-mono text-xs" spellCheck={false} value={definition} onChange={(event) => setDefinition(event.target.value)} data-testid="connector-template-definition" /></div>
        <section className="space-y-3 rounded-lg border p-3" aria-label="Prova" data-testid="connector-template-test">
          <p className="text-sm font-medium">Prova den senast sparade versionen</p>
          <p className="text-xs text-muted-foreground">Värdena används bara för det här anropet. De sparas inte och skrivs inte i någon logg. Bara anrop som läser (GET) kan provas. Med OAuth 2 (klientuppgifter) hämtas en åtkomst för provet och kastas sedan.</p>
          {fields.length ? <div className="grid gap-3 sm:grid-cols-2">{fields.map((field) => <div key={field.id} className="grid gap-1.5">
            <label htmlFor={`connector-test-${field.id}`} className={label}>{field.label}</label>
            <Input id={`connector-test-${field.id}`} type={field.kind === "secret" ? "password" : "text"} autoComplete="off" value={testValues[field.id] ?? ""} onChange={(event) => setTestValues((current) => ({ ...current, [field.id]: event.target.value }))} />
          </div>)}</div> : null}
          <Button type="button" variant="outline" size="sm" disabled={busy} disabledReason={dirty ? "Spara utkastet först." : null} onClick={() => void test()} data-testid="connector-template-check"><Stethoscope />Kontrollera</Button>
          {result ? <div role="status" className="space-y-1 text-xs" data-testid="connector-template-result">
            <p className={result.ok ? "text-emerald-700 dark:text-emerald-300" : "text-danger"}>{result.message} ({result.durationMs} ms)</p>
            {result.preview ? <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded border bg-muted/40 p-2 font-mono [overflow-wrap:anywhere]">{result.preview}</pre> : null}
          </div> : null}
        </section>
      </> : null}
      {problems.length ? <ul role="alert" className="notice list-disc space-y-0.5 pl-5 text-destructive" data-testid="connector-template-problems">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul> : null}
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: template ? "Spara utkastet" : "Skapa kopplingen", type: "submit", disabled: busy || !dirty, disabledReason: !name.trim() ? "Skriv ett namn först." : null, testId: "connector-template-save" }} />
    </form>
  </DialogPage>;
}
