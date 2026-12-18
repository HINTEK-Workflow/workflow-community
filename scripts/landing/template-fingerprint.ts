import { createHash } from "node:crypto";
/** A short mark of a template's content, so a changed template without new pictures is found by the tests. */
export const templateFingerprint = (document: unknown) => createHash("sha256").update(JSON.stringify(document)).digest("hex").slice(0, 16);
