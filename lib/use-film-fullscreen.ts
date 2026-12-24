"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";

/**
 * Full screen when the phone is turned (2026-12-23: "så fort man vrider på mobilen skall det vara helskärm"), one rule for both
 * film players: the landing pages' pop-up (ee/landing/ui/landing-film-player.tsx) and the demo's film (features/demo/demo-intro.tsx).
 * Turned on its side the film asks for the browser's full screen; when that is refused the film covers the visible page instead
 * (app/globals.css, the same media query). Turned back it leaves full screen, at the same second and still playing. A full screen the
 * person closed is not opened again until the phone is turned anew. Tablets and computers are never touched.
 *
 * What the browsers allow (read in the specification and in their source 2026-12-23):
 * - Android, Chrome: requestFullscreen without a tap, but only inside screen.orientation's own change event, not in an effect after it.
 * - iPhone, Safari: no requestFullscreen, only the video's own webkitEnterFullscreen. It needs a tap until the same element has been
 *   played by one (HTMLMediaElement::removeBehaviorRestrictionsAfterFirstUserGesture); after that it may open without. Hence `primed`
 *   below, and the first tap on a film that lies on its side opens it when the turn itself was refused.
 */

/** A phone on its side: low and wide. The same media query as the film rules in app/globals.css. */
export const PHONE_LYING = "(orientation: landscape) and (max-height: 520px)";
/** The short side of a phone's screen is at most this; a tablet's is longer. */
const PHONE_SHORT_SIDE = 520;
/** The iPhone's player slides back into the page for about this long; its file is not changed before that. */
const CLOSING_MS = 400;

/** The parts of a video element the rule uses, with Safari's own names. */
export type FilmElement = Pick<HTMLVideoElement, "paused" | "videoWidth" | "videoHeight" | "play"> & {
  requestFullscreen?: (options?: FullscreenOptions) => Promise<void> | void;
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
  webkitPresentationMode?: string;
};
export type FilmScreen = {
  lying: () => boolean;
  video: () => FilmElement | null;
  fullscreenElement: () => unknown;
  exitFullscreen: () => Promise<void> | void;
  later: (run: () => void, ms: number) => void;
};

/** Whether the phone lies on its side. The screen's own orientation first: in its change event the page may not have its new size yet. */
export function phoneLying(view: { screen: { width: number; height: number; orientation?: { type?: string } }; matchMedia: (query: string) => { matches: boolean } }): boolean {
  const { width, height, orientation } = view.screen;
  if (Math.min(width, height) > PHONE_SHORT_SIDE) return false;
  return orientation?.type ? orientation.type.startsWith("landscape") : view.matchMedia(PHONE_LYING).matches;
}

