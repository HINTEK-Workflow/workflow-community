import path from "node:path";
import { mkdir, writeFile, readFile, unlink, rename, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { env } from "@/lib/env";
import { ApiError } from "@/lib/kfid/errors";
const root = path.resolve(env.STORAGE_ROOT, "kfid");
/**
 * A key is a file name (uuid.ext) at the top, or in one folder of its own (folder/uuid.ext). A folder groups the files that go
 * together and are removed together (Mina ärenden, 2026-12-03: the pictures of one issue). Only lower-case letters, digits and
 * hyphens in a folder's name, one level deep, so a key can never leave the storage root.
 */
const FOLDER = /^[a-z0-9-]{1,64}$/;
const KEY = /^(?:[a-z0-9-]{1,64}\/)?[a-zA-Z0-9-]+\.[a-z0-9]+$/;
export function filePath(key: string) {
  if (!KEY.test(key))
    throw new Error("Invalid storage key");
  return path.join(root, key);
}
function folderPath(folder: string) {
  if (!FOLDER.test(folder)) throw new Error("Invalid storage folder");
  return path.join(root, folder);
}
export async function store(buffer: Uint8Array, extension: string) {
  await mkdir(root, { recursive: true });
  const key = `${randomUUID()}.${extension}`;
  await writeFile(filePath(key), buffer, { mode: 0o600 });
  return key;
}
/** A file that is gone answers 404 "Filen saknas.", not a general error (granskningen 2026-12-23); the key is logged so it can be traced. */
export async function read(key: string) {
  try { return await readFile(filePath(key)); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    console.warn("KFID stored file missing", JSON.stringify({ key }));
    throw new ApiError(404, "Filen saknas.");
  }
}
export async function remove(key: string) {
  await unlink(filePath(key)).catch(() => {});
}
/** Moves a stored file into a folder (made when missing) and gives its new key; a file already there keeps its key. */
export async function moveToFolder(key: string, folder: string) {
  const name = key.split("/").pop() ?? key;
  const next = `${folder}/${name}`;
  if (next === key) return key;
  await mkdir(folderPath(folder), { recursive: true });
  await rename(filePath(key), filePath(next));
  return next;
}
/** Removes a folder and everything in it; a missing folder is no error. */
export async function removeFolder(folder: string) {
  await rm(folderPath(folder), { recursive: true, force: true });
}
