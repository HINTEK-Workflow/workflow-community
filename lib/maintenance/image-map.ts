import { z } from "zod";
import { emptyPlan, floorPlanSchema, samplePremises, SAMPLE_SHEET, type FloorPlan } from "./floor-plan";

/**
 * Bildkarta (2026-12-04, made real 2026-12-05): the rules of a picture map in Underhåll without a database – shared by the
 * server (./image-map-server.ts), the tab (features/maintenance/image-map/) and the unit tests.
 *
 * A background picture with buttons, areas, lines and symbols; every button, area and symbol points at something that exists in
 * Workflow (a place, machine or part in the tree, Förråd, a driftrond) – never a free address. Kept small on purpose: no CAD; since
 * 2026-12-07 a map may also hold a drawn floor plan with a scale in mm (./floor-plan.ts). Positions are per cent of the picture (0–100 across, 0–100 down), so the map follows the picture at any width.
 *
 * Every node of the tree may have a map of its own: Alla platser (the main map, Huvudkarta), each place, each machine and each
 * part. A map may only point at what lies in its own node's subtree – the main map at anything, a place at what is under it, a
 * machine at its own parts – and at Förråd and the driftronder done on that subtree. The one exception is Gå till, a shortcut to
 * any node of the whole tree. A saved target outside the subtree (after a move in the tree) shows as "Målet finns inte längre
 * här". A node without a map of its own shows the nearest map above where it is drawn, marked.
 */

/** What an element points at. `all` (the main map) only from a Gå till; `round` is a driftrond (its schedule's id). */
export type MapTarget = { kind: "part"; id: string; floor?: string } | { kind: "place"; id: string; floor?: string } | { kind: "all"; floor?: string } | { kind: "store" } | { kind: "round"; id: string };

/**
 * The symbols (2026-12-11: Lucide's line icons and Workflow's own drawings – features/maintenance/image-map/symbols.tsx), in the
 * order the chooser shows them. The keys are what a saved map holds; the picture behind a key may change, the key never does.
 */
export const SYMBOLS = [
  "sensor", "temperature", "pressure", "level", "flow", "alarm", "smoke",
  "machine", "motor", "pump", "fan", "valve", "filter", "compressor", "conveyor", "hoist",
  "panel", "substation", "transformer", "outlet", "light", "generator", "charger", "heating", "cooling", "water",
  "door", "gate", "estop", "extinguisher", "store",
] as const;
export type SymbolKind = (typeof SYMBOLS)[number];
/** Each symbol's name, and a short one for the chooser's tiles. */
export const SYMBOL: Record<SymbolKind, { label: string; short: string }> = {
  sensor: { label: "Givare", short: "Givare" },
  temperature: { label: "Temperaturgivare", short: "Temperatur" },
  pressure: { label: "Tryckgivare", short: "Tryck" },
  level: { label: "Nivågivare", short: "Nivå" },
  flow: { label: "Flödesmätare", short: "Flöde" },
  valve: { label: "Ventil", short: "Ventil" },
  pump: { label: "Pump", short: "Pump" },
  fan: { label: "Fläkt", short: "Fläkt" },
  motor: { label: "Motor", short: "Motor" },
  panel: { label: "Elcentral", short: "Elcentral" },
  generator: { label: "Generator", short: "Generator" },
  filter: { label: "Filter", short: "Filter" },
  extinguisher: { label: "Brandsläckare", short: "Släckare" },
  alarm: { label: "Larm", short: "Larm" },
  store: { label: "Förråd", short: "Förråd" },
  // More symbols for drift and underhåll in el, VVS, ventilation, fastighet and industri (2026-12-07).
  machine: { label: "Maskin", short: "Maskin" },
  estop: { label: "Nödstopp", short: "Nödstopp" },
  door: { label: "Dörr", short: "Dörr" },
  gate: { label: "Port", short: "Port" },
  outlet: { label: "Eluttag", short: "Eluttag" },
  light: { label: "Belysning", short: "Belysning" },
  heating: { label: "Värme", short: "Värme" },
  cooling: { label: "Kyla", short: "Kyla" },
  water: { label: "Vatten och avlopp", short: "Vatten" },
  hoist: { label: "Kran och lyft", short: "Lyft" },
  conveyor: { label: "Transportband", short: "Band" },
  compressor: { label: "Tryckluft", short: "Tryckluft" },
  smoke: { label: "Brandlarm", short: "Brandlarm" },
  charger: { label: "Laddplats", short: "Laddplats" },
  substation: { label: "Nätstation", short: "Nätstation" },
  transformer: { label: "Transformator", short: "Trafo" },
};
/**
 * The symbol for a machine dragged from the tree onto the map (2026-12-07): from its type, else its name – an Elcentral for a
 * central, a Pump for a pump … – and the plain Maskin when nothing matches. Only a picture; the person can change it.
 */
