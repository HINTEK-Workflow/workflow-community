import { NextResponse } from "next/server";
import { z } from "zod";
import { body, checkOrigin, failure, requireCloudWriteAccess, requireModule } from "@/lib/kfid/server";
import {
  addPostImage, campaignHosts, cancelPublish, choosePostFilm, createPost, DELETE_MANY_MAX, deletePost, deletePosts, getPost, listPostsInPeriod, listUndatedPosts, logoAvailability, metaView, movePostImage, POST_DRAFT_PAGE, postExtraImage, postFilmChoices, postImage,
  postVideoFile, postVideoUploadState, publishPost, removePostImage, removePostVideo, renderImage, setPostBackground, startPublish, storePostVideoPiece, updatePost,
} from "@/lib/meta/server";
import { ApiError } from "@/lib/kfid/server";
import { MAX_MEDIA_BYTES } from "@/lib/website/wp-client";
import { BodyTooLarge, readLimited, readLimitedUpload } from "@/lib/security/limited-body";
import { videoAnswer } from "@/lib/meta/post-video";
import { VIDEO_CHUNK_BYTES } from "@/lib/youtube/model";
import { VideoStoreError } from "@/lib/youtube/storage";
import { BODY_MAX, CAPTION_STORE_MAX, EXTRA_IMAGES_MAX, HASHTAG_STORE_MAX, HEADING_MAX, INSTAGRAM_TEXT_MAX, LINK_MAX } from "@/lib/meta/text";
import { linkedInView } from "@/lib/linkedin/server";
import { newsletterMailSchema } from "@/lib/mail/post-newsletter-mail";
import { actorOf, metaAdmin, metaRate, noStore } from "./meta";
import { keyAutoPublishSchema } from "@/lib/content-assignments/auto-publish";
import { pageRequest } from "@/lib/paged-list";
import { postPeriod } from "@/lib/schedule/period";

/**
 * Inlägg (2026-11-10): the company's posts for Facebook and Instagram – drafts, the picture, Testpublicering and Publicera.
 * The same checks as the connection (lib/api-handlers/meta.ts): the company's admin, Cloud, and on every change the app's
 * Origin, write access and the rate. Publicera and Testpublicering also need `confirm: true` (the page's confirmation card)
 * and the company's own switch for publishing (lib/meta/server.ts); nothing is ever posted any other way.
 */
/**
 * Även som nyhetsbrev (2026-11-12): only for a person with Utskick (the installation's superadmin) – null for everyone else, so
 * the page never shows the choice; the server refuses the tick, Publicera and the preview for them as well.
 */
async function newsletterView(userId: string) {
  const { mayMailNewsletter, newsletterRecipientCount } = await import("@/lib/mail/post-newsletter");
  if (!(await mayMailNewsletter(userId))) return null;
  return { recipients: await newsletterRecipientCount() };
}

const jpeg = (bytes: Buffer) => new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
const id = z.string().min(1).max(40);

/**
 * Film i inlägg (0.93.0): the film comes in pieces like the films under Filmer (lib/youtube/piece-upload.ts) – each piece the
 * request's raw body (application/octet-stream, at most 2 MB) with ?id=&upload=&offset=&total=&name=, and GET ?id=&upload= tells
 * how far an upload has come. A 409 or 404 for a piece carries `received`, so the page goes on from where the server is.
 */
const whole = (value: string | null) => (typeof value === "string" && /^\d{1,13}$/.test(value) ? Number(value) : NaN);
const PIECE_TYPE = /^\s*application\/octet-stream\s*(?:;|$)/i;
const pieceFailure = (error: unknown) => {
  if (error instanceof VideoStoreError)
    return NextResponse.json({ error: error.message, ...(error.received !== undefined ? { received: error.received } : {}) }, { status: error.status, headers: noStore });
  return failure(error);
};

