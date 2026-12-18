import assert from "node:assert/strict";
import { test } from "node:test";
import { AliasMap } from "../lib/ai/alias";
import { createAssistantToolRunner, toolStepText } from "../lib/ai/assistant-tools";
import { withFoundSources } from "../lib/ai/conversation-notes";
import { calculateAiUsageCost } from "../lib/ai/cost-policy";
import { disabledAiSharingPolicy, parseAiSharingPolicy } from "../lib/ai/sharing-policy";
import { readWebSearch, WEB_SEARCH_DEFINITION, WEB_SEARCH_INSTRUCTION, WEB_SEARCH_TOOL, webSearchProblem, webSearchQuery, webSearchStatus, webSource, webSourceUrl, withWebSources, type WebSearchState } from "../lib/ai/web-search";
import { asksForWeb, offersWeb, withoutWebMark } from "../lib/ai/web-search-words";
import { historyRefs, prepareWorkflowAssistantRequest } from "../lib/ai/workflow-assistant";

const ok = { ok: true, message: "", at: "2026-12-12T20:00:00Z" };
const state: WebSearchState = { aiOn: true, requireEu: false, ownKey: false, profile: "standard", checks: { standard: ok }, operator: "Driftbolaget" };

test("web search is off from the start and possible only when nothing stands against it", () => {
  assert.equal(parseAiSharingPolicy({ enabled: true, shareChatContent: true }).webSearch, false);
  assert.equal(webSearchProblem(state), null);
  for (const [change, words] of [[{ aiOn: false }, /Slå på/], [{ requireEu: true }, /EU/], [{ ownKey: true }, /egen AI-nyckel/], [{ profile: null }, /Driftbolaget/], [{ checks: {} }, /Driftbolaget/], [{ profile: "eu" as const }, /Driftbolaget/], [{ checks: { standard: { ...ok, ok: false } } }, /Driftbolaget/]] as const)
    assert.match(webSearchProblem({ ...state, ...change })!, words);
  assert.deepEqual(webSearchStatus(true, state), { ready: true, possible: true, reason: null });
  assert.equal(webSearchStatus(false, state).ready, false);
  assert.equal(webSearchStatus(true, { ...state, requireEu: true }).ready, false, "a saved yes never wins over the EU requirement");
});

test("the globe: @sök and plain requests switch it on, other words about the web only offer it", () => {
  for (const text of ["@sök smörjning av lager SKF 6205", "hej @webb", "sök på webben efter datablad", "Kan du kolla upp priset på nätet?", "googla felkod E13"]) assert.ok(asksForWeb(text), text);
  for (const text of ["finns det på webben", "internet är nere hos kunden", "@"]) { assert.ok(!asksForWeb(text), text); assert.ok(offersWeb(text), text); }
  for (const text of ["Min webbsida", "mina uppgifter", "sök order på Storgatan", "skicka till info@exempel.se"]) { assert.ok(!asksForWeb(text), text); assert.ok(!offersWeb(text), text); }
  assert.equal(withoutWebMark("@sök lager 6205"), "lager 6205");
});

test("only the search words leave Workflow: no known names, placeholders, addresses or numbers to people", () => {
  const alias = new AliasMap();
  alias.add("Kund", "Nollpunkten Fastigheter");
  assert.equal(webSearchQuery("pump Grundfos CR5 hos Nollpunkten Fastigheter", alias), "pump Grundfos CR5 hos");
  assert.equal(webSearchQuery("[Kund 1] ABB ACS580 felkod 2310 anna@exempel.se 070-123 45 67 19800101-1234", alias), "ABB ACS580 felkod 2310");
  assert.equal(webSearchQuery("[Kund 1]", alias), null);
  assert.equal(webSearchQuery(undefined, alias), null);
});

const answer = { id: "r1", output: [
  { type: "web_search_call", action: { type: "search", sources: [{ type: "url", url: "https://other.example.com/x" }] } },
  { type: "message", content: [{ type: "output_text", text: "Lagret smörjs om efter en tid ([skf.com](https://www.skf.com/a?utm_source=openai)).\n| A | B |\n|---|---|\n| 1 | 2 |\n> ett citat\nSe bladet.",
    annotations: [{ type: "url_citation", url: "https://www.skf.com/a?utm_source=openai", title: "Smörjning" }, { type: "url_citation", url: "https://www.skf.com/a", title: "Smörjning" }, { type: "url_citation", url: "javascript:alert(1)", title: "x" }] }] },
], tool_usage: { web_search: { num_requests: 2 } } };

