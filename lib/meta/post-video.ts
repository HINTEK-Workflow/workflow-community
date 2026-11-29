import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { readVideoRange, streamStoredVideo, storedVideoSize } from "@/lib/youtube/storage";
import { POST_VIDEO_MAX_BYTES, rangeOf, readVideoMeta, type VideoMeta } from "./video";

/**
 * Film i inlägg (0.93.0, 2026-11-29) on the server: the post's film file, what is read from it, and the short-lived public address
 * Instagram and Facebook fetch it from. The file lies in the company's own film folder (lib/youtube/storage.ts) under a random
 * name; the address is a random key whose hash is stored with the post (videoKeyHash), made just before a run and removed right
 * after (at most one hour) – only that file, no session, nothing else about the post or the company.
 */
const VIDEO_KEY_MS = 60 * 60_000;
const KEY = /^[A-Za-z0-9_-]{43}$/;
const keyHash = (key: string) => createHash("sha256").update(key).digest("hex");

/** The largest film a post takes here: LinkedIn's 500 MB, or the installation's own ceiling for films when it is lower. */
export const postVideoMaxBytes = () => Math.min(POST_VIDEO_MAX_BYTES, env.YOUTUBE_VIDEO_MAX_MB * 1024 * 1024);

/** What the stored film says about itself (lib/meta/video.ts), or null when it cannot be read. */
export async function storedVideoMeta(organizationId: string, key: string): Promise<{ meta: VideoMeta | null; size: number | null }> {
  const size = await storedVideoSize(organizationId, key);
  if (!size) return { meta: null, size: null };
  const meta = await readVideoMeta((start, length) => readVideoRange(organizationId, key, start, length), size).catch(() => null);
  return { meta, size };
}

/** The film as an answer, with Range for a player or a fetcher that asks for a part. */
export function videoAnswer(organizationId: string, key: string, size: number, rangeHeader: string | null, headers: Record<string, string>): Response {
  const range = rangeOf(rangeHeader, size);
  const base = { "Content-Type": "video/mp4", "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff", ...headers };
  if (range === "invalid") return new Response(null, { status: 416, headers: { ...base, "Content-Range": `bytes */${size}` } });
  if (!range) return new Response(streamStoredVideo(organizationId, key), { headers: { ...base, "Content-Length": String(size) } });
  return new Response(streamStoredVideo(organizationId, key, range), { status: 206, headers: { ...base, "Content-Length": String(range.end - range.start + 1), "Content-Range": `bytes ${range.start}-${range.end}/${size}` } });
}

/** The public address of the post's film for one run (Instagram's video_url, Facebook's file_url). */
export async function issueVideoAddress(organizationId: string, postId: string): Promise<string> {
  const key = randomBytes(32).toString("base64url");
  await prisma.socialPost.updateMany({ where: { id: postId, organizationId }, data: { videoKeyHash: keyHash(key), videoKeyExpiresAt: new Date(Date.now() + VIDEO_KEY_MS) } });
  return `${new URL(env.APP_URL).origin}/api/meta/video/${key}`;
}

export const dropVideoAddress = (organizationId: string, postId: string) =>
  prisma.socialPost.updateMany({ where: { id: postId, organizationId }, data: { videoKeyHash: null, videoKeyExpiresAt: null } });

/** The film behind a public key while it is valid, or null. */
export async function publicPostVideo(key: string): Promise<{ organizationId: string; videoKey: string; size: number } | null> {
  if (!KEY.test(key)) return null;
  const post = await prisma.socialPost.findFirst({ where: { videoKeyHash: keyHash(key) }, select: { organizationId: true, videoKey: true, videoKeyExpiresAt: true } });
  if (!post?.videoKey || !post.videoKeyExpiresAt || post.videoKeyExpiresAt.getTime() < Date.now()) return null;
  const size = await storedVideoSize(post.organizationId, post.videoKey);
  return size ? { organizationId: post.organizationId, videoKey: post.videoKey, size } : null;
}

/** For the tests: the hash a key is stored as. */
export const videoKeyHashForTests = keyHash;
