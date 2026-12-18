"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ImageMap } from "@/lib/maintenance/image-map";
import { isWindowToken, newWindowToken, readWindowMessage, windowChannelName, windowHref, type WindowMessage } from "@/lib/maintenance/map-window";

/**
 * Ritytan i ett eget fönster (2026-12-10), the browser's side of lib/maintenance/map-window.ts: the page that opens the
 * window (usePageSide) and the window itself (useWindowSide). The window is this same page of Workflow with `ritfonster=<token>` in
 * its address, so it is the server's ordinary checks that let it in and the ordinary API that it reads and saves through; the two
 * windows only tell each other about the drawing that is not saved yet, over a BroadcastChannel that only they know the name of.
 */
type Bye = Extract<WindowMessage, { type: "bye" }>;
type Start = Omit<Extract<WindowMessage, { type: "start" }>, "type">;

const channelOf = (token: string): BroadcastChannel | null => {
  try { return typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(windowChannelName(token)); } catch { return null; }
};
const post = (channel: BroadcastChannel | null, message: WindowMessage) => { try { channel?.postMessage(message); } catch { /* The other window simply misses it; the page keeps the latest drawing it was sent. */ } };

/**
 * The page's side. `open` opens the window and hands it what `start` gives when it asks; while `away` the page shows that the
 * drawing is in its own window. `onDraft` gets every step the window takes, `onSaved` when it has saved, and `onBye` when it gives
 * the drawing back or is closed (`closed` without a map: use the latest draft). When the page itself goes, the window is told to
 * go on alone.
 */
export function usePageSide({ start, onDraft, onSaved, onBye }: {
  start: () => Start | null; onDraft: (map: ImageMap, floor: string) => void; onSaved: (map: ImageMap, version?: number) => void; onBye: (bye: Bye) => void;
}) {
  const [away, setAway] = useState(false);
  const link = useRef<{ channel: BroadcastChannel; popup: Window; poll: number; recall: number | null } | null>(null);
  const handlers = useRef({ start, onDraft, onSaved, onBye });
  useEffect(() => { handlers.current = { start, onDraft, onSaved, onBye }; });

  const finish = useCallback((bye: Bye | null) => {
    const now = link.current;
    if (!now) return;
    link.current = null;
    window.clearInterval(now.poll);
    if (now.recall !== null) window.clearTimeout(now.recall);
    now.channel.close();
    setAway(false);
    if (bye) handlers.current.onBye(bye);
  }, []);

  /** `also`: words the window's address must have besides the page's own (the tab the drawing is on). */
  const open = useCallback((also: Record<string, string> = {}): "opened" | "blocked" | "unsupported" => {
    if (link.current) { link.current.popup.focus(); return "opened"; }
    const token = newWindowToken();
    const channel = channelOf(token);
    if (!channel) return "unsupported";
    const popup = window.open(windowHref(window.location.pathname, window.location.search, token, also), `bildkarta-${token}`, "popup=yes,width=1440,height=900");
    if (!popup) { channel.close(); return "blocked"; }
    channel.onmessage = (event: MessageEvent) => {
      const message = readWindowMessage(event.data);
      if (!message) return;
      if (message.type === "hello") { const first = handlers.current.start(); if (first) post(channel, { type: "start", ...first }); }
      else if (message.type === "draft") handlers.current.onDraft(message.map, message.floor);
      else if (message.type === "saved") handlers.current.onSaved(message.map, message.version);
      else if (message.type === "bye") finish(message);
    };
    // The window closed without a word (the message was lost): the page goes on with the latest drawing it was sent.
    const poll = window.setInterval(() => { if (popup.closed) finish({ type: "bye", reason: "closed", map: null, floor: null, past: null, future: null }); }, 700);
    link.current = { channel, popup, poll, recall: null };
    setAway(true);
    return "opened";
  }, [finish]);

  /** Visa fönstret. */
  const focus = useCallback(() => { link.current?.popup.focus(); }, []);
  /** Ta tillbaka hit: the window answers and closes; when it does not answer it is closed and the latest draft is used. */
  const recall = useCallback(() => {
    const now = link.current;
    if (!now) return;
    post(now.channel, { type: "return" });
    if (now.recall !== null) window.clearTimeout(now.recall);
    now.recall = window.setTimeout(() => {
      try { now.popup.close(); } catch { /* already gone */ }
      finish({ type: "bye", reason: "closed", map: null, floor: null, past: null, future: null });
    }, 1200);
  }, [finish]);

  // The page leaves (another node, another page, the tab closed): the window is told and goes on alone with the drawing it has.
  useEffect(() => {
    const leave = () => { const now = link.current; if (now) post(now.channel, { type: "gone" }); };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      const now = link.current;
      if (!now) return;
      leave();
      link.current = null;
      window.clearInterval(now.poll);
      if (now.recall !== null) window.clearTimeout(now.recall);
      now.channel.close();
    };
  }, []);

  return { away, open, focus, recall };
}

