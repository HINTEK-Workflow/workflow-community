import assert from "node:assert/strict";
import test from "node:test";
import { facebookPageVideo, facebookReelFinish, facebookReelStart, facebookReelUpload, facebookVideoStateOf, metaErrorOf, type GraphRequest, type GraphTransport } from "../lib/meta/graph";
import { facebookLoginInstagram } from "../lib/meta/instagram";
import { initialProgress, cancelSummary, setStep } from "../lib/meta/progress";
import { deleteManyMessage, deleteManyQuestion, postProblem } from "../lib/meta/text";
import {
  facebookAsReel, INSTAGRAM_VIDEO_MAX_BYTES, parseMoov, rangeOf, readVideoMeta, videoChannelProblem, videoFileProblem, videoLength, videoMetaOf, videoShape, videoSummary, type VideoMeta,
} from "../lib/meta/video";
import { createPost, uploadVideo, videoStatus, type LinkedInAnswer, type LinkedInRequest, type LinkedInTransport } from "../lib/linkedin/api";
import { postContentHash } from "../lib/schedule/model";
import { POST_PUBLISHERS } from "../lib/schedule/channels";
import { fakeMp4, reader } from "./fake-mp4";

// Film i inlägg (0.93.0, 2026-11-28) and Ta bort markerade: reading an mp4's own boxes, Workflow's and each platform's
// limits, the requests to Facebook, Instagram and LinkedIn for a film, the steps, the approved content and the bulk messages.

const META: VideoMeta = { durationMs: 45_000, width: 1080, height: 1920, videoCodec: "h264", audioCodec: "aac", fastStart: true };
const MB = 1024 * 1024;

test("an mp4 is read by its boxes: length, size, codecs and fast start; a turned phone film is standing", async () => {
  const film = fakeMp4({ width: 1080, height: 1920, durationMs: 45_000 });
  assert.deepEqual(await readVideoMeta(reader(film), film.byteLength), META);
  const late = fakeMp4({ width: 1080, height: 1080, durationMs: 12_345, fastStart: false, audio: null });
  assert.deepEqual(await readVideoMeta(reader(late), late.byteLength), { durationMs: 12_345, width: 1080, height: 1080, videoCodec: "h264", audioCodec: null, fastStart: false });
  const turned = fakeMp4({ width: 720, height: 1280, durationMs: 5000, turned: true });
  const read = await readVideoMeta(reader(turned), turned.byteLength);
  assert.deepEqual([read?.width, read?.height], [720, 1280], "the matrix's quarter turn swaps the stored size");
  const hevc = fakeMp4({ width: 1080, height: 1920, durationMs: 5000, video: "hvc1", audio: "Opus" });
  assert.deepEqual([(await readVideoMeta(reader(hevc), hevc.byteLength))?.videoCodec, (await readVideoMeta(reader(hevc), hevc.byteLength))?.audioCodec], ["hevc", "Opus"]);
  assert.equal(await readVideoMeta(reader(new Uint8Array(64)), 64), null, "no ftyp, no film");
  assert.equal(await readVideoMeta(reader(film.subarray(0, 40)), 40), null, "a cut file is no film");
  assert.equal(parseMoov(new Uint8Array(8)), null);
});

test("Workflow takes mp4 with H.264 (and AAC), 9:16 or 1:1, 3 seconds to 30 minutes, at most 500 MB", () => {
  assert.equal(videoFileProblem(META, 10 * MB), null);
  assert.equal(videoFileProblem({ ...META, width: 1080, height: 1080, audioCodec: null }, 10 * MB), null, "square, without sound");
  assert.match(videoFileProblem(null, 1) ?? "", /kunde inte läsas/);
  assert.match(videoFileProblem({ ...META, videoCodec: "hevc" }, 1) ?? "", /H\.264/);
  assert.match(videoFileProblem({ ...META, audioCodec: "Opus" }, 1) ?? "", /AAC/);
  assert.match(videoFileProblem({ ...META, width: 1920, height: 1080 }, 1) ?? "", /stående 9:16 eller kvadratisk 1:1\. Den här är 1920 × 1080\./);
  assert.match(videoFileProblem({ ...META, durationMs: 2000 }, 1) ?? "", /minst 3 sekunder/);
  assert.match(videoFileProblem({ ...META, durationMs: 31 * 60_000 }, 1) ?? "", /högst 30 minuter/);
  assert.match(videoFileProblem(META, 501 * MB) ?? "", /högst 500 MB/);
  assert.equal(videoShape(1080, 1920), "portrait");
  assert.equal(videoShape(1088, 1920), "portrait", "a few pixels off still counts");
  assert.equal(videoShape(1080, 1350), null);
  assert.equal(videoMetaOf({ durationMs: 1, width: 2, height: 3 })?.fastStart, false);
  assert.equal(videoMetaOf("nonsense"), null);
});

