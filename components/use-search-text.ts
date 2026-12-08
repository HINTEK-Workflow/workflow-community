"use client";

import { useEffect, useState } from "react";

/** How long a list waits for a pause in the typing before it searches. */
export const SEARCH_DELAY_MS = 250;

/**
 * The text a list searches for (the lists' search fields, components/list-search.tsx): the field's text without spaces at
 * the ends, sent when the person stops typing. An emptied field counts at once (ärende #49.4: a list with a search that had
 * been cleared still showed the one row it had found until Mina / Alla was changed) – the whole list is back in the same
 * step as the field, and a new search starts from nothing instead of from the old text.
 */
export function useSearchText(query: string, delayMs = SEARCH_DELAY_MS) {
  const text = query.trim();
  const [search, setSearch] = useState(text);
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(text), text ? delayMs : 0);
    return () => window.clearTimeout(timer);
  }, [text, delayMs]);
  return text ? search : "";
}
