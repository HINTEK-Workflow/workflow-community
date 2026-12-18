import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/errors";
import { currentPrincipal } from "@/lib/integrations/principal";
import { createPost, getPost, setPostBackground, updatePost } from "@/lib/meta/server";
import { scheduleForApproval } from "@/lib/schedule/server";
import { acceptedAssignmentDraft, ASSIGNMENT_DRAFT_INSTRUCTIONS, assignmentDraftInput, assignmentDraftSchema, assignmentHashtags, briefText, filmLink, type AssignmentDraft, type AssignmentInstruction, type FilmRef } from "./model";
import { AUTOPUBLISH_SCOPE, assignmentTime, autoPublishDecision, keyIsOn, keyRuleFor, keyRuleProblem, type KeyAutoPublishInput } from "./auto-publish";
import { assignmentStore, autoPublishRule } from "./store";
import { AI_NAME } from "@/lib/ai/assistant-name";

/**
 * Innehållsuppdrag (2026-11-25) on the server: create_content_brief makes ONE draft under Inlägg for the instruction and
 * lets Workflow AI write its text the way the content series' AI drafts did (rules in lib/schedule/ai-draft.ts): the
 * built-in agent Utkast till inläggsserier must be on, and runStructuredAgent checks the server's provider, the company's AI switch,
 * EU, the rate and the credits. Without AI, or when the text breaks the rules, the draft is the instruction itself, clearly marked.
 * A film from the film page gives the post the film's picture and a link to the film's own page (?via=kanal).
 * The draft then goes into Schemalagt at the recommended time WAITING FOR APPROVAL (lib/schedule/server.ts, scheduleForApproval) –
 * the built-in scheduler publishes it after the admin's Godkänn. Only the company's own rule (AutoPublishSetting, off by default)
 * can approve it automatically, and that is logged with the key. The same externalRef gives the same draft.
 */
type Actor = { userId: string; organizationId: string };
export const ASSIGNMENT_SOURCE = "api";

async function audit(actor: Actor, action: string, detail: string) {
  await prisma.administrationEvent.create({ data: { actorId: actor.userId, organizationId: actor.organizationId, action, detail: detail.slice(0, 500) } });
}

async function existing(organizationId: string, externalRef: string) {
  const found = await prisma.socialPost.findFirst({ where: { organizationId, source: ASSIGNMENT_SOURCE, sourceRef: externalRef }, select: { id: true } });
  return found ? getPost(organizationId, found.id) : null;
}

/** The films of the film page (empty without the landing page). */
export async function filmList(): Promise<FilmRef[]> {
  const { serverExtensions } = await import("@/lib/extensions/server");
  return (await serverExtensions.landingFilmList?.()) ?? [];
}

/** Workflow AI's text for the instruction, or the reason it was not written. */
async function aiText(actor: Actor, postId: string, instruction: AssignmentInstruction, film: FilmRef | null): Promise<{ draft: AssignmentDraft | null; reason: string | null }> {
  const { assertSystemAgentOn, withExtraInstruction } = await import("@/lib/agents/system-agents-server");
  let extra = "";
  try {
    extra = await assertSystemAgentOn(actor.organizationId, "post-series");
  } catch (error) {
    return { draft: null, reason: error instanceof Error ? error.message : "Agenten är avstängd." };
  }
  const { runStructuredAgent } = await import("@/lib/ai/agent-run");
  const outcome = await runStructuredAgent<AssignmentDraft>({
    organizationId: actor.organizationId, actorId: actor.userId, agentId: "workflow-writer", taskKind: "WRITING", surface: "content-assignment",
    subject: { type: "SOCIAL_POST", id: postId }, requestKey: `assignment-draft:${postId}:${randomUUID()}`,
    instructions: withExtraInstruction(ASSIGNMENT_DRAFT_INSTRUCTIONS, extra), input: assignmentDraftInput(instruction, film), schema: assignmentDraftSchema, schemaName: "hintek_assignment_post",
    // As the content series did: the model gets the instruction only, no company data from Workflow.
    // Room for the model's reasoning as well as the post (reasoning counts as output, 2026-12-08).
    shared: () => true, maxOutputTokens: 2_000,
  }).catch(() => ({ used: false as const, reason: `${AI_NAME} kunde inte skriva utkastet.` }));
  return outcome.used ? { draft: outcome.output, reason: null } : { draft: null, reason: outcome.reason };
}

