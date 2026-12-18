/**
 * Film i inlägg (0.93.0): a small synthetic mp4 for the tests – only the boxes Workflow reads (ftyp, moov with mvhd and one trak per
 * track: tkhd, mdia/hdlr, minf/stbl/stsd) and an mdat of filler. Not a playable film; nothing here comes from a real one.
 */
export type FakeMp4 = { width: number; height: number; durationMs: number; video?: string; audio?: string | null; fastStart?: boolean; dataBytes?: number; turned?: boolean };

const ascii = (text: string) => new Uint8Array([...text].map((char) => char.charCodeAt(0)));
const u32 = (value: number) => { const out = new Uint8Array(4); new DataView(out.buffer).setUint32(0, value >>> 0); return out; };
const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0)); let at = 0; for (const part of parts) { out.set(part, at); at += part.byteLength; } return out; };
const box = (type: string, ...content: Uint8Array[]) => { const body = join(...content); return join(u32(body.byteLength + 8), ascii(type), body); };
const zeros = (length: number) => new Uint8Array(length);

function matrix(turned: boolean) {
  // a, b, u, c, d, v, x, y, w – a quarter turn has a = 0, b = 1, c = -1, d = 0.
  const values = turned ? [0, 0x10000, 0, -0x10000, 0, 0, 0, 0, 0x40000000] : [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
  return join(...values.map((value) => u32(value)));
}

function trak(handler: string, format: string, size?: { width: number; height: number; turned: boolean }) {
  const tkhd = box("tkhd", zeros(4), zeros(4), zeros(4), u32(1), zeros(4), zeros(4), zeros(8), zeros(8), matrix(size?.turned ?? false),
    u32((size?.width ?? 0) * 0x10000), u32((size?.height ?? 0) * 0x10000));
  const hdlr = box("hdlr", zeros(4), zeros(4), ascii(handler), zeros(12), zeros(1));
  const stsd = box("stsd", zeros(4), u32(1), box(format, zeros(8)));
  return box("trak", tkhd, box("mdia", hdlr, box("minf", box("stbl", stsd))));
}

export function fakeMp4(input: FakeMp4): Uint8Array {
  const timescale = 1000;
  const mvhd = box("mvhd", zeros(4), zeros(4), zeros(4), u32(timescale), u32(input.durationMs), zeros(80));
  const tracks = [trak("vide", input.video ?? "avc1", { width: input.turned ? input.height : input.width, height: input.turned ? input.width : input.height, turned: input.turned ?? false })];
  if (input.audio !== null) tracks.push(trak("soun", input.audio ?? "mp4a"));
  const moov = box("moov", mvhd, ...tracks);
  const mdat = box("mdat", new Uint8Array(input.dataBytes ?? 4096).fill(7));
  const ftyp = box("ftyp", ascii("isom"), zeros(4), ascii("isomavc1"));
  return input.fastStart === false ? join(ftyp, mdat, moov) : join(ftyp, moov, mdat);
}

/** Reads a part of bytes like the storage does (fewer at the end). */
export const reader = (bytes: Uint8Array) => async (start: number, length: number) => bytes.subarray(start, Math.min(bytes.byteLength, start + length));
