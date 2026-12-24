"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { ListSplitPane } from "@/components/list-split";
import { ListPreviewPane, PreviewRows, PreviewText } from "@/components/list-preview-pane";
import { Badge } from "@/components/ui/badge";
import { api } from "@/features/kfid/api";
import type { CustomerCardData } from "@/features/kfid/customer-card";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { signedSek, vatRowLabel, type InvoiceView } from "@/lib/customer-invoice/model";
import type { InvoiceBasisView } from "@/lib/invoice-basis/model";
import { customerContact, customerTitle } from "@/lib/kfid/customer-name";
import { formatSek } from "@/lib/workflow/expenses";
import { QUOTE_STATUS_LABELS, type QuoteView } from "@/lib/quotes/model";
import { quoteStatusTone } from "@/features/quotes/quote-status";
import { purchaseName, type PurchaseView } from "@/lib/purchases/model";
import { listDate } from "@/features/workflow/work-list-items";
import { JOB_STATUS_LABELS } from "@/lib/workflow/job-state";

/**
 * Förhandsvisningen i registren (2026-12-13): what a quote, a purchase, an invoice, an invoice basis and a customer show beside their
 * list. Each reads the same address as the thing's own page, so what the person may see is the server's decision, and draws it in the
 * shared pane. The list's own row gives the name and the marks at once.
 */
/** Reads `url` for the pane, as the thing's own page reads it; an older address's answer is never shown. */
export function usePreview<T>(url: string) {
  const [state, setState] = useState<{ url: string; data: T | null; error: string }>({ url: "", data: null, error: "" });
  useEffect(() => {
    const controller = new AbortController();
    api<T>(url, { cache: "no-store", signal: controller.signal })
      .then((data) => setState({ url, data, error: "" }))
      .catch((issue) => { if (!controller.signal.aborted) setState({ url, data: null, error: (issue as Error).message }); });
    return () => controller.abort();
  }, [url]);
  return state.url === url ? { data: state.data, error: state.error } : { data: null, error: "" };
}
const idIn = (href: string, name: string) => new URL(href, "http://local").searchParams.get(name) ?? "";
const amountOf = (quantity: string | number, unit: string) => [String(quantity), unit].filter((part) => part.trim()).join(" ");
const kronor = (value: number) => `${formatSek(value)} kr`;
type Known = { title?: string; badges?: ReactNode };

export function QuotePreview({ open, known }: { open: ListSplitPane; known?: Known }) {
  const { data, error } = usePreview<{ quote: QuoteView }>(`/api/quotes?id=${encodeURIComponent(idIn(open.href, "quoteId"))}`);
  const quote = data?.quote;
  return <ListPreviewPane kind={["Offert", quote?.label].filter(Boolean).join(" ")} title={quote?.title || known?.title || "Offert"} {...open} badges={known?.badges ?? (quote ? <Badge variant="outline" className={indicatorBadge(quoteStatusTone(quote.status))}>{QUOTE_STATUS_LABELS[quote.status]}</Badge> : null)} error={error} loading={quote ? undefined : "Hämtar offerten…"} testId="quote-pane"
    facts={quote ? [{ label: "Kund", value: quote.customer?.name || "–" }, { label: "Projekt", value: quote.project?.name || "–" }, { label: "Giltig till", value: quote.validUntil ? listDate(quote.validUntil) : "–" },
      { label: "Skickad", value: quote.sentAt ? listDate(quote.sentAt.slice(0, 10)) : "Inte skickad" }] : undefined}>
    <PreviewText>{quote?.description}</PreviewText>
    {quote ? <PreviewRows title="Rader" rows={quote.lines.map((line) => ({ id: line.id, name: line.name, value: amountOf(line.quantity, line.unit) }))}
      foot={[{ label: "Summa exkl. moms", value: kronor(quote.totals.net) }, { label: "Moms", value: kronor(quote.totals.vat) }, { label: "Summa inkl. moms", value: kronor(quote.totals.gross) }]} /> : null}
    {quote ? <PreviewRows title="Arbetsordrar" rows={quote.workOrders.map((order) => ({ id: order.id, name: order.title, href: `/?view=workflow_task&taskType=WORK_ORDER&taskId=${encodeURIComponent(order.id)}` }))} /> : null}
  </ListPreviewPane>;
}

