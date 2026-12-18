import { CENTRAL_FIELD_IDS, CENTRAL_FIELDS } from "@/lib/secrets/central-fields";
import { userRoleLabel } from "@/lib/workflow/users-list";
import { activitySince, activityWords, hasWord, type ActivityChoice, type ActivityPage, type ActivityQuery } from "./model";
import { pageOf, type PageRequest } from "@/lib/paged-list";

/**
 * Administrationshistorik in words: the rows are written as sentences; what is left of the code in them (a role's name, a
 * setting's field name, the counts of an erasure) is shown as the rest of Workflow says it. The many actions are gathered under
 * a few names for the filter; an action no rule knows is Övrigt, so a new one is never lost.
 */
const ROLES = ["OWNER", "ADMIN", "MEMBER"] as const;
const SANDBOX_RESET = "stripe_sandbox_fixtures_reset";
const SANDBOX_TEXT = "Återställde Stripe sandbox till verifierat QA-grundläge.";
export function administrationText(action: string, detail: string): string {
  if (action === SANDBOX_RESET) return SANDBOX_TEXT;
  let text = detail.replace(/: \{[^{}]*\}\.?$/, ".").replace(/\((OWNER|ADMIN|MEMBER)\)/g, (_, role: string) => `(${userRoleLabel(role)})`);
  for (const field of CENTRAL_FIELD_IDS) if (text.includes(field)) text = text.replaceAll(field, CENTRAL_FIELDS[field].label);
  return text;
}

const KINDS: readonly { value: string; label: string; test: RegExp }[] = [
  { value: "users", label: "Användare och grupper", test: /^member_|invit|^person_|work_group|role_|competence|credential_card|^operator_account/ },
  { value: "billing", label: "Abonnemang och betalning", test: /subscription|credit|stripe|billing|trial|price|pricing|invoice|seat|payment|accounting|quote/ },
  { value: "history", label: "Historik och lagring", test: /retention|history_|erased|export|archive/ },
  { value: "security", label: "Inloggning och säkerhet", test: /two_factor|login|microsoft|password|access_review|support_access/ },
  { value: "keys", label: "Nycklar och kopplingar", test: /key|central_|oauth|integration|connection|machine_source|azure|provider/ },
  { value: "ai", label: "Workflow AI och agenter", test: /^ai_|_ai|agent/ },
  { value: "time", label: "Arbetstid", test: /time|work_schedule|workday|payroll|absence|rhythm/ },
];
const OTHER = { value: "other", label: "Övrigt" };
export const administrationKind = (action: string) => KINDS.find((kind) => kind.test.test(action)) ?? OTHER;
/** The filter's choices: only the kinds the log holds, in the fixed order. */
export function administrationKinds(actions: readonly string[]): ActivityChoice[] {
  const held = new Set(actions.map((action) => administrationKind(action).value));
  return [...KINDS, OTHER].filter((kind) => held.has(kind.value)).map(({ value, label }) => ({ value, label }));
}
/** What the stored text may hold when the shown text holds the word: the word itself, a field's name or a role behind its label. */
export function administrationNeedles(word: string): { contains: string[]; actions: string[] } {
  return {
    contains: [word, ...CENTRAL_FIELD_IDS.filter((field) => hasWord(CENTRAL_FIELDS[field].label, word)), ...ROLES.filter((role) => hasWord(`(${userRoleLabel(role)})`, word)).map((role) => `(${role})`)],
    actions: hasWord(SANDBOX_TEXT, word) ? [SANDBOX_RESET] : [],
  };
}

/** The same page from a list already in memory (the demo). */
export function administrationPageOf(events: readonly { id: string; action: string; detail: string; createdAt: string }[], query: ActivityQuery, page: PageRequest, now = new Date()): ActivityPage {
  const since = activitySince(query.period, now);
  const words = activityWords(query.q);
  const rows = [...events].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .filter((event) => (!query.type || administrationKind(event.action).value === query.type) && (!since || new Date(event.createdAt) >= since))
    .map((event) => ({ id: event.id, title: administrationText(event.action, event.detail), detail: "", person: null, actor: null, client: "", at: event.createdAt }))
    .filter((row) => words.every((word) => hasWord(row.title, word)));
  return { ...pageOf(rows, page), total: rows.length, types: administrationKinds(events.map((event) => event.action)), people: [] };
}
