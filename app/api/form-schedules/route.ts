import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, body, checkOrigin, context, failure, requireCloudStorage, requireCloudWriteAccess, requireModule } from "@/lib/kfid/server";
import { visibleFormsWhere } from "@/lib/kfid/form-server";
import { swedishDayKey } from "@/lib/swedish-time";
import { formScheduleInputSchema, roundPausesAfter, roundPausesOf } from "@/lib/workflow/form-schedule";
import { createRoundWithHolder, loadMachineChecks, loadPlanningRounds, loadRoundLabelPlaces, loadRoundPaper, loadRoundScan, loadScheduleViews, roundOfOrder, roundPaperPdf, roundPlanStates, startRound } from "@/lib/kfid/rounds-server";
import { roundHolderInputSchema } from "@/lib/workflow/round-work-orders";
import { canReadRounds } from "@/lib/workflow/permissions";
import { canPlanRounds, roundChangeRefusal, roundPlanRefusal, type RoundPlanActor } from "@/lib/workflow/round-planning";
import { planningRoundPeriod } from "@/lib/workflow/planning-rounds";
import { requireAssignLevels } from "@/lib/self-inspection/levels-server";
import { markNotDoneSchema, revokeNotDoneSchema } from "@/lib/workflow/round-outcome";
import { markNotDoneNoticesSeen, markRoundNotDone, revokeRoundNotDone } from "@/lib/kfid/round-outcome-server";
import { groupAssigneeName, listWorkGroups, myWorkGroupIds } from "@/lib/workflow/work-groups-server";
import { ROUND_PAGE, roundListPage, roundListQuery } from "@/lib/workflow/round-list";
import { pageRequest } from "@/lib/paged-list";

/** Grupper (2026-12-04): a group's round counts as planned for someone else in the planning rule (a group never widens a right). */
const asPlanned = (round: { assignedToUserId: string | null; assignedGroupId?: string | null }) => round.assignedToUserId ?? (round.assignedGroupId ? `group:${round.assignedGroupId}` : null);

export const dynamic = "force-dynamic";
const identifier = z.string().min(1).max(100);

/**
 * Driftronder (2026-09-28): the company's round schedules with what is due, missed and coming. A member sees the
 * schedules of forms they may read. Who plans them (2026-10-10, was: only the admin) follows the booking rules –
 * lib/workflow/round-planning.ts: the right to create the form's protocols, the project right for a project's round, and
 * others' rounds only by an admin or the project's responsible person or stand-in. A round is held by a work order with
 * a period (2026-10-27, punkt 3), made by a person; each occurrence is started in it and carries the schedule and
 * the day. This page only reads. The round is the time rules (2026-10-27 kväll): no customer, place, temporary
 * place or project is saved on it – they come with the work order that holds it; what an older round has stored is kept
 * untouched.
 */