export function PurchasePreview({ open, known }: { open: ListSplitPane; known?: Known }) {
  const { data, error } = usePreview<{ purchase: PurchaseView }>(`/api/purchases?id=${encodeURIComponent(idIn(open.href, "purchaseId"))}`);
  const purchase = data?.purchase;
  return <ListPreviewPane kind={["Inköp", purchase?.label].filter(Boolean).join(" ")} title={purchase ? purchaseName(purchase) : known?.title || "Inköp"} {...open} badges={known?.badges} error={error} loading={purchase ? undefined : "Hämtar inköpet…"} testId="purchase-pane"
    facts={purchase ? [{ label: "Projekt", value: purchase.project?.name || "–" }, { label: "Arbetsorder", value: purchase.workOrder?.title || "–" }, { label: "Beställt", value: purchase.orderedAt ? listDate(purchase.orderedAt.slice(0, 10)) : "–" },
      { label: "Har kommit", value: `${purchase.totals.delivered} av ${purchase.totals.lines}` }] : undefined}>
    <PreviewText>{purchase?.notes}</PreviewText>
    {purchase ? <PreviewRows title="Rader" rows={purchase.lines.map((line) => ({ id: line.id, name: line.name, note: line.catalogue?.supplierName || line.supplierName, value: amountOf(line.quantity, line.unit) }))}
      foot={purchase.pricesHidden ? undefined : [{ label: "Inköp exkl. moms", value: kronor(purchase.totals.amount) }]} /> : null}
  </ListPreviewPane>;
}

export function InvoicePreview({ open, known }: { open: ListSplitPane; known?: Known }) {
  const { data, error } = usePreview<{ invoice: InvoiceView }>(`/api/customer-invoices?id=${encodeURIComponent(idIn(open.href, "invoice"))}`);
  const invoice = data?.invoice;
  return <ListPreviewPane kind={["Faktura", invoice?.label].filter(Boolean).join(" ")} title={invoice?.title || known?.title || "Faktura"} {...open} badges={known?.badges} error={error} loading={invoice ? undefined : "Hämtar fakturan…"} testId="customer-invoice-pane"
    facts={invoice ? [{ label: "Kund", value: invoice.buyerName || "–" }, { label: "Fakturadatum", value: listDate(invoice.issuedOn) }, { label: "Förfaller", value: invoice.dueOn ? listDate(invoice.dueOn) : "–" }, { label: "Betald", value: invoice.paidOn ? listDate(invoice.paidOn) : "–" }] : undefined}>
    {invoice ? <PreviewRows title="Rader" rows={invoice.content.lines.map((line) => ({ id: line.id, name: line.name, note: amountOf(line.quantity, line.unit), value: `${signedSek(line.amount)} kr` }))}
      foot={[{ label: "Summa exkl. moms", value: `${signedSek(invoice.content.net)} kr` }, ...invoice.content.vatRows.map((row) => ({ label: vatRowLabel(row.percent), value: `${signedSek(row.vat)} kr` })), { label: "Att betala", value: `${signedSek(invoice.content.toPay)} kr` }]} /> : null}
  </ListPreviewPane>;
}

export function InvoiceBasisPreview({ open, known }: { open: ListSplitPane; known?: Known }) {
  const { data, error } = usePreview<{ basis: InvoiceBasisView }>(`/api/invoice-bases?id=${encodeURIComponent(idIn(open.href, "basis"))}`);
  const basis = data?.basis;
  return <ListPreviewPane kind={["Fakturaunderlag", basis?.label].filter(Boolean).join(" ")} title={basis?.title || known?.title || "Fakturaunderlag"} {...open} badges={known?.badges} error={error} loading={basis ? undefined : "Hämtar underlaget…"} testId="invoice-basis-pane"
    facts={basis ? [{ label: "Kund", value: basis.customer?.name || "–" }, { label: "Projekt", value: basis.project?.name || "–" }, { label: "Arbetsorder", value: basis.task?.title || "–" },
      { label: "Fakturerat", value: basis.invoicedAt ? listDate(basis.invoicedAt.slice(0, 10)) : "–" }] : undefined}>
    <PreviewText>{basis?.note}</PreviewText>
    {basis ? <PreviewRows title="Rader" rows={basis.lines.map((line) => ({ id: line.id, name: line.name, value: amountOf(line.quantity, line.unit) }))}
      foot={[{ label: "Summa exkl. moms", value: kronor(basis.totals.net) }, { label: "Moms", value: kronor(basis.totals.vat) }, { label: "Summa inkl. moms", value: kronor(basis.totals.gross) }]} /> : null}
  </ListPreviewPane>;
}

