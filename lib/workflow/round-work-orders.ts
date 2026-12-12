import { addDays, addMonths, lastLateDay, occurrenceLastDay, occurrenceOn, roundFormNotice, roundHref, roundOrderForDay, ruleDayText, scheduleOccurrences, scheduleRuleText, scheduleTempPlace, usageDayOpen, usageStatus, usageValidityText, type FormSchedule, type FormScheduleRule, type RoundOrderRef, type ScheduleView, type UsageState } from "./form-schedule";
import { z } from "zod";
import { tempPlaceOf, withTempPlace, type TempPlace } from "./temp-place";
import type { RoundNotDone } from "./round-outcome";

/**
 * Driftrond i arbetsordern (2026-10-27, punkt 3; replaces 0.24.0's work order per occurrence, svar 1a 2026-10-26):
 * the work order is the holder of the round. A person creates a work order, says it is for a round, chooses the round and
 * the work order's period – start and end, one day, months or years (`plannedStartDate`–`dueDate`, with
 * `roundScheduleId` set and `roundOccurrence` empty). During the period that same work order gathers every occurrence:
 * starting the round registers a new occurrence (the protocol, carrying the schedule and the day in `values.round`) under
 * it, with its own day, person, protocol, deviations and time. Nothing is made by itself – no work order per day or per
 * start; the schedule still shows the occurrences that are due or late under the work order. One work order per round and
 * day: the periods of a round's work orders never overlap (a database trigger refuses it too).
 *
 * The work orders 0.24.0 made per occurrence (`roundOccurrence` set) are kept as they were and still read: they hold their
 * own day and are grouped under their round in the lists.
 *
 * Where the round is done is the work order's (2026-10-27 kväll: "Ronden är framför allt tidsreglerna som ställs in –
 * kund och plats hänger med från arbetsordern"): its customer, place, temporary place and project go into every protocol
 * started in it, and the lists show the round's place from it. A round planned before then may still have its own stored
 * customer and place; they are only the suggestion when its work order is made.
 *
 * Pure rules shared by Cloud, Local and the demo.
 */

/** The choices for the period when the work order is made: one day, a month or a year from the start (both days included). */
export const ROUND_PERIOD_PRESETS = [
  { id: "day", label: "En dag" },
  { id: "month", label: "En månad" },
  { id: "year", label: "Ett år" },
] as const;
export type RoundPeriodPreset = (typeof ROUND_PERIOD_PRESETS)[number]["id"];

/** The period's last day for a preset: the start itself, the day before the same day next month, or next year. */
export function roundPeriodEnd(start: string, preset: RoundPeriodPreset) {
  if (preset === "day") return start;
  return addDays(addMonths(start, preset === "month" ? 1 : 12), -1);
}

/** The longest period a round's work order may have (a work order is followed up, not left open for ever). */
export const ROUND_PERIOD_MAX_YEARS = 5;

export type RoundPeriod = { from: string; to: string };
const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** Why the period cannot be the work order's, or null. */
export function roundPeriodError(period: { from?: string | null; to?: string | null }): string | null {
  if (!isDay(period.from) || !isDay(period.to)) return "Ange arbetsorderns startdatum och slutdatum för ronden.";
  if (period.to < period.from) return "Slutdatum kan inte vara före startdatum.";
  if (period.to > addDays(addMonths(period.from, ROUND_PERIOD_MAX_YEARS * 12), -1)) return `Perioden får vara högst ${ROUND_PERIOD_MAX_YEARS} år.`;
  return null;
}

/**
 * Gäller (Ny driftrond i ett steg, 2026-12-02): the round's work order is made with the round, from the round's first day
 * either Tills vidare or till ett datum. Tills vidare is the longest period a work order may have (ROUND_PERIOD_MAX_YEARS), or the
 * round's own end when that comes first – not a period without end: the period's end is the work order's Klart senast, which
 * the overlap rule (and the database's trigger), the lists, the planning and the late occurrences all read, and a work order is
 * followed up rather than left open for ever. When it runs out, Starta rond makes the next period's work order at the same place.
 */
