import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ApiError, requireAdmin, requireCloudStorage, requireCloudWriteAccess, type Context } from "@/lib/kfid/server";
import { visibleFormsWhere } from "@/lib/kfid/form-scope";
import { RISK_FORM_ID } from "./builtin-originals";
import { riskCheckOf } from "./risk-step";
import {
  drawForStep, knownRiskQuestions, riskBankFor, riskBankSchema, riskDrawSchema, riskQuestionSettingsOf, riskQuestionsView, riskStepOffFor, storedRiskQuestionSettings,
  type RiskQuestion, type RiskQuestionSettings,
} from "./risk-questions";

/**
 * Riskfrågor in Cloud (2026-11-30): the company's settings in WorkspaceSettings.profile.riskQuestions (no migration;
 * work-profile's keepWorkAreas carries it over every save of the company's details), the bank a risk step draws from and the
 * admin's changes. Everything is read and written within the caller's company; the routes check session, membership, role,
 * Cloud write access and Origin first.
 */
type Db = Prisma.TransactionClient | typeof prisma;
const profileOf = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

export async function readRiskQuestionSettings(organizationId: string, db: Db = prisma): Promise<RiskQuestionSettings> {
  const row = await db.workspaceSettings.findUnique({ where: { organizationId }, select: { profile: true } });
  return riskQuestionSettingsOf(profileOf(row?.profile).riskQuestions);
}

/** Every question the company knows, for checking the questions a save says it asked. */
export async function loadKnownRiskQuestions(organizationId: string, db: Db = prisma) {
  return knownRiskQuestions(await readRiskQuestionSettings(organizationId, db));
}

/** A form's family (the Workflow original's id also for the company's version of it), read within the company; the id itself when unknown. */
export async function riskFormFamily(organizationId: string, templateId: string | null | undefined, db: Db = prisma): Promise<string | null> {
  if (!templateId) return null;
  const template = await db.formTemplate.findFirst({ where: { id: templateId, ...visibleFormsWhere(organizationId) }, select: { id: true, baseTemplateId: true } });
  return template ? template.baseTemplateId ?? template.id : templateId;
}

const templateIdOf = (task: { formTemplateId?: string | null; data: unknown }) => {
  const details = task.data && typeof task.data === "object" ? (task.data as { details?: { templateId?: unknown } }).details : undefined;
  return task.formTemplateId ?? (typeof details?.templateId === "string" ? details.templateId : null);
};

/**
 * The questions to ask in one risk step: a check that has its list keeps it; otherwise the draw from the step's bank – a
 * protocol's form's own bank, for a work order the first of its tasks' forms with one (then `hintTemplateId`, the form of a
 * task being opened in it), else the company's default – the same every time for the same step (seeded by its id).
 */
export async function riskQuestionsForStep(organizationId: string, step: { id?: string | null; kind: string; formTemplateId?: string | null; data: unknown } | null, options: { hintTemplateId?: string | null; seed?: string | null } = {}, db: Db = prisma): Promise<RiskQuestion[]> {
  const check = step ? riskCheckOf(step.data) : null;
  if (check?.questions?.length) return check.questions;
  const settings = await readRiskQuestionSettings(organizationId, db);
  const templates: (string | null)[] = [];
  if (step?.kind === "FORM") templates.push(templateIdOf(step));
  if (step?.kind === "WORK_ORDER" && step.id) {
    const tasks = await db.workflowTask.findMany({ where: { organizationId, workOrderId: step.id, kind: "FORM", status: { not: "CANCELLED" } }, orderBy: { createdAt: "asc" }, select: { formTemplateId: true }, take: 50 });
    templates.push(...tasks.map((task) => task.formTemplateId));
  }
  templates.push(options.hintTemplateId ?? null);
  const families: (string | null)[] = [];
  for (const templateId of templates) if (templateId && Object.keys(settings.banks).length) families.push(await riskFormFamily(organizationId, templateId, db));
  const { questions } = riskBankFor(settings, families);
  return drawForStep(questions, settings.draw, step?.id || options.seed || "new");
}

/**
 * Ingen riskbedömning (2026-11-30): whether the company has turned the risk step off for this task – a protocol of a form it
 * chose, or a work order whose every open task is such a protocol (a work order without tasks keeps its step). One read of the
 * settings, and nothing more for a company that has turned nothing off.
 */
export async function riskStepOffForTask(organizationId: string, task: { id?: string | null; kind: string; formTemplateId?: string | null; data: unknown }, db: Db = prisma): Promise<boolean> {
  const settings = await readRiskQuestionSettings(organizationId, db);
  if (!settings.off.length) return false;
  const families = new Map<string, string | null>();
  const off = async (templateId: string | null) => {
    if (!templateId) return false;
    if (!families.has(templateId)) families.set(templateId, await riskFormFamily(organizationId, templateId, db));
    return riskStepOffFor(settings, families.get(templateId));
  };
  if (task.kind === "FORM") return off(templateIdOf(task));
  if (task.kind !== "WORK_ORDER" || !task.id) return false;
  const tasks = await db.workflowTask.findMany({ where: { organizationId, workOrderId: task.id, status: { not: "CANCELLED" } }, select: { kind: true, formTemplateId: true, data: true }, take: 200 });
  if (!tasks.length) return false;
  for (const item of tasks) if (item.kind !== "FORM" || !(await off(templateIdOf(item)))) return false;
  return true;
}

