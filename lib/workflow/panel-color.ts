import type { TypeKey } from "@/lib/workflow/native-mode";

// The cards' colours on their own (2026-12-13): the public pages draw the same icon squares and need no more than this; panel-area.ts,
// which says the area of every view and task, brings the form engine.
export type PanelArea = TypeKey | "admin";

/** The colour token of an area. The level-1 helpers (checkin, new, notice) borrow their tile's colour. */
const AREA_TOKEN: Record<PanelArea, string> = {
  "work-order": "--type-work-order", control: "--type-control", risk: "--type-risk", round: "--type-round", time: "--type-time",
  customer: "--type-customer", project: "--type-project", quote: "--type-quote", purchase: "--type-purchase",
  instrument: "--type-instrument", tools: "--type-tools", calendar: "--type-calendar", maintenance: "--type-maintenance", neutral: "--type-neutral",
  checkin: "--type-round", new: "--type-risk", notice: "--type-project",
  admin: "--primary",
};
export const panelAreaColor = (area: PanelArea) => `var(${AREA_TOKEN[area]})`;
/** The same colour for the page's own band (Färgtoning): Inställningar keeps Workflow Blue in Mörkt too, deep enough for white text. */
export const pageToneColor = (area: PanelArea) => area === "admin" ? "var(--hintek-action)" : panelAreaColor(area);
