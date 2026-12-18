/**
 * Förslagen i en tom chatt (2026-12-12): never more than three at a time, so they always fit, and they change by
 * themselves: the next three after a while, and another three the next time the chat is opened. Pure, so it is tested without a browser.
 */
export const CHAT_SUGGESTIONS_SHOWN = 3;
/** How long three suggestions stand before the next three. They stand still while someone points at them or has them in focus. */
export const CHAT_SUGGESTIONS_MS = 12_000;

/** The suggestions of one turn: `size` in a row from the list, starting over at its end; a short list is shown as it is. */
export function suggestionsAt<T>(items: readonly T[], turn: number, size: number = CHAT_SUGGESTIONS_SHOWN): T[] {
  if (size <= 0) return [];
  if (items.length <= size) return [...items];
  const start = (Math.max(0, Math.trunc(turn)) * size) % items.length;
  return Array.from({ length: size }, (_, index) => items[(start + index) % items.length]);
}
