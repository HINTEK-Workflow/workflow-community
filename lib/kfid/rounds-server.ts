import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { visibleFormsWhere } from "@/lib/kfid/form-server";
import { ApiError, requireWorkflowPermission, type Context } from "@/lib/kfid/server";
import { roundPlanRefusal } from "@/lib/workflow/round-planning";
import { formScheduleRuleSchema, parseScheduleReminders, roundFormNotice, roundHref, roundLegacyPlace, roundOrderForDay, roundStartableOn, roundWhereLabel, scheduleViews, taskRound, usageStatus, usageValidityText, type FormSchedule } from "@/lib/workflow/form-schedule";
import type { ScanRound } from "@/lib/workflow/place-scan";
import { machineCheckOf, machineRoundOf, roundEndDay, roundEndRefusal, roundHolderDraft, roundPeriodRunning, roundRunningReason, startedRoundPeriod } from "@/lib/workflow/round-work-orders";
import { workflowTaskInputSchema, workflowTaskProgress } from "@/lib/workflow/task-model";
import { planningRounds } from "@/lib/workflow/planning-rounds";
import { placeName, placePath, placeSubtree, placeTree } from "@/lib/workflow/customer-facility";
import { formPermissionArea, hasWorkflowPermission } from "@/lib/workflow/permissions";
import type { RoundPlanState } from "@/lib/workflow/round-planning";
import { addDays, roundPausesAfter, roundPausesOf } from "@/lib/workflow/form-schedule";
import { loadRoundWorkOrders, registeredOccurrences } from "@/lib/kfid/round-work-orders-server";
import { roundHolderOf, roundOrderSummary } from "@/lib/workflow/round-work-orders";
import { swedishClock, swedishDayKey } from "@/lib/swedish-time";
import { roundNotDoneOf } from "@/lib/workflow/round-outcome";
import { formDocumentSchema } from "@/lib/workflow/form-document";
import { scheduleRuleText } from "@/lib/workflow/form-schedule";
import { paperModel, paperSheets } from "@/lib/workflow/round-paper";
import { createRoundPaperPdf } from "@/lib/workflow/round-paper-pdf";
import { workflowReportFont, workflowReportIdentity } from "@/lib/workflow/report-server";
import { companySenderOf } from "@/lib/kfid/company";
import { senderLegal } from "@/lib/workflow/report-kit";
import { tempPlaceOf } from "@/lib/workflow/temp-place";
import { roundPeriodError, type RoundHolderInput } from "@/lib/workflow/round-work-orders";
import { verifyTaskReferences } from "@/lib/kfid/task-references-server";
import { requireCustomersOrOwn } from "@/lib/kfid/own-company-server";
import { requireWorkOrderMachine } from "@/lib/maintenance/work-order-machine-server";
import { recordChange } from "@/lib/traceability/record-changes-server";
import { recordAssignment } from "@/lib/workflow/task-assignment-notice";
import { workGroupMemberIds } from "@/lib/workflow/work-groups-server";

/** "Tilldelad dig" for a round's new work order (2026-12-04, the first gap): its person, or every member of its group. */
async function tellRoundOrder(tx: Prisma.TransactionClient, organizationId: string, order: { id: string; assignedToUserId: string | null; assignedGroupId: string | null }, actorId: string) {
  const members = order.assignedGroupId && !order.assignedToUserId ? await workGroupMemberIds(organizationId, order.assignedGroupId, tx) : [];
  await recordAssignment(tx, { organizationId, taskId: order.id, previousUserId: null, nextUserId: order.assignedToUserId, actorId, nextGroupId: order.assignedGroupId, groupMemberIds: members });
}

export const ROUND_WINDOW_DAYS = 45;

/**
 * What the round-planning rule needs to know about rounds (lib/workflow/round-planning.ts): the area of each round's form
 * and its project's responsible person and stand-in, read within the company.
 */
export async function roundPlanStates<T extends { templateId: string; projectId: string | null; assignedToUserId: string | null }>(organizationId: string, rounds: T[]): Promise<(T & RoundPlanState)[]> {
  const templateIds = [...new Set(rounds.map((round) => round.templateId))];
  const projectIds = [...new Set(rounds.flatMap((round) => round.projectId ? [round.projectId] : []))];
  const [templates, projects] = await Promise.all([
    templateIds.length ? prisma.formTemplate.findMany({ where: { id: { in: templateIds }, ...visibleFormsWhere(organizationId) }, select: { id: true, permissionArea: true } }) : [],
    projectIds.length ? prisma.project.findMany({ where: { id: { in: projectIds }, organizationId }, select: { id: true, responsibleUserId: true, planningDelegateUserId: true } }) : [],
  ]);
  return rounds.map((round) => ({ ...round, formArea: templates.find((template) => template.id === round.templateId)?.permissionArea ?? null, project: projects.find((project) => project.id === round.projectId) ?? null }));
}
type RoundsContext = Pick<Context, "organizationId" | "admin" | "workflowPermissions">;

/**
 * Ej utfört (2026-10-28): the active (not revoked) outcomes of some rounds of the company with their day from `from`
 * (to `to`). Bounded by the rounds and the days asked for, never by a count that would hide some (Visa fler, 2026-12-06). Revoked rows
 * stay in the table as history but are not read for the views.
 */
