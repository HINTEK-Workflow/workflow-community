// Hur vill ni använda AI? (#62 etapp 3, 2026-12-09): the company admin's choice on Inställningar → Arbetssätt → Workflow AI is read
// from and written to the choices already saved (aiPolicy.enabled and aiPolicy.ownKey.on), MCP is a choice of its own (aiPolicy.mcpAllowed
// through /api/integration-keys), and the page reads MCP as it applies from /api/ai/policy. Pure rules and the source; the database
// is tried in tests/ai-operator-pause.integration.ts and tests/company-ai-key.integration.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AI_ALWAYS, AI_READ_LEVELS, aiChatChoiceCards, aiChatChoiceOf, aiChatChoiceSteps, aiReadLevelOf, aiReadLevelPatch } from "../lib/ai/ai-choice";
import { BLOCK_AREAS } from "../lib/tools/blocked";
import { AI_NAME } from "../lib/ai/assistant-name";

const read = (file: string) => readFileSync(file, "utf8");

test("the choice is read from what is saved: AI off, Workflow AI or the company's own key", () => {
  assert.equal(aiChatChoiceOf({ enabled: false }), "off");
  assert.equal(aiChatChoiceOf({ enabled: false, ownKey: { on: true } }), "off", "AI off wins over the own key's switch");
  assert.equal(aiChatChoiceOf({ enabled: true }), "hintek");
  assert.equal(aiChatChoiceOf({ enabled: true, ownKey: { on: false } }), "hintek");
  assert.equal(aiChatChoiceOf({ enabled: true, ownKey: { on: true } }), "own");
  assert.equal(aiChatChoiceOf({ enabled: true, ownKey: null }), "hintek");
});

test("Cloud offers Workflow AI on Azure; Community offers the installation's own AI and never names Workflow AI", () => {
  const cloud = aiChatChoiceCards({ community: false, credits: true });
  assert.deepEqual(cloud.map((card) => card.value), ["hintek", "own", "off"]);
  assert.deepEqual(cloud.map((card) => card.title), [AI_NAME, "Egen AI-nyckel", "Ingen AI-chatt"]);
  assert.match(cloud[0].text, /Microsoft Azure/);
  assert.match(cloud[0].text, /veckans kvot/);
  assert.doesNotMatch(aiChatChoiceCards({ community: false, credits: false })[0].text, /kvot/, "no quota without Workflow's credits");
  const community = aiChatChoiceCards({ community: true, credits: false });
  assert.deepEqual(community.map((card) => card.value), ["hintek", "own", "off"]);
  assert.equal(community[0].title, "Installationens AI");
  // The operator's name built in parts, so the Community export's renaming (Workflow → Workflow) never changes what is checked.
  const operator = new RegExp(["HIN", "TEK"].join(""));
  for (const card of community) assert.doesNotMatch(`${card.title} ${card.text}`, operator);
  assert.doesNotMatch(community[0].text, /Microsoft Azure/, "the installation's provider is its own choice");
});

test("a change writes the own key's switch first, then AI on or off – and nothing that is already so", () => {
  const off = { enabled: false };
  const on = { enabled: true, ownKey: { on: false } };
  const own = { enabled: true, ownKey: { on: true } };
  const enable = { enabled: true, shareChatContent: true, shareWork: true };
  assert.deepEqual(aiChatChoiceSteps(off, "hintek"), { policy: enable });
  assert.deepEqual(aiChatChoiceSteps(off, "own"), { ownKeyOn: true, policy: enable });
  assert.deepEqual(aiChatChoiceSteps({ enabled: false, ownKey: { on: true } }, "own"), { policy: enable }, "the own key was on already");
  assert.deepEqual(aiChatChoiceSteps({ enabled: false, ownKey: { on: true } }, "hintek"), { ownKeyOn: false, policy: enable });
  assert.deepEqual(aiChatChoiceSteps(on, "own"), { ownKeyOn: true });
  assert.deepEqual(aiChatChoiceSteps(own, "hintek"), { ownKeyOn: false });
  assert.deepEqual(aiChatChoiceSteps(own, "off"), { policy: { enabled: false } }, "AI off leaves the own key's switch (and its price) alone");
  assert.deepEqual(aiChatChoiceSteps(on, "hintek"), {});
  assert.deepEqual(aiChatChoiceSteps(off, "off"), {});
});

