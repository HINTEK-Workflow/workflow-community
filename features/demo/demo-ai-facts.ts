import { customerTitle } from "@/lib/kfid/customer-name";
import { swedishDayKey, formatSwedish } from "@/lib/swedish-time";
import { nextOccurrence } from "@/lib/workflow/form-schedule";
import { canViewTeam, hasWorkflowPermission } from "@/lib/workflow/permissions";
import { isTaskOpen } from "@/lib/workflow/task-cancel";
import { JOB_STATUS_LABELS } from "@/lib/workflow/job-state";
import type { DemoChatCitation } from "./demo-ai";
import { createDemoDatabase, type DemoUserId } from "./demo-data";
import { demoDormantTaskIds } from "./demo-maintenance";
import { demoQuoteRecords } from "./demo-quotes";
import { QUOTE_STATUS_LABELS } from "@/lib/quotes/model";
import type { VisitorSource } from "@/lib/ai/visitor-chat";
import { DEMO_VIEWS } from "@/lib/demo";
import { SEARCH_COMMANDS } from "@/lib/search/commands";

/**
 * What the demo's AI may know (2026-12-13: "Den kan bara ställa frågor som är i demot"): the invented company as the demo
 * starts, made on the server from the same source as the visitor's demo. Nothing comes from the browser but the question and which of
 * the four invented people asks, so the answer can never be about anything else – and the visitor's own changes are not known here.
 * The demo's pages are in it too, so the answer can say where in the demo a function is tried.
 */
export type DemoFacts = { text: string; links: ReadonlyMap<string, DemoChatCitation> };
export const DEMO_AI_USERS: readonly DemoUserId[] = ["demo-elna", "demo-elis", "demo-elon", "demo-elin"];
const MAX_ROWS = 60;