test("each channel's own limits: Instagram 15 minutes, 300 MB, 1920 wide and fast start; LinkedIn at least 75 kB", () => {
  const all = { toFacebook: true, toInstagram: true, toLinkedIn: true };
  assert.equal(videoChannelProblem(all, META, 10 * MB), null);
  assert.match(videoChannelProblem(all, { ...META, durationMs: 16 * 60_000 }, 10 * MB) ?? "", /Instagram tar filmer på högst 15 minuter/);
  assert.equal(videoChannelProblem({ ...all, toInstagram: false }, { ...META, durationMs: 16 * 60_000 }, 10 * MB), null, "without Instagram, LinkedIn's 30 minutes");
  assert.match(videoChannelProblem(all, META, INSTAGRAM_VIDEO_MAX_BYTES + 1) ?? "", /300 MB/);
  assert.match(videoChannelProblem(all, { ...META, width: 2160, height: 3840 }, 10 * MB) ?? "", /1920 bildpunkter/);
  assert.match(videoChannelProblem(all, { ...META, fastStart: false }, 10 * MB) ?? "", /snabbstart/);
  assert.equal(videoChannelProblem({ ...all, toInstagram: false }, { ...META, fastStart: false }, 10 * MB), null);
  assert.match(videoChannelProblem(all, META, 10 * 1024) ?? "", /75 kB/);
  // A reel on Facebook only when standing, large enough and at most 90 seconds.
  assert.equal(facebookAsReel(META), true);
  assert.equal(facebookAsReel({ ...META, durationMs: 91_000 }), false);
  assert.equal(facebookAsReel({ ...META, width: 1080, height: 1080 }), false);
  assert.equal(facebookAsReel({ ...META, width: 360, height: 640 }), false);
  // postProblem names the film's problem as the reason Publicera is greyed.
  const post = { heading: "Film", body: "", caption: "Text", link: null, ...all };
  assert.equal(postProblem({ ...post, videoKey: "k.mp4", videoSize: 10 * MB, videoMeta: META }), null);
  assert.match(postProblem({ ...post, videoKey: "k.mp4", videoSize: 10 * MB, videoMeta: { ...META, fastStart: false } }) ?? "", /snabbstart/);
  assert.equal(postProblem({ ...post, heading: "", videoKey: "k.mp4", videoSize: 10 * MB, videoMeta: META }), "Skriv en rubrik till inlägget.");
  assert.equal(postProblem({ ...post, heading: "" }), "Skriv en rubrik till bilden.");
});

test("the editor's line about the film and the Range answers", () => {
  assert.equal(videoSummary(META, 12 * MB), "Stående 9:16 · 0:45 · 12 MB");
  assert.equal(videoSummary({ ...META, width: 1080, height: 1080, durationMs: 125_000 }, 300 * 1024), "Kvadratisk 1:1 · 2:05 · 300 kB");
  assert.equal(videoLength(600_000), "10:00");
  assert.equal(rangeOf(null, 100), null);
  assert.deepEqual(rangeOf("bytes=0-9", 100), { start: 0, end: 9 });
  assert.deepEqual(rangeOf("bytes=90-", 100), { start: 90, end: 99 });
  assert.deepEqual(rangeOf("bytes=-10", 100), { start: 90, end: 99 });
  assert.deepEqual(rangeOf("bytes=50-500", 100), { start: 50, end: 99 });
  assert.equal(rangeOf("bytes=100-", 100), "invalid");
  assert.equal(rangeOf("bytes=5-1", 100), "invalid");
  assert.equal(rangeOf("items=0-1", 100), "invalid");
});

function recording(answers: (request: GraphRequest) => unknown) {
  const requests: GraphRequest[] = [];
  const transport: GraphTransport = async (request) => { requests.push(request); return { status: 200, body: answers(request) }; };
  return { requests, transport };
}