export const ROUND_VALIDITY = [
  { id: "open", label: "Tills vidare" },
  { id: "date", label: "Till ett datum" },
] as const;
export type RoundValidity = (typeof ROUND_VALIDITY)[number]["id"];

/** The period of the work order made with a new round. */
export function roundValidityPeriod(start: string, validity: { mode: RoundValidity; to?: string | null }, ruleEnd?: string | null): RoundPeriod {
  if (validity.mode === "date") return { from: start, to: validity.to ?? "" };
  const longest = addDays(addMonths(start, ROUND_PERIOD_MAX_YEARS * 12), -1);
  return { from: start, to: ruleEnd && ruleEnd >= start && ruleEnd < longest ? ruleEnd : longest };
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ange ett datum.");
const reference = z.string().min(1).max(100).nullable().default(null);
/** What Ny driftrond sends for the round's work order: its period and where (Var) – a customer's place or a machine. */
export const roundHolderInputSchema = z.object({ from: day, to: day, customerId: reference, facilityId: reference, machinePartId: reference });
export type RoundHolderInput = z.output<typeof roundHolderInputSchema>;

/** The round a work order holds for a period, or null (a 0.24.0 work order for one occurrence, or no round). */
export function roundHolderOf(task: { roundScheduleId?: string | null; roundOccurrence?: string | null; plannedStartDate?: string | null; dueDate?: string | null }): (RoundPeriod & { scheduleId: string }) | null {
  if (!task.roundScheduleId || task.roundOccurrence) return null;
  return { scheduleId: task.roundScheduleId, from: task.plannedStartDate ?? "", to: task.dueDate ?? "" };
}

/** The round a work order was made for, as lists and filters read it ("Rondordrar", grouped per round): either kind. */
export function roundOfWorkOrder(task: { roundScheduleId?: string | null; roundOccurrence?: string | null }) {
  return task.roundScheduleId ? { scheduleId: task.roundScheduleId, occurrence: task.roundOccurrence ?? null } : null;
}

/** A work order as the round views read it, from its stored fields. */
export function roundOrderRef(task: { id: string; status: string; title?: string; roundScheduleId?: string | null; roundOccurrence?: string | null; plannedStartDate?: string | null; dueDate?: string | null;
  customerId?: string | null; facilityId?: string | null; projectId?: string | null; /** The work order's data, for its temporary place (Local, the demo). */ data?: unknown; /** Its temporary place when the data is not read (Cloud). */ tempPlace?: unknown }): RoundOrderRef | null {
  if (!task.roundScheduleId) return null;
  // Where the occurrences are done (2026-10-27 kväll): the work order's customer, place, temporary place and project.
  const place = { customerId: task.customerId ?? null, facilityId: task.facilityId ?? null, projectId: task.projectId ?? null, tempPlace: task.data !== undefined ? tempPlaceOf(task.data) : scheduleTempPlace(task.tempPlace) };
  return task.roundOccurrence
    ? { scheduleId: task.roundScheduleId, id: task.id, status: task.status, title: task.title, occurrence: task.roundOccurrence, ...place }
    : { scheduleId: task.roundScheduleId, id: task.id, status: task.status, title: task.title, occurrence: null, from: task.plannedStartDate ?? "", to: task.dueDate ?? "", ...place };
}

const overlaps = (a: RoundPeriod, b: RoundPeriod) => a.from <= b.to && b.from <= a.to;

/**
 * Why the round's work order cannot have this period: the round already has another work order (not cancelled) whose
 * period overlaps, so one day would have two. `others` are the round's other work orders. Returns the refusal, or null.
 */
export function roundPeriodOverlapError(period: RoundPeriod, others: readonly RoundOrderRef[]): string | null {
  const taken = others.find((order) => order.status !== "CANCELLED" && !order.occurrence && order.from && order.to && overlaps(period, { from: order.from, to: order.to }));
  return taken ? `Ronden har redan arbetsordern ”${taken.title?.trim() || "Arbetsorder"}” för ${taken.from}–${taken.to}. Perioderna får inte gå omlott.` : null;
}

/**
 * Why a saved round work order cannot change like this: the round is fixed once an occurrence is registered in it, and the
 * period must still hold every registered occurrence. `occurrences` are the days of its protocols.
 */
export function roundHolderChangeError(previous: { scheduleId: string | null }, next: { scheduleId: string | null; from: string; to: string }, occurrences: readonly string[]): string | null {
  if (!occurrences.length) return null;
  if (previous.scheduleId !== next.scheduleId) return "Ronden kan inte bytas när rondtillfällen redan finns i arbetsordern.";
  const sorted = [...occurrences].sort();
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  return first < next.from || last > next.to ? `Perioden måste omfatta rondtillfällena som redan finns i arbetsordern (${first}–${last}).` : null;
}

/**
 * The work order's title when it is made from the round: the round's name (ärende #60, 2026-12-09: "Skyddsrond 2026-12-04–2031-12-03"
 * was hard to read). The period is the work order's Start and Klart senast, shown beside it – a one-day order keeps its day, so two
 * of the same round tell apart.
 */
export function roundHolderTitle(schedule: Pick<FormSchedule, "title">, period: RoundPeriod) {
  const name = schedule.title.trim() || "Driftrond";
  return (period.from && period.from === period.to ? `${name} ${period.from}` : name).slice(0, 200);
}

/** The word for a round's work order made Tills vidare, wherever its Klart senast would be shown (the choice's own name in Gäller). */
export const ROUND_OPEN_END_LABEL = "Tills vidare";

/**
 * Tills vidare (ärende #60, 2026-12-09): a round's work order made with Gäller Tills vidare has the longest period a work order may
 * have (ROUND_PERIOD_MAX_YEARS) as its Klart senast – a date five years ahead that said nothing. Such a period is shown as Tills
 * vidare; a period the person chose, or one the round's own end or Avsluta driftronden cut short, keeps its date.
 */
export function roundPeriodOpen(period: { from?: string | null; to?: string | null }): boolean {
  return isDay(period.from) && isDay(period.to) && period.to === addDays(addMonths(period.from, ROUND_PERIOD_MAX_YEARS * 12), -1);
}

/**
 * Ny arbetsorder för ronden: the address of a new work order that holds the round, with a period from `from` (a year by
 * default). The work order chooses its own customer and place (2026-10-27 kväll); a round planned before then that
 * has a customer and place stored gets them filled in as the suggestion – the only use left of those fields. The person may
 * change it all before saving; nothing is made until then.
 */
export function newRoundHolderHref(schedule: Pick<FormSchedule, "id"> & Partial<Pick<FormSchedule, "legacyPlace">>, from: string, preset: RoundPeriodPreset = "year") {
  const params = new URLSearchParams({ view: "workflow_task", taskType: "WORK_ORDER", roundScheduleId: schedule.id, roundFrom: from, roundTo: roundPeriodEnd(from, preset) });
  const legacy = schedule.legacyPlace;
  if (legacy?.customerId) params.set("customerId", legacy.customerId);
  if (legacy?.facilityId) params.set("facilityId", legacy.facilityId);
  return `/?${params}`;
}

const emptyOrderDetails = () => ({ executionNotes: "", deviations: "", materials: [], signature: { name: "", confirmed: false, signedAt: null }, closeNotes: "" });

/**
 * The round's work order as a task input (Local, the demo, tests): the customer, place and temporary place the person chose
 * (`place`; else a round's stored suggestion from before 2026-10-27 kväll), the round's responsible person, the period as Start
 * and Klart senast and the risk step (the full risk assessment is made on the work order, punkt 2). A project is the work
 * order's own choice (`place.projectId`); `projectOpen` false leaves a closed or archived one out.
 */
export function roundHolderDraft(schedule: Pick<FormSchedule, "id" | "title" | "assignedToUserId" | "assignedToName"> & Partial<Pick<FormSchedule, "legacyPlace" | "assignedGroupId">>, period: RoundPeriod,
  options: { projectOpen?: boolean; place?: { customerId?: string | null; facilityId?: string | null; projectId?: string | null; tempPlace?: TempPlace | null } } = {}) {
  const place = options.place ?? schedule.legacyPlace ?? null;
  const data = withTempPlace({ kind: "WORK_ORDER" as const, details: emptyOrderDetails(), riskStep: true }, place?.tempPlace ?? null);
  const projectId = options.place?.projectId ?? null;
  return {
    kind: "WORK_ORDER" as const,
    title: roundHolderTitle(schedule, period),
    description: "",
    status: "PLANNED" as const,
    projectId: options.projectOpen === false ? null : projectId,
    customerId: place?.customerId ?? null,
    facilityId: place?.facilityId ?? null,
    assignedToUserId: schedule.assignedToUserId ?? null,
    assignedToName: schedule.assignedToName ?? "",
    // Grupper (2026-12-04): a group's round makes its work orders for the group (left out where no group is set: Local, the demo).
    ...(schedule.assignedGroupId ? { assignedGroupId: schedule.assignedGroupId } : {}),
    dueDate: period.to,
    plannedStartDate: period.from,
    roundScheduleId: schedule.id,
    data,
  };
}

/**
 * The temporary place of a protocol started in a round's work order (2026-10-27 kväll): its own when it has one, else
 * the work order's – like the customer, place and project it takes from the work order. Returns the protocol's data.
 */
export function withRoundOrderTempPlace<T extends object>(taskData: T, orderData: unknown): T {
  return tempPlaceOf(taskData) ? taskData : withTempPlace(taskData, tempPlaceOf(orderData));
}

/** The round of a protocol's answers (`values.round`): the occurrence it registers. */
export function roundOfProtocolValues(data: unknown): { scheduleId: string; occurrence: string } | null {
  const round = (data as { kind?: string; details?: { values?: { round?: { scheduleId?: unknown; occurrence?: unknown } | null } } } | null)?.details?.values?.round;
  if (!round || typeof round.scheduleId !== "string" || !isDay(round.occurrence)) return null;
  return { scheduleId: round.scheduleId, occurrence: round.occurrence };
}

/** The refusal when a round is started for a day without a work order that holds it. */
export const roundHolderMissing = (occurrence: string) => `Ronden har ingen arbetsorder för ${occurrence}. Skapa en arbetsorder för ronden och ange dess period först.`;

/**
 * Which work order a protocol started from a round goes into (the server, Local and the demo): the one the person came
 * with when it holds the round for the day, else the round's work order for the day. Returns its id or the refusal.
 */
export function roundProtocolOrder(round: { scheduleId: string; occurrence: string }, chosen: string | null | undefined, orders: readonly RoundOrderRef[]): { id: string; error?: undefined } | { id?: undefined; error: string } {
  const own = orders.filter((order) => order.scheduleId === round.scheduleId);
  if (chosen) {
    const order = own.find((item) => item.id === chosen);
    if (!order) return { error: "Arbetsordern håller inte den här ronden. Starta ronden från rondens arbetsorder." };
    const holds = order.occurrence ? order.occurrence === round.occurrence : Boolean(order.from && order.to && order.from <= round.occurrence && round.occurrence <= order.to);
    return holds ? { id: order.id } : { error: `Arbetsorderns period omfattar inte ${round.occurrence}.` };
  }
  const order = roundOrderForDay(own, round.scheduleId, round.occurrence);
  return order ? { id: order.id } : { error: roundHolderMissing(round.occurrence) };
}

/**
 * The occurrences of the round within the work order's period before today that have no protocol yet: shown as late on
 * the work order (the schedule still shows what is due, punkt 3). At most `limit`, the latest first. Today's occurrence is
 * late too once the round's klockslag has passed (`now`, Swedish "HH:MM", 2026-10-28) – the same rule as Driftronder.
 */
export function lateOccurrencesInPeriod(rule: FormScheduleRule, period: RoundPeriod, started: ReadonlySet<string>, today: string, limit = 20, now?: string | null) {
  // Någon dag under veckan (issue #12): a week's occurrence is late only once its Sunday has passed (lastLateDay).
  const last = lastLateDay(rule, today, now);
  const end = period.to < last ? period.to : last;
  if (end < period.from) return [];
  return scheduleOccurrences(rule, period.from, end, 2000).filter((day) => !started.has(day)).reverse().slice(0, limit);
}

/** The round's first occurrence within the period from today on without a protocol: what Starta ronden starts. */
export function nextOccurrenceInPeriod(rule: FormScheduleRule, period: RoundPeriod, started: ReadonlySet<string>, today: string) {
  const from = period.from > today ? period.from : today;
  return scheduleOccurrences(rule, from, period.to, 400).find((day) => !started.has(day)) ?? null;
}

/**
 * Every check of a round's work order on save in one place, for Local and the demo (Cloud runs the same pieces against the
 * database): the round exists, the period is valid and free, and registered occurrences keep their round and days.
 * `others` are the round's other work orders, `occurrences` the days registered in this one. Returns the refusal, or null.
 */
export function roundHolderSaveError(input: { roundScheduleId: string | null; from: string; to: string; status: string }, previous: { roundScheduleId: string | null; roundOccurrence?: string | null } | null, context: { scheduleExists: boolean; others: readonly RoundOrderRef[]; occurrences: readonly string[] }): string | null {
  if (previous?.roundOccurrence) return input.roundScheduleId === previous.roundScheduleId ? null : "Rondens arbetsorder för ett tillfälle kan inte byta rond.";
  const change = roundHolderChangeError({ scheduleId: previous?.roundScheduleId ?? null }, { scheduleId: input.roundScheduleId, from: input.from, to: input.to }, context.occurrences);
  if (change) return change;
  if (!input.roundScheduleId) return null;
  if (!context.scheduleExists) return "Ronden hittades inte.";
  const period = { from: input.from, to: input.to };
  return roundPeriodError(period) ?? (input.status === "CANCELLED" ? null : roundPeriodOverlapError(period, context.others));
}

export type RoundOrderSummary = {
  /** `time`: the round's klockslag ("07:00", 2026-10-28), shown with the occurrence Starta ronden starts; null: the whole day. */
  round: { id: string; title: string; ruleText: string; time: string | null; /** Vid användning (2026-12-07): Starta kontroll instead of Starta ronden. */ usage?: boolean } | null;
  period: RoundPeriod | null;
  /** The occurrence Starta ronden starts now: today's, else the latest late one, else the next in the period. */
  occurrence: string | null;
  /** The occurrences in the period before today without a protocol (the latest first), each with its start link. */
  late: { date: string; href: string | null }[];
  /** Ej utfört (2026-10-28): the occurrences in the period recorded as not done, the latest first – handled, not late. */
  notDone: RoundNotDone[];
  href: string | null;
  notice: string | null;
};

/**
 * The round on its work order (Cloud, Local and the demo): which round and period the work order holds, Starta ronden for
 * the occurrence to do now as the protocol's link in this work order, and the late occurrences. A 0.24.0 work order for one
 * occurrence starts that day while it has no protocol. `started` are the days registered in the work order; `round` is
 * the schedule as the person may see it (null when gone or hidden).
 */
export function roundOrderSummary(order: { id: string; status: string; roundScheduleId?: string | null; roundOccurrence?: string | null; plannedStartDate?: string | null; dueDate?: string | null },
  round: (Pick<FormSchedule, "id" | "templateId" | "title" | "rule"> & Partial<Pick<FormSchedule, "assignedToUserId" | "assignedToName" | "templateMissing" | "templateUnpublished">>) | null,
  registered: ReadonlySet<string>, today: string, /** Swedish "HH:MM": today's occurrence is late once the klockslag has passed (2026-10-28). */ now?: string | null,
  /** Ej utfört (2026-10-28, Cloud): the round's active outcomes; a day recorded as not done is handled like a registered one. */ notDone: readonly RoundNotDone[] = []): RoundOrderSummary | null {
  if (!order.roundScheduleId) return null;
  if (!round) return { round: null, period: null, occurrence: null, late: [], notDone: [], href: null, notice: "Ronden finns inte längre, eller så får du inte se den." };
  const closed = order.status === "COMPLETED" || order.status === "CANCELLED";
  const formNotice = roundFormNotice(round);
  const link = (date: string) => formNotice || closed ? null : roundHref(round, { date, workOrderId: order.id });
  const holder = roundHolderOf(order);
  const period = holder ? { from: holder.from, to: holder.to } : { from: order.roundOccurrence ?? "", to: order.roundOccurrence ?? "" };
  // Vid användning (2026-12-07): a new check can be started any day of the period within the control's validity – several a day,
  // each its own protocol; nothing is ever late and a signed check never closes the work order.
  if (round.rule.usage) {
    const open = Boolean(holder) && !closed && period.from <= today && today <= period.to && usageDayOpen(round.rule, today);
    return {
      round: { id: round.id, title: round.title, ruleText: scheduleRuleText(round.rule), time: null, usage: true },
      period, occurrence: open ? today : null, late: [], notDone: [],
      notice: formNotice ?? (closed || open ? null : "Kontrollen kan inte startas i dag: dagen ligger utanför arbetsorderns eller kontrollens giltighet."),
      href: open ? link(today) : null,
    };
  }
  const marked = notDone.filter((item) => period.from <= item.occurrence && item.occurrence <= period.to).sort((a, b) => b.occurrence.localeCompare(a.occurrence));
  const started = new Set([...registered, ...marked.map((item) => item.occurrence)]);
  const late = holder ? lateOccurrencesInPeriod(round.rule, period, started, today, 20, now) : [];
  // Today's occurrence: the day, or this week's for "Någon dag under veckan" (issue #12).
  const todayKey = occurrenceOn(round.rule, today);
  const todayDue = Boolean(todayKey && period.from <= todayKey && todayKey <= period.to && !started.has(todayKey));
  const occurrence = !holder ? (order.roundOccurrence && !started.has(order.roundOccurrence) ? order.roundOccurrence : null)
    : todayDue ? todayKey : late[0] ?? nextOccurrenceInPeriod(round.rule, period, started, today);
  return {
    round: { id: round.id, title: round.title, ruleText: scheduleRuleText(round.rule), time: round.rule.time ?? null },
    period, occurrence, late: late.map((date) => ({ date, href: link(date) })), notDone: marked,
    notice: formNotice ?? (closed || occurrence ? null : "Inga fler rondtillfällen i arbetsorderns period."),
    href: occurrence ? link(occurrence) : null,
  };
}

/**
 * What a tap on a round does now (Driftronder, the round's own screen, the map): continue a started protocol, start the
 * occurrence in the round's work order for its day, or – when no work order holds that day – make that work order first
 * ("Skapa arbetsorder för ronden", punkt 3: nothing is made by itself). The occurrence is today's or a missed one, else the
 * next one. Null when the round is paused, ended or its form cannot be started.
 */
export function roundStartAction(schedule: Pick<FormSchedule, "id" | "templateId" | "title" | "active" | "templateMissing"> & Partial<Pick<FormSchedule, "assignedToUserId" | "assignedToName" | "legacyPlace">>
  & { overview: { current: { date: string; taskId?: string; workOrderId?: string } | null; next: string | null; nextTaskId: string | null; upcoming: { date: string; workOrderId?: string }[]; usage?: UsageState | null } }): { href: string; label: string; kind: "continue" | "start" | "create"; /** The occurrence it is for. */ date: string } | null {
  if (!schedule.active || schedule.templateMissing) return null;
  // Vid användning (2026-12-07): today's check – continue one that is going, else a new one in the work order holding today.
  const usage = schedule.overview.usage;
  if (usage) {
    if (!usage.open) return null;
    const going = usage.started.at(-1);
    if (going) return { href: roundHref(schedule, { date: going.day, taskId: going.taskId }), label: "Fortsätt kontroll", kind: "continue", date: going.day };
    if (!usage.workOrderId) return { href: newRoundHolderHref(schedule, usage.today), label: "Skapa arbetsorder för ronden", kind: "create", date: usage.today };
    return { href: roundHref(schedule, { date: usage.today, workOrderId: usage.workOrderId }), label: "Starta kontroll", kind: "start", date: usage.today };
  }
  const current = schedule.overview.current;
  const target = current ? { date: current.date, taskId: current.taskId ?? null, workOrderId: current.workOrderId ?? null }
    : schedule.overview.next ? { date: schedule.overview.next, taskId: schedule.overview.nextTaskId, workOrderId: schedule.overview.upcoming.find((item) => item.date === schedule.overview.next)?.workOrderId ?? null } : null;
  if (!target) return null;
  if (target.taskId) return { href: roundHref(schedule, target), label: "Fortsätt rond", kind: "continue", date: target.date };
  if (!target.workOrderId) return { href: newRoundHolderHref(schedule, target.date), label: "Skapa arbetsorder för ronden", kind: "create", date: target.date };
  return { href: roundHref(schedule, target), label: current ? "Starta rond" : "Starta nu", kind: "start", date: target.date };
}

/**
 * A usage control as the machine's card shows it (Kontroller vid användning, release B): its state, its validity in words, what
 * Starta does now and Ny kontroll while one is going. The same for Cloud and the demo. Null for a calendar round.
 */
/**
 * A round in a machine's tab Ronder (beslut 2026-12-11, "allt om en maskin på ett ställe"): what it is, how often, whether it is
 * paused, the day to do now and the next one, and what Starta does now – read from the round's own view, nothing made up.
 */
export function machineRoundOf(view: ScheduleView) {
  return {
    id: view.id, title: view.title, ruleText: view.ruleText, active: view.active, templateMissing: Boolean(view.templateMissing),
    current: view.overview.current?.date ?? null, next: view.overview.next ?? null, usage: Boolean(view.overview.usage), action: roundStartAction(view),
  };
}
export type MachineRound = ReturnType<typeof machineRoundOf>;

export function machineCheckOf(view: ScheduleView) {
  const usage = view.overview.usage;
  if (!usage) return null;
  return {
    id: view.id, title: view.title, ruleText: view.ruleText, active: view.active, templateMissing: Boolean(view.templateMissing),
    status: view.active ? usageStatus(usage) : { label: "Pausad", tone: "neutral" as const }, text: view.active ? usageValidityText(usage) : "",
    action: roundStartAction(view), newCheck: usage.started.length ? usageNewCheckHref(view) : null,
  };
}

/**
 * Ny kontroll (Vid användning, 2026-12-07): a further check today while one is going – several checks a day are allowed, each its
 * own protocol. Null when the control cannot be started now or no work order holds today (then the main action makes it).
 */
export function usageNewCheckHref(schedule: Pick<FormSchedule, "id" | "templateId" | "title" | "active" | "templateMissing"> & Partial<Pick<FormSchedule, "assignedToUserId" | "assignedToName">> & { overview: { usage?: UsageState | null } }) {
  const usage = schedule.overview.usage;
  if (!schedule.active || schedule.templateMissing || !usage?.open || !usage.workOrderId) return null;
  return roundHref(schedule, { date: usage.today, workOrderId: usage.workOrderId });
}

/**
 * Ronden är arbetsordern (2026-12-01, issue #12): while a round's protocol in the work order is going – registered with
 * its day (`occurrence`) and neither färdigställt nor utgått – the work order cannot be signed or färdigställd. Signera and
 * Färdigställ stay grey with this reason until the round's protocol is done. The same rule on the page, the server and the
 * tests; rows are the work order's tasks (Uppgifter), a round protocol carries its occurrence. Null when nothing is going.
 */
export const ROUND_RUNNING_REASON = "Ronden pågår. Färdigställ rondens protokoll först, sedan kan arbetsordern signeras och färdigställas.";
export function roundRunningReason(rows: readonly { status: string; occurrence?: string | null }[]): string | null {
  return rows.some((row) => row.occurrence && row.status !== "COMPLETED" && row.status !== "CANCELLED") ? ROUND_RUNNING_REASON : null;
}

/**
 * The period of the work order made when a round is started without one (issue #12: "arbetsordern är typen rond"): the
 * occurrence's day – for "Någon dag under veckan" to the week's Sunday – and never into another work order of the round
 * (`others`, its work orders), so the periods never overlap.
 */
export function startedRoundPeriod(rule: Pick<FormScheduleRule, "frequency" | "anyDay"> & Partial<Pick<FormScheduleRule, "usage" | "endDate">>, occurrence: string, others: readonly RoundOrderRef[] = []): RoundPeriod {
  // Vid användning (2026-12-07): one period-carrying work order for the control's validity (Tills vidare: the longest period a
  // work order may have), so every check is started in the same work order – never a work order per day or per check.
  let to = rule.usage ? roundValidityPeriod(occurrence, { mode: "open" }, rule.endDate).to : occurrenceLastDay(rule, occurrence);
  for (const order of others) if (order.status !== "CANCELLED" && !order.occurrence && order.from && order.from > occurrence && order.from <= to) to = addDays(order.from, -1);
  return { from: occurrence, to };
}

/**
 * Avsluta driftronden (2026-12-03, the chosen options): while a round's work order for a period is still running – its
 * period's end (Klart senast) is today or later, Swedish day – each occurrence is signed in its own protocol, so the work order
 * itself shows no "Signering och avslut" and its Färdigställ is "Avsluta driftronden": the question ends the period today, signs
 * and färdigställer the work order and stops the round. Once the period is over the ordinary Färdigställ and signing show again.
 * A 0.24.0 work order for one occurrence, a closed one or one without a round is never running. The same rule on the page, the
 * server and the demo.
 */
export function roundPeriodRunning(order: { kind?: string; status: string; roundScheduleId?: string | null; roundOccurrence?: string | null; dueDate?: string | null }, today: string): boolean {
  if (order.kind !== undefined && order.kind !== "WORK_ORDER") return false;
  if (!order.roundScheduleId || order.roundOccurrence) return false;
  if (order.status === "COMPLETED" || order.status === "CANCELLED") return false;
  return isDay(order.dueDate) && order.dueDate >= today;
}
/** The question on Avsluta driftronden, with the period's last day. */
export const roundEndQuestion = (to: string) => `Ronden gäller till och med ${isDay(to) ? ruleDayText(to) : to}. Vill du avsluta den i dag?`;
/** The server's refusal when a running round's work order is signed or färdigställd without ending the round. */
export const roundEndRefusal = (to: string) => `Ronden gäller till och med ${isDay(to) ? ruleDayText(to) : to}. Välj Avsluta driftronden för att avsluta den i dag. Varje rondtillfälle signeras i sitt eget protokoll.`;
/**
 * The period's new last day when the round is ended: today – never before the period's first day (a period not begun yet ends
 * on its first day) and never before an occurrence already registered in the work order (one started ahead keeps its day), so
 * the period stays valid and only gets shorter: it can never overlap another work order of the round.
 */
export function roundEndDay(period: RoundPeriod, today: string, occurrences: readonly string[] = []): string {
  return [period.from, ...occurrences.filter(isDay)].reduce((latest, day) => (day > latest ? day : latest), today);
}
