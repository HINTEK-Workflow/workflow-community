import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AliasMap } from "../lib/ai/alias";
import { disabledAiSharingPolicy, type AiSharingPolicy } from "../lib/ai/sharing-policy";
import { EVENT_OWNER_TEXT, EVENT_UPKEEP_OFF_TEXT, eventReadTool, eventRecord, eventRefusal, type EventOwner } from "../lib/agent-runs/event-record";
import { scheduledMaterial } from "../lib/agents/ai-sharing";
import { checkMission, type MissionFacts } from "../lib/agents/check";
import { eventInWords, interpretMission } from "../lib/agents/interpret";
import { AGENT_EVENTS, EVENT_NEEDS, eventRunKey, eventTargets, isConditionEvent, MISSION_EVENT_KEYS, missionScheduleSchema, missionScheduleText } from "../lib/agents/model";
import { readNeeds } from "../lib/agents/recipients";
import { TOOL_CATALOG } from "../lib/tools/catalog";

// Start på händelser (agenten steg 6, 2026-12-13; docs/agent-design.md avsnitt 5): the new event "När en ny arbetsorder skapas" and
// the pure parts of the engine's third entrance – who may be told about an event, which read tool fetches its record, and what of
// the answer goes to the model. The database side – one run per event, a write that becomes a proposal and is never carried out, the
// record the owner may not read, the other company, no loops – is tests/agent-runs-event.integration.ts.

const policy: AiSharingPolicy = { ...disabledAiSharingPolicy, enabled: true, shareChatContent: true, shareWork: true, shareCustomers: true, shareMachines: true };
const owner = (patch: Partial<{ admin: boolean; rights: string[]; modules: string[] }> = {}): EventOwner => {
  const facts = { admin: false, rights: ["work-order:read"], modules: ["upkeep", "invoicing", "self_inspection"], ...patch };
  return { admin: facts.admin, can: (right) => facts.rights.includes(right), moduleOn: (module) => facts.modules.includes(module) };
};

test("the new event: its key, its words in the list, what its owner must be able to read, and one run per order", () => {
  assert.ok((MISSION_EVENT_KEYS as readonly string[]).includes("work_order_created"));
  assert.equal(AGENT_EVENTS.work_order_created, "När en ny arbetsorder skapas");
  assert.deepEqual(Object.keys(AGENT_EVENTS).sort(), [...MISSION_EVENT_KEYS].sort(), "every event has its words");
  assert.deepEqual(EVENT_NEEDS.work_order_created, { rights: ["work-order:read"] });
  assert.equal(isConditionEvent("work_order_created"), false, "a change someone makes, told where it is made – not found by the sweep");
  assert.equal(missionScheduleSchema.safeParse({ kind: "event", event: "work_order_created" }).success, true);
  assert.equal(missionScheduleText({ kind: "event", event: "work_order_created", time: "07:00" }), "När en ny arbetsorder skapas");
  assert.equal(eventRunKey("m1", "created:t1"), "m1@event:created:t1");
  const mission = (id: string) => ({ id, status: "active", schedule: { kind: "event" as const, event: "work_order_created" as const, time: "07:00" }, recentRuns: 0 });
  assert.deepEqual(eventTargets([mission("a"), mission("self")], { key: "work_order_created", byMissionId: "self" }).run.map((item) => item.id), ["a"], "never the mission whose own change it was");
});

test("the words: a new work order is its own event and takes nothing from the completed or the late one", () => {
  for (const words of ["när en ny arbetsorder skapas", "när en arbetsorder skapas, föreslå ansvarig", "så fort en ny arbetsorder kommer in", "varje gång det kommer en ny arbetsorder", "när en arbetsorder läggs upp"])
    assert.equal(eventInWords(words), "work_order_created", words);
  assert.equal(eventInWords("när en arbetsorder blir klar"), "work_order_completed");
  assert.equal(eventInWords("när en arbetsorder färdigställs"), "work_order_completed");
  assert.equal(eventInWords("när en arbetsorder har passerat klart senast"), "work_order_overdue");
  assert.equal(eventInWords("när en arbetsorder är försenad"), "work_order_overdue");
  // "skapa en arbetsorder" is what the agent is to do, and a work order made as part of another event belongs to that event.
  assert.equal(eventInWords("när en avvikelse registreras, skapa en arbetsorder"), "deviation_created");
  assert.equal(eventInWords("när ett maskinlarm kommer, skapa en arbetsorder"), "machine_alarm");
  assert.equal(eventInWords("när en offert accepteras och en arbetsorder skapas"), "quote_accepted");
  assert.equal(eventInWords("varje måndag, skapa en arbetsorder"), null);
});

