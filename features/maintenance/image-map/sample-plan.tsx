import { SITE_BUILDINGS } from "@/lib/maintenance/image-map";

/**
 * Bildkarta: the built-in example drawing (an own, simple floor plan; no third-party picture). Three rooms – Pumprum,
 * Elrum and Förråd – a tank and two machine outlines, drawn in the theme's colours so it reads in light and dark. Its proportions
 * are SAMPLE_ASPECT (1600 × 1000).
 */
export function SamplePlan({ className }: { className?: string }) {
  const wall = { stroke: "currentColor", strokeWidth: 14, strokeLinecap: "square" as const, fill: "none" };
  const thin = { stroke: "currentColor", strokeWidth: 4, fill: "none", opacity: 0.55 };
  const label = { fill: "currentColor", fontSize: 34, fontFamily: "inherit", opacity: 0.7 };
  return <svg viewBox="0 0 1600 1000" preserveAspectRatio="none" className={className} role="img" aria-label="Exempelritning: pumprum, elrum och förråd">
    <rect x="0" y="0" width="1600" height="1000" className="fill-card" />
    <g className="text-muted-foreground">
      {/* Outer walls with the entrance at the bottom left. */}
      <path d="M 60 60 H 1540 V 940 H 420 M 260 940 H 60 V 60" {...wall} />
      {/* The wall between the pump room and the rooms on the right, with a door to each. */}
      <path d="M 1020 60 V 230 M 1020 350 V 640 M 1020 760 V 940" {...wall} />
      <path d="M 1020 540 H 1180 M 1320 540 H 1540" {...wall} />
      {/* Doors' swing. */}
      <path d="M 1020 230 A 120 120 0 0 1 1140 350" {...thin} strokeDasharray="10 10" />
      <path d="M 1020 640 A 120 120 0 0 1 1140 760" {...thin} strokeDasharray="10 10" />
      <path d="M 260 940 A 160 160 0 0 1 420 780" {...thin} strokeDasharray="10 10" />
      {/* The pump room: a machine outline, a tank and a pump base. */}
      <rect x="360" y="220" width="240" height="160" rx="10" {...thin} />
      <circle cx="704" cy="380" r="96" {...thin} />
      <rect x="300" y="580" width="120" height="80" rx="8" {...thin} />
      {/* The electrical room's cabinets along the wall. */}
      <rect x="1200" y="80" width="300" height="60" rx="6" {...thin} />
      {/* Shelves in the store. */}
      <path d="M 1080 600 V 900 M 1500 600 V 900 M 1160 900 H 1420" {...thin} strokeWidth={10} />
      <text x="110" y="130" {...label}>Pumprum</text>
      <text x="1080" y="130" {...label}>Elrum</text>
      <text x="1110" y="590" {...label}>Förråd</text>
      <text x="640" y="500" {...label} fontSize={26}>Tank</text>
    </g>
  </svg>;
}

/**
 * The example site plan for the main map and a place (2026-12-05: an overview of the whole site): a fence, a road with a
 * gate, four buildings (SITE_BUILDINGS, where the example's areas lie) and a small store house – own simple shapes, no map data.
 */
export function SampleSite({ className }: { className?: string }) {
  const line = { stroke: "currentColor", fill: "none" };
  const toPx = (box: { x: number; y: number; w: number; h: number }) => ({ x: box.x * 16, y: box.y * 10, width: box.w * 16, height: box.h * 10 });
  return <svg viewBox="0 0 1600 1000" preserveAspectRatio="none" className={className} role="img" aria-label="Exempelritning: översikt över området med fyra byggnader">
    <rect x="0" y="0" width="1600" height="1000" className="fill-card" />
    <g className="text-muted-foreground">
      {/* The road along the bottom, with its centre line. */}
      <path d="M 0 952 H 1600" {...line} strokeWidth={70} opacity={0.12} />
      <path d="M 0 952 H 1600" {...line} strokeWidth={3} strokeDasharray="28 22" opacity={0.45} />
      {/* The fence round the site, open at the gate. */}
      <path d="M 1200 885 H 1560 V 40 H 40 V 885 H 1060" {...line} strokeWidth={5} strokeDasharray="4 14" strokeLinecap="round" opacity={0.6} />
      {/* The buildings, and the store house to the right. */}
      {SITE_BUILDINGS.map((box, index) => <rect key={index} {...toPx(box)} rx="8" {...line} strokeWidth={6} opacity={0.7} />)}
      <rect x="1280" y="620" width="240" height="240" rx="8" {...line} strokeWidth={6} opacity={0.7} />
      {/* Paths between the buildings and over to the store house. */}
      <path d="M 336 440 V 560 M 920 400 V 560 M 1184 720 H 1280" {...line} strokeWidth={6} opacity={0.35} />
      <text x="1085" y="935" fill="currentColor" fontSize={28} opacity={0.75}>Infart</text>
    </g>
  </svg>;
}

/** The example drawing a map's background names. */
export function SampleDrawing({ drawing, className }: { drawing?: "site"; className?: string }) {
  return drawing === "site" ? <SampleSite className={className} /> : <SamplePlan className={className} />;
}
