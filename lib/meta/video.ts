/**
 * Film i inlägg (2026-11-28, built 2026-11-29 for 0.93.0), pure – shared by the page, the server and the tests.
 *
 * A post can have ONE film (mp4) instead of its pictures: a reel on Instagram and on the Facebook page, a video on LinkedIn. The
 * film is read on the server by its own boxes (ISO base media, no ffprobe): the length (mvhd), the picture's size and turn (tkhd),
 * the codecs (stsd) and whether the index (moov) comes before the data (mdat) – "fast start", which Instagram requires.
 *
 * The platforms' limits (their own documentation, read 2026-11-29):
 * - Instagram Reels (ig-user/media, reel specifications): MOV or MP4 with the moov atom at the front, H.264 or HEVC, AAC at most
 *   48 kHz, 3 seconds to 15 minutes, at most 300 MB, at most 1920 columns.
 * - Facebook Reels (Reels Publishing API): 9:16, at least 540 × 960, 3–90 seconds, H.264/H.265, AAC. Anything else goes to the
 *   page as an ordinary video (POST /{page-id}/videos).
 * - LinkedIn (Videos API): MP4, 3 seconds to 30 minutes, 75 KB to 500 MB.
 * Workflow itself takes mp4 with H.264 (and AAC when the film has sound), standing 9:16 or square 1:1.
 */
export type VideoMeta = {
  durationMs: number;
  width: number;
  height: number;
  /** "h264", "hevc", another four-letter code, or null when no picture track was found. */
  videoCodec: string | null;
  /** "aac", another code, or null for a film without sound. */
  audioCodec: string | null;
  /** The index (moov) comes before the data (mdat). */
  fastStart: boolean;
};

export const POST_VIDEO_MIN_MS = 3_000;
/** LinkedIn's longest; Instagram's is checked when Instagram is chosen. */
export const POST_VIDEO_MAX_MS = 30 * 60_000;
export const INSTAGRAM_VIDEO_MAX_MS = 15 * 60_000;
export const FACEBOOK_REEL_MAX_MS = 90_000;
/** LinkedIn's largest; Instagram's (300 MB) is checked when Instagram is chosen. */
export const POST_VIDEO_MAX_BYTES = 500 * 1024 * 1024;
export const INSTAGRAM_VIDEO_MAX_BYTES = 300 * 1024 * 1024;
export const LINKEDIN_VIDEO_MIN_BYTES = 75 * 1024;
export const INSTAGRAM_MAX_COLUMNS = 1920;
/** How much of the index Workflow reads at most (a 30-minute film's moov is a few MB). */
export const MOOV_MAX_BYTES = 64 * 1024 * 1024;

export const VIDEO_SHAPES = { portrait: 9 / 16, square: 1 } as const;
export type VideoShape = keyof typeof VIDEO_SHAPES;
const TOLERANCE = 0.02;

/** 9:16, 1:1 or null. Pure. */
export function videoShape(width: number, height: number): VideoShape | null {
  if (!(width > 0) || !(height > 0)) return null;
  const ratio = width / height;
  if (Math.abs(ratio - VIDEO_SHAPES.portrait) <= TOLERANCE) return "portrait";
  if (Math.abs(ratio - VIDEO_SHAPES.square) <= TOLERANCE) return "square";
  return null;
}

const mb = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;
const minutes = (ms: number) => `${Math.round(ms / 60_000)} minuter`;

/** Whether a stored value is a VideoMeta (the column is JSON). Pure. */
export function videoMetaOf(value: unknown): VideoMeta | null {
  const meta = value as Partial<VideoMeta> | null;
  if (!meta || typeof meta !== "object") return null;
  if (typeof meta.durationMs !== "number" || typeof meta.width !== "number" || typeof meta.height !== "number") return null;
  return { durationMs: meta.durationMs, width: meta.width, height: meta.height, videoCodec: typeof meta.videoCodec === "string" ? meta.videoCodec : null,
    audioCodec: typeof meta.audioCodec === "string" ? meta.audioCodec : null, fastStart: meta.fastStart === true };
}