test("Tolka: the event's own words never ask the agent to make work orders", () => {
  const notice = interpretMission("När en ny arbetsorder skapas, skicka en notis med en sammanfattning");
  assert.equal(notice.draft.templateKey, "custom");
  assert.deepEqual(notice.draft.schedule, { kind: "event", event: "work_order_created", time: "07:00" });
  assert.equal(notice.draft.target.kind, "report", "a report: nothing in the words asks for a change");
  assert.ok(notice.draft.scope.sources?.includes("work_orders"));
  const assign = interpretMission("När en ny arbetsorder skapas, sätt ansvarig på den");
  assert.deepEqual(assign.draft.target.tools, ["update_task"], "what the words do ask for is kept, and creating is not among it");
});

test("Kontrollera and the recipients: the owner – and a colleague who is to get the result – must be able to read work orders", () => {
  const facts = (rights: string[]): MissionFacts => ({
    now: new Date("2026-12-13T09:00:00Z"), server: true, ownerActive: true, admin: false, modulesOn: ["customers", "projects", "upkeep"], rights, missionCount: 0,
    ai: { ready: true, reason: null }, credits: { system: true, balance: 10 }, connections: { facebook: { connected: false, publishing: false, name: null }, instagram: { connected: false, publishing: false, name: null }, linkedin: { connected: false, publishing: false, name: null } },
    news: false, projects: {}, rounds: {},
  });
  const draft = { name: "Ny arbetsorder", instruction: "Sammanfatta den nya arbetsordern och säg vad som saknas", templateKey: "custom", scope: { projectIds: [], roundScheduleId: null, sources: ["work_orders"] },
    schedule: { kind: "event", event: "work_order_created", time: "07:00" }, target: { kind: "report", publish: "draft", channels: [] }, feedback: ["NOTICE"] };
  assert.deepEqual(checkMission(draft, facts(["work-order:read"]), { creating: true }).problems, []);
  assert.match(checkMission(draft, facts([]), { creating: true }).problems.map((item) => item.message).join(" "), /Du saknar behörighet att läsa arbetsordrar/);
  assert.ok(readNeeds(checkMission(draft, facts(["work-order:read"]), { creating: true }).draft!).includes("work-order:read"));
});

test("nothing is read for an event the owner may not read: a right or module lost stops with the owner, Underhåll off passes by itself", () => {
  assert.equal(eventRefusal(owner(), "work_order_created"), null);
  assert.deepEqual(eventRefusal(owner({ rights: [] }), "work_order_created"), { stop: "owner", reason: EVENT_OWNER_TEXT });
  assert.equal(eventRefusal(owner({ admin: true, rights: [] }), "work_order_created"), null, "an administrator reads work orders");
  assert.deepEqual(eventRefusal(owner({ rights: [] }), "work_order_overdue"), { stop: "owner", reason: EVENT_OWNER_TEXT });
  assert.deepEqual(eventRefusal(owner({ admin: true, modules: ["upkeep"] }), "invoice_overdue"), { stop: "owner", reason: EVENT_OWNER_TEXT }, "the event's part of Workflow is off");
  assert.deepEqual(eventRefusal(owner({ rights: ["invoicing:read"] }), "credential_expiring"), { stop: "owner", reason: EVENT_OWNER_TEXT }, "the whole company's: an administrator");
  assert.deepEqual(eventRefusal(owner({ modules: [] }), "machine_alarm"), { stop: "module", reason: EVENT_UPKEEP_OFF_TEXT });
  assert.equal(eventRefusal(owner(), "machine_alarm"), null, "the right to Underhåll is the route's, asked through the read tool");
  assert.equal(eventRefusal(owner({ rights: [] }), "deviation_created"), null);
});

