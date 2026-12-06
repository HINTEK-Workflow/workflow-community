// Grupper (2026-12-04, lib/workflow/work-groups.ts): the picker's values, "Mina", "Jag tar den", Dela ut and what a save
// of Ansvarig keeps. The server's company and admin checks are in tests/work-groups.integration.ts.
import assert from "node:assert/strict";
import test from "node:test";
import {
  assigneeChoices, assigneeValue, groupValue, handOutRefusal, isMineByGroup, openGroupJob, parseAssigneeValue, reminderLead, resolveAssignment, takeRefusal, workGroupInputSchema, workGroupProblem,
} from "../lib/workflow/work-groups";

test("the picker: a person keeps the bare id, a group gets the prefix, and both read back", () => {
  assert.equal(assigneeValue({ assignedToUserId: "u1", assignedGroupId: "g1" }), "u1", "taken: the person");
  assert.equal(assigneeValue({ assignedToUserId: null, assignedGroupId: "g1" }), groupValue("g1"));
  assert.equal(assigneeValue({}), "");
  assert.deepEqual(parseAssigneeValue(groupValue("g1")), { userId: null, groupId: "g1" });
  assert.deepEqual(parseAssigneeValue("u1"), { userId: "u1", groupId: null });
  assert.deepEqual(parseAssigneeValue(""), { userId: null, groupId: null });
  const choices = assigneeChoices([{ id: "u1", name: "Anna" }], [{ id: "g1", name: "Snickare" }], { value: "gone", name: "Bertil" });
  assert.deepEqual(choices.options, ["", "u1", "group:g1", "gone"]);
  assert.equal(choices.labels["group:g1"], "Snickare (grupp)");
  assert.equal(choices.labels.gone, "Bertil", "a value no longer listed stays choosable under its name");
});

test("Mina: the person's own job, or an open job of one of their groups – not one a colleague took", () => {
  const groups = new Set(["g1"]);
  assert.equal(isMineByGroup({ assignedToUserId: null, assignedGroupId: "g1" }, "u1", groups), true);
  assert.equal(isMineByGroup({ assignedToUserId: "u2", assignedGroupId: "g1" }, "u1", groups), false, "taken by someone else: gone from the others' Mina");
  assert.equal(isMineByGroup({ assignedToUserId: "u1", assignedGroupId: "g1" }, "u1", groups), true);
  assert.equal(isMineByGroup({ assignedToUserId: null, assignedGroupId: "g2" }, "u1", groups), false, "another group's job");
  assert.equal(openGroupJob({ assignedToUserId: null, assignedGroupId: "g1" }), true);
});

test("Jag tar den: only an open job of a group the person is in", () => {
  const open = { assignedToUserId: null, assignedGroupId: "g1", status: "PLANNED" };
  assert.equal(takeRefusal(open, "u1", true), null);
  assert.match(takeRefusal(open, "u1", false) ?? "", /inte med i gruppen/);
  assert.match(takeRefusal({ ...open, assignedToUserId: "u2" }, "u1", true) ?? "", /redan tagit/);
  assert.equal(takeRefusal({ ...open, assignedToUserId: "u1" }, "u1", true), null, "taking one's own again changes nothing");
  assert.match(takeRefusal({ ...open, assignedGroupId: null }, "u1", true) ?? "", /inte en grupps/);
  assert.match(takeRefusal({ ...open, status: "COMPLETED" }, "u1", true) ?? "", /avslutat/);
});

test("Dela ut: the Gruppansvarig or an admin, only to someone in the group", () => {
  const job = { assignedToUserId: null, assignedGroupId: "g1", status: "PLANNED" };
  assert.equal(handOutRefusal({ job, admin: false, actorIsLead: true, targetInGroup: true }), null);
  assert.equal(handOutRefusal({ job, admin: true, actorIsLead: false, targetInGroup: true }), null);
  assert.match(handOutRefusal({ job, admin: false, actorIsLead: false, targetInGroup: true }) ?? "", /gruppansvarig/);
  assert.match(handOutRefusal({ job, admin: true, actorIsLead: false, targetInGroup: false }) ?? "", /inte med i gruppen/);
});

test("a save of Ansvarig: a group starts open, a person in the group keeps it, another person or nobody lets it go", () => {
  const current = { assignedToUserId: null, assignedGroupId: "g1" };
  assert.deepEqual(resolveAssignment({ userId: null, groupId: "g2" }, current, false), { assignedToUserId: null, assignedGroupId: "g2" });
  assert.deepEqual(resolveAssignment({ userId: "u1", groupId: null }, current, true), { assignedToUserId: "u1", assignedGroupId: "g1" });
  assert.deepEqual(resolveAssignment({ userId: "u9", groupId: null }, current, false), { assignedToUserId: "u9", assignedGroupId: null });
  assert.deepEqual(resolveAssignment({ userId: null, groupId: null }, current, false), { assignedToUserId: null, assignedGroupId: null });
  assert.deepEqual(resolveAssignment({ userId: "u1", groupId: null }, null, false), { assignedToUserId: "u1", assignedGroupId: null });
});

test("the group's input and the Gruppansvarig", () => {
  assert.throws(() => workGroupInputSchema.parse({ name: " " }));
  assert.deepEqual(workGroupInputSchema.parse({ name: "Snickare" }), { name: "Snickare", leadUserId: null, memberIds: [] });
  assert.match(workGroupProblem({ leadUserId: "u1", memberIds: ["u2"] }) ?? "", /måste vara med/);
  assert.equal(workGroupProblem({ leadUserId: "u1", memberIds: ["u1"] }), null);
  assert.equal(reminderLead({ leadUserId: "u1", memberIds: ["u1"] }), "u1");
  assert.equal(reminderLead({ leadUserId: "u1", memberIds: [] }), null, "a lead who left the group: the admins again");
  assert.equal(reminderLead({ leadUserId: null, memberIds: ["u1"] }), null);
});
