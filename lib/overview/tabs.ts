import { canViewEconomy, canViewTeam, hasWorkflowPermission, type WorkflowPermissionProfile } from "@/lib/workflow/permissions";
import type { WorkView } from "@/lib/workflow/work-view";
import { organizationModuleOn } from "@/lib/workflow/modules";
import { teamGroupCounts } from "./team-headline";

/**
 * Översiktens flikar (dashboard etapp 6–7, 2026-10-28): Jag | Teamet | Ekonomi | Kunder | Statistik. Statistik is a tab
 * again (2026-12-20: "Hela avsnittet min statistik bör ligga i en egen länk efter kunder i topp menyn"): Min
 * statistik for everyone and, under it, the company's for Teamet's right holders – no longer at the end of Jag and Teamet. Pure, so the
 * route (app/api/overview), the page (features/overview/overview-page.tsx) and the tests read the same rule.
 *
 * Who sees which tab is decided here from the person's role and permissions only – the server checks it again on every
 * read (each tab's loader throws 403 itself). The work view (Arbetsvy) may choose the tab the page opens on, never what
 * is shown: "Arbetsvy … styr bara vad som visas först och är ingen behörighet".
 */
export const OVERVIEW_TABS = ["me", "team", "economy", "customers", "statistics"] as const;
export type OverviewTab = (typeof OVERVIEW_TABS)[number];
/** The tabs read through GET /api/overview?tab=. Statistik is not among them: its cards read /api/task-statistics themselves. */
export const LOADED_OVERVIEW_TABS = ["me", "team", "economy", "customers"] as const;
export type LoadedOverviewTab = (typeof LOADED_OVERVIEW_TABS)[number];
export type OverviewTabAccess = Record<OverviewTab, boolean>;

export const OVERVIEW_TAB_LABEL: Record<OverviewTab, string> = { me: "Jag", team: "Teamet", economy: "Ekonomi", customers: "Kunder", statistics: "Statistik" };

type Viewer = { admin: boolean; workflowPermissions: WorkflowPermissionProfile; organization?: { disabledModules?: readonly string[] | null } | null };

/**
 * The permission matrix: Jag and Statistik (your own; the company's only with Teamet) for everyone; Teamet for admins or team:read; Ekonomi for admins or economy:read; Kunder for admins or customers:read.
 * Företagets moduler (0.39.0): Ekonomi needs Offerter or Fakturaunderlag, and Kunder needs Kunder. A permission never opens a module that is off.
 */
export function overviewTabs(viewer: Viewer): OverviewTabAccess {
  const team = canViewTeam(viewer);
  const on = (key: Parameters<typeof organizationModuleOn>[1]) => organizationModuleOn(viewer.organization, key);
  return {
    me: true,
    team,
    economy: canViewEconomy(viewer) && (on("quotes") || on("invoicing")),
    customers: on("customers") && (viewer.admin || hasWorkflowPermission(viewer.workflowPermissions, "customers", "read")),
    statistics: true,
  };
}

/** A tab both access maps allow: Visa som may only ever hide a tab, never open one. */
export const narrowedTabs = (real: OverviewTabAccess, shown: OverviewTabAccess): OverviewTabAccess =>
  Object.fromEntries(OVERVIEW_TABS.map((tab) => [tab, real[tab] && shown[tab]])) as OverviewTabAccess;

export const isOverviewTab = (value: unknown): value is OverviewTab => (OVERVIEW_TABS as readonly unknown[]).includes(value);
export const isLoadedOverviewTab = (value: unknown): value is LoadedOverviewTab => (LOADED_OVERVIEW_TABS as readonly unknown[]).includes(value);

/** The tabs a person sees, in the fixed order. */
export const shownOverviewTabs = (access: OverviewTabAccess) => OVERVIEW_TABS.filter((tab) => access[tab]);

/**
 * The tab the page opens on: the one in the address (?tab=) when the person may see it; otherwise the yrkesprofil's when
 * the person may see that; otherwise the work view's – Arbetsledning opens on Teamet, Utförande and Ledande on Jag – and Jag
 * without a view. Only ever a tab in `access`: neither the profile nor the work view grants anything.
 */
export function overviewStartTab(access: OverviewTabAccess, view: WorkView | null | undefined, asked?: string | null, profileTab?: OverviewTab | null): OverviewTab {
  if (isOverviewTab(asked) && access[asked]) return asked;
  if (profileTab && access[profileTab]) return profileTab;
  if (view === "supervisor" && access.team) return "team";
  return "me";
}

/** What GET /api/overview answers: the tab's own JSON, the tabs the person may see and the chip of the tab read. */
export type OverviewAnswer<T = unknown> = { tab: LoadedOverviewTab; tabs: OverviewTabAccess; chips: Partial<Record<OverviewTab, string>>; data: T };

/** A tab's chip: the short text its JSON carries as `chip` (string or number), else none. */
export function overviewChip(data: unknown): string | null {
  const chip = data && typeof data === "object" ? (data as { chip?: unknown }).chip : undefined;
  if (chip === undefined) return derivedChip(data);
  return typeof chip === "string" ? chip : typeof chip === "number" && Number.isFinite(chip) ? chip.toLocaleString("sv-SE") : null;
}

/**
 * What the tab row shows of a chip on a computer (#80, 2026-12-17): only its number, in a slot of one width that stands
 * there from the start, so the tabs never move when the figures come in. The whole chip ("3 att åtgärda") is the slot's label.
 * A chip without a leading number is shown as it is.
 */
export function overviewChipFigure(chip: string): string {
  const figure = /^\d[\d\s  ]*/.exec(chip.trim())?.[0].trim();
  // Past 99 the tab says 99+ (N3 2026-12-21: Teamet's 128 was wider than its slot and moved the tabs after it 3 px); the whole
  // chip stays its label and title.
  if (figure && Number(figure.replace(/\D/g, "")) > 99) return "99+";
  return figure || chip;
}

/**
 * The chips of Kunder and Ekonomi from their own figures (the same numbers the tab shows): overdue work orders at customers;
 * work orders and projects with unbilled time. Teamet (2026-11-18, mobilresan; replaces "no total" of beslut 15 for the tab's
 * figure): its krockar and its förfallna together, the two groups that need someone now – the same counts its groups show.
 */
function derivedChip(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const value = data as { totals?: { overdueWorkOrders: number | null }; unbilled?: { groups: number } | null };
  const count = (amount: number, text: string) => amount > 0 ? `${amount.toLocaleString("sv-SE")} ${text}` : null;
  if ("overdueJobs" in value && "deviations" in value) {
    const groups = teamGroupCounts(value as unknown as Parameters<typeof teamGroupCounts>[0]);
    return count(groups.conflicts + groups.overdue, "att åtgärda");
  }
  if (value.totals && "overdueWorkOrders" in value.totals) return count(value.totals.overdueWorkOrders ?? 0, "förfallna");
  if ("unbilled" in value) return count(value.unbilled?.groups ?? 0, "att fakturera");
  return null;
}

