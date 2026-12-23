/**
 * Tid har tre flikar (2026-11-01, beslut 13): Min tid · Teamet · Lön och export. Each tab is its own address
 * (/?view=time, &tab=team, &tab=payroll), so Bakåt and links work and every older /?view=time still opens Min tid.
 *
 * Who sees a tab follows the server's own checks: Teamet and the export need the Teamet right or admin (canViewTeam,
 * mayApproveTime, requireExport); the settings on Lön och export are admin only (requireAdmin). A person with Min tid only
 * has no tab row at all, and Local has one user and no team or payroll. Display only: every call is checked on the server.
 * Pure, so the workspace, the search and the tests read the same rule.
 */
export const TIME_TABS = ["mine", "team", "payroll"] as const;
export type TimeTab = (typeof TIME_TABS)[number];
export type TimeTabRights = { local: boolean; team: boolean; admin: boolean };

export const TIME_TAB_LABEL: Record<TimeTab, string> = { mine: "Min tid", team: "Teamet", payroll: "Lön och export" };
export const timeTabHref = (tab: TimeTab) => (tab === "mine" ? "/?view=time" : `/?view=time&tab=${tab}`);

export function timeTabsFor(rights: TimeTabRights): TimeTab[] {
  if (rights.local) return ["mine"];
  return rights.team || rights.admin ? ["mine", "team", "payroll"] : ["mine"];
}

/** An address that names a tab the person has no right to: the shared NoPermission box, never a silent jump (Local has no such tabs). */
export function timeTabDenied(asked: string | null | undefined, rights: TimeTabRights) {
  return !rights.local && (TIME_TABS as readonly (string | null | undefined)[]).includes(asked) && !timeTabsFor(rights).some((tab) => tab === asked);
}

/** The tab an address asks for; an unknown one, or one the person has no right to, counts as Min tid (see timeTabDenied). */
export function timeTabOf(asked: string | null | undefined, rights: TimeTabRights): TimeTab {
  return timeTabsFor(rights).find((tab) => tab === asked) ?? "mine";
}

/**
 * Lön och export i delar (2026-12-14): the export first, so an ordinary one needs no scrolling past the settings. Each part has
 * an address (`&part=`), the export is the tab's plain one. The settings are the administrator's; the export templates and the history
 * belong to display level 2 and 3, as before. One part alone has no row.
 */
export const PAYROLL_PARTS = ["export", "typer", "mallar", "historik"] as const;
export type PayrollPart = (typeof PAYROLL_PARTS)[number];
export const PAYROLL_PART_LABEL: Record<PayrollPart, string> = { export: "Löneunderlag och export", typer: "Tidstyper och frånvaro", mallar: "Exportmallar", historik: "Historik" };
export const payrollPartHref = (part: PayrollPart) => (part === "export" ? timeTabHref("payroll") : `${timeTabHref("payroll")}&part=${part}`);
/**
 * Förhandsvisning i Lön och export (2026-12-21): a person in Löneunderlag, a template and a run have no page of their own, so the
 * part's own address with the row's id is what the list opens beside it (lib/workflow/app-feel.ts `payroll`). Ids only: never a name.
 */
export type PayrollOpened = { kind: "person" | "template" | "run"; id: string };
const OPENED_PART: Record<PayrollOpened["kind"], PayrollPart> = { person: "export", template: "mallar", run: "historik" };
export const payrollRowHref = (kind: PayrollOpened["kind"], id: string) => `${payrollPartHref(OPENED_PART[kind])}&${kind}=${encodeURIComponent(id)}`;
export function payrollOpened(href: string): PayrollOpened | null {
  const params = new URL(href, "http://local").searchParams;
  for (const kind of ["person", "template", "run"] as const) { const id = params.get(kind); if (id) return { kind, id }; }
  return null;
}
/** Whether a row's address belongs to the part that is open: a template chosen earlier is not kept beside Historik. */
export const payrollRowInPart = (href: string, part: PayrollPart) => { const opened = payrollOpened(href); return opened !== null && OPENED_PART[opened.kind] === part; };
export function payrollPartsFor({ admin, level }: { admin: boolean; level: number }): PayrollPart[] {
  return !admin ? ["export"] : level > 1 ? [...PAYROLL_PARTS] : ["export", "typer"];
}
export const payrollPartOf = (asked: string | null | undefined, offered: readonly PayrollPart[]): PayrollPart => offered.find((part) => part === asked) ?? "export";
