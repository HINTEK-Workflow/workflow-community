/**
 * The parts of the long pages under Installation (2026-12-14): Priser and Drift och säkerhet show one part at a time,
 * Tjänster och nycklar one service at a time from its list. Every part has an address, ?section=<part>, and every older
 * ?section=<card> opens the part its card is in (`holds`). Pure, so the pages, the site map and the tests read the same list.
 * The first part is the page's own address without ?section=.
 */
export type ProductPart = {
  /** ?section=, and what the older addresses called the cards now in it. */
  id: string; label: string; holds?: readonly string[];
  /** The card the part begins with: an address to it needs no rolling. */
  top?: string;
};

const PRICING_PARTS: readonly ProductPart[] = [
  { id: "summary", label: "Översikt" },
  { id: "versions", label: "Prisversioner" },
  { id: "offers", label: "Erbjudanden", holds: ["campaigns", "codes"] },
  { id: "stripe", label: "Stripe och paket" },
  { id: "ai", label: "AI-kostnad och användning", holds: ["azure-cost"], top: "azure-cost" },
];
const OPERATION_PARTS: readonly ProductPart[] = [
  { id: "status", label: "Driftstatus", holds: ["servers"], top: "servers" },
  // A part of its own (2026-12-21: the page was 9 000 px on a phone); a job that failed is still said on Driftstatus.
  { id: "jobs", label: "Serverjobb" },
  { id: "access", label: "Inloggning och säkerhet", holds: ["view-as", "operator", "calculators", "icon"] },
  { id: "messages", label: "Meddelanden", holds: ["mail", "push"], top: "mail" },
  { id: "logs", label: "Loggar", holds: ["log", "log-chain"], top: "log" },
  { id: "sitemap", label: "Webbplatskarta" },
];

/** The parts of a page (by its tab's key), or none. `ai`: whether the installation has Workflow AI's cost and use. */
export function productParts(tab: string | null | undefined, options: { ai: boolean } = { ai: true }): readonly ProductPart[] {
  if (tab === "pricing_admin") return PRICING_PARTS.filter((part) => part.id !== "ai" || options.ai);
  return tab === "login_settings" ? OPERATION_PARTS : [];
}

/** The part an address opens: the one it names, the one its card is in, otherwise the first. */
export function openProductPart(parts: readonly ProductPart[], section: string | null | undefined): string {
  return (parts.find((part) => part.id === section || part.holds?.includes(section ?? "")) ?? parts[0])?.id ?? "";
}

/** The card further down in the part that the address rolls to; null when the part itself is meant or its first card is. */
export function cardToRollTo(parts: readonly ProductPart[], section: string | null | undefined): string | null {
  if (!section) return null;
  const part = parts.find((item) => item.holds?.includes(section));
  return part && part.top !== section ? section : null;
}

export const productPartHref = (view: string, part: string) => `/?view=${view}&section=${part}`;

// ---------- AI-kostnad och användning ----------

/**
 * AI-kostnad och användning in parts of its own (2026-12-14: "med dashboard i toppen … dela upp det … submenyn som Tid"): the same
 * second row and address (`&part=`) as Tid's Lön och export (lib/workflow/time-tabs.ts). Översikt is the plain address. The parts about
 * Azure need ee/'s cost page, budget and credits the credit system; one part alone has no row.
 */
export const AI_COST_PARTS = ["oversikt", "kostnad", "modellpriser", "budget", "krediter"] as const;
export type AiCostPart = (typeof AI_COST_PARTS)[number];
export const AI_COST_PART_LABEL: Record<AiCostPart, string> = { oversikt: "Översikt", kostnad: "Kostnad", modellpriser: "Modellpriser", budget: "Budget och kvoter", krediter: "Krediter" };
export const aiCostPartsFor = ({ azure, credits }: { azure: boolean; credits: boolean }): AiCostPart[] =>
  AI_COST_PARTS.filter((part) => part === "oversikt" || (part === "budget" || part === "krediter" ? credits : azure));
/** `pricing`: whether the part stands under Priser; without ee/'s prices AI-kostnad is a page of its own. */
export const aiCostPartHref = (part: AiCostPart, pricing = true) => `${pricing ? productPartHref("pricing_admin", "ai") : "/?view=ai_admin"}${part === "oversikt" ? "" : `&part=${part}`}`;
/** The part an address opens. ?section=azure-cost, the address of the Azure card before the parts, is Kostnad. */
export const aiCostPartOf = (asked: string | null | undefined, offered: readonly AiCostPart[], section?: string | null): AiCostPart =>
  offered.find((part) => part === (asked ?? (section === "azure-cost" ? "kostnad" : null))) ?? "oversikt";

// ---------- Tjänster och nycklar ----------

/**
 * The services of Tjänster och nycklar and their addresses. A row of the list is a key or a card; Stripe's two keys are one service,
 * and so are the keys Workflow itself uses (Säkerhet). `also`: the older addresses that open it – the group's own (keys-<group>) opens
 * the group's first service.
 */
export type ProductService = { id: string; section: string; rows: readonly string[]; also?: readonly string[] };
export const PRODUCT_SERVICES: readonly ProductService[] = [
  { id: "stripe", section: "keys-payment", rows: ["stripe_secret", "stripe_webhook"], also: ["payments"] },
  { id: "openai", section: "keys-ai", rows: ["openai"] },
  { id: "azure", section: "ai-azure", rows: ["azure"], also: ["ai", "keys-ai"] },
  { id: "azure_cost", section: "azure-cost", rows: ["azure_cost"] },
  { id: "google", section: "keys-login", rows: ["google"] },
  { id: "microsoft", section: "microsoft", rows: ["microsoft"] },
  { id: "solar", section: "keys-wholesale", rows: ["solar"] },
  { id: "smtp", section: "keys-email", rows: ["smtp"] },
  { id: "github", section: "github", rows: ["github"], also: ["keys-support"] },
  // Kopplingsbiblioteket (#77, 2026-12-19).
  { id: "connectors", section: "connectors", rows: ["connectors"], also: ["keys-connectors"] },
  { id: "security", section: "keys-security", rows: ["integration_keys", "auth"] },
  { id: "scb", section: "scb", rows: ["scb"], also: ["keys-lookup"] },
  { id: "map", section: "map", rows: ["map"], also: ["address"] },
];
export const SERVICES_HREF = "/?view=server_keys";

/** The service a row of the list belongs to; a key no service knows is one of Workflow's own (Säkerhet). */
export const serviceOfRow = (row: string): ProductService => PRODUCT_SERVICES.find((service) => service.rows.includes(row)) ?? PRODUCT_SERVICES.find((service) => service.id === "security")!;
export const serviceHref = (row: string) => `${SERVICES_HREF}&section=${serviceOfRow(row).section}`;

/** The service an address opens, among the rows this installation has; null is the list. */
export function openService(section: string | null | undefined, rows: readonly string[]): ProductService | null {
  if (!section) return null;
  const has = (service: ProductService) => service.id === "security" || service.rows.some((row) => rows.includes(row));
  return PRODUCT_SERVICES.find((service) => service.section === section && has(service)) ?? PRODUCT_SERVICES.find((service) => service.also?.includes(section) && has(service)) ?? null;
}
