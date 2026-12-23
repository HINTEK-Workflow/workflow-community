/**
 * Appkänslan (produktägarens beslut 2026-11-23; docs/ui-system.md 9, docs/ui/APPKANSLA-FORSLAG-2026-11-22.md): the pure rules
 * behind an app view that follows the phone's and the tablet's own conventions – Apple's on iPhone and iPad, Material 3 on
 * Android – and a tablet that starts in the app view (visning 1).
 * Display only: nothing here ever changes what a person may do.
 */

/** Whose conventions the app view follows where the two differ. Unknown (a computer's app column) reads as Apple's. */
export type Platform = "ios" | "android";
/**
 * The platform from the browser's own words. An iPad says "Macintosh" since iPadOS 13; it is told from a Mac by its touch
 * points, which only the browser knows (the server leaves it open and the shell decides).
 */
export function platformOf(userAgent: string | null | undefined, maxTouchPoints = 0): Platform | null {
  const ua = userAgent ?? "";
  if (/\bAndroid\b/.test(ua)) return "android";
  if (/\b(iPhone|iPad|iPod)\b/.test(ua)) return "ios";
  if (/\bMacintosh\b/.test(ua) && maxTouchPoints > 1) return "ios";
  return null;
}

/**
 * Surfplattans appvy: a tablet at layout level 1 fills its window with the app (a rail at the side instead of the tab bar)
 * instead of the 560 px column. From this width the lists that have things to open show them beside the list
 * (list–detail); below it – a tablet held upright – one pane at a time, as on a phone.
 */
export const SPLIT_MIN_WIDTH = 1000;
/** The window that shows the opened thing beside its list: the same app in a frame, as the app column is. */
export const SPLIT_FRAME = "hintek-split-detail";
export const isSplitFrame = (name: string | null | undefined) => name === SPLIT_FRAME;
/** The list's window asks the pane's app to show another of its things: { type, href } – an address inside Workflow only. */
export const SPLIT_OPEN_MESSAGE = "hintek-split:open";
export const splitOpenHref = (data: unknown): string | null => {
  if (!data || typeof data !== "object" || (data as { type?: unknown }).type !== SPLIT_OPEN_MESSAGE) return null;
  const href = (data as { href?: unknown }).href;
  return typeof href === "string" && href.startsWith("/?") ? href : null;
};

/** The lists whose things open beside them, and how an address says "one of this list's things". These also open beside the tablet's list. */
const TABLET_SPLIT_LISTS: Record<string, (params: URLSearchParams) => boolean> = {
  tasks: (params) => params.get("view") === "workflow_task" && Boolean(params.get("taskId")),
  work_orders: (params) => params.get("view") === "workflow_task" && Boolean(params.get("taskId")),
  controls: (params) => params.get("view") === "workflow_task" && Boolean(params.get("taskId")),
  projects: (params) => params.get("view") === "project" && Boolean(params.get("projectId")),
  customers: (params) => params.get("view") === "customers" && Boolean(params.get("customerId")),
  quotes: (params) => params.get("view") === "quote" && Boolean(params.get("quoteId")),
  rounds: (params) => params.get("view") === "rounds" && Boolean(params.get("roundId") ?? params.get("round")),
  purchases: (params) => params.get("view") === "purchase" && Boolean(params.get("purchaseId")),
  customer_invoices: (params) => params.get("view") === "customer_invoices" && Boolean(params.get("invoice")),
  invoice_bases: (params) => params.get("view") === "invoice_bases" && Boolean(params.get("basis")),
  site_contacts: (params) => params.get("view") === "site_contacts" && Boolean(params.get("contact")),
  notifications: (params) => params.get("view") === "workflow_task" && Boolean(params.get("taskId")),
};
/**
 * Förhandsvisning bredvid listan på datorn (2026-12-15: every list that can grow long, as Arbetsordrar): lists whose things
 * open in the computer's pane (components/list-split.tsx) only; the tablet's app view keeps its own lists above.
 */
