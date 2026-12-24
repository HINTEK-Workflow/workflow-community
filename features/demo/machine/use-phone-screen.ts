"use client";

import { useSyncExternalStore } from "react";
import { PHONE_LYING } from "@/lib/use-film-fullscreen";

const watch = (query: string) => ({
  subscribe: (notify: () => void) => {
    const media = window.matchMedia(query);
    media.addEventListener("change", notify);
    return () => media.removeEventListener("change", notify);
  },
  read: () => window.matchMedia(query).matches,
});
const phoneQuery = watch("(max-width: 767px)");
// A computer-wide screen (1024 px and up), the same break as the side menu. 2026-11-30: "maskin skall inte alls visas i mobil
// eller padda" – the machine connection's three windows are a computer's demo; a phone or tablet sees only the Demo page's start.
const computerQuery = watch("(min-width: 1024px)");

// A phone on its side: low and wide, the same break as the landing film player's (app/globals.css, .landing-film-dialog).
const lyingQuery = watch(PHONE_LYING);

/** A phone-wide screen (under 768 px). The PLC simulator is a computer's tool (2026-11-08): on a phone the demo says so instead of opening it. */
export const PHONE_SIMULATOR_TEXT = "PLC-simulatorn behöver en större skärm. Öppna demot på en dator för att prova den.";
export const usePhoneScreen = () => useSyncExternalStore(phoneQuery.subscribe, phoneQuery.read, () => false);
/** A phone turned on its side (landscape, at most 520 px high): demons introduktion shows its film over the whole screen. */
export const usePhoneLying = () => useSyncExternalStore(lyingQuery.subscribe, lyingQuery.read, () => false);
/** A computer-wide screen (1024 px and up): the Demo page offers the machine connection only here. */
export const useComputerScreen = () => useSyncExternalStore(computerQuery.subscribe, computerQuery.read, () => false);