test("the record is fetched with the owner's own read tool – a tool that only reads", () => {
  const event = (key: string) => ({ key, recordId: "r1", title: "Hemlig rubrik" });
  for (const key of ["work_order_created", "work_order_completed", "work_order_overdue"]) assert.deepEqual(eventReadTool(event(key)), { tool: "get_task", input: { taskId: "r1" } }, key);
  assert.deepEqual(eventReadTool(event("machine_alarm")), { tool: "list_machine_alarms", input: {} });
  for (const key of MISSION_EVENT_KEYS) { const read = eventReadTool(event(key)); if (read) assert.equal(TOOL_CATALOG[read.tool].effect, "read", key); }
  assert.equal(eventReadTool(event("quote_accepted")), null);
});

test("händelse for a work order: the record's fields as the tool answered, never the event's own title, a price or a material row", () => {
  const event = { key: "work_order_created", recordId: "t1", title: "Rubriken som händelsen bar" };
  const answer = { id: "t1", kind: "WORK_ORDER", title: "Byt pump hos Elbolaget AB", description: "Anna Andersson ringde. Pumpen läcker.", status: "PLANNED", plannedStartDate: "2026-12-14", dueDate: "2026-12-18",
    assignedToName: "Bertil Berg", customer: { id: "c1", name: "Elbolaget AB" }, project: { id: "p1", name: "Pumphuset" }, details: { materials: [{ name: "Pump", unitPrice: "4200", markupPercent: "20" }] }, url: "/?view=workflow_task&taskId=t1" };
  const record = eventRecord(event, answer)!;
  assert.deepEqual(record, { slag: "work_order_created", id: "t1", rubrik: "Byt pump hos Elbolaget AB", beskrivning: "Anna Andersson ringde. Pumpen läcker.", status: "PLANNED", start: "2026-12-14", klartSenast: "2026-12-18",
    ansvarig: "Bertil Berg", kund: "Elbolaget AB", projekt: "Pumphuset" });
  assert.doesNotMatch(JSON.stringify(record), /4200|markup|materials|url|Rubriken som händelsen bar/);
  // Not there for the owner: nothing of the event is told.
  assert.equal(eventRecord(event, null), null);
  assert.equal(eventRecord(event, { ...answer, id: "another" }), null);
  assert.equal(eventRecord(event, { ...answer, kind: "FORM" }), null, "a work order's event is about a work order");
});

test("händelse goes out like the rest of the material: names as placeholders, the customer only under the company's choice Kunder", () => {
  const event = { key: "work_order_created", recordId: "t1", title: "x" };
  const record = eventRecord(event, { id: "t1", kind: "WORK_ORDER", title: "Byt pump hos Elbolaget AB", description: "Bertil Berg tar det. Ring 070-123 45 67.", status: "PLANNED", plannedStartDate: "", dueDate: "", assignedToName: "Bertil Berg",
    customer: { name: "Elbolaget AB" }, project: { name: "Pumphuset" } })!;
  const alias = new AliasMap();
  const sent = scheduledMaterial(policy, alias, { arbetsordrar: [], händelse: record }) as { händelse: Record<string, unknown> };
  assert.deepEqual({ ansvarig: sent.händelse.ansvarig, kund: sent.händelse.kund, projekt: sent.händelse.projekt }, { ansvarig: "[Person 1]", kund: "[Kund 1]", projekt: "[Projekt 1]" });
  assert.equal(sent.händelse.rubrik, "Byt pump hos [Kund 1]");
  assert.doesNotMatch(JSON.stringify(sent), /Elbolaget|Bertil|Pumphuset|070-123/);
  assert.equal(sent.händelse.id, "t1", "the id stays, so a tool can be given it");
  assert.equal(alias.restore("[Kund 1] och [Person 1]"), "Elbolaget AB och Bertil Berg", "the owner reads the real names again");
  // Kunder off: the customer is not told, and its name inside the title is still a placeholder.
  const without = scheduledMaterial({ ...policy, shareCustomers: false }, new AliasMap(), { händelse: record }) as { händelse: Record<string, unknown> };
  assert.equal(without.händelse.kund, null);
  assert.doesNotMatch(JSON.stringify(without), /Elbolaget/);
  // A new customer's name is a customer's name.
  const customer = eventRecord({ key: "customer_created", recordId: "c9", title: "Kabelfirman AB" }, null)!;
  assert.deepEqual(customer, { slag: "customer_created", id: "c9", kund: "Kabelfirman AB" });
  assert.equal((scheduledMaterial(policy, new AliasMap(), { händelse: customer }) as { händelse: Record<string, unknown> }).händelse.kund, "[Kund 1]");
  assert.equal((scheduledMaterial({ ...policy, shareCustomers: false }, new AliasMap(), { händelse: customer }) as { händelse: Record<string, unknown> }).händelse.kund, null);
});