/** The rule itself, without React and the browser, so that it can be tested (tests/film-fullscreen.test.ts). */
export function filmFullscreen(screen: FilmScreen) {
  let lying = false;
  /** The person closed the full screen: not again until the phone is turned. */
  let closed = false;
  let inside = false;
  /** Asked for and not answered yet. */
  let entering = false;
  /** Asked for, but the phone was turned back before it opened. */
  let late = false;
  let leaving = false;
  /** The film was playing when the phone was turned back: an iPhone may pause it on the way. */
  let playOn = false;
  /** The iPhone's own player is open, or on its way back into the page. */
  let native = false;
  let waiting: (() => void) | null = null;

  const isInside = (video: FilmElement | null) => {
    if (!video) return false;
    // Safari calls picture-in-picture "displaying fullscreen" as well.
    return screen.fullscreenElement() === video || (video.webkitPresentationMode ? video.webkitPresentationMode === "fullscreen" : video.webkitDisplayingFullscreen === true);
  };
  const enter = () => {
    const video = screen.video();
    if (!video || entering || isInside(video) || video.webkitPresentationMode === "picture-in-picture") return;
    if (typeof video.requestFullscreen === "function") {
      entering = true;
      const refused = () => { entering = false; };
      try { void Promise.resolve(video.requestFullscreen({ navigationUI: "hide" })).catch(refused); } catch { refused(); }
      return;
    }
    // The iPhone opens a wide film only: before the film is loaded, or while the demo still has its upright version, loaded() asks again.
    if (typeof video.webkitEnterFullscreen !== "function" || video.videoWidth <= video.videoHeight) return;
    try { video.webkitEnterFullscreen(); entering = true; } catch { /* Needs a tap: the film covers the page, and the next tap on it opens it. */ }
  };
  const leave = () => {
    const video = screen.video();
    if (!video || !isInside(video)) return;
    leaving = true;
    playOn = !video.paused;
    if (screen.fullscreenElement() === video) { try { void Promise.resolve(screen.exitFullscreen()).catch(() => { leaving = false; }); } catch { leaving = false; } }
    else video.webkitExitFullscreen?.();
  };

  return {
    /** The phone may have been turned; called from every event that can tell, so it may come more than once per turn. */
    turned() {
      const now = screen.lying();
      const changed = now !== lying;
      lying = now;
      if (changed) { closed = false; late = !lying && entering; entering = false; }
      if (lying && !closed) enter();
      else if (!lying && changed) leave();
    },
    /** The film's full screen opened or closed, whoever did it. */
    changed() {
      const video = screen.video();
      const now = isInside(video);
      entering = false;
      // Opened and left again before the browser told of either: nothing is left to wait for.
      if (now === inside) { if (!now) leaving = false; return; }
      inside = now;
      if (now) {
        native = Boolean(video && typeof video.requestFullscreen !== "function");
        if (late && !leaving) leave();
        late = false;
        return;
      }
      if (leaving) {
        leaving = false;
        if (playOn && video?.paused) void Promise.resolve(video.play()).catch(() => undefined);
        // Turned on its side again before it had closed.
        if (lying && !closed) enter();
      } else if (lying) closed = true;
      if (native) screen.later(() => { native = false; const run = waiting; waiting = null; run?.(); }, CLOSING_MS);
    },
    /** A new film, or another version of it, is loaded: the turn may have come before it could be opened. */
    loaded() { if (lying && !closed) enter(); },
    /** A tap anywhere: a playing film is "played" by it, which lets an iPhone open it at the next turn without a tap. */
    primed() {
      const video = screen.video();
      if (video && !video.paused && typeof video.requestFullscreen !== "function") void Promise.resolve(video.play()).catch(() => undefined);
    },
    /** A tap on the film itself: opens the full screen the turn did not get. */
    tapped() { if (lying && !closed) enter(); },
    /** Runs `run` when the film is in the page, thus after the iPhone's own player has closed. Returns how to cancel it. */
    whenInPage(run: () => void): () => void {
      if (!native) { run(); return () => undefined; }
      waiting = run;
      return () => { if (waiting === run) waiting = null; };
    },
  };
}

export function useFilmFullscreen(video: RefObject<HTMLVideoElement | null>): { whenInPage: (run: () => void) => () => void } {
  const rule = useRef<ReturnType<typeof filmFullscreen> | null>(null);
  useEffect(() => {
    const film = filmFullscreen({
      lying: () => phoneLying(window),
      video: () => video.current,
      fullscreenElement: () => document.fullscreenElement ?? null,
      exitFullscreen: () => document.exitFullscreen(),
      later: (run, ms) => { window.setTimeout(run, ms); },
    });
    rule.current = film;
    const own = (run: () => void) => (event: Event) => { if (event.target === video.current) run(); };
    const loaded = own(film.loaded), tapped = own(film.tapped);
    const orientation = window.screen.orientation as ScreenOrientation | undefined;
    const media = window.matchMedia(PHONE_LYING);
    orientation?.addEventListener?.("change", film.turned);
    media.addEventListener("change", film.turned);
    // On the way down (capture): Safari's two events, loadedmetadata and the player's own taps do not all bubble up to the document.
    const events: [string, (event: Event) => void][] = [
      ["fullscreenchange", film.changed], ["webkitbeginfullscreen", film.changed], ["webkitendfullscreen", film.changed],
      ["loadedmetadata", loaded], ["touchend", film.primed], ["click", film.primed], ["click", tapped],
    ];
    for (const [name, run] of events) document.addEventListener(name, run, true);
    // Opened with the phone already on its side: the tap that opened the film still counts.
    film.turned();
    return () => {
      orientation?.removeEventListener?.("change", film.turned);
      media.removeEventListener("change", film.turned);
      for (const [name, run] of events) document.removeEventListener(name, run, true);
      rule.current = null;
    };
  }, [video]);
  const whenInPage = useCallback((run: () => void) => {
    if (rule.current) return rule.current.whenInPage(run);
    run();
    return () => undefined;
  }, []);
  return { whenInPage };
}
