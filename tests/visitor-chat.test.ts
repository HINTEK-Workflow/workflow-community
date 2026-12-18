import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { VISITOR_CHAT_DEFAULTS, VISITOR_ENTRIES, VISITOR_QUESTION_MAX, visitorLeftLine, visitorText, type VisitorLink, type VisitorSource } from "../lib/ai/visitor-chat";
import { visitorReply } from "../lib/ai/visitor-reply";
import { RATE_RULES } from "../lib/security/rate-limit";
import { PUBLIC_SITE_POST_PATHS } from "../lib/public-site";

// HINTEGO for visitors (2026-12-13): one engine, three entries, the same questions a day; the owner's limits since 2026-12-14.

const source: VisitorSource = {
  instructions: "x", text: "[F1] Ja, det fungerar i mobilen.\n[P1] Cloud.\n[P2] Community.", grounded: true, draft: true,
  links: new Map<string, VisitorLink>([["F1", { title: "Vanliga frågor", href: "/vanliga-fragor" }], ["P1", { title: "Planer", href: "/planer" }], ["P2", { title: "Planer", href: "/planer" }]]),
};

test("ten questions a day until the owner chooses, counted together for every entry, and without a count there is no answer", () => {
  assert.deepEqual([...VISITOR_ENTRIES], ["demo", "kontakt", "fragor"]);
  assert.deepEqual(VISITOR_CHAT_DEFAULTS, { entries: { demo: true, kontakt: true, fragor: true }, perVisitor: 10, perDay: 200 });
  assert.deepEqual([RATE_RULES.visitorChatIp.limit, RATE_RULES.visitorChatDay.limit], [10, 200]);
  for (const rule of [RATE_RULES.visitorChatIp, RATE_RULES.visitorChatDay]) assert.equal(rule.whenStoreDown, "refuse");
  const handler = readFileSync("lib/api-handlers/visitor-chat.ts", "utf8");
  assert.match(handler, /const ipSubject = \(request: Request\) => `visitor-chat:\$\{clientIp\(request\.headers\)\}`/, "the entry is no part of what is counted");
  assert.equal(visitorLeftLine(9), "Du har 9 frågor kvar i dag.");
  assert.equal(visitorLeftLine(1), "Du har 1 fråga kvar i dag.");
  assert.equal(visitorLeftLine(0), "Det var dagens sista fråga.");
  assert.ok(Object.values(VISITOR_QUESTION_MAX).every((max) => max <= 600));
});

test("the route: the origin, the installation, the question, the provider's setup and the counters come before the provider", () => {
  const handler = readFileSync("lib/api-handlers/visitor-chat.ts", "utf8");
  const post = handler.slice(handler.indexOf("export async function POST"));
  const order = ["checkOrigin(request, { publicSite: true })", "!here()", "inputSchema.safeParse", "azureProblem(", "await visitorDesk()", "sourceOf(", "RATE_RULES.visitorChatIp", "RATE_RULES.visitorChatDay", "generateStructured("].map((part) => post.indexOf(part));
  assert.ok(order.every((at, index) => at > 0 && (index === 0 || at > order[index - 1]!)), order.join(" "));
  assert.doesNotMatch(handler, /prisma|generateWithTools|console\.\w+\([^)]*(question|input)/, "no customer data, no tools, the question is never logged");
  assert.match(handler, /discriminatedUnion\("entry"/, "an unknown entry is refused");
  assert.equal(handler.match(/\.strict\(\)/g)?.length, 3, "nothing else can be sent along");
  assert.match(handler, /AZURE_PROVIDERS\.eu\./);
  assert.ok(PUBLIC_SITE_POST_PATHS.includes("/api/visitor-chat"));
});

test("an answer must name a fact, and its links come only from the server's list", () => {
  const good = visitorReply({ onTopic: true, answer: "Ja [F1]. Läs på https://evil.example/x", refs: ["F1", "[P1]", "P2", "X9"], draft: "" }, source, 9);
  assert.equal(good.outcome, "answer");
  assert.deepEqual(good.citations, [{ title: "Vanliga frågor", href: "/vanliga-fragor" }, { title: "Planer", href: "/planer" }], "the same page once, an unknown code never");
  assert.doesNotMatch(good.answer, /evil|http|\[F1\]/);
  assert.equal("draft" in good, false);
  for (const refs of [[], ["X9"]]) assert.deepEqual(visitorReply({ onTopic: true, answer: "Det kostar 10 kr.", refs }, source, 9), { outcome: "missing", answer: "", citations: [], left: 9 }, "an answer without a fact is not shown");
  assert.deepEqual(visitorReply({ onTopic: false, answer: "Här är ett recept", refs: ["F1"], draft: "Hej" }, source, 3), { outcome: "off-topic", answer: "", citations: [], left: 3 }, "off the topic: none of the model's words");
});

test("a suggested message comes only where there is a form, also when the answer is missing", () => {
  assert.equal(visitorReply({ onTopic: true, answer: "", refs: [], draft: "Hej! Vi vill ha en visning." }, source, 5).draft, "Hej! Vi vill ha en visning.");
  assert.equal("draft" in visitorReply({ onTopic: true, answer: "Ja.", refs: ["F1"], draft: "Hej" }, { ...source, draft: false }, 5), false);
});

test("the model's text loses addresses, codes and markup", () => {
  assert.equal(visitorText("Se [planerna](https://evil.example) [P1, F2] på www.evil.example <b>nu</b>."), "Se planerna på bnu/b.");
});

test("what both sides share has neither the check library nor the app", () => {
  const imports = [...readFileSync("lib/ai/visitor-chat.ts", "utf8").matchAll(/from "([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(imports, ["@/lib/ai/assistant-name"]);
});
