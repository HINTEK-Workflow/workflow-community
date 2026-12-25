import { inflateRawSync } from "node:zlib";

/** One file inside a zip (docx, xlsx), unpacked; null when the buffer is no whole zip or has no such file. */
export function findEntry(buffer: Buffer, wanted: string): Buffer | null {
  // The central directory is found from the end-of-central-directory record.
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) return null;
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  for (let entry = 0; entry < count && offset + 46 <= buffer.length; entry++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) return null;
    const method = buffer.readUInt16LE(offset + 10);
    const compressed = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    if (name === wanted) {
      const localNameLength = buffer.readUInt16LE(localOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localNameLength + localExtraLength;
      const data = buffer.subarray(start, start + compressed);
      if (method === 0) return Buffer.from(data);
      if (method === 8) { try { return inflateRawSync(data, { maxOutputLength: 20_000_000 }); } catch { return null; } }
      return null;
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return null;
}

/** A Word or Excel file has its main part inside the zip; the name and the first two characters alone say nothing (granskningen 2026-12-23). */
const OFFICE_PART = { docx: "word/document.xml", xlsx: "xl/workbook.xml" } as const;
export function isOfficeFile(buffer: Buffer, kind: keyof typeof OFFICE_PART) {
  try { return Boolean(findEntry(buffer, OFFICE_PART[kind])?.length); } catch { return false; }
}