test("what is kept: a summary without links, tables and quotes, and the cited pages once each", () => {
  const found = readWebSearch(answer);
  assert.equal(found.summary, "Lagret smörjs om efter en tid.\nSe bladet.");
  assert.deepEqual(found.sources.map((source) => [source.resourceType, source.href, source.citationLabel]), [["WEB", "https://www.skf.com/a", "Smörjning – skf.com"]]);
  assert.equal(found.requests, 2);
  const uncited = readWebSearch({ output: [answer.output[0]] });
  assert.equal(uncited.sources[0].href, "https://other.example.com/x");
  assert.equal(uncited.requests, 1, "without Azure's own count the calls are counted");
  assert.deepEqual(readWebSearch(null), { summary: "", sources: [], requests: 0 });
  for (const bad of ["http://a.se", "https://localhost/x", "https://u:p@a.se", "nej", 5]) assert.equal(webSourceUrl(bad), null);
});

test("the pages an answer was built on are always shown, and are never a record for the next turn", () => {
  const page = webSource({ url: "https://www.skf.com/a", title: "Smörjning" })!;
  const task = { ...page, resourceType: "TASK", resourceId: "t1" };
  assert.deepEqual(withWebSources([task], [page]), [task, page]);
  assert.deepEqual(withWebSources([page], [page]), [page]);
  assert.deepEqual(historyRefs([page, task]), [{ type: "TASK", id: "t1" }]);
  assert.deepEqual(withFoundSources([], [page]), []);
});

test("search_web runs only when the server gave it, at most twice, and a failure is told instead of stopping the answer", async () => {
  const asked: string[] = [];
  const page = webSource({ url: "https://www.skf.com/a", title: "Smörjning" })!;
  const alias = new AliasMap();
  alias.add("Kund", "Nollpunkten");
  const base = { policy: { ...disabledAiSharingPolicy, enabled: true }, alias, run: async () => ({}) };
  const without = createAssistantToolRunner(base);
  assert.match(await without.callTool(WEB_SEARCH_TOOL, '{"query":"lager 6205"}'), /inte tillåtet/);
  const runner = createAssistantToolRunner({ ...base, maxCalls: 5, web: async (query) => { asked.push(query); return { summary: "Kort.", sources: [page] }; } });
  const first = JSON.parse(await runner.callTool(WEB_SEARCH_TOOL, '{"query":"lager 6205 Nollpunkten"}'));
  assert.equal(first.data.summary, "Kort.");
  assert.equal(runner.citations.get(first.sources[0].key)?.href, page.href);
  await runner.callTool(WEB_SEARCH_TOOL, '{"query":"lager 6206"}');
  assert.match(await runner.callTool(WEB_SEARCH_TOOL, '{"query":"lager 6207"}'), /Inga fler/);
  assert.deepEqual(asked, ["lager 6205", "lager 6206"]);
  assert.equal(runner.webSources.length, 1);
  const broken = createAssistantToolRunner({ ...base, web: async () => { throw new Error("hemlig text från Azure"); } });
  const told = await broken.callTool(WEB_SEARCH_TOOL, '{"query":"lager"}');
  assert.match(told, /gick inte/);
  assert.ok(!told.includes("hemlig"));
  assert.equal(toolStepText(WEB_SEARCH_TOOL), "Söker på webben");
});

test("the rules about the web go with the question only while it is on, and the fee is part of the run's cost", () => {
  const request = (definitions: (typeof WEB_SEARCH_DEFINITION)[]) => prepareWorkflowAssistantRequest({ model: "gpt-5.6-luna", reasoningEffort: "low", maxOutputTokens: 100, organizationId: "o", actorId: "a", history: [], sources: [],
    tools: { definitions, maxToolCalls: 3, callTool: async () => "", citations: new Map() } }).instructions;
  assert.ok(request([WEB_SEARCH_DEFINITION]).endsWith(WEB_SEARCH_INSTRUCTION));
  assert.ok(!request([{ ...WEB_SEARCH_DEFINITION, name: "get_task" }]).includes(WEB_SEARCH_INSTRUCTION));
  const prices = { inputPriceUsdMicrosPerMillion: 1_000_000, cachedInputPriceUsdMicrosPerMillion: 100_000, outputPriceUsdMicrosPerMillion: 1_000_000, targetGrossMarginBps: 0, creditFloorValueOre: 100, minimumCredits: 1, usdSekRateMicros: 10_000_000 };
  const usage = { inputTokens: 1_000, cachedInputTokens: 0, outputTokens: 100 };
  assert.equal(calculateAiUsageCost(usage, prices, 14_000).providerCostUsdMicros - calculateAiUsageCost(usage, prices).providerCostUsdMicros, 14_000);
});
