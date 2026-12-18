"use client";

import { useLayoutEffect } from "react";
import { SideTreeFoldButton, useSideTreeFold } from "@/components/side-tree-fold";
import { SubMenuWidthHandle, useMainMenuWidth } from "@/components/sub-menu-width";
import { MAIN_MENU_WIDTH } from "@/lib/workflow/sub-menu-width";

/** The id of the menu's own box, for aria-controls. */
export const MENU_ID = "workspace-menu";

/**
 * Fäll in menyn i sidled (beslut 2026-12-11: "Samma sak med huvudmenyn om man vill"): the button in the menu's top row folds the
 * menu on a computer to a rail with the rows' icons – the same rows and groups in the same order, nothing else changed – and
 * opens it again. The same fold button and fold memory as the sub-menu and the tree (components/side-tree-fold.tsx: this device,
 * this person; no setting on the server). The choice is said on <html> (data-menu="rail") and the stylesheet does the rest
 * (app/globals.css), so the menu is drawn once; a phone and a tablet have the drawer and no fold.
 * Its edge can be dragged too (2026-12-15: "Tillåt submenyn och huvudmenyn minimera och expandera större omgång"): wider or
 * narrower, kept on this device as --menu-w on <html>; let go narrower than FOLD_AT it folds, dragged out of the rail it opens.
 * Folded, by the button or the edge, it forgets the width: opened again it is at its normal width (2026-12-15).
 */
export function MenuFold() {
  const fold = useSideTreeFold("menu");
  const { own, choose } = useMainMenuWidth();
  useLayoutEffect(() => {
    const html = document.documentElement;
    if (fold.collapsed) html.dataset.menu = "rail";
    else delete html.dataset.menu;
    if (!fold.collapsed && own !== null) html.style.setProperty("--menu-w", `${own}px`);
    else html.style.removeProperty("--menu-w");
  }, [fold.collapsed, own]);
  return <>
    <SideTreeFoldButton collapsed={fold.collapsed} controls={MENU_ID} onToggle={() => { if (!fold.collapsed) choose(null); fold.onToggle(); }} focus={fold.focus} labels={{ fold: "Fäll in menyn", unfold: "Visa menyn" }} testId="menu-fold"
      className="workspace-menu-fold inline-flex" />
    <SubMenuWidthHandle width={own ?? MAIN_MENU_WIDTH.start} choose={choose} label="Ändra bredden på menyn" limits={MAIN_MENU_WIDTH} folded={fold.collapsed}
      onFold={() => { if (!fold.collapsed) fold.onToggle(); }} onUnfold={() => { if (fold.collapsed) fold.onToggle(); }} className="workspace-menu-width" testId="menu-width" />
  </>;
}
