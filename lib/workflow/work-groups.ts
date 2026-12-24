import { z } from "zod";

/**
 * Grupper (2026-12-04, "Jag vill kalla det grupper som man kan ställa in under användare … kan man välja person eller gruppen
 * där det är lämpligt"): the company's groups of people, e.g. Snickare and Elektriker. Only an admin makes a group and changes who is
 * in it and who is Gruppansvarig, under Användare. A person can be in several groups.
 *
 * A group decides WHO gets a job, never WHAT anyone may do – the rights are unchanged. Wherever a responsible person is chosen
 * (arbetsorder, driftrond, underhållsplan and its work orders, avvikelse, booking in Planering) a group can be chosen instead:
 * - nobody has taken it (group, no person): every member sees it under Mina and got the notice;
 * - "Jag tar den": a member becomes the only responsible person; it leaves the others' Mina. The group stays on the job as where
 *   it came from, so the Gruppansvarig still follows it.
 * - Gruppansvarig (optional, one member): gets the reminders when nobody has taken a job or it is late (instead of the admins), and
 *   may hand out the group's jobs within the group. No other rights. Empty = everything goes to the admins as before.
 *
 * Pure: the input, the picker's values and the rules. The server (./work-groups-server.ts) checks the company and the rights.
 */

export const WORK_GROUP_LIMIT = 100;
export const WORK_GROUP_MEMBER_LIMIT = 500;
export const WORK_GROUP_NAME_MAX = 80;

const id = z.string().trim().min(1).max(100);
export const workGroupInputSchema = z.object({
  id: id.optional(),
  version: z.number().int().positive().optional(),
  name: z.string().trim().min(1, "Ge gruppen ett namn.").max(WORK_GROUP_NAME_MAX, `Högst ${WORK_GROUP_NAME_MAX} tecken.`),
  leadUserId: id.nullable().default(null),
  memberIds: z.array(id).max(WORK_GROUP_MEMBER_LIMIT).default([]),
});
export type WorkGroupInput = z.infer<typeof workGroupInputSchema>;

/** A group as the pickers and Användare show it. Members and the lead are active members of the company. */
export type WorkGroupView = {
  id: string; name: string; version: number;
  leadUserId: string | null; leadName: string;
  members: { id: string; name: string }[];
};

/** The Gruppansvarig must be in the group (else none). */
export function workGroupProblem(input: Pick<WorkGroupInput, "leadUserId" | "memberIds">): string | null {
  if (input.leadUserId && !input.memberIds.includes(input.leadUserId)) return "Gruppansvarig måste vara med i gruppen.";
  return null;
}

// ---------- the picker: a person or a group in one choice ----------

/** A group's value in a picker that also lists people (people keep their bare id). */
export const GROUP_VALUE_PREFIX = "group:";
export const groupValue = (groupId: string) => `${GROUP_VALUE_PREFIX}${groupId}`;

/** What the picker shows for a job: the person who has it, else its group, else nothing. */
export function assigneeValue(job: { assignedToUserId?: string | null; assignedGroupId?: string | null }): string {
  if (job.assignedToUserId) return job.assignedToUserId;
  if (job.assignedGroupId) return groupValue(job.assignedGroupId);
  return "";
}

/** The picker's value as the two fields: a person, a group, or neither. */
export function parseAssigneeValue(value: string | null | undefined): { userId: string | null; groupId: string | null } {
  const text = (value ?? "").trim();
  if (!text) return { userId: null, groupId: null };
  if (text.startsWith(GROUP_VALUE_PREFIX)) {
    const groupId = text.slice(GROUP_VALUE_PREFIX.length);
    return { userId: null, groupId: groupId || null };
  }
  return { userId: text, groupId: null };
}

/** The label of a group in a picker: its name and that it is a group. */
export const groupOptionLabel = (group: Pick<WorkGroupView, "name">) => `${group.name} (grupp)`;

/**
 * The groups a job's Ansvarig offers (ärende #41, 2026-12-06: every place where Ansvarig is chosen has them): the company's groups,
 * and the job's own group when it is not among them – a group removed since, or the list not read yet – under the name the job
 * stores, so the field always shows the group the job has and a save never drops it in silence.
 */
export function assigneeGroupChoices(groups: readonly Pick<WorkGroupView, "id" | "name">[], job: { assignedToUserId?: string | null; assignedGroupId?: string | null; assignedToName?: string }) {
  const own = job.assignedGroupId;
  if (!own || groups.some((group) => group.id === own)) return [...groups];
  return [...groups, { id: own, name: job.assignedToUserId ? "Gruppen" : job.assignedToName?.trim() || "Gruppen" }];
}

/**
 * One list for Ansvarig: "Ingen vald", the people, then the groups. `keep` keeps a value that is no longer listed (a person who
 * left, a group that was removed) choosable under its stored name, so a save never drops it in silence.
 */
