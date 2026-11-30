import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  cleanRiskAnswers, DEFAULT_RISK_DRAW, DEFAULT_RISK_QUESTIONS, drawForStep, drawRiskQuestions, knownRiskQuestions, LEGACY_RISK_QUESTIONS, RISK_BANK_MAX, riskAnswerLabel, riskAnswerOutcome,
  riskBankFor, riskBankSchema, riskQuestionSchema, riskQuestionSettingsOf, riskQuestionsView, riskRuleText, riskStepOffFor, seededRandom, storedRiskQuestionSettings, vetAskedQuestions, type RiskQuestion,
} from "../lib/workflow/risk-questions";
import { askedRiskQuestions, questionsToStore, riskCheckOf, riskStepApplies, riskStepReportFacts, riskStepState, stampRiskStep, type RiskCheck } from "../lib/workflow/risk-step";
import { localRiskStepContext } from "../lib/workflow/risk-step-local";
import { firstUnanswered, nextQuestionIndex, showsExtendedChoice } from "../lib/workflow/risk-step-paging";
import { keepWorkAreas } from "../lib/workflow/work-profile";

// Riskfrågor (2026-11-30): the company's own questions, a random draw per risk step, rules per question and the asked
// questions stored with the answers.

const yesNo = (id: string, extra: Partial<RiskQuestion> = {}): RiskQuestion => riskQuestionSchema.parse({ id, text: `Fråga ${id}`, short: id, type: "yesnounsure", ...extra });
const bank = (count: number, mandatory: string[] = []) => Array.from({ length: count }, (_, index) => yesNo(`q${index + 1}`, { mandatory: mandatory.includes(`q${index + 1}`) }));
const workOrder = (riskCheck?: object, extra: object = {}) => ({ kind: "WORK_ORDER", status: "PLANNED", data: { kind: "WORK_ORDER", details: {}, riskStep: true, ...(riskCheck ? { riskCheck } : {}), ...extra } });
const noContext = { extended: null, workOrder: null };

test("the starting bank: twenty questions in Workflow's own words, the earlier five among them, three mandatory", () => {
  assert.equal(DEFAULT_RISK_QUESTIONS.length, RISK_BANK_MAX);
  assert.ok(riskBankSchema.safeParse(DEFAULT_RISK_QUESTIONS).success);
  for (const id of LEGACY_RISK_QUESTIONS.map((question) => question.id)) assert.ok(DEFAULT_RISK_QUESTIONS.some((question) => question.id === id), id);
  assert.deepEqual(DEFAULT_RISK_QUESTIONS.filter((question) => question.mandatory).map((question) => question.id), ["deenergized", "competence", "special"]);
  // Not only electrical work: the first question names other energy too.
  assert.match(DEFAULT_RISK_QUESTIONS[0]!.text, /tryck, rörelse eller värme/);
  // No standards, publishers or organisation names (copyright precaution).
  for (const question of DEFAULT_RISK_QUESTIONS) assert.doesNotMatch(question.text, /\b(SS|EN|IEC|ISO|AFS|ELSÄK)[\s-]?\d|Arbetsmiljöverket|Elsäkerhetsverket/);
  assert.equal(new Set(DEFAULT_RISK_QUESTIONS.map((question) => question.id)).size, RISK_BANK_MAX);
});

test("the draw: the mandatory questions always, the rest at random, in the bank's order and as many as set", () => {
  const questions = bank(12, ["q2", "q9"]);
  // An injected random that always takes the first remaining question of the pool.
  const first = drawRiskQuestions(questions, { on: true, size: 5 }, () => 0);
  assert.deepEqual(first.map((question) => question.id), ["q1", "q2", "q3", "q4", "q9"], "q2 and q9 count toward the five");
  const last = drawRiskQuestions(questions, { on: true, size: 5 }, () => 0.999);
  assert.deepEqual(last.map((question) => question.id), ["q2", "q8", "q9", "q10", "q11", "q12"].filter((id) => id !== "q8"), "the last of the pool each time");
  assert.equal(drawRiskQuestions(questions, { on: true, size: 5 }).length, 5);
  // More mandatory than the size: all of them, nothing else.
  assert.deepEqual(drawRiskQuestions(bank(8, ["q1", "q3", "q5"]), { on: true, size: 2 }, () => 0).map((question) => question.id), ["q1", "q3", "q5"]);
  // A bank no larger than the size, or the draw off: every question.
  assert.equal(drawRiskQuestions(bank(4), { on: true, size: 5 }).length, 4);
  assert.equal(drawRiskQuestions(bank(5), { on: true, size: 5 }).length, 5);
  assert.equal(drawRiskQuestions(bank(12), { on: false, size: 5 }).length, 12);
});

