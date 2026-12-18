// The person's Tillåt alltid, Fråga, Blockera in the database (steg 3, 2026-12-13): one row per person in AgentSetting, with
// { kinds, tools }. Read anew every time it decides something; written only by the person's own route
// (lib/api-handlers/ai-run-permissions.ts) – never by a key, an app, an agent or the AI's tools.
import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { aiMay, getAiSharingPolicy, mayRunInBackground } from "@/lib/ai/sharing-policy";
import { readRunPermissions, RUN_CHOICE_LABEL, runPermissionRows, type RunPermissions } from "./permissions";

/** The row's key in AgentSetting (the built-in agents have their own ids there). */
export const RUN_PERMISSIONS_ID = "run-permissions";

type Person = { organizationId: string; userId: string };
const where = (person: Person) => ({ organizationId_userId_agentId: { organizationId: person.organizationId, userId: person.userId, agentId: RUN_PERMISSIONS_ID } });

/** The person's setting as it applies now (lib/agent-runs/permissions.ts: nothing outside the list reads as Tillåt alltid). */
export async function readPersonRunPermissions(person: Person): Promise<RunPermissions> {
  // A person's own row only: the company's rows have the user "" and are never this one.
  if (!person.userId) return readRunPermissions(null);
  const row = await prisma.agentSetting.findUnique({ where: where(person), select: { data: true } });
  return readRunPermissions(row?.data);
}

export async function savePersonRunPermissions(person: Person, permissions: RunPermissions) {
  const data = readRunPermissions(permissions) as unknown as Prisma.InputJsonValue;
  await prisma.agentSetting.upsert({ where: where(person), create: { organizationId: person.organizationId, userId: person.userId, agentId: RUN_PERMISSIONS_ID, data, updatedById: person.userId }, update: { data, updatedById: person.userId } });
}

/** What the setting's view shows: the rows, the person's choices and what the company allows. */
export async function runPermissionsView(person: Person) {
  const [permissions, policy] = await Promise.all([readPersonRunPermissions(person), getAiSharingPolicy(person.organizationId)]);
  return {
    permissions, rows: runPermissionRows(),
    /** The three choices in Workflow's words, so the view holds no list of its own. */
    labels: RUN_CHOICE_LABEL,
    /** The company's ceiling: off, Tillåt alltid carries nothing out for anyone. */
    companyAllows: aiMay(policy, "allowAlways"),
    /** Tillåt alltid is used by work in the background; without it every change waits for Godkänn. */
    background: mayRunInBackground(policy),
  };
}