test("Facebook: a reel is started, fetched by Meta from the address, and finished as PUBLISHED; another film is a page video", async () => {
  const page = { id: "111", token: "PAGE" };
  const { requests, transport } = recording((request) => (request.host === "rupload" ? { success: true } : request.params?.upload_phase === "start" ? { video_id: "999", upload_url: "https://rupload.facebook.com/video-upload/999" } : request.path.endsWith("/videos") ? { id: "555" } : { success: true }));
  assert.equal(await facebookReelStart(transport, page), "999");
  await facebookReelUpload(transport, page, "999", "https://app.example/api/meta/video/k");
  await facebookReelFinish(transport, page, "999", "Texten");
  assert.equal(await facebookPageVideo(transport, page, { fileUrl: "https://app.example/api/meta/video/k", description: "Texten", published: false }), "555");
  assert.deepEqual(requests[0], { method: "POST", path: "111/video_reels", params: { upload_phase: "start", access_token: "PAGE" } });
  assert.deepEqual(requests[1], { method: "POST", host: "rupload", path: "999", headers: { authorization: "OAuth PAGE", file_url: "https://app.example/api/meta/video/k" } });
  assert.deepEqual(requests[2].params, { upload_phase: "finish", video_id: "999", video_state: "PUBLISHED", description: "Texten", access_token: "PAGE" });
  assert.deepEqual(requests[3], { method: "POST", path: "111/videos", params: { file_url: "https://app.example/api/meta/video/k", description: "Texten", published: false, access_token: "PAGE" } });
  // The status of a video, and Meta's errors for a film.
  assert.equal(facebookVideoStateOf({ status: { video_status: "upload_complete" } }), "uploaded");
  assert.equal(facebookVideoStateOf({ status: { video_status: "processing", uploading_phase: { status: "complete" } } }), "processing");
  assert.equal(facebookVideoStateOf({ status: { video_status: "uploading", uploading_phase: { status: "in_progress" } } }), "uploading");
  assert.equal(facebookVideoStateOf({ status: { video_status: "upload_failed" } }), "error");
  assert.equal(facebookVideoStateOf(null), "uploading");
  assert.match(metaErrorOf(400, { code: 389 }).message, /kunde inte hämta filmen/);
  assert.match(metaErrorOf(400, { code: 100, error_subcode: 1363040 }).message, /godtog inte filmen/);
});

test("Instagram: a reel's container has media_type REELS, the film's address, the caption, share_to_feed and the AI disclosure", async () => {
  const { requests, transport } = recording(() => ({ id: "c1" }));
  const publisher = facebookLoginInstagram(transport);
  assert.equal(await publisher.createReel({ id: "178", token: "T" }, { videoUrl: "https://app.example/api/meta/video/k", caption: "Text", aiGenerated: true }), "c1");
  assert.deepEqual(requests[0], { method: "POST", path: "178/media", params: { media_type: "REELS", video_url: "https://app.example/api/meta/video/k", caption: "Text", share_to_feed: true, is_ai_generated: true, access_token: "T" } });
  await publisher.createReel({ id: "178", token: "T" }, { videoUrl: "https://app.example/v", caption: "" });
  assert.equal("is_ai_generated" in (requests[1].params ?? {}), false);
});

