import { SPLIT_OPEN_PARAM } from "./app-feel";
import type { CustomerScreen } from "./native-mode";

/**
 * Den öppna kunden i undersidor (2026-12-21: "delas upp i flera undersidor genom att man kan trycka på länk som ligger i det
 * vita bandet. Nu är det för mycket information på sidan"). Each part has an address of its own (`&tab=`, as an open project's,
 * ./project-tabs.ts), and Översikt is the customer's plain address. A part is offered only to someone who already may see what is in
 * it. The company's own places (Eget företag) are the same page with only Anläggningar and Uppgifter. The phone's app view keeps its
 * own menu of screens (`&step=`, ./native-mode.ts); an address with one of them opened on a computer lands on the part that holds it.
 * Pure: the page and the tests read the same rule.
 */
export const CUSTOMER_TABS = ["oversikt", "uppgifter", "projekt", "offerter", "dokument", "anlaggningar"] as const;
export type CustomerTab = (typeof CUSTOMER_TABS)[number];
export const CUSTOMER_TAB_LABEL: Record<CustomerTab, string> = {
  oversikt: "Översikt", uppgifter: "Uppgifter", projekt: "Projekt", offerter: "Offerter", dokument: "Dokument", anlaggningar: "Anläggningar",
};
const OWN_COMPANY_TABS: readonly CustomerTab[] = ["anlaggningar", "uppgifter"];

export type CustomerTabRights = { own: boolean; projects: boolean; quotes: boolean; documents: boolean };
export function customerTabsFor(rights: CustomerTabRights): readonly CustomerTab[] {
  if (rights.own) return OWN_COMPANY_TABS;
  return CUSTOMER_TABS.filter((tab) => tab === "projekt" ? rights.projects : tab === "offerter" ? rights.quotes : tab === "dokument" ? rights.documents : true);
}

/** The names the page's sections had in older links (`?tab=tasks&kind=WORK_ORDER`), and the phone's screens. */
const OLDER_TAB: Readonly<Record<string, CustomerTab>> = { contact: "oversikt", tasks: "uppgifter", projects: "projekt", quotes: "offerter", documents: "dokument", facilities: "anlaggningar" };
const SCREEN_TAB: Record<CustomerScreen, CustomerTab> = { platser: "anlaggningar", projekt: "projekt", jobb: "uppgifter", offerter: "offerter", dokument: "dokument", krav: "oversikt" };

type Address = { get: (key: string) => string | null };
/**
 * The part an address asks for. The customer's form (`edit=1`) stands on Översikt; an open place (`place=`, from a job, a QR label or
 * a document) is on Anläggningar unless the address names a part. An unknown part, or one the person is not offered, is the first one.
 */
export function customerTabOf(address: Address, offered: readonly CustomerTab[]): CustomerTab {
  const tab = address.get("tab"), step = address.get("step");
  const asked = address.get("edit") === "1" ? "oversikt"
    : tab ? (Object.hasOwn(OLDER_TAB, tab) ? OLDER_TAB[tab] : tab)
    : step && Object.hasOwn(SCREEN_TAB, step) ? SCREEN_TAB[step as CustomerScreen]
    : address.get("place") ? "anlaggningar" : null;
  return offered.find((item) => item === asked) ?? offered[0];
}

/**
 * The page's own address with another part: what else is in it stays (the way back, an open place, the settings page the company's own
 * places are shown on), and what belongs to one visit of a part (`kind`, `edit`, `scan`, the phone's `step`, what is shown beside its list) goes. The first part is
 * the plain address, unless an open place would lead to Anläggningar.
 */
export function customerTabAddress(search: string, tab: CustomerTab, offered: readonly CustomerTab[]): string {
  const params = new URLSearchParams(search.replace(/^\?/, ""));
  for (const key of ["kind", "edit", "scan", "step", SPLIT_OPEN_PARAM]) params.delete(key);
  if (tab === offered[0] && !(params.get("place") && tab !== "anlaggningar")) params.delete("tab"); else params.set("tab", tab);
  return `/?${params}`;
}

/**
 * A job, a project or a quote opened from the customer's page (N14, 2026-11-01; projects and quotes since 2026-12-21): its trail and
 * the marked menu button lead back to the customer, whichever kind it is (./navigation.ts).
 */
export const fromCustomerHref = (href: string, customerId: string | null | undefined) => customerId ? `${href}&fromCustomer=${encodeURIComponent(customerId)}` : href;

/** A link to a customer's part from another page. */
export function customerTabHref(customerId: string, tab: CustomerTab = "oversikt") {
  const href = `/?view=customers&customerId=${encodeURIComponent(customerId)}`;
  return tab === "oversikt" ? href : `${href}&tab=${tab}`;
}