export function assigneeChoices(people: readonly { id: string; name: string }[], groups: readonly Pick<WorkGroupView, "id" | "name">[], keep?: { value: string; name: string } | null, none = "Ingen vald") {
  const options = ["", ...people.map((person) => person.id), ...groups.map((group) => groupValue(group.id))];
  const labels: Record<string, string> = { "": none, ...Object.fromEntries(people.map((person) => [person.id, person.name])), ...Object.fromEntries(groups.map((group) => [groupValue(group.id), groupOptionLabel(group)])) };
  if (keep?.value && !options.includes(keep.value)) { options.push(keep.value); labels[keep.value] = keep.name || "Okänd"; }
  return { options, labels };
}

/** Planering's pseudo-choice "Ingen ansvarig" among the Ansvariga. */
export const UNALLOCATED_CHOICE = "unallocated";

/**
 * Planering's filter Ansvariga (Enhetlighet, släpp C, 2026-12-07: "filtret för ansvarig ska också kunna välja en Grupp"): the
 * chosen people (their ids), groups (`group:<id>`, as the pickers write a group) and "Ingen ansvarig". Nothing chosen shows everything.
 * A booking, round, maintenance job or job to book is shown when one of its people is chosen, or when its group is – the job is the
 * group's, whoever in it does it. "Ingen ansvarig" is a job with no person, no group and no name. Display only: the server has already
 * decided what the person may read.
 */
export function assigneeFilterMatches(row: { userIds: readonly (string | null | undefined)[]; groupId?: string | null; name?: string | null }, chosen: readonly string[]): boolean {
  if (!chosen.length) return true;
  const userIds = row.userIds.filter((id): id is string => Boolean(id));
  if (chosen.includes(UNALLOCATED_CHOICE) && !userIds.length && !row.groupId && !row.name) return true;
  if (userIds.some((id) => chosen.includes(id))) return true;
  return Boolean(row.groupId && chosen.includes(groupValue(row.groupId)));
}

// ---------- the rules ----------

export type GroupJob = { assignedToUserId: string | null; assignedGroupId: string | null };

/** Nobody has taken the group's job yet. */
export const openGroupJob = (job: GroupJob) => Boolean(job.assignedGroupId) && !job.assignedToUserId;

/** "Mina": the person has it, or it is an open job of one of their groups. */
export function isMineByGroup(job: GroupJob, userId: string, myGroupIds: ReadonlySet<string> | readonly string[]) {
  if (!userId) return false;
  if (job.assignedToUserId === userId) return true;
  const groups = myGroupIds instanceof Set ? myGroupIds : new Set(myGroupIds);
  return openGroupJob(job) && groups.has(job.assignedGroupId!);
}

/** "Jag tar den": only on an open job of a group the person is in. Null = allowed. */
export function takeRefusal(job: GroupJob & { status?: string }, userId: string, inGroup: boolean): string | null {
  if (job.status === "COMPLETED" || job.status === "CANCELLED") return "Det här är redan avslutat.";
  if (!job.assignedGroupId) return "Det här är inte tilldelat en grupp.";
  if (job.assignedToUserId === userId) return null;
  if (job.assignedToUserId) return "Någon annan har redan tagit uppgiften.";
  if (!inGroup) return "Du är inte med i gruppen.";
  return null;
}

/**
 * Dela ut (the Gruppansvarig or an admin): the group's job goes to one of the group's members. The lead hands out only within
 * their own group; the job keeps its group. Null = allowed.
 */
export function handOutRefusal(input: { job: GroupJob & { status?: string }; admin: boolean; actorIsLead: boolean; targetInGroup: boolean }): string | null {
  if (input.job.status === "COMPLETED" || input.job.status === "CANCELLED") return "Det här är redan avslutat.";
  if (!input.job.assignedGroupId) return "Det här är inte tilldelat en grupp.";
  if (!input.admin && !input.actorIsLead) return "Bara gruppansvarig eller en administratör kan dela ut gruppens uppgifter.";
  if (!input.targetInGroup) return "Personen är inte med i gruppen.";
  return null;
}

/**
 * What a save of Ansvarig means for the stored pair. `chosen` is the picker's value (a person or a group); `groupOf(userId)` says
 * whether the person is in the job's current group. Choosing a group gives the group with nobody yet. Choosing a person keeps the
 * job's group when the person is in it (handed out or taken within the group), else the group goes. Choosing nobody clears both.
 */
export function resolveAssignment(chosen: { userId: string | null; groupId: string | null }, current: GroupJob | null, personInCurrentGroup: boolean): GroupJob {
  if (chosen.groupId) return { assignedToUserId: null, assignedGroupId: chosen.groupId };
  if (!chosen.userId) return { assignedToUserId: null, assignedGroupId: null };
  return { assignedToUserId: chosen.userId, assignedGroupId: current?.assignedGroupId && personInCurrentGroup ? current.assignedGroupId : null };
}

/** The name a job shows for Ansvarig: the person's, else the group's. */
export const assigneeName = (job: GroupJob, names: { person?: string | null; group?: string | null }) =>
  job.assignedToUserId ? names.person ?? "" : job.assignedGroupId ? names.group ?? "" : "";

/** Who gets the reminders of a group's job: the Gruppansvarig while they are still in the group, else the admins (null). */
export const reminderLead = (group: { leadUserId: string | null; memberIds: readonly string[] }) =>
  group.leadUserId && group.memberIds.includes(group.leadUserId) ? group.leadUserId : null;
