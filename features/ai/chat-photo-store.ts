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
/** The person has decided the card: its photo is let go, also as the conversation's (the assignment is over). */
export const dropChatPhoto = (proposalId: string) => {
  const file = photos.get(proposalId);
  photos.delete(proposalId);
  if (file) for (const [conversationId, kept] of sent) if (kept === file) sent.delete(conversationId);
};

/**
 * Samma uppdrag (#71, 2026-12-14): the card may come a few messages after the photo, or from a run. The latest photo of each
 * conversation is therefore kept the same way – in memory, for this page – until a card that offers it has come and been decided.
 */
const sent = new Map<string, File>();
export function rememberSentPhoto(conversationId: string, file: File) {
  sent.delete(conversationId);
  sent.set(conversationId, file);
  while (sent.size > MAX_KEPT) sent.delete(sent.keys().next().value as string);
}
export const sentPhotoKept = (conversationId: string | null): boolean => Boolean(conversationId && sent.has(conversationId));
/** Gives the conversation's photo to every new card that offers to save it. */
export function offerSentPhoto(conversationId: string, proposals: readonly { id: string; kind: string; status: string; payload: unknown }[]) {
  const file = sent.get(conversationId);
  if (!file) return;
  for (const proposal of proposals) if (proposal.kind === "CARD" && proposal.status === "PENDING" && (proposal.payload as { photo?: unknown } | null)?.photo && !photos.has(proposal.id)) keepChatPhoto(proposal.id, file);
}