const TYPE_SYMBOLS: [RegExp, SymbolKind][] = [
  [/nödstopp/i, "estop"],
  [/brandlarm|rökdetektor|branddetektor/i, "smoke"],
  [/släckare/i, "extinguisher"],
  [/laddbox|laddstolpe|laddplats|laddpunkt/i, "charger"],
  [/generator|reservkraft|elverk/i, "generator"],
  // Before the central: "Kopplingsstation" and "Nätstation" are stations, not cabinets.
  [/nätstation|kopplingsstation|transformatorstation|nätstn/i, "substation"],
  [/transformator|trafo/i, "transformer"],
  [/elcentral|central|ställverk|elskåp|apparatskåp|kopplingsskåp|tavla/i, "panel"],
  [/uttag/i, "outlet"],
  [/belysning|armatur|lampa/i, "light"],
  [/kyl|frys/i, "cooling"],
  [/värme|panna|radiator/i, "heating"],
  [/fläkt|ventilation|luftbehandling/i, "fan"],
  [/kompressor|tryckluft/i, "compressor"],
  [/pump/i, "pump"],
  [/vattenkran|vatten|avlopp|tappvatten/i, "water"],
  [/transportband|transportör|conveyor/i, "conveyor"],
  [/kran|lyft|hiss|travers|truck/i, "hoist"],
  [/ventil/i, "valve"],
  [/filter/i, "filter"],
  [/motor/i, "motor"],
  [/temperatur|termometer/i, "temperature"],
  [/tryck/i, "pressure"],
  [/nivå/i, "level"],
  [/flöde/i, "flow"],
  [/larm/i, "alarm"],
  [/givare|sensor|mätare/i, "sensor"],
  [/port/i, "gate"],
  [/dörr/i, "door"],
  [/förråd|lager/i, "store"],
];
export const symbolForType = (text: string): SymbolKind => TYPE_SYMBOLS.find(([pattern]) => pattern.test(text))?.[1] ?? "machine";
/** Egna symboler (lib/maintenance/map-symbols.ts): a company symbol's key on the map is "custom:<id>"; a built-in key has no colon. */
export const CUSTOM_SYMBOL_PREFIX = "custom:";
export type CustomSymbolKey = `custom:${string}`;
export const isCustomSymbol = (key: string): key is CustomSymbolKey => /^custom:[a-z0-9-]{1,32}$/.test(key);
/** A saved symbol's kind; one this version does not know (a map saved by another version) is shown as a plain Givare. */
export const symbolOf = (kind: string): SymbolKind => (SYMBOLS as readonly string[]).includes(kind) ? kind as SymbolKind : "sensor";

export const LINE_STYLES = ["pipe", "cable", "other"] as const;
export type LineStyle = (typeof LINE_STYLES)[number];
export const LINE_STYLE_LABEL: Record<LineStyle, string> = { pipe: "Rör", cable: "Kabel", other: "Annat" };

/** `floor`: the floor the element lies on when not the first (./floors.ts). */
type Base = { id: string; label: string; floor?: string };
export type MapButton = Base & { type: "button"; x: number; y: number; target: MapTarget | null };
export type MapArea = Base & { type: "area"; x: number; y: number; w: number; h: number; target: MapTarget | null };
export type MapLine = Base & { type: "line"; x1: number; y1: number; x2: number; y2: number; style: LineStyle };
/** `symbol`: a built-in symbol, or one of the company's own ("custom:<id>"). */
export type MapSymbol = Base & { type: "symbol"; x: number; y: number; symbol: SymbolKind | CustomSymbolKey; target: MapTarget | null };
/**
 * Gå till (2026-12-05: "oavsett nivå måste man kunna välja genvägsknapp till en annan nivå"): a shortcut to any node of the
 * whole tree – the main map, a place, a machine or a part – the one stated exception from the subtree rule.
 */
export type MapGoto = Base & { type: "goto"; x: number; y: number; target: MapTarget | null };
export type MapElement = MapButton | MapArea | MapLine | MapSymbol | MapGoto;
export type ElementType = MapElement["type"];
export const ELEMENT_LABEL: Record<ElementType, string> = { button: "Knapp", area: "Ruta", line: "Linje", symbol: "Symbol", goto: "Gå till" };

