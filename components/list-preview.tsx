"use client";

import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import { PanelRight } from "lucide-react";
import { useListSplit } from "@/components/list-split-context";
import { listPrefKey } from "@/lib/list-filter";
import { cn } from "@/lib/utils";

/**
 * Lista med förhandsvisning (2026-12-13): a list may show what is pressed in a column beside it, and the person chooses between
 * the plain list – a press opens the page – and the list with the preview. The list's frame (WorkOrderSplit) says whether there is room
 * and holds the choice; the shared filter bar draws the switch beside Rader | Kort, so it has the same place in every list that gets it.
 */
export type ListPreviewState = { available: boolean; on: boolean; setOn: (on: boolean) => void };
const ListPreviewContext = createContext<ListPreviewState | null>(null);
export const ListPreviewProvider = ListPreviewContext.Provider;

const CHANGED = "hintek:list-preview";
/** The choice per list, person and device, as the list's other choices; on until the person turns it off. */
export function useListPreviewChoice(list: string, personId: string): [boolean, (on: boolean) => void] {
  const key = listPrefKey(`${list}-preview`, personId);
  const on = useSyncExternalStore(
    useCallback((changed: () => void) => { window.addEventListener(CHANGED, changed); window.addEventListener("storage", changed); return () => { window.removeEventListener(CHANGED, changed); window.removeEventListener("storage", changed); }; }, []),
    () => { try { return window.localStorage.getItem(key) !== "0"; } catch { return true; } },
    () => true,
  );
  const setOn = useCallback((value: boolean) => {
    try { window.localStorage.setItem(key, value ? "1" : "0"); } catch { /* not remembered in a private window */ }
    window.dispatchEvent(new Event(CHANGED));
  }, [key]);
  return [on, setOn];
}

/** The switch beside the view buttons; not drawn where the list has no preview or no room for it. */
export function ListPreviewToggle({ testId }: { testId?: string }) {
  const preview = useContext(ListPreviewContext);
  // Beside an open preview the list is narrower: the picture alone, so the tools keep their rows and nothing moves.
  const short = useListSplit().openHref !== null;
  if (!preview?.available) return null;
  return <button type="button" aria-pressed={preview.on} onClick={() => preview.setOn(!preview.on)} data-testid={testId} aria-label="Förhandsvisning"
    title={preview.on ? "Ett klick visar innehållet bredvid listan. Stäng av för att öppna hela sidan i stället." : "Ett klick öppnar hela sidan. Slå på för att se innehållet bredvid listan."}
    className={cn("inline-flex h-[var(--control-h)] shrink-0 items-center gap-1.5 rounded-md border px-3 text-[0.8125rem] font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/40 max-lg:h-11 [&_svg]:size-4",
      preview.on ? "bg-secondary text-secondary-foreground" : "bg-card text-muted-foreground hover:bg-secondary/60 hover:text-primary")}>
    <PanelRight aria-hidden="true" />{short ? null : "Förhandsvisning"}
  </button>;
}
