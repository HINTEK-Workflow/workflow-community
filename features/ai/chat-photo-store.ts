"use client";

/**
 * Bilden på maskinen (#69, beslut 2026-12-11, punkt 5). A photo sent to the chat is never stored by the server. When the answer is
 * a card that offers to save the photo on the machine it creates, the browser keeps the file here – in memory only, for this page –
 * until the person approves the card; then the browser itself uploads it through the ordinary route for a part's pictures. Reload
 * the page and the photo is gone: the card then says so, and nothing was ever stored.
 */
const photos = new Map<string, File>();
const MAX_KEPT = 4;

/** Keeps the photo for the card (by the proposal's id); the oldest goes when there are more than a few. */
export function keepChatPhoto(proposalId: string, file: File) {
  photos.set(proposalId, file);
  while (photos.size > MAX_KEPT) photos.delete(photos.keys().next().value as string);
}
export const chatPhotoFor = (proposalId: string): File | null => photos.get(proposalId) ?? null;
export const dropChatPhoto = (proposalId: string) => { photos.delete(proposalId); };
