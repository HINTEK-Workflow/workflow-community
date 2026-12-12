"use client";

import { useLayoutEffect } from "react";
import { SideTreeFoldButton, useSideTreeFold } from "@/components/side-tree-fold";

/** The id of the menu's own box, for aria-controls. */
export const MENU_ID = "workspace-menu";

/**
 * Fäll in menyn i sidled (beslut 2026-12-11: "Samma sak med huvudmenyn om man vill"): the button in the menu's top row folds the
 * menu on a computer to a rail with the rows' icons – the same rows and groups in the same order, nothing else changed – and
 * opens it again. The same fold button and fold memory as the sub-menu and the tree (components/side-tree-fold.tsx: this device,
 * this person; no setting on the server). The choice is said on <html> (data-menu="rail") and the stylesheet does the rest
 * (app/globals.css), so the menu is drawn once; a phone and a tablet have the drawer and no fold.
 */
export function MenuFold() {
  const fold = useSideTreeFold("menu");
  useLayoutEffect(() => {
    const html = document.documentElement;
    if (fold.collapsed) html.dataset.menu = "rail";
    else delete html.dataset.menu;
  }, [fold.collapsed]);
  return <SideTreeFoldButton collapsed={fold.collapsed} controls={MENU_ID} onToggle={fold.onToggle} focus={fold.focus} labels={{ fold: "Fäll in menyn", unfold: "Visa menyn" }} testId="menu-fold"
    className="workspace-menu-fold inline-flex" />;
}