test("händelse for a machine alarm: the alarm out of the tool's answer with the same machine's latest events; other events keep their words", () => {
  const row = (id: string, patch: Record<string, unknown> = {}) => ({ id, occurredAt: "2026-12-13T07:00:00.000Z", type: "alarm", code: "E12", severity: "fault", state: "raised", text: "Övertemperatur", sourceName: "Press 4", partId: "p4", partPath: "Linje 2 › Press 4", url: "/?view=maintenance&part=p4", ...patch });
  const answer = { days: 14, total: 4, raised: [row("a1")], recent: [row("a1"), row("a0", { code: "E07", text: "Lågt tryck", state: "cleared" }), row("b1", { partId: "p9", sourceName: "Fläkt 1", text: "Annat larm" })], observations: [{ title: "Kommer oftare" }] };
  const event = { key: "machine_alarm", recordId: "a1", title: "Övertemperatur" };
  assert.deepEqual(eventRecord(event, answer), { slag: "machine_alarm", id: "a1", rubrik: "Övertemperatur", kod: "E12", text: "Övertemperatur", nivå: "fault", läge: "raised", tid: "2026-12-13T07:00:00.000Z", källa: "Press 4", del: "Linje 2 › Press 4",
    senaste: [{ kod: "E07", text: "Lågt tryck", nivå: "fault", läge: "cleared", tid: "2026-12-13T07:00:00.000Z" }] });
  // Not among the latest the tool shows: the route let the owner read the company's alarms, so the event's own words stand.
  assert.deepEqual(eventRecord({ ...event, recordId: "older" }, answer), { slag: "machine_alarm", id: "older", rubrik: "Övertemperatur" });
  assert.equal(eventRecord(event, null), null, "no answer: nothing is told");
  assert.deepEqual(eventRecord({ key: "quote_accepted", recordId: "q1", title: "Offert 12" }, null), { slag: "quote_accepted", id: "q1", rubrik: "Offert 12" }, "as before steg 6");
});

test("the third entrance stands on the second: it has no proposal, no Tillåt alltid and no tool runner of its own", () => {
  const source = readFileSync("lib/agent-runs/start-from-event.ts", "utf8");
  assert.match(source, /runMissionWork<EventStop>\(/);
  for (const never of ["./always", "aiProposal", "applyProposal", "createMissionTools", "createRunTools", "prisma"]) assert.equal(source.includes(never), false, never);
  // Every place that makes one work order tells it through the one helper, with the order's own id as the event's.
  const helper = readFileSync("lib/agents/events.ts", "utf8");
  assert.match(helper, /key: "work_order_created", id: `created:\$\{order\.id\}`/);
  for (const file of ["app/api/workflow-tasks/route.ts", "lib/kfid/rounds-server.ts", "lib/machine/alarm-orders.ts", "lib/operator/maintenance-adapter.ts", "lib/quotes/flow-server.ts", "lib/self-inspection/deviation-link-server.ts"])
    assert.match(readFileSync(file, "utf8"), /emitWorkOrderCreated\(\{/, file);
  for (const file of ["lib/kfid/cloud-import.ts", "features/demo/demo-backend.ts"]) assert.equal(readFileSync(file, "utf8").includes("emitWorkOrderCreated"), false, `${file}: an import of many and the demo tell nothing`);
});