export async function loadActiveNotDone(organizationId: string, scheduleIds: string[], from: string, to?: string) {
  if (!scheduleIds.length) return [];
  const rows = await prisma.roundOccurrenceOutcome.findMany({
    where: { organizationId, scheduleId: { in: scheduleIds }, outcome: "NOT_DONE", revokedAt: null, occurrence: { gte: from, ...(to ? { lte: to } : {}) } },
    orderBy: { occurrence: "desc" },
    select: { id: true, scheduleId: true, occurrence: true, reason: true, userId: true, userName: true, recordedAt: true, workOrderId: true },
  });
  return rows.map((row) => ({ ...roundNotDoneOf(row), scheduleId: row.scheduleId }));
}

/**
 * The company's schedules of forms the person may read, with names for the lists; `ids`: only those rounds; `active`: only the
 * active ones (the bell and Planering show nothing of a paused round). No count limit (Visa fler, 2026-12-06: the list showed at
 * most 300 rounds without saying so): the rounds are the company's settings, and the list sends them a page at a time.
 */
async function loadReadableSchedules(ctx: RoundsContext, ids?: readonly string[], options: { active?: boolean } = {}): Promise<FormSchedule[]> {
  const rows = await prisma.formSchedule.findMany({
    where: { organizationId: ctx.organizationId, deletedAt: null, ...(ids ? { id: { in: [...ids] } } : {}), ...(options.active ? { active: true } : {}) }, orderBy: { title: "asc" },
  });
  const templates = rows.length ? await prisma.formTemplate.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.templateId))] }, ...visibleFormsWhere(ctx.organizationId) }, select: { id: true, name: true, displayName: true, permissionArea: true, publishedVersion: true, status: true } }) : [];
  // A Workflow original the company has published its own version of starts from that version (as /api/forms does).
  const copies = templates.length ? await prisma.formTemplate.findMany({ where: { organizationId: ctx.organizationId, baseTemplateId: { in: templates.map((item) => item.id) }, status: "PUBLISHED", publishedVersion: { not: null } }, select: { baseTemplateId: true } }) : [];
  const published = (template: (typeof templates)[number] | undefined) => Boolean(template && ((template.status === "PUBLISHED" && template.publishedVersion) || copies.some((copy) => copy.baseTemplateId === template.id)));
  const readable = (templateId: string) => {
    const template = templates.find((item) => item.id === templateId);
    return ctx.admin || hasWorkflowPermission(ctx.workflowPermissions, formPermissionArea(template?.permissionArea), "read");
  };
  return rows.filter((row) => readable(row.templateId)).flatMap((row) => {
    const rule = formScheduleRuleSchema.safeParse(row.rule);
    if (!rule.success) return [];
    const template = templates.find((item) => item.id === row.templateId);
    return [{
      id: row.id, version: row.version, title: row.title, templateId: row.templateId,
      // A round whose form is removed cannot be started, so it counts as paused: never missed, never in the calendar or a reminder
      // (kundresa 2026-11-07, M31). Nothing is stored; with the form back it runs again.
      assignedToUserId: row.assignedToUserId, assignedToName: row.assignedToName, assignedGroupId: row.assignedGroupId, active: row.active && Boolean(template), rule: rule.data, reminders: parseScheduleReminders(row.reminders),
      // Pausad (ärende #39): the days it was paused are never missed.
      pauses: roundPausesOf(row.pauses),
      templateName: template ? template.displayName || template.name : "Formuläret är borttaget", templateMissing: !published(template), templateUnpublished: Boolean(template) && !published(template),
      // A round from before 2026-10-27 (kväll) keeps what it stored; it is only the suggestion for its work order now.
      legacyPlace: roundLegacyPlace(row),
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    }];
  });
}

/**
 * The round on its work order (2026-10-27, punkt 3): which round and period the work order holds, "Starta ronden"
 * for the occurrence to do now (today's, else the latest late one, else the next in the period) as the protocol's link in
 * this work order, and the occurrences in the period that are late (no protocol yet). A 0.24.0 work order for one
 * occurrence starts that day while it has no protocol. Within the round's visibility; the form's notice instead of the
 * link when it cannot be started. Null when the work order holds no round.
 */
export async function roundOfOrder(ctx: RoundsContext, workOrderId: string) {
  const order = await prisma.workflowTask.findFirst({ where: { id: workOrderId, organizationId: ctx.organizationId, kind: "WORK_ORDER" }, select: { id: true, status: true, roundScheduleId: true, roundOccurrence: true, plannedStartDate: true, dueDate: true } });
  if (!order) throw new ApiError(404, "Arbetsordern hittades inte.");
  if (!order.roundScheduleId) return null;
  const round = (await loadReadableSchedules(ctx)).find((schedule) => schedule.id === order.roundScheduleId);
  if (!round) return roundOrderSummary(order, null, new Set(), swedishDayKey(new Date()), swedishClock());
  const marked = await prisma.$queryRaw<{ occurrence: string | null; status: string }[]>`
    select t.data #>> '{details,values,round,occurrence}' as occurrence, t.status from "WorkflowTask" t
    where t."organizationId" = ${ctx.organizationId} and t."workOrderId" = ${order.id} and t.kind = 'FORM'
      and t.data #>> '{details,values,round,scheduleId}' = ${round.id}
    limit 5000`;
  const started = new Set(marked.flatMap((row) => row.status !== "CANCELLED" && row.occurrence ? [row.occurrence] : []));
  // Ej utfört (2026-10-28): the days of the work order's period recorded as not done are handled, and listed with their reason.
  const holder = roundHolderOf(order);
  const from = holder?.from ?? order.roundOccurrence ?? "";
  const notDone = from ? await loadActiveNotDone(ctx.organizationId, [round.id], from, holder?.to ?? order.roundOccurrence ?? undefined) : [];
  return roundOrderSummary(order, round, started, swedishDayKey(new Date()), swedishClock(), notDone);
}

