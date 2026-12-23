import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFreshAuth } from "@/lib/auth/fresh-auth";
import { seesServerKeys } from "@/lib/integrations/server-keys-access";
import { ApiError, body, checkOrigin, context, failure, type Context } from "@/lib/kfid/server";
import { CONNECTOR_CATEGORIES } from "@/lib/integrations/engine/categories";
import { parseDefinition } from "@/lib/integrations/engine/definition";
import { createTemplate, deleteDraftTemplate, listTemplates, parseTemplateMeta, publishDraft, retireTemplate, saveDraft, testTemplate } from "@/lib/integrations/engine/store";
import { exportTemplate, importTemplate } from "@/lib/integrations/engine/transfer";

/**
 * Installation › Tjänster och nycklar › Kopplingsbiblioteket (#77, 2026-12-18 and 2026-12-19): only the superadmin in
 * the installation's own organization builds, tests and publishes connections (templates). A company admin, a superadmin acting in a
 * customer company, Workflow AI, MCP and API keys are refused – the keys also by the spärrlista (/api/superadmin is the platform's).
 * Every change needs the app's Origin; publishing and pulling back also a fresh sign-in, because they change what every company runs.
 * The values typed for a test are used for that call only: never stored, never logged.
 * Del 2 (2026-12-20): a connection can be exported as a JSON file (its definition and names – never a company, a key or a log)
 * and a file imported as a draft, validated like every draft and never published by the import (lib/integrations/engine/transfer.ts).
 */
export const OWNER_ONLY = "Kopplingsbiblioteket sköts bara av installationens superadmin.";

async function owner(): Promise<Context> {
  const ctx = await context({ skipLegal: true });
  if (ctx.integration) throw new ApiError(403, OWNER_ONLY);
  if (!seesServerKeys(ctx)) throw new ApiError(403, OWNER_ONLY);
  return ctx;
}

export async function GET() {
  try {
    await owner();
    return NextResponse.json({ templates: await listTemplates(), categories: CONNECTOR_CATEGORIES }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

const id = z.string().min(1).max(64);
const values = z.record(z.string().max(64), z.string().max(4_000)).optional();
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), key: z.string(), name: z.string(), category: z.string().optional(), description: z.string().optional() }).strict(),
  z.object({ action: z.literal("save_draft"), templateId: id, name: z.string(), category: z.string(), description: z.string().optional(), definition: z.unknown() }).strict(),
  z.object({ action: z.literal("validate"), definition: z.unknown() }).strict(),
  z.object({ action: z.literal("publish"), templateId: id }).strict(),
  z.object({ action: z.literal("retire"), templateId: id }).strict(),
  z.object({ action: z.literal("delete"), templateId: id }).strict(),
  z.object({ action: z.literal("test"), templateId: id, version: z.number().int().min(1).optional(), operationId: z.string().max(40).optional(), settings: values, secrets: values, input: values }).strict(),
  z.object({ action: z.literal("export"), templateId: id, version: z.number().int().min(1).optional() }).strict(),
  z.object({ action: z.literal("import"), file: z.unknown() }).strict(),
]);

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const ctx = await owner();
    const input = command.parse(await body(request));
    const actor = { userId: ctx.user.id, organizationId: ctx.organizationId };
    if (input.action === "validate") {
      const parsed = parseDefinition(input.definition);
      return NextResponse.json(parsed.ok ? { ok: true, problems: [] } : { ok: false, problems: parsed.problems });
    }
    if (input.action === "test") {
      const result = await testTemplate(input.templateId, { version: input.version, operationId: input.operationId, values: { settings: input.settings ?? {}, secrets: input.secrets ?? {}, input: input.input ?? {} } });
      return NextResponse.json({ result });
    }
    if (input.action === "create") {
      const templateId = await createTemplate(actor, parseTemplateMeta(input));
      return NextResponse.json({ templateId, templates: await listTemplates() });
    }
    if (input.action === "save_draft") {
      const { name, category, description } = parseTemplateMeta({ ...input, key: "x" });
      const version = await saveDraft(actor, input.templateId, { meta: { name, category, description }, definition: input.definition, via: "person" });
      return NextResponse.json({ version, templates: await listTemplates() });
    }
    if (input.action === "export") return NextResponse.json(await exportTemplate(input.templateId, input.version), { headers: { "Cache-Control": "no-store" } });
    if (input.action === "import") {
      const imported = await importTemplate(actor, input.file);
      return NextResponse.json({ imported, templates: await listTemplates() });
    }
    // Publishing and pulling back change what every company runs: a person, freshly signed in.
    await requireFreshAuth(ctx.user.id, ctx.auth);
    if (input.action === "publish") await publishDraft(actor, input.templateId);
    else if (input.action === "retire") await retireTemplate(actor, input.templateId);
    else await deleteDraftTemplate(actor, input.templateId);
    return NextResponse.json({ templates: await listTemplates() });
  } catch (error) {
    return failure(error);
  }
}