export async function GET(request: Request) {
  try {
    const ctx = await metaAdmin();
    const url = new URL(request.url);
    const image = url.searchParams.get("image");
    if (image) {
      await metaRate(ctx, "read");
      // Fler bilder (2026-11-16): one of the post's extra pictures, the company's own post only.
      const extra = url.searchParams.get("extra");
      if (extra) {
        const bytes = await postExtraImage(ctx.organizationId, id.parse(image), id.parse(extra));
        if (!bytes) throw new ApiError(404, "Bilden finns inte.");
        return jpeg(Buffer.from(bytes));
      }
      return jpeg(await postImage(ctx.organizationId, id.parse(image)));
    }
    // Film i inlägg (0.93.0): how far the film's upload has come; the film itself for the editor's player; the company's films.
    const upload = url.searchParams.get("upload");
    if (upload) {
      await metaRate(ctx, "upload");
      try { return NextResponse.json(await postVideoUploadState(ctx.organizationId, id.parse(url.searchParams.get("id") ?? ""), upload), { headers: noStore }); }
      catch (error) { return pieceFailure(error); }
    }
    const video = url.searchParams.get("video");
    if (video) {
      await metaRate(ctx, "read");
      const file = await postVideoFile(ctx.organizationId, id.parse(video));
      if (!file) throw new ApiError(404, "Filmen finns inte.");
      return videoAnswer(ctx.organizationId, file.key, file.size, request.headers.get("range"), { "Cache-Control": "private, no-store" });
    }
    if (url.searchParams.get("films")) {
      await metaRate(ctx, "read");
      return NextResponse.json({ films: await postFilmChoices(ctx.organizationId) }, { headers: noStore });
    }
    // Publiceringens förlopp (2026-11-16): the post with its latest run's steps, asked while a run goes on.
    const progress = url.searchParams.get("progress");
    if (progress) return NextResponse.json({ post: await getPost(ctx.organizationId, id.parse(progress)) }, { headers: noStore });
    // Välj från webbplatsen: the newest pictures of the connected site's media library (shown through the app's own server).
    if (url.searchParams.get("media")) {
      await metaRate(ctx, "read");
      const { websiteMedia } = await import("@/lib/website/server");
      return NextResponse.json({ media: await websiteMedia(ctx.organizationId) }, { headers: noStore });
    }
    const one = url.searchParams.get("id");
    if (one) return NextResponse.json({ post: await getPost(ctx.organizationId, id.parse(one)) }, { headers: noStore });
    // Får publicera inlägg utan godkännande (2026-11-25; on each key under Kopplingar → API och MCP since 2026-12-01).
    if (url.searchParams.get("autopublish")) {
      await metaRate(ctx, "read");
      const { getAutoPublish } = await import("@/lib/content-assignments/server");
      return NextResponse.json(await getAutoPublish(ctx.organizationId), { headers: noStore });
    }
    // Visa fler (2026-12-06): further drafts without a time, a page at a time.
    if (url.searchParams.get("drafts") === "1") return NextResponse.json(await listUndatedPosts(ctx.organizationId, pageRequest(url.searchParams, POST_DRAFT_PAGE)), { headers: noStore });
    // The period the tree or the calendar shows (from–to, ISO; the current month when none is given), and the first drafts without a time.
    const period = postPeriod(url.searchParams.get("from"), url.searchParams.get("to"));
    const [dated, drafts, connection, linkedin, newsletter, logos] = await Promise.all([listPostsInPeriod(ctx.organizationId, period), listUndatedPosts(ctx.organizationId, pageRequest(null, POST_DRAFT_PAGE)),
      metaView(ctx.organizationId), linkedInView(ctx.organizationId), newsletterView(ctx.user.id), logoAvailability(ctx.organizationId)]);
    const seen = new Set(dated.map((post) => post.id));
    const posts = [...dated, ...drafts.posts.filter((post) => !seen.has(post.id))];
    // Kampanjlänkar (2026-11-16): the installation's own hosts, so the preview shows the links exactly as each channel gets them.
    return NextResponse.json({ posts, drafts: { next: drafts.next, total: drafts.total }, period: { from: period.from.toISOString(), to: period.to.toISOString() },
      connection, linkedin, newsletter, logos, campaignHosts: campaignHosts() }, { headers: noStore });
  } catch (error) {
    return failure(error);
  }
}

