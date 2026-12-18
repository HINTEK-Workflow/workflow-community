import { SITE_BUILDINGS } from "@/lib/maintenance/image-map";

/**
 * Bildkarta: the built-in example drawing of a room plan (an own, invented floor plan; no third-party picture), on maps saved before a
 * new example became a drawn premises (samplePremises in lib/maintenance/floor-plan.ts). Redrawn 2026-12-13 ("använd en bättre
 * bild"): real wall thicknesses, windows, door leaves, pumps with pipes to the tank, cabinets and shelves, and small names where a map
 * seldom has its areas. The walls, doors, rooms and the tank lie where they always did, so what a saved map has placed still fits. Drawn
 * in the theme's text colour, so it reads in light and dark. Its proportions are SAMPLE_ASPECT (1600 × 1000).
 */
export function SamplePlan({ className }: { className?: string }) {
  const line = { stroke: "currentColor", fill: "none" };
  const soft = { fill: "currentColor", stroke: "none" };
  const text = { fill: "currentColor", fontFamily: "inherit", textAnchor: "middle" as const };
  // A pump seen from above: the motor with its cooling fins, the coupling and the pump house, on a base.
  const pump = (x: number, y: number) => <g key={y}>
    <rect x={x} y={y} width="150" height="56" rx="4" {...line} strokeWidth="1.5" opacity="0.45" />
    <rect x={x + 12} y={y + 11} width="62" height="34" rx="5" {...soft} opacity="0.12" />
    <rect x={x + 12} y={y + 11} width="62" height="34" rx="5" {...line} strokeWidth="2.5" />
    <path d={`M ${x + 24} ${y + 16} v 24 M ${x + 34} ${y + 16} v 24 M ${x + 44} ${y + 16} v 24 M ${x + 54} ${y + 16} v 24 M ${x + 74} ${y + 28} h 16`} {...line} strokeWidth="1.5" />
    <circle cx={x + 110} cy={y + 28} r="20" {...soft} opacity="0.12" />
    <circle cx={x + 110} cy={y + 28} r="20" {...line} strokeWidth="2.5" />
    <circle cx={x + 110} cy={y + 28} r="6" {...line} strokeWidth="1.5" />
  </g>;
  // A window: the wall opened with the card's colour, its two edges and the pane between them.
  const windows: [number, number, number, number][] = [[170, 52, 150, 0], [430, 52, 150, 0], [700, 52, 150, 0], [52, 190, 0, 130], [52, 420, 0, 130], [1532, 250, 0, 150], [1250, 932, 170, 0]];
  return <svg viewBox="0 0 1600 1000" preserveAspectRatio="none" className={className} role="img" aria-label="Exempelritning: pumprum, elrum och förråd">
    <rect x="0" y="0" width="1600" height="1000" className="fill-card" />
    <g className="text-muted-foreground">
      {/* The floors: the electrical room and the store a little darker than the pump room. */}
      <path d="M 1026 68 H 1532 V 535 H 1026 Z" {...soft} opacity="0.035" />
      <path d="M 1026 545 H 1532 V 932 H 1026 Z" {...soft} opacity="0.06" />
      {/* Walls: the outer ones thick, the inner ones thinner, with openings for the doors and the entrance at the bottom left. */}
      <path d="M 260 940 H 60 V 60 H 1540 V 940 H 420" {...line} strokeWidth="16" opacity="0.85" />
      <path d="M 1020 60 V 230 M 1020 350 V 640 M 1020 760 V 940 M 1020 540 H 1180 M 1320 540 H 1540" {...line} strokeWidth="10" opacity="0.7" />
      {windows.map(([x, y, w, h]) => <g key={`${x}-${y}`}>
        <rect x={x} y={y} width={w || 16} height={h || 16} className="fill-card" />
        <rect x={x} y={y} width={w || 16} height={h || 16} {...line} strokeWidth="2" opacity="0.7" />
        <path d={w ? `M ${x} ${y + 8} h ${w}` : `M ${x + 8} ${y} v ${h}`} {...line} strokeWidth="1.5" opacity="0.7" />
      </g>)}
      {/* Doors: the leaf standing open and its swing. The entrance has two leaves. */}
      <path d="M 1020 230 H 1140 M 1020 640 H 1140 M 1180 540 V 680 M 260 940 V 860 M 420 940 V 860" {...line} strokeWidth="4" opacity="0.65" />
      <path d="M 1140 230 A 120 120 0 0 1 1020 350 M 1140 640 A 120 120 0 0 1 1020 760 M 1180 680 A 140 140 0 0 0 1320 540 M 260 860 A 80 80 0 0 1 340 940 M 420 860 A 80 80 0 0 0 340 940" {...line} strokeWidth="1.5" opacity="0.45" />
      {/* The pump room: three pumps, their pipes with valves to the tank, the tank with its manhole, a floor channel and a work bench. */}
      <g opacity="0.75">
        {[170, 270, 370].map((y) => pump(330, y))}
        <path d="M 460 198 H 560 V 398 H 460 M 460 298 H 560 M 560 298 H 654" {...line} strokeWidth="5" opacity="0.7" />
        {[198, 298, 398].map((y) => <path key={y} d={`M 502 ${y - 9} L 526 ${y + 9} V ${y - 9} L 502 ${y + 9} Z`} className="fill-card" stroke="currentColor" strokeWidth="2" />)}
        <circle cx="704" cy="380" r="96" {...soft} opacity="0.07" />
        <circle cx="704" cy="380" r="96" {...line} strokeWidth="3.5" />
        <circle cx="704" cy="380" r="86" {...line} strokeWidth="1.5" opacity="0.6" />
        <circle cx="704" cy="380" r="20" {...line} strokeWidth="2" />
        <path d="M 800 380 H 900 V 68" {...line} strokeWidth="5" opacity="0.7" />
        <path d="M 110 520 H 960 M 110 532 H 960" {...line} strokeWidth="1.5" strokeDasharray="14 6" opacity="0.5" />
        <rect x="90" y="620" width="56" height="210" rx="3" {...line} strokeWidth="2.5" />
        <path d="M 90 690 h 56 M 90 760 h 56" {...line} strokeWidth="1.5" />
        <rect x="560" y="868" width="330" height="48" rx="3" {...line} strokeWidth="2.5" />
        <path d="M 670 868 v 48 M 780 868 v 48" {...line} strokeWidth="1.5" />
      </g>
      {/* The electrical room: a row of cabinets with their doors, a cable ladder in front of them and a desk. */}
      <g opacity="0.75">
        {[0, 1, 2, 3, 4].map((index) => <g key={index}>
          <rect x={1200 + index * 62} y="76" width="62" height="62" {...soft} opacity="0.1" />
          <rect x={1200 + index * 62} y="76" width="62" height="62" {...line} strokeWidth="2.5" />
          <path d={`M ${1206 + index * 62} 138 l 25 14 M ${1256 + index * 62} 138 l -25 14`} {...line} strokeWidth="1.5" opacity="0.6" />
        </g>)}
        <path d="M 1190 176 H 1520 M 1190 192 H 1520 M 1210 176 v 16 M 1240 176 v 16 M 1270 176 v 16 M 1300 176 v 16 M 1330 176 v 16 M 1360 176 v 16 M 1390 176 v 16 M 1420 176 v 16 M 1450 176 v 16 M 1480 176 v 16" {...line} strokeWidth="1.5" opacity="0.6" />
        <rect x="1400" y="450" width="124" height="60" rx="3" {...line} strokeWidth="2.5" />
        <circle cx="1462" cy="430" r="15" {...line} strokeWidth="2" />
      </g>
      {/* The store: shelves along the walls, a double shelf in the middle and two pallets. */}
      <g opacity="0.75">
        {[[1478, 580, 46, 320], [1190, 884, 270, 40], [1290, 700, 50, 150], [1342, 700, 50, 150]].map(([x, y, w, h]) => {
          const bays = Math.round(Math.max(w, h) / 50);
          return <g key={`${x}-${y}`}><rect x={x} y={y} width={w} height={h} {...soft} opacity="0.08" /><rect x={x} y={y} width={w} height={h} {...line} strokeWidth="2.5" />
            <path d={Array.from({ length: bays - 1 }, (_, index) => w > h ? `M ${x + (index + 1) * w / bays} ${y} v ${h}` : `M ${x} ${y + (index + 1) * h / bays} h ${w}`).join(" ")} {...line} strokeWidth="1.5" /></g>;
        })}
        {[1046, 1112].map((x) => <path key={x} d={`M ${x} 800 h 54 v 54 h -54 Z M ${x} 818 h 54 M ${x} 836 h 54`} {...line} strokeWidth="2" opacity="0.7" />)}
      </g>
      <g opacity="0.85">
        <text x="200" y="492" {...text} fontSize="24" fontWeight="600">Pumprum</text>
        <text x="1290" y="330" {...text} fontSize="24" fontWeight="600">Elrum</text>
        <text x="1400" y="620" {...text} fontSize="24" fontWeight="600">Förråd</text>
        <text x="704" y="440" {...text} fontSize="18">Tank</text>
      </g>
    </g>
  </svg>;
}

