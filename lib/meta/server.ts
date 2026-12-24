import { createHash, randomBytes } from "node:crypto";
import { newsletterMailSchema, type NewsletterMail } from "@/lib/mail/post-newsletter-mail";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { publicInstance } from "@/lib/instance";
import { openCompanyKey, sealCompanyKey } from "@/lib/integrations/company-keys";
import { META_KEY_IDS } from "@/lib/integrations/company-key-ids";
import { ApiError } from "@/lib/kfid/errors";
import { read } from "@/lib/kfid/storage";
import { assignmentsFor } from "@/lib/content-assignments/store";
import type { PageRequest } from "@/lib/paged-list";
import type { AssignmentView } from "@/lib/content-assignments/model";
import { workflowReportFont } from "@/lib/workflow/report-server";
import {
  debugToken, deleteObject, exchangeUserToken, facebookMultiPhotoPost, facebookPageVideo, facebookPhoto, facebookPhotoStory, facebookReelFinish, facebookReelStart, facebookReelUpload, facebookVideoState,
  fetchTransport, GRAPH_VERSION, graphIsLocal, isGraphId, listPages, MetaError, missingScopes,
  type GraphTransport,
} from "./graph";
import { dropVideoAddress, issueVideoAddress, postVideoMaxBytes, storedVideoMeta } from "./post-video";
import { facebookAsReel, videoFileProblem, videoMetaOf, type VideoMeta } from "./video";
import { copyStoredVideo, readVideoPiece, removeStored, storeVideoChunk, videoUploadReceived, VideoStoreError } from "@/lib/youtube/storage";
import sharp from "sharp";
import { publicSite } from "@/lib/public-site";
import { brandColour, IMAGE_HEIGHT, IMAGE_WIDTH, renderPostImage, type PostBrand, type PostFormat, type PostImageInput } from "./image";
import { createImageCache, imageCacheKey } from "./image-cache";
import { facebookLoginInstagram, waitForContainer, type InstagramPublisher } from "./instagram";
import { statusFromToken } from "./token-status";
import { cancelSummary, cancelWaiting, finishProgress, initialProgress, progressOf, setStep, type PublishProgress, type StepKey, type StepStatus } from "./progress";
import {
  BODY_MAX, CAPTION_STORE_MAX, draftFromWebsitePage, EXTRA_IMAGES_MAX, facebookCaption, HEADING_MAX, INSTAGRAM_TEXT_MAX, instagramCaption, isLogoPlate, isLogoSize, isLogoVariant, isTemplate, LINK_MAX, linkedInCommentary,
  normalizeHashtags, postProblem, safeLink, type PostText, withVersion,
} from "./text";

/**
 * Facebook och Instagram (2026-11-10) on the server: a company's own Meta app, the page and Instagram account it posts to, and
 * the company's posts (Inlägg). Everything is the company's own: every function takes the company the API checked, and every
 * row read or written is that company's.
 *
 * - The app secret and the tokens are sealed with the company's own data key (lib/integrations/company-keys.ts) and never
 *   returned; the view says only whether they are stored.
 * - Nothing is ever posted automatically. Publicera and Testpublicering are an admin's press, and both are refused until the
 *   company's admin has switched publishing on (publishingApproved, off by default).
 * - A token is never assumed to keep working: Meta's answer about it (debug_token) is read when the card is opened (at most
 *   every six hours) and on Kontrollera, and a token error while posting marks the connection invalid with a plain message.
 * - Instagram fetches the picture itself, from a short-lived address of its own per post (one hour, only the picture, no
 *   session); a server that cannot be reached from the internet says so and lets Facebook be tested alone.
 * - The audit is the company's own and names what was done – never a text of the post, never a key.
 */
export type Actor = { userId: string; organizationId: string };
const KEY = META_KEY_IDS;
const CHECK_EVERY_MS = 6 * 60 * 60_000;
const IMAGE_KEY_MS = 60 * 60_000;

// The tests (and nothing else) give their own transport and a quicker wait for Instagram.
let transportOverride: GraphTransport | null = null;
export const metaTiming = { attempts: 15, delayMs: 2000 };
export function setMetaTransportForTests(transport: GraphTransport | null) { transportOverride = transport; }
const transport = () => transportOverride ?? fetchTransport;
const instagram = (): InstagramPublisher => facebookLoginInstagram(transport());

const row = (organizationId: string) => prisma.metaConnection.findUnique({ where: { organizationId } });
type Row = NonNullable<Awaited<ReturnType<typeof row>>>;

async function openKey(organizationId: string, keyId: string, stored: string | null) {
  if (!stored) return null;
  try { return await openCompanyKey(organizationId, keyId, stored); } catch { return null; }
}

async function audit(actor: Actor, action: string, detail: string) {
  await prisma.administrationEvent.create({ data: { actorId: actor.userId, organizationId: actor.organizationId, action, detail: detail.slice(0, 500) } });
}

/** Schemalägg (2026-11-11): a changed post waits for a new approval, a removed one's schedule is cancelled (lib/schedule/server.ts). */
const scheduleChanged = (organizationId: string, postId: string, removed = false) =>
  // Never stops the change itself: the job compares the approved content again before it publishes.
  import("@/lib/schedule/server").then((schedule) => schedule.postChanged(organizationId, postId, removed)).catch(() => undefined);

/** Meta's failures as the API's: a short Swedish text and a status the page understands (never 401, which signs out). */
function asApiError(error: unknown): unknown {
  if (error instanceof MetaError) return new ApiError(error.status === 401 ? 409 : error.status, error.message);
  return error;
}
const meta = async <T>(work: () => Promise<T>) => { try { return await work(); } catch (error) { throw asApiError(error); } };

// ---------- the connection ----------

export type MetaPageChoice = { id: string; name: string; instagram: { id: string; username: string | null } | null };
export type MetaStatus = "missing" | "unchecked" | "choose" | "ok" | "action" | "invalid";
export type MetaView = {
  appId: string | null; appSecretStored: boolean; userTokenStored: boolean; keysUnreadable: boolean;
  page: { id: string; name: string } | null; instagram: { id: string; username: string | null } | null; pages: MetaPageChoice[];
  status: MetaStatus; statusMessage: string | null; missingScopes: string[]; scopes: string[];
  userTokenExpiresAt: string | null; dataAccessExpiresAt: string | null; checkedAt: string | null;
  publishingApproved: boolean; publishingApprovedAt: string | null;
  /** Whether Instagram can fetch the pictures from this server (a public https address, or the local stand-in). */
  instagramReachable: boolean;
  graphVersion: string;
  /** The public page about deleting data, for the app's Data Deletion Instructions URL at Meta; null without the landing pages (Community). */
  dataDeletionUrl: string | null;
};

/** Radering av data (2026-12-02): the landing editor's page radera-data (ee/landing/landing-content.ts), editable like the others. */
export const DATA_DELETION_PATH = "/funktioner/radera-data";
export function dataDeletionUrl(instance = publicInstance(), appUrl = env.APP_URL): string | null {
  if (!instance.features.landingEditor) return null;
  try { return `${instance.publicSiteUrl || new URL(appUrl).origin}${DATA_DELETION_PATH}`; } catch { return null; }
}

const choicesOf = (value: Prisma.JsonValue | null | undefined): MetaPageChoice[] => (Array.isArray(value) ? value : []).flatMap((item) => {
  const entry = item as { id?: unknown; name?: unknown; instagram?: { id?: unknown; username?: unknown } | null };
  if (typeof entry?.id !== "string") return [];
  return [{ id: entry.id, name: typeof entry.name === "string" ? entry.name : entry.id, instagram: entry.instagram && typeof entry.instagram.id === "string" ? { id: entry.instagram.id, username: typeof entry.instagram.username === "string" ? entry.instagram.username : null } : null }];
});

/** Whether Instagram can reach this server's picture addresses. */
export function instagramReachable(appUrl = env.APP_URL) {
  if (graphIsLocal()) return true;
  try {
    const url = new URL(appUrl);
    return url.protocol === "https:" && !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$)/.test(url.hostname) && url.hostname.includes(".");
  } catch { return false; }
}

export async function metaView(organizationId: string): Promise<MetaView> {
  const found = await row(organizationId);
  const [secret, user, page] = found ? await Promise.all([openKey(organizationId, KEY.secret, found.appSecretCipher), openKey(organizationId, KEY.user, found.userTokenCipher), openKey(organizationId, KEY.page, found.pageTokenCipher)]) : [null, null, null];
  const unreadable = Boolean(found && ((found.appSecretCipher && !secret) || (found.userTokenCipher && !user) || (found.pageTokenCipher && !page)));
  const status: MetaStatus = !found || !found.appId || !found.appSecretCipher || !found.userTokenCipher ? "missing" : unreadable ? "invalid" : (found.status as MetaStatus);
  return {
    appId: found?.appId ?? null, appSecretStored: Boolean(found?.appSecretCipher), userTokenStored: Boolean(found?.userTokenCipher), keysUnreadable: unreadable,
    page: found?.pageId ? { id: found.pageId, name: found.pageName ?? found.pageId } : null,
    instagram: found?.instagramId ? { id: found.instagramId, username: found.instagramUsername } : null,
    pages: choicesOf(found?.pages),
    status, statusMessage: unreadable ? "Nycklarna kan inte läsas längre. Klistra in appens hemlighet och en ny token igen." : found?.statusMessage ?? null,
    missingScopes: found ? missingScopes(found.scopes) : [], scopes: found?.scopes ?? [],
    userTokenExpiresAt: found?.userTokenExpiresAt?.toISOString() ?? null, dataAccessExpiresAt: found?.dataAccessExpiresAt?.toISOString() ?? null, checkedAt: found?.checkedAt?.toISOString() ?? null,
    publishingApproved: Boolean(found?.publishingApproved), publishingApprovedAt: found?.publishingApprovedAt?.toISOString() ?? null,
    instagramReachable: instagramReachable(), graphVersion: GRAPH_VERSION, dataDeletionUrl: dataDeletionUrl(),
  };
}

/** The status from Meta's answer about the token (lib/meta/token-status.ts): the page token's own dates once a page is chosen. */
export { statusFromToken };

const APP_ID = /^\d{5,20}$/;
const APP_SECRET = /^[A-Za-z0-9]{16,64}$/;
const TOKEN = /^[A-Za-z0-9_\-|.]{20,1000}$/;

async function app(organizationId: string, found: Row | null, given?: { appId?: string; appSecret?: string }) {
  const appId = given?.appId ?? found?.appId ?? null;
  const appSecret = given?.appSecret ?? await openKey(organizationId, KEY.secret, found?.appSecretCipher ?? null);
  if (!appId || !appSecret) throw new ApiError(400, "Fyll i appens id och appens hemlighet först.");
  return { appId, appSecret };
}

const pageChoice = (page: { id: string; name: string; instagram: MetaPageChoice["instagram"] }): MetaPageChoice => ({ id: page.id, name: page.name, instagram: page.instagram });

/**
 * Saves the app's id and secret and – with a user token from Graph API Explorer – connects: the token is exchanged for a long-lived
 * one, Meta says what it may do, and the pages it reaches are read. One page is chosen at once; several are offered.
 * `appSecret: null` removes the secret (and with it the connection's use).
 */
