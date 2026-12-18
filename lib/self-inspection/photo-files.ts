/**
 * Bildernas kontroller i den gemensamma bildväljaren (PhotoPicker, features/self-inspection/deviation-photos.tsx): the same file
 * types and size as the servers take (app/api/self-inspection/deviation-photos, app/api/maintenance/images, lib/operator/reports-server.ts:
 * JPG, PNG or WebP of at most 10 MB) – checked in the browser too, for Välj bilder and for pictures dragged onto the picker (#30,
 * 2026-12-04), so a file that would be refused is named at once instead of failing at the upload. Pure, shared by the page
 * and the tests.
 */

export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** The servers' limit (MAX_ATTACHMENT_BYTES in lib/workflow/attachment-file.ts, which is server-only). */
export const PHOTO_MAX_BYTES = 10_000_000;

type FileLike = { name: string; type: string; size: number };

const list = (names: string[]) => names.length === 1 ? `”${names[0]}”` : `${names.slice(0, -1).map((name) => `”${name}”`).join(", ")} och ”${names.at(-1)}”`;

/**
 * The files that may be added after those already chosen, at most `limit` in all, and one sentence about the rest: what is not a
 * picture, what is too large, and what did not fit. Empty `refused` when everything was taken.
 */
export function acceptPhotos<T extends FileLike>(incoming: readonly T[], current: number, limit: number): { accepted: T[]; refused: string } {
  const notImages = incoming.filter((file) => !(PHOTO_TYPES as readonly string[]).includes(file.type));
  const empty = incoming.filter((file) => !notImages.includes(file) && file.size === 0);
  const tooLarge = incoming.filter((file) => !notImages.includes(file) && file.size > PHOTO_MAX_BYTES);
  const fitting = incoming.filter((file) => !notImages.includes(file) && !empty.includes(file) && !tooLarge.includes(file));
  const room = Math.max(0, limit - current);
  const accepted = fitting.slice(0, room);
  const parts = [
    notImages.length ? `${list(notImages.map((file) => file.name))} går inte att lägga till. Bilder ska vara JPG, PNG eller WebP.` : "",
    tooLarge.length ? `${list(tooLarge.map((file) => file.name))} är större än 10 MB.` : "",
    empty.length ? `${list(empty.map((file) => file.name))} är ${empty.length === 1 ? "tom" : "tomma"}.` : "",
    fitting.length > accepted.length ? `Högst ${limit} bilder, så ${fitting.length - accepted.length} ${fitting.length - accepted.length === 1 ? "bild kom" : "bilder kom"} inte med.` : "",
  ].filter(Boolean);
  return { accepted, refused: parts.join(" ") };
}

/** Whether a drag carries files (a dragged text or link is not a picture to drop). */
export const dragHasFiles = (types: readonly string[] | DOMStringList | null | undefined) => Boolean(types && Array.from(types as ArrayLike<string>).includes("Files"));