export function demoAiFacts(userId: DemoUserId, now = new Date()): DemoFacts {
  const db = createDemoDatabase(now);
  const user = db.users.find((item) => item.id === userId)!;
  const admin = user.role === "ADMIN";
  const team = canViewTeam({ admin, workflowPermissions: user.permissions });
  const dormant = demoDormantTaskIds({ db, user, admin, can: () => true, now } as unknown as Parameters<typeof demoDormantTaskIds>[0]);
  const today = swedishDayKey(now);
  const nameOf = (id: string | null | undefined) => db.users.find((item) => item.id === id)?.name ?? "ingen";
  const customerOf = (id: string | null | undefined) => customerTitle(db.customers.find((item) => item.id === id)) || "";
  const projectOf = (id: string | null | undefined) => db.projects.find((item) => item.id === id)?.name ?? "";
  const links = new Map<string, DemoChatCitation>();
  const link = (ref: string, resourceType: string, resourceId: string, title: string, href: string) => { links.set(ref, { resourceType, resourceId, title, description: "", href, citationLabel: title }); return ref; };
  const parts = (items: (string | false | null | undefined)[]) => items.filter(Boolean).join(" · ");

  const tasks = db.tasks.filter((task) => !dormant.has(task.id) && (team || task.assignedToUserId === userId));
  const open = tasks.filter((task) => isTaskOpen(task.status)).sort((left, right) => (left.dueDate || "9999").localeCompare(right.dueDate || "9999"));
  const taskLine = (task: (typeof tasks)[number], index: number) => `[${link(`A${index + 1}`, task.kind, task.id, task.title, `/?view=workflow_task&taskId=${encodeURIComponent(task.id)}&taskType=${task.kind}`)}] ${parts([
    task.kind === "WORK_ORDER" ? "Arbetsorder" : "Uppgift", task.title, JOB_STATUS_LABELS[task.status] ?? task.status, customerOf(task.customerId), projectOf(task.projectId), `ansvarig ${nameOf(task.assignedToUserId)}`,
    task.plannedStartDate && `start ${task.plannedStartDate}`, task.dueDate && `klart senast ${task.dueDate}${task.dueDate < today ? " (förfallen)" : ""}`])}`;
  const orders = open.filter((task) => task.kind === "WORK_ORDER");
  const activities = db.activities.filter((item) => !item.deletedAt && item.status !== "CANCELED" && swedishDayKey(item.endsAt) >= today && (team || item.assignments.some((row) => row.userId === userId)))
    .sort((left, right) => left.startsAt.localeCompare(right.startsAt)).slice(0, 25);
  const rounds = db.schedules.map((item) => ({ item, next: nextOccurrence(item.rule, today) })).sort((left, right) => (left.next ?? "9999").localeCompare(right.next ?? "9999"));
  const quotes = admin ? demoQuoteRecords({ db, user, admin, can: () => true, now } as unknown as Parameters<typeof demoQuoteRecords>[0]) : [];

  // The pages this person has in the demo, by the names and words Sök uses.
  const can = { admin, superadmin: false, local: false, canBuildForms: admin, can: (subject: Parameters<typeof hasWorkflowPermission>[1], action: Parameters<typeof hasWorkflowPermission>[2]) => admin || hasWorkflowPermission(user.permissions, subject, action),
    features: { credits: false, billing: false, ai: false, integrations: false, landingEditor: false, import: true } };
  const pages = SEARCH_COMMANDS.filter((page) => (DEMO_VIEWS as readonly string[]).includes(new URLSearchParams(page.href.slice(2)).get("view") ?? "") && page.shown(can));

  const text = [
    `I dag är det ${formatSwedish(now, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} (${today}).`,
    `Företaget heter ${db.organization.name} och är påhittat. Den som frågar är ${user.name}, ${user.title}.`,
    `\nMEDARBETARE\n${db.users.map((item) => `- ${item.name}, ${item.title}`).join("\n")}`,
    `\nÖPPET ARBETE (${open.length} st, varav ${orders.length} arbetsordrar)\n${open.slice(0, MAX_ROWS).map(taskLine).join("\n")}`,
    `\nKLART ARBETE: ${tasks.length - open.length} st`,
    `\nDRIFTRONDER\n${rounds.map(({ item, next }, index) => `[${link(`R${index + 1}`, "PAGE", `round-${item.id}`, item.title, "/?view=rounds")}] ${parts([item.title, item.active === false ? "pausad" : next ? `nästa gång ${next}` : "ingen kommande", `ansvarig ${item.assignedToName || nameOf(item.assignedToUserId)}`])}`).join("\n")}`,
    `\nPLANERING FRÅN I DAG\n${activities.map((item) => `- ${swedishDayKey(item.startsAt)} ${formatSwedish(item.startsAt, { hour: "2-digit", minute: "2-digit" })}–${formatSwedish(item.endsAt, { hour: "2-digit", minute: "2-digit" })} ${item.title} · ${item.assignments.map((row) => nameOf(row.userId)).join(", ")}`).join("\n")}`,
    `\nPROJEKT\n${db.projects.filter((item) => !item.archivedAt).map((item, index) => `[${link(`P${index + 1}`, "PROJECT", item.id, item.name, `/?view=project&projectId=${encodeURIComponent(item.id)}`)}] ${parts([item.name, customerOf(item.customerId), item.closedAt ? "avslutat" : "pågår", item.dueDate && `klart senast ${item.dueDate}`, `ansvarig ${item.responsibleName || nameOf(item.responsibleUserId)}`])}`).join("\n")}`,
    `\nKUNDER\n${db.customers.map((item, index) => `[${link(`K${index + 1}`, "CUSTOMER", item.id, customerTitle(item), `/?view=customers&customerId=${encodeURIComponent(item.id)}`)}] ${customerTitle(item)}`).join("\n")}`,
    ...(quotes.length ? [`\nOFFERTER\n${quotes.map((item) => `- ${parts([`Offert ${item.number}`, item.title, QUOTE_STATUS_LABELS[item.status], customerOf(item.customerId), item.validUntil && `giltig till ${item.validUntil}`])}`).join("\n")}`] : []),
    `\nSIDOR I DEMOT, där besökaren kan prova\n${pages.map((page, index) => `[${link(`V${index + 1}`, "PAGE", page.id, page.label, page.href)}] ${page.label} (${page.keywords})`).join("\n")}`,
  ].join("\n");
  return { text, links };
}

const DEMO_INSTRUCTIONS = `Du är assistenten i demot av Workflow, ett program för drift, underhåll och service. Du svarar på enkel och kort svenska på frågor om demoföretaget och om vad Workflow kan.
Regler:
- Använd bara uppgifterna under UPPGIFTER. Finns svaret inte där, säg att demot inte har den uppgiften. Hitta aldrig på och lova inget.
- Frågar besökaren hur något görs eller om Workflow har en funktion, säg kort vad den gör och på vilken sida i demot den går att prova.
- Gäller frågan något annat än demoföretaget, dess arbete och Workflow (allmänna frågor, kod, texter, andra företag, råd om el eller säkerhet), sätt onTopic till false och lämna answer tomt.
- Skriv högst fem meningar eller en punktlista med högst sex rader. Skriv datum som "14 dec.". Säg demot, aldrig demon.
- refs: koderna (till exempel A1, R2 eller V3) för högst fyra saker eller sidor som svaret gäller.`;

/** The demo's part of the visitors' assistant (lib/api-handlers/visitor-chat.ts); `functions`: the published functions in short. */
export function demoVisitorSource(userId: DemoUserId, functions: string, now = new Date()): VisitorSource<DemoChatCitation> {
  const facts = demoAiFacts(userId, now);
  return { instructions: DEMO_INSTRUCTIONS, text: functions ? `${facts.text}\n\nVAD WORKFLOW KAN\n${functions}` : facts.text, links: facts.links, grounded: false, draft: false };
}