test("the draw is the same for the same step and differs between steps", () => {
  const ids = (seed: string) => drawForStep(DEFAULT_RISK_QUESTIONS, DEFAULT_RISK_DRAW, seed).map((question) => question.id).join();
  assert.equal(ids("order-1"), ids("order-1"), "a reload of the same step asks the same questions");
  const seen = new Set(["a", "b", "c", "d", "e", "f", "g", "h"].map((seed) => ids(`order-${seed}`)));
  assert.ok(seen.size > 1, "not the same five every time");
  for (const seed of ["x", "y", "z"]) {
    const drawn = drawForStep(DEFAULT_RISK_QUESTIONS, DEFAULT_RISK_DRAW, seed);
    assert.equal(drawn.length, 5);
    for (const id of ["deenergized", "competence", "special"]) assert.ok(drawn.some((question) => question.id === id), `${id} is always asked`);
  }
  const random = seededRandom("same");
  const values = [random(), random(), random()];
  assert.ok(values.every((value) => value >= 0 && value < 1));
  const again = seededRandom("same");
  assert.deepEqual([again(), again(), again()], values);
});

test("rules: which answers stop the work or require an action, per answer type", () => {
  const legacy = LEGACY_RISK_QUESTIONS[0]!;
  assert.equal(riskAnswerOutcome(legacy, "yes"), "ok");
  assert.equal(riskAnswerOutcome(legacy, "no"), "action", "before 2026-11-30 Nej required the extended assessment");
  assert.equal(riskAnswerOutcome(legacy, "unsure"), "action");
  assert.equal(riskAnswerOutcome(legacy, undefined), null);
  const stopOnNo = riskQuestionSchema.parse({ id: "x", text: "Frånkopplat", type: "yesno", outcomes: { yes: "ok", no: "stop" } });
  assert.equal(riskAnswerOutcome(stopOnNo, "no"), "stop");
  assert.equal(riskAnswerOutcome(stopOnNo, "unsure"), null, "Ja/Nej has no Osäker");
  assert.equal(riskRuleText(stopOnNo), "Nej stoppar arbetet.");
  const choice = riskQuestionSchema.parse({ id: "c", text: "Underlag", type: "choice", options: [{ id: "a", label: "Torrt", outcome: "ok" }, { id: "b", label: "Halt", outcome: "action" }, { id: "c", label: "Is", outcome: "stop" }] });
  assert.equal(riskAnswerOutcome(choice, "b"), "action");
  assert.equal(riskAnswerOutcome(choice, "c"), "stop");
  assert.equal(riskAnswerOutcome(choice, "zz"), null, "an unknown option is no answer");
  assert.equal(riskAnswerLabel(choice, "c"), "Is");
  assert.equal(riskQuestionSchema.safeParse({ id: "c", text: "Ett val", type: "choice", options: [{ id: "a", label: "Bara ett" }] }).success, false, "a choice needs two options");
  const wind = riskQuestionSchema.parse({ id: "w", text: "Vindstyrka", type: "number", unit: "m/s", min: 0, max: 12, outside: "stop" });
  assert.equal(riskAnswerOutcome(wind, 8), "ok");
  assert.equal(riskAnswerOutcome(wind, 12.5), "stop");
  assert.equal(riskAnswerOutcome(wind, "8"), null, "a number is stored as a number");
  assert.equal(riskAnswerLabel(wind, 12.5), "12,5 m/s");
  assert.equal(riskRuleText(wind), "Ett värde under 0 eller över 12 m/s stoppar arbetet.");
  assert.equal(riskQuestionSchema.safeParse({ id: "w", text: "Fel", type: "number", min: 5, max: 1 }).success, false);
  const note = riskQuestionSchema.parse({ id: "t", text: "Vem är kontaktperson?", type: "text" });
  assert.equal(riskAnswerOutcome(note, "Anna"), "ok");
  assert.equal(riskAnswerOutcome(note, "  "), null);
  assert.deepEqual(cleanRiskAnswers([wind, note, choice], { w: 3, t: " Anna ", c: "zz", other: "yes" }), { w: 3, t: "Anna" });
});

