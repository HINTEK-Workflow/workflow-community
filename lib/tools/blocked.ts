import { AI_NAME } from "@/lib/ai/assistant-name";
/**
 * Spärrlistan (#62, 2026-12-09): what Workflow AI, MCP, API keys and agents never do – not even for an administrator, and not
 * after Godkänn. It is checked in one place, `callRoute` (lib/tools/call-route.ts), which every tool passes on its way to a route,
 * so a tool added later cannot reach a blocked route by mistake; the routes' own checks stay as an extra guard. Pure, so the
 * server, the tests and the route register (./route-register.ts) read the same list.
 *
 * The narrow list (2026-12-09): roles and permissions, keys and connections, backup, the audit logs, the security settings. Also blocked
 * after the answers the same day: permanent delete (purge, erasure) and checking in or out in the personalliggare (the person's own
 * act). Users, invitations and the subscription go through Godkänn; reading a record's Ändringshistorik is free.
 */
export const BLOCK_AREAS = {
  permissions: "roller och behörigheter",
  keys: "nycklar och kopplingar",
  backup: "säkerhetskopior och export av hela företaget",
  audit: "loggarna",
  security: "säkerhetsinställningarna",
  purge: "permanent radering",
  staff: "in- och utcheckning i personalliggaren",
  platform: "installationens administration",
} as const;
export type BlockArea = keyof typeof BLOCK_AREAS;

type Body = Record<string, unknown> | null;
type Rule = {
  /** The route's path. `exact`: only that path; otherwise also every path under it. */
  path: string;
  exact?: boolean;
  /** Only these methods (default: all). */
  methods?: readonly string[];
  /** Only when the body asks for this (default: always). */
  when?: (body: Body) => boolean;
  area: BlockArea;
};

const changes = ["POST", "PATCH", "PUT", "DELETE"] as const;
const action = (...names: string[]) => (body: Body) => typeof body?.action === "string" && names.includes(body.action);

export const BLOCKED_ROUTES: readonly Rule[] = [
  // Roles and permissions: a member's role or rights, also when inviting. Users and invitations themselves go through Godkänn.
  { path: "/api/administration", exact: true, methods: changes, area: "permissions", when: (body) => Boolean(body && ("role" in body || "workflowPermissions" in body)) },
  { path: "/api/operator-accounts", area: "permissions" },
  // Keys and connections.
  { path: "/api/integration-keys", area: "keys" },
  { path: "/api/ai/company-key", area: "keys" },
  { path: "/api/oauth", area: "keys" },
  { path: "/api/machine-sources", area: "keys" },
  // Integrationsmotorn (#77, 2026-12-19): a company's connections from the library and their keys.
  { path: "/api/connectors", area: "keys" },
  { path: "/api/calendar-link", area: "keys" },
  { path: "/api/passkeys", area: "keys" },
  { path: "/api/local-workspace-bindings", area: "keys" },
  { path: "/api/meta", exact: true, methods: changes, area: "keys" },
  { path: "/api/linkedin", exact: true, area: "keys" },
  { path: "/api/linkedin/callback", area: "keys" },
  { path: "/api/youtube", exact: true, area: "keys" },
  { path: "/api/youtube/callback", area: "keys" },
  // Backup: the whole company's export and import.
  { path: "/api/cloud-workspace", area: "backup" },
  // The audit logs: how long they are kept and the cleaning (reading a record's own history is free).
  { path: "/api/history-retention", area: "audit" },
  // Security settings, the AI's own rules and the superadmin's preview.
  { path: "/api/security", area: "security" },
  { path: "/api/profile", area: "security" },
  { path: "/api/ai/policy", methods: changes, area: "security" },
  { path: "/api/view-as", area: "security" },
  // The person's own runs in the chat (2026-12-13): read, stopped, answered and continued only by the person in Workflow.
  { path: "/api/ai/runs", area: "security" },
  // Tillåt alltid, Fråga, Blockera (2026-12-13): what the AI may do without asking is chosen only by the person in Workflow.
  { path: "/api/ai/run-permissions", area: "security" },
  // Permanent delete.
  { path: "/api/erasure", area: "purge" },
  { path: "/api/records", exact: true, methods: changes, area: "purge", when: action("purge") },
  { path: "/api/workspace", exact: true, methods: changes, area: "purge", when: action("customer_purge") },
  // The personalliggare: checking in and out is the person's own act on site.
  { path: "/api/staff-register", exact: true, methods: changes, area: "staff" },
  // The installation's own administration.
  { path: "/api/superadmin", area: "platform" },
];

/** The path of a route address, without the host and query, without a trailing slash. */
function routePath(address: string) {
  const path = address.startsWith("/") ? address.split("?")[0] : new URL(address).pathname;
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

const matches = (rule: Rule, path: string) => (rule.exact ? path === rule.path : path === rule.path || path.startsWith(`${rule.path}/`));

/** The block that stops this call, or null when it may go on to the route (which checks the person's own rights). */
export function blockedCall(method: string, address: string, body: unknown): { area: BlockArea; message: string } | null {
  const path = routePath(address);
  const data = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  const rule = BLOCKED_ROUTES.find((item) => matches(item, path) && (!item.methods || item.methods.includes(method.toUpperCase())) && (!item.when || item.when(data)));
  return rule ? { area: rule.area, message: blockedText(rule.area) } : null;
}

/** The refusal in plain Swedish. */
export const blockedText = (area: BlockArea) =>
  `Det här kan inte göras via ${AI_NAME}, MCP eller en API-nyckel (${BLOCK_AREAS[area]}). En behörig person gör det själv i Workflow.`;
