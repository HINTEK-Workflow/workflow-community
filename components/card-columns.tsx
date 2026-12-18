import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Kort i två kolumner, staplade tätt (2026-12-14: "kort som får rum på två per rad är bättre, lättare att läsa", and no holes
 * under the short cards). The one way to put cards beside each other: two columns where each card has its own height and the next
 * stands right under it with the page's --section-gap – never a grid whose next row starts under the tallest card.
 *
 * - Two columns from 52 rem (a 1512 px laptop with the list open) of the cards' OWN room (a container query, so the settings' and Installation's list beside the
 *   page counts), one below it and on a phone.
 * - The column of a card is fixed: it never moves to the other one when a card loads, unfolds or is missing. Give the cards in
 *   reading order as children – the first half stands to the left, the rest to the right, and a missing card (null) keeps its
 *   place in the count – or say it yourself with `left` and `right` when the heights differ much.
 * - Down the left column, then down the right: the order on the screen, for the keyboard and in the one column on a phone is the same.
 * - `FullWidthCard` marks a card that keeps the whole width (a table, a list, a log, a map, a wide form); the cards after it start
 *   two new columns.
 *
 * - Two cards beside each other – one card in each column – are as high as each other (2026-12-16: "Kort bredvid varandra
 *   är lika höga när det går"). With more cards in a column they keep their own heights, stacked tightly.
 *
 * Not for rows of equal height: KPI tiles, the cards of a list (ListCardGrid) and the key cards (KeyCardGrid).
 */
type Shape = {
  /** "equal": half and half. "main": the left column takes two thirds, for a chart or a list with its summary beside. */
  columns?: "equal" | "main";
  /**
   * "pane" (the rule): from 52 rem of the cards' own room (60 with "main"). "narrow-pane": already from 42 rem, for cards with only short facts and
   * buttons. "screen": from 1024 px of the window, as the tabs of Översikten.
   */
  from?: "pane" | "narrow-pane" | "screen";
  /** The gap between cards, when the page itself has another than --section-gap. */
  gap?: string;
  /** The two cards of a row are as high as each other (2026-12-15, Inloggningssätt: "korten är olika höga"); a lone card per column only. */
  stretch?: boolean;
  testId?: string;
};
type Cards = { children: ReactNode; left?: never; right?: never } | { left: ReactNode; right: ReactNode; children?: never };

const WIDTHS = {
  pane: {
    equal: "@min-[52rem]:grid-cols-2",
    main: "@min-[60rem]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]",
  },
  "narrow-pane": { equal: "@2xl:grid-cols-2", main: "@2xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" },
  screen: { equal: "lg:grid-cols-2", main: "lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" },
} as const;

/** A card in CardColumns that keeps the whole width: a table, a list, a log, a map or a wide form. */
export function FullWidthCard({ children }: { children: ReactNode }) {
  return <div className="min-w-0 empty:hidden" data-card-width="full">{children}</div>;
}

export function CardColumns({ children, left, right, columns = "equal", from = "pane", gap = "gap-[var(--section-gap)]", stretch = false, testId }: Cards & Shape) {
  // A column without cards gives its room to the other one; on Översikten a lone column keeps its half.
  // `even`: one card in each column, so the two stand as high as each other; the card fills its column, also inside a wrapper of its
  // own. A folded card keeps its own low height.
  const pair = (first: ReactNode, second: ReactNode, key: number, even = false) => <div key={key} data-card-columns="" data-even={even && !stretch ? "" : undefined}
    className={cn("grid grid-cols-1 [&>:empty]:hidden", stretch || even ? "items-stretch" : "items-start", WIDTHS[from][columns], from !== "screen" && "[&:has(>:empty)]:grid-cols-1", gap)}>
    {[first, second].map((cards, index) => <div key={index} className={cn("grid min-w-0 grid-cols-1", stretch ? "content-stretch [&>*]:grid" : even ? "content-stretch [&>*>:only-child]:h-full [&>*:has(>[data-panel-fold-header])]:self-start [&>*>:only-child:has(>[data-panel-fold-header])]:h-auto" : "content-start", gap)}>{cards}</div>)}
  </div>;
  const single = (cards: ReactNode) => isValidElement(cards) && cards.type !== Fragment;
  const rows: ReactNode[] = [];
  if (left !== undefined || right !== undefined) rows.push(pair(left, right, 0, single(left) && single(right)));
  else {
    let run: ReactNode[] = [];
    const close = () => {
      if (run.length) { const half = Math.ceil(run.length / 2); rows.push(pair(run.slice(0, half), run.slice(half), rows.length, run.length === 2)); }
      run = [];
    };
    Children.forEach(children, (slot, index) => {
      const card = <Fragment key={`card-${index}`}>{slot}</Fragment>;
      if (isValidElement(slot) && slot.type === FullWidthCard) { close(); rows.push(card); }
      else run.push(card);
    });
    close();
  }
  return <div className={cn("grid grid-cols-1", gap, from !== "screen" && "@container")} data-testid={testId}>{rows}</div>;
}