test("the risk step follows each question's rule; a stop is said as such", () => {
  const questions = [yesNo("a"), riskQuestionSchema.parse({ id: "b", text: "Frånkopplat", type: "yesno", outcomes: { yes: "ok", no: "stop" } }), riskQuestionSchema.parse({ id: "n", text: "Höjd", type: "number", unit: "m", max: 2 })];
  const base = { level: "simplified", questions, confirmedBy: "", confirmedAt: null };
  let state = riskStepState(workOrder({ ...base, answers: {} }), noContext);
  assert.deepEqual(state.unanswered, ["a", "b", "n"], "the asked questions, not the fixed five");
  state = riskStepState(workOrder({ ...base, answers: { a: "yes", b: "yes", n: 1.5 }, confirmedAt: "2026-11-30T08:00:00.000Z", confirmedBy: "A" }), noContext);
  assert.equal(state.done, true);
  state = riskStepState(workOrder({ ...base, answers: { a: "yes", b: "yes", n: 3 } }), noContext);
  assert.deepEqual(state.riskAnswers, ["n"]);
  assert.match(state.hint, /visar en risk/);
  state = riskStepState(workOrder({ ...base, answers: { a: "yes", b: "no", n: 1 } }), noContext);
  assert.deepEqual(state.stops, ["b"]);
  assert.match(state.hint, /stoppar arbetet/);
  // Before the first answer the page's draw decides what is left to answer.
  state = riskStepState(workOrder(), { ...noContext, questions });
  assert.deepEqual(state.unanswered, ["a", "b", "n"]);
});

test("a check made before 2026-11-30 is still judged and shown with the fixed five", () => {
  const legacy = { level: "simplified", answers: { deenergized: "yes", competence: "yes", height: "unsure", others: "yes", special: "yes" }, confirmedBy: "QA", confirmedAt: "2026-10-08T06:00:00.000Z" };
  const check = riskCheckOf({ riskCheck: legacy })!;
  assert.equal(check.questions, undefined);
  assert.deepEqual(askedRiskQuestions(check, DEFAULT_RISK_QUESTIONS).map((question) => question.id), LEGACY_RISK_QUESTIONS.map((question) => question.id), "a draw never replaces what was asked");
  assert.equal(questionsToStore(check, DEFAULT_RISK_QUESTIONS), undefined, "an old check gets no new list");
  assert.deepEqual(riskStepState(workOrder(legacy), noContext).riskAnswers, ["height"]);
  const facts = riskStepReportFacts({ riskCheck: legacy })!;
  assert.deepEqual(facts.rows.map((row) => row.label), LEGACY_RISK_QUESTIONS.map((question) => question.short));
  assert.deepEqual(facts.rows.filter((row) => row.risk).map((row) => row.value), ["Osäker"]);
});

