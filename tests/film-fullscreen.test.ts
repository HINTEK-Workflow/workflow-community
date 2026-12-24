import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { filmFullscreen, phoneLying, PHONE_LYING, type FilmElement } from "../lib/use-film-fullscreen";

// The film in full screen when the phone is turned (2026-12-23), the one rule for the landing pages' player and the demo's film.

const settle = () => new Promise<void>((resolve) => { setImmediate(resolve); });

/** A phone in memory. `android`: the page's Fullscreen API; else an iPhone, with the video's own full screen, open to a tap or a primed film. */
function phone({ android = true, allow = true }: { android?: boolean; allow?: boolean } = {}) {
  const state = { lying: false, allow, full: null as unknown, asked: 0, exits: 0, plays: 0, timers: [] as (() => void)[] };
  const video: FilmElement & { paused: boolean; videoWidth: number; videoHeight: number } = {
    paused: false, videoWidth: 1280, videoHeight: 720,
    play: async () => { state.plays += 1; video.paused = false; },
    ...(android ? {
      requestFullscreen: async () => { state.asked += 1; if (!state.allow) throw new TypeError("Permissions check failed"); await settle(); state.full = video; },
    } : {
      webkitDisplayingFullscreen: false,
      webkitEnterFullscreen: () => { state.asked += 1; if (!state.allow) throw new Error("InvalidStateError"); video.webkitDisplayingFullscreen = true; },
      webkitExitFullscreen: () => { state.exits += 1; video.webkitDisplayingFullscreen = false; },
    }),
  };
  const rule = filmFullscreen({
    lying: () => state.lying, video: () => video, fullscreenElement: () => state.full,
    exitFullscreen: async () => { state.exits += 1; state.full = null; }, later: (run) => { state.timers.push(run); },
  });
  const turn = async (lying: boolean) => { state.lying = lying; rule.turned(); await settle(); };
  /** The person closes it, with the player's own button or the phone's Bakåt. */
  const personCloses = () => { state.full = null; if (!android) video.webkitDisplayingFullscreen = false; rule.changed(); };
  return { state, video, rule, turn, personCloses };
}

test("turned on its side the film asks for full screen in the turning event itself; turned back it leaves it", async () => {
  const { state, video, rule, turn } = phone();
  rule.turned();
  assert.equal(state.asked, 0, "upright: nothing is asked for");
  state.lying = true;
  rule.turned();
  assert.equal(state.asked, 1, "before anything else has run: the browser allows it only inside the event");
  await settle();
  assert.equal(state.full, video);
  rule.changed();
  rule.turned();
  assert.equal(state.asked, 1, "a second event for the same turn asks for nothing");
  await turn(false);
  rule.changed();
  assert.equal(state.exits, 1);
  assert.equal(state.full, null);
  await turn(true);
  assert.equal(state.asked, 2, "and again at the next turn");
});

test("refused: nothing breaks, another event of the same turn may ask again, and so may a tap on the film", async () => {
  const { state, rule, turn } = phone({ allow: false });
  await turn(true);
  assert.equal(state.asked, 1);
  rule.turned();
  await settle();
  assert.equal(state.asked, 2, "the media query may come before the screen's own event, which is the one the browser allows");
  state.allow = true;
  rule.tapped();
  await settle();
  assert.equal(state.asked, 3);
  assert.ok(state.full);
});

test("closed by the person: not opened again until the phone is turned anew", async () => {
  for (const android of [true, false]) {
    const { state, rule, turn, personCloses } = phone({ android });
    await turn(true);
    rule.changed();
    personCloses();
    rule.turned(); rule.tapped(); rule.loaded();
    assert.equal(state.asked, 1, `stays closed (${android ? "Android" : "iPhone"})`);
    await turn(false);
    assert.equal(state.exits, 0, "nothing to leave");
    await turn(true);
    assert.equal(state.asked, 2, "a new turn opens it");
  }
});

