import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demoTemplateOf } from "../lib/demo";
import { bankTemplates } from "../lib/workflow/template-bank";

/**
 * A template from Mallar is changed in the demo's Skapa formulär (2026-12-24), the only editor there is: /api/forms/admin is
 * answered in the browser, a change saves itself there, and nothing reaches the server.
 */
type Answer = { status: number; json: Record<string, unknown> };
async function demo() {
  const { handleDemoRequest, setDemoUser, demoDatabase } = await import("../features/demo/demo-backend");
  const call = async (method: string, path: string, body?: unknown): Promise<Answer> => {
    const response = await handleDemoRequest(method, new URL(path, "http://localhost"), body === undefined ? null : JSON.stringify(body));
    return { status: response.status, json: await response.json() as Record<string, unknown> };
  };
  return { call, setDemoUser, demoDatabase };
}

test("every template opens, is saved as the visitor's version, changed, listed and taken back to the original", async () => {
  const { call, setDemoUser, demoDatabase } = await demo();
  const { demoFormsChanged } = await import("../features/demo/demo-forms");
  setDemoUser("demo-elna");
  for (const template of bankTemplates()) {
    const opened = await call("GET", `/api/forms/admin?original=${template.form.id}`);
    assert.equal(opened.status, 200, template.slug);
    const original = opened.json.original as { meta: { name: string }; document: unknown; copyId: string | null };
    assert.equal(original.copyId, null);
    assert.equal(demoFormsChanged(demoDatabase()), false);
    const created = await call("POST", "/api/forms/admin", { action: "create", ...original.meta, name: "Vår mall", document: original.document, baseTemplateId: template.form.id });
    assert.equal(created.status, 200, JSON.stringify(created.json));
    const id = String(created.json.id);
    assert.equal(id, `demo-mall-${template.slug}`);
    assert.equal(demoTemplateOf(new URLSearchParams({ form: id })), template.slug, "the address still says which template it is");
    assert.equal(demoTemplateOf(new URLSearchParams({ original: template.form.id })), template.slug);
    assert.equal(demoFormsChanged(demoDatabase()), true);
    assert.equal((await call("POST", "/api/forms/admin", { action: "save", id, draftRevision: 1, ...original.meta, name: "Vår andra mall", document: original.document, autosave: true })).json.draftRevision, 2);
    assert.equal((await call("POST", "/api/forms/admin", { action: "save", id, draftRevision: 1, ...original.meta, document: original.document })).status, 409);
    const detail = (await call("GET", `/api/forms/admin?id=${id}`)).json.template as { meta: { name: string }; draftRevision: number; base: { id: string } };
    assert.deepEqual([detail.meta.name, detail.draftRevision, detail.base.id], ["Vår andra mall", 2, template.form.id]);
    assert.equal(((await call("GET", `/api/forms/admin?original=${template.form.id}`)).json.original as { copyId: string }).copyId, id);
    assert.equal(((await call("GET", "/api/forms/admin?page=0&q=andra")).json.templates as unknown[]).length, 1);
    assert.equal((await call("POST", "/api/forms/admin", { action: "reset_to_original", id })).status, 200);
    // After a reload the memory is empty: the same address opens the template as it is.
    const again = (await call("GET", `/api/forms/admin?id=${id}`)).json.template as { meta: { name: string } };
    assert.equal(again.meta.name, original.meta.name);
    assert.equal(demoFormsChanged(demoDatabase()), false);
    await call("POST", "/api/forms/admin", { action: "delete", id });
  }
});

test("a form of the visitor's own can be made, and what the demo does not have is refused plainly", async () => {
  const { call, setDemoUser } = await demo();
  setDemoUser("demo-elna");
  assert.deepEqual((await call("GET", "/api/forms/admin?resume=1")).json, { id: null });
  assert.equal(((await call("GET", "/api/forms/admin?originals=1")).json.originals as unknown[]).length, bankTemplates().length, "only the public templates");
  for (const path of ["/api/forms/admin?id=demo-mall-kontroll", "/api/forms/admin?id=finns-inte", "/api/forms/admin?original=hintek-isolationsmatning-ebr"]) assert.equal((await call("GET", path)).status, 404, path);
  const { form } = bankTemplates()[0];
  const id = (await call("POST", "/api/forms/admin", { action: "create", ...form.meta, name: "Eget formulär", document: form.document })).json.id;
  assert.match(String(id), /^demo-form-\d+$/);
  assert.equal((await call("POST", "/api/forms/admin", { action: "publish", id, draftRevision: 1 })).status, 403);
  assert.equal((await call("GET", `/api/forms/admin?export=${id}`)).status, 403);
  // Someone without Bygga formulär is refused, as on the server.
  const { demoDatabase } = await demo();
  const member = demoDatabase().users.find((user) => user.role !== "ADMIN")!;
  setDemoUser(member.id);
  assert.equal((await call("GET", "/api/forms/admin?originals=1")).status, 403);
  setDemoUser("demo-elna");
});

test("a public template never brings the ready-made blocks of Kontroll with it, and the demo leaves this device's storage alone", async () => {
  const { FieldRibbon } = await import("../features/workflow/form-builder/library");
  const ribbon = (plain: boolean) => renderToStaticMarkup(h(FieldRibbon, { plain, onAdd: () => undefined }));
  assert.ok(ribbon(false).includes("block-kfid_") && !ribbon(true).includes("block-kfid_"));
  const builder = readFileSync("features/workflow/form-builder/index.tsx", "utf8");
  assert.equal(builder.match(/<(?:FieldRibbon|StepEditor|FieldSheetButton) [^>]*?plain=\{publicTemplate\}/g)?.length, 3);
  assert.match(builder, /useFormDraft\(\{ confirm, recovery: !demo \}\)/);
  assert.match(readFileSync("features/kfid/workspace.tsx", "utf8"), /<FormBuilder demo=\{demo\}/);
});
