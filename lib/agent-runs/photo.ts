// The photo of a run (ärende #71, 2026-12-14). "En bild sparas aldrig" still holds (docs/agent-design.md): the photo the person
// sent with the request is kept in this process's memory only, while the run works, and never written to the database – also not
// inside the saved provider list, where its place is marked. The run reads it in its model calls until the AI's reading of it stands as
// text in the conversation. A photo that already is on a work order is read again from there. When the photo is gone before it was
// read – the server was restarted – the run ends and asks for it again.
export type RunPhoto = {
  /** The message the photo came with; its key in the memory. */
  messageId: string;
  /** Its share of every model call's input, in tokens. */
  tokens: number;
  /** A new photo of the person's, which the person's own chat can save on a machine on Godkänn. */
  fresh: boolean;
  /** A photo already on a work order: its id, so it can be read again with the person's rights. */
  attachmentId: string | null;
};
/** What the run's saved state keeps: everything but the photo itself. `read`: the AI's reading stands in the conversation. */
export type RunPhotoState = RunPhoto & { read: boolean };

const KEEP_MS = 30 * 60_000;
const MAX_KEPT = 40;
type Held = Map<string, { dataUrl: string; until: number }>;
// On globalThis: the route and the worker may get a module of their own each in the same process.
const holder = globalThis as unknown as { __hintegoRunPhotos?: Held };
const held = (): Held => (holder.__hintegoRunPhotos ??= new Map());

const keyOf = (organizationId: string, messageId: string) => `${organizationId}:${messageId}`;
export function keepRunPhoto(organizationId: string, messageId: string, dataUrl: string, now = Date.now()) {
  const photos = held();
  for (const [key, photo] of photos) if (photo.until < now) photos.delete(key);
  photos.set(keyOf(organizationId, messageId), { dataUrl, until: now + KEEP_MS });
  while (photos.size > MAX_KEPT) photos.delete(photos.keys().next().value as string);
}
export function runPhotoData(organizationId: string, messageId: string, now = Date.now()): string | null {
  const photo = held().get(keyOf(organizationId, messageId));
  return photo && photo.until >= now ? photo.dataUrl : null;
}
export const dropRunPhoto = (organizationId: string, messageId: string) => { held().delete(keyOf(organizationId, messageId)); };

const isPhoto = (value: string) => value.startsWith("data:image/");
/** What stands where the photo was in a state that is saved. */
export const PHOTO_MARK = "workflow-photo:not-saved";
const walk = (value: unknown, change: (text: string) => string): unknown => typeof value === "string" ? change(value)
  : Array.isArray(value) ? value.map((item) => walk(item, change))
  : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, walk(item, change)])) : value;
/** The provider's list without the photo, for the database. */
export const withoutPhotos = <T>(value: T): T => walk(value, (text) => (isPhoto(text) ? PHOTO_MARK : text)) as T;
/** The saved list with the photo put back, for the next model call. */
export const withPhoto = <T>(value: T, dataUrl: string): T => walk(value, (text) => (text === PHOTO_MARK ? dataUrl : text)) as T;
export const missesPhoto = (value: unknown): boolean => JSON.stringify(value ?? null).includes(PHOTO_MARK);

/** A photo's state read from the run's saved state; anything that has not the right shape is no photo. */
export function readRunPhoto(saved: unknown): RunPhotoState | null {
  const row = (saved ?? {}) as Partial<RunPhotoState>;
  if (typeof row.messageId !== "string" || !row.messageId) return null;
  return { messageId: row.messageId, tokens: typeof row.tokens === "number" && row.tokens > 0 ? row.tokens : 0, fresh: row.fresh === true, attachmentId: typeof row.attachmentId === "string" ? row.attachmentId : null, read: row.read === true };
}
export const PHOTO_LOST_TEXT = "Bilden finns inte kvar, så arbetet kunde inte fortsätta med den. Skicka bilden igen.";
