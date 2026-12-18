/**
 * Skanna i telefonens app (2026-12-03): the camera view reads a QR code and follows only this server's own label
 * addresses – a round's `/r/<id>` and a place's `/p/<id>`, on the same origin as the page. Anything else (another site, a
 * query, a fragment, another path, a code that is not an address) is never followed; the view says "Koden hör inte till
 * Workflow". Pure, so the camera view and the tests read the same.
 */
export const SCAN_FOREIGN_TEXT = "Koden hör inte till Workflow";
export const SCAN_NO_CAMERA_TEXT = "Kameran är inte tillgänglig. Du kan också skanna med telefonens kamera.";
/** The scanner's own page (also the home screen shortcut Skanna). */
export const SCAN_VIEW_HREF = "/?view=scan";

const LABEL_PATH = /^\/(r|p)\/([A-Za-z0-9_-]{1,100})$/;

/** The label's path on this server (`/r/<id>` or `/p/<id>`), or null when the code must not be followed. */
export function workflowScanTarget(text: string, origin: string): string | null {
  const raw = text.trim();
  if (!raw || raw.length > 500 || !origin) return null;
  let url: URL;
  let own: URL;
  try {
    own = new URL(origin);
    // Only a whole address: a bare path or a word is no label of this server.
    url = new URL(raw);
  } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.origin !== own.origin || url.username || url.password) return null;
  if (url.search || url.hash) return null;
  const match = LABEL_PATH.exec(url.pathname);
  return match ? `/${match[1]}/${match[2]}` : null;
}
