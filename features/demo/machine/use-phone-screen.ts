"use client";

import { useSyncExternalStore } from "react";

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

/** A phone-wide screen (under 768 px). The PLC simulator is a computer's tool (2026-11-08): on a phone the demo says so instead of opening it. */
export const PHONE_SIMULATOR_TEXT = "PLC-simulatorn behöver en större skärm. Öppna demon på en dator för att prova den.";
export const usePhoneScreen = () => useSyncExternalStore(phoneQuery.subscribe, phoneQuery.read, () => false);
/** A computer-wide screen (1024 px and up): the Demo page offers the machine connection only here. */
export const useComputerScreen = () => useSyncExternalStore(computerQuery.subscribe, computerQuery.read, () => false);