export async function GET(request: Request) {
  try {
    const ctx = await context();
    requireCloudStorage(ctx);
    // "Upprepa kontrollen" (2026-10-06) only asks whether the person may plan a round, without reading the rounds.
    const params = new URL(request.url).searchParams;
    const actor: RoundPlanActor = { admin: ctx.admin, userId: ctx.user.id, permissions: ctx.workflowPermissions };
    if (params.get("canPlan") === "1") {
      // With a form: whether the person may plan a round of exactly that form (Upprepa kontrollen).
      const templateId = params.get("templateId") ? identifier.parse(params.get("templateId")) : null;
      if (!templateId) return NextResponse.json({ canPlan: canPlanRounds(ctx.admin, ctx.workflowPermissions) });
      const [state] = await roundPlanStates(ctx.organizationId, [{ templateId, projectId: null, assignedToUserId: ctx.user.id }]);
      return NextResponse.json({ canPlan: !roundPlanRefusal(actor, state) });
    }
    // The round on its work order (2026-10-27): the round and period it holds, Starta ronden and the late occurrences.
    if (params.get("roundOrder")) return NextResponse.json({ round: await roundOfOrder(ctx, identifier.parse(params.get("roundOrder"))), canMarkNotDone: true }, { headers: { "Cache-Control": "private, no-store" } });
    // A round's own QR label (?scan=<id>, 2026-12-03): the one round as `/r/<id>` opens it, within the round's visibility.
    // Only reads (open like the rest of GET, so the history can be read); the scan creates nothing, and Starta is the ordinary
    // start_round below, which checks the Driftronder module.
    if (params.get("scan")) return NextResponse.json(await loadRoundScan(ctx, identifier.parse(params.get("scan"))), { headers: { "Cache-Control": "private, no-store" } });
    // A round's QR label sheet (?labels=<id>): the round and only its own places, read within the round's visibility.
    // Kontroller vid användning on a machine (?machine=<partId>, release B): the usage controls held there today, to start from its card.
    // With them the rounds standing at the machine, for its tab Ronder (beslut 2026-12-11); null: the person may not read rounds.
    if (params.get("machine")) return NextResponse.json(canReadRounds(ctx.admin, ctx.workflowPermissions) ? await loadMachineChecks(ctx, identifier.parse(params.get("machine"))) : { checks: [], rounds: null }, { headers: { "Cache-Control": "private, no-store" } });
    if (params.get("labels")) return NextResponse.json(await loadRoundLabelPlaces(ctx, identifier.parse(params.get("labels"))), { headers: { "Cache-Control": "private, no-store" } });
    // Rondprotokoll på papper (?paper=<id>, 0.92.0): the round, its points and its form's rows to tick, read within the round's visibility.
    // As a PDF (issue #12, 2026-12-01): the same sheets with the protocols' head and footer; `points` the chosen points.
    if (params.get("paper") && params.get("format") === "pdf") {
      const points = (params.get("points") ?? "").split(",").map((id) => id.trim()).filter(Boolean).slice(0, 500);
      const { bytes, filename } = await roundPaperPdf(ctx, identifier.parse(params.get("paper")), points);
      return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${params.get("inline") === "1" ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(filename)}`, "Cache-Control": "private, no-store" } });
    }
    if (params.get("paper")) return NextResponse.json(await loadRoundPaper(ctx, identifier.parse(params.get("paper"))), { headers: { "Cache-Control": "private, no-store" } });
    const today = swedishDayKey(new Date());
    // Planning (2026-10-06): the rounds inside the shown period, computed from the schedules, at most 200 days.
    if (params.get("planning") === "1") {
      const period = planningRoundPeriod(params.get("from"), params.get("to"), today);
      return NextResponse.json({ today, ...period, ...(await loadPlanningRounds(ctx, period, today)) });
    }
    // The page's right is the menu's (canReadRounds; webbplatskartan 2026-10-25): without it the page is the permission box
    // and nothing is read; with it the page opens, also when none of the company's rounds is one the person may read.
    // Visa fler (2026-12-06): `list=1` is the page Driftronder shows, a page at a time; `round=<id>` one round for its own page.
    const list = params.get("list") === "1";
    const one = params.get("round") ? identifier.parse(params.get("round")) : null;
    if (!canReadRounds(ctx.admin, ctx.workflowPermissions)) return NextResponse.json({ canRead: false, canPlan: false, canPlanOthers: false, today, ...(list ? { items: [], next: null, total: 0 } : one ? { schedule: null } : { schedules: [] }) });
    const views = await loadScheduleViews(ctx, today, one ? { ids: [one] } : {});
    // Ej utfört (2026-10-28): opening Driftronder reads the person's notices about occurrences recorded as not done.
    if (!one && !params.get("cursor")) await markNotDoneNoticesSeen(ctx);
    // A member who reads none of the rounds is told so, not that none are planned (2026-10-07); only whether any exist.
    const hidden = !one && !views.length && !ctx.admin && (await prisma.formSchedule.count({ where: { organizationId: ctx.organizationId, deletedAt: null } })) > 0;
    // Each round says whether this person may change it, so the page offers Ändra and Ta bort only there – asked only for the rounds sent.
    // A round from before 2026-10-27 (kväll) may still have a project stored; it decides who may change the round, as before.
    const editable = async <T extends (typeof views)[number]>(shown: readonly T[]) => {
      const states = ctx.admin ? null : await roundPlanStates(ctx.organizationId, shown.map((view) => ({ templateId: view.templateId, projectId: view.legacyPlace?.projectId ?? null, assignedToUserId: asPlanned(view) })));
      return shown.map((view, index) => ({ ...view, canEdit: ctx.admin || !roundPlanRefusal(actor, states![index]) }));
    };
    // Grupper (2026-12-04): the groups Ansvarig can be, and the person's own (their group's rounds are under Mina).
    const [groups, myGroups] = await Promise.all([listWorkGroups(ctx.organizationId), myWorkGroupIds(ctx.organizationId, ctx.user.id)]);
    const meta = { canRead: true, canPlan: canPlanRounds(ctx.admin, ctx.workflowPermissions), canPlanOthers: ctx.admin, canMarkNotDone: true, canStartRound: true,
      groups: groups.map((group) => ({ id: group.id, name: group.name })), myGroups,
      // Ny driftrond i ett steg (2026-12-02): Var (a customer's place or a machine in Underhåll) and Gäller make the work order with it.
      oneStep: { machines: true }, today, ...(hidden ? { hidden: true } : {}) };
    if (one) {
      const [schedule] = await editable(views.filter((view) => view.id === one));
      if (!schedule) throw new ApiError(404, "Ronden finns inte, eller så får du inte se den.");
      return NextResponse.json({ ...meta, schedule });
    }
    // The page's rounds only: the chips, the search, the order, the page's numbers and the map's pins over every readable round.
    if (list) {
      const page = roundListPage(views, roundListQuery(params), pageRequest(params, ROUND_PAGE), { personId: ctx.user.id, groupIds: myGroups });
      return NextResponse.json({ ...meta, ...page, items: await editable(page.items) }, { headers: { "Cache-Control": "private, no-store" } });
    }
    return NextResponse.json({ ...meta, schedules: await editable(views) });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const ctx = await context();
    requireCloudStorage(ctx);
    await requireCloudWriteAccess(ctx);
    requireModule(ctx, "rounds");
    const input = z.discriminatedUnion("action", [
      // Ny driftrond i ett steg (2026-12-02): a new round may bring its work order's period and place (Gäller and Var).
      z.object({ action: z.literal("save"), schedule: formScheduleInputSchema, holder: roundHolderInputSchema.optional() }),
      z.object({ action: z.literal("delete"), id: identifier }),
      // Ej utfört (2026-10-28, etapp 5): record or revoke that an occurrence will not be done – the right to start the round.
      markNotDoneSchema, revokeNotDoneSchema,
      // Starta rond (2026-12-01, issue #12): the occurrence's work order – the one holding the day, else made now.
      z.object({ action: z.literal("start_round"), scheduleId: identifier, occurrence: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
    ]).parse(await body(request));
    if (input.action === "start_round") return NextResponse.json(await startRound(ctx, input.scheduleId, input.occurrence));
    if (input.action === "mark_not_done") return NextResponse.json({ outcome: await markRoundNotDone(ctx, input) });
    if (input.action === "revoke_not_done") return NextResponse.json(await revokeRoundNotDone(ctx, input.id));
    // Planning rights (2026-10-10): the round as it is now and as it becomes must both be allowed.
    const actor: RoundPlanActor = { admin: ctx.admin, userId: ctx.user.id, permissions: ctx.workflowPermissions };
    const currentId = input.action === "delete" ? input.id : input.schedule.id;
    const stored = currentId ? await prisma.formSchedule.findFirst({ where: { id: currentId, organizationId: ctx.organizationId, deletedAt: null }, select: { templateId: true, projectId: true, assignedToUserId: true, assignedGroupId: true } }) : null;
    if (currentId && !stored) throw new ApiError(404, "Ronden hittades inte.");
    const current = stored ? { templateId: stored.templateId, projectId: stored.projectId, assignedToUserId: asPlanned(stored) } : null;
    if (!ctx.admin) {
      const [before, after] = await roundPlanStates(ctx.organizationId, [
        ...(current ? [current] : []),
        // The round's project is never changed by a save (2026-10-27 kväll): an older round keeps the one it has.
        ...(input.action === "save" ? [{ templateId: input.schedule.templateId, projectId: current?.projectId ?? null, assignedToUserId: asPlanned(input.schedule) }] : []),
      ]).then((states) => current ? [states[0], states[1] ?? null] : [null, states[0] ?? null]);
      const refusal = roundChangeRefusal(actor, before, after);
      if (refusal) throw new ApiError(403, refusal);
    }
    if (input.action === "delete") {
      const updated = await prisma.formSchedule.updateMany({ where: { id: input.id, organizationId: ctx.organizationId, deletedAt: null }, data: { deletedAt: new Date(), updatedBy: ctx.user.id, version: { increment: 1 } } });
      if (!updated.count) throw new ApiError(404, "Ronden hittades inte.");
      return NextResponse.json({ ok: true });
    }
    const schedule = input.schedule;
    if (!(await prisma.formTemplate.findFirst({ where: { id: schedule.templateId, ...visibleFormsWhere(ctx.organizationId) }, select: { id: true } }))) throw new ApiError(400, "Formuläret hittades inte.");
    if (schedule.assignedToUserId && !(await prisma.organizationMember.findFirst({ where: { organizationId: ctx.organizationId, userId: schedule.assignedToUserId, isActive: true }, select: { id: true } }))) throw new ApiError(400, "Den ansvariga är inte medarbetare i företaget.");
    // Grupper (2026-12-04): a person or a group of the company; the group's name stands for Ansvarig.
    if (schedule.assignedGroupId) {
      if (schedule.assignedToUserId) throw new ApiError(400, "Välj en person eller en grupp som ansvarig, inte båda.");
      schedule.assignedToName = (await groupAssigneeName(ctx.organizationId, schedule.assignedGroupId)) ?? "";
    }
    // Roller med nivå (2026-10-07): the person a round is given to must reach the form's risk class (a new assignee only).
    if (schedule.assignedToUserId) {
      const current = schedule.id ? await prisma.formSchedule.findFirst({ where: { id: schedule.id, organizationId: ctx.organizationId, deletedAt: null }, select: { assignedToUserId: true } }) : null;
      if (current?.assignedToUserId !== schedule.assignedToUserId)
        await requireAssignLevels(ctx.organizationId, { kind: "FORM", formTemplateId: schedule.templateId }, [{ id: schedule.assignedToUserId, name: schedule.assignedToName.trim() || undefined }], ctx.user);
    }
    // Only the round's own fields (2026-10-27 kväll): the customer, place, temporary place and project stored on an older
    // round are left as they are, and a new round has none.
    const data = {
      title: schedule.title, templateId: schedule.templateId,
      assignedToUserId: schedule.assignedToUserId, assignedToName: schedule.assignedToName, assignedGroupId: schedule.assignedGroupId ?? null, active: schedule.active, rule: schedule.rule as Prisma.InputJsonValue, reminders: schedule.reminders as Prisma.InputJsonValue, updatedBy: ctx.user.id,
    };
    // Pausad (ärende #39, 2026-12-06): the days the round is paused are kept, so they are never counted as missed afterwards.
    const today = swedishDayKey(new Date());
    if (schedule.id) {
      const before = await prisma.formSchedule.findFirst({ where: { id: schedule.id, organizationId: ctx.organizationId, deletedAt: null }, select: { active: true, pauses: true, updatedAt: true, version: true } });
      if (!before) throw new ApiError(404, "Ronden hittades inte.");
      const switched = before.active !== schedule.active;
      const pauses = switched ? { pauses: roundPausesAfter(roundPausesOf(before.pauses), { wasActive: before.active, active: schedule.active, today, since: swedishDayKey(before.updatedAt) }) as Prisma.InputJsonValue } : {};
      const version = schedule.version !== undefined ? { version: schedule.version } : switched ? { version: before.version } : {};
      const updated = await prisma.formSchedule.updateMany({ where: { id: schedule.id, organizationId: ctx.organizationId, deletedAt: null, ...version }, data: { ...data, ...pauses, version: { increment: 1 } } });
      if (!updated.count) throw new ApiError(409, "Ronden har ändrats eller tagits bort. Läs in sidan på nytt.");
      return NextResponse.json({ id: schedule.id });
    }
    // Ny driftrond i ett steg (2026-12-02): the round and its work order in one transaction, with the work order's own checks.
    const paused = schedule.active ? {} : { pauses: roundPausesAfter([], { wasActive: true, active: false, today }) as Prisma.InputJsonValue };
    if (input.holder) return NextResponse.json(await createRoundWithHolder(ctx, { ...data, ...paused, organizationId: ctx.organizationId, createdBy: ctx.user.id }, input.holder));
    const created = await prisma.formSchedule.create({ data: { ...data, ...paused, organizationId: ctx.organizationId, createdBy: ctx.user.id } });
    return NextResponse.json({ id: created.id });
  } catch (error) {
    return failure(error);
  }
}