/**
 * What a round's QR label sheet needs (2026-10-23, also on a phone): the round as the person may see it, and only
 * the active place of the work order that holds it now (2026-10-27 kväll: the place comes with the work order) and
 * the places under it – names, markings and kinds – never the rest of the customer's card. So a person who may see the
 * round but not the customer register still gets the labels, and nothing more than the round shows. Without a work order
 * holding the round there are no places (the sheet says "Ingen arbetsorder").
 */
export async function loadRoundLabelPlaces(ctx: RoundsContext, roundId: string) {
  const today = swedishDayKey(new Date());
  const round = (await loadScheduleViews(ctx, today, { deviations: false, ids: [roundId] })).find((schedule) => schedule.id === roundId);
  if (!round) throw new ApiError(404, "Ronden finns inte, eller så får du inte se den.");
  const holder = round.holder;
  const places = holder?.customerId && holder.facilityId ? placeSubtree(await prisma.customerFacility.findMany({
    where: { organizationId: ctx.organizationId, customerId: holder.customerId, isActive: true },
    orderBy: { name: "asc" }, take: 2000,
    select: { id: true, parentId: true, name: true, kind: true },
  }), holder.facilityId) : [];
  return {
    round: { id: round.id, title: round.title, customerId: holder?.customerId ?? null, facilityId: holder?.facilityId ?? null, facilityName: holder?.facilityName ?? "", customerName: holder?.customerName ?? "",
      workOrder: holder ? { id: holder.id, title: holder.title ?? "" } : null,
      // The round's own label (2026-12-03): its "Var" line – the place, or the machine with the place it stands at in
      // Underhåll (the holder's facilityName says both), or the temporary place; empty without a work order.
      where: holder ? roundWhereLabel(holder) : "" },
    places,
  };
}

/**
 * Whether the person may see the round (the company's, not removed, of a form they may read): the round's QR code is drawn
 * only then (app/api/rounds/qr). Nothing else is read.
 */
export async function readableRoundId(ctx: RoundsContext, roundId: string): Promise<string | null> {
  return (await loadReadableSchedules(ctx, [roundId])).find((schedule) => schedule.id === roundId)?.id ?? null;
}

/**
 * A round's own QR label (`/r/<id>`, 2026-12-03): the one round as a scan reads it – the place scan's facts restricted to
 * it (lib/workflow/place-scan.ts roundScanOutcome) – and where it is done, within the round's visibility. Only reads; the scan
 * creates nothing. `today` is the Swedish day the page asks with.
 */
export async function loadRoundScan(ctx: RoundsContext, roundId: string) {
  const today = swedishDayKey(new Date());
  const view = (await loadScheduleViews(ctx, today, { deviations: false, ids: [roundId] })).find((schedule) => schedule.id === roundId);
  if (!view) throw new ApiError(404, "Ronden finns inte, eller så får du inte se den.");
  const round: ScanRound = { id: view.id, title: view.title, templateId: view.templateId, active: view.active, started: view.overview.started, current: view.overview.current ?? null, next: view.overview.next ?? null,
    templateMissing: Boolean(view.templateMissing), templateUnpublished: Boolean(view.templateUnpublished), assignedToUserId: view.assignedToUserId ?? null, assignedToName: view.assignedToName ?? "",
    workOrderId: view.holder && roundOrderForDay([view.holder], view.id, today) ? view.holder.id : null,
    // Vid användning (2026-12-07): today's check while the control is valid.
    usage: view.overview.usage ? { open: view.overview.usage.open, workOrderId: view.overview.usage.workOrderId } : null };
  return { today, round, where: view.holder ? roundWhereLabel(view.holder) : "", ruleText: view.ruleText,
    usage: view.overview.usage ? { status: usageStatus(view.overview.usage), text: usageValidityText(view.overview.usage) } : null };
}

/**
 * Kontroller vid användning on a machine (release B, 2026-12-07: "starta från utrustningen"): the usage controls whose work
 * order for today stands at the machine (Var), each with its state, its validity in words and what Starta does now – within the
 * rounds' visibility. Only reads; Starta is the ordinary start_round. Calendar rounds keep their own ways (Driftronder, the QR label).
 */
