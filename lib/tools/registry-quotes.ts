import * as quotesRoute from "@/app/api/quotes/route";
import { callRoute, ToolError } from "@/lib/tools/call-route";
import { formatPrice } from "@/lib/workflow/expenses";
import type { QUOTE_TOOL_CATALOG } from "@/lib/tools/catalog-quotes";

/**
 * The runners of lib/tools/catalog-quotes.ts (#62 etapp 5), spread into the registry's runners. Each runs the quotes route's own
 * actions (create, save, status, new_version, work_order, delete) in the person's session, so Offerter – läsa/redigera, the
 * module, Cloud write access and the quote's own rules (only a draft is saved or removed) are the route's. A save reads the quote
 * first and sends it back as the quote page does, with only the given fields changed. Never the link to the customer: sending is a person's.
 */
type Input = Record<string, unknown>;
type Row = Record<string, unknown>;
const q = (value: unknown) => encodeURIComponent(String(value ?? ""));
const quoteUrl = (id: unknown) => `/?view=quote&quoteId=${encodeURIComponent(String(id))}`;
const post = (body: Row) => callRoute(quotesRoute.POST, "POST", "/api/quotes", body);

/** A line as the tool gives it, as the quote page sends it (text fields, nothing left undefined). */
export function quoteLineBody(line: Row) {
  return { kind: line.kind, name: line.name, quantity: line.quantity, unit: line.unit ?? "", unitPrice: line.unitPrice ?? "", markupPercent: line.markupPercent ?? "", articleNo: line.articleNo ?? "" };
}

/**
 * The quote as the quote page saves it (features/quotes/quote-editor.tsx, draftOf + payloadOf): what it has – its lines with their
 * article data, VAT, ROT and reverse VAT – with the given fields; `lines` replaces the rows, `addLines` adds after them.
 */
export function quoteSaveBody(quote: Row, input: Input) {
  const ref = (key: string) => (quote[key] as { id?: string } | null | undefined)?.id ?? null;
  // The page leaves each line's own id out of the save, as here.
  const own = ((quote.lines as Row[] | undefined) ?? []).map((line) => Object.fromEntries(Object.entries(line).filter(([key]) => key !== "id")));
  const added = ((input.addLines as Row[] | undefined) ?? []).map(quoteLineBody);
  const number = (value: unknown) => (typeof value === "number" ? formatPrice(value) : "");
  return {
    title: input.title ?? quote.title, description: input.description ?? quote.description ?? "",
    customerId: input.customerId !== undefined ? input.customerId : ref("customer"), facilityId: input.facilityId !== undefined ? input.facilityId : ref("facility"),
    projectId: input.projectId !== undefined ? input.projectId : ref("project"),
    validUntil: input.validUntil ?? quote.validUntil ?? "", terms: input.terms ?? quote.terms ?? "",
    customerType: quote.customerType ?? "COMPANY", vatPercent: typeof quote.vatPercent === "number" ? formatPrice(quote.vatPercent) : "25",
    rotEnabled: quote.rotEnabled === true, rotPercent: number(quote.rotPercent), rotCap: number(quote.rotCap),
    reverseVat: quote.reverseVat === true, buyerVatNumber: quote.buyerVatNumber ?? "",
    lines: input.lines !== undefined ? (input.lines as Row[]).map(quoteLineBody) : [...own, ...added],
  };
}

/** A new quote as the create action takes it; left out = the company's own validity and terms. */
export function newQuoteBody(input: Input) {
  return {
    title: input.title, description: input.description ?? "", customerId: input.customerId ?? null, facilityId: input.facilityId ?? null, projectId: input.projectId ?? null,
    validUntil: input.validUntil ?? "", terms: input.terms ?? "", customerType: input.customerType ?? "COMPANY",
    lines: ((input.lines as Row[] | undefined) ?? []).map(quoteLineBody),
  };
}

async function readQuote(quoteId: unknown) {
  const quote = (await callRoute(quotesRoute.GET, "GET", `/api/quotes?id=${q(quoteId)}`)).quote as Row | undefined;
  if (!quote?.id) throw new ToolError(404, "Offerten hittades inte.");
  return quote;
}

export const quoteRunners: Record<keyof typeof QUOTE_TOOL_CATALOG, (input: Input) => Promise<unknown>> = {
  create_quote: async (input) => {
    const created = await post({ action: "create", quote: newQuoteBody(input) });
    return { id: created.id, url: quoteUrl(created.id) };
  },
  update_quote: async (input) => {
    const quote = await readQuote(input.quoteId);
    // A draft whose Giltig till has passed reads as Utgången but is still a draft (storedStatus) and may get a new date.
    if ((quote.storedStatus ?? quote.status) !== "DRAFT") throw new ToolError(409, "Bara ett utkast ändras. Gör en ny version av offerten med new_quote_version.");
    const saved = await post({ action: "save", id: quote.id, revision: quote.revision, quote: quoteSaveBody(quote, input) });
    return { id: quote.id, revision: saved.revision, url: quoteUrl(quote.id) };
  },
  set_quote_status: async ({ quoteId, to }) => {
    const quote = await readQuote(quoteId);
    const changed = await post({ action: "status", id: quote.id, revision: quote.revision, to });
    return { id: quote.id, status: changed.status, url: quoteUrl(quote.id) };
  },
  new_quote_version: async ({ quoteId }) => {
    const created = await post({ action: "new_version", id: quoteId });
    return { id: created.id, url: quoteUrl(created.id) };
  },
  create_work_order_from_quote: async ({ quoteId }) => {
    const created = await post({ action: "work_order", id: quoteId });
    return { id: created.id, url: `/?view=workflow_task&taskId=${encodeURIComponent(String(created.id))}&taskType=WORK_ORDER` };
  },
  delete_quote: async ({ quoteId }) => post({ action: "delete", id: quoteId }),
};
