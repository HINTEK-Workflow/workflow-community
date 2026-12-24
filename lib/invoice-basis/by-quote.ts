import { roundOre } from "@/lib/workflow/material-prices";
import { invoiceBasisTotals, invoiceSourceKeys, linesFromWork, type InvoiceBasisLine, type InvoiceSourceJob } from "./model";
import type { QuoteLineView } from "@/lib/quotes/model";

/**
 * Enligt offerten eller enligt tid och material (2026-12-23): a job made from an
 * accepted quote is invoiced either with the quote's own lines and prices, or with the time and material reported on it. Before,
 * only the second was possible, so the quoted work was lost and the invoice became lower than the agreed price. Pure rules shared
 * by the server, the demo and the tests.
 *
 * With the quote, its lines become the basis's lines and everything reported on its work orders is counted as invoiced with
 * them; other finished jobs of a project follow with their time and material. A quote is taken once, whatever its version
 * (`quote:<number>`), and never when some of its work is already on a basis: then only the rest can be invoiced as reported.
 */
export const BASIS_CHOICES = ["quote", "work"] as const;
export type BasisChoice = (typeof BASIS_CHOICES)[number];
export const BASIS_CHOICE_TITLES: Record<BasisChoice, string> = { quote: "Enligt offerten", work: "Enligt tid och material" };

export const quoteSourceKey = (number: number) => `quote:${number}`;

/** The newest accepted version of a quote, and the work orders made from any version of it. */
export type AcceptedQuote = { number: number; label: string; lines: readonly QuoteLineView[]; orders: readonly { id: string; status: string }[] };

type Work = { all: readonly (InvoiceSourceJob & { status: string })[]; completed: readonly InvoiceSourceJob[] };

/** The finished jobs the quote stands for: its own work orders, or all of the project's when none was made from it. */
const coveredBy = (quote: AcceptedQuote, work: Work) => {
  const ids = new Set(quote.orders.filter((order) => order.status !== "CANCELLED").map((order) => order.id));
  return ids.size ? work.completed.filter((job) => ids.has(job.id)) : [...work.completed];
};

/** The quotes a new basis may follow: all of their work is finished, is seen here, and nothing of it is on a basis yet. */
export function quotesToInvoice(quotes: readonly AcceptedQuote[], work: Work, taken: ReadonlySet<string>): AcceptedQuote[] {
  const status = new Map(work.all.map((job) => [job.id, job.status]));
  return quotes.filter((quote) => {
    if (!quote.lines.length || taken.has(quoteSourceKey(quote.number))) return false;
    const orders = quote.orders.filter((order) => order.status !== "CANCELLED");
    // A quote split on several work orders is invoiced on the project, when all of them are finished.
    if (orders.some((order) => status.get(order.id) !== "COMPLETED")) return false;
    if (!orders.length && (!work.completed.length || work.all.some((job) => job.status !== "COMPLETED" && job.status !== "CANCELLED"))) return false;
    return !invoiceSourceKeys(coveredBy(quote, work)).some((key) => taken.has(key));
  });
}

const basisLine = (line: QuoteLineView, sources: string[]): InvoiceBasisLine => ({
  id: `quote:${line.id}`.slice(0, 100), kind: line.kind, name: line.name, quantity: line.quantity, unit: line.unit, unitPrice: line.unitPrice, markupPercent: line.markupPercent,
  ...(line.articleNo ? { articleNo: line.articleNo, ...(line.articleSource ? { articleSource: line.articleSource } : {}) } : {}),
  ...(line.manufacturerArticleNo ? { manufacturerArticleNo: line.manufacturerArticleNo } : {}),
  ...(line.catalogue ? { catalogue: line.catalogue } : {}), ...(line.rotLabour ? { rotLabour: true } : {}),
  sources,
});

/** The lines of a basis that follows the quotes. The first line of each quote carries what the quote takes. */
export function linesByQuote(quotes: readonly AcceptedQuote[], work: Work, options: Parameters<typeof linesFromWork>[1]): ReturnType<typeof linesFromWork> {
  const covered = new Set<string>();
  const lines: InvoiceBasisLine[] = [];
  for (const quote of quotes) {
    const jobs = coveredBy(quote, work).filter((job) => !covered.has(job.id));
    for (const job of jobs) covered.add(job.id);
    const sources = [quoteSourceKey(quote.number), ...invoiceSourceKeys(jobs, options.timeBilling)];
    quote.lines.forEach((line, index) => lines.push(basisLine(line, index === 0 ? sources : [])));
  }
  const rest = linesFromWork(work.completed.filter((job) => !covered.has(job.id)), options);
  const all = [...lines, ...rest.lines];
  return { lines: all, sources: all.flatMap((line) => line.sources), candidates: quotes.length + rest.candidates };
}

/** The question on the proposal, with what each answer comes to excl. VAT; shown only when there is something to choose. */
export type BasisChoiceView = { by: BasisChoice; quoteLabel: string; quoteNet: number; workNet: number };
export const basisChoiceView = (by: BasisChoice, quotes: readonly AcceptedQuote[], quoteLines: readonly InvoiceBasisLine[], workLines: readonly InvoiceBasisLine[]): BasisChoiceView => ({
  by, quoteLabel: quotes.map((quote) => quote.label).join(", "), quoteNet: roundOre(invoiceBasisTotals(quoteLines).net), workNet: roundOre(invoiceBasisTotals(workLines).net),
});

/** The note on a basis that follows a quote, in place of the reminder not to invoice the same thing twice. */
export const byQuoteNote = (labels: readonly string[]) => labels.length ? `Raderna och priserna kommer från offert ${labels.join(", ")}. Tid och material som är rapporterat på arbetsordern räknas som fakturerat här.` : "";
/** The numbers of the quotes a basis has taken, from its source keys. */
export const quoteNumbersIn = (keys: readonly string[]) => keys.flatMap((key) => { const number = /^quote:(\d+)$/.exec(key)?.[1]; return number ? [Number(number)] : []; });
