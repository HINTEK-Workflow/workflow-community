/**
 * Ett fakturaunderlag har en egen adress (enhetligheten, släpp C, 2026-12-07; docs/regler/ui-kort.md "Adresser"), as the
 * invoice has (lib/customer-invoice/address.ts): the list with the basis's id and the page it opens on,
 * `/?view=invoice_bases&basis=<id>&page=fakturaunderlag`. A reload, a direct link and a new tab open the same basis; the server
 * reads it with the ordinary checks (lib/invoice-basis/server.ts: session, company, membership, Offerter – läsa and the job's or
 * project's own right – another company's basis is 404). The plain list address still shows the list, and the older
 * `&basis=<id>` (Sök #35) still opens it. Pure, for the list, Sök and the tests.
 */
export const INVOICE_BASES_VIEW = "invoice_bases";
/** The basis's id in the address. */
export const BASIS_PARAM = "basis";
/** The page the basis opens on over the list (features/kfid/dialog-page.tsx `page=<pageKey>`). */
export const BASIS_PAGE_KEY = "fakturaunderlag";

/** Ids are opaque strings from the database; anything else in the address is no basis. */
const ID = /^[A-Za-z0-9_-]{1,100}$/;

type Params = { get(name: string): string | null };

/** The basis the address names, or null (none, empty, or not an id). */
export function basisIdOf(params: Params): string | null {
  const raw = params.get(BASIS_PARAM)?.trim() ?? "";
  return ID.test(raw) ? raw : null;
}

/**
 * The address of one basis. From the list (`from` is its query) the list's own values (filter) stay, so closing the basis is one
 * step back to the list as it was; from anywhere else the plain list.
 */
export function basisHref(id: string, { from }: { from?: string | URLSearchParams | null } = {}): string {
  const current = new URLSearchParams(from ?? "");
  const params = current.get("view") === INVOICE_BASES_VIEW ? current : new URLSearchParams({ view: INVOICE_BASES_VIEW });
  // oppnat: what the list shows beside itself (lib/workflow/app-feel.ts, SPLIT_OPEN_PARAM) is the list's, not this address's.
  for (const key of [BASIS_PARAM, "page", "oppnat"]) params.delete(key);
  params.set(BASIS_PARAM, id);
  params.set("page", BASIS_PAGE_KEY);
  return `/?${params.toString()}`;
}