export async function loadMachineChecks(ctx: RoundsContext, partId: string) {
  const today = swedishDayKey(new Date());
  const holders = await prisma.workflowTask.findMany({
    where: { organizationId: ctx.organizationId, kind: "WORK_ORDER", machinePartId: partId, roundScheduleId: { not: null }, roundOccurrence: null, status: { notIn: ["CANCELLED", "COMPLETED"] }, plannedStartDate: { lte: today }, dueDate: { gte: today } },
    select: { roundScheduleId: true }, distinct: ["roundScheduleId"], take: 50,
  });
  const ids = holders.flatMap((row) => row.roundScheduleId ? [row.roundScheduleId] : []);
  // Ronder on the machine (beslut 2026-12-11, the machine's tab Ronder): every round with a work order standing at the machine that
  // has not gone out – today's, a coming one or an older one – within the rounds' visibility, as the checks.
  const stood = await prisma.workflowTask.findMany({
    where: { organizationId: ctx.organizationId, kind: "WORK_ORDER", machinePartId: partId, roundScheduleId: { not: null }, status: { not: "CANCELLED" } },
    select: { roundScheduleId: true }, distinct: ["roundScheduleId"], take: 50,
  });
  const roundIds = [...new Set([...ids, ...stood.flatMap((row) => row.roundScheduleId ? [row.roundScheduleId] : [])])];
  if (!roundIds.length) return { checks: [], rounds: [] };
  const views = await loadScheduleViews(ctx, today, { ids: roundIds, places: false });
  return { checks: views.filter((view) => ids.includes(view.id)).flatMap((view) => { const check = machineCheckOf(view); return check ? [check] : []; }), rounds: views.map(machineRoundOf) };
}

/**
 * Rondprotokoll på papper (0.92.0): the round, its points (as the QR sheet has them) and the published form it is done with, read
 * within the round's visibility, and the company's name and legal line for the footer. Only the company's own round and form
 * (or Workflow's published form); nothing is written. The form is the company's own published version of a Workflow original when it
 * has one, as a started round uses.
 */
export async function loadRoundPaper(ctx: RoundsContext, roundId: string) {
  const { round, places } = await loadRoundLabelPlaces(ctx, roundId);
  const schedule = await prisma.formSchedule.findFirst({ where: { id: roundId, organizationId: ctx.organizationId, deletedAt: null }, select: { templateId: true, rule: true, assignedToName: true } });
  if (!schedule) throw new ApiError(404, "Ronden finns inte, eller så får du inte se den.");
  const copy = await prisma.formTemplate.findFirst({ where: { organizationId: ctx.organizationId, baseTemplateId: schedule.templateId, status: "PUBLISHED", publishedVersion: { not: null } }, select: { id: true, publishedVersion: true } });
  const template = copy ?? await prisma.formTemplate.findFirst({ where: { id: schedule.templateId, status: "PUBLISHED", publishedVersion: { not: null }, ...visibleFormsWhere(ctx.organizationId) }, select: { id: true, publishedVersion: true } });
  const version = template?.publishedVersion ? await prisma.formTemplateVersion.findUnique({ where: { templateId_version: { templateId: template.id, version: template.publishedVersion } }, select: { name: true, displayName: true, document: true } }) : null;
  if (!version) throw new ApiError(409, "Rondens formulär är inte publicerat. Publicera eller byt formuläret under Intervall › Driftronder, så går protokollet att skriva ut.");
  const parsed = formDocumentSchema.safeParse(version.document);
  if (!parsed.success) throw new ApiError(409, "Rondens formulär går inte att läsa. Öppna formuläret och publicera det igen.");
  const [organization, settings] = await Promise.all([
    prisma.organization.findUnique({ where: { id: ctx.organizationId }, select: { name: true } }),
    prisma.workspaceSettings.findUnique({ where: { organizationId: ctx.organizationId }, select: { companyName: true, profile: true } }),
  ]);
  const rule = formScheduleRuleSchema.safeParse(schedule.rule);
  return {
    round: { ...round, ruleText: rule.success ? scheduleRuleText(rule.data) : "", assignedToName: schedule.assignedToName },
    formName: version.displayName || version.name,
    paper: paperModel(parsed.data, version.displayName || version.name),
    places,
    company: { name: settings?.companyName || organization?.name || "", legal: senderLegal(companySenderOf(settings?.profile)) },
  };
}

/**
 * The company's rounds as the person may see them (2026-09-28): schedules of forms they may read, each with what is due,
 * missed and coming from the protocols of the last 45 days. Shared by Driftronder and the bell (2026-09-30).
 */
