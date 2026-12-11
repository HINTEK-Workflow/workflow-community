"use client";

import { useMemo } from "react";
import { formatArea, formatMm, planFaces, roomIn, wallLength, wallPieces, type FloorPlan, type Opening, type Point, type Snap, type Wall } from "@/lib/maintenance/floor-plan";

/**
 * Bildkartans planritning (2026-12-07; the data: lib/maintenance/floor-plan.ts): walls as thick lines with their doors and
 * gates as gaps, a door's leaf and swing, a gate's dashed line, every wall's length in mm along it ("12 500 mm"), room names with their
 * area in m², and while editing a 1 m (or 10 m) grid, the chosen wall's corners and the live preview with its snap mark.
 *
 * One SVG in the sheet's own millimetres, inside the zoomed world, so it follows zoom and pan. Text and handles keep their size on the
 * screen: `pxMm` is how many mm one screen pixel shows now. Only the theme's colours.
 */
export type PlanPreview = {
  /** The wall being drawn, from its last corner to the pointer. */
  line?: { from: Point; to: Point } | null;
  snap?: Snap | null;
  /** A door or gate about to be placed on a wall. */
  opening?: { wall: Wall; opening: Opening } | null;
  /** Sätt skala: the line being measured. */
  measure?: { from: Point; to: Point } | null;
};

const upright = (degrees: number) => degrees > 90 ? degrees - 180 : degrees < -90 ? degrees + 180 : degrees;

