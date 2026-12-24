import type { ProjectScreen } from "./native-mode";

/**
 * Ett öppet projekt i delar (2026-12-14): the project page was four screens long. Each part has an address of its own
 * (`&tab=`), Översikt is the project's plain address, and only parts the person may read and that have something to show are
 * offered. The phone's app view keeps its own menu of screens (`&step=`, lib/workflow/native-mode.ts); an address with one of
 * them opened on a computer lands on the part that holds it. Pure: the page and the tests read the same rule.
 */
export const PROJECT_TABS = ["oversikt", "jobb", "planering", "tid", "ekonomi", "logg"] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];
export const PROJECT_TAB_LABEL: Record<ProjectTab, string> = {
  oversikt: "Översikt", jobb: "Arbetsordrar", planering: "Planering", tid: "Tid och material", ekonomi: "Ekonomi", logg: "Logg",
};

/** `time`/`materials`: one of them is enough for Tid och material; `quotes`/`invoicing` the same for Ekonomi. */
export type ProjectTabRights = { time: boolean; materials: boolean; quotes: boolean; invoicing: boolean };
export function projectTabsFor(rights: ProjectTabRights): ProjectTab[] {
  return PROJECT_TABS.filter((tab) => tab === "tid" ? rights.time || rights.materials : tab === "ekonomi" ? rights.quotes || rights.invoicing : true);
}

const SCREEN_TAB: Record<ProjectScreen, ProjectTab> = {
  jobb: "jobb", tidplan: "planering", planering: "planering", tid: "tid", material: "tid", offerter: "ekonomi", kommentarer: "logg", historik: "logg",
  personalliggare: "oversikt", beslut: "oversikt", uppgifter: "oversikt", hantering: "oversikt",
};

/** The part an address asks for; an unknown one, or one the person is not offered, is Översikt. */
export function projectTabOf(address: { tab?: string | null; step?: string | null }, offered: readonly ProjectTab[]): ProjectTab {
  const asked = address.tab || (address.step && Object.hasOwn(SCREEN_TAB, address.step) ? SCREEN_TAB[address.step as ProjectScreen] : null);
  return offered.find((tab) => tab === asked) ?? "oversikt";
}

/** The elements the project's flow and its tips lead to, and the part each stands in. */
export const PROJECT_TARGET_TAB: Readonly<Record<string, ProjectTab>> = { "project-tasks": "jobb", "project-close": "oversikt", personalliggare: "oversikt" };

/** `fromCustomer`: the project was opened from that customer's page, and its parts keep the way back there. */
export function projectTabHref(projectId: string, tab: ProjectTab = "oversikt", fromCustomer?: string | null) {
  const href = `/?view=project&projectId=${encodeURIComponent(projectId)}${tab === "oversikt" ? "" : `&tab=${tab}`}`;
  return fromCustomer ? `${href}&fromCustomer=${encodeURIComponent(fromCustomer)}` : href;
}
