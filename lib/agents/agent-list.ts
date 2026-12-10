/**
 * Agenter's list (ärende 62 etapp 3, 2026-12-09: "en enkel lista byggd som Arbetsordrar"): the company's agents the person may
 * see – their own, and every agent for an admin – with Mina | Alla, the status as chips with counts (På, Av, Väntar på dig, Alla
 * last), the search, Schema eller händelse, the sort and Rader | Kort. The examples are no rows (they are a choice in Ny agent) and
 * the built-in agents are settings (Inställningar › Arbetssätt › Workflow AI). Pure, so the page and the tests read the same rules.
 */
export const AGENT_LIST_FILTERS = ["active", "paused", "waiting", "all"] as const;
export type AgentListFilter = (typeof AGENT_LIST_FILTERS)[number];
export const AGENT_LIST_FILTER_LABEL: Record<AgentListFilter, string> = { active: "På", paused: "Av", waiting: "Väntar på dig", all: "Alla" };
export type AgentListStatus = "active" | "paused";
export const AGENT_STATUS_LABEL: Record<AgentListStatus, string> = { active: "På", paused: "Av" };
export type AgentListTrigger = "schedule" | "event";
export const AGENT_TRIGGER_LABEL: Record<AgentListTrigger, string> = { schedule: "Schema", event: "Händelse" };

export type AgentListItem = {
  key: string; name: string; description: string; href: string; mine: boolean;
  status: AgentListStatus;
  trigger: AgentListTrigger;
  /** Changes the agent proposed that wait for the owner's Godkänn or Avvisa (only the owner decides). */
  waiting: number;
  /** Nästa körning or the state in words. */
  when: string;
  updatedAt: string | null;
};

/** Whether an item is shown by Mina | Alla and Schema eller händelse (the chips are counted after these). */
export function agentListMatches(item: AgentListItem, filter: { scope: "mine" | "all"; trigger: "" | AgentListTrigger }) {
  if (filter.scope === "mine" && !item.mine) return false;
  if (filter.trigger && item.trigger !== filter.trigger) return false;
  return true;
}
/** Whether an item is in a status chip: På, Av, Väntar på dig (something waits for its owner's Godkänn) or Alla. */
export const agentFilterMatches = (item: AgentListItem, filter: AgentListFilter) =>
  filter === "all" || (filter === "waiting" ? item.mine && item.waiting > 0 : item.status === filter);