/** The first rows of each part of the customer's page; the page has them all. */
const FEW = 8;
export function CustomerPreview({ open, known }: { open: ListSplitPane; known?: Known }) {
  const id = idIn(open.href, "customerId");
  const { data, error } = usePreview<CustomerCardData>(`/api/customer-card?${new URLSearchParams({ id, kind: "all", page: "1" })}`);
  const customer = data?.customer;
  return <ListPreviewPane kind="Kund" title={customer ? customerTitle(customer) : known?.title || "Kund"} {...open} error={error} loading={customer ? undefined : "Hämtar kunden…"} testId="customer-pane"
    facts={customer ? [{ label: "Kontaktperson", value: customerContact(customer) || "–" },
      { label: "Telefon", value: customer.phone || customer.mobile ? <a className="text-primary hover:underline" href={`tel:${(customer.phone || customer.mobile)!.replace(/[^+\d]/g, "")}`}>{customer.phone || customer.mobile}</a> : "–" },
      { label: "E-post", value: customer.email ? <a className="text-primary hover:underline" href={`mailto:${customer.email}`}>{customer.email}</a> : "–" },
      { label: "Adress", value: [customer.address, [customer.postalCode, customer.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "–" }] : undefined}>
    {data ? <>
      <PreviewRows title="Platser" total={data.facilities.length} rows={data.facilities.slice(0, FEW).map((place) => ({ id: place.id, name: place.name, value: place.openWorkOrders ? `${place.openWorkOrders} öppna` : undefined }))} />
      <PreviewRows title="Projekt" total={data.projects.length} rows={data.projects.slice(0, FEW).map((project) => ({ id: project.id, name: project.name, value: project.status.label, href: `/?view=project&projectId=${encodeURIComponent(project.id)}` }))} />
      <PreviewRows title="Arbetsordrar och uppgifter" total={data.tasks.total} rows={data.tasks.items.slice(0, FEW).map((task) => ({ id: task.id, name: task.title, note: task.projectName, value: <Badge variant="outline" className={indicatorBadge("neutral")}>{JOB_STATUS_LABELS[task.status] ?? task.status}</Badge>,
        href: `/?view=workflow_task&taskId=${encodeURIComponent(task.id)}&taskType=${task.kind}` }))} />
    </> : null}
  </ListPreviewPane>;
}

/** What the place's pane reads of /api/places?id= (features/workflow/place-page.tsx has the whole answer); the limited answer has `jobs`. */
type PlaceAnswer = {
  limited?: boolean;
  place: { id: string; kind: string; name: string; description?: string; isActive: boolean; address: string; postalCode: string; city: string };
  customer: { id: string; name: string; deleted: boolean } | null;
  history?: { items: { id: string; kind: string; title: string; status: string; updatedAt: string; assignedToName: string; href: string }[]; total: number };
  jobs?: { id: string; kind: string; title: string; status: string; href: string }[];
  rounds: { id: string; title: string; active: boolean; ruleText: string; next: string | null }[];
};
const PLACE_KINDS: Record<string, string> = { FACILITY: "Anläggning", OBJECT: "Objekt" };
/**
 * Förhandsvisningen bredvid Alla objekt (2026-12-15): what the row does not say – the address, the description, the rounds made there
 * and the latest work done there, read from the same address as the place's own page (which decides what the person may see).
 */
export function PlacePreview({ open, known }: { open: ListSplitPane; known?: Known }) {
  const { data, error } = usePreview<PlaceAnswer>(`/api/places?id=${encodeURIComponent(idIn(open.href, "placeId"))}&page=1`);
  const place = data?.place;
  const address = place ? [place.address, [place.postalCode, place.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "";
  const jobs = data?.history?.items ?? data?.jobs ?? [];
  return <ListPreviewPane kind={place ? PLACE_KINDS[place.kind] ?? "Plats" : "Plats"} title={place?.name || known?.title || "Plats"} {...open} badges={known?.badges} error={error} loading={data ? undefined : "Hämtar platsen…"} testId="place-pane"
    facts={place ? [address ? { label: "Adress", value: address } : null, data?.customer && !data.customer.deleted ? { label: "Kund", value: data.customer.name } : null] : undefined}>
    <PreviewText>{place?.description}</PreviewText>
    {data ? <PreviewRows title="Driftronder" rows={data.rounds.filter((round) => round.active).slice(0, FEW).map((round) => ({ id: round.id, name: round.title, note: round.ruleText, value: round.next ? `Nästa ${listDate(round.next)}` : undefined }))} /> : null}
    {data ? <PreviewRows title={data.limited ? "Dina arbetsordrar här" : "Senast gjort här"} total={data.history?.total ?? jobs.length}
      rows={jobs.slice(0, FEW).map((job) => ({ id: job.id, name: job.title, href: job.href, value: <Badge variant="outline" className={indicatorBadge("neutral")}>{JOB_STATUS_LABELS[job.status] ?? job.status}</Badge> }))} /> : null}
  </ListPreviewPane>;
}