export async function saveMetaConnection(actor: Actor, input: { appId?: string; appSecret?: string | null; userToken?: string }) {
  const { organizationId } = actor;
  const found = await row(organizationId);
  const appId = input.appId?.trim();
  if (appId !== undefined && appId && !APP_ID.test(appId)) throw new ApiError(400, "Appens id är bara siffror. Kopiera det från appens sida hos Meta.");
  const appSecret = typeof input.appSecret === "string" ? input.appSecret.trim() : input.appSecret;
  if (appSecret && !APP_SECRET.test(appSecret)) throw new ApiError(400, "Appens hemlighet ser inte rätt ut. Kopiera den från Appinställningar › Grundläggande.");
  const userToken = input.userToken?.trim();
  if (userToken !== undefined && !TOKEN.test(userToken)) throw new ApiError(400, "Token ser inte rätt ut. Kopiera hela token från Graph API Explorer.");

  const data: Prisma.MetaConnectionUncheckedUpdateInput = { updatedById: actor.userId };
  const changes: string[] = [];
  if (appId !== undefined && appId !== (found?.appId ?? "")) { data.appId = appId || null; changes.push("appens id"); }
  if (appSecret === null) { data.appSecretCipher = null; data.status = "unchecked"; data.statusMessage = null; changes.push("appens hemlighet togs bort"); }
  else if (appSecret) { data.appSecretCipher = await sealCompanyKey(organizationId, KEY.secret, appSecret); changes.push("appens hemlighet byttes"); }

  if (userToken) {
    const keys = await app(organizationId, found, { appId: appId || undefined, appSecret: appSecret || undefined });
    const long = await meta(() => exchangeUserToken(transport(), keys, userToken));
    const info = await meta(() => debugToken(transport(), keys, long.token));
    if (!info.valid) throw new ApiError(400, "Meta godtar inte token. Hämta en ny token i Graph API Explorer.");
    if (info.appId && info.appId !== keys.appId) throw new ApiError(400, "Token hör till en annan app än appens id ovan.");
    const pages = await meta(() => listPages(transport(), long.token));
    // One page: its token (no expiry of its own) is what publishing uses; several: the user token until one is chosen.
    const status = pages.length === 1
      ? statusFromToken({ ...info, expiresAt: null }, Date.now(), { instagram: Boolean(pages[0].instagram) })
      : statusFromToken({ ...info, expiresAt: info.expiresAt ?? long.expiresAt });
    Object.assign(data, {
      userTokenCipher: await sealCompanyKey(organizationId, KEY.user, long.token),
      userTokenExpiresAt: info.expiresAt ?? long.expiresAt, dataAccessExpiresAt: info.dataAccessExpiresAt, scopes: info.scopes, checkedAt: new Date(),
      pages: pages.map(pageChoice) as unknown as Prisma.InputJsonValue,
      pageId: null, pageName: null, pageTokenCipher: null, instagramId: null, instagramUsername: null,
      status: pages.length ? (pages.length > 1 ? "choose" : status.status) : "action",
      statusMessage: pages.length ? (pages.length > 1 ? "Välj vilken Facebooksida inläggen ska till." : status.message) : "Token når ingen Facebooksida. Välj sidan när du hämtar token i Graph API Explorer.",
    } satisfies Prisma.MetaConnectionUncheckedUpdateInput);
    // A new token is a new consent: publishing is switched off until the admin switches it on again.
    data.publishingApproved = false;
    changes.push("ny token");
    if (pages.length === 1) {
      const [page] = pages;
      Object.assign(data, { pageId: page.id, pageName: page.name, pageTokenCipher: await sealCompanyKey(organizationId, KEY.page, page.token), instagramId: page.instagram?.id ?? null, instagramUsername: page.instagram?.username ?? null });
    }
  }
  if (found) await prisma.metaConnection.update({ where: { id: found.id }, data });
  else await prisma.metaConnection.create({ data: { ...(data as Prisma.MetaConnectionUncheckedCreateInput), organizationId } });
  if (changes.length) await audit(actor, "meta_connection", `Kopplingen till Facebook och Instagram ändrades: ${changes.join(", ")}.`);
  return metaView(organizationId);
}

/** Chooses the page (and its Instagram account) among those the token reaches. */
export async function chooseMetaPage(actor: Actor, pageId: string) {
  const { organizationId } = actor;
  if (!isGraphId(pageId)) throw new ApiError(400, "Ogiltig sida.");
  const found = await row(organizationId);
  const userToken = await openKey(organizationId, KEY.user, found?.userTokenCipher ?? null);
  if (!found || !userToken) throw new ApiError(409, "Klistra in en token först.");
  const pages = await meta(() => listPages(transport(), userToken));
  const page = pages.find((item) => item.id === pageId);
  if (!page) throw new ApiError(404, "Sidan nås inte med den här token.");
  // The page's token, read with the long-lived user token, has no expiry of its own; Instagram's data access still counts.
  const status = statusFromToken({ valid: true, appId: null, userId: null, type: null, expiresAt: null, dataAccessExpiresAt: found.dataAccessExpiresAt, scopes: found.scopes }, Date.now(), { instagram: Boolean(page.instagram) });
  await prisma.metaConnection.update({ where: { id: found.id }, data: {
    pageId: page.id, pageName: page.name, pageTokenCipher: await sealCompanyKey(organizationId, KEY.page, page.token),
    instagramId: page.instagram?.id ?? null, instagramUsername: page.instagram?.username ?? null, pages: pages.map(pageChoice) as unknown as Prisma.InputJsonValue,
    status: status.status, statusMessage: status.message, publishingApproved: found.pageId === page.id ? found.publishingApproved : false, updatedById: actor.userId,
  } });
  await audit(actor, "meta_connection", `Facebooksidan för inlägg valdes (id ${page.id}).`);
  return metaView(organizationId);
}

/** Marks the connection invalid after a token error (the card then says what to do). */
async function invalidate(organizationId: string, message: string) {
  await prisma.metaConnection.updateMany({ where: { organizationId }, data: { status: "invalid", statusMessage: message, checkedAt: new Date() } });
}

/**
 * Asks Meta about the page token (or the user token while no page is chosen) and updates the status. `ifOlderThan` makes it a
 * check on opening: only when the last one is older.
 */
export async function checkMeta(organizationId: string, options: { ifStale?: boolean } = {}): Promise<{ ok: boolean; message: string }> {
  const found = await row(organizationId);
  if (!found?.appId || !found.appSecretCipher || !found.userTokenCipher) return { ok: false, message: "Fyll i appens id, hemlighet och en token först." };
  if (options.ifStale && found.checkedAt && Date.now() - found.checkedAt.getTime() < CHECK_EVERY_MS) return { ok: found.status === "ok", message: found.statusMessage ?? "" };
  const secret = await openKey(organizationId, KEY.secret, found.appSecretCipher);
  const token = await openKey(organizationId, found.pageTokenCipher ? KEY.page : KEY.user, found.pageTokenCipher ?? found.userTokenCipher);
  if (!secret || !token) return { ok: false, message: "Nycklarna kan inte läsas längre. Klistra in dem igen." };
  try {
    const info = await debugToken(transport(), { appId: found.appId, appSecret: secret }, token);
    // Publishing uses only the page token: with a page chosen, its own dates count (a page token from a long-lived user token has
    // none), not the user token's 60 days; Meta's data access only while Instagram is connected (token-status.ts).
    const result = found.pageTokenCipher
      ? statusFromToken(info, Date.now(), { instagram: Boolean(found.instagramId) })
      : statusFromToken({ ...info, expiresAt: info.expiresAt ?? found.userTokenExpiresAt });
    const status = found.pageId || result.status === "invalid" ? result.status : "choose";
    const message = status === "choose" ? "Välj vilken Facebooksida inläggen ska till." : result.message;
    await prisma.metaConnection.update({ where: { id: found.id }, data: { status, statusMessage: message, scopes: info.scopes, dataAccessExpiresAt: info.dataAccessExpiresAt ?? found.dataAccessExpiresAt, checkedAt: new Date() } });
    return { ok: status === "ok", message: message ?? "Kopplingen fungerar." };
  } catch (error) {
    if (error instanceof MetaError && error.kind === "token") { await invalidate(organizationId, error.message); return { ok: false, message: error.message }; }
    return { ok: false, message: error instanceof MetaError ? error.message : "Kopplingen kunde inte kontrolleras." };
  }
}

export async function removeMetaConnection(actor: Actor) {
  const removed = await prisma.metaConnection.deleteMany({ where: { organizationId: actor.organizationId } });
  if (removed.count) await audit(actor, "meta_connection", "Kopplingen till Facebook och Instagram togs bort. Inläggen i Workflow finns kvar.");
  return metaView(actor.organizationId);
}

/** Publicering på/av: the guard every post passes. On only with a chosen page and a token that works. */
export async function setMetaPublishing(actor: Actor, on: boolean) {
  const found = await row(actor.organizationId);
  if (!found) throw new ApiError(409, "Koppla Facebook och Instagram först.");
  if (on && (!found.pageId || !found.pageTokenCipher || found.status === "invalid" || found.status === "choose")) throw new ApiError(409, "Innan publicering kan slås på måste kopplingen fungera och en sida vara vald.");
  if (found.publishingApproved === on) return metaView(actor.organizationId);
  await prisma.metaConnection.update({ where: { id: found.id }, data: on
    ? { publishingApproved: true, publishingApprovedAt: new Date(), publishingApprovedById: actor.userId }
    : { publishingApproved: false } });
  await audit(actor, "meta_publishing", on ? "Publicering till Facebook och Instagram slogs på." : "Publicering till Facebook och Instagram stängdes av.");
  return metaView(actor.organizationId);
}

/** For the Kopplingar list: is something connected, and does it work. */
export async function metaStatusLine(organizationId: string) {
  const view = await metaView(organizationId);
  return { status: view.status, page: view.page?.name ?? null, instagram: view.instagram?.username ?? null, publishingApproved: view.publishingApproved, message: view.statusMessage };
}

// ---------- posts ----------

