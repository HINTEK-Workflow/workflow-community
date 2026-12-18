"use client";

import { useCallback } from "react";

/**
 * A step inside Underhåll (2026-12-14: "när jag klickar runt skall bara det som behöver laddas in göra det"): the address changes in
 * the browser only. The page's server part is the same for every place, machine and shelf, so asking for it again – as the router does –
 * made every press wait for it and drew the whole page anew; what the new choice needs comes from /api/maintenance, which checks every
 * call. Next follows the browser's own history (useSearchParams), so Bakåt, a reload and a copied link work as before (the same as
 * Översikt's tabs). No state of the former entry is handed over: Next puts its own in.
 */
export function goWithin(href: string, push = false) {
  if (push) window.history.pushState(null, "", href); else window.history.replaceState(null, "", href);
}

/**
 * The page's place is in the address (`&tab=store`, `&place=`, `&part=`, `&store=`, `&article=`, `&item=`), so a link, a reload and
 * Bakåt open the same thing: choosing replaces the entry, opening something of its own adds one (as the customer card opens a place).
 */
export function useSetQuery() {
  return useCallback((patch: Record<string, string | null>, push = false) => {
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(patch)) { if (value) url.searchParams.set(key, value); else url.searchParams.delete(key); }
    goWithin(`${url.pathname}?${url.searchParams}`, push);
  }, []);
}