const SPLIT_LISTS: Record<string, (params: URLSearchParams) => boolean> = {
  ...TABLET_SPLIT_LISTS,
  deviations: (params) => params.get("view") === "deviations" && Boolean(params.get("deviation")),
  // Ny agent (`mission=new`) and a built-in agent's older address are pages of their own.
  agents: (params) => { const mission = params.get("view") === "agents" ? params.get("mission") : null; return Boolean(mission) && mission !== "new" && !mission!.startsWith("system:"); },
  issues: (params) => params.get("view") === "issues" && /^\d{1,9}$/.test(params.get("issue") ?? ""),
  users: (params) => params.get("view") === "administration" && Boolean(params.get("person") || params.get("invitation")),
  customer_companies: (params) => params.get("view") === "customer_companies" && Boolean(params.get("companyId")),
  operator_accounts: (params) => params.get("view") === "operator_accounts" && Boolean(params.get("account")),
  boards: (params) => params.get("view") === "boards" && Boolean(params.get("board")) && !params.has("edit"),
  // Tavlor › Fasta skärmar (2026-12-22): a screen has no page of its own (Redigera is the page's dialog); the tab's own address with the screen is the pane's.
  screens: (params) => params.get("view") === "boards" && params.get("tab") === "screens" && Boolean(params.get("screen")),
  places: (params) => params.get("view") === "place" && Boolean(params.get("placeId")) && !params.has("edit") && !params.has("new"),
  // Dokument (2026-12-19, punkt 3): a document has no page of its own; the list's own address with the document is the pane's.
  documents: (params) => params.get("view") === "documents" && Boolean(params.get("document")),
  // Övriga listsidor (2026-12-20: "Förhandsvisning saknas på listsidor som bara har Rader och Kort"; beslut 2026-12-13).
  // A post's own page; Redigera is a page of its own.
  news: (params) => params.get("view") === "news" && Boolean(params.get("post")) && !params.has("edit"),
  // A kept report has no page of its own (the file is Visa and Hämta): the list's own address with the report is the pane's.
  report_archive: (params) => params.get("view") === "report_archive" && Boolean(params.get("report")),
  // Intervall › Underhållsplaner: a plan has no page of its own either; `&planId=` without `&edit=1` is the pane's.
  maintenance_plans: (params) => params.get("view") === "rounds" && params.get("tab") === "plans" && Boolean(params.get("planId")) && !params.has("edit"),
  // Egenkontrollens listor: the record the list opens (`&person=`, `&role=`, `&hired=`, ./self-inspection record-nav).
  competence_cards: (params) => params.get("view") === "self_inspection" && params.get("part") === "cards" && Boolean(params.get("person")),
  roles: (params) => params.get("view") === "self_inspection" && params.get("part") === "roles" && Boolean(params.get("role")),
  external_people: (params) => params.get("view") === "self_inspection" && params.get("part") === "external" && Boolean(params.get("hired")),
  // PROV (2026-12-20: "Förråd och Tid ska visas som PROV på dev först"). Förrådets Artiklar och Saldo per plats: the article
  // (`&article=`, its own card in the page); Uttag och händelser are log rows with nothing more to show.
  store_articles: (params) => params.get("view") === "maintenance" && params.get("tab") === "store" && Boolean(params.get("article")),
  // Tid › Teamet: an entry has no page of its own (Redigera is the page's dialog); the list's own address with the entry is the pane's.
  team_time: (params) => params.get("view") === "time" && params.get("tab") === "team" && Boolean(params.get("entry")) && !params.has("step"),
  // Tid › Lön och export (2026-12-21): a person in Löneunderlag, an export template and a run in Historik have no page of their
  // own; the tab's own address with the row is the pane's. The address carries an id only, never a name or an hour.
  payroll: (params) => params.get("view") === "time" && params.get("tab") === "payroll" && Boolean(params.get("person") || params.get("template") || params.get("run")),
  // The customer's Översikt (2026-12-21): the latest jobs, projects and quotes stand on one page, and each opens beside it alike.
  customer_latest: (params) => ["tasks", "projects", "quotes"].some((list) => TABLET_SPLIT_LISTS[list](params)),
  // Notiser on a computer (2026-12-21): the list's own address with the notice. The tablet's list above keeps opening the task itself.
  notices: (params) => params.get("view") === "notifications" && Boolean(params.get("notice")),
};
/** Whether the page at `params` is a list drawn with a pane beside it (a list itself, never one of its things). */
export function splitListView(params: URLSearchParams): string | null {
  const view = params.get("view") ?? "stats";
  if (!(view in TABLET_SPLIT_LISTS)) return null;
  // The list's own address only: an opened thing, a step or a form of the same view is a page of its own.
  for (const key of ["customerId", "roundId", "round", "step", "item", "new", "edit", "tool", "contact"]) if (params.has(key)) return null;
  return view;
}
/**
 * The address to show in the pane when a link in the list `listView` is followed, or null when the link leads somewhere
 * else (another page, a form) and is followed as usual. Only addresses inside Workflow ("/?…").
 */