export async function loadScheduleViews(ctx: RoundsContext, today: string, options: { deviations?: boolean; /** false: the work orders' places are not needed (the bell). */ places?: boolean; /** Only these rounds (a round's QR label). */ ids?: readonly string[];
  /** Only the active rounds (the bell and the views that show nothing of a paused round). */ active?: boolean } = {}) {
  // Driftrond i arbetsordern (2026-10-27): only read – the round's work orders are made by a person, never by this page.
  const schedules = await loadReadableSchedules(ctx, options.ids, { active: options.active });
  const orders = await loadRoundWorkOrders(ctx.organizationId, schedules.map((schedule) => schedule.id), addDays(today, -ROUND_WINDOW_DAYS), prisma, { places: options.places });
  const notDone = await loadActiveNotDone(ctx.organizationId, schedules.map((schedule) => schedule.id), addDays(today, -ROUND_WINDOW_DAYS), today);
  // Only the protocols of these schedules, and only from the window the overview shows – all of them (Visa fler, 2026-12-06: a count
  // limit here hid the latest protocols of a company with many rounds, so a done round could show as missed).
  const since = new Date(Date.now() - ROUND_WINDOW_DAYS * 86_400_000);
  if (!schedules.length) return scheduleViews(schedules, [], today, orders, swedishClock(), notDone);
  const ofRounds = Prisma.sql`t."organizationId" = ${ctx.organizationId} and t.kind = 'FORM' and t."updatedAt" >= ${since}
    and t.data #>> '{details,values,round,scheduleId}' in (${Prisma.join(schedules.map((schedule) => schedule.id))})`;
  // Without deviations (the bell) only the round marker is read, never the whole protocol (quality check 2026-10-05, F3).
  // Vid användning (2026-12-07): a usage control's checks also say when, by whom and – from the whole protocol – whether they failed.
  const usageIds = new Set(schedules.filter((schedule) => schedule.rule.usage).map((schedule) => schedule.id));
  type Row = { id: string; status: string; data: unknown; createdAt: Date; completedAt: Date | null; assignedToName: string };
  const readRound = (task: Row) => {
    const round = taskRound({ id: task.id, status: task.status, data: task.data });
    return round && usageIds.has(round.scheduleId) ? taskRound(task) : round;
  };
  if (options.deviations === false) {
    const marked = await prisma.$queryRaw<{ id: string; status: string; round: unknown; createdAt: Date; completedAt: Date | null; assignedToName: string }[]>`
      select t.id, t.status, t.data #> '{details,values,round}' as round, t."createdAt", t."completedAt", t."assignedToName" from "WorkflowTask" t where ${ofRounds}`;
    return scheduleViews(schedules, marked.flatMap((task) => { const round = readRound({ ...task, data: { details: { values: { round: task.round } } } }); return round ? [{ round }] : []; }), today, orders, swedishClock(), notDone);
  }
  // The whole protocols, for the faults without a work order: read in batches and kept only as their round (taskRound).
  const rounds: { round: NonNullable<ReturnType<typeof taskRound>> }[] = [];
  let after = "";
  for (;;) {
    const batch = await prisma.$queryRaw<Row[]>`
      select t.id, t.status, t.data, t."createdAt", t."completedAt", t."assignedToName" from "WorkflowTask" t where ${ofRounds} and t.id > ${after} order by t.id limit ${PROTOCOL_BATCH}`;
    for (const task of batch) { const round = readRound(task); if (round) rounds.push({ round }); }
    if (batch.length < PROTOCOL_BATCH) break;
    after = batch[batch.length - 1].id;
  }
  return scheduleViews(schedules, rounds, today, orders, swedishClock(), notDone);
}
/** Protocols read at a time for the rounds' views. */
const PROTOCOL_BATCH = 500;

/**
 * Driftronder i Planeringen (2026-10-06): the occurrences of the readable, active schedules inside the shown period,
 * computed from the schedules (never stored as planned activities) with the state their protocols give them. Only the
 * round marker of the protocols whose occurrence lies in the period is read.
 */
export async function loadPlanningRounds(ctx: RoundsContext, period: { from: string; to: string }, today: string) {
  // Only the active rounds, chosen in the database; the period bounds what is read, never a count (Visa fler, 2026-12-06).
  const schedules = (await loadReadableSchedules(ctx, undefined, { active: true })).filter((schedule) => schedule.active);
  const marked = schedules.length ? await prisma.$queryRaw<{ id: string; status: string; round: unknown }[]>`
    select t.id, t.status, t.data #> '{details,values,round}' as round from "WorkflowTask" t
    where t."organizationId" = ${ctx.organizationId} and t.kind = 'FORM'
      and t.data #>> '{details,values,round,scheduleId}' in (${Prisma.join(schedules.map((schedule) => schedule.id))})
      and t.data #>> '{details,values,round,occurrence}' between ${period.from} and ${period.to}` : [];
  const orders = await loadRoundWorkOrders(ctx.organizationId, schedules.map((schedule) => schedule.id), period.from, prisma, { until: period.to });
  const notDone = await loadActiveNotDone(ctx.organizationId, schedules.map((schedule) => schedule.id), period.from, period.to);
  return planningRounds(schedules, marked.map((task) => ({ id: task.id, status: task.status, data: { details: { values: { round: task.round } } } })), period, today, undefined, orders, swedishClock(), notDone);
}

/**
 * Starta rond (2026-12-01, issue #12: "driftronden är själva arbetsordern – arbetsordern är typen rond"): the work order
 * for one occurrence of the round, so the round can be started at once. The round's work order that holds the day is used;
 * without one a work order of the round is made here for the occurrence's day (the week up to its Sunday for "Någon dag under
 * veckan", never into another work order of the round) with the round's name, responsible person and – for a round planned
 * before 2026-10-27 kväll – its stored customer and place. Only within the round's visibility, for an active round whose form
 * can be started and a day the rule has; making the work order needs the right to create work orders. Returns the link that
 * starts the protocol in it.
 */
