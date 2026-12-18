/**
 * En faktura har en egen adress (enhetligheten, släpp A, 2026-12-07; docs/regler/ui-kort.md "Adresser"): the list with
 * the invoice's id and the page it opens on, `/?view=customer_invoices&invoice=<id>&page=fakturan`. A reload, a direct link and
 * a new tab open the same invoice; the server reads it with the ordinary checks (lib/api-handlers/customer-invoices.ts: session,
 * company, membership, the right Fakturera – another company's invoice is 404). The plain list address still shows the list, and
 * the older `&invoice=<id>` (search, the basis view) still opens it. Pure, for the list, the basis view and the tests.
 */
export const INVOICES_VIEW = "customer_invoices";
/** The invoice's id in the address. */
export const INVOICE_PARAM = "invoice";
/** Right after issuing: the send dialog opens by itself (once; the list takes it out of the address). */
export const INVOICE_SEND_PARAM = "send";
/** The page the invoice opens on over the list (features/kfid/dialog-page.tsx `page=<pageKey>`). */
export const INVOICE_PAGE_KEY = "fakturan";

/** Ids are opaque strings from the database; anything else in the address is no invoice. */
const ID = /^[A-Za-z0-9_-]{1,100}$/;

type Params = { get(name: string): string | null };

/** The invoice the address names, or null (none, empty, or not an id). */
export function invoiceIdOf(params: Params): string | null {
  const raw = params.get(INVOICE_PARAM)?.trim() ?? "";
  return ID.test(raw) ? raw : null;
}

/** Whether the address asks for the send dialog on the invoice it names. */
export const invoiceSendWanted = (params: Params) => params.get(INVOICE_SEND_PARAM) === "1";

/**
 * The address of one invoice. From the list (`from` is its query) the list's own values (filter) stay, so closing the invoice
 * is one step back to the list as it was; from anywhere else the plain list. `send` opens the send dialog once.
 */
export function invoiceHref(id: string, { from, send = false }: { from?: string | URLSearchParams | null; send?: boolean } = {}): string {
  const current = new URLSearchParams(from ?? "");
  const params = current.get("view") === INVOICES_VIEW ? current : new URLSearchParams({ view: INVOICES_VIEW });
  // oppnat: what the list shows beside itself (lib/workflow/app-feel.ts, SPLIT_OPEN_PARAM) is the list's, not this address's.
  for (const key of [INVOICE_PARAM, INVOICE_SEND_PARAM, "page", "oppnat"]) params.delete(key);
  params.set(INVOICE_PARAM, id);
  params.set("page", INVOICE_PAGE_KEY);
  if (send) params.set(INVOICE_SEND_PARAM, "1");
  return `/?${params.toString()}`;
}

/** The same address without the send request (taken once). */
export function withoutSendRequest(query: string | URLSearchParams): string {
  const params = new URLSearchParams(query);
  params.delete(INVOICE_SEND_PARAM);
  const rest = params.toString();
  return `/${rest ? `?${rest}` : ""}`;
}