/**
 * The example site plan for the main map and a place (2026-12-05: an overview of the whole site; 2026-12-11: much better):
 * a fenced site of 160 × 100 m with a road and a gate, the yard's driveways, four buildings (SITE_BUILDINGS, where the example's
 * areas lie) with their doors and gates, a store house, a station kiosk, parking and trees – own simple shapes in the theme's text
 * colour, no map data and nothing from a real place. The buildings, the fence and the gate lie where they always did, so a map saved
 * on the older drawing still fits.
 */
export function SampleSite({ className }: { className?: string }) {
  const line = { stroke: "currentColor", fill: "none" };
  const soft = { fill: "currentColor", stroke: "none" };
  const toPx = (box: { x: number; y: number; w: number; h: number }) => ({ x: box.x * 16, y: box.y * 10, width: box.w * 16, height: box.h * 10 });
  const houses = [...SITE_BUILDINGS.map(toPx), { x: 1280, y: 620, width: 240, height: 240 }];
  const text = { fill: "currentColor", fontFamily: "inherit", opacity: 0.7 };
  // Doors (a gap in the wall with the door's swing) and gates (a wider gap with two short posts), as [x, y, along, kind].
  const doors: [number, number, "h" | "v", "door" | "gate"][] = [
    [336, 440, "h", "door"], [576, 260, "v", "gate"], [920, 400, "h", "door"], [736, 250, "v", "gate"],
    [336, 560, "h", "door"], [448, 705, "v", "gate"], [920, 560, "h", "door"], [640, 705, "v", "gate"], [1184, 720, "v", "door"], [1280, 720, "v", "door"],
  ];
  // A tree seen from above: a crown of seven small bows round the trunk.
  const crown = (cx: number, cy: number, radius = 15, bows = 7) => {
    const at = (index: number) => { const angle = index / bows * 2 * Math.PI; return `${(cx + radius * Math.cos(angle)).toFixed(1)} ${(cy + radius * Math.sin(angle)).toFixed(1)}`; };
    const bow = (radius * Math.sin(Math.PI / bows) * 1.15).toFixed(1);
    return `M ${at(0)} ${Array.from({ length: bows }, (_, index) => `A ${bow} ${bow} 0 0 1 ${at(index + 1)}`).join(" ")} Z`;
  };
  const trees: [number, number][] = [
    ...[130, 230, 330, 430, 530, 630, 730, 830].map((y): [number, number] => [68, y]),
    ...[160, 280, 400, 520, 640, 760, 880, 1000].map((x): [number, number] => [x, 863]),
    [640, 150], [660, 330], [1200, 300], [1240, 420],
  ];
  return <svg viewBox="0 0 1600 1000" preserveAspectRatio="none" className={className} role="img" aria-label="Exempelritning: objektsritning med fyra byggnader, förråd, parkering och infart">
    <rect x="0" y="0" width="1600" height="1000" className="fill-card" />
    <g className="text-muted-foreground">
      {/* The road along the bottom: its surface, its edges and its centre line. */}
      <path d="M 0 952 H 1600" {...line} strokeWidth={70} opacity={0.12} />
      <path d="M 0 917 H 1060 M 1200 917 H 1600 M 0 987 H 1600" {...line} strokeWidth={2} opacity={0.35} />
      <path d="M 0 952 H 1600" {...line} strokeWidth={3} strokeDasharray="28 22" opacity={0.45} />
      {/* The yard's driveways, one surface: in at the gate, up past the store house, the lane between the rows and the parking. */}
      <path d="M 1060 917 H 1200 V 885 H 1060 Z M 1060 846 H 1274 V 885 H 1060 Z M 1192 548 H 1274 V 885 H 1192 Z M 96 446 H 1548 V 554 H 96 Z M 454 554 H 634 V 846 H 454 Z M 1392 130 H 1548 V 446 H 1392 Z M 582 215 H 730 V 300 H 582 Z"
        {...soft} opacity={0.07} />
      {/* The fence round the site, open at the gate, with the gate's two leaves standing open. */}
      <path d="M 1200 885 H 1560 V 40 H 40 V 885 H 1060" {...line} strokeWidth={5} strokeDasharray="4 14" strokeLinecap="round" opacity={0.6} />
      <path d="M 1060 885 L 1012 842 M 1200 885 L 1248 842" {...line} strokeWidth={4} strokeLinecap="round" opacity={0.55} />
      {/* Trees along the fence and in the yard. */}
      {trees.map(([x, y], index) => <g key={index} opacity={0.5}><path d={crown(x, y)} {...soft} opacity={0.18} /><path d={crown(x, y)} {...line} strokeWidth={2} strokeLinejoin="round" /><circle cx={x} cy={y} r={2.5} {...soft} /></g>)}
      {/* Parking: seven bays on the right, and two by the station. */}
      <path d="M 1404 150 H 1536 M 1404 192 H 1536 M 1404 234 H 1536 M 1404 276 H 1536 M 1404 318 H 1536 M 1404 360 H 1536 M 1404 402 H 1536 M 1404 444 H 1536 M 1536 150 V 444" {...line} strokeWidth={3} opacity={0.4} />
      <text x="1438" y="120" {...text} fontSize={24}>Parkering</text>
      {/* The buildings and the store house: the body, the outer wall, the eaves inside it and the ridge. */}
      {houses.map((box, index) => {
        const wide = box.width >= box.height;
        return <g key={index}>
          <rect {...box} rx="4" {...soft} opacity={0.08} />
          <rect {...box} rx="4" {...line} strokeWidth={7} opacity={0.75} />
          <rect x={box.x + 14} y={box.y + 14} width={box.width - 28} height={box.height - 28} {...line} strokeWidth={1.5} opacity={0.3} />
          <path d={wide ? `M ${box.x + 14} ${box.y + box.height / 2} H ${box.x + box.width - 14}` : `M ${box.x + box.width / 2} ${box.y + 14} V ${box.y + box.height - 14}`} {...line} strokeWidth={2} strokeDasharray="16 10" opacity={0.3} />
        </g>;
      })}
      {/* Doors and gates: the wall is opened (the card's colour over it), then the door's leaf or the gate's posts. */}
      {doors.map(([x, y, along, kind], index) => {
        const half = kind === "gate" ? 34 : 18;
        return <g key={index}>
          <path d={along === "h" ? `M ${x - half} ${y} H ${x + half}` : `M ${x} ${y - half} V ${y + half}`} className="stroke-card" strokeWidth={9} fill="none" />
          {kind === "gate"
            ? <path d={along === "h" ? `M ${x - half} ${y - 7} V ${y + 7} M ${x + half} ${y - 7} V ${y + 7}` : `M ${x - 7} ${y - half} H ${x + 7} M ${x - 7} ${y + half} H ${x + 7}`} {...line} strokeWidth={5} opacity={0.8} />
            : <path d={along === "h" ? `M ${x - half} ${y} A ${2 * half} ${2 * half} 0 0 1 ${x + half} ${y + (y < 500 ? 2 * half : -2 * half)} ` : `M ${x} ${y - half} A ${2 * half} ${2 * half} 0 0 ${x > 1200 ? 0 : 1} ${x + (x > 1200 ? -2 * half : 2 * half)} ${y + half}`} {...line} strokeWidth={2} strokeDasharray="6 6" opacity={0.6} />}
        </g>;
      })}
      {/* Roof units on the two large buildings. */}
      <path d="M 180 170 h 44 v 32 h -44 Z M 440 170 h 44 v 32 h -44 Z M 760 610 h 44 v 32 h -44 Z M 1040 610 h 44 v 32 h -44 Z M 1000 610 h 0" {...line} strokeWidth={2} opacity={0.4} />
      {/* The station kiosk at the top of the feed, and the walkways between the doors. */}
      <rect x="1308" y="52" width="72" height="56" rx="3" {...soft} opacity={0.1} />
      <rect x="1308" y="52" width="72" height="56" rx="3" {...line} strokeWidth={4} opacity={0.7} />
      <path d="M 336 446 V 554 M 920 406 V 554 M 1190 720 H 1274" {...line} strokeWidth={14} opacity={0.1} />
      <path d="M 336 446 V 554 M 920 406 V 554" {...line} strokeWidth={2} strokeDasharray="10 8" opacity={0.35} />
      {/* North, and the names of the ways in. */}
      <g opacity={0.65}>
        <circle cx="1238" cy="150" r="34" {...line} strokeWidth={2} />
        <path d="M 1238 122 L 1252 170 L 1238 160 L 1224 170 Z" {...soft} />
        <text x="1229" y="108" {...text} fontSize={22} opacity={1}>N</text>
      </g>
      <text x="1092" y="962" {...text} fontSize={26}>Infart</text>
    </g>
  </svg>;
}

/** The example drawing a map's background names. */
export function SampleDrawing({ drawing, className }: { drawing?: "site"; className?: string }) {
  return drawing === "site" ? <SampleSite className={className} /> : <SamplePlan className={className} />;
}