export async function startRound(ctx: Context, scheduleId: string, asked: string) {
  const today = swedishDayKey(new Date());
  const round = (await loadScheduleViews(ctx, today, { deviations: false, places: false, ids: [scheduleId] })).find((schedule) => schedule.id === scheduleId);
  if (!round) throw new ApiError(404, "Ronden finns inte, eller så får du inte se den.");
  const notice = roundFormNotice(round);
  if (notice) throw new ApiError(409, `${notice}. Publicera eller byt formuläret under Intervall › Driftronder.`);
  if (!round.active) throw new ApiError(409, "Ronden är pausad.");
  // Vid användning (2026-12-07): a check is always today's (the server's Swedish day, so a page left open over midnight still
  // starts today's), on any day of the control's validity; a calendar round only on one of its occurrences.
  const occurrence = round.rule.usage ? today : asked;
  if (!roundStartableOn(round.rule, occurrence)) throw new ApiError(400, round.rule.usage ? "Kontrollen gäller inte i dag." : "Ronden har inget tillfälle den dagen.");
  const orders = await loadRoundWorkOrders(ctx.organizationId, [round.id], occurrence, prisma, { places: false });
  const holding = roundOrderForDay(orders, round.id, occurrence);
  if (holding) return { workOrderId: holding.id, created: false, href: roundHref(round, { date: occurrence, workOrderId: holding.id }) };
  requireWorkflowPermission(ctx, "work-order", "create");
  // Var (2026-12-02): a new period is done where the round's latest period was – its customer, place or machine, temporary
  // place and description – so its risk assessment can be used again (Använd gällande riskbedömning). Without one: an older
  // round's stored customer and place, only while they are still the company's.
  const previous = await prisma.workflowTask.findFirst({
    where: { organizationId: ctx.organizationId, kind: "WORK_ORDER", roundScheduleId: round.id, roundOccurrence: null, status: { not: "CANCELLED" }, plannedStartDate: { lt: occurrence } },
    orderBy: [{ plannedStartDate: "desc" }, { createdAt: "desc" }], select: { customerId: true, facilityId: true, machinePartId: true, description: true, data: true },
  });
  const legacy = previous ? { customerId: previous.customerId, facilityId: previous.facilityId, tempPlace: tempPlaceOf(previous.data) } : round.legacyPlace ?? null;
  const [customer, facility] = await Promise.all([
    legacy?.customerId ? prisma.customer.findFirst({ where: { id: legacy.customerId, organizationId: ctx.organizationId }, select: { id: true } }) : null,
    legacy?.facilityId ? prisma.customerFacility.findFirst({ where: { id: legacy.facilityId, organizationId: ctx.organizationId, ...(legacy.customerId ? { customerId: legacy.customerId } : {}) }, select: { id: true } }) : null,
  ]);
  const period = startedRoundPeriod(round.rule, occurrence, orders);
  const draft = roundHolderDraft(round, period, { projectOpen: false, place: { customerId: customer?.id ?? null, facilityId: customer && facility ? facility.id : null, tempPlace: legacy?.tempPlace ?? null } });
  const task = workflowTaskInputSchema.parse({ ...draft, description: previous?.description ?? "", projectId: null });
  const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  try {
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.workflowTask.create({
        data: {
          organizationId: ctx.organizationId, projectId: null, customerId: task.customerId, facilityId: task.facilityId ?? null, roundScheduleId: round.id, machinePartId: previous?.machinePartId ?? null,
          kind: "WORK_ORDER", title: task.title, description: task.description, status: "PLANNED", progress: workflowTaskProgress(task),
          assignedToUserId: task.assignedToUserId, assignedToName: task.assignedToName, assignedGroupId: task.assignedGroupId ?? null, dueDate: period.to, plannedStartDate: period.from,
          data: json(task.data), createdBy: ctx.user.id, updatedBy: ctx.user.id, revisions: { create: { version: 1, snapshot: json(task), createdBy: ctx.user.id } },
        },
        select: { id: true },
      });
      // "Tilldelad dig" (2026-12-04): a new period's work order tells the round's person or group, as any new work order does.
      await tellRoundOrder(tx, ctx.organizationId, { id: row.id, assignedToUserId: task.assignedToUserId, assignedGroupId: task.assignedGroupId ?? null }, ctx.user.id);
      return row;
    });
    // När något händer (Agenter, steg 6): a new period's work order is a new work order.
    void import("@/lib/agents/events").then(({ emitWorkOrderCreated }) => emitWorkOrderCreated({ organizationId: ctx.organizationId, id: created.id, title: task.title, actorId: ctx.user.id })).catch(() => undefined);
    return { workOrderId: created.id, created: true, href: roundHref(round, { date: occurrence, workOrderId: created.id }) };
  } catch (error) {
    // Two people started the round at the same time: the database refuses the second overlapping period – use the first one's.
    const again = roundOrderForDay(await loadRoundWorkOrders(ctx.organizationId, [round.id], occurrence, prisma, { places: false }), round.id, occurrence);
    if (again) return { workOrderId: again.id, created: false, href: roundHref(round, { date: occurrence, workOrderId: again.id }) };
    throw error;
  }
}