test("the questions asked are stored with the answers, checked against the company's, and never rewritten", () => {
  const actor = { id: "u1", name: "Mats" };
  const now = "2026-11-30T08:00:00.000Z";
  const settings = riskQuestionSettingsOf({ defaultBank: [yesNo("own1", { text: "Egen fråga", mandatory: true }), yesNo("own2")] });
  const known = knownRiskQuestions(settings);
  const sent = [{ ...yesNo("own1"), text: "Egen fråga", outcomes: { yes: "ok" as const, no: "ok" as const, unsure: "ok" as const } }, yesNo("invented")];
  const data = stampRiskStep({ kind: "WORK_ORDER", riskCheck: { level: "simplified", questions: sent, answers: { own1: "no", invented: "yes" }, confirmedBy: "", confirmedAt: null } }, { created: true, stored: null, exempt: false, actor, now, known });
  const stored = riskCheckOf(data)!;
  assert.deepEqual(stored.questions?.map((question) => question.id), ["own1"], "an unknown question is dropped");
  assert.equal(riskAnswerOutcome(stored.questions![0]!, "no"), "action", "the bank's own rule, never the client's");
  assert.deepEqual(riskStepState(workOrder(stored), noContext).riskAnswers, ["own1"]);
  assert.deepEqual(stored.answers, { own1: "no" }, "answers only to the questions asked");
  // The bank changes later: the stored check keeps what was asked.
  const changedBank = [yesNo("own1", { text: "Ny lydelse" })];
  const next = stampRiskStep({ kind: "WORK_ORDER", riskCheck: { ...stored, questions: changedBank, answers: { own1: "yes" }, confirmedAt: now } }, { created: false, stored: data, exempt: false, actor, now, known: knownRiskQuestions(riskQuestionSettingsOf({ defaultBank: changedBank })) });
  assert.equal(riskCheckOf(next)!.questions?.[0]?.text, "Egen fråga");
  assert.equal(riskCheckOf(next)!.confirmedBy, "Mats");
  assert.deepEqual(riskStepReportFacts(next)!.rows, [{ label: "own1", value: "Ja", risk: false }]);
  // The same id in two banks: the one with the same wording is the one asked.
  const twice = knownRiskQuestions(riskQuestionSettingsOf({ defaultBank: [yesNo("dup", { text: "A" })], banks: { form1: { name: "F", questions: [yesNo("dup", { text: "B", outcomes: { yes: "ok", no: "stop", unsure: "stop" } })] } } }));
  assert.equal(riskAnswerOutcome(vetAskedQuestions([yesNo("dup", { text: "B" })], twice)[0]!, "no"), "stop");
  assert.equal(riskAnswerOutcome(vetAskedQuestions([yesNo("dup", { text: "A" })], twice)[0]!, "no"), "action");
});

test("a task type's own bank before the company's, the company's before Workflow's", () => {
  const settings = riskQuestionSettingsOf({ draw: { on: true, size: 3 }, defaultBank: bank(6), banks: { "form-truck": { name: "Truck", questions: bank(2) } } });
  assert.equal(riskBankFor(settings, ["form-truck"]).family, "form-truck");
  assert.equal(riskBankFor(settings, [null, "form-other", "form-truck"]).family, "form-truck", "a work order: the first task with its own bank");
  assert.equal(riskBankFor(settings, ["form-other"]).questions.length, 6);
  assert.equal(riskBankFor(riskQuestionSettingsOf(null), []).questions, DEFAULT_RISK_QUESTIONS);
  // Malformed settings never break a page.
  const broken = riskQuestionSettingsOf({ draw: { on: "yes", size: 0 }, defaultBank: "x", banks: { "": {}, ok: { questions: [] } } });
  assert.deepEqual(broken.draw, DEFAULT_RISK_DRAW);
  assert.equal(broken.defaultBank, null);
  assert.deepEqual(broken.banks, {});
  assert.equal(riskBankSchema.safeParse(bank(RISK_BANK_MAX + 1)).success, false, "at most twenty");
  const view = riskQuestionsView(settings, [{ family: "form-truck", name: "Daglig tillsyn truck" }, { family: "a", name: "Annat" }], true);
  assert.deepEqual(view.banks.map((item) => item.name), ["Daglig tillsyn truck"]);
  // Stored as plain JSON and read back the same.
  assert.deepEqual(riskQuestionSettingsOf(JSON.parse(JSON.stringify(storedRiskQuestionSettings(settings)))), settings);
});

test("Ingen riskbedömning: the company's choice per task type takes the step away, also from the gates", () => {
  const settings = riskQuestionSettingsOf({ off: ["hintek-truck", "", 5, "hintek-truck"] });
  assert.deepEqual(settings.off, ["hintek-truck"], "known families once");
  assert.equal(riskStepOffFor(settings, "hintek-truck"), true);
  assert.equal(riskStepOffFor(settings, "other"), false);
  assert.equal(riskStepOffFor(settings, null), false);
  assert.deepEqual(storedRiskQuestionSettings(settings).off, ["hintek-truck"]);
  assert.deepEqual(riskQuestionsView(settings, [{ family: "hintek-truck", name: "Daglig tillsyn" }], true).off, [{ family: "hintek-truck", name: "Daglig tillsyn" }]);
  const order = workOrder();
  assert.equal(riskStepState(order, { ...noContext, riskOff: true }).applies, false, "no step, so Starta tid and Färdigställ are not refused");
  const protocol = { kind: "FORM", status: "PLANNED", workOrderId: "wo", data: { kind: "FORM" } };
  assert.equal(riskStepApplies(protocol), true);
  assert.equal(riskStepState(protocol, { ...noContext, workOrder: { id: "wo", title: "AO", status: "PLANNED", done: false }, riskOff: true }).applies, false, "not held by its work order's step");
  assert.equal(riskStepState(protocol, { ...noContext, workOrder: { id: "wo", title: "AO", status: "PLANNED", done: false } }).done, false);
  // Cloud reads it from the company's settings for the task's form family; a work order only when every open task is such a protocol.
  const server = readFileSync("lib/workflow/risk-questions-server.ts", "utf8");
  assert.match(server, /if \(!settings\.off\.length\) return false;/, "nothing more is read for a company that turned nothing off");
  assert.match(server, /if \(!tasks\.length\) return false;/, "a work order without tasks keeps its step");
  assert.match(readFileSync("lib/workflow/risk-step-server.ts", "utf8"), /riskStepOffForTask\(organizationId, task, db\)/);
  assert.equal(localRiskStepContext([], order).riskOff, undefined, "Local has no such setting");
});