const postSelect = {
  id: true, source: true, sourceRef: true, status: true, heading: true, body: true, caption: true, hashtags: true, link: true, template: true, toFacebook: true, toInstagram: true, toLinkedIn: true, toNewsletter: true, newsletterMail: true,
  toStory: true, storyFacebookId: true, storyInstagramId: true, logoVariant: true, logoSize: true, logoPlate: true,
  backgroundSource: true, facebookPostId: true, instagramMediaId: true, linkedInPostId: true, publishedAt: true, lastError: true, testedAt: true, testResult: true, createdAt: true, updatedAt: true,
  // 0.67.0 (2026-11-16): Bara på Instagram, Kampanjlänkar, the AI disclosure, the latest run's steps and the extra pictures (never their bytes).
  instagramText: true, campaignLinks: true, aiGenerated: true, publishProgress: true,
  images: { select: { id: true, position: true, source: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
  // Film i inlägg (0.93.0): the film's stored key (never shown), name, size, what was read from it and where it came from.
  videoKey: true, videoName: true, videoSize: true, videoMeta: true, videoSource: true, videoUpload: true,
  // Grupper (2026-12-01): the post's group and its place in the group's order.
  groupId: true, groupPosition: true,
} satisfies Prisma.SocialPostSelect;
type PostRow = Prisma.SocialPostGetPayload<{ select: typeof postSelect }>;
/** The post's film as the page sees it: never the stored key or an upload in progress. */
export type PostVideoView = { name: string; size: number; meta: VideoMeta | null; source: "uppladdad" | "film"; filmId: string | null; version: string };
const videoOut = (post: PostRow): PostVideoView | null => post.videoKey ? {
  name: post.videoName ?? "film.mp4", size: post.videoSize ?? 0, meta: videoMetaOf(post.videoMeta),
  source: post.videoSource?.startsWith("film:") ? "film" : "uppladdad", filmId: post.videoSource?.startsWith("film:") ? post.videoSource.slice(5) : null,
  // Changes with the file, so the editor's player loads a new film and never a cached one.
  version: createHash("sha256").update(post.videoKey).digest("hex").slice(0, 12),
} : null;
const postOut = (row: PostRow) => {
  const { videoKey, videoUpload: _upload, videoName: _name, videoSource: _source, ...post } = row;
  void _upload; void _name; void _source;
  return postViewOf(post, row, videoKey);
};
const postViewOf = (post: Omit<PostRow, "videoKey" | "videoUpload" | "videoName" | "videoSource">, row: PostRow, videoKey: string | null) => ({
  ...post, publishedAt: post.publishedAt?.toISOString() ?? null, testedAt: post.testedAt?.toISOString() ?? null,
  createdAt: post.createdAt.toISOString(), updatedAt: post.updatedAt.toISOString(),
  images: post.images.map((image) => ({ id: image.id, source: image.source === "uppladdad" ? "uppladdad" : "webbplatsen" })),
  video: videoOut(row),
  /** For postProblem on the page (lib/meta/text.ts): whether there is a film – never its stored key – beside its size and meta. */
  videoKey: videoKey ? "film" : null,
  publishProgress: progressOf(post.publishProgress) as PublishProgress | null,
  /** Innehållsuppdrag (2026-11-25): the instruction behind a draft from the API; read with the list and one post, null in a change's answer. */
  assignment: null as AssignmentView | null,
});
export type PostView = ReturnType<typeof postOut>;

export async function listPosts(organizationId: string) {
  const latest = await prisma.socialPost.findMany({ where: { organizationId }, orderBy: { createdAt: "desc" }, take: 100, select: postSelect });
  // Grupper (2026-12-01): a group's older posts come too, so the group folds out to all of them.
  const groupIds = [...new Set(latest.flatMap((post) => (post.groupId ? [post.groupId] : [])))];
  const older = groupIds.length ? await prisma.socialPost.findMany({ where: { organizationId, groupId: { in: groupIds }, id: { notIn: latest.map((post) => post.id) } }, orderBy: { createdAt: "desc" }, take: 200, select: postSelect }) : [];
  const posts = [...latest, ...older];
  const assignments = await assignmentsFor(organizationId, posts.filter((post) => post.source === "api").map((post) => post.id));
  return posts.map((post) => ({ ...postOut(post), assignment: assignments.get(post.id) ?? null }));
}

/** Drafts without a time per page on Inlägg (Visa fler, 2026-12-06). */
export const POST_DRAFT_PAGE = 20;

/** The posts as the page shows them, the newest first, each with its assignment, and the other posts of their groups (so a group folds out whole). */
async function postsWithGroups(organizationId: string, ids: readonly string[]) {
  const found = ids.length ? await prisma.socialPost.findMany({ where: { organizationId, id: { in: [...ids] } }, select: postSelect }) : [];
  const groupIds = [...new Set(found.flatMap((post) => (post.groupId ? [post.groupId] : [])))];
  const groupPosts = groupIds.length ? await prisma.socialPost.findMany({ where: { organizationId, groupId: { in: groupIds }, id: { notIn: found.map((post) => post.id) } }, select: postSelect }) : [];
  const posts = [...found, ...groupPosts].sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime() || right.id.localeCompare(left.id));
  const assignments = await assignmentsFor(organizationId, posts.filter((post) => post.source === "api").map((post) => post.id));
  return posts.map((post) => ({ ...postOut(post), assignment: assignments.get(post.id) ?? null }));
}

/** When a post's publication is in the calendar: when it went out, else its next attempt when it is tried again, else its time (summary.ts dueAt). */
const publicationTime = Prisma.sql`COALESCE(s."publishedAt", CASE WHEN s.status = 'scheduled' AND s.attempts > 0 THEN s."nextAttemptAt" ELSE s."runAt" END)`;

/**
 * Inlägg per period (Visa fler, 2026-12-06; was: the latest 100 posts whatever the period): the posts with a time in the period
 * the tree or the calendar shows – a publication of theirs (planned, waiting, running, failed or done; not a cancelled one) or the
 * time they were published – with the other posts of their groups.
 */
export async function listPostsInPeriod(organizationId: string, period: { from: Date; to: Date }) {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT p.id FROM "SocialPost" p WHERE p."organizationId" = ${organizationId} AND (
      (p.status IN ('published', 'partial') AND p."publishedAt" >= ${period.from} AND p."publishedAt" < ${period.to})
      OR EXISTS (SELECT 1 FROM "ScheduledPublish" s WHERE s."organizationId" = p."organizationId" AND s.kind = 'post' AND s."targetId" = p.id AND s.status <> 'cancelled'
        AND ${publicationTime} >= ${period.from} AND ${publicationTime} < ${period.to}))`;
  return postsWithGroups(organizationId, rows.map((row) => row.id));
}

/**
 * The posts without a time, a page at a time, the newest first (Visa fler, 2026-12-06): drafts, and posts that failed or run without
 * a publication of their own – no publication but cancelled ones, and not published with a time. With the other posts of their groups.
 */
export async function listUndatedPosts(organizationId: string, page: PageRequest) {
  const undated = Prisma.sql`FROM "SocialPost" p WHERE p."organizationId" = ${organizationId}
    AND NOT (p.status IN ('published', 'partial') AND p."publishedAt" IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM "ScheduledPublish" s WHERE s."organizationId" = p."organizationId" AND s.kind = 'post' AND s."targetId" = p.id AND s.status <> 'cancelled')`;
  const [rows, [counted]] = await Promise.all([
    prisma.$queryRaw<{ id: string }[]>`SELECT p.id ${undated} ORDER BY p."createdAt" DESC, p.id DESC OFFSET ${page.skip} LIMIT ${page.take}`,
    prisma.$queryRaw<{ count: bigint }[]>`SELECT COUNT(*) AS "count" ${undated}`,
  ]);
  const ids = rows.slice(0, page.size).map((row) => row.id);
  return { posts: await postsWithGroups(organizationId, ids), next: rows.length > page.size ? String(page.skip + page.size) : null, total: Number(counted?.count ?? 0) };
}

async function postOf(organizationId: string, id: string) {
  const post = await prisma.socialPost.findFirst({ where: { id, organizationId }, select: postSelect });
  if (!post) throw new ApiError(404, "Inlägget finns inte.");
  return post;
}
export const getPost = async (organizationId: string, id: string) => {
  const post = await postOf(organizationId, id);
  const assignment = post.source === "api" ? (await assignmentsFor(organizationId, [post.id])).get(post.id) ?? null : null;
  return { ...postOut(post), assignment };
};

export type PostInput = Partial<PostText> & { template?: string; toFacebook?: boolean; toInstagram?: boolean; toLinkedIn?: boolean; toNewsletter?: boolean;
  /** Även som story (2026-11-13): also a story on the chosen Facebook page and/or Instagram account. */
  toStory?: boolean;
  /** Logga (2026-11-13): the logo's variant (auto, main, onDark, onLight, black) and size (small, medium, large). */
  logoVariant?: string; logoSize?: string;
  /** Bakgrund bakom logotypen (2026-11-15): box (Ruta) or none (Ingen). */
  logoPlate?: string | null;
  /** The newsletter's own fields (lib/mail/post-newsletter-mail.ts); null: everything follows the post again. */
  newsletterMail?: NewsletterMail | null;
  /** Innehåller AI-genererat ljud eller bild (2026-11-16). */
  aiGenerated?: boolean };

function cleanInput(input: PostInput) {
  const data: Prisma.SocialPostUncheckedUpdateInput = {};
  if (input.heading !== undefined) data.heading = input.heading.slice(0, HEADING_MAX);
  if (input.body !== undefined) data.body = input.body.slice(0, BODY_MAX);
  if (input.caption !== undefined) data.caption = input.caption.slice(0, CAPTION_STORE_MAX);
  if (input.hashtags !== undefined) data.hashtags = normalizeHashtags(input.hashtags);
  if (input.link !== undefined) {
    const link = input.link?.trim() || null;
    if (link && (!safeLink(link) || link.length > LINK_MAX)) throw new ApiError(400, "Länken ska börja med https://.");
    data.link = link;
  }
  if (input.template !== undefined) { if (!isTemplate(input.template)) throw new ApiError(400, "Okänd mall."); data.template = input.template; }
  if (input.toFacebook !== undefined) data.toFacebook = input.toFacebook;
  if (input.toInstagram !== undefined) data.toInstagram = input.toInstagram;
  if (input.toLinkedIn !== undefined) data.toLinkedIn = input.toLinkedIn;
  if (input.toNewsletter !== undefined) data.toNewsletter = input.toNewsletter;
  if (input.toStory !== undefined) data.toStory = input.toStory;
  if (input.instagramText !== undefined) data.instagramText = input.instagramText.slice(0, INSTAGRAM_TEXT_MAX);
  if (input.campaignLinks !== undefined) data.campaignLinks = input.campaignLinks;
  if (input.aiGenerated !== undefined) data.aiGenerated = input.aiGenerated;
  if (input.logoVariant !== undefined) { if (!isLogoVariant(input.logoVariant)) throw new ApiError(400, "Okänd logga."); data.logoVariant = input.logoVariant; }
  if (input.logoSize !== undefined) { if (!isLogoSize(input.logoSize)) throw new ApiError(400, "Okänd storlek på loggan."); data.logoSize = input.logoSize; }
  if (input.logoPlate !== undefined) { if (input.logoPlate !== null && !isLogoPlate(input.logoPlate)) throw new ApiError(400, "Okänd bakgrund bakom loggan."); data.logoPlate = input.logoPlate; }
  if (input.newsletterMail !== undefined) {
    if (input.newsletterMail === null) data.newsletterMail = Prisma.DbNull;
    else {
      const parsed = newsletterMailSchema.safeParse(input.newsletterMail);
      if (!parsed.success) throw new ApiError(400, "Nyhetsbrevets fält är för långa.");
      const link = parsed.data.link?.trim();
      if (link && !safeLink(link)) throw new ApiError(400, "Nyhetsbrevets länk ska börja med https://.");
      data.newsletterMail = parsed.data as Prisma.InputJsonValue;
    }
  }
  return data;
}

/** Även som nyhetsbrev (2026-11-12): only a person with Utskick may tick it (lib/mail/post-newsletter.ts); anyone may untick it. */
async function checkNewsletterTick(actor: Actor, input: PostInput) {
  if (input.toNewsletter !== true && (input.newsletterMail === undefined || input.newsletterMail === null)) return;
  const { requireNewsletterRight } = await import("@/lib/mail/post-newsletter");
  await requireNewsletterRight(actor.userId);
}

/**
 * `origin` (2026-11-25): a draft from an external system through the API (lib/tools/registry-marketing.ts) gets source "api" and
 * the system's own reference, so the same reference never makes a second draft (the unique organizationId, source, sourceRef).
 */
export async function createPost(actor: Actor, input: PostInput, origin?: { source: string; sourceRef: string }) {
  await checkNewsletterTick(actor, input);
  const data = cleanInput({ heading: "", body: "", caption: "", ...input });
  const post = await prisma.socialPost.create({ data: { ...(data as Prisma.SocialPostUncheckedCreateInput), organizationId: actor.organizationId, source: origin?.source ?? "manual", sourceRef: origin?.sourceRef ?? null, createdById: actor.userId, updatedById: actor.userId }, select: postSelect });
  await audit(actor, "meta_post", origin ? `Skapade ett utkast till inlägg via API (id ${post.id}).` : `Skapade ett utkast till inlägg (id ${post.id}).`);
  return postOut(post);
}

/** A post that may be changed: not published, not being published and no Testpublicering running (2026-11-16). */
function requireEditable(post: PostRow) {
  if (post.status === "published" || post.status === "publishing") throw new ApiError(409, "Ett publicerat inlägg kan inte ändras. Gör ett nytt.");
  if (progressOf(post.publishProgress)?.running) throw new ApiError(409, "Vänta tills testpubliceringen är klar.");
}

export async function updatePost(actor: Actor, id: string, input: PostInput) {
  const post = await postOf(actor.organizationId, id);
  requireEditable(post);
  await checkNewsletterTick(actor, input);
  const updated = await prisma.socialPost.update({ where: { id: post.id, organizationId: actor.organizationId }, data: { ...cleanInput(input), updatedById: actor.userId }, select: postSelect });
  await scheduleChanged(actor.organizationId, post.id);
  return postOut(updated);
}

/** Removes the post from Workflow (never from Facebook or Instagram). */
export async function deletePost(actor: Actor, id: string) {
  const post = await postOf(actor.organizationId, id);
  if (post.status === "publishing" || progressOf(post.publishProgress)?.running) throw new ApiError(409, "Inlägget publiceras just nu.");
  await prisma.socialPost.deleteMany({ where: { id: post.id, organizationId: actor.organizationId } });
  await scheduleChanged(actor.organizationId, post.id, true);
  // Grupper (2026-12-01): a group whose last post went is removed with it.
  if (post.groupId) await prisma.postGroup.deleteMany({ where: { organizationId: actor.organizationId, id: post.groupId, posts: { none: {} } } });
  await removeStored(actor.organizationId, post.videoKey).catch(() => undefined);
  await audit(actor, "meta_post", `Tog bort inlägget (id ${post.id}) från Workflow.`);
  return { ok: true };
}

/** Ta bort markerade (2026-11-28): at most this many posts per call. */
export const DELETE_MANY_MAX = 200;
/** The statuses Ta bort markerade removes: never one that is published (wholly or in part) or being published. */
const REMOVABLE = ["draft", "failed"];

/**
 * Ta bort markerade (2026-11-28, built 2026-11-29): removes the company's chosen posts that are not published – drafts,
 * approved and scheduled ones (their schedule is cancelled) – in one transaction, with the same audit line per post as Ta bort.
 * A published post, one partly published, one being published or with a test running, and an id that is not the company's are
 * skipped and counted. Removes from Workflow only, never from Facebook, Instagram or LinkedIn.
 */
export async function deletePosts(actor: Actor, ids: readonly string[]): Promise<{ removed: number; skipped: number }> {
  const { organizationId } = actor;
  const unique = [...new Set(ids)];
  if (!unique.length) return { removed: 0, skipped: 0 };
  if (unique.length > DELETE_MANY_MAX) throw new ApiError(400, `Högst ${DELETE_MANY_MAX} inlägg åt gången.`);
  const removed = await prisma.$transaction(async (tx) => {
    const found = await tx.socialPost.findMany({ where: { organizationId, id: { in: unique } }, select: { id: true, status: true, publishProgress: true, videoKey: true } });
    const chosen = found.filter((post) => REMOVABLE.includes(post.status) && !progressOf(post.publishProgress)?.running);
    if (!chosen.length) return [];
    const chosenIds = chosen.map((post) => post.id);
    // The status in the statement too: a post claimed for publishing after it was read is left alone.
    const gone = await tx.socialPost.findMany({ where: { organizationId, id: { in: chosenIds }, status: { in: REMOVABLE } }, select: { id: true } });
    const goneIds = gone.map((post) => post.id);
    await tx.socialPost.deleteMany({ where: { organizationId, id: { in: goneIds }, status: { in: REMOVABLE } } });
    // As postChanged(removed) for one post: the active schedule is cancelled.
    await tx.scheduledPublish.updateMany({ where: { organizationId, kind: "post", targetId: { in: goneIds }, status: { in: ["scheduled", "needs_approval"] } }, data: { status: "cancelled", cancelledAt: new Date(), result: "Inlägget togs bort." } });
    await tx.administrationEvent.createMany({ data: goneIds.map((id) => ({ actorId: actor.userId, organizationId, action: "meta_post", detail: `Tog bort inlägget (id ${id}) från Workflow.` })) });
    return chosen.filter((post) => goneIds.includes(post.id));
  });
  if (removed.length) await prisma.postGroup.deleteMany({ where: { organizationId, posts: { none: {} } } });
  for (const post of removed) await removeStored(organizationId, post.videoKey).catch(() => undefined);
  return { removed: removed.length, skipped: unique.length - removed.length };
}

/**
 * A draft made by Workflow itself (a published website page, a new version): never published, at most one per source and
 * reference. Null when it already exists.
 */
export async function createSystemDraft(organizationId: string, source: "website" | "release" | "agent", sourceRef: string, text: PostText & Pick<PostInput, "toFacebook" | "toInstagram" | "toLinkedIn" | "aiGenerated">, createdById: string | null = null) {
  const ref = sourceRef.slice(0, 200);
  if (await prisma.socialPost.findFirst({ where: { organizationId, source, sourceRef: ref }, select: { id: true } })) return null;
  try {
    const post = await prisma.socialPost.create({ data: { ...(cleanInput(text) as Prisma.SocialPostUncheckedCreateInput), organizationId, source, sourceRef: ref, createdById, updatedById: createdById }, select: postSelect });
    return postOut(post);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
    throw error;
  }
}

/** Dela även på Facebook och Instagram: a draft of the page that was just published (Min webbsida). */
export async function draftFromWebsite(actor: Actor, page: { id: number; title: string; modified: string; link: string | null; markup: string },
  /** The admin's choice in the checklist (2026-11-10): the texts from the ticked blocks and a picture of the page as background. */
  choice?: { heading: string; body: string; caption: string; background?: string | null }) {
  const link = page.link && safeLink(page.link) ? page.link : null;
  const text = choice ? { heading: choice.heading, body: choice.body, caption: choice.caption, link } : draftFromWebsitePage({ title: page.title, markup: page.markup, link: page.link });
  const post = await createSystemDraft(actor.organizationId, "website", `${page.id}:${page.modified}`, text, actor.userId);
  if (!post) return null;
  await audit(actor, "meta_post", `Skapade ett utkast till inlägg av webbplatsens sida (id ${page.id}).`);
  // The background is a nicety: a picture that cannot be fetched leaves the template's own colour.
  if (choice?.background) return (await setPostBackground(actor, post.id, { url: choice.background }).catch(() => null)) ?? post;
  return post;
}

/**
 * A background picture for the post (Inlägg, 2026-11-10): a picture of the company's site or of a page (fetched by the server under
 * Min webbsida's rules, never by the browser) or an upload, stored as one 1080 × 1350 JPEG (4:5) with the post. null removes it.
 */
export type PictureSource = { url: string } | { bytes: Uint8Array; type: string };

/** A picture from the company's site (fetched by the server under Min webbsida's rules) or an upload, as one 1080 × 1350 JPEG. */
async function normalPicture(organizationId: string, source: PictureSource) {
  let bytes: Uint8Array;
  let label: string;
  if ("url" in source) {
    const { fetchImageForPost } = await import("@/lib/website/server");
    bytes = new Uint8Array((await fetchImageForPost(organizationId, source.url)).bytes);
    label = source.url.slice(0, 500);
  } else {
    const { imageSignature, MEDIA_TYPES } = await import("@/lib/website/wp-client");
    if (!MEDIA_TYPES[source.type] || !imageSignature(source.bytes, source.type)) throw new ApiError(400, "Bara PNG, JPEG, WebP och GIF kan användas.");
    bytes = source.bytes;
    label = "uppladdad";
  }
  const normal = await sharp(Buffer.from(bytes), { limitInputPixels: 60_000_000 }).rotate().resize(IMAGE_WIDTH, IMAGE_HEIGHT, { fit: "cover" }).jpeg({ quality: 85 }).toBuffer().catch(() => { throw new ApiError(400, "Bilden kunde inte läsas."); });
  return { bytes: new Uint8Array(normal), label };
}

export async function setPostBackground(actor: Actor, id: string, source: PictureSource | null) {
  const post = await postOf(actor.organizationId, id);
  requireEditable(post);
  let data: { background: Uint8Array<ArrayBuffer> | null; backgroundSource: string | null } = { background: null, backgroundSource: null };
  if (source) {
    const picture = await normalPicture(actor.organizationId, source);
    data = { background: picture.bytes, backgroundSource: picture.label };
  }
  const updated = await prisma.socialPost.update({ where: { id: post.id, organizationId: actor.organizationId }, data: { ...data, updatedById: actor.userId }, select: postSelect });
  await scheduleChanged(actor.organizationId, post.id);
  await audit(actor, "meta_post", source ? `Valde en bakgrundsbild till inlägget (id ${post.id}).` : `Tog bort bakgrundsbilden från inlägget (id ${post.id}).`);
  return postOut(updated);
}

const backgroundOf = async (organizationId: string, id: string) =>
  (await prisma.socialPost.findFirst({ where: { id, organizationId }, select: { background: true } }))?.background ?? null;

// ---------- Fler bilder (2026-11-16) ----------

/**
 * Fler bilder (2026-11-15, built 2026-11-16): pictures 2–10 of a post, after the drawn one – an Instagram carousel and a
 * Facebook post with several photos. Each is a picture of the company's site or an upload, stored as it is (1080 × 1350, no
 * template on it). Only the company's own post; changed like the background, so a scheduled post asks for a new approval.
 */
export async function addPostImage(actor: Actor, id: string, source: PictureSource) {
  const post = await postOf(actor.organizationId, id);
  requireEditable(post);
  if (post.images.length >= EXTRA_IMAGES_MAX) throw new ApiError(409, `Ett inlägg har högst ${EXTRA_IMAGES_MAX + 1} bilder.`);
  const picture = await normalPicture(actor.organizationId, source);
  const last = await prisma.socialPostImage.findFirst({ where: { organizationId: actor.organizationId, postId: post.id }, orderBy: { position: "desc" }, select: { position: true } });
  await prisma.socialPostImage.create({ data: { organizationId: actor.organizationId, postId: post.id, position: (last?.position ?? 0) + 1, bytes: picture.bytes, source: picture.label } });
  return touchPost(actor, post.id, `Lade till en bild i inlägget (id ${post.id}).`);
}

export async function removePostImage(actor: Actor, id: string, imageId: string) {
  const post = await postOf(actor.organizationId, id);
  requireEditable(post);
  const removed = await prisma.socialPostImage.deleteMany({ where: { id: imageId, postId: post.id, organizationId: actor.organizationId } });
  if (!removed.count) throw new ApiError(404, "Bilden finns inte.");
  return touchPost(actor, post.id, `Tog bort en bild från inlägget (id ${post.id}).`);
}

/** Moves a picture `step` places earlier (negative) or later (positive): dropped on another's place, the others make room. */
export async function movePostImage(actor: Actor, id: string, imageId: string, step: number) {
  const post = await postOf(actor.organizationId, id);
  requireEditable(post);
  const order = post.images.map((image) => image.id);
  const at = order.indexOf(imageId);
  if (at < 0) throw new ApiError(404, "Bilden finns inte.");
  const to = at + step;
  if (!step || to < 0 || to >= order.length) return postOut(post);
  order.splice(to, 0, ...order.splice(at, 1));
  await prisma.$transaction(order.map((one, index) => prisma.socialPostImage.updateMany({ where: { id: one, postId: post.id, organizationId: actor.organizationId }, data: { position: index + 1 } })));
  return touchPost(actor, post.id, null);
}

async function touchPost(actor: Actor, postId: string, auditText: string | null) {
  const updated = await prisma.socialPost.update({ where: { id: postId, organizationId: actor.organizationId }, data: { updatedById: actor.userId }, select: postSelect });
  await scheduleChanged(actor.organizationId, postId);
  if (auditText) await audit(actor, "meta_post", auditText);
  return postOut(updated);
}

/** One extra picture's bytes (the company's own post only), or null. */
export async function postExtraImage(organizationId: string, postId: string, imageId: string) {
  return (await prisma.socialPostImage.findFirst({ where: { id: imageId, postId, organizationId }, select: { bytes: true } }))?.bytes ?? null;
}

const extraImagesOf = (organizationId: string, postId: string) =>
  prisma.socialPostImage.findMany({ where: { organizationId, postId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true, bytes: true } });

// ---------- Film i inlägg (0.93.0) ----------

/** clamd's own default stream limit; a larger film is not scanned (as the films under Filmer). */
const SCAN_FILM_MAX_BYTES = 25 * 1024 * 1024;

/**
 * Checks the stored file (an mp4 that Workflow takes, lib/meta/video.ts) and, on an installation with ClamAV, scans a film up to
 * clamd's stream limit; an infected file is removed at once. Throws the reason; returns what was read.
 */
async function checkedFilm(organizationId: string, key: string): Promise<{ meta: VideoMeta; size: number }> {
  const refuse = async (message: string): Promise<never> => { await removeStored(organizationId, key).catch(() => undefined); throw new ApiError(400, message); };
  if (!key.endsWith(".mp4")) return refuse("Filmen ska vara en mp4-fil.");
  const { meta, size } = await storedVideoMeta(organizationId, key);
  const problem = videoFileProblem(meta, size ?? 0);
  if (problem || !meta || !size) return refuse(problem ?? "Filmen kunde inte läsas.");
  if (size > postVideoMaxBytes()) return refuse(`Filmen får vara högst ${Math.round(postVideoMaxBytes() / 1024 / 1024)} MB här.`);
  const [{ scanSettingOf }, { clamScan }] = await Promise.all([import("@/lib/documents/scan-config"), import("@/lib/documents/clamav")]);
  const setting = scanSettingOf(env);
  if (setting.mode === "clamav" && size <= SCAN_FILM_MAX_BYTES) {
    const verdict = await clamScan(setting.clam, await readVideoPiece(organizationId, key, 0, size));
    if (verdict.result === "infected") return refuse("Virussökningen hittade något i filen. Den sparades inte.");
  }
  return { meta, size };
}

/** The post's new film: the old one's file is removed, a scheduled post asks for a new approval, the audit names the size. */
async function attachFilm(actor: Actor, post: PostRow, input: { key: string; name: string; source: string; meta: VideoMeta; size: number }) {
  const updated = await prisma.socialPost.update({ where: { id: post.id, organizationId: actor.organizationId }, data: {
    videoKey: input.key, videoName: input.name.replace(/[\\/\u0000-\u001f]/g, "").slice(0, 200) || "film.mp4", videoSize: input.size,
    videoMeta: input.meta as unknown as Prisma.InputJsonValue, videoSource: input.source, videoUpload: null, videoKeyHash: null, videoKeyExpiresAt: null, updatedById: actor.userId,
  }, select: postSelect });
  if (post.videoKey && post.videoKey !== input.key) await removeStored(actor.organizationId, post.videoKey).catch(() => undefined);
  await scheduleChanged(actor.organizationId, post.id);
  await audit(actor, "meta_post", `Lade till en film i inlägget (id ${post.id}, ${Math.max(1, Math.round(input.size / 1024 / 1024))} MB).`);
  return postOut(updated);
}

/**
 * Ladda upp en film: one piece of an mp4 (2 MB, the same pieces as the films under Filmer, lib/youtube/piece-upload.ts). When the
 * last piece is in, the file is read and checked before the post gets it. A VideoStoreError is thrown as it is (the handler answers
 * a 409 or 404 with how much the server has, so the page goes on from there).
 */
export async function storePostVideoPiece(actor: Actor, id: string, piece: { upload: string; offset: number; total: number; bytes: Uint8Array; name: string }) {
  const post = await postOf(actor.organizationId, id);
  // The last piece sent again after its answer was lost: the same answer again.
  if (piece.upload && post.videoKey?.startsWith(`${piece.upload}.`)) return { done: true as const, post: postOut(post) };
  requireEditable(post);
  if (piece.upload && post.videoUpload !== piece.upload) throw new VideoStoreError(404, "Uppladdningen finns inte längre på servern. Börja om.", 0);
  const result = await storeVideoChunk(actor.organizationId, { ...piece, maxBytes: postVideoMaxBytes() });
  if (!result.done) {
    await prisma.socialPost.updateMany({ where: { id: post.id, organizationId: actor.organizationId }, data: { videoUpload: result.upload } });
    return { done: false as const, upload: result.upload, received: result.received };
  }
  await prisma.socialPost.updateMany({ where: { id: post.id, organizationId: actor.organizationId }, data: { videoUpload: null } });
  const film = await checkedFilm(actor.organizationId, result.key);
  return { done: true as const, post: await attachFilm(actor, post, { key: result.key, name: piece.name, source: "uppladdad", ...film }) };
}

/** How far an upload of the post's film has come (asked after a piece whose answer never came). */
export async function postVideoUploadState(organizationId: string, id: string, upload: string) {
  const post = await postOf(organizationId, id);
  if (post.videoKey?.startsWith(`${upload}.`)) return { done: true as const, post: postOut(post) };
  if (post.videoUpload !== upload) throw new VideoStoreError(404, "Uppladdningen finns inte längre på servern. Börja om.", 0);
  return { done: false as const, received: await videoUploadReceived(organizationId, upload) };
}

/** Välj bland Filmer: the company's films that have a finished mp4, newest first. */
export async function postFilmChoices(organizationId: string) {
  const films = await prisma.youTubeVideo.findMany({ where: { organizationId, fileKey: { endsWith: ".mp4" } }, orderBy: { createdAt: "desc" }, take: 100,
    select: { id: true, title: true, fileName: true, fileSize: true, createdAt: true } });
  return films.map((film) => ({ id: film.id, title: film.title.trim() || film.fileName || "Film utan titel", size: film.fileSize === null ? null : Number(film.fileSize), createdAt: film.createdAt.toISOString() }));
}

/** One of the company's films under Filmer as the post's film: a copy of its file, so removing either never touches the other. */
export async function choosePostFilm(actor: Actor, id: string, filmId: string) {
  const post = await postOf(actor.organizationId, id);
  requireEditable(post);
  const film = await prisma.youTubeVideo.findFirst({ where: { id: filmId, organizationId: actor.organizationId }, select: { id: true, fileKey: true, fileName: true, title: true } });
  if (!film?.fileKey) throw new ApiError(404, "Filmen finns inte eller har ingen fil ännu.");
  if (!film.fileKey.endsWith(".mp4")) throw new ApiError(400, "Filmen är ingen mp4-fil. Välj en annan film eller ladda upp en mp4.");
  // Checked before it is copied, so a film that does not fit costs no space.
  const { meta, size } = await storedVideoMeta(actor.organizationId, film.fileKey);
  const problem = videoFileProblem(meta, size ?? 0);
  if (problem || !meta || !size) throw new ApiError(400, problem ?? "Filmen kunde inte läsas.");
  const key = await copyStoredVideo(actor.organizationId, film.fileKey);
  const checked = await checkedFilm(actor.organizationId, key);
  return attachFilm(actor, post, { key, name: film.fileName ?? `${film.title || "film"}.mp4`, source: `film:${film.id}`, ...checked });
}

/** Ta bort filmen: the post has pictures again. */
export async function removePostVideo(actor: Actor, id: string) {
  const post = await postOf(actor.organizationId, id);
  requireEditable(post);
  if (!post.videoKey) return postOut(post);
  const updated = await prisma.socialPost.update({ where: { id: post.id, organizationId: actor.organizationId }, data: {
    videoKey: null, videoName: null, videoSize: null, videoMeta: Prisma.DbNull, videoSource: null, videoUpload: null, videoKeyHash: null, videoKeyExpiresAt: null, updatedById: actor.userId,
  }, select: postSelect });
  await removeStored(actor.organizationId, post.videoKey).catch(() => undefined);
  await scheduleChanged(actor.organizationId, post.id);
  await audit(actor, "meta_post", `Tog bort filmen från inlägget (id ${post.id}).`);
  return postOut(updated);
}

/** The post's film for the editor's player (the company's own post only), or null. */
export async function postVideoFile(organizationId: string, id: string): Promise<{ key: string; size: number } | null> {
  const post = await prisma.socialPost.findFirst({ where: { id, organizationId }, select: { videoKey: true } });
  if (!post?.videoKey) return null;
  const { storedVideoSize } = await import("@/lib/youtube/storage");
  const size = await storedVideoSize(organizationId, post.videoKey);
  return size ? { key: post.videoKey, size } : null;
}

// ---------- the picture ----------

/** Which of the company's logos exist (Logga, 2026-11-13): the editor marks a missing variant. */
export async function logoAvailability(organizationId: string) {
  const settings = await prisma.workspaceSettings.findUnique({ where: { organizationId }, select: { logoPath: true, logoOnDarkPath: true, logoOnLightPath: true, logoBlackPath: true } });
  return { main: Boolean(settings?.logoPath), onDark: Boolean(settings?.logoOnDarkPath), onLight: Boolean(settings?.logoOnLightPath), black: Boolean(settings?.logoBlackPath) };
}

async function brandSettingsOf(organizationId: string) {
  const [settings, organization] = await Promise.all([
    prisma.workspaceSettings.findUnique({ where: { organizationId }, select: { companyName: true, logoPath: true, logoOnDarkPath: true, logoOnLightPath: true, logoBlackPath: true, themePrimary: true, reportPrimary: true } }),
    prisma.organization.findUnique({ where: { id: organizationId }, select: { name: true } }),
  ]);
  return { settings, organizationName: organization?.name ?? "" };
}

async function brandOf({ settings, organizationName }: Awaited<ReturnType<typeof brandSettingsOf>>): Promise<PostBrand> {
  // The company's own files only (its settings row); one that cannot be read counts as missing.
  const file = (key: string | null | undefined) => (key ? read(key).then((bytes) => new Uint8Array(bytes)).catch(() => null) : Promise.resolve(null));
  const [logo, onDark, onLight, black] = await Promise.all([file(settings?.logoPath), file(settings?.logoOnDarkPath), file(settings?.logoOnLightPath), file(settings?.logoBlackPath)]);
  return { primary: brandColour(settings?.themePrimary, brandColour(settings?.reportPrimary)), companyName: settings?.companyName || organizationName || "", logo, logos: { onDark, onLight, black } };
}

/** Förhandsbildens cache (2026-11-16, lib/meta/image-cache.ts): the same content is drawn once per process. */
const imageCache = createImageCache();
export const clearImageCacheForTests = () => imageCache.clear();

/** The picture; `postId` adds that post's background (the company's own post only); `format` story is the 9:16 story picture. */
export async function renderImage(organizationId: string, drawn: PostImageInput, postId?: string | null, format: PostFormat = "feed") {
  // {version} in the picture's heading or text is the running version (2026-11-16), in the preview and when published.
  const input = { ...drawn, heading: withVersion(drawn.heading), body: withVersion(drawn.body) };
  const [brandSettings, background] = await Promise.all([brandSettingsOf(organizationId), postId ? backgroundOf(organizationId, postId) : null]);
  const { settings, organizationName } = brandSettings;
  // Everything the picture is drawn from; the logo files by their stored keys (an upload is stored under a new key).
  const key = imageCacheKey({
    organizationId, format, heading: input.heading, body: input.body, template: input.template, logoVariant: input.logoVariant ?? null, logoSize: input.logoSize ?? null, logoPlate: input.logoPlate ?? null,
    brand: settings ?? null, organizationName,
  }, background);
  const cached = imageCache.get(key);
  if (cached) return cached;
  const [brand, fonts] = await Promise.all([brandOf(brandSettings), workflowReportFont()]);
  const bytes = await renderPostImage(input, brand, fonts, background, format);
  imageCache.set(key, bytes);
  return bytes;
}

export async function postImage(organizationId: string, id: string, format: PostFormat = "feed") {
  const post = await postOf(organizationId, id);
  return renderImage(organizationId, post, post.id, format);
}

const keyHash = (key: string) => createHash("sha256").update(key).digest("hex");
const IMAGE_KEY = /^[A-Za-z0-9_-]{43}$/;

/**
 * The picture behind a post's short-lived public address (Instagram fetches it), or null. No session; nothing else is shown.
 * Each picture has its own key (2026-11-13): the post's (4:5) and the story's (9:16), so both containers can exist at once; and
 * (2026-11-16) each extra picture of a carousel its own.
 */
export async function publicPostImage(key: string) {
  if (!IMAGE_KEY.test(key)) return null;
  const hash = keyHash(key);
  const post = await prisma.socialPost.findFirst({ where: { OR: [{ imageKeyHash: hash }, { storyImageKeyHash: hash }] }, select: { id: true, organizationId: true, heading: true, body: true, template: true, logoVariant: true, logoSize: true, logoPlate: true, imageKeyHash: true, imageKeyExpiresAt: true, storyImageKeyExpiresAt: true } });
  if (post) {
    const story = post.imageKeyHash !== hash;
    const expires = story ? post.storyImageKeyExpiresAt : post.imageKeyExpiresAt;
    if (!expires || expires.getTime() < Date.now()) return null;
    return renderImage(post.organizationId, post, post.id, story ? "story" : "feed");
  }
  const extra = await prisma.socialPostImage.findFirst({ where: { imageKeyHash: hash }, select: { bytes: true, imageKeyExpiresAt: true } });
  if (!extra?.imageKeyExpiresAt || extra.imageKeyExpiresAt.getTime() < Date.now()) return null;
  return Buffer.from(extra.bytes);
}

const imageAddress = (key: string) => `${new URL(env.APP_URL).origin}/api/meta/image/${key}`;
async function issueImageAddress(organizationId: string, postId: string, format: PostFormat = "feed") {
  const key = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + IMAGE_KEY_MS);
  await prisma.socialPost.update({ where: { id: postId, organizationId }, data: format === "story" ? { storyImageKeyHash: keyHash(key), storyImageKeyExpiresAt: expires } : { imageKeyHash: keyHash(key), imageKeyExpiresAt: expires } });
  return imageAddress(key);
}
const dropImageAddress = (organizationId: string, postId: string, format: PostFormat = "feed") => prisma.socialPost.updateMany({ where: { id: postId, organizationId },
  data: format === "story" ? { storyImageKeyHash: null, storyImageKeyExpiresAt: null } : { imageKeyHash: null, imageKeyExpiresAt: null } });
/** Karusell (2026-11-16): an extra picture's own short-lived address. */
async function issueExtraAddress(organizationId: string, postId: string, imageId: string) {
  const key = randomBytes(32).toString("base64url");
  await prisma.socialPostImage.updateMany({ where: { id: imageId, postId, organizationId }, data: { imageKeyHash: keyHash(key), imageKeyExpiresAt: new Date(Date.now() + IMAGE_KEY_MS) } });
  return imageAddress(key);
}
const dropExtraAddresses = (organizationId: string, postId: string) => prisma.socialPostImage.updateMany({ where: { postId, organizationId }, data: { imageKeyHash: null, imageKeyExpiresAt: null } });

/**
 * Kampanjlänkar (2026-11-16): the installation's own hosts – the app and, when there is one, the public site and its www. twin
 * (Workflow: app.example.com, example.com, www.example.com). A link to any of them gets the channel's ?via=.
 */
export function campaignHosts(): string[] {
  const hosts = new Set<string>();
  try { hosts.add(new URL(env.APP_URL).host.toLowerCase()); } catch { /* no app address */ }
  const site = publicSite();
  if (site) for (const host of [site.siteHost, site.appHost, ...site.aliasHosts]) hosts.add(host);
  return [...hosts].filter(Boolean);
}

// ---------- publishing ----------

type Outcome = { ok: boolean; id?: string | null; message: string;
  /** Avbryt (2026-11-16): stopped before anything was sent on this channel. */
  cancelled?: boolean };
export type PublishResult = { post: PostView; facebook: Outcome | null; instagram: Outcome | null;
  /** Även som story (2026-11-13): the stories, each reported (and retried) on its own. */
  facebookStory: Outcome | null; instagramStory: Outcome | null;
  linkedin: Outcome | null; newsletter: Outcome | null; message: string;
  /** Avbryt (2026-11-16): the run was stopped before every channel was tried. */
  cancelled?: boolean };

const outcomeOf = (error: unknown): Outcome => ({ ok: false, message: error instanceof MetaError ? error.message : error instanceof ApiError ? error.message : "Något gick fel." });
/** The channels' names in the order they are published (the stories are channels of their own, 2026-11-13). */
const CHANNEL_NAME = { facebook: "Facebook", instagram: "Instagram", facebookStory: "Facebook (story)", instagramStory: "Instagram (story)", linkedin: "LinkedIn" } as const;
type ChannelKey = keyof typeof CHANNEL_NAME;
const CHANNEL_KEYS = Object.keys(CHANNEL_NAME) as ChannelKey[];
/** "Facebook: …" per channel that was tried; `failedOnly`: only those that failed (the post's lastError). */
const outcomeLines = (outcomes: Record<ChannelKey, Outcome | null>, failedOnly = false) =>
  CHANNEL_KEYS.flatMap((key) => {
    const outcome = outcomes[key];
    return outcome && (!failedOnly || !outcome.ok) ? [`${CHANNEL_NAME[key]}: ${outcome.message}`] : [];
  });
/** "A", "A och B", "A, B och C". */
const listed = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} och ${names[names.length - 1]}` : names[0] ?? "");

/** Publiceringens förlopp (2026-11-16): how a run reports its steps and asks whether Avbryt was pressed. */
type PublishHooks = { step(key: StepKey, status: StepStatus, detail?: string | null): Promise<void>; cancelled(): Promise<boolean> };
const NO_HOOKS: PublishHooks = { step: async () => undefined, cancelled: async () => false };
const CANCELLED: Outcome = { ok: false, cancelled: true, message: "Avbrutet innan något skickades." };
const NOT_TRIED: Outcome = { ok: false, message: "Inte försökt: token gäller inte längre." };
const STEP_OF: Record<ChannelKey, StepKey> = { facebook: "facebook", instagram: "instagram", facebookStory: "facebookStory", instagramStory: "instagramStory", linkedin: "linkedin" };

/**
 * Every check before anything is sent, and – for Publicera – the claim (draft → publishing), so two presses never post twice.
 * Throws the reason when the post cannot be published now.
 */
async function preparePublish(actor: Actor, id: string, mode: "test" | "live", options: { newsletter?: boolean }) {
  const { organizationId } = actor;
  const connection = await row(organizationId);
  const { linkedInPublishBlock, linkedInPublishingOn, publishToLinkedIn } = await import("@/lib/linkedin/server");
  // Nothing is looked at before the company has switched publishing on somewhere.
  if (!connection?.publishingApproved && !(await linkedInPublishingOn(organizationId))) throw new ApiError(403, "Publicering är avstängd. Slå på den under Kopplingar › Webb och sociala medier.");
  const post = await postOf(organizationId, id);
  const usesMeta = post.toFacebook || post.toInstagram;
  if (usesMeta && !connection?.publishingApproved) throw new ApiError(403, "Publicering till Facebook och Instagram är avstängd. Slå på den under Kopplingar › Webb och sociala medier, eller välj bort Facebook och Instagram.");
  const pageToken = usesMeta ? await openKey(organizationId, KEY.page, connection!.pageTokenCipher) : null;
  if (usesMeta && (!connection!.pageId || !pageToken)) throw new ApiError(409, "Välj en Facebooksida under Kopplingar först.");
  if (usesMeta && connection!.status === "invalid") throw new ApiError(409, connection!.statusMessage ?? "Kopplingen fungerar inte. Hämta en ny token.");
  if (post.toLinkedIn) { const block = await linkedInPublishBlock(organizationId); if (block) throw new ApiError(block.status, block.message); }
  const problem = postProblem(post);
  if (problem) throw new ApiError(400, problem);
  // Även som nyhetsbrev: Publicera by someone without Utskick is refused before anything is posted (the schedule's own
  // publisher sends the newsletter there, lib/schedule/channels.ts, so it passes newsletter: false).
  const withNewsletter = mode === "live" && post.toNewsletter && options.newsletter !== false;
  if (withNewsletter) { const { requireNewsletterRight } = await import("@/lib/mail/post-newsletter"); await requireNewsletterRight(actor.userId); }
  if (mode === "live" && (post.status === "published" || post.status === "publishing")) throw new ApiError(409, post.status === "published" ? "Inlägget är redan publicerat." : "Inlägget publiceras just nu.");
  const toFacebook = post.toFacebook && (mode === "test" || !post.facebookPostId);
  const toInstagram = post.toInstagram && (mode === "test" || !post.instagramMediaId);
  const toLinkedIn = post.toLinkedIn && (mode === "test" || !post.linkedInPostId);
  // Film i inlägg (0.93.0): a post with a film has no stories; Facebook and Instagram both fetch the film from Workflow's address.
  const film = post.videoKey ? await postVideoFile(organizationId, post.id) : null;
  if (post.videoKey && !film) throw new ApiError(409, "Filmfilen finns inte längre. Ta bort filmen och lägg till den igen.");
  const toFacebookStory = !film && post.toStory && post.toFacebook && (mode === "test" || !post.storyFacebookId);
  const toInstagramStory = !film && post.toStory && post.toInstagram && (mode === "test" || !post.storyInstagramId);
  if ((toInstagram || toInstagramStory) && !connection!.instagramId) throw new ApiError(409, "Sidan har inget Instagramkonto kopplat. Ta bort Instagram från inlägget eller koppla kontot till sidan hos Meta.");
  if (film && (toFacebook || toInstagram) && !instagramReachable()) throw new ApiError(409, "Facebook och Instagram hämtar filmen från Workflows adress, och den här servern nås inte från internet. Testa bara med LinkedIn här.");
  if ((toInstagram || toInstagramStory) && !instagramReachable()) throw new ApiError(409, "Instagram hämtar bilden från Workflows adress, och den här servern nås inte från internet. Testa bara med Facebook här.");

  if (mode === "live") {
    const claimed = await prisma.socialPost.updateMany({ where: { id: post.id, organizationId, status: { in: ["draft", "failed", "partial"] } }, data: { status: "publishing", lastError: null } });
    if (!claimed.count) throw new ApiError(409, "Inlägget publiceras redan.");
  }
  return { actor, mode, post, connection, pageToken, toFacebook, toInstagram, toLinkedIn, toFacebookStory, toInstagramStory, withNewsletter, publishToLinkedIn,
    film: film ? { ...film, meta: videoMetaOf(post.videoMeta) } : null };
}
type PublishPlan = Awaited<ReturnType<typeof preparePublish>>;

/** The steps a run will show, in order. */
const stepsOf = (plan: PublishPlan): StepKey[] => {
  const chosen: [boolean, StepKey][] = [[Boolean(plan.film), "video"], [plan.toFacebook, "facebook"], [plan.toInstagram, "instagram"], [plan.toFacebookStory, "facebookStory"], [plan.toInstagramStory, "instagramStory"],
    [plan.toLinkedIn, "linkedin"], [Boolean(plan.withNewsletter), "newsletter"]];
  return chosen.filter(([on]) => on).map(([, key]) => key);
};

/**
 * Facebook: one picture as before; several (Fler bilder, 2026-11-16) are uploaded unpublished and then made one post on the feed.
 * A test removes what it uploaded; so does a run that stops before the post is made.
 */
async function facebookPost(page: { id: string; token: string }, pictures: readonly Uint8Array[], caption: string, mode: "test" | "live", cancelled: () => Promise<boolean>, detail: (text: string) => Promise<void>): Promise<Outcome> {
  if (pictures.length === 1) {
    const photo = await facebookPhoto(transport(), page, { bytes: pictures[0], caption, published: mode === "live" });
    if (mode === "test") { await deleteObject(transport(), photo.photoId, page.token).catch(() => undefined); return { ok: true, message: "Facebook tog emot bilden (som inte visades och togs bort igen)." }; }
    return { ok: true, id: photo.postId ?? photo.photoId, message: "Publicerat på Facebook." };
  }
  const ids: string[] = [];
  let posted = false;
  try {
    for (const [index, picture] of pictures.entries()) {
      await detail(`Laddar upp bild ${index + 1} av ${pictures.length}…`);
      ids.push((await facebookPhoto(transport(), page, { bytes: picture, caption: "", published: false })).photoId);
    }
    if (mode === "test") return { ok: true, message: `Facebook tog emot ${ids.length} bilder (som inte visades och togs bort igen).` };
    if (await cancelled()) return { ...CANCELLED, message: "Avbrutet innan inlägget gjordes. Inget publicerades på Facebook." };
    await detail("Publicerar…");
    const id = await facebookMultiPhotoPost(transport(), page, { photoIds: ids, message: caption });
    posted = true;
    return { ok: true, id, message: `Publicerat på Facebook med ${ids.length} bilder.` };
  } finally {
    if (!posted) for (const photoId of ids) await deleteObject(transport(), photoId, page.token).catch(() => undefined);
  }
}

/**
 * Instagram: one picture as before; several (Karusell, 2026-11-16) as one child container per picture, then the CAROUSEL container
 * with the caption. A test waits until Instagram has fetched and accepted everything but publishes nothing.
 */
async function instagramPost(plan: PublishPlan, account: { id: string; token: string }, extras: readonly { id: string }[], caption: string, cancelled: () => Promise<boolean>, detail: (text: string) => Promise<void>): Promise<Outcome> {
  const { mode, post } = plan;
  const { organizationId } = plan.actor;
  const publisher = instagram();
  if (mode === "live") {
    const remaining = await publisher.remainingToday(account);
    if (remaining === 0) throw new MetaError("Instagram tillåter inte fler inlägg från kontot i dag. Försök igen i morgon.", "rate", 429);
  }
  const ai = post.aiGenerated === true;
  try {
    let container: string;
    const count = extras.length + 1;
    if (!extras.length) {
      container = await publisher.createContainer(account, { imageUrl: await issueImageAddress(organizationId, post.id), caption, aiGenerated: ai });
      await detail("Instagram hämtar bilden…");
      await waitForContainer(publisher, account, container, metaTiming);
    } else {
      const urls = [await issueImageAddress(organizationId, post.id), ...(await Promise.all(extras.map((extra) => issueExtraAddress(organizationId, post.id, extra.id))))];
      const children: string[] = [];
      for (const imageUrl of urls) children.push(await publisher.createContainer(account, { imageUrl, caption: "", carouselItem: true }));
      await detail(`Instagram hämtar ${count} bilder…`);
      for (const child of children) await waitForContainer(publisher, account, child, metaTiming);
      container = await publisher.createCarousel(account, { children, caption, aiGenerated: ai });
      await waitForContainer(publisher, account, container, metaTiming);
    }
    if (mode === "test") return { ok: true, message: extras.length ? `Instagram hämtade och godkände ${count} bilder som karusell (inget publicerades).` : "Instagram hämtade och godkände bilden (inget publicerades)." };
    if (await cancelled()) return { ...CANCELLED, message: "Avbrutet innan publiceringen. Inget publicerades på Instagram." };
    await detail("Publicerar…");
    return { ok: true, id: await publisher.publish(account, container), message: extras.length ? `Publicerat på Instagram som karusell med ${count} bilder.` : "Publicerat på Instagram." };
  } finally {
    await dropImageAddress(organizationId, post.id).catch(() => undefined);
    if (extras.length) await dropExtraAddresses(organizationId, post.id).catch(() => undefined);
  }
}

/** Film i inlägg (0.93.0): how long a run waits for Meta to fetch and process a film (Meta's guide: ask about once a minute, up to five). */
export const metaVideoTiming = { attempts: 30, delayMs: 10_000 };

async function waitForFacebookVideo(page: { id: string; token: string }, videoId: string) {
  for (let attempt = 0; attempt < metaVideoTiming.attempts; attempt += 1) {
    const state = await facebookVideoState(transport(), page.token, videoId);
    if (state === "error") throw new MetaError("Facebook kunde inte hämta eller godta filmen.", "other", 502);
    if (state !== "uploading") return;
    await new Promise((resolve) => setTimeout(resolve, metaVideoTiming.delayMs));
  }
  throw new MetaError("Facebook blev inte klar med filmen i tid. Försök igen om en stund.", "network", 504);
}

/**
 * Facebook with a film (0.93.0): a reel when it is standing 9:16 and at most 90 seconds (start, Meta fetches the file from
 * Workflow's address, the status, finish with PUBLISHED); otherwise an ordinary video on the page from the same address. A test
 * makes Meta fetch the film and removes it again without it being shown; so does a run that stops before the reel is finished.
 */
async function facebookFilm(page: { id: string; token: string }, film: { meta: VideoMeta | null }, fileUrl: string, caption: string, mode: "test" | "live", cancelled: () => Promise<boolean>, detail: (text: string) => Promise<void>): Promise<Outcome> {
  if (film.meta && facebookAsReel(film.meta)) {
    const videoId = await facebookReelStart(transport(), page);
    let published = false;
    try {
      await detail("Facebook hämtar filmen…");
      await facebookReelUpload(transport(), page, videoId, fileUrl);
      await waitForFacebookVideo(page, videoId);
      if (mode === "test") return { ok: true, message: "Facebook tog emot filmen som reel (den visades inte och togs bort igen)." };
      if (await cancelled()) return { ...CANCELLED, message: "Avbrutet innan filmen publicerades. Inget publicerades på Facebook." };
      await detail("Publicerar…");
      await facebookReelFinish(transport(), page, videoId, caption);
      published = true;
      return { ok: true, id: videoId, message: "Publicerat som reel på Facebook." };
    } finally {
      if (!published) await deleteObject(transport(), videoId, page.token).catch(() => undefined);
    }
  }
  await detail("Facebook hämtar filmen…");
  const id = await facebookPageVideo(transport(), page, { fileUrl, description: caption, published: mode === "live" });
  if (mode === "test") { await deleteObject(transport(), id, page.token).catch(() => undefined); return { ok: true, message: "Facebook tog emot filmen (som inte visades och togs bort igen)." }; }
  return { ok: true, id, message: "Publicerat som film på Facebook." };
}

/** Instagram with a film (0.93.0): a REELS container from Workflow's address, waited for until FINISHED, then media_publish. A test publishes nothing. */
async function instagramReel(plan: PublishPlan, account: { id: string; token: string }, videoUrl: string, caption: string, cancelled: () => Promise<boolean>, detail: (text: string) => Promise<void>): Promise<Outcome> {
  const publisher = instagram();
  if (plan.mode === "live") {
    const remaining = await publisher.remainingToday(account);
    if (remaining === 0) throw new MetaError("Instagram tillåter inte fler inlägg från kontot i dag. Försök igen i morgon.", "rate", 429);
  }
  const container = await publisher.createReel(account, { videoUrl, caption, aiGenerated: plan.post.aiGenerated === true });
  await detail("Instagram hämtar och bearbetar filmen…");
  await waitForContainer(publisher, account, container, { ...metaVideoTiming, film: true });
  if (plan.mode === "test") return { ok: true, message: "Instagram hämtade och godkände filmen som reel (inget publicerades)." };
  if (await cancelled()) return { ...CANCELLED, message: "Avbrutet innan publiceringen. Inget publicerades på Instagram." };
  await detail("Publicerar…");
  return { ok: true, id: await publisher.publish(account, container), message: "Publicerat som reel på Instagram." };
}

/**
 * Publicera (`live`) or Testpublicering (`test`), always an admin's press and only when publishing is switched on for the
 * company – for Facebook and Instagram under their connection, for LinkedIn (2026-11-11) under its own. A test posts a picture to
 * the page that nobody sees and removes it again, makes Instagram fetch and check the picture without publishing it and uploads
 * the picture to LinkedIn without a post – so the whole way is tried while nothing becomes public. A live post is claimed first
 * (draft → publishing), so two presses never post twice; a post where one channel failed is retried for that one only.
 *
 * Även som story (2026-11-13): with toStory, the post's picture in 9:16 also becomes a story on the chosen Facebook page and/or
 * Instagram account, after the feed posts – Instagram a STORIES container from the story picture's own address, Facebook an
 * unpublished upload made the page's story (photo_stories). Each story is a channel of its own: its id is kept, a failed one makes
 * the post "partial" and is retried alone. A test checks the story picture the same way as the post's, and publishes nothing.
 * A story has no caption and no link (Meta's API cannot add link stickers).
 *
 * 0.67.0 (2026-11-16): Fler bilder (an Instagram carousel, several photos on Facebook; LinkedIn and the stories take the first
 * picture), Kampanjlänkar (?via= per channel), Bara på Instagram, the AI disclosure (Instagram's is_ai_generated) and the steps
 * (startPublish runs this on the server and keeps the steps with the post; Avbryt stops what has not begun).
 */
export async function publishPost(actor: Actor, id: string, mode: "test" | "live", options: { newsletter?: boolean } = {}): Promise<PublishResult> {
  return executePublish(await preparePublish(actor, id, mode, options), NO_HOOKS);
}

async function executePublish(plan: PublishPlan, hooks: PublishHooks): Promise<PublishResult> {
  const { actor, mode, post, connection, pageToken } = plan;
  const { organizationId } = actor;
  const outcomes: Record<ChannelKey, Outcome | null> = { facebook: null, instagram: null, facebookStory: null, instagramStory: null, linkedin: null };
  let tokenBroken: MetaError | null = null;
  let stopped = false;
  const catchMeta = (error: unknown) => { if (error instanceof MetaError && error.kind === "token") tokenBroken = error; return outcomeOf(error); };
  const cancelled = async () => { if (!stopped && await hooks.cancelled()) stopped = true; return stopped; };
  /** Begins a channel's step, unless Avbryt was pressed. */
  const begin = async (key: StepKey, detail: string) => { if (await cancelled()) return false; await hooks.step(key, "running", detail); return true; };
  const finish = async (key: ChannelKey, outcome: Outcome) => {
    outcomes[key] = outcome;
    await hooks.step(STEP_OF[key], outcome.cancelled ? "cancelled" : outcome.ok ? "done" : "failed", outcome.message);
  };
  const detailOf = (key: StepKey) => (text: string) => hooks.step(key, "running", text);
  const hosts = post.campaignLinks ? campaignHosts() : [];
  const page = { id: connection?.pageId ?? "", token: pageToken ?? "" };
  const account = { id: connection?.instagramId ?? "", token: pageToken ?? "" };
  const { film } = plan;
  let filmUrl: string | null = null;
  try {
    // Film i inlägg (0.93.0): the film instead of the pictures – its short-lived address for Facebook and Instagram, its parts for LinkedIn.
    let pictures: Uint8Array[] = [];
    let extras: { id: string; bytes: Uint8Array }[] = [];
    if (film) {
      await hooks.step("video", "running", null);
      if (plan.toFacebook || plan.toInstagram) filmUrl = await issueVideoAddress(organizationId, post.id);
      await hooks.step("video", "done", "Filmen är klar.");
    } else {
      await hooks.step("image", "running", post.images.length ? "Ritar bilden och hämtar de andra bilderna…" : null);
      const bytes = await renderImage(organizationId, post, post.id);
      extras = post.images.length ? await extraImagesOf(organizationId, post.id) : [];
      pictures = [new Uint8Array(bytes), ...extras.map((extra) => new Uint8Array(extra.bytes))];
      await hooks.step("image", "done", pictures.length > 1 ? `${pictures.length} bilder klara.` : "Bilden är klar.");
    }
    if (plan.toFacebook && await begin("facebook", film ? "Gör i ordning filmen för Facebook…" : "Laddar upp bilden…")) {
      try {
        await finish("facebook", film && filmUrl ? await facebookFilm(page, film, filmUrl, facebookCaption(post, hosts), mode, cancelled, detailOf("facebook"))
          : await facebookPost(page, pictures, facebookCaption(post, hosts), mode, cancelled, detailOf("facebook")));
      } catch (error) { await finish("facebook", catchMeta(error)); }
    }
    if (plan.toInstagram && tokenBroken) await finish("instagram", NOT_TRIED);
    else if (plan.toInstagram && await begin("instagram", film ? "Gör i ordning filmen för Instagram…" : "Gör i ordning bilden för Instagram…")) {
      try {
        await finish("instagram", film && filmUrl ? await instagramReel(plan, account, filmUrl, instagramCaption(post, hosts), cancelled, detailOf("instagram"))
          : await instagramPost(plan, account, extras, instagramCaption(post, hosts), cancelled, detailOf("instagram")));
      } catch (error) { await finish("instagram", catchMeta(error)); }
    }
    if (plan.toFacebookStory || plan.toInstagramStory) {
      const storyBytes = await renderImage(organizationId, post, post.id, "story");
      if (plan.toFacebookStory && tokenBroken) await finish("facebookStory", NOT_TRIED);
      else if (plan.toFacebookStory && await begin("facebookStory", "Laddar upp storybilden…")) {
        try {
          // Its own upload, never shown as a post: Meta refuses a picture already used in a published post.
          const photo = await facebookPhoto(transport(), page, { bytes: storyBytes, caption: "", published: false });
          if (mode === "test") { await deleteObject(transport(), photo.photoId, page.token).catch(() => undefined); await finish("facebookStory", { ok: true, message: "Facebook tog emot storybilden (som inte visades och togs bort igen)." }); }
          else await finish("facebookStory", { ok: true, id: await facebookPhotoStory(transport(), page, photo.photoId), message: "Publicerad som story på Facebook." });
        } catch (error) { await finish("facebookStory", catchMeta(error)); }
      }
      if (plan.toInstagramStory && tokenBroken) await finish("instagramStory", NOT_TRIED);
      else if (plan.toInstagramStory && await begin("instagramStory", "Instagram hämtar storybilden…")) {
        try {
          const publisher = instagram();
          if (mode === "live") {
            const remaining = await publisher.remainingToday(account);
            if (remaining === 0) throw new MetaError("Instagram tillåter inte fler inlägg från kontot i dag. Försök igen i morgon.", "rate", 429);
          }
          const imageUrl = await issueImageAddress(organizationId, post.id, "story");
          try {
            const container = await publisher.createContainer(account, { imageUrl, caption: "", story: true, aiGenerated: post.aiGenerated === true });
            await waitForContainer(publisher, account, container, metaTiming);
            if (mode === "test") await finish("instagramStory", { ok: true, message: "Instagram hämtade och godkände storybilden (inget publicerades)." });
            else if (await cancelled()) await finish("instagramStory", { ...CANCELLED, message: "Avbrutet innan publiceringen. Ingen story publicerades på Instagram." });
            else await finish("instagramStory", { ok: true, id: await publisher.publish(account, container), message: "Publicerad som story på Instagram." });
          } finally { await dropImageAddress(organizationId, post.id, "story").catch(() => undefined); }
        } catch (error) { await finish("instagramStory", catchMeta(error)); }
      }
    }
    if (plan.toLinkedIn && await begin("linkedin", film ? (mode === "test" ? "Kontrollerar kopplingen och laddar upp filmen…" : "Laddar upp filmen och publicerar…") : mode === "test" ? "Kontrollerar kopplingen och laddar upp bilden…" : "Laddar upp bilden och publicerar…")) {
      const video = film ? { size: film.size, title: post.heading, read: (start: number, length: number) => readVideoPiece(organizationId, film.key, start, length), detail: detailOf("linkedin") } : null;
      await finish("linkedin", await plan.publishToLinkedIn(organizationId, { commentary: linkedInCommentary(post, hosts), image: pictures[0] ?? null, video, altText: [post.heading, post.body].filter((part) => part.trim()).join(". ") }, mode));
    }
  } finally {
    if (filmUrl) await dropVideoAddress(organizationId, post.id).catch(() => undefined);
    if (tokenBroken) await invalidate(organizationId, (tokenBroken as MetaError).message);
    if (mode === "live") {
      const { facebook, instagram: instagramOutcome, facebookStory, instagramStory, linkedin } = outcomes;
      const fbId = facebook?.ok ? facebook.id ?? null : post.facebookPostId;
      const igId = instagramOutcome?.ok ? instagramOutcome.id ?? null : post.instagramMediaId;
      const liId = linkedin?.ok ? linkedin.id ?? null : post.linkedInPostId;
      const fbStoryId = facebookStory?.ok ? facebookStory.id ?? null : post.storyFacebookId;
      const igStoryId = instagramStory?.ok ? instagramStory.id ?? null : post.storyInstagramId;
      // A post with a film has no stories (0.93.0), whatever its tick says.
      const storiesDone = !post.toStory || Boolean(film) || ((!post.toFacebook || fbStoryId) && (!post.toInstagram || igStoryId));
      const done = (!post.toFacebook || fbId) && (!post.toInstagram || igId) && (!post.toLinkedIn || liId) && storiesDone;
      const any = fbId || igId || liId || fbStoryId || igStoryId;
      const tried = Object.values(outcomes).some((outcome) => outcome && !outcome.cancelled);
      const errors = outcomeLines(outcomes, true).join(" ");
      await prisma.socialPost.updateMany({ where: { id: post.id, organizationId }, data: {
        status: done ? "published" : any ? "partial" : tried ? "failed" : "draft",
        facebookPostId: fbId, instagramMediaId: igId, linkedInPostId: liId, storyFacebookId: fbStoryId, storyInstagramId: igStoryId, lastError: errors || null,
        ...(done ? { publishedAt: new Date(), publishedById: actor.userId } : {}),
      } });
    }
  }
  // The newsletter goes on its own, whatever the channels did, and is reported beside them; at most once per post.
  let newsletter: Outcome | null = null;
  if (plan.withNewsletter && await begin("newsletter", "Köar nyhetsbrevet…")) {
    const { sendPostAsNewsletter } = await import("@/lib/mail/post-newsletter");
    newsletter = await sendPostAsNewsletter(actor, post, () => renderImage(organizationId, post, post.id)).catch(() => ({ ok: false, message: "Nyhetsbrevet kunde inte köas. Försök igen." }));
    await hooks.step("newsletter", newsletter.ok ? "done" : "failed", newsletter.message);
    await audit(actor, "meta_newsletter", `Inlägget (id ${post.id}) som nyhetsbrev: ${newsletter.ok ? "köat eller redan skickat" : "inte skickat"}.`);
  }
  const wasCancelled = stopped || Object.values(outcomes).some((outcome) => outcome?.cancelled);
  const where = listed(CHANNEL_KEYS.filter((key) => outcomes[key] && !outcomes[key]!.cancelled).map((key) => CHANNEL_NAME[key]));
  const okAll = Object.values(outcomes).every((outcome) => !outcome || outcome.ok);
  const message = wasCancelled ? (mode === "test" ? "Testpubliceringen avbröts." : "Publiceringen avbröts.")
    : mode === "test"
      ? (okAll ? `Testpubliceringen gick bra (${where}). Inget syns för andra.` : "Testpubliceringen gick inte hela vägen. Se vad som hände nedan.")
      : (okAll ? `Inlägget är publicerat på ${where}.` : "Inlägget kunde inte publiceras överallt. Se vad som hände nedan.") + (newsletter ? ` ${newsletter.message}` : "");
  if (mode === "test") await prisma.socialPost.updateMany({ where: { id: post.id, organizationId }, data: { testedAt: new Date(), testResult: outcomeLines(outcomes).join(" ").slice(0, 500) } });
  await audit(actor, mode === "live" ? "meta_publish" : "meta_test", `${mode === "live" ? "Publicerade" : "Testpublicerade"} inlägget (id ${post.id}) till ${where || "ingenstans"}: ${wasCancelled ? "avbrutet" : okAll ? "klart" : "delvis eller inte"}.`);
  if (outcomes.linkedin) await audit(actor, mode === "live" ? "linkedin_publish" : "linkedin_test", `${mode === "live" ? "Publicerade" : "Testpublicerade"} inlägget (id ${post.id}) till LinkedIn: ${outcomes.linkedin.ok ? "klart" : "inte"}.`);
  return { post: await getPost(organizationId, post.id), ...outcomes, newsletter, message, cancelled: wasCancelled };
}

// ---------- Publiceringens förlopp (2026-11-16) ----------

/** The runs in this server process, so the same post is never run twice at once (the stored steps say so to the page). */
const activeRuns = new Set<string>();

/**
 * Testpublicering and Publicera from the page (2026-11-15): every check is made at once (a refusal is the answer), then
 * the run goes on on the server by itself and keeps its steps with the post – the page shows them as they come, also after it
 * was closed and opened again. The answer is the post with its first steps.
 */
export async function startPublish(actor: Actor, id: string, mode: "test" | "live") {
  const { organizationId } = actor;
  const current = await prisma.socialPost.findFirst({ where: { id, organizationId }, select: { id: true, publishProgress: true } });
  if (!current) throw new ApiError(404, "Inlägget finns inte.");
  if (activeRuns.has(current.id) || progressOf(current.publishProgress)?.running) throw new ApiError(409, "Inlägget publiceras redan. Vänta tills det är klart.");
  activeRuns.add(current.id);
  let plan: PublishPlan;
  try { plan = await preparePublish(actor, current.id, mode, {}); } catch (error) { activeRuns.delete(current.id); throw error; }
  let progress: PublishProgress = initialProgress(mode, stepsOf(plan));
  await prisma.socialPost.updateMany({ where: { id: current.id, organizationId }, data: { publishProgress: progress as unknown as Prisma.InputJsonValue } });
  // Avbryt sets only cancelRequested (cancelPublish); every save keeps the stored value of it, in the same statement.
  const save = (next: PublishProgress) => prisma.$executeRaw`UPDATE "SocialPost" SET "publishProgress" = jsonb_set(${JSON.stringify(next)}::jsonb, '{cancelRequested}', COALESCE("publishProgress"->'cancelRequested', 'false'::jsonb)) WHERE "id" = ${current.id} AND "organizationId" = ${organizationId}`;
  const hooks: PublishHooks = {
    async step(key, status, detail = null) { progress = setStep(progress, key, status, detail); await save(progress).catch(() => undefined); },
    async cancelled() {
      const stored = await prisma.socialPost.findFirst({ where: { id: current.id, organizationId }, select: { publishProgress: true } }).catch(() => null);
      return progressOf(stored?.publishProgress)?.cancelRequested === true;
    },
  };
  void (async () => {
    let message: string;
    try {
      const result = await executePublish(plan, hooks);
      if (result.cancelled) { progress = cancelWaiting(progress); message = cancelSummary(progress); } else message = result.message;
    } catch (error) {
      message = error instanceof ApiError || error instanceof MetaError ? error.message : "Något gick fel under publiceringen. Kontrollera kanalerna innan du försöker igen.";
    }
    progress = finishProgress(progress, message);
    await save(progress).catch(() => undefined);
  })().catch(() => undefined).finally(() => activeRuns.delete(current.id));
  return getPost(organizationId, current.id);
}

/** Avbryt: the running run stops before its next step; what was already sent stays where it is (the run says what). */
export async function cancelPublish(actor: Actor, id: string) {
  const post = await postOf(actor.organizationId, id);
  if (!progressOf(post.publishProgress)?.running) throw new ApiError(409, "Inget publiceras just nu.");
  await prisma.$executeRaw`UPDATE "SocialPost" SET "publishProgress" = jsonb_set("publishProgress", '{cancelRequested}', 'true'::jsonb) WHERE "id" = ${post.id} AND "organizationId" = ${actor.organizationId} AND "publishProgress" IS NOT NULL`;
  await audit(actor, "meta_publish_cancel", `Avbröt publiceringen av inlägget (id ${post.id}).`);
  return getPost(actor.organizationId, post.id);
}

/** For the tests: the hash a key is stored as. */
export const imageKeyHashForTests = keyHash;
