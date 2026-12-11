import { createLucideIcon, type LucideIcon, type LucideIconNode } from "lucide-react";

/**
 * Bildkartans egna ritningar (2026-12-11): the symbols Lucide has no picture for, drawn here for Workflow – a few strokes in
 * Lucide's grid and style (24 × 24, stroke 2, round caps and joins, currentColor), made into icons with Lucide's own createLucideIcon,
 * so they take the same props and look like one family with the Lucide icons beside them (./symbols.tsx chooses per symbol).
 *
 * Plain pictures of the things, drawn from nothing but the idea of the thing: not traced or converted from any icon set, and not the
 * codes of a standard or a symbol sheet – a valve is a body with a handwheel, not two triangles; a
 * transformer is a tank with bushings, not two rings. No manufacturer's name or shape.
 */
const drawn = (name: string, ...shapes: LucideIconNode[]): LucideIcon =>
  createLucideIcon(name, shapes.map(([tag, attributes], index) => [tag, { ...attributes, key: `${name}-${index}` }] as LucideIconNode));
const path = (d: string): LucideIconNode => ["path", { d }];
const circle = (cx: number, cy: number, r: number): LucideIconNode => ["circle", { cx, cy, r }];
const rect = (x: number, y: number, width: number, height: number, rx: number): LucideIconNode => ["rect", { x, y, width, height, rx }];

/** Nivågivare: an open tank, the liquid's surface and a probe down to it. */
export const LevelSymbol = drawn("map-level", path("M4 6v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6"), path("M4 13c1.3-1 2.7-1 4 0s2.7 1 4 0 2.7-1 4 0 2.7 1 4 0"), path("M12 2v7"));
/** Flödesmätare: a pipe and the way the flow goes. */
export const FlowSymbol = drawn("map-flow", path("M2 6h20"), path("M2 18h20"), path("m6 9 3 3-3 3"), path("m13 9 3 3-3 3"));
/** Ventil: a valve body in a pipe, its stem and handwheel. */
export const ValveSymbol = drawn("map-valve", path("M2 16h4"), path("M18 16h4"), rect(6, 12, 12, 8, 2), path("M12 12V6"), path("M7 6h10"));
/** Pump: a round pump housing with its outlet, the shaft in the middle, on a foot. */
export const PumpSymbol = drawn("map-pump", circle(10, 12, 6), path("M10 6h11"), path("M21 4v4"), path("M10 12h.01"), path("m7 17.2-1.5 3.8"), path("m13 17.2 1.5 3.8"), path("M3 21h14"));
/** Elcentral: a cabinet with a flash. */
export const PanelSymbol = drawn("map-panel", rect(5, 2, 14, 20, 2), path("m13 7-3 5h4l-3 5"));
/** Port: a roller door half open in its frame. */
export const GateSymbol = drawn("map-gate", path("M3 21V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v16"), path("M3 8h18"), path("M3 12h18"), path("M3 16h18"));
/** Kran och lyft: a lifting hook in its eye. */
export const HoistSymbol = drawn("map-hoist", circle(12, 4, 2), path("M12 6v5a5 5 0 1 1-5 5"));
/** Transportband: a belt on its rollers carrying a box. */
export const ConveyorSymbol = drawn("map-conveyor", rect(2, 14, 20, 6, 3), path("M7 17h.01"), path("M12 17h.01"), path("M17 17h.01"), rect(8, 5, 8, 6, 1));
/** Tryckluft: a compressor – the air tank on its feet with the pump and a gauge on top. */
export const CompressorSymbol = drawn("map-compressor", rect(2, 11, 20, 8, 4), path("M6 19v2"), path("M18 19v2"), circle(8, 5, 2), path("M8 7v4"), path("M13 11V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v5"));
/** Nätstation: a small station building with a flash. */
export const SubstationSymbol = drawn("map-substation", path("m3 10 9-7 9 7"), path("M5 8.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5"), path("m13 10-2.5 4h3L11 18"));
/** Transformator: a transformer tank with a flash, its three bushings on top and a cooling fin on each side. */
export const TransformerSymbol = drawn("map-transformer", rect(5, 9, 14, 12, 2), path("m9 9-2-6"), path("M12 9V4"), path("m15 9 2-6"), path("M2 12v6"), path("M22 12v6"), path("m13 12-2 3h2.5l-2 3"));