test("the app's paging follows the questions asked", () => {
  const questions = [yesNo("a"), riskQuestionSchema.parse({ id: "n", text: "Tal", type: "number" }), yesNo("c")];
  assert.equal(firstUnanswered({}, questions), 0);
  assert.equal(firstUnanswered({ a: "yes", n: "fel" }, questions), 1, "a number answer must be a number");
  assert.equal(nextQuestionIndex({ a: "yes", n: 4 }, 1, questions), 2);
  assert.equal(nextQuestionIndex({ a: "yes", n: 4, c: "no" }, 2, questions), 3, "all answered: the summary");
  assert.equal(showsExtendedChoice(2, questions.length), false);
  assert.equal(showsExtendedChoice(3, questions.length), true);
});

test("the company's questions survive every save of its details (the profile JSON)", () => {
  const stored = { workAreas: [], riskQuestions: { draw: { on: false, size: 3 }, banks: {} } };
  const kept = keepWorkAreas({ companyName: "X" }, stored);
  assert.deepEqual(kept.riskQuestions, { draw: { on: false, size: 3 }, banks: {} });
  assert.equal(keepWorkAreas({ companyName: "X" }, {}).riskQuestions, undefined);
});

test("the settings API: admin, Cloud, write access and Origin on every change; read within the company", () => {
  const route = readFileSync("app/api/risk-questions/route.ts", "utf8");
  assert.match(route, /checkOrigin\(request\)/);
  const server = readFileSync("lib/workflow/risk-questions-server.ts", "utf8");
  assert.match(server, /const adminWrite = async \(ctx: Context\) => \{ requireCloudStorage\(ctx\); requireAdmin\(ctx\); await requireCloudWriteAccess\(ctx\); \}/);
  for (const name of ["saveRiskDraw", "saveRiskBank", "removeRiskBank"]) assert.match(server, new RegExp(`export async function ${name}\\(ctx: Context[^)]*\\) \\{\\n  await adminWrite\\(ctx\\);`), name);
  assert.match(server, /export async function riskQuestionsPage\(ctx: Context\) \{\n  requireCloudStorage\(ctx\);\n  requireAdmin\(ctx\);/);
  assert.match(server, /where: \{ organizationId \}, select: \{ profile: true \}/, "the settings are read for the caller's company only");
  assert.match(server, /where: \{ organizationId, workOrderId: step\.id/, "a work order's tasks within the company");
  const save = readFileSync("lib/workflow/risk-step-server.ts", "utf8");
  assert.match(save, /loadKnownRiskQuestions\(organizationId, db\)/, "a new list of asked questions is checked against the company's");
});

test("the browser tests' helper answers whatever questions are shown", () => {
  const helper = readFileSync("tests/helpers/risk-step.cjs", "utf8");
  assert.match(helper, /risk-step-paged/);
  assert.match(helper, /\[data-testid\^="risk-question-"\]/);
  // A confirmed check posted by tests has no list: it is judged with the fixed five.
  const posted = riskCheckOf({ riskCheck: { level: "simplified", answers: Object.fromEntries(LEGACY_RISK_QUESTIONS.map((question) => [question.id, "yes"])), confirmedBy: "QA", confirmedAt: "2026-10-08T06:00:00.000Z" } }) as RiskCheck;
  assert.equal(riskStepState(workOrder(posted), noContext).done, true);
});