const fields = {
  heading: z.string().max(HEADING_MAX + 50).optional(), body: z.string().max(BODY_MAX + 50).optional(), caption: z.string().max(CAPTION_STORE_MAX + 100).optional(), hashtags: z.string().max(HASHTAG_STORE_MAX + 500).optional(),
  link: z.string().max(LINK_MAX).nullable().optional(), template: z.string().max(20).optional(), toFacebook: z.boolean().optional(), toInstagram: z.boolean().optional(), toLinkedIn: z.boolean().optional(),
  toNewsletter: z.boolean().optional(), newsletterMail: newsletterMailSchema.nullable().optional(), toStory: z.boolean().optional(),
  logoVariant: z.string().max(20).optional(), logoSize: z.string().max(20).optional(), logoPlate: z.string().max(20).nullable().optional(),
  // 0.67.0 (2026-11-16): Bara på Instagram, Kampanjlänkar and the AI disclosure.
  instagramText: z.string().max(INSTAGRAM_TEXT_MAX + 50).optional(), campaignLinks: z.boolean().optional(), aiGenerated: z.boolean().optional(),
};
const requestSchema = z.discriminatedUnion("action", [
  // Grupper (2026-12-01): a new post inside a group starts with the group's settings and joins it last.
  z.object({ action: z.literal("create"), groupId: id.optional(), ...fields }),
  z.object({ action: z.literal("update"), id, ...fields }),
  z.object({ action: z.literal("delete"), id }),
  // Ta bort markerade (2026-11-29): many at once, at most DELETE_MANY_MAX; the published ones are skipped and counted.
  z.object({ action: z.literal("delete-many"), ids: z.array(id).min(1).max(DELETE_MANY_MAX) }),
  // Film i inlägg (0.93.0): one of the company's films under Filmer, or remove the post's film.
  z.object({ action: z.literal("video-film"), id, filmId: id }),
  z.object({ action: z.literal("video-remove"), id }),
  // format story (2026-11-13): the 9:16 story picture.
  z.object({ action: z.literal("preview"), heading: z.string().max(HEADING_MAX + 50), body: z.string().max(BODY_MAX + 50), template: z.string().max(20), id: id.optional(), format: z.enum(["feed", "story"]).optional(),
    logoVariant: z.string().max(20).optional(), logoSize: z.string().max(20).optional(), logoPlate: z.string().max(20).nullable().optional() }),
  z.object({ action: z.literal("background"), id, url: z.string().trim().min(8).max(2000).nullable() }),
  // `background` (2026-11-16): the page's way – the checks now, the run on the server with its steps; without it the answer is the whole result.
  z.object({ action: z.literal("publish"), id, mode: z.enum(["test", "live"]), confirm: z.literal(true), background: z.boolean().optional() }),
  // Avbryt (2026-11-16): stops the running run before its next step.
  z.object({ action: z.literal("cancel-publish"), id }),
  // Fler bilder (2026-11-16): a picture of the site by its address, remove one, move one; a picture dragged to another's place moves
  // several steps at once (#84, 2026-12-20: no arrows).
  z.object({ action: z.literal("image-add"), id, url: z.string().trim().min(8).max(2000) }),
  z.object({ action: z.literal("image-remove"), id, imageId: id }),
  z.object({ action: z.literal("image-move"), id, imageId: id, step: z.number().int().min(-EXTRA_IMAGES_MAX).max(EXTRA_IMAGES_MAX).refine((value) => value !== 0) }),
  // Visa mejlet: the newsletter exactly as Publicera or the schedule would send it, and the recipients now.
  z.object({ action: z.literal("newsletter-preview"), id }),
  // Får publicera inlägg utan godkännande, on one key (Kopplingar → API och MCP, 2026-12-01); turning it on needs a fresh sign-in.
  z.object({ action: z.literal("autopublish-key"), rule: keyAutoPublishSchema }),
]);

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const ctx = await metaAdmin();
    // Film i inlägg (0.93.0): a piece of the post's film – the raw body, what it belongs to in the address.
    if (PIECE_TYPE.test(request.headers.get("content-type") ?? "")) {
      await metaRate(ctx, "upload");
      await requireCloudWriteAccess(ctx);
      requireModule(ctx, "web_posts");
      const query = new URL(request.url).searchParams;
      const postId = id.parse(query.get("id") ?? "");
      // Read with a ceiling: one piece of 2 MB, also without Content-Length.
      const bytes = await readLimited(request, VIDEO_CHUNK_BYTES).catch((error: unknown) => {
        if (error instanceof BodyTooLarge) throw new ApiError(413, "Delen är för stor. Ladda om sidan och försök igen.");
        throw error;
      });
      if (!bytes.byteLength) throw new ApiError(400, "Ingen fil skickades.");
      try {
        return NextResponse.json(await storePostVideoPiece(actorOf(ctx), postId, {
          upload: query.get("upload") ?? "", offset: whole(query.get("offset")), total: whole(query.get("total")), bytes, name: query.get("name") ?? "",
        }), { headers: noStore });
      } catch (error) { return pieceFailure(error); }
    }
    // Ladda upp en bakgrund: a picture file with the post's id.
    if ((request.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
      await metaRate(ctx, "change");
      await requireCloudWriteAccess(ctx);
      requireModule(ctx, "web_posts");
      // Read with a ceiling (säkerhetsgranskning 2026-11-20, L2): also an upload without Content-Length stops at the limit.
      const form = await readLimitedUpload(request, MAX_MEDIA_BYTES + 64 * 1024, { tooLarge: "Bilden är för stor (högst 10 MB).", notAForm: "Ingen bild skickades." });
      const file = form.get("file");
      const postId = id.parse(String(form.get("id") ?? ""));
      if (!(file instanceof File)) throw new ApiError(400, "Ingen bild skickades.");
      if (file.size > MAX_MEDIA_BYTES) throw new ApiError(413, "Bilden är för stor (högst 10 MB).");
      const picture = { bytes: new Uint8Array(await file.arrayBuffer()), type: file.type };
      // kind=extra (Fler bilder, 2026-11-16): one more picture of the post; otherwise the background.
      if (form.get("kind") === "extra") return NextResponse.json({ post: await addPostImage(actorOf(ctx), postId, picture) }, { headers: noStore });
      return NextResponse.json({ post: await setPostBackground(actorOf(ctx), postId, picture) }, { headers: noStore });
    }
    const input = requestSchema.parse(await body(request));
    await metaRate(ctx, input.action === "preview" || input.action === "newsletter-preview" ? "read" : input.action === "publish" ? "publish" : "change");
    if (input.action !== "preview" && input.action !== "newsletter-preview") await requireCloudWriteAccess(ctx);
    // Webb och inlägg (2026-11-20): nothing new while the module is off; a running publication can always be stopped.
    if (input.action !== "preview" && input.action !== "newsletter-preview" && input.action !== "cancel-publish") requireModule(ctx, "web_posts");
    const actor = actorOf(ctx);
    switch (input.action) {
      case "create": {
        const { action: _create, groupId, ...rest } = input; void _create;
        if (!groupId) return NextResponse.json({ post: await createPost(actor, rest) }, { headers: noStore });
        const { groupPostStart, joinGroup } = await import("@/lib/schedule/groups-server");
        const post = await createPost(actor, { ...(await groupPostStart(ctx.organizationId, groupId)), ...rest });
        await joinGroup(actor, post.id, groupId);
        return NextResponse.json({ post: await getPost(ctx.organizationId, post.id) }, { headers: noStore });
      }
      case "update": { const { action: _update, id: postId, ...rest } = input; void _update; return NextResponse.json({ post: await updatePost(actor, postId, rest) }, { headers: noStore }); }
      case "delete": return NextResponse.json(await deletePost(actor, input.id), { headers: noStore });
      case "delete-many": return NextResponse.json(await deletePosts(actor, input.ids), { headers: noStore });
      case "video-film": return NextResponse.json({ post: await choosePostFilm(actor, input.id, input.filmId) }, { headers: noStore });
      case "video-remove": return NextResponse.json({ post: await removePostVideo(actor, input.id) }, { headers: noStore });
      case "preview": return jpeg(await renderImage(ctx.organizationId, input, input.id ?? null, input.format ?? "feed"));
      case "background": return NextResponse.json({ post: await setPostBackground(actor, input.id, input.url ? { url: input.url } : null) }, { headers: noStore });
      // Publiceringens förlopp (2026-11-16): the checks now, the run on the server; the page follows it with ?progress=<id>.
      case "publish": return NextResponse.json(input.background ? { post: await startPublish(actor, input.id, input.mode) } : await publishPost(actor, input.id, input.mode), { headers: noStore });
      case "cancel-publish": return NextResponse.json({ post: await cancelPublish(actor, input.id) }, { headers: noStore });
      case "image-add": return NextResponse.json({ post: await addPostImage(actor, input.id, { url: input.url }) }, { headers: noStore });
      case "image-remove": return NextResponse.json({ post: await removePostImage(actor, input.id, input.imageId) }, { headers: noStore });
      case "image-move": return NextResponse.json({ post: await movePostImage(actor, input.id, input.imageId, input.step) }, { headers: noStore });
      case "autopublish-key": {
        // Never through a key or an agent: only a person in the app sets it.
        if (ctx.integration) throw new ApiError(403, "Inställningen ändras bara av en admin i Workflow.");
        if (input.rule.on) { const { requireFreshAuth } = await import("@/lib/auth/fresh-auth"); await requireFreshAuth(ctx.user.id, ctx.auth); }
        const { saveKeyAutoPublish } = await import("@/lib/content-assignments/server");
        return NextResponse.json(await saveKeyAutoPublish(actor, input.rule), { headers: noStore });
      }
      case "newsletter-preview": {
        const { previewPostNewsletter, requireNewsletterRight } = await import("@/lib/mail/post-newsletter");
        await requireNewsletterRight(actor.userId);
        const post = await getPost(ctx.organizationId, input.id);
        return NextResponse.json(await previewPostNewsletter(post, new Uint8Array(await postImage(ctx.organizationId, post.id))), { headers: noStore });
      }
    }
  } catch (error) {
    return failure(error);
  }
}