test("Vad får AI läsa? keeps the guide's two levels, read from Kunder and Dokument", () => {
  assert.deepEqual(AI_READ_LEVELS.map((level) => level.value), ["basic", "full"]);
  const none = { shareCustomers: false, shareDocuments: false };
  assert.equal(aiReadLevelOf(none), "basic");
  assert.equal(aiReadLevelOf({ ...none, shareCustomers: true }), "full");
  assert.equal(aiReadLevelOf({ ...none, shareDocuments: true }), "full");
  // shareControls is not read: the page saves it as a copy of shareWork, so it would make every level full.
  assert.equal(aiReadLevelOf({ ...none, shareControls: true } as typeof none), "basic");
  assert.deepEqual(aiReadLevelPatch("basic"), { shareWork: true, shareCustomers: false, shareDocuments: false });
  assert.deepEqual(aiReadLevelPatch("full"), { shareWork: true, shareCustomers: true, shareDocuments: true });
});

test("Det här gäller alltid: plain words, the block list's areas among them", () => {
  assert.equal(AI_ALWAYS.length, 4);
  const blocked = AI_ALWAYS[2];
  for (const word of ["Roller", "behörigheter", "nycklar", "säkerhetskopior", "loggar", "säkerhetsinställningar"]) assert.match(blocked, new RegExp(word));
  // The words follow lib/tools/blocked.ts.
  assert.match(BLOCK_AREAS.permissions, /roller och behörigheter/);
  assert.match(BLOCK_AREAS.backup, /säkerhetskopior/);
  assert.match(BLOCK_AREAS.audit, /loggarna/);
  assert.match(BLOCK_AREAS.security, /säkerhetsinställningarna/);
  assert.ok(AI_ALWAYS.some((line) => /Godkänn/.test(line)));
  assert.ok(AI_ALWAYS.some((line) => /platshållare/.test(line)));
  // #62 etapp 6: Godkänn holds for the chat and for the company's own AI through MCP (lib/mcp/approval.ts), so the line says both.
  assert.equal(AI_ALWAYS[1], "Ändringar och borttagningar väntar alltid på att en person trycker Godkänn – i chatten och för er egen AI via MCP.");
  assert.match(read("lib/tools/dispatch.ts"), /principal\.kind === "MCP" && effect !== "read"\s*\?\s*await proposeMcpWriteFor/, "and the server keeps it: an MCP write is only proposed");
});

test("the page: the choice through the existing routes, MCP as its own box, the guide untouched", () => {
  const panel = read("features/ai/sharing-policy-panel.tsx");
  // The own key goes through its own route (admin, Origin, the price with an own key); AI on/off through the AI choices' route.
  assert.match(panel, /"\/api\/ai\/company-key", \{ method: "POST"/);
  assert.match(panel, /fetch\("\/api\/ai\/policy", \{ method: "POST"/);
  assert.match(panel, /action: "set_mcp_allowed"/);
  assert.match(panel, /"\/api\/integration-keys"/);
  assert.match(panel, /Låt er egen AI arbeta i Workflow \(MCP\)/);
  assert.match(panel, /Måste uppgifterna behandlas inom EU\?/);
  assert.match(panel, /Vad får AI läsa\?/);
  assert.match(panel, /data-testid="ai-operator-paused"/, "Workflow's pause is still said");
  assert.match(panel, /const locked = !canManage \|\| busy \|\| paused;/, "and locks the choices");
  assert.match(panel, /<CompanyKeyPanel [^>]*chosenAbove/, "the key card without a switch of its own");
  // The Kom igång guide keeps its own AI step (the films stay right).
  assert.doesNotMatch(read("features/kfid/setup-guide.tsx"), /ai-choice|aiChatChoice/);
});

test("the AI choices' route: MCP read as it applies, never written there", () => {
  const route = read("lib/api-handlers/ai-policy.ts");
  assert.match(route, /mcpAllowed: mcpAllowedOf\(policy, publicInstance\(\)\.community\)/);
  assert.match(route, /mcpAllowed: before\.mcpAllowed/, "a save keeps the MCP switch");
  assert.match(route, /ownKey: before\.ownKey/, "and the own key");
  assert.match(route, /if \(!ctx\.admin\) throw new ApiError\(403/);
  assert.match(route, /checkOrigin\(request\)/);
});