test("turned back before the full screen had opened: it is left as soon as it opens", async () => {
  const { state, rule } = phone();
  state.lying = true; rule.turned();
  state.lying = false; rule.turned();
  await settle();
  assert.ok(state.full, "the browser opened it after all");
  rule.changed();
  assert.equal(state.exits, 1);

  // Opened and left before the browser told of either: the next turn is a turn like any other, and a close is the person's own.
  const quick = phone();
  await quick.turn(true);
  await quick.turn(false);
  quick.rule.changed();
  await quick.turn(true);
  quick.rule.changed();
  quick.personCloses();
  quick.rule.tapped();
  assert.equal(quick.state.asked, 2);
});

test("the film goes on playing when the phone is turned back, also when the player paused it; a paused film stays paused", async () => {
  for (const paused of [false, true]) {
    const { state, video, rule, turn } = phone({ android: false });
    await turn(true);
    rule.changed();
    video.paused = paused;
    await turn(false);
    video.paused = true;
    rule.changed();
    await settle();
    assert.equal(state.exits, 1);
    assert.equal(video.paused, paused);
  }
});

test("iPhone: a refused turn leaves it to the next tap; only a wide, loaded film; never out of picture-in-picture", async () => {
  const { state, video, rule, turn } = phone({ android: false, allow: false });
  await turn(true);
  assert.equal(video.webkitDisplayingFullscreen, false, "the film covers the page meanwhile (app/globals.css)");
  state.allow = true;
  rule.tapped();
  assert.equal(video.webkitDisplayingFullscreen, true);

  const demo = phone({ android: false });
  Object.assign(demo.video, { videoWidth: 864, videoHeight: 1080 });
  await demo.turn(true);
  assert.equal(demo.state.asked, 0, "the demo's upright version is changed for the wide one first");
  Object.assign(demo.video, { videoWidth: 1280, videoHeight: 720 });
  demo.rule.loaded();
  assert.equal(demo.state.asked, 1);

  const small = phone({ android: false });
  Object.assign(small.video, { webkitDisplayingFullscreen: true, webkitPresentationMode: "picture-in-picture" });
  await small.turn(true);
  await small.turn(false);
  assert.deepEqual([small.state.asked, small.state.exits], [0, 0]);
});

test("a tap primes a playing film on an iPhone only, and never starts a paused one", () => {
  const iphone = phone({ android: false });
  iphone.rule.primed();
  assert.equal(iphone.state.plays, 1);
  iphone.video.paused = true;
  iphone.rule.primed();
  assert.equal(iphone.state.plays, 1);
  const android = phone();
  android.rule.primed();
  assert.equal(android.state.plays, 0);
});

test("the demo changes its film's file only when the iPhone's own player has closed", async () => {
  const { state, rule, turn } = phone({ android: false });
  let runs = 0;
  rule.whenInPage(() => { runs += 1; });
  assert.equal(runs, 1, "in the page: at once");
  await turn(true);
  rule.changed();
  const cancel = rule.whenInPage(() => { runs += 10; });
  cancel();
  rule.whenInPage(() => { runs += 1; });
  assert.equal(runs, 1, "waits while it is open");
  await turn(false);
  rule.changed();
  state.timers.forEach((run) => run());
  assert.equal(runs, 2);
});

test("only a phone counts, by the screen's own orientation; a tablet or a computer never", () => {
  const view = (width: number, height: number, type?: string, matches = false) => ({ screen: { width, height, orientation: type ? { type } : undefined }, matchMedia: (query: string) => ({ matches: matches && query === PHONE_LYING }) });
  assert.equal(phoneLying(view(844, 390, "landscape-primary")), true);
  assert.equal(phoneLying(view(390, 844, "portrait-primary", true)), false, "the page's size may still be the old one in the event");
  assert.equal(phoneLying(view(390, 844, undefined, true)), true, "an older iPhone: the media query");
  assert.equal(phoneLying(view(1180, 820, "landscape-primary", true)), false, "a tablet");
  assert.equal(phoneLying(view(1920, 1080, "landscape-primary", true)), false, "a low window on a computer");
});

test("the demo's film uses the rule and its media query", async () => {
  const [demo, css] = await Promise.all(["features/demo/demo-intro.tsx", "app/globals.css"].map((file) => readFile(file, "utf8")));
  assert.match(demo, /useFilmFullscreen\(video\)/);
  assert.doesNotMatch(demo, /requestFullscreen|webkitEnterFullscreen/);
  assert.ok(css.includes(PHONE_LYING), "the same media query in the styles");
});
