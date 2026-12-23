"use client";

import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * Several changes of a Local file in a row (Ta bort markerade): the adapter a page gets works on the file as it was last drawn, so each
 * change waits until the page has drawn the file the one before it saved. Otherwise the next one would be made on the older file.
 */
export function useLocalChanges<T>(local: T | undefined) {
  const shown = useRef(local);
  useLayoutEffect(() => { shown.current = local; });
  return useCallback(async (change: (local: T) => Promise<unknown>) => {
    const before = shown.current;
    if (before === undefined) return;
    await change(before);
    for (let tries = 0; shown.current === before && tries < 100; tries += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  }, []);
}
