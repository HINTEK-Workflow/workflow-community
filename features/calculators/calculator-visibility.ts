"use client";

import { useEffect, useState } from "react";
import { api } from "@/features/kfid/api";
import type { CalculatorVisibility } from "@/lib/calculators/kalkylator/list";

/**
 * The product owner's switch for the calculators that are not yet verified (2026-12-18), read once per page load and kept
 * for the session's later visits. Null while it is read; anything that fails (Local without a server, the demo's visitor) means
 * only the verified calculators.
 */
let cached: CalculatorVisibility | null = null;
let pending: Promise<CalculatorVisibility> | null = null;
const HIDDEN: CalculatorVisibility = { all: false };

function read(): Promise<CalculatorVisibility> {
  pending ??= api<CalculatorVisibility>("/api/calculators/visibility", { cache: "no-store" })
    .then((value) => ({ all: value?.all === true }), () => HIDDEN)
    .then((value) => { cached = value; return value; });
  return pending;
}

/** Forget the switch, so the next Kalkylator reads it anew (after the superadmin changed it). */
export function forgetCalculatorVisibility() { cached = null; pending = null; }

export function useCalculatorVisibility(): CalculatorVisibility | null {
  const [value, setValue] = useState<CalculatorVisibility | null>(cached);
  useEffect(() => {
    if (cached) return;
    let live = true;
    void read().then((next) => { if (live) setValue(next); });
    return () => { live = false; };
  }, []);
  return value;
}
