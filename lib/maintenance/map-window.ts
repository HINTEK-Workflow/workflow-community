import type { ImageMap } from "./image-map";

/**
 * Ritytan i ett eget fönster (2026-12-10: "ritytan ska kunna lossas som ett eget fönster"): what the page and the window
 * of the same person say to each other, without a database and without the browser – shared by the tab
 * (features/maintenance/image-map/use-surface-window.ts) and the unit tests (tests/map-window.test.ts).
 *
 * The window is the same page of Workflow as the one it was opened from – the same address with one more word, `ritfonster=<token>` –
 * so the server checks the session, the company, the membership and the role exactly as for the page, and the map is read and saved
 * through the same API. Nothing is sent to the server by this protocol. The two talk over a BroadcastChannel named after the token
 * (same browser, same origin, only the two that know the token): one editor at a time. The window has the drawing; the page keeps a
 * copy of every step, so closing the window loses nothing, and the window goes on alone when the page is closed.
 */
export const MAP_WINDOW_PARAM = "ritfonster";
/** How many steps of Ångra follow the drawing from one window to the other. */
export const HANDOVER_STEPS = 30;

/** A new token for one window: 20 letters and digits. `random` gives numbers in [0, 1) (the tests give their own). */
export function newWindowToken(random: () => number = Math.random): string {
  let token = "";
  while (token.length < 20) token += Math.floor(random() * 36).toString(36);
  return token;
}
export const isWindowToken = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9]{8,40}$/.test(value);
export const windowChannelName = (token: string) => `workflow-bildkarta-${token}`;

/** The window's address: the page's own (path and query) with the token, and `also` (the tab the drawing is on). */
export function windowHref(pathname: string, search: string, token: string, also: Record<string, string> = {}): string {
  const params = new URLSearchParams(search);
  for (const [name, value] of Object.entries(also)) params.set(name, value);
  params.set(MAP_WINDOW_PARAM, token);
  return `${pathname}?${params}`;
}
/** The address without the token: the ordinary page, when the window cannot close itself. */
export function hrefWithoutWindow(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete(MAP_WINDOW_PARAM);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

type Steps = (ImageMap | null)[];
/**
 * - `hello` (window → page): the window is ready and asks for the drawing.
 * - `start` (page → window): the drawing as it is now, its floor and the latest steps of Ångra.
 * - `draft` (window → page): the drawing after every change, so the page always has the latest.
 * - `saved` (window → page): the window has saved this drawing, as this version.
 * - `bye` (window → page): the window is leaving. `return` and `closed` give the drawing back to the page (the latest `draft` is
 *   used when `map` is missing); `ended` says the editing was closed there (Stäng), so the page stops editing too.
 * - `return` (page → window): Ta tillbaka hit – the window answers `bye` and closes.
 * - `gone` (page → window): the page is leaving; the window goes on alone.
 */
export type WindowMessage =
  | { type: "hello" }
  | { type: "start"; map: ImageMap; floor: string; past: Steps; future: Steps }
  | { type: "draft"; map: ImageMap; floor: string }
  | { type: "saved"; map: ImageMap; version?: number }
  | { type: "bye"; reason: "return" | "closed" | "ended"; map: ImageMap | null; floor: string | null; past: Steps | null; future: Steps | null }
  | { type: "return" }
  | { type: "gone" };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
/** Shaped as a map (the server checks every field again when it is saved; this only keeps other things out of the editor). */
const isMap = (value: unknown): value is ImageMap => isObject(value) && isObject(value.background) && typeof value.background.kind === "string"
  && typeof value.aspect === "number" && Number.isFinite(value.aspect) && Array.isArray(value.elements) && value.elements.every(isObject)
  && (value.plan === undefined || value.plan === null || (isObject(value.plan) && Array.isArray(value.plan.walls)));
const isSteps = (value: unknown): value is Steps => Array.isArray(value) && value.every((step) => step === null || isMap(step));

/** A message from the other window, or null for anything else (the channel is the browser's, so nothing is taken on trust). */
export function readWindowMessage(data: unknown): WindowMessage | null {
  if (!isObject(data) || typeof data.type !== "string") return null;
  switch (data.type) {
    case "hello": case "return": case "gone": return { type: data.type };
    case "start": return isMap(data.map) && typeof data.floor === "string" && isSteps(data.past) && isSteps(data.future) ? { type: "start", map: data.map, floor: data.floor, past: data.past, future: data.future } : null;
    case "draft": return isMap(data.map) && typeof data.floor === "string" ? { type: "draft", map: data.map, floor: data.floor } : null;
    case "saved": return isMap(data.map) ? { type: "saved", map: data.map, ...(typeof data.version === "number" ? { version: data.version } : {}) } : null;
    case "bye": {
      if (data.reason !== "return" && data.reason !== "closed" && data.reason !== "ended") return null;
      const map = isMap(data.map) ? data.map : null;
      return { type: "bye", reason: data.reason, map, floor: typeof data.floor === "string" ? data.floor : null, past: map && isSteps(data.past) ? data.past : null, future: map && isSteps(data.future) ? data.future : null };
    }
    default: return null;
  }
}
/** The latest steps of Ångra that follow the drawing to the other window. */
export const handoverSteps = (steps: Steps, latestLast = true): Steps => latestLast ? steps.slice(-HANDOVER_STEPS) : steps.slice(0, HANDOVER_STEPS);

/**
 * The page's steps of Ångra when the drawing comes back: the window's own when it sent them, else the page's old ones and the drawing
 * as it was when it left (so one Ångra leads back to that).
 */
export function stepsAfterReturn(before: { map: ImageMap | null; past: Steps }, bye: { past: Steps | null; future: Steps | null }, returned: ImageMap | null): { past: Steps; future: Steps } {
  if (bye.past) return { past: bye.past, future: bye.future ?? [] };
  const changed = JSON.stringify(returned) !== JSON.stringify(before.map);
  return { past: changed ? [...before.past.slice(-99), before.map] : before.past, future: [] };
}