test("LinkedIn: the film is declared with its size, sent in LinkedIn's parts, finalized with the ETags in order and posted", async () => {
  const film = new Uint8Array(10_000).map((_, index) => index % 251);
  const seen: LinkedInRequest[] = [];
  const transport: LinkedInTransport = async (request): Promise<LinkedInAnswer> => {
    seen.push(request);
    if (request.url.endsWith("action=initializeUpload")) return { status: 200, headers: {}, body: { value: { video: "urn:li:video:C1", uploadToken: "tok", uploadInstructions: [
      { uploadUrl: "https://www.linkedin.com/dms-uploads/a/0", firstByte: 0, lastByte: 5999 }, { uploadUrl: "https://www.linkedin.com/dms-uploads/a/1", firstByte: 6000, lastByte: 9999 }] } } };
    if (request.method === "PUT") return { status: 200, headers: { etag: `"/etag-${request.url.slice(-1)}"` }, body: null };
    if (request.url.endsWith("action=finalizeUpload")) return { status: 200, headers: {}, body: null };
    if (request.url.includes("/rest/videos/")) return { status: 200, headers: {}, body: { status: "AVAILABLE" } };
    return { status: 201, headers: { "x-restli-id": "urn:li:share:1" }, body: null };
  };
  const parts: number[] = [];
  assert.equal(await uploadVideo(transport, "TOKEN", "urn:li:organization:5", film.byteLength, reader(film), async (index) => { parts.push(index); }), "urn:li:video:C1");
  assert.deepEqual(seen[0].json, { initializeUploadRequest: { owner: "urn:li:organization:5", fileSizeBytes: 10_000, uploadCaptions: false, uploadThumbnail: false } });
  assert.deepEqual([seen[1].bytes?.data.byteLength, seen[2].bytes?.data.byteLength], [6000, 4000], "each part as LinkedIn cut it");
  assert.equal(seen[1].bytes?.type, "application/octet-stream");
  assert.equal(seen[1].token, undefined, "the upload address takes no token");
  assert.deepEqual(seen[3].json, { finalizeUploadRequest: { video: "urn:li:video:C1", uploadToken: "tok", uploadedPartIds: ['"/etag-0"', '"/etag-1"'] } });
  assert.deepEqual(parts, [0, 1]);
  assert.equal(await videoStatus(transport, "TOKEN", "urn:li:video:C1"), "AVAILABLE");
  assert.equal(seen[4].url, "https://api.linkedin.com/rest/videos/urn%3Ali%3Avideo%3AC1");
  await createPost(transport, "TOKEN", { author: "urn:li:organization:5", commentary: "Text", video: { id: "urn:li:video:C1", title: "Rubrik" } });
  assert.deepEqual((seen[5].json as { content: unknown }).content, { media: { id: "urn:li:video:C1", title: "Rubrik" } });
  // An address that is not LinkedIn's own is never sent to.
  const evil: LinkedInTransport = async (request): Promise<LinkedInAnswer> => (request.url.endsWith("action=initializeUpload")
    ? { status: 200, headers: {}, body: { value: { video: "urn:li:video:C1", uploadToken: "", uploadInstructions: [{ uploadUrl: "https://evil.example/x", firstByte: 0, lastByte: 9 }] } } } : { status: 200, headers: {}, body: null });
  await assert.rejects(uploadVideo(evil, "T", "urn:li:person:x", 10, reader(film)), /inte är LinkedIns egen/);
});

test("the steps: a film is made ready instead of the picture; the stories and their channels are left out", () => {
  const progress = initialProgress("live", ["video", "instagram", "linkedin"]);
  assert.deepEqual(progress.steps.map((step) => step.key), ["video", "instagram", "linkedin"]);
  assert.deepEqual(initialProgress("live", ["facebook"]).steps.map((step) => step.key), ["image", "facebook"]);
  const stopped = { ...setStep(setStep(progress, "video", "done"), "instagram", "done"), steps: setStep(setStep(progress, "video", "done"), "instagram", "done").steps.map((step) => (step.key === "linkedin" ? { ...step, status: "cancelled" as const } : step)) };
  assert.equal(cancelSummary(stopped), "Publiceringen avbröts. Redan publicerat: Instagram – det ligger kvar. Inte skickat: LinkedIn.");
  const meta = POST_PUBLISHERS.find((publisher) => publisher.key === "meta")!;
  assert.deepEqual(meta.channels({ toFacebook: true, toInstagram: true, toStory: true, videoKey: "k.mp4" }), ["facebook", "instagram"]);
  assert.deepEqual(meta.channels({ toFacebook: true, toInstagram: false, toStory: true, videoKey: null }), ["facebook", "facebook_story"]);
});

test("the approved content: a new film asks for a new approval, a post without one keeps its old hash", () => {
  const post = { heading: "R", body: "", caption: "T", link: null, template: "color", toFacebook: true, toInstagram: false, backgroundSource: null, background: null };
  const before = postContentHash(post);
  assert.equal(postContentHash({ ...post, videoKey: null }), before);
  const one = postContentHash({ ...post, videoKey: "a.mp4" });
  assert.notEqual(one, before);
  assert.notEqual(postContentHash({ ...post, videoKey: "b.mp4" }), one);
});

test("Ta bort markerade: the question and the answer say how many were removed and how many were skipped", () => {
  assert.equal(deleteManyQuestion(3), "Ta bort 3 inlägg?");
  assert.deepEqual(deleteManyMessage(3, 0), { text: "3 inlägg togs bort.", error: false });
  assert.deepEqual(deleteManyMessage(1, 1), { text: "1 inlägg togs bort. 1 hoppades över eftersom det är publicerat eller publiceras just nu.", error: false });
  assert.deepEqual(deleteManyMessage(2, 4), { text: "2 inlägg togs bort. 4 hoppades över eftersom de är publicerade eller publiceras just nu.", error: false });
  assert.deepEqual(deleteManyMessage(0, 2), { text: "Inget inlägg togs bort. 2 hoppades över eftersom de är publicerade eller publiceras just nu.", error: true });
});
