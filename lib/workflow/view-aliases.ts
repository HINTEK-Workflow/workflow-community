import { TEAM_HREF } from "./native-layout";

/**
 * Felstavade sidnamn (ärende #49.10): the names people guess for a page that is called something else in the address. They lead to
 * the page instead of to "Sidan finns inte". Only names no page has; a real page name is never redirected.
 */
export const VIEW_ALIASES: Readonly<Record<string, string>> = {
  invoices: "/?view=customer_invoices",
  team: TEAM_HREF,
  calculator: "/?view=calculators",
};

/** The address an alias leads to, with the address's other choices kept (the alias's own win), or null for any other name. */
export function viewAliasTarget(params: Readonly<Record<string, string | string[] | undefined>>): string | null {
  const view = typeof params.view === "string" ? params.view : "";
  const target = Object.hasOwn(VIEW_ALIASES, view) ? VIEW_ALIASES[view] : null;
  if (!target) return null;
  const query = new URLSearchParams(target.slice(target.indexOf("?") + 1));
  for (const [key, value] of Object.entries(params)) if (key !== "view" && typeof value === "string" && !query.has(key)) query.set(key, value);
  return `/?${query}`;
}

/** An address that names a page the app does not have: it gets "Sidan finns inte" (PageMissing), never Översikt in silence. */
export const isMissingView = (view: string | undefined, known: readonly string[]) => Boolean(view) && !known.includes(view!);
