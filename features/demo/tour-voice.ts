"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import voice from "./tour-voice.json";

// Läs upp i demons Rundtur (2026-11-30: "Går det lägga till röst på rundturen om man vill ha det, och bokstäverna markeras"):
// one sound file per step, made in advance with the films' voice and served from our own server (public/landing/demo-tour), with the
// time of every word, so the word being read is marked in the card. Off until the visitor presses Läs upp; then it stays on step by
// step until it is pressed again or the tour ends. Only in this page's memory, nothing is stored.
// A step whose text has changed since the sound was made is not read (its sound would say something else): make the sound again
// (the voice work folder rundtur-rost-2026-11-30, outside the repository).

export type TourVoiceStep = { src: string; text: string; duration: number; words: { w: string; start: number; end: number }[] };
const STEPS = (voice as { steps: TourVoiceStep[] }).steps;

/** The sound of a step, or null when there is none or its text is not the step's text word for word. */
export function tourVoiceFor(step: number | null, text: string | null): TourVoiceStep | null {
  if (step === null || text === null) return null;
  const entry = STEPS[step];
  return entry && entry.text === text && entry.words.length === text.split(/\s+/).length ? entry : null;
}

/** The word being read at `seconds`: the last word that has started (it stays marked in a pause), or -1 before the first. */
export function wordAt(words: { start: number; end: number }[], seconds: number): number {
  let at = -1;
  for (let index = 0; index < words.length; index++) { if (words[index].start <= seconds) at = index; else break; }
  return at;
}

const store = { on: false, listeners: new Set<() => void>() };
const setOn = (on: boolean) => { store.on = on; store.listeners.forEach((listener) => listener()); };
const subscribe = (listener: () => void) => { store.listeners.add(listener); return () => { store.listeners.delete(listener); }; };

export function useTourVoice(step: number | null, text: string | null) {
  const on = useSyncExternalStore(subscribe, () => store.on, () => false);
  const entry = tourVoiceFor(step, text);
  // The marked word belongs to one sound: another step's (or a stopped) reading marks nothing.
  const [reading, setReading] = useState<{ src: string; word: number } | null>(null);
  const word = on && entry && reading?.src === entry.src ? reading.word : -1;
  const audio = useRef<HTMLAudioElement | null>(null);
  // The tour ended: the reading stops and is off next time.
  useEffect(() => { if (step === null && store.on) setOn(false); }, [step]);
  useEffect(() => {
    if (!on || !entry) return;
    const element = new Audio(entry.src);
    audio.current = element;
    let frame = 0;
    const tick = () => { const at = wordAt(entry.words, element.currentTime); setReading((was) => was?.src === entry.src && was.word === at ? was : { src: entry.src, word: at }); if (!element.paused && !element.ended) frame = requestAnimationFrame(tick); };
    const start = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(tick); };
    const end = () => { cancelAnimationFrame(frame); setReading(null); };
    element.addEventListener("play", start);
    element.addEventListener("ended", end);
    // A browser that will not play (no sound allowed) leaves the text as it is; the button stays to try again.
    void element.play().catch(() => setOn(false));
    return () => { cancelAnimationFrame(frame); element.pause(); element.removeEventListener("play", start); element.removeEventListener("ended", end); audio.current = null; };
  }, [on, entry]);
  return { on, toggle: () => setOn(!store.on), word, available: entry !== null };
}