/** Why Workflow does not take the film at all, or null (checked when it is uploaded or chosen). Pure. */
export function videoFileProblem(meta: VideoMeta | null, size: number): string | null {
  if (!meta) return "Filmen kunde inte läsas. Spara den som mp4 med H.264 och AAC och försök igen.";
  if (meta.videoCodec !== "h264") return "Filmen ska vara kodad med H.264. Exportera den igen som mp4 med H.264 och AAC.";
  if (meta.audioCodec && meta.audioCodec !== "aac") return "Ljudet i filmen ska vara AAC. Exportera den igen som mp4 med H.264 och AAC.";
  if (!videoShape(meta.width, meta.height)) return `Filmen ska vara stående 9:16 eller kvadratisk 1:1. Den här är ${meta.width} × ${meta.height}.`;
  if (meta.durationMs < POST_VIDEO_MIN_MS) return "Filmen måste vara minst 3 sekunder.";
  if (meta.durationMs > POST_VIDEO_MAX_MS) return `Filmen får vara högst ${minutes(POST_VIDEO_MAX_MS)}.`;
  if (size > POST_VIDEO_MAX_BYTES) return `Filmen får vara högst ${mb(POST_VIDEO_MAX_BYTES)}.`;
  return null;
}

export type VideoChannels = { toFacebook: boolean; toInstagram: boolean; toLinkedIn: boolean };

/** Why the film cannot go to a chosen channel, or null (checked before Publicera, Testpublicering and Schemalägg). Pure. */
export function videoChannelProblem(channels: VideoChannels, meta: VideoMeta | null, size: number): string | null {
  const file = videoFileProblem(meta, size);
  if (file || !meta) return file;
  if (channels.toInstagram) {
    if (meta.durationMs > INSTAGRAM_VIDEO_MAX_MS) return `Instagram tar filmer på högst ${minutes(INSTAGRAM_VIDEO_MAX_MS)}. Korta filmen eller välj bort Instagram.`;
    if (size > INSTAGRAM_VIDEO_MAX_BYTES) return `Instagram tar filmer på högst ${mb(INSTAGRAM_VIDEO_MAX_BYTES)}. Gör filmen mindre eller välj bort Instagram.`;
    if (meta.width > INSTAGRAM_MAX_COLUMNS) return `Instagram tar filmer som är högst ${INSTAGRAM_MAX_COLUMNS} bildpunkter breda. Den här är ${meta.width}.`;
    if (!meta.fastStart) return "Instagram vill att filmen är sparad för webben (snabbstart). Exportera den igen med det valet, eller välj bort Instagram.";
  }
  if (channels.toLinkedIn && size < LINKEDIN_VIDEO_MIN_BYTES) return "LinkedIn tar filmer på minst 75 kB.";
  return null;
}

/** Facebook: a reel when the film is standing 9:16, large enough and at most 90 seconds; otherwise an ordinary video on the page. Pure. */
export function facebookAsReel(meta: VideoMeta): boolean {
  return videoShape(meta.width, meta.height) === "portrait" && meta.width >= 540 && meta.height >= 960 && meta.durationMs >= POST_VIDEO_MIN_MS && meta.durationMs <= FACEBOOK_REEL_MAX_MS;
}