/**
 * The background: one of the two example drawings (Rumsritning, or Objektsritning with `drawing: "site"`), one of the company's
 * part pictures (Bilder), a picture uploaded for maps, or none but the drawn floor plan (`plan`). Never an address.
 */
export type MapBackground = { kind: "sample"; drawing?: "site" } | { kind: "image"; imageId: string; name: string } | { kind: "upload"; imageId: string; name: string } | { kind: "plan" };
/**
 * A map: its background, its proportions, its elements and – since 2026-12-07 – its drawn floor plan and scale (./floor-plan.ts):
 * walls, doors, gates and room names in mm, drawn alone (`background.kind === "plan"`) or on top of a picture. A map saved before has
 * no plan and opens as it was.
 */
export type ImageMap = { background: MapBackground; /** Width / height of the background. */ aspect: number; elements: MapElement[]; plan?: FloorPlan | null };
/** A map as the server keeps it: `version` for the optimistic lock (a save with an older one is refused). */
export type StoredImageMap = ImageMap & { version: number };

export const SAMPLE_ASPECT = 1.6;
export const MAX_ELEMENTS = 300;
export const LABEL_MAX = 60;
export const emptyMap = (background: MapBackground = { kind: "sample" }): ImageMap => ({ background, aspect: SAMPLE_ASPECT, elements: [] });

// ---------- What the server accepts ----------

const id = z.string().trim().min(1).max(100);
const percent = z.number().finite().min(0).max(100);
const label = z.string().max(LABEL_MAX).default("");
const targetSchema = z.discriminatedUnion("kind", [
  // `floor`: a Gå till to one floor of the node's map (2026-12-07).
  z.object({ kind: z.literal("part"), id, floor: id.optional() }), z.object({ kind: z.literal("place"), id, floor: id.optional() }), z.object({ kind: z.literal("all"), floor: id.optional() }),
  z.object({ kind: z.literal("store") }), z.object({ kind: z.literal("round"), id }),
]).nullable().default(null);
const point = { id, label, x: percent, y: percent, target: targetSchema, floor: id.optional() };
export const imageMapElementSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("button"), ...point }),
  z.object({ type: z.literal("goto"), ...point }),
  // A symbol this version does not know is kept as a Givare (symbolOf), never refused; a company's own symbol keeps its key.
  z.object({ type: z.literal("symbol"), ...point, symbol: z.string().max(40).transform((value): SymbolKind | CustomSymbolKey => isCustomSymbol(value) ? value : symbolOf(value)) }),
  z.object({ type: z.literal("area"), id, label, x: percent, y: percent, w: z.number().finite().min(1).max(100), h: z.number().finite().min(1).max(100), target: targetSchema, floor: id.optional() }),
  z.object({ type: z.literal("line"), id, label, x1: percent, y1: percent, x2: percent, y2: percent, style: z.enum(LINE_STYLES).catch("other"), floor: id.optional() }),
]);
export const imageMapBackgroundSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("sample"), drawing: z.literal("site").optional() }),
  z.object({ kind: z.literal("image"), imageId: id, name: z.string().max(200).default("") }),
  z.object({ kind: z.literal("upload"), imageId: id, name: z.string().max(200).default("") }),
  z.object({ kind: z.literal("plan") }),
]);
export const imageMapInputSchema = z.object({
  background: imageMapBackgroundSchema,
  aspect: z.number().finite().min(0.2).max(5),
  elements: z.array(imageMapElementSchema).max(MAX_ELEMENTS, `Högst ${MAX_ELEMENTS} saker på en bildkarta.`),
  plan: floorPlanSchema.nullable().default(null),
}).superRefine((value, context) => {
  const seen = new Set<string>();
  for (const element of value.elements) {
    if (seen.has(element.id)) context.addIssue({ code: "custom", path: ["elements"], message: "Två saker på kartan har samma id." });
    seen.add(element.id);
  }
});
export type ImageMapInput = z.output<typeof imageMapInputSchema>;

// ---------- Driftrondens punkter ----------

/**
 * A driftrond done on the map's subtree (its work orders' machine lies there) and how its latest protocol went: Kontrollerad (done,
 * no open brist), Brist (an open brist without a work order) or Ej kontrollerad (not done yet). `day` is the latest occurrence.
 */
export type RoundStatus = "checked" | "unchecked" | "fault";
export type RoundPoint = { id: string; title: string; status: RoundStatus; day: string | null };
export const ROUND_STATUS: Record<RoundStatus, { label: string; tone: "success" | "neutral" | "danger" }> = {
  checked: { label: "Kontrollerad", tone: "success" },
  unchecked: { label: "Ej kontrollerad", tone: "neutral" },
  fault: { label: "Brist", tone: "danger" },
};

