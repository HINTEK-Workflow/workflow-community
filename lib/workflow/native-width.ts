import type { DetailLevel } from "./detail-level";

// The two width rules on their own (2026-12-13): the root layout reads them on every page through lib/workflow/first-frame.ts, so this
// file imports no code – native-mode.ts brings the form engine and zod, which made every public page and the login heavier.

/**
 * Visning 1 (2026-10-09, widened 2026-10-11): display level 1 "Enkel – app" draws Workflow like a phone's own app – lists like the phone's settings (rows with a coloured icon, a line of text and
 * a chevron), one thing per screen with Tillbaka at the top left, a start page of big tiles and a tab bar at the bottom.
 * It is mainly navigation: the same pages, forms, data, rules and permissions; the server decides every call. Every device
 * can choose it. On a phone (a window narrower than 640 px) it fills the window; on a wider screen (tablet, computer) the
 * same screens are drawn in an app column in the middle (appColumnFor), a frame only 560 px wide that holds the very same
 * app, so the screens, dialogs-as-screens and the tab bar are exactly the phone's. Level 2–3 are the ordinary pages.
 * Since 2026-10-22 (UX-granskningen A2) a phone always shows the app while signed in: its layout level is 1 whatever is
 * saved, and Visa mer / Visa allt raise only the content level (lib/workflow/detail-level.ts, displayLevelsFor), so the
 * `level` given here is the layout level. Pure, so the shell, the pages and the tests read the same.
 */
export const NATIVE_MAX_WIDTH = 640;

/**
 * The native look is on in a window of phone width at layout level 1 – the phone itself (always, A2) or the app column's
 * frame (which is 560 px wide). The width is the safe fallback (a width of 0 is not yet known).
 */
export function nativeModeFor(level: DetailLevel, width: number, phone = false, tabletApp = false): boolean {
  // A phone on its side keeps the app across the whole screen, not the narrow column (2026-10-13).
  // Surfplattans appvy (appkänslan, beslutad 2026-11-23): a tablet fills its window with the app too (`tabletApp`).
  return level === 1 && width > 0 && (width < NATIVE_MAX_WIDTH || phone || tabletApp);
}

/** Level 1 on a screen of 640 px or more: the app is drawn in the centred app column – on a computer, and on a tablet without `tabletApp`. */
export function appColumnFor(level: DetailLevel, width: number, phone = false, tabletApp = false): boolean {
  return level === 1 && width >= NATIVE_MAX_WIDTH && !phone && !tabletApp;
}
