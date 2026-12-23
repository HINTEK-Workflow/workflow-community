import assert from "node:assert/strict";
import test from "node:test";
import { AI_COST_PART_LABEL, aiCostPartHref, aiCostPartOf, aiCostPartsFor, cardToRollTo, openProductPart, openService, PRODUCT_SERVICES, productPartHref, productParts, serviceHref } from "../lib/workflow/product-parts";

// Priser, Drift och säkerhet and Tjänster och nycklar show one part at a time (2026-12-14). Every address that led to a
// card before opens the part the card is in.

test("every older address of Drift och säkerhet and Priser opens the part its card is in", () => {
  const operations = productParts("login_settings");
  const expected: Record<string, [part: string, roll: string | null]> = {
    "": ["status", null], servers: ["status", null], jobs: ["jobs", null], "view-as": ["access", "view-as"], operator: ["access", "operator"], icon: ["access", "icon"],
    mail: ["messages", null], push: ["messages", "push"], log: ["logs", null], "log-chain": ["logs", "log-chain"], sitemap: ["sitemap", null],
    access: ["access", null], messages: ["messages", null], logs: ["logs", null], okänt: ["status", null],
  };
  for (const [section, [part, roll]] of Object.entries(expected)) {
    assert.equal(openProductPart(operations, section || null), part, section);
    assert.equal(cardToRollTo(operations, section || null), roll, `${section}: rolls to`);
  }
  const prices = productParts("pricing_admin");
  for (const [section, part] of Object.entries({ "": "summary", campaigns: "offers", codes: "offers", stripe: "stripe", versions: "versions", ai: "ai", "azure-cost": "ai" })) assert.equal(openProductPart(prices, section || null), part, section);
  assert.equal(productParts("pricing_admin", { ai: false }).some((part) => part.id === "ai"), false, "no AI in the installation, no AI part");
  assert.deepEqual(productParts("customer_companies"), [], "other pages have no parts");
  assert.equal(productPartHref("pricing_admin", "offers"), "/?view=pricing_admin&section=offers");
  for (const parts of [operations, prices]) {
    const names = parts.flatMap((part) => [part.id, ...(part.holds ?? [])]);
    assert.equal(new Set(names).size, names.length, "an address opens one part");
  }
});

test("every older address of Tjänster och nycklar opens its service, and only one the installation has", () => {
  const all = PRODUCT_SERVICES.flatMap((service) => service.rows);
  const expected: Record<string, string> = {
    "keys-payment": "stripe", payments: "stripe", "keys-ai": "openai", "ai-azure": "azure", ai: "azure", "azure-cost": "azure_cost", "keys-login": "google", microsoft: "microsoft",
    "keys-wholesale": "solar", "keys-email": "smtp", github: "github", "keys-support": "github", "keys-security": "security", scb: "scb", "keys-lookup": "scb", map: "map", address: "map",
    connectors: "connectors", "keys-connectors": "connectors",
  };
  for (const [section, service] of Object.entries(expected)) assert.equal(openService(section, all)?.id, service, section);
  assert.equal(openService(null, all), null, "no section is the list");
  assert.equal(openService("okänd", all), null);
  assert.equal(openService("keys-ai", all.filter((row) => row !== "openai"))?.id, "azure", "without OpenAI the AI address opens Azure");
  assert.equal(openService("keys-payment", ["smtp"]), null, "a service the installation lacks is not opened");
  for (const row of all) assert.equal(openService(new URL(serviceHref(row), "https://x").searchParams.get("section"), all)?.rows.includes(row), true, `${row}: its own address opens it`);
});

// AI-kostnad och användning has a second tab row (2026-12-14), as Tid's Lön och export: a part is an address.
test("AI-kostnad's parts: Översikt first, an address each, and only what the installation has", () => {
  const all = aiCostPartsFor({ azure: true, credits: true });
  assert.deepEqual(all.map((part) => AI_COST_PART_LABEL[part]), ["Översikt", "Kostnad", "Modellpriser", "Budget och kvoter", "Krediter"]);
  assert.deepEqual(aiCostPartsFor({ azure: false, credits: false }), ["oversikt"], "Community: one part, no row");
  assert.equal(aiCostPartHref("oversikt"), "/?view=pricing_admin&section=ai");
  assert.equal(aiCostPartHref("budget"), "/?view=pricing_admin&section=ai&part=budget");
  assert.equal(aiCostPartHref("krediter", false), "/?view=ai_admin&part=krediter");
  for (const part of all) for (const pricing of [true, false]) {
    const params = new URL(aiCostPartHref(part, pricing), "https://x").searchParams;
    assert.equal(aiCostPartOf(params.get("part"), all, params.get("section")), part, part);
  }
  assert.equal(aiCostPartOf(null, all, "azure-cost"), "kostnad", "the Azure card's older address");
  assert.equal(aiCostPartOf("okänd", all), "oversikt");
  assert.equal(aiCostPartOf("budget", aiCostPartsFor({ azure: true, credits: false })), "oversikt", "a part the installation lacks");
});
