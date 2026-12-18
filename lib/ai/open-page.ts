/**
 * Sidkontext (#62, 2026-12-09): the page the person has open – its view, its name and the ids in its address – goes with a
 * question, and the record it shows is fetched with the person's rights before the model is asked (förhämtning, on whenever AI is
 * on), so "den här" means that record. Pure.
 */
export type OpenPage = { view: string; label?: string; ids?: { taskId?: string; projectId?: string; customerId?: string; quoteId?: string } };

/** The record of the open page that goes with the question: the tool and its input, if Workflow AI may use that tool. A task is read apart. */
export function openRecordTool(at: OpenPage | undefined, offered: (name: string) => boolean): { tool: "get_quote" | "get_project" | "get_customer"; input: Record<string, string> } | null {
  const ids = at?.ids ?? {};
  if (ids.quoteId && offered("get_quote")) return { tool: "get_quote", input: { quoteId: ids.quoteId } };
  if (ids.projectId && offered("get_project")) return { tool: "get_project", input: { projectId: ids.projectId } };
  if (ids.customerId && offered("get_customer")) return { tool: "get_customer", input: { customerId: ids.customerId } };
  return null;
}
