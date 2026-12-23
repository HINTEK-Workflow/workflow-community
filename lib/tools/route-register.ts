/**
 * Registret över API-grupperna (#62, 2026-12-09): every group under app/api and what Workflow AI, MCP, API keys and agents
 * may do there. tests/route-register.test.ts fails for a group that is missing here, so a new part of Workflow is never reachable
 * – or forgotten – without a decision. The blocked parts themselves are in ./blocked.ts; a group marked `never` must be blocked
 * there in full, and no tool may call one.
 *
 * - `tools`: the shared catalog (lib/tools/catalog.ts) has tools for the group, wholly or partly.
 * - `missing`: relevant, but no tool yet (reading is free; a change or a delete will go through Godkänn).
 * - `never`: the spärrlista – never through AI, MCP, a key or an agent.
 * - `none`: not for tools (sign-in, webhooks, public pages, the channels themselves, the installation's own pages).
 */
export type RouteGroupStatus = "tools" | "missing" | "never" | "none";

export const ROUTE_GROUPS: Readonly<Record<string, RouteGroupStatus>> = {
  absence: "missing",
  administration: "missing", // roles and permissions are blocked; users and invitations go through Godkänn
  agents: "missing",
  ai: "none", // the chat's own routes; ai/policy, ai/company-key, ai/runs (the person's own runs) and ai/run-permissions are blocked
  analytics: "none",
  auth: "none",
  billing: "missing",
  boards: "tools", // list_boards reads; changing and publishing boards, screens and links are not tools
  "calculator-values": "missing",
  calculators: "none", // which calculators are shown (2026-12-18): a public on/off, the switch itself is the superadmin's
  calendar: "none",
  "calendar-link": "never",
  catalogue: "tools",
  "catalogue-lists": "missing",
  "cloud-workspace": "never",
  comments: "missing",
  "company-gaps": "missing",
  "company-goals": "missing",
  "company-lookup": "missing",
  "company-values": "missing",
  "csp-report": "none",
  "customer-card": "tools",
  "customer-invoice-link": "none",
  connectors: "never", // Integrationsmotorn (#77): switching a connection on and its keys. HINTEGO ai's drafts and the register's tools do not call this route: they have a narrow way of their own (lib/tools/registry-connectors.ts)
  contact: "none", // the public site's form Kontakta oss: one mail to Workflow and a row in Kontakter (the superadmin's)
  "customer-invoices": "missing",
  "customer-quote": "none",
  documents: "tools",
  erasure: "never",
  files: "missing",
  "form-limits": "missing",
  "form-schedules": "tools",
  forms: "tools",
  health: "none",
  "history-retention": "never",
  import: "missing",
  ingest: "none",
  "instance-icon": "none",
  "integration-keys": "never",
  invitations: "none", // accepting an invitation with its token; creating one is in administration
  "invoice-bases": "tools",
  legal: "none",
  linkedin: "never", // the connection; posts are made through Inlägg
  "local-workspace-bindings": "never",
  "machine-sources": "never",
  "mailing-images": "none",
  maintenance: "tools",
  map: "none",
  mcp: "none",
  meta: "tools", // the connection itself is blocked
  "my-day": "tools",
  news: "tools", // list_news reads; writing news is the admin's own in Workflow
  newsletter: "none",
  "notice-settings": "missing",
  oauth: "never",
  "operator-accounts": "never",
  overview: "tools",
  "overview-kpis": "missing",
  "overview-work": "missing",
  passkeys: "never",
  payroll: "missing",
  places: "tools",
  "planned-activities": "tools",
  "planning-capacity": "tools",
  pricing: "none",
  "product-image": "none",
  profile: "never",
  "project-portfolio": "tools",
  "project-schedule": "missing",
  "project-statistics": "tools",
  projects: "tools",
  purchases: "tools", // list_purchases reads; Underhåll's order_store_item makes a draft through the maintenance route
  qa: "none",
  quotes: "tools",
  "record-changes": "tools", // reading a record's history is free (2026-12-09)
  records: "missing", // purge is blocked
  register: "none",
  report: "missing",
  "report-archive": "missing",
  "risk-questions": "missing",
  "round-follow-ups": "tools",
  rounds: "none",
  schedule: "missing",
  search: "missing",
  security: "never",
  "self-inspection": "tools",
  sms: "none",
  "staff-register": "missing", // reading; checking in and out is blocked
  stripe: "none",
  superadmin: "never",
  "task-notifications": "tools",
  "task-statistics": "tools", // count_work_period (#62 etapp 4)
  "time-periods": "missing",
  v1: "none",
  "view-as": "never",
  "visitor-chat": "none", // the few questions from visitors in the demo, on Kontakt and on Vanliga frågor
  website: "missing",
  "work-groups": "missing",
  "work-items": "tools",
  "work-orders": "missing",
  "workflow-search": "tools",
  "workflow-task-files": "missing",
  "workflow-tasks": "tools",
  "workflow-time": "tools",
  workspace: "tools", // customer_purge is blocked
  youtube: "missing", // the connection is blocked; videos are not yet a tool
};