/** The page's view: the draw, the default bank (and whether it is Workflow's), the task types with their own bank and the forms to choose from. */
export async function riskQuestionsPage(ctx: Context) {
  requireCloudStorage(ctx);
  requireAdmin(ctx);
  const settings = await readRiskQuestionSettings(ctx.organizationId);
  // Workflow's published forms and every form of the company's own (a draft too: the form editor links here before publishing).
  const forms = await prisma.formTemplate.findMany({ where: { OR: [{ organizationId: null, status: "PUBLISHED" }, { organizationId: ctx.organizationId }] }, select: { id: true, baseTemplateId: true, name: true, displayName: true, organizationId: true }, orderBy: { name: "asc" }, take: 500 });
  // One row per family: the company's own version names it before Workflow's original. The risk assessment form has no step.
  const families = new Map<string, string>();
  for (const form of [...forms].sort((a, b) => Number(Boolean(b.organizationId)) - Number(Boolean(a.organizationId)))) {
    const family = form.baseTemplateId ?? form.id;
    if (family === RISK_FORM_ID || families.has(family)) continue;
    families.set(family, form.displayName || form.name);
  }
  return riskQuestionsView(settings, [...families].map(([family, name]) => ({ family, name })), ctx.admin);
}

const adminWrite = async (ctx: Context) => { requireCloudStorage(ctx); requireAdmin(ctx); await requireCloudWriteAccess(ctx); };

/** Changes the settings in one transaction (the company's row locked, as the other profile writers do) and logs what changed. */
async function changeSettings(ctx: Context, change: (settings: RiskQuestionSettings) => RiskQuestionSettings, detail: string) {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Organization" WHERE id=${ctx.organizationId} FOR UPDATE`;
    const row = await tx.workspaceSettings.findUnique({ where: { organizationId: ctx.organizationId }, select: { profile: true } });
    const profile = profileOf(row?.profile);
    const next = change(riskQuestionSettingsOf(profile.riskQuestions));
    const saved = { ...profile, riskQuestions: storedRiskQuestionSettings(next) } as Prisma.InputJsonObject;
    const organization = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { name: true } });
    await tx.workspaceSettings.upsert({ where: { organizationId: ctx.organizationId }, create: { organizationId: ctx.organizationId, companyName: organization.name, contactEmail: "", profile: saved }, update: { profile: saved } });
    await tx.administrationEvent.create({ data: { actorId: ctx.user.id, organizationId: ctx.organizationId, action: "risk_questions", detail: detail.slice(0, 300) } });
  });
}

/** A form family the company can see (its own or Workflow's), with its name; refused otherwise. */
async function knownFamily(ctx: Context, family: string): Promise<string> {
  if (family === RISK_FORM_ID) throw new ApiError(422, "Riskbedömningen har inget eget riskbedömningssteg.");
  const form = await prisma.formTemplate.findFirst({ where: { AND: [visibleFormsWhere(ctx.organizationId), { OR: [{ id: family }, { baseTemplateId: family, organizationId: ctx.organizationId }] }] }, select: { name: true, displayName: true } });
  if (!form) throw new ApiError(404, "Formuläret hittades inte.");
  return form.displayName || form.name;
}

export async function saveRiskDraw(ctx: Context, raw: unknown) {
  await adminWrite(ctx);
  const draw = riskDrawSchema.parse(raw);
  await changeSettings(ctx, (settings) => ({ ...settings, draw }), draw.on ? `Riskfrågor: ${draw.size} frågor slumpas varje gång.` : "Riskfrågor: alla frågor ställs varje gång.");
}

/** Saves a whole bank: the company's default (family null) or a task type's. An empty default goes back to Workflow's questions. */
export async function saveRiskBank(ctx: Context, family: string | null, raw: unknown) {
  await adminWrite(ctx);
  const questions = riskBankSchema.parse(raw);
  if (family === null) {
    await changeSettings(ctx, (settings) => ({ ...settings, defaultBank: questions.length ? questions : null }), `Riskfrågor: företagets frågor sparade (${questions.length}).`);
    return;
  }
  const name = await knownFamily(ctx, family);
  if (!questions.length) throw new ApiError(422, "Lägg till minst en fråga, eller ta bort uppgiftstypens egna frågor.");
  await changeSettings(ctx, (settings) => ({ ...settings, banks: { ...settings.banks, [family]: { name, questions } } }), `Riskfrågor: egna frågor för ${name} sparade (${questions.length}).`);
}

/** Ingen riskbedömning for a task type, on or off (the form editor and the page). Steps already done keep what was done. */
export async function saveRiskStepOff(ctx: Context, family: string, off: boolean) {
  await adminWrite(ctx);
  const name = off ? await knownFamily(ctx, family) : (await readRiskQuestionSettings(ctx.organizationId)).banks[family]?.name || family;
  await changeSettings(ctx, (settings) => ({ ...settings, off: off ? [...new Set([...settings.off, family])] : settings.off.filter((item) => item !== family) }),
    off ? `Riskfrågor: ${name} har ingen riskbedömning.` : `Riskfrågor: ${name} har riskbedömning igen.`);
}

/** Removes a task type's own bank: its steps use the company's default again. */
export async function removeRiskBank(ctx: Context, family: string) {
  await adminWrite(ctx);
  const settings = await readRiskQuestionSettings(ctx.organizationId);
  const name = settings.banks[family]?.name || family;
  await changeSettings(ctx, (current) => ({ ...current, banks: Object.fromEntries(Object.entries(current.banks).filter(([key]) => key !== family)) }), `Riskfrågor: egna frågor för ${name} borttagna.`);
}