export function splitDetailHref(listView: string, href: string | null | undefined): string | null {
  if (!href || !href.startsWith("/?")) return null;
  const opens = SPLIT_LISTS[listView];
  if (!opens) return null;
  let params: URLSearchParams;
  try { params = new URL(href, "http://local").searchParams; } catch { return null; }
  return opens(params) ? href : null;
}
/**
 * The thing opened beside a list is kept in the list's own address (`oppnat`), so a reload or a copied link shows it again.
 * Only an address the list itself would open in the pane (splitDetailHref) is ever read back; anything else is ignored.
 */
export const SPLIT_OPEN_PARAM = "oppnat";
/** Whether the opened address is of one of these things (removed from the list, 0.99.27): one of its values is the thing's id. */
export const splitOpensOneOf = (href: string | null, ids: readonly string[]): boolean => Boolean(href) && [...new URLSearchParams(href!.split("?")[1] ?? "").values()].some((value) => ids.includes(value));
export const splitOpenFromAddress = (listView: string, params: URLSearchParams): string | null => splitDetailHref(listView, params.get(SPLIT_OPEN_PARAM));
/** The list's address with `href` as the opened thing (or without one): path and query only. */
export function splitAddress(pathname: string, search: string, href: string | null): string {
  const params = new URLSearchParams(search);
  if (href) params.set(SPLIT_OPEN_PARAM, href); else params.delete(SPLIT_OPEN_PARAM);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/**
 * Hem's standard order (appkänsla, punkt 11): what I am doing now first (Fortsätt), then what the day asks of me (the lists
 * of Gör detta nu, Förfallet, Mina avvikelser), then the shortcuts, and the notices last. Only the order: the same tiles.
 * Used for a Hem nobody has arranged; a person's own order is theirs.
 */
export function proposedHomeOrder<K extends string>(tiles: readonly K[]): K[] {
  const rank = (key: string) => key === "continue" ? 0 : key === "next" || key === "overdue" || key === "deviations" ? 1 : key === "notices" ? 3 : 2;
  return tiles.map((key, index) => ({ key, index })).sort((a, b) => rank(a.key) - rank(b.key) || a.index - b.index).map((item) => item.key);
}
export const sameOrder = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((key, index) => key === b[index]);

/** Dra för att hämta nytt: how far the finger has pulled the page (0–1 of the way to a refresh), with a soft resistance. */
export const PULL_REFRESH = { threshold: 72, max: 110 } as const;
export function pullDistance(dy: number): number {
  if (dy <= 0) return 0;
  return Math.min(PULL_REFRESH.max, dy * 0.5);
}
export const pullRefreshes = (dy: number) => pullDistance(dy) >= PULL_REFRESH.threshold;