// ---------- The tree: who owns a map, and what it may point at ----------

/** Whose map it is: Alla platser (the main map), a place, or a machine or part. */
export type MapOwner = { kind: "all" } | { kind: "place"; id: string } | { kind: "part"; id: string };
export const MAIN_MAP_NAME = "Huvudkarta";
/** The tree as the page and the server have it. A machine is a part without a parent; its place is `placeId`. */
export type MapTree = {
  places: readonly { id: string; parentId: string | null; name: string }[];
  parts: readonly { id: string; parentId: string | null; placeId: string | null; name: string;
    /** The machine's type (Typ): the symbol a machine dragged onto the map gets. Only the page's tree has it. */
    partType?: string;
    /** What is wrong on it or under it (Felanmäld, Ur drift: danger; Service snart: warning): the dot on a linked symbol. Only the page's tree has it. */
    alert?: "danger" | "warning" | null;
  }[];
};
export const sameOwner = (a: MapOwner, b: MapOwner) => a.kind === b.kind && (a.kind === "all" || a.id === (b as { id: string }).id);
/** The node a target opens, or null for Förråd and a driftrond. */
export const targetOwner = (target: MapTarget | null): MapOwner | null =>
  target?.kind === "all" ? { kind: "all" } : target?.kind === "part" || target?.kind === "place" ? { kind: target.kind, id: target.id } : null;
/** A short key per owner: "all", "place.<id>" or "part.<id>" (the list of nodes that have a map of their own). */
export const ownerKey = (owner: MapOwner) => owner.kind === "all" ? "all" : `${owner.kind}.${owner.id}`;

/** Something a map may point at: a place, machine or part in the owner's subtree with its way down, or a driftrond (`round`). */
export type TargetPart = { kind: "part" | "place" | "round"; id: string; name: string; path: string };

const parentsOf = (tree: MapTree) => ({ places: new Map(tree.places.map((place) => [place.id, place])), parts: new Map(tree.parts.map((part) => [part.id, part])) });
/** The node above, or null above Alla platser. A machine without a known place is under Alla platser (as Utan plats). */
function ownerAbove(owner: MapOwner, tree: MapTree, byId = parentsOf(tree)): MapOwner | null {
  if (owner.kind === "all") return null;
  if (owner.kind === "place") {
    const parent = byId.places.get(owner.id)?.parentId;
    return parent && byId.places.has(parent) ? { kind: "place", id: parent } : { kind: "all" };
  }
  const part = byId.parts.get(owner.id);
  if (part?.parentId && byId.parts.has(part.parentId)) return { kind: "part", id: part.parentId };
  return part?.placeId && byId.places.has(part.placeId) ? { kind: "place", id: part.placeId } : { kind: "all" };
}
/** Whether the node is in the tree (the main map always is). */
export function ownerExists(owner: MapOwner, tree: MapTree): boolean {
  if (owner.kind === "all") return true;
  return owner.kind === "place" ? tree.places.some((place) => place.id === owner.id) : tree.parts.some((part) => part.id === owner.id);
}
export function ownerName(owner: MapOwner, tree: MapTree): string {
  if (owner.kind === "all") return MAIN_MAP_NAME;
  return (owner.kind === "place" ? tree.places.find((place) => place.id === owner.id) : tree.parts.find((part) => part.id === owner.id))?.name ?? "";
}
/** The way from the main map down to the owner (Huvudkarta › Garage Strömvägen 12 › Laddcentral LC1), the owner last. */
export function ownerChain(owner: MapOwner, tree: MapTree): { owner: MapOwner; name: string }[] {
  const byId = parentsOf(tree);
  const chain: { owner: MapOwner; name: string }[] = [];
  for (let step: MapOwner | null = owner; step && chain.length < 60; step = ownerAbove(step, tree, byId)) chain.unshift({ owner: step, name: ownerName(step, tree) });
  return chain;
}

/**
 * What a map may point at (2026-12-05: "går jag ner i menyn kan den kartan bara visa det som är i den nivån"): every place,
 * machine and part in the owner's subtree, the owner itself left out. Each has its way down from the owner as `path`.
 */
