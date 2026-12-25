import { demoTemplateCopyId, demoTemplateOfCopy } from "@/lib/demo";
import { formDocumentSchema, type FormDocument } from "@/lib/workflow/form-document";
import { formMetaSchema, type FormMeta } from "@/lib/workflow/form-publish";
import { mayBuildFormsWith, type WorkflowPermissionProfile } from "@/lib/workflow/permissions";
import { bankTemplate, bankTemplates, type BankTemplate } from "@/lib/workflow/template-bank";
import type { TemplateDetail } from "@/features/workflow/form-builder/use-form-draft";
import { DEMO_COMPANY, type DemoDatabase } from "./demo-data";

/**
 * Skapa formulär i demot (2026-12-24: a template from Mallar is changed here, never on the public page): /api/forms/admin
 * answered from this browser's memory in the server's shape, so a change saves itself as in Workflow. Nothing is sent or kept: it is
 * gone when the page is reloaded or the demo is left. Publishing, importing and downloading the form file need the server and are refused.
 */
export class DemoFormsError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
type Context = { db: DemoDatabase; user: { id: string; name: string; permissions: WorkflowPermissionProfile }; admin: boolean; now: Date };
type Request = { method: string; url: URL; body: unknown };
type Row = { id: string; meta: FormMeta; document: FormDocument; revision: number; updatedAt: string; base: BankTemplate | null };

const stores = new WeakMap<DemoDatabase, Map<string, Row>>();
const storeOf = (ctx: Context) => {
  let store = stores.get(ctx.db);
  if (!store) stores.set(ctx.db, store = new Map());
  return store;
};
const templateOfForm = (id: unknown) => bankTemplates().find((item) => item.form.id === id) ?? null;
const NOT_FOUND = "Formuläret hittades inte.";

/** The visitor's version, also after a reload emptied the memory: the address still names the template, so it opens as the original is. */
function find(ctx: Context, id: string): Row {
  const store = storeOf(ctx);
  const found = store.get(id);
  if (found) return found;
  const slug = demoTemplateOfCopy(id);
  const base = slug ? bankTemplate(slug) : null;
  if (!base) throw new DemoFormsError(404, NOT_FOUND);
  const row: Row = { id, meta: base.form.meta, document: base.form.document, revision: 1, updatedAt: ctx.now.toISOString(), base };
  store.set(id, row);
  return row;
}

const baseOf = (row: Row): TemplateDetail["base"] => (row.base ? { id: row.base.form.id, name: row.base.name, version: 1, latest: 1, updated: false } : null);
const detailOf = (ctx: Context, row: Row): TemplateDetail => ({
  id: row.id, status: "DRAFT", publishedVersion: null, draftRevision: row.revision, hasDraftChanges: true, updatedAt: row.updatedAt, meta: row.meta, draft: row.document, publisher: DEMO_COMPANY,
  versions: [], events: [{ id: `${row.id}-skapad`, action: "CREATED", summary: `Formuläret ${row.meta.name} skapades`, actorName: ctx.user.name, createdAt: row.updatedAt }], latest: null, base: baseOf(row), promotion: null,
});
const readForm = (body: Record<string, unknown>) => {
  const meta = formMetaSchema.safeParse(body);
  const document = formDocumentSchema.safeParse(body.document);
  if (!meta.success || !document.success) throw new DemoFormsError(400, "Formuläret kunde inte sparas. Kontrollera uppgifterna.");
  return { meta: meta.data, document: document.data };
};

/** One request to /api/forms/admin; `refused` is what the demo says about what it does not have. */
export function demoForms(ctx: Context, request: Request, refused: string): unknown {
  if (!mayBuildFormsWith({ admin: ctx.admin, workflowPermissions: ctx.user.permissions, cloud: true })) throw new DemoFormsError(403, "Du saknar behörighet för den här åtgärden.");
  const store = storeOf(ctx);
  if (request.method === "GET") {
    const params = request.url.searchParams;
    if (params.has("export") || params.has("exportable")) throw new DemoFormsError(403, refused);
    if (params.has("resume")) return { id: null };
    if (params.has("originals")) return { originals: bankTemplates().filter((item) => !store.has(demoTemplateCopyId(item.slug)))
      .map(({ form }) => ({ id: form.id, name: form.meta.name, displayName: form.meta.displayName, description: form.meta.description, icon: form.meta.icon, color: form.meta.color, publishedVersion: 1 })) };
    const original = params.get("original");
    if (original) {
      const template = templateOfForm(original);
      if (!template) throw new DemoFormsError(404, NOT_FOUND);
      const copyId = demoTemplateCopyId(template.slug);
      return { original: { id: template.form.id, version: 1, meta: template.form.meta, document: template.form.document, copyId: store.has(copyId) ? copyId : null } };
    }
    const id = params.get("id");
    if (id) return { template: detailOf(ctx, find(ctx, id)), issues: [] };
    const query = (params.get("q") ?? "").trim().toLowerCase();
    const status = params.get("status");
    const rows = status && status !== "DRAFT" ? [] : [...store.values()].filter((row) => row.meta.name.toLowerCase().includes(query)).reverse();
    return { hintekLibrary: false, total: rows.length, page: 0, hasMore: false, templates: rows.map((row) => ({ ...row.meta, id: row.id, status: "DRAFT", publishedVersion: null, draftRevision: row.revision, hasDraftChanges: true, updatedAt: row.updatedAt, publisher: DEMO_COMPANY, protocols: 0 })) };
  }
  const body = (request.body ?? {}) as Record<string, unknown>;
  const updatedAt = ctx.now.toISOString();
  if (body.action === "create") {
    const base = body.baseTemplateId === undefined ? null : templateOfForm(body.baseTemplateId);
    if (body.baseTemplateId !== undefined && !base) throw new DemoFormsError(404, NOT_FOUND);
    const id = base ? demoTemplateCopyId(base.slug) : `demo-form-${++ctx.db.sequence}`;
    if (store.has(id)) throw new DemoFormsError(409, "Ert företag har redan en egen version av formuläret. Öppna den under Mina formulär.");
    store.set(id, { id, ...readForm(body), revision: 1, updatedAt, base });
    return { id, draftRevision: 1, updatedAt, issues: [] };
  }
  if (body.action === "save") {
    const row = find(ctx, String(body.id));
    if (body.draftRevision !== row.revision) throw new DemoFormsError(409, "Formuläret har ändrats i en annan flik.");
    Object.assign(row, readForm(body), { revision: row.revision + 1, updatedAt });
    return { draftRevision: row.revision, updatedAt, issues: [] };
  }
  if (body.action === "reset_to_original" || body.action === "delete") {
    if (!store.delete(String(body.id))) throw new DemoFormsError(404, NOT_FOUND);
    return { ok: true };
  }
  throw new DemoFormsError(403, refused);
}

/** Whether the visitor has a version of a template that differs from the original (Tillbaka till mallen asks before it is lost). */
export function demoFormsChanged(db: DemoDatabase): boolean {
  return [...(stores.get(db)?.values() ?? [])].some((row) => !row.base || JSON.stringify([row.meta, row.document]) !== JSON.stringify([row.base.form.meta, row.base.form.document]));
}
