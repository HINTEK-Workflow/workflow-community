"use client";

import type { ComponentType, ReactNode } from "react";
import Link from "next/link";
import { SplitPane } from "@/components/page-shell";
import { SubMenuWidthHandle, useSubMenuWidth } from "@/components/sub-menu-width";
import { SideTreeFoldButton, useSideTreeFold } from "@/components/side-tree-fold";
import { cn } from "@/lib/utils";

/**
 * Undermenyn (beslut 2026-12-11: "huvudmeny den blåa, submenyn, trädet och sedan flikarna i toppen"; docs/ui-system.md,
 * "Undermenyn"): the column between the menu and the page – the list in Inställningar, the tree in Underhåll. ONE component for
 * all of them, so they behave alike:
 *
 * - a column directly beside the menu, from the top bar to the foot of the window, that scrolls inside itself with the menu's
 *   thin line (`SplitPane` variant `panes` draws the two panes, so the window itself never scrolls);
 * - a top row with the heading and the fold button, as high as the page's top row beside it, so their lines meet; the heading
 *   is 16 px, never larger than the name at the top of the menu;
 * - `tools` under the top row stand still (a search box, a filter); `list` scrolls;
 * - folded in sideways (the shared fold button and fold memory of components/side-tree-fold.tsx: this device, this person) the
 *   column is a 48 px rail with icons only (`SubMenuRailLink`: the name in aria-label and title, the open one marked), in the
 *   rhythm of the menu's rows;
 * - the column is as wide as its names need, up to a limit, and the person can drag its edge (components/sub-menu-width.tsx, 2026-12-14);
 * - narrower than the two panes the column is the first screen (with the page's heading size) and the chosen thing the second,
 *   with the ordinary way back; there is nothing to fold there.
 *
 * `ids` names the test ids of a page that had its own before this component (Inställningar).
 */
export function SubMenu({ title, name, foldKey, label = title, chosen, tools, list, rail, children, testId, contentRef, ids = {} }: {
  title: string;
  /** What folds, in the two buttons' labels: "listan med inställningar" gives "Fäll in listan med inställningar". */
  name: string;
  /** The fold memory's key (remembered on this device for the signed-in person). */
  foldKey: string;
  /** The navigation's accessible name; the title unless given. */
  label?: string;
  /** Narrow: true when the address names what the page shows, so the page is the screen and not the column. */
  chosen: boolean;
  tools?: ReactNode; list: ReactNode;
  /** The folded column's rows (`SubMenuRailLink`). */
  rail: ReactNode;
  children: ReactNode; testId?: string; contentRef?: (element: HTMLDivElement | null) => void;
  ids?: { nav?: string; title?: string; top?: string; fold?: string; unfold?: string; scroll?: string; rail?: string };
}) {
  const fold = useSideTreeFold(foldKey);
  const { column: setColumn, width, choose } = useSubMenuWidth(foldKey);
  const labels = { fold: `Fäll in ${name}`, unfold: `Visa ${name}` };
  const column = <>
    {/* Alone on a narrow screen the column has the page's heading; beside the page its heading is the top row's. It is a level 1
        heading for a screen reader but not an h1 element: hidden beside the page it would else be the document's first h1, before
        the page's own. */}
    <p role="heading" aria-level={1} className="page-title split-panes-narrow mb-4" data-testid={ids.title ?? "sub-menu-title"}>{title}</p>
    <nav ref={setColumn} id={fold.controls} aria-label={label} className="split-panes-nav" data-testid={ids.nav ?? "sub-menu"}>
      <div className="sub-menu-top split-panes-wide" data-testid={ids.top ?? "sub-menu-top"}>
        <p className="sub-menu-heading">{title}</p>
        {/* Folded and opened again it is back at its own width (2026-12-15: "skall den återgå till normalläge"). */}
        <SideTreeFoldButton collapsed={false} controls={fold.controls} onToggle={() => { choose(null); fold.onToggle(); }} focus={fold.focus} labels={labels} testId={ids.fold ?? "sub-menu-fold"} className="inline-flex" />
      </div>
      {tools ? <div className="split-panes-nav-fixed">{tools}</div> : null}
      <div className="split-panes-nav-scroll thin-scroll" data-testid={ids.scroll ?? "sub-menu-scroll"}>{list}</div>
    </nav>
  </>;
  const folded = <nav aria-label={label} className="sub-menu-rail" data-testid={ids.rail ?? "sub-menu-rail"}>
    <div className="sub-menu-top sub-menu-top-rail">
      <SideTreeFoldButton collapsed controls={fold.controls} onToggle={fold.onToggle} focus={fold.focus} labels={labels} testId={ids.unfold ?? "sub-menu-unfold"} className="inline-flex" />
    </div>
    <div className="sub-menu-rail-rows thin-scroll">{rail}</div>
  </nav>;
  return <SplitPane variant="panes" chosen={chosen} testId={testId} contentRef={contentRef} list={column} rail={folded} folded={fold.collapsed} listWidth={width}
    edge={<SubMenuWidthHandle width={width} choose={choose} label={`Ändra bredden på ${name}`} folded={fold.collapsed} railWidth={48}
      onFold={() => { if (!fold.collapsed) fold.onToggle(); }} onUnfold={() => { if (fold.collapsed) fold.onToggle(); }} />}>{children}</SplitPane>;
}

/**
 * One row of the folded sub-menu: the icon alone, 40 px like a row of the menu, with the name for the eye (title) and for a
 * screen reader (aria-label), the open one marked. `mark` is a small sign on the icon (a machine's status dot).
 */
export function SubMenuRailLink({ href, label, icon: Icon, current = false, mark, onClick, testId, itemKey }: {
  href: string; label: string; icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>; current?: boolean; mark?: ReactNode;
  onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void; testId?: string;
  /** What the row stands for (an area's key, a node's id), for tests. */
  itemKey?: string;
}) {
  return <Link href={href} scroll={false} data-keep-scroll="" aria-label={label} title={label} aria-current={current ? "true" : undefined} onClick={onClick} data-testid={testId ?? "sub-menu-rail-row"} data-item={itemKey}
    className={cn("sub-menu-rail-row outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", current ? "bg-secondary text-primary" : "text-muted-foreground hover:bg-[var(--surface-hover)]")}>
    {Icon ? <Icon className="size-4" aria-hidden="true" /> : <span aria-hidden="true" className="text-xs font-bold">{label.slice(0, 1)}</span>}
    {mark}
  </Link>;
}
