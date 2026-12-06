/**
 * Intervall (ärende #25, 2026-12-04): the menu button that was Driftronder is called Intervall and has the tabs Driftronder
 * and Underhållsplaner. Both share the address view=rounds (so every link to Driftronder still leads there); Underhållsplaner is
 * `&tab=plans`. Pure: the tabs, their words and addresses.
 */
export const INTERVAL_TABS = ["rounds", "plans"] as const;
export type IntervalTab = (typeof INTERVAL_TABS)[number];
export const INTERVAL_TAB_LABEL: Record<IntervalTab, string> = { rounds: "Driftronder", plans: "Underhållsplaner" };
export const INTERVAL_TITLE = "Intervall";

export const intervalTabOf = (value: string | null | undefined): IntervalTab => value === "plans" ? "plans" : "rounds";
export const intervalTabHref = (tab: string) => tab === "plans" ? "/?view=rounds&tab=plans" : "/?view=rounds";