/**
 * Ronden pågår (issue #12): the refusal while a round protocol registered in the work order is neither färdigställt nor utgått –
 * the work order is then not signed or färdigställd (lib/workflow/round-work-orders.ts roundRunningReason). Every protocol in
 * the work order is read, also those the person may not open. Null for a work order that holds no round.
 */
export async function roundRunningRefusal(organizationId: string, workOrderId: string) {
  const rows = await prisma.$queryRaw<{ occurrence: string | null; status: string }[]>`
    select t.data #>> '{details,values,round,occurrence}' as occurrence, t.status from "WorkflowTask" t
    where t."organizationId" = ${organizationId} and t."workOrderId" = ${workOrderId} and t.kind = 'FORM'
      and t.data #>> '{details,values,round,occurrence}' is not null and t.status not in ('COMPLETED', 'CANCELLED')
    limit 1`;
  return roundRunningReason(rows);
}

/**
 * Avsluta driftronden (2026-12-03): ending a round from its work order stops the round, which is a change of the round –
 * the same planning right as Redigera rond (lib/workflow/round-planning.ts), checked within the company. Not the module: with
 * Driftronder off no new round is started, but one that is under way can still be ended and signed (2026-12-21).
 */
export async function requireRoundEnd(ctx: Context, scheduleId: string) {
  const schedule = await prisma.formSchedule.findFirst({ where: { id: scheduleId, organizationId: ctx.organizationId, deletedAt: null }, select: { templateId: true, projectId: true, assignedToUserId: true } });
  if (!schedule) throw new ApiError(404, "Ronden hittades inte.");
  if (ctx.admin) return;
  const [state] = await roundPlanStates(ctx.organizationId, [schedule]);
  const refusal = roundPlanRefusal({ admin: false, userId: ctx.user.id, permissions: ctx.workflowPermissions }, state!);
  if (refusal) throw new ApiError(403, refusal);
}

/**
 * Avsluta driftronden on save (2026-12-03; app/api/workflow-tasks): while a round's work order is in its period (Klart senast
 * today or later, lib/workflow/round-work-orders.ts roundPeriodRunning), each occurrence is signed in its own protocol, so the work
 * order is neither signed nor färdigställd – 409 with the reason – unless the request ends the round (`endRound`): then it must be
 * färdigställd, the person must be allowed to change the round (requireRoundEnd), and the period ends today (never before its start
 * or an occurrence already registered, roundEndDay). Returns the round to stop and the period's new last day, or null when the save
 * is not about a running round. `current` is the stored work order, `task` what the save sends.
 */
export async function roundEndOnSave(ctx: Context, current: { id: string; kind: string; status: string; roundScheduleId: string | null; roundOccurrence: string | null; plannedStartDate: string | null; dueDate: string | null; data: unknown } | null,
  task: { status: string; data: { kind: string; details?: unknown } }, endRound: boolean, today: string): Promise<{ scheduleId: string; dueDate: string } | null> {
  const running = current?.kind === "WORK_ORDER" && task.data.kind === "WORK_ORDER" && roundPeriodRunning(current, today) ? current : null;
  const confirmed = (data: unknown) => Boolean((data as { details?: { signature?: { confirmed?: boolean } } } | null)?.details?.signature?.confirmed);
  if (running && (task.status === "COMPLETED" || (confirmed(task.data) && !confirmed(running.data)))) {
    if (!endRound) throw new ApiError(409, roundEndRefusal(running.dueDate ?? ""));
    if (task.status !== "COMPLETED") throw new ApiError(400, "Avsluta driftronden färdigställer arbetsordern. Skicka den som färdigställd.");
    await requireRoundEnd(ctx, running.roundScheduleId!);
    const dueDate = roundEndDay({ from: running.plannedStartDate ?? "", to: running.dueDate ?? "" }, today, await registeredOccurrences(ctx.organizationId, running.id));
    return { scheduleId: running.roundScheduleId!, dueDate };
  }
  if (endRound) throw new ApiError(409, "Arbetsordern håller ingen driftrond som pågår, så det finns ingen rond att avsluta.");
  return null;
}

/**
 * The round stops when its work order is ended (Avsluta driftronden): the existing pause – `active` off – which every view
 * already respects (no Starta, no reminders, not in the calendar, a scan says "pausad"), keeps its history and can be turned
 * on again under Redigera rond. Run in the work order's save transaction. The pause is kept from today (ärende #39).
 */
export async function stopRound(tx: Prisma.TransactionClient, organizationId: string, scheduleId: string, userId: string) {
  const row = await tx.formSchedule.findFirst({ where: { id: scheduleId, organizationId, deletedAt: null }, select: { active: true, pauses: true } });
  if (!row) return;
  const pauses = roundPausesAfter(roundPausesOf(row.pauses), { wasActive: row.active, active: false, today: swedishDayKey(new Date()) });
  await tx.formSchedule.updateMany({ where: { id: scheduleId, organizationId, deletedAt: null }, data: { active: false, pauses, updatedBy: userId, version: { increment: 1 } } });
}

/**
 * Rondprotokoll på papper som PDF (issue #12): the paper protocol of loadRoundPaper drawn with the report kit – the company's
 * logo, report colours and legal line as on every other protocol – one sheet per chosen point (`points`, in the tree's order;
 * none chosen: one for the round). The same visibility as the page; nothing is saved.
 */