/** Automatic approvals of the channel by the key during the last day and the last week (the caps are the key's own, 2026-12-01). */
async function autoCounts(organizationId: string, platform: string, keyId: string | null) {
  const store = assignmentStore();
  const now = new Date();
  const day = new Date(now); day.setUTCHours(now.getUTCHours() - 24);
  const week = new Date(now); week.setUTCDate(now.getUTCDate() - 7);
  const [dayCount, weekCount] = await Promise.all([
    store.count({ where: { organizationId, platform, autoApprovedAt: { gte: day }, ...(keyId ? { autoApprovedKeyId: keyId } : {}) } }),
    store.count({ where: { organizationId, platform, autoApprovedAt: { gte: week }, ...(keyId ? { autoApprovedKeyId: keyId } : {}) } }),
  ]);
  return { day: dayCount, week: weekCount };
}

export async function createContentAssignment(actor: Actor, instruction: AssignmentInstruction, externalRef: string | undefined, options: { autoPublish?: boolean } = {}) {
  if (externalRef) {
    const found = await existing(actor.organizationId, externalRef);
    if (found) return { existing: true, post: found };
  }
  const store = assignmentStore();
  let film: FilmRef | null = null;
  if (instruction.filmSlug) {
    film = (await filmList()).find((entry) => entry.slug === instruction.filmSlug) ?? null;
    if (!film) throw new ApiError(400, "Filmen finns inte på filmsidan. Hämta filmerna med list_films.");
  }
  const channels = { toFacebook: instruction.platform === "facebook", toInstagram: instruction.platform === "instagram", toLinkedIn: instruction.platform === "linkedin" };
  // Instagram shows no links in the text; the film's page then goes in the Instagram line for the admin to place (e.g. in the bio).
  const link = instruction.platform === "instagram" ? null : film ? filmLink(film, instruction.platform) : instruction.link ?? null;
  let post;
  try {
    post = await createPost(actor, { ...briefText(instruction), hashtags: assignmentHashtags(instruction), link, ...channels, campaignLinks: true, aiGenerated: false }, externalRef ? { source: ASSIGNMENT_SOURCE, sourceRef: externalRef } : undefined);
  } catch (error) {
    if (externalRef && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const found = await existing(actor.organizationId, externalRef);
      if (found) return { existing: true, post: found };
    }
    throw error;
  }
  await store.create({ data: { postId: post.id, organizationId: actor.organizationId, instruction: instruction as object, textSource: "brief", reason: null, platform: instruction.platform, createdById: actor.userId } });
  const where = { postId_organizationId: { postId: post.id, organizationId: actor.organizationId } };
  const reasons: string[] = [];

  const { draft, reason } = await aiText(actor, post.id, instruction, film);
  const accepted = acceptedAssignmentDraft(draft, instruction, film);
  if (reason) reasons.push(reason);
  else if (accepted.problems.length) reasons.push(`AI-texten hade ${accepted.problems.join(", ")}. Uppdraget visas som utkast i stället.`);
  if (accepted.source === "ai") await updatePost(actor, post.id, { ...accepted.text, aiGenerated: true });
  if (film?.poster) await setPostBackground(actor, post.id, { url: film.poster }).catch(() => reasons.push("Filmens bild kunde inte hämtas; välj en bild själv."));

  // Schemalagt at the recommended time, waiting for Godkänn – or approved by the company's own rule.
  const time = assignmentTime(instruction.publishAt);
  let scheduled: Awaited<ReturnType<typeof scheduleForApproval>> | null = null;
  let auto: { key: string; keyId: string | null } | null = null;
  if ("reason" in time) reasons.push(time.reason);
  else {
    const principal = currentPrincipal();
    const decision = autoPublishDecision({
      rule: await autoPublishRule(actor.organizationId), requested: options.autoPublish === true, platform: instruction.platform,
      principal: principal ? { kind: principal.kind, keyId: principal.keyId, scopes: principal.scopes } : null,
      counts: options.autoPublish ? await autoCounts(actor.organizationId, instruction.platform, principal?.keyId ?? null) : { day: 0, week: 0 },
    });
    if (decision.auto) auto = { key: principal?.keyName ?? "API-nyckel", keyId: principal?.keyId ?? null };
    else if (options.autoPublish) reasons.push(decision.reason);
    scheduled = await scheduleForApproval(actor, post.id, time.at, auto ? { keyName: auto.key } : null);
    if ("reason" in scheduled) { reasons.push(scheduled.reason); auto = null; }
  }
  await store.update({ where, data: {
    textSource: accepted.source, reason: reasons.join(" ") || null,
    scheduledId: scheduled && "id" in scheduled ? scheduled.id : null,
    ...(auto ? { autoApprovedAt: new Date(), autoApprovedKey: auto.key.slice(0, 120), autoApprovedKeyId: auto.keyId } : {}),
  } });
  await audit(actor, "content_assignment", `Ett innehållsuppdrag via API blev ett utkast till inlägg (id ${post.id}); ${accepted.source === "ai" ? `${AI_NAME} skrev texten` : "uppdraget visas som utkast"}${scheduled && "id" in scheduled ? (scheduled.status === "scheduled" ? ", godkänt automatiskt" : ", väntar på godkännande i Schemalagt") : ""}.`);
  return { existing: false, post: await getPost(actor.organizationId, post.id) };
}