export function PlanLayer({ plan, sheet, pxMm, editing, grid = true, selected, marked, preview }: {
  plan: FloorPlan; sheet: { width: number; height: number }; pxMm: number; editing: boolean; selected: string | null;
  /** Rutnät (the status row's switch): the grid behind the drawing while editing. */
  grid?: boolean;
  /** Several marked (Markera flera): drawn in the primary colour as the chosen one. */
  marked?: ReadonlySet<string>;
  preview?: PlanPreview;
}) {
  const on = (id: string) => id === selected || Boolean(marked?.has(id));
  const walls = new Map(plan.walls.map((wall) => [wall.id, wall]));
  // The closed rings of walls, worked out once per change of the walls (a name's room and area).
  const named = plan.rooms.length > 0;
  const faces = useMemo(() => named ? planFaces({ mmPerWidth: null, walls: plan.walls, openings: [], rooms: [] }) : [], [named, plan.walls]);
  const px = (value: number) => value * pxMm;
  const gridStep = 1000 / pxMm >= 14 ? 1000 : 10_000;
  const chosenWall = selected ? walls.get(selected) ?? null : null;
  return <svg viewBox={`0 0 ${sheet.width} ${sheet.height}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden="true" data-testid="image-map-plan">
    {editing && grid ? <>
      <defs><pattern id="image-map-grid" width={gridStep} height={gridStep} patternUnits="userSpaceOnUse">
        <path d={`M ${gridStep} 0 H 0 V ${gridStep}`} fill="none" stroke="var(--border)" strokeWidth={px(1)} />
      </pattern></defs>
      <rect x="0" y="0" width={sheet.width} height={sheet.height} fill="url(#image-map-grid)" />
    </> : null}
    {/* The walls: the pieces between their openings, and round ends where a wall really ends so corners close. */}
    <g className="text-foreground" data-testid="image-map-walls">
      {plan.walls.map((wall) => {
        const thickness = Math.max(wall.thickness, px(2.5));
        const chosen = on(wall.id);
        return <g key={wall.id} data-wall-id={wall.id}>
          {wallPieces(wall, plan.openings).map((piece, index) => <line key={index} {...piece} stroke={chosen ? "var(--primary)" : "currentColor"} strokeWidth={thickness} strokeLinecap="butt" />)}
          <circle cx={wall.x1} cy={wall.y1} r={thickness / 2} fill={chosen ? "var(--primary)" : "currentColor"} />
          <circle cx={wall.x2} cy={wall.y2} r={thickness / 2} fill={chosen ? "var(--primary)" : "currentColor"} />
        </g>;
      })}
    </g>
    {plan.openings.map((opening) => { const wall = walls.get(opening.wallId); return wall ? <OpeningMark key={opening.id} wall={wall} opening={opening} pxMm={pxMm} chosen={on(opening.id)} /> : null; })}
    {/* Each wall's length along it, when there is room on the screen (always for the chosen one). */}
    {plan.walls.map((wall) => {
      const length = wallLength(wall);
      if (!(wall.id === selected || length / pxMm > 70)) return null;
      const angle = Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1);
      const offset = wall.thickness / 2 + px(9);
      const x = (wall.x1 + wall.x2) / 2 - Math.sin(angle) * offset;
      const y = (wall.y1 + wall.y2) / 2 + Math.cos(angle) * offset;
      return <text key={`l-${wall.id}`} x={x} y={y} fontSize={px(11)} textAnchor="middle" dominantBaseline="middle" transform={`rotate(${upright(angle * 180 / Math.PI)} ${x} ${y})`}
        fill={wall.id === selected ? "var(--primary)" : "var(--muted-foreground)"} stroke="var(--card)" strokeWidth={px(3)} paintOrder="stroke" fontWeight={wall.id === selected ? 600 : 500} data-testid="image-map-wall-length">{formatMm(length)}</text>;
    })}
    {/* Room names and their areas. */}
    {plan.rooms.map((room) => {
      const area = roomIn(faces, room);
      const chosen = on(room.id);
      const name = room.name.trim() || (editing ? "Rum" : "");
      return <g key={room.id} data-testid="image-map-room" data-room-id={room.id}>
        {name ? <text x={room.x} y={room.y} fontSize={px(13)} fontWeight={600} textAnchor="middle" fill={chosen ? "var(--primary)" : "currentColor"} className="text-foreground" stroke="var(--card)" strokeWidth={px(3)} paintOrder="stroke">{name}</text> : null}
        {area ? <text x={room.x} y={room.y + px(15)} fontSize={px(11)} textAnchor="middle" fill="var(--muted-foreground)" stroke="var(--card)" strokeWidth={px(3)} paintOrder="stroke" data-testid="image-map-room-area">{formatArea(area.area)}</text> : null}
        {chosen ? <circle cx={room.x} cy={room.y - px(4)} r={px(20)} fill="none" stroke="var(--primary)" strokeWidth={px(1.5)} strokeDasharray={`${px(4)} ${px(3)}`} /> : null}
      </g>;
    })}
    {/* The chosen wall's corners, to drag. */}
    {editing && chosenWall ? [[chosenWall.x1, chosenWall.y1], [chosenWall.x2, chosenWall.y2]].map(([x, y], index) =>
      <circle key={index} cx={x} cy={y} r={px(6)} fill="var(--card)" stroke="var(--primary)" strokeWidth={px(2)} data-testid="image-map-wall-corner" />) : null}
    {/* What is being drawn now. */}
    {preview?.line ? <line x1={preview.line.from.x} y1={preview.line.from.y} x2={preview.line.to.x} y2={preview.line.to.y} stroke="var(--primary)" strokeWidth={px(2)} strokeDasharray={`${px(6)} ${px(4)}`} /> : null}
    {preview?.measure ? <g>
      <line x1={preview.measure.from.x} y1={preview.measure.from.y} x2={preview.measure.to.x} y2={preview.measure.to.y} stroke="var(--primary)" strokeWidth={px(2)} />
      {[preview.measure.from, preview.measure.to].map((point, index) => <circle key={index} cx={point.x} cy={point.y} r={px(4)} fill="var(--primary)" />)}
    </g> : null}
    {preview?.opening ? <OpeningMark wall={preview.opening.wall} opening={preview.opening.opening} pxMm={pxMm} chosen ghost /> : null}
    {preview?.snap && preview.snap.kind !== "free" ? <SnapMark snap={preview.snap} pxMm={pxMm} /> : null}
  </svg>;
}

/**
 * The mark where the point lands, one shape per kind (2026-12-10) so it can be told without reading: a ring on a corner, a triangle
 * on the middle of a wall, a cross on a wall, a square corner at the foot of a perpendicular, and a small filled square on the
 * grid or along a right angle.
 */
function SnapMark({ snap, pxMm }: { snap: Snap; pxMm: number }) {
  const { x, y } = snap.point;
  const r = 7 * pxMm;
  const stroke = { fill: "none", stroke: "var(--primary)", strokeWidth: 2 * pxMm };
  const common = { "data-testid": "image-map-snap", "data-snap": snap.kind };
  if (snap.kind === "corner") return <circle cx={x} cy={y} r={r} {...stroke} {...common} />;
  if (snap.kind === "midpoint") return <path d={`M ${x} ${y - r} L ${x + r} ${y + r * 0.8} L ${x - r} ${y + r * 0.8} Z`} {...stroke} {...common} />;
  if (snap.kind === "wall") return <path d={`M ${x - r} ${y - r} L ${x + r} ${y + r} M ${x + r} ${y - r} L ${x - r} ${y + r}`} {...stroke} {...common} />;
  if (snap.kind === "perpendicular") return <path d={`M ${x - r} ${y - r} V ${y + r} H ${x + r} M ${x - r} ${y} H ${x} V ${y + r}`} {...stroke} {...common} />;
  return <rect x={x - 4 * pxMm} y={y - 4 * pxMm} width={8 * pxMm} height={8 * pxMm} fill="var(--primary)" {...common} />;
}

/** A door (its leaf and dashed swing), a gate (a dashed line across with short jambs) or a window (thin faces and the glass), in the gap of its wall. */
function OpeningMark({ wall, opening, pxMm, chosen, ghost = false }: { wall: Wall; opening: Opening; pxMm: number; chosen: boolean; ghost?: boolean }) {
  const length = wallLength(wall);
  if (!length) return null;
  const u = { x: (wall.x2 - wall.x1) / length, y: (wall.y2 - wall.y1) / length };
  const side = opening.flip ? -1 : 1;
  const n = { x: -u.y * side, y: u.x * side };
  const start = opening.offset - opening.width / 2;
  const hinge = { x: wall.x1 + u.x * start, y: wall.y1 + u.y * start };
  const end = { x: hinge.x + u.x * opening.width, y: hinge.y + u.y * opening.width };
  const colour = chosen ? "var(--primary)" : "var(--muted-foreground)";
  const thin = pxMm * (chosen ? 2 : 1.5);
  if (opening.kind === "window") {
    // A window: the wall's two faces drawn thin across the gap, and the glass as a line in the middle.
    const face = Math.max(wall.thickness, pxMm * 6) / 2;
    return <g opacity={ghost ? 0.7 : 1} data-testid={ghost ? undefined : "image-map-opening"} data-opening-kind="window">
      {[-face, 0, face].map((shift, index) => <line key={index} x1={hinge.x + n.x * shift} y1={hinge.y + n.y * shift} x2={end.x + n.x * shift} y2={end.y + n.y * shift} stroke={colour} strokeWidth={index === 1 ? thin * 1.5 : thin} />)}
      {[hinge, end].map((point, index) => <line key={`j${index}`} x1={point.x - n.x * face} y1={point.y - n.y * face} x2={point.x + n.x * face} y2={point.y + n.y * face} stroke={colour} strokeWidth={thin} />)}
    </g>;
  }
  if (opening.kind === "gate") {
    const jamb = Math.max(wall.thickness, pxMm * 8) * 0.75;
    return <g opacity={ghost ? 0.7 : 1} data-testid={ghost ? undefined : "image-map-opening"} data-opening-kind="gate">
      <line x1={hinge.x} y1={hinge.y} x2={end.x} y2={end.y} stroke={colour} strokeWidth={thin * 1.5} strokeDasharray={`${pxMm * 8} ${pxMm * 5}`} />
      {[hinge, end].map((point, index) => <line key={index} x1={point.x - n.x * jamb} y1={point.y - n.y * jamb} x2={point.x + n.x * jamb} y2={point.y + n.y * jamb} stroke={colour} strokeWidth={thin * 1.5} />)}
    </g>;
  }
  const leaf = { x: hinge.x + n.x * opening.width, y: hinge.y + n.y * opening.width };
  const sweep = n.x * u.y - n.y * u.x > 0 ? 1 : 0;
  return <g opacity={ghost ? 0.7 : 1} data-testid={ghost ? undefined : "image-map-opening"} data-opening-kind="door">
    <line x1={hinge.x} y1={hinge.y} x2={leaf.x} y2={leaf.y} stroke={colour} strokeWidth={thin * 1.5} />
    <path d={`M ${leaf.x} ${leaf.y} A ${opening.width} ${opening.width} 0 0 ${sweep} ${end.x} ${end.y}`} fill="none" stroke={colour} strokeWidth={thin} strokeDasharray={`${pxMm * 4} ${pxMm * 3}`} />
  </g>;
}