export function subtreeTargets(owner: MapOwner, tree: MapTree): TargetPart[] {
  const byId = parentsOf(tree);
  const out: TargetPart[] = [];
  const nodes: { node: MapOwner & { kind: "place" | "part" }; name: string }[] = [
    ...tree.places.map((place) => ({ node: { kind: "place" as const, id: place.id }, name: place.name })),
    ...tree.parts.map((part) => ({ node: { kind: "part" as const, id: part.id }, name: part.name })),
  ];
  for (const { node, name } of nodes) {
    if (sameOwner(node, owner)) continue;
    const way: string[] = [];
    let inside = false;
    for (let up = ownerAbove(node, tree, byId); up && way.length < 60; up = ownerAbove(up, tree, byId)) {
      if (sameOwner(up, owner)) { inside = true; break; }
      way.unshift(ownerName(up, tree));
    }
    if (inside) out.push({ kind: node.kind, id: node.id, name, path: way.join(" › ") });
  }
  return out.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "place" ? -1 : 1) || `${a.path} › ${a.name}`.localeCompare(`${b.path} › ${b.name}`, "sv"));
}
/** The machines and parts in the owner's subtree, the owner itself included when it is a part (where its driftronder are done). */
export function subtreePartIds(owner: MapOwner, tree: MapTree): string[] {
  const below = subtreeTargets(owner, tree).filter((item) => item.kind === "part").map((item) => item.id);
  return owner.kind === "part" ? [owner.id, ...below] : below;
}
/** The driftronder as targets, after the places and parts. */
export const roundTargets = (rounds: readonly RoundPoint[]): TargetPart[] => rounds.map((round) => ({ kind: "round", id: round.id, name: round.title, path: "" }));

/** What a target is called, or null when it is not among this map's targets any longer (the element is then flagged). */
export function targetName(target: MapTarget | null, targets: readonly TargetPart[]): string | null {
  if (!target) return null;
  if (target.kind === "store") return "Förråd";
  if (target.kind === "all") return MAIN_MAP_NAME;
  return targets.find((item) => item.kind === target.kind && item.id === target.id)?.name ?? null;
}
export const targetMissing = (target: MapTarget | null, targets: readonly TargetPart[]) => Boolean(target) && targetName(target, targets) === null;
export const MISSING_TEXT = "Målet finns inte längre här";
/** The text an element shows: its own label, else its target's name, else its kind. */
export function elementText(element: MapElement, targets: readonly TargetPart[]): string {
  if (element.label.trim()) return element.label.trim();
  if (element.type === "line") return LINE_STYLE_LABEL[element.style] ?? ELEMENT_LABEL.line;
  const name = targetName(element.target, targets);
  if (element.type === "goto") return name ? `Gå till ${name}` : ELEMENT_LABEL.goto;
  return name ?? (element.type === "symbol" ? (isCustomSymbol(element.symbol) ? "Egen symbol" : SYMBOL[symbolOf(element.symbol)].label) : ELEMENT_LABEL[element.type]);
}
/**
 * What an element may point at: a Gå till the whole tree (`everything`: subtreeTargets of the main map), every other element only
 * its map's subtree and driftronder (`targets`).
 */
export const targetsFor = (element: MapElement, targets: readonly TargetPart[], everything: readonly TargetPart[]) => element.type === "goto" ? everything : targets;

export type MapAbove<M extends ImageMap = ImageMap> = { owner: MapOwner; name: string; map: M; elementId: string; via: string | null };
/**
 * A node without a map of its own (2026-12-05): the nearest map above where it is drawn. Going up, the first map with an
 * element pointing at the node itself wins; else the nearest map that draws a node on the way down to it (that element is marked
 * and `via` names it). Null when no map above draws either – the tab then shows its empty view. `load` gives a node's own map.
 */
export function mapAbove<M extends ImageMap>(owner: MapOwner, tree: MapTree, load: (owner: MapOwner) => M | null): MapAbove<M> | null {
  const chain = ownerChain(owner, tree);
  const below = chain.map((step) => step.owner);
  let nearestVia: MapAbove<M> | null = null;
  for (let index = chain.length - 2; index >= 0; index -= 1) {
    const map = load(chain[index].owner);
    if (!map) continue;
    // Where the node is drawn: a button, area or symbol pointing at it (a Gå till is a shortcut, not the node's place on the map).
    const pointsAt = (node: MapOwner) => map.elements.find((element) => {
      if (element.type === "line" || element.type === "goto") return false;
      const at = targetOwner(element.target);
      return at ? sameOwner(at, node) : false;
    });
    const exact = pointsAt(owner);
    if (exact) return { owner: chain[index].owner, name: chain[index].name, map, elementId: exact.id, via: null };
    if (!nearestVia) {
      for (let step = below.length - 2; step > index; step -= 1) {
        const hit = pointsAt(below[step]);
        if (hit) { nearestVia = { owner: chain[index].owner, name: chain[index].name, map, elementId: hit.id, via: chain[step].name }; break; }
      }
    }
  }
  return nearestVia;
}