// ---------- per key (Kopplingar → API och MCP, 2026-12-01) ----------

/** The company's API keys with their own setting: on or off, channels and caps (an MCP key's assignments always wait for Godkänn). */
export async function getAutoPublish(organizationId: string) {
  const rule = await autoPublishRule(organizationId);
  const keys = await prisma.integrationKey.findMany({ where: { organizationId, kind: "API", revokedAt: null }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, name: true, scopes: true } });
  return { keys: keys.map((key) => ({ id: key.id, name: key.name, on: keyIsOn(rule, key.id) && key.scopes.includes(AUTOPUBLISH_SCOPE), ...keyRuleFor(rule, key.id) })) };
}
export type KeyAutoPublishView = Awaited<ReturnType<typeof getAutoPublish>>["keys"][number];

/**
 * Får publicera inlägg utan godkännande, on one key: on gives the key the scope posts:autopublish and names it in the company's rule with
 * its own channels and caps; off takes both away at once. Only a person in the app (the API refuses a key or an agent), a fresh sign-in
 * to turn it on (the API), and every change logged.
 */
export async function saveKeyAutoPublish(actor: Actor, input: KeyAutoPublishInput) {
  const problem = keyRuleProblem(input);
  if (problem) throw new ApiError(400, problem);
  const key = await prisma.integrationKey.findFirst({ where: { id: input.keyId, organizationId: actor.organizationId, kind: "API", revokedAt: null }, select: { id: true, name: true, scopes: true } });
  if (!key) throw new ApiError(404, "Nyckeln finns inte.");
  const rule = await autoPublishRule(actor.organizationId);
  const keyIds = input.on ? [...new Set([...rule.keyIds, key.id])] : rule.keyIds.filter((id) => id !== key.id);
  const keyRules = { ...(rule.keyRules ?? {}), [key.id]: { channels: [...new Set(input.channels)], caps: input.caps } };
  const data = { enabled: keyIds.length > 0, channels: rule.channels, keyIds, caps: rule.caps as Prisma.InputJsonValue, keyRules: keyRules as Prisma.InputJsonValue, stoppedAt: input.on ? null : rule.stoppedAt ? new Date(rule.stoppedAt) : null, updatedById: actor.userId };
  const scopes = input.on ? [...new Set([...key.scopes, AUTOPUBLISH_SCOPE])] : key.scopes.filter((scope) => scope !== AUTOPUBLISH_SCOPE);
  await prisma.$transaction(async (tx) => {
    await tx.autoPublishSetting.upsert({ where: { organizationId: actor.organizationId }, create: { organizationId: actor.organizationId, ...data }, update: data });
    await tx.integrationKey.updateMany({ where: { id: key.id, organizationId: actor.organizationId }, data: { scopes } });
  });
  await audit(actor, "autopublish_setting", input.on
    ? `Nyckeln ${key.name.slice(0, 80)} får publicera inlägg utan godkännande: ${input.channels.join(", ")} (tak ${input.channels.map((channel) => `${channel} ${input.caps[channel]?.day ?? 0}/dag ${input.caps[channel]?.week ?? 0}/vecka`).join(", ")}).`
    : `Nyckeln ${key.name.slice(0, 80)} får inte längre publicera inlägg utan godkännande.`);
  return getAutoPublish(actor.organizationId);
}
