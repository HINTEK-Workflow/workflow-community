/**
 * Osparat arbete, samma regel för alla vägar ut (2026-10-09): a link, a breadcrumb, Hem in the bottom bar and the
 * back and forward buttons all ask the open editor or view before leaving. An editor that autosaves saves first and
 * lets the person go; one that cannot save asks with the in-app card. Browser-only module state, no React.
 */
type LeaveGuard = () => Promise<boolean>;
const guards = new Map<LeaveGuard, { saves: boolean }>();
/** Until when the way out that follows an answered Avbryt goes without a second question (see leaveWithoutAsking). */
let leavingUntil = 0;

/**
 * Registers a guard; the returned function removes it. `saves`: an editor that saves itself on the way out (a flush).
 * A guard that asks and gets "Kasta" calls leaveWithoutAsking(), so the page's other guards let the person go without a
 * second question (Spara-regeln, 2026-12-02: one question per way out, however many cards on the page are changed).
 */
export function registerLeaveGuard(guard: LeaveGuard, options: { saves?: boolean } = {}): () => void {
  // Something new to guard: an earlier Avbryt's moment of leaving without a question is over (2026-10-13 natt: a form
  // changed right after another one was cancelled could be left without the question).
  leavingUntil = 0;
  guards.set(guard, { saves: Boolean(options.saves) });
  return () => { guards.delete(guard); };
}

/**
 * True when every open editor and view lets the person leave (saved, or the person chose to leave without saving). The editors
 * that save themselves go first, so they save before any question; then the first changed form asks the one question.
 */
export async function confirmLeave(): Promise<boolean> {
  if (leavingWithoutAsking()) return true;
  const ordered = [...guards].sort(([, a], [, b]) => Number(b.saves) - Number(a.saves)).map(([guard]) => guard);
  for (const guard of ordered) {
    if (!(await guard().catch(() => false))) return false;
  }
  return true;
}

export const hasLeaveGuards = () => guards.size > 0;

/**
 * Avbryt (2026-10-13: "Avbryt frågar alltid när något är ändrat"): the person has just answered "Kasta" on the
 * page's own question, so the way out that follows – back(), the browser step the back guard keeps, a push – must not
 * ask again. Lasts a moment, long enough for the step back to happen.
 */
export function leaveWithoutAsking(ms = 1500) { leavingUntil = Date.now() + ms; }
export const leavingWithoutAsking = () => Date.now() < leavingUntil;