/**
 * The server's check of a map's targets (2026-12-05): a button, area or symbol may point only at a place, machine or part in
 * the owner's subtree (`targets`), at Förråd or at a driftrond done there (`rounds`); a Gå till at the main map or any node of the
 * company's tree (`everything`); a line at nothing. A target the saved map already had on the same element is kept even when it has
 * left the subtree since (it shows as "Målet finns inte längre här" until someone chooses a new one), as long as it is still the
 * company's (`stillOurs`). Returns the refusal, or null.
 */
export function imageMapTargetProblem(elements: readonly MapElement[], allowed: {
  targets: ReadonlySet<string>; everything: ReadonlySet<string>; rounds: ReadonlySet<string>; stillOurs: ReadonlySet<string>;
  /** The saved map's targets per element id ("part:<id>", "store" …). */
  before: ReadonlyMap<string, string>;
}): string | null {
  for (const element of elements) {
    if (element.type === "line" || !element.target) continue;
    const target = element.target;
    const key = targetKey(target);
    const kept = allowed.before.get(element.id) === key && allowed.stillOurs.has(key);
    if (element.type === "goto") {
      if (target.kind === "store" || target.kind === "round") return "Gå till leder bara till en plats, en maskin, en del eller huvudkartan.";
      if (target.kind === "all" || allowed.everything.has(key) || kept) continue;
      return "Gå till pekar på något som inte finns i företagets träd.";
    }
    if (target.kind === "store") continue;
    if (target.kind === "all") return "Bara Gå till kan leda till huvudkartan.";
    if (target.kind === "round" ? allowed.rounds.has(key) : allowed.targets.has(key)) continue;
    if (kept) continue;
    return target.kind === "round" ? "Driftronden görs inte på något under den här noden." : "Kartan kan bara peka på det som ligger under noden. Välj ett nytt mål.";
  }
  return null;
}
/** A target as one string: "part:<id>", "place:<id>", "round:<id>", "store" or "all". */
export const targetKey = (target: MapTarget) => target.kind === "store" || target.kind === "all" ? target.kind : `${target.kind}:${target.id}`;

// ---------- Geometry ----------

const clamp = (value: number, low = 0, high = 100) => Math.min(high, Math.max(low, value));
const round1 = (value: number) => Math.round(value * 10) / 10;
export const MIN_AREA = 3;

export type Handle = "move" | "resize" | "end1" | "end2";
/** The element after a drag of (dx, dy) per cent by one of its handles, kept inside the picture. */
export function movedElement<T extends MapElement>(element: T, handle: Handle, dx: number, dy: number): T {
  switch (element.type) {
    case "line": {
      if (handle === "end1") return { ...element, x1: round1(clamp(element.x1 + dx)), y1: round1(clamp(element.y1 + dy)) };
      if (handle === "end2") return { ...element, x2: round1(clamp(element.x2 + dx)), y2: round1(clamp(element.y2 + dy)) };
      const mx = clamp(dx, -Math.min(element.x1, element.x2), 100 - Math.max(element.x1, element.x2));
      const my = clamp(dy, -Math.min(element.y1, element.y2), 100 - Math.max(element.y1, element.y2));
      return { ...element, x1: round1(element.x1 + mx), y1: round1(element.y1 + my), x2: round1(element.x2 + mx), y2: round1(element.y2 + my) };
    }
    case "area":
      if (handle === "resize") return { ...element, w: round1(clamp(element.w + dx, MIN_AREA, 100 - element.x)), h: round1(clamp(element.h + dy, MIN_AREA, 100 - element.y)) };
      return { ...element, x: round1(clamp(element.x + dx, 0, 100 - element.w)), y: round1(clamp(element.y + dy, 0, 100 - element.h)) };
    default:
      return { ...element, x: round1(clamp(element.x + dx)), y: round1(clamp(element.y + dy)) };
  }
}