/**
 * The window's side, for a `token` from the address (null on the ordinary page: then nothing here runs). `state`: `waiting` until the
 * page has handed over the drawing (`onStart`), then `linked`; `alone` when no page answers or the page has left – the window then
 * works as an editor of its own. `send` tells the page about a step, a save or the leave; closing the window says `bye` by itself.
 */
export function useWindowSide(token: string | null, { onStart, onReturn, lastWords }: {
  onStart: (start: Start) => void; onReturn: () => void;
  /** What the window has when it is closed: the drawing and the steps of Ångra, or null when there is nothing to give back. */
  lastWords: () => Omit<Bye, "type" | "reason"> | null;
}) {
  const valid = isWindowToken(token) ? token : null;
  const [state, setState] = useState<"waiting" | "linked" | "alone">("waiting");
  const channel = useRef<BroadcastChannel | null>(null);
  const linked = useRef(false);
  const handlers = useRef({ onStart, onReturn, lastWords });
  useEffect(() => { handlers.current = { onStart, onReturn, lastWords }; });

  /**
   * Says bye and lets go of the page: `return` gives the drawing back (Tillbaka till sidan), `ended` says the editing was closed
   * here (Stäng), so the page stops editing too. After it, closing the window says nothing more.
   */
  const leave = useCallback((reason: "return" | "ended") => {
    if (!linked.current) return;
    const words = reason === "return" ? handlers.current.lastWords() : null;
    post(channel.current, { type: "bye", reason, map: null, floor: null, past: null, future: null, ...words });
    linked.current = false;
  }, []);

  useEffect(() => {
    if (!valid) return;
    const own = channelOf(valid);
    channel.current = own;
    linked.current = false;
    if (!own) return;
    own.onmessage = (event: MessageEvent) => {
      const message = readWindowMessage(event.data);
      if (!message) return;
      if (message.type === "start") { if (!linked.current) { linked.current = true; setState("linked"); handlers.current.onStart(message); } }
      else if (message.type === "return") { leave("return"); handlers.current.onReturn(); }
      else if (message.type === "gone") { linked.current = false; setState("alone"); }
    };
    // Ask until the page answers; without an answer (the page is closed, or the address was opened by hand) the window is on its own.
    let asked = 0;
    const ask = window.setInterval(() => {
      if (linked.current) { window.clearInterval(ask); return; }
      asked += 1;
      if (asked > 6) { window.clearInterval(ask); setState((current) => current === "waiting" ? "alone" : current); return; }
      post(own, { type: "hello" });
    }, 350);
    post(own, { type: "hello" });
    // Closing the window (or loading it again) gives the drawing back with the steps of Ångra.
    const closing = () => {
      if (!linked.current) return;
      const words = handlers.current.lastWords();
      if (words) post(own, { type: "bye", reason: "closed", ...words });
    };
    window.addEventListener("pagehide", closing);
    return () => { window.clearInterval(ask); window.removeEventListener("pagehide", closing); own.close(); channel.current = null; };
  }, [valid, leave]);

  const send = useCallback((message: WindowMessage) => { if (linked.current) post(channel.current, message); }, []);
  // A browser without BroadcastChannel has no page to talk to: the window is on its own from the start.
  const reachable = typeof BroadcastChannel !== "undefined";
  return { inWindow: Boolean(valid), state: valid && reachable ? state : "alone" as const, send, leave };
}
