/**
 * The menus' widths in pixels (components/sub-menu-width.tsx): where they start, how far the text may widen the sub-menu by itself
 * and how far the person may drag each. The sub-menu never takes more than 55 % of the window and the main menu 40 %, so the page
 * beside keeps its room. Dragged narrower than FOLD_AT and let go, a menu folds to its rail of icons; dragged out of the rail past
 * it, the menu opens again (2026-12-15: "Tillåt submenyn och huvudmenyn minimera och expandera större omgång"). Pure.
 */
export const MENU_WIDTH = { start: 320, min: 200, textMax: 440, max: 720 } as const;
export const MAIN_MENU_WIDTH = { start: 256, min: 200, max: 420 } as const;
export const FOLD_AT = 150;

const room = (windowWidth: number) => Math.max(MENU_WIDTH.min, Math.floor(windowWidth * 0.55));
const mainRoom = (windowWidth: number) => Math.max(MAIN_MENU_WIDTH.min, Math.floor(windowWidth * 0.4));

/** A width the person chose, inside the limits. */
export const clampMenuWidth = (width: number, windowWidth: number) => Math.round(Math.min(Math.max(width, MENU_WIDTH.min), MENU_WIDTH.max, room(windowWidth)));
export const clampMainMenuWidth = (width: number, windowWidth: number) => Math.round(Math.min(Math.max(width, MAIN_MENU_WIDTH.min), MAIN_MENU_WIDTH.max, mainRoom(windowWidth)));

/** Where a drag ends: narrower than FOLD_AT folds the menu, anything else is a width. */
export const foldsAt = (dragged: number) => dragged < FOLD_AT;

/** The width the text asks for: what is missing is added, up to the text's own limit; it never shrinks by itself. */
export function grownMenuWidth(current: number, missing: number, windowWidth: number) {
  if (!(missing > 0)) return current;
  return Math.max(current, Math.min(Math.ceil(current + missing + 1), MENU_WIDTH.textMax, room(windowWidth)));
}

/** What is stored on the device; anything strange reads as no choice. */
export function parseMenuWidth(raw: string | null | undefined, limits: { min: number; max: number } = MENU_WIDTH): number | null {
  const value = Number(raw);
  return raw && Number.isFinite(value) && value >= limits.min && value <= limits.max ? Math.round(value) : null;
}