export const newElementId = () => `el-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
/** A new element of a type, centred on (x, y) per cent. */
export function newElement(type: ElementType, x = 50, y = 50): MapElement {
  const id = newElementId();
  if (type === "button" || type === "goto") return { id, type, label: "", x, y, target: null };
  if (type === "symbol") return { id, type, label: "", x, y, symbol: "sensor", target: null };
  if (type === "area") return { id, type, label: "", x: clamp(x - 10, 0, 80), y: clamp(y - 8, 0, 84), w: 20, h: 16, target: null };
  return { id, type, label: "", x1: clamp(x - 12), y1: y, x2: clamp(x + 12), y2: y, style: "pipe" };
}

// ---------- The examples (Prova med exempel; saved only on Spara) ----------

const roundTarget = (rounds: readonly RoundPoint[], index: number): MapTarget | null => rounds[index] ? { kind: "round", id: rounds[index].id } : null;
/**
 * Prova med exempel on a machine or part (2026-12-11: much better): a drawn premises in real measures (samplePremises in
 * ./floor-plan.ts – walls, doors, gates, windows and room names, all of it the person's to change) with a pipe run and its pump,
 * valve and meters, the feed from the electrical room, and the store – linked to what the part really has (its first part as the
 * button) and to its driftronder, when it has any. Places are per cent of the 24 × 15 m sheet.
 */
export function sampleMap(firstChild: TargetPart | null, rounds: readonly RoundPoint[] = []): ImageMap {
  const id = newElementId;
  const at = (xMm: number, yMm: number) => ({ x: Math.round(xMm / SAMPLE_SHEET.width * 10_000) / 100, y: Math.round(yMm / SAMPLE_SHEET.height * 10_000) / 100 });
  const line = (label: string, style: LineStyle, x1: number, y1: number, x2: number, y2: number): MapLine => {
    const a = at(x1, y1), b = at(x2, y2);
    return { id: id(), type: "line", label, x1: a.x, y1: a.y, x2: b.x, y2: b.y, style };
  };
  const symbol = (kind: SymbolKind, xMm: number, yMm: number, target: MapTarget | null = null): MapSymbol => ({ id: id(), type: "symbol", label: "", ...at(xMm, yMm), symbol: kind, target });
  const store = at(13_300, 10_250), storeEnd = at(22_250, 13_250);
  return {
    background: { kind: "plan" }, aspect: SAMPLE_ASPECT, plan: samplePremises(),
    elements: [
      line("Huvudledning", "pipe", 2600, 7500, 12_100, 7500),
      line("Påfyllning", "pipe", 10_800, 3300, 10_800, 7500),
      line("Matning", "cable", 15_000, 4700, 4500, 4700),
      line("Matning pump", "cable", 4500, 4700, 4500, 7500),
      { id: id(), type: "area", label: "Förråd", x: store.x, y: store.y, w: Math.round((storeEnd.x - store.x) * 100) / 100, h: Math.round((storeEnd.y - store.y) * 100) / 100, target: { kind: "store" } },
      { id: id(), type: "button", label: firstChild ? "" : "Välj mål", ...at(7400, 9800), target: firstChild && firstChild.kind !== "round" ? { kind: firstChild.kind, id: firstChild.id } : null },
      symbol("pump", 4500, 7500, roundTarget(rounds, 0)),
      symbol("valve", 6300, 7500, roundTarget(rounds, 1)),
      symbol("flow", 8100, 7500),
      symbol("temperature", 9500, 7500, roundTarget(rounds, 2)),
      symbol("level", 10_800, 3300),
      symbol("compressor", 10_600, 11_400),
      symbol("fan", 5200, 3000),
      symbol("estop", 2700, 9300),
      symbol("extinguisher", 4350, 12_700),
      symbol("panel", 15_000, 4700),
      symbol("generator", 20_400, 3900),
      symbol("alarm", 15_600, 8700),
    ],
  };
}

/**
 * Prova med exempel on the main map or a place: the site plan (SampleSite in sample-plan.tsx) with its four buildings as areas that
 * lead down to the first places (else machines) right under the owner, so a click goes on to that place's own map; the feed from the
 * station along the yard, and a scale (the site is 160 m wide), so Mät gives real metres.
 */
export const SITE_BUILDINGS = [
  { x: 6, y: 10, w: 30, h: 34 }, { x: 46, y: 10, w: 24, h: 30 }, { x: 6, y: 56, w: 22, h: 28 }, { x: 40, y: 56, w: 34, h: 28 },
] as const;
/** The example site's real width: 160 m. */
export const SAMPLE_SITE_MM = 160_000;
export function sampleSiteMap(next: readonly TargetPart[], rounds: readonly RoundPoint[] = []): ImageMap {
  const nodes = next.filter((item) => item.kind !== "round");
  const symbol = (kind: SymbolKind, x: number, y: number, target: MapTarget | null = null): MapSymbol => ({ id: newElementId(), type: "symbol", label: "", x, y, symbol: kind, target });
  return {
    background: { kind: "sample", drawing: "site" }, aspect: SAMPLE_ASPECT, plan: emptyPlan(SAMPLE_SITE_MM),
    elements: [
      ...SITE_BUILDINGS.map((box, index): MapArea => {
        const target = nodes[index];
        return { id: newElementId(), type: "area", label: target ? "" : "Välj mål", ...box, target: target && target.kind !== "round" ? { kind: target.kind, id: target.id } : null };
      }),
      { id: newElementId(), type: "area", label: "Förråd", x: 80, y: 62, w: 15, h: 24, target: { kind: "store" } },
      { id: newElementId(), type: "line", label: "Matning", x1: 84, y1: 8, x2: 84, y2: 50, style: "cable" },
      { id: newElementId(), type: "line", label: "Matning", x1: 84, y1: 50, x2: 21, y2: 50, style: "cable" },
      symbol("substation", 84, 8),
      symbol("extinguisher", 25.5, 47, roundTarget(rounds, 0)),
      symbol("light", 34, 70),
      symbol("charger", 90.5, 33),
      symbol("gate", 70.6, 88.5),
    ],
  };
}

/**
 * A map the prototype kept in this browser (2026-12-04/05, localStorage `workflow.bildkarta-forslag.<key>`), as a draft to save: its
 * elements as they were, the made-up driftrond points without a target, and a file from the computer (never kept) as the room plan.
 * Null when it cannot be read.
 */
export function legacyMap(raw: unknown): ImageMap | null {
  const value = raw as { version?: unknown; background?: { kind?: unknown; drawing?: unknown; imageId?: unknown; name?: unknown }; aspect?: unknown; elements?: unknown } | null;
  if (!value || value.version !== 1 || !Array.isArray(value.elements)) return null;
  const elements = value.elements.map((element) => {
    const target = (element as { target?: { kind?: unknown; id?: unknown } | null }).target;
    return target?.kind === "round" ? { ...(element as object), target: null } : element;
  });
  const background = value.background?.kind === "image" && typeof value.background.imageId === "string" ? { kind: "image", imageId: value.background.imageId, name: String(value.background.name ?? "") }
    : { kind: "sample", ...(value.background?.drawing === "site" ? { drawing: "site" } : {}) };
  const parsed = imageMapInputSchema.safeParse({ background, aspect: typeof value.aspect === "number" ? value.aspect : SAMPLE_ASPECT, elements });
  return parsed.success ? parsed.data as ImageMap : null;
}
/** The prototype's key of a node's map in this browser. */
export const legacyStorageKey = (owner: MapOwner) => `workflow.bildkarta-forslag.${owner.kind === "all" ? "all" : owner.kind === "place" ? `place.${owner.id}` : owner.id}`;

// ---------- The drawn plan's sheet ----------

/**
 * Rityta (a map drawn without a picture, 2026-12-07): the sheet gets a new real size in mm. The drawn walls keep their place in
 * mm and the elements – kept in per cent of the sheet – are moved so they too stay where they stood in the room. The aspect stays
 * within the map's 0.2–5; what falls outside a smaller sheet is kept at its edge.
 */
export function withSheet(map: ImageMap, widthMm: number, heightMm: number): ImageMap {
  const aspect = Math.min(5, Math.max(0.2, widthMm / heightMm));
  const width = Math.round(widthMm);
  const height = width / aspect;
  const oldWidth = map.plan?.mmPerWidth ?? width;
  const oldHeight = oldWidth / (map.aspect || 1);
  const fx = oldWidth / width, fy = oldHeight / height;
  const x = (value: number) => round1(clamp(value * fx));
  const y = (value: number) => round1(clamp(value * fy));
  const elements = map.elements.map((element): MapElement => {
    if (element.type === "line") return { ...element, x1: x(element.x1), y1: y(element.y1), x2: x(element.x2), y2: y(element.y2) };
    if (element.type === "area") {
      const left = x(element.x), top = y(element.y);
      return { ...element, x: left, y: top, w: round1(clamp(element.w * fx, MIN_AREA, 100 - left)), h: round1(clamp(element.h * fy, MIN_AREA, 100 - top)) };
    }
    return { ...element, x: x(element.x), y: y(element.y) };
  });
  return { ...map, aspect: Math.round(aspect * 1000) / 1000, elements, plan: { ...(map.plan ?? { walls: [], openings: [], rooms: [] }), mmPerWidth: width } };
}