export async function roundPaperPdf(ctx: Context, roundId: string, points: readonly string[]) {
  const data = await loadRoundPaper(ctx, roundId);
  const ordered = placeTree(data.places).map(({ place }) => place);
  const chosen = paperSheets(ordered, new Set(points));
  const sheets = chosen.map((point) => point
    ? { kind: "point" as const, where: [data.round.customerName, placePath(data.places, point.parentId ?? null), placeName(point)].filter(Boolean).join(" › ") }
    : { kind: "place" as const, where: [data.round.customerName, data.round.facilityName].filter(Boolean).join(" › ") });
  const [identity, fontBytes] = await Promise.all([workflowReportIdentity(ctx.organizationId, ctx.organization.name), workflowReportFont()]);
  const bytes = await createRoundPaperPdf({ identity, fontBytes, formName: data.formName, paper: data.paper, sheets,
    round: { title: data.round.title, ruleText: data.round.ruleText, workOrderTitle: data.round.workOrder?.title ?? "", assignedToName: data.round.assignedToName } });
  const safe = (data.round.title || "Driftrond").replace(/[<>:"/\|?*\u0000-\u001f]+/g, "-").slice(0, 120);
  return { bytes, filename: `${safe}-rondprotokoll.pdf` };
}

/**
 * Ny driftrond i ett steg (2026-12-02, beslut 3): Spara makes the round AND its work order in one transaction – the data
 * model of 2026-10-27 stays (the round is the time rules, where it is done lives on the work order), only the page is one step.
 * The work order gets the round's name with its period, its responsible person, the period from Gäller and the place from Var:
 * a customer's place, or a machine in Underhåll (its place is then where the round is done, and the work order shows in the
 * machine's history). The same checks as a work order saved on its own: the right to create work orders, the customer and place
 * within the company and the Kunder module, the machine within the company and Underhåll, and the period. `round` is the
 * schedule's data as the route has checked it.
 */
export async function createRoundWithHolder(ctx: Context, round: Prisma.FormScheduleUncheckedCreateInput & { title: string; assignedToUserId: string | null; assignedToName: string; assignedGroupId?: string | null }, raw: RoundHolderInput) {
  requireWorkflowPermission(ctx, "work-order", "create");
  const period = { from: raw.from, to: raw.to };
  const periodError = roundPeriodError(period);
  if (periodError) throw new ApiError(400, periodError);
  const machine = raw.machinePartId ? await requireWorkOrderMachine(ctx, raw.machinePartId) : null;
  // One place: a machine stands instead of a customer's place (the registers stay separate); the machine's owner is the customer.
  const customerId = machine ? machine.customerId : raw.customerId;
  const facilityId = machine ? null : raw.facilityId;
  const draft = roundHolderDraft({ id: "pending", title: round.title, assignedToUserId: round.assignedToUserId, assignedToName: round.assignedToName, assignedGroupId: round.assignedGroupId ?? null }, period, { projectOpen: false, place: { customerId, facilityId } });
  const task = workflowTaskInputSchema.parse({ ...draft, projectId: null });
  if (task.customerId) await requireCustomersOrOwn(ctx, task.customerId);
  await verifyTaskReferences(ctx.organizationId, { ...task, roundScheduleId: undefined }, { canReadWorkOrders: true, userId: ctx.user.id, subject: "work-order" });
  const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  const made = await prisma.$transaction(async (tx) => {
    const schedule = await tx.formSchedule.create({ data: round, select: { id: true } });
    const snapshot = json({ ...task, roundScheduleId: schedule.id, machinePartId: machine?.id ?? null });
    const order = await tx.workflowTask.create({
      data: {
        organizationId: ctx.organizationId, projectId: null, customerId: task.customerId, facilityId: task.facilityId ?? null, roundScheduleId: schedule.id, machinePartId: machine?.id ?? null,
        kind: "WORK_ORDER", title: task.title, description: task.description, status: "PLANNED", progress: workflowTaskProgress(task),
        assignedToUserId: task.assignedToUserId, assignedToName: task.assignedToName, assignedGroupId: task.assignedGroupId ?? null, dueDate: period.to, plannedStartDate: period.from,
        data: json(task.data), createdBy: ctx.user.id, updatedBy: ctx.user.id, revisions: { create: { version: 1, snapshot, createdBy: ctx.user.id } },
      },
      select: { id: true },
    });
    await tellRoundOrder(tx, ctx.organizationId, { id: order.id, assignedToUserId: task.assignedToUserId, assignedGroupId: task.assignedGroupId ?? null }, ctx.user.id);
    await recordChange(tx, { organizationId: ctx.organizationId, entityType: "TASK", entityId: order.id, actorId: ctx.user.id, action: "CREATED" });
    return { id: schedule.id, workOrderId: order.id };
  });
  // När något händer (Agenter, steg 6): the round's first work order is a new work order.
  void import("@/lib/agents/events").then(({ emitWorkOrderCreated }) => emitWorkOrderCreated({ organizationId: ctx.organizationId, id: made.workOrderId, title: task.title, actorId: ctx.user.id })).catch(() => undefined);
  return made;
}