/** "0:45", "12:03". Pure. */
export function videoLength(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** One line about the film for the editor: "Stående 9:16 · 0:45 · 12 MB". Pure. */
export function videoSummary(meta: VideoMeta | null, size: number | null): string {
  const parts = [meta ? (videoShape(meta.width, meta.height) === "square" ? "Kvadratisk 1:1" : videoShape(meta.width, meta.height) === "portrait" ? "Stående 9:16" : `${meta.width} × ${meta.height}`) : null,
    meta ? videoLength(meta.durationMs) : null, size ? (size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} kB` : mb(size)) : null];
  return parts.filter(Boolean).join(" · ");
}

/** A Range header ("bytes=0-1023", "bytes=500-", "bytes=-500") within the size; null for the whole file. Pure. */
export function rangeOf(header: string | null, size: number): { start: number; end: number } | null | "invalid" {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return "invalid";
  let start: number; let end: number;
  if (!match[1]) { start = Math.max(0, size - Number(match[2])); end = size - 1; }
  else { start = Number(match[1]); end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1; }
  if (start > end || start >= size) return "invalid";
  return { start, end };
}

// ---------- reading an mp4 ----------

const u32 = (bytes: Uint8Array, at: number) => ((bytes[at]! << 24) >>> 0) + (bytes[at + 1]! << 16) + (bytes[at + 2]! << 8) + bytes[at + 3]!;
const i32 = (bytes: Uint8Array, at: number) => u32(bytes, at) | 0;
const u64 = (bytes: Uint8Array, at: number) => u32(bytes, at) * 2 ** 32 + u32(bytes, at + 4);
const fourcc = (bytes: Uint8Array, at: number) => String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!);

type Box = { type: string; start: number; end: number };
/** The boxes inside [from, to) of a buffer: each one's type and its content's start and end. Stops at a broken box. */
function boxes(bytes: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = u32(bytes, at);
    const type = fourcc(bytes, at + 4);
    let header = 8;
    if (size === 1) { if (at + 16 > to) break; size = u64(bytes, at + 8); header = 16; }
    else if (size === 0) size = to - at;
    if (size < header || at + size > to) break;
    out.push({ type, start: at + header, end: at + size });
    at += size;
  }
  return out;
}
const child = (bytes: Uint8Array, box: Box | undefined, type: string) => (box ? boxes(bytes, box.start, box.end).find((one) => one.type === type) : undefined);

const CODEC: Record<string, string> = { avc1: "h264", avc3: "h264", hvc1: "hevc", hev1: "hevc", mp4a: "aac" };

/** What the index (the content of moov) says. Pure; null when it does not say enough. */
export function parseMoov(moov: Uint8Array): Omit<VideoMeta, "fastStart"> | null {
  const top = boxes(moov, 0, moov.byteLength);
  const mvhd = top.find((box) => box.type === "mvhd");
  if (!mvhd || mvhd.end - mvhd.start < 20) return null;
  const v1 = moov[mvhd.start] === 1;
  const timescale = u32(moov, mvhd.start + (v1 ? 20 : 12));
  const duration = v1 ? u64(moov, mvhd.start + 24) : u32(moov, mvhd.start + 16);
  if (!timescale) return null;
  let width = 0; let height = 0; let videoCodec: string | null = null; let audioCodec: string | null = null;
  for (const trak of top.filter((box) => box.type === "trak")) {
    const mdia = child(moov, trak, "mdia");
    const hdlr = child(moov, mdia, "hdlr");
    const handler = hdlr && hdlr.end - hdlr.start >= 12 ? fourcc(moov, hdlr.start + 8) : "";
    const stsd = child(moov, child(moov, child(moov, mdia, "minf"), "stbl"), "stsd");
    const format = stsd && stsd.end - stsd.start >= 16 ? fourcc(moov, stsd.start + 12) : null;
    const codec = format ? CODEC[format] ?? format.trim() : null;
    if (handler === "vide" && !videoCodec) {
      videoCodec = codec;
      const tkhd = child(moov, trak, "tkhd");
      if (tkhd) {
        const t1 = moov[tkhd.start] === 1;
        const matrix = tkhd.start + (t1 ? 52 : 40);
        const sizeAt = tkhd.start + (t1 ? 88 : 76);
        if (sizeAt + 8 <= tkhd.end) {
          width = u32(moov, sizeAt) >>> 16;
          height = u32(moov, sizeAt + 4) >>> 16;
          // A film turned a quarter (a phone held upright): the matrix's a is 0 and b ±1, so the shown picture is the other way.
          if (i32(moov, matrix) === 0 && Math.abs(i32(moov, matrix + 4)) === 0x10000) [width, height] = [height, width];
        }
      }
    } else if (handler === "soun" && !audioCodec) audioCodec = codec;
  }
  return { durationMs: Math.round((duration / timescale) * 1000), width, height, videoCodec, audioCodec };
}

/**
 * Reads a stored film's top-level boxes through `read` (a piece of the file) and parses its index. Null when it is no ISO base
 * media file, the index is missing or larger than MOOV_MAX_BYTES.
 */
export async function readVideoMeta(read: (start: number, length: number) => Promise<Uint8Array>, size: number): Promise<VideoMeta | null> {
  let at = 0;
  let sawData = false;
  for (let guard = 0; at + 8 <= size && guard < 10_000; guard += 1) {
    const head = await read(at, Math.min(16, size - at));
    if (head.byteLength < 8) return null;
    let boxSize = u32(head, 0);
    const type = fourcc(head, 4);
    let header = 8;
    if (boxSize === 1) { if (head.byteLength < 16) return null; boxSize = u64(head, 8); header = 16; }
    else if (boxSize === 0) boxSize = size - at;
    if (boxSize < header || at + boxSize > size) return null;
    if (guard === 0 && type !== "ftyp") return null;
    if (type === "mdat") sawData = true;
    if (type === "moov") {
      const length = boxSize - header;
      if (length > MOOV_MAX_BYTES) return null;
      const parsed = parseMoov(await read(at + header, length));
      return parsed ? { ...parsed, fastStart: !sawData } : null;
    }
    at += boxSize;
  }
  return null;
}
