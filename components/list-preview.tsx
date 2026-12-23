"use client";

import { createContext, useCallback, useContext, useSyncExternalStore, type ReactNode } from "react";
import { PanelRight } from "lucide-react";
import { listPrefKey } from "@/lib/list-filter";
import { cn } from "@/lib/utils";

/**
 * Lista med förhandsvisning (2026-12-13): a list may show what is pressed in a column beside it, and the person chooses between
 * the plain list – a press opens the page – and the list with the preview. The list's frame (WorkOrderSplit) says whether there is room
 * and holds the choice; the shared filter bar draws the switch beside Rader | Kort, so it has the same place in every list that gets it.
 */
export type ListPreviewState = { available: boolean; on: boolean; setOn: (on: boolean) => void; /** The list's things have no page of their own (ListSplit `paneOnly`): a press shows them beside the list also when it is off. */ paneOnly?: boolean };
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

/**
 * Whether a press in the list shows its thing beside it now (room for the pane and Förhandsvisning on). For a list whose rows do
 * something else without the preview (Dokument: the name downloads the file), so the row is the pane's link only while it is.
 */
export function useListPreviewOn() {
  const preview = useContext(ListPreviewContext);
  return Boolean(preview?.available && preview.on);
}

/** Whether a press in the list shows its thing beside it, turning Förhandsvisning on if it is off: a list whose things have no page of their own. */
export function useListPreviewPress() {
  const preview = useContext(ListPreviewContext);
  return Boolean(preview?.available && (preview.on || preview.paneOnly));
}

/** The same for a list that draws its rows in a map: `children(previewing)` – the row's link while a press shows it beside the list, its own press otherwise. */
export function ListPreviewOn({ children }: { children: (previewing: boolean) => ReactNode }) {
  return <>{children(useListPreviewPress())}</>;
}

/** The switch beside the view buttons; not drawn where the list has no preview or no room for it. */
export function ListPreviewToggle({ testId, compact = false }: { testId?: string; /** The picture alone where the list's line is narrow (components/list-filter-menu.tsx). */ compact?: boolean }) {
  const preview = useContext(ListPreviewContext);
  // With the preview on, the list is narrower: the picture alone, so the tools keep their rows – also before anything is chosen, or
  // the sort goes up a row and the whole list moves at the first press (2026-12-21).
  const short = useListPreviewOn() || compact;
  if (!preview?.available) return null;
  return <button type="button" aria-pressed={preview.on} onClick={() => preview.setOn(!preview.on)} data-testid={testId} aria-label="Förhandsvisning"
    title={preview.paneOnly ? "Ett klick i listan visar innehållet bredvid den." : preview.on ? "Ett klick visar innehållet bredvid listan. Stäng av för att öppna hela sidan i stället." : "Ett klick öppnar hela sidan. Slå på för att se innehållet bredvid listan."}
    className={cn("inline-flex h-[var(--control-h)] shrink-0 items-center gap-1.5 rounded-md border px-3 text-[0.8125rem] font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/40 max-lg:h-11 [&_svg]:size-4",
      preview.on ? "bg-secondary text-secondary-foreground" : "bg-card text-muted-foreground hover:bg-secondary/60 hover:text-primary")}>
    <PanelRight aria-hidden="true" />{short ? null : "Förhandsvisning"}
  </button>;
}
