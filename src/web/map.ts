/**
 * The island as an inline SVG: coastline and communes from src/places/island.json (scripts/build-island.py), with
 * markers placed by the same projection. Colours come from the page's CSS, so the maps follow its light and dark themes.
 */
import gazetteer from "../places/gazetteer.js";
import island from "../places/island.json" with { type: "json" };
import relief from "./relief.json" with { type: "json" };
import routes from "./routes.json" with { type: "json" };
import { ACCUEILS } from "../providers/accueils-medias.js";
import { HIKES_REACH, MAX_ZOOM, zoomControls } from "./carte-zoom.js";
import { nombre } from "../tools/format.js";
import { script } from "./scripts-declares.js";

const [LON0, LAT0, LON1, LAT1] = island.bbox;
export const W = island.w;
export const H = island.h;
/** The island in relief (scripts/build-relief.py), a file of public/; its address changes with its content. */
export const RELIEF_PATH = `/relief-${relief.v}.webp`;
/** The same, RELIEF_LEGER_W wide (scripts/build-relief.py --leger): the map at its size on a phone. */
export const RELIEF_LEGER = `/relief-leger-${relief.leger}.webp`;
export const RELIEF_LEGER_W = 800;
/**
 * The relief under a map, without its file: RELIEF_SCRIPT names it once the page has loaded. Its 166 Ko, found early in
 * the page, shared a slow 4G with the style sheet, which the page's scripts wait for: on /randonnees at 390 px (4G slow,
 * CPU × 4, 07/11/2026), the text came 0.85 s later than without it. Without a script, the island is in its flat colour.
 * `href`: the file named in the page itself, for the home page's map, whose relief is the largest thing of its first
 * screen (its LCP). The full one: the map is wider than RELIEF_LEGER_W pixels on a phone of density 3 (358 px × 3) and
 * on a computer, so the light one named there was replaced by RELIEF_SCRIPT after the load, and that second picture, the
 * larger, made the LCP: 2.9 s at 390 px (4G slow, 150 ms and 1.6 Mbit/s, CPU × 4, 13/12/2026), 1.9 s with the full one
 * named in the page, the style sheet no later (4.1 s and 2.7 s at 560 ms and 1.5 Mbit/s).
 */
const reliefImage = (clip: string, href?: string) =>
  `<image data-relief width="${W}" height="${H}" preserveAspectRatio="none" clip-path="url(#${clip})"${href ? ` href="${href}"` : ""}/>`;
/**
 * The relief 4 times finer (scripts/build-relief.py --fin): the island cut in RELIEF_FIN_N × RELIEF_FIN_N tiles, files
 * of public/ named `${RELIEF_FIN}<column>-<row>.webp`. A zoomed map holds their layer (`rf-<key>`, finLayer()), which
 * FONDS_SCRIPT fills with the tiles in view once the map shows the relief RELIEF_FIN_ZOOM times closer than the whole
 * island, the relief picked: before that, the island's picture is as sharp as the screen.
 */
export const RELIEF_FIN = `/relief-fin-${relief.fin}-`;
export const RELIEF_FIN_N = 4;
export const RELIEF_FIN_ZOOM = 2.5;
/** RELIEF_PATH's width in pixels, the island's whole width; a fine tile's is the same for a quarter of it. */
export const RELIEF_PX = 1200;
export const finLayer = (key: string) => `<g id="rf-${key}" class="rf" clip-path="url(#isl-clip)"></g>`;

/**
 * A commune's relief cut out of the finer one (scripts/build-relief-communes.ts), for its map close up: the frame of its
 * map with a margin, at most RELIEF_COMMUNE_PX wide, the finer relief's own scale for a small commune. It alone covers
 * all the map shows: neither the island's picture nor the finer tiles are asked while the screen needs no more pixels
 * than it has (/enfants/cilaos at 390 px: 199 Ko instead of the island's 166 Ko and two tiles of 206 and 235 Ko).
 * `cadres`: by commune, its place in the map's units and its size in pixels, [x, y, width, height, px wide, px high].
 */
export const RELIEF_COMMUNE_PX = 1100;
/**
 * How much a commune's cut may be stretched on screen before the finer tiles come over it. A cut RELIEF_COMMUNE_PX
 * wide covers its map's frame and margin, a tenth more: on a computer, where the map is about as wide (1 102 px at
 * 1 280), the screen asks some 10 % more pixels than the cut has. At 1.1, the tiles came for every commune cut down to
 * that width, the cut loaded for nothing; at 1.2, a screen of density 1 keeps the cut, a denser one still takes the tiles.
 */
export const RELIEF_COMMUNE_ECART = 1.2;
/** The margin round a commune's frame that its cut keeps, a share of the frame's width: a place added near its edge. */
export const RELIEF_COMMUNE_MARGE = 0.05;
type Cadre = [number, number, number, number, number, number];
const DECOUPES = (relief as unknown as { communes?: { v: string; cadres: Record<string, Cadre> } }).communes;
export const slugRelief = (nom: string) => nom.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const reliefCommunePath = (nom: string) => `/relief-commune-${DECOUPES?.v}-${slugRelief(nom)}.webp`;

/** The cut a commune's map takes: its frame with RELIEF_COMMUNE_MARGE, within the island's, and its size in pixels. */
export function cadreRelief(box: number[]): Cadre {
  const m = box[2] * RELIEF_COMMUNE_MARGE;
  const x0 = Math.max(0, Math.floor(box[0] - m)), y0 = Math.max(0, Math.floor(box[1] - m));
  const x1 = Math.min(W, Math.ceil(box[0] + box[2] + m)), y1 = Math.min(H, Math.ceil(box[1] + box[3] + m));
  const px = Math.min((RELIEF_PX * RELIEF_FIN_N) / W, RELIEF_COMMUNE_PX / (x1 - x0));
  return [x0, y0, x1 - x0, y1 - y0, Math.round((x1 - x0) * px), Math.round((y1 - y0) * px)];
}

/** The commune's cut when it covers its map's frame (within the island's), else none: the island's relief, as before. */
function reliefCommune(nom: string, box: number[]): Cadre | undefined {
  const c = DECOUPES?.cadres[nom];
  if (!c) return undefined;
  const e = 0.01;
  const [x0, y0] = [Math.max(0, box[0]), Math.max(0, box[1])], [x1, y1] = [Math.min(W, box[0] + box[2]), Math.min(H, box[1] + box[3])];
  return x0 >= c[0] - e && y0 >= c[1] - e && x1 <= c[0] + c[2] + e && y1 <= c[1] + c[3] + e ? c : undefined;
}

/**
 * The credit of the island's map, for a page that names its own sources (the footer then names none): the communes'
 * contours (scripts/build-island.py), and what the IGN gives when it is drawn: the relief (scripts/build-relief.py),
 * the BD ORTHO too on a map that zooms (its finer relief), the roads and the names of places (scripts/build-routes.py).
 */
export function mapCredit(html: string): string | undefined {
  if (!html.includes('<use href="#isl"')) return undefined;
  const ign = [
    html.includes("<image data-relief") && ["relief, photographies aériennes", `RGE ALTI, couche Photographies aériennes de la Géoplateforme${html.includes('class="rf"') ? ", BD ORTHO" : ""}`],
    html.includes('<g class="rd"') && [html.includes('<g class="nm"') ? "routes et noms de lieux" : "routes", "BD TOPO"],
  ].filter((x): x is string[] => !!x);
  const what = ign.length === 2 ? `${ign[0][0]}, ${ign[1][0]}` : ign[0]?.[0];
  // The background the visitor picks on a zoomed map, named by FONDS_SCRIPT once chosen.
  const fond = html.includes('class="tabs fonds"') ? '<span class="fd-c"></span>' : "";
  return `<p class="sources">Carte : contours des communes de geo.api.gouv.fr${what ? `, ${what} de l'IGN (${ign.map((x) => x[1]).join(", ")})${fond}, sous Licence Ouverte Etalab 2.0` : " (Licence Ouverte Etalab 2.0)"}.</p>`;
}

export function project(lon: number, lat: number): [number, number] {
  return [Math.round(((lon - LON0) / (LON1 - LON0)) * W), Math.round(((LAT1 - lat) / (LAT1 - LAT0)) * H)];
}

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** ` target="_blank"` for a link to a medium's home page: Freedom asks that it open « dans une nouvelle fenêtre ». */
export const fenetre = (lien?: string) => (lien && ACCUEILS.has(lien) ? ' target="_blank"' : "");

export interface Marker {
  lon: number;
  lat: number;
  /** Short text inside the marker: « 24° », « 15 km/h ». */
  label: string;
  /** Name next to the marker on wide screens, and in the tooltip. */
  name: string;
  color?: string;
  /** Round for a temperature, a pill for anything else. */
  round?: boolean;
  /** A ring rather than a disc (round only): nothing measured lately. */
  hollow?: boolean;
  /** The figure's colour, when white would not read on `color` (a light green pill). */
  ink?: string;
  /** A disc 1.4 times the others' size, with a thick white edge (round only): the one to see first, its shape saying it,
   * not a colour that would read as an alert (a river rising on /crues). */
  big?: boolean;
  /** A triangle, point up, the size of a disc: a hot spot seen by satellite (/feux), its shape saying what it is. */
  triangle?: boolean;
  /** Its name in the tooltip only: for a crowded map where only a few markers need saying. */
  quiet?: boolean;
  /** Where a tap on it leads: the row of the page that details it, or the place's page. */
  href?: string;
  /**
   * A second part of the pill (not round), on the right of `label`, in its own colour: on /mer, a value measured
   * beside a value forecast or computed, each said by its colour (23/12/2026). `label` may then be empty.
   */
  part?: { label: string; color: string; ink?: string };
  /** The value as said aloud, when `label` is a short form (« 24 °C » for « 24° »). */
  say?: string;
  /** The place as said aloud, when `name` already holds the value (« Saint-Pierre » for « Saint-Pierre : 3 libres »). */
  place?: string;
  /**
   * The bubble shown on hover, on a tap or on focus, with the page's script (bubbleOf()): the place, the value in
   * full, then its time and source. Said the same way to a screen reader, as the link's name.
   */
  tip?: { place: string; value: string; detail: string };
  /** The subject it belongs to on a map that lights a subject up (the home page's, accueil-carte.ts): `data-h`. */
  subject?: string;
}

/**
 * A commune of the map and its bubble (carte-points.ts, the brand charter of the maps): its name, then `say`, what the
 * map shows of it. `href`, where it leads (the card of its zone, its page): without it, the bubble alone (a commune
 * without a station of /velos).
 */
export interface ZoneLink {
  href?: string;
  say?: string;
}

/** Wide enough for a finger on a phone, where the map is a third of its size: about 44 px across. */
const HIT = 66;

/**
 * Each linked marker's hit radius: at most half the way to the nearest other one, so that no two overlap and a tap
 * between them goes to the closer; never under the marker's own size.
 */
function hitRadii(markers: Marker[], at?: [number, number][]): number[] {
  return spaced(at ?? markers.map((m) => project(m.lon, m.lat)), markers.map((m) => !!m.href), HIT, 34).map(Math.floor).map((r) => Math.max(34, r));
}

/** The same in any unit: at most `max`, at most half the way to the nearest other linked point, never under `min`. */
function spaced(at: number[][], linked: boolean[], max: number, min: number): number[] {
  return at.map(([x, y], i) => {
    let r = max;
    at.forEach(([x2, y2], j) => {
      if (j !== i && linked[j]) r = Math.min(r, Math.hypot(x2 - x, y2 - y) / 2);
    });
    return Math.max(min, r);
  });
}

/**
 * A summit's altitude as the tools say it, from the gazetteer (scripts/build-gazetteer.py: the summit's height checked
 * against the ground at its top), so that the map and the tools never give two (« 3 032 m » against « 3 070 m »).
 */
function altitudeOf(name: string): string {
  const p = gazetteer.places.find((x) => x.type === "sommet" && x.nom === name);
  if (!p?.altitude_m) throw new Error(`summit missing from the gazetteer: ${name}`);
  return `${nombre(p.altitude_m)}\u00a0m`;
}

// Where the summit is drawn: its top, not the point of its name.
const PEAKS = [
  { name: "Piton des Neiges", alt: altitudeOf("Piton des Neiges"), lon: 55.4783, lat: -21.0989 },
  { name: "Piton de la Fournaise", alt: altitudeOf("Piton de la Fournaise"), lon: 55.7083, lat: -21.2444 },
];

/** A pill's width for its label, and its height. */
const partW = (label: string) => (label ? Math.max(64, label.length * 19 + 24) : 0);
const pillW = (m: Marker) => (m.part ? partW(m.label) + partW(m.part.label) : partW(m.label) || 64);
const PILL_H = 48;
// Between two pills moved apart (their white edges never touch), and from a pill to the map's edge.
const GAP = 16;
// From a pill's edge to the centre of a place's dot (ties()): the dot with its white ring (12), the pill's white edge
// (2), and a little air.
const DOT = 18;

/** A marker's width and height as drawn (marker()): a pill, a disc (bigger, edged, or a ring), the hot spot's triangle. */
const markSize = (m: Marker): [number, number] =>
  m.triangle ? [74, 66] : m.round ? (m.hollow ? [50, 50] : m.big ? [106, 106] : [68, 68]) : [pillW(m), PILL_H];

/** A marker at `at` still over its own place, the place's dot hidden under it whole: it stands on its place, untied. */
const onPlace = (m: Marker, at: [number, number]) => {
  const [x0, y0] = project(m.lon, m.lat);
  const [w, h] = markSize(m);
  return Math.abs(at[0] - x0) <= w / 2 - 12 && Math.abs(at[1] - y0) <= h / 2 - 12;
};

/**
 * Where to draw each marker so that none covers another (`apart`): those that would are pushed apart, each the
 * least, along the shorter way out, and kept inside the map; a disc too (two neighbouring communes' counts, Le Port and
 * La Possession, the review of 31/10). No marker covers a place's
 * dot either, another's or its own once it has left it: half under a pill, a dot reads as a smudge (Saint-Denis's).
 * The same markers, the same places. `widths`: the pills' own, for pills drawn elsewhere (the wind's, meteo-carte.ts).
 * `aside`: how much further a pill may go sideways than up or down (the wind's: two places on one point side by side,
 * which leaves the room above and below to a commune's name). `heights`: the marks' own, for discs drawn elsewhere at
 * their own size (the rain's, meteo-carte.ts). `avoid`: the dots of other places that stay where they are, each with
 * its radius, its white edge included (the rain's small dots): a mark leaves them free as it leaves a place, with as much
 * air, unless it then covers more of them, a place, or its own once it has left it; where none is free, it covers the
 * fewest (the validated review n° 457).
 */
export function apart(
  markers: Marker[], widths = markers.map((m) => markSize(m)[0]), aside = 1, heights = markers.map((m) => markSize(m)[1]),
  avoid: [number, number, number][] = [], out?: number[],
): [number, number][] {
  // The same places give the same map: worked out once per isolate (some 100 ms for /eau's 26 sites), not per request.
  // Without `out` too: /meteo's wind pills, all of one width over the same stations from one copy to the next, took
  // most of the page's CPU at each view (some 400 ms, 23/12/2026).
  const key = JSON.stringify([!!out, markers.map((m) => [m.lon, m.lat]), widths, heights, aside, avoid]);
  const known = PLACED.get(key);
  if (known) {
    out?.push(...known.out);
    return known.at.map(([x, y]) => [x, y]);
  }
  const left: number[] = [];
  const at = out ? placeAll(markers, widths, aside, heights, avoid, left) : layout(markers, widths, aside, heights, avoid);
  out?.push(...left);
  if (PLACED.size > 20) PLACED.clear();
  PLACED.set(key, { at: at.map(([x, y]) => [x, y]), out: left });
  return at;
}

const PLACED = new Map<string, { at: [number, number][]; out: number[] }>();

function placeAll(
  markers: Marker[], widths: number[], aside: number, heights: number[], avoid: [number, number, number][], out: number[],
): [number, number][] {
  // 24/11/2026 (/eau online, the review of the site): the last pass left Citerne Quarante Six's point under the round of Saint-Leu's town
  // centre, and two lines under each other's round, as if their rounds were tied together. With `out`, no mark covers
  // another place's point, and each line is seen over half its length at least: the mark that breaks it the most is left
  // off the map (its index in `out`, for the page to list it under the map), and the others placed again without it.
  const kept = markers.map((_, i) => i);
  for (;;) {
    const [m, w, h] = [kept.map((i) => markers[i]), kept.map((i) => widths[i]), kept.map((i) => heights[i])];
    const at = layout(m, w, aside, h, avoid);
    // A mark at fault first tries the places around its own, nearest first, where it breaks nothing and none else does.
    for (let pass = 0; pass < 3; pass++) {
      const before = misplaced(m, at, w, h);
      if (!before.some(Boolean)) break;
      for (let i = 0; i < m.length; i++) {
        const base = misplaced(m, at, w, h);
        if (!base[i]) continue;
        const [x0, y0] = project(m[i].lon, m[i].lat);
        const tried = at.map((o): [number, number] => [o[0], o[1]]);
        const fault = faultOf(m, tried, w, h);
        const free = (q: [number, number]) => {
          if (q[0] < w[i] / 2 + GAP || q[0] > W - w[i] / 2 - GAP || q[1] < h[i] / 2 + GAP || q[1] > H - h[i] / 2 - GAP) return false;
          if (at.some((o, k) => k !== i && Math.abs(o[0] - q[0]) < (w[i] + w[k]) / 2 + GAP && Math.abs(o[1] - q[1]) < (h[i] + h[k]) / 2 + GAP &&
            (w[i] !== h[i] || w[k] !== h[k] || Math.hypot(o[0] - q[0], o[1] - q[1]) < (w[i] + w[k]) / 2 + GAP))) return false;
          // Only the lines it now passes over may be hidden more: the others' faults stay as they are.
          tried[i] = q;
          const r = Math.max(w[i], h[i]) / 2;
          const ok = !fault(i) && m.every((_, k) => k === i || toSegment(q, project(m[k].lon, m[k].lat), at[k]) >= r || fault(k) <= base[k]);
          tried[i] = at[i];
          return ok;
        };
        const r = Math.max(w[i], h[i]) / 2;
        let found: [number, number] | undefined;
        for (let d = r + DOT; d <= 8 * r && !found; d += r / 2) {
          for (let a = 0; a < 36 && !found; a++) {
            const q: [number, number] = [Math.round(x0 + d * Math.cos((a * Math.PI) / 18)), Math.round(y0 + d * Math.sin((a * Math.PI) / 18))];
            if (free(q)) found = q;
          }
        }
        if (found) at[i] = found;
      }
    }
    untangle(m, at, w, h);
    clearLines(m, at, w, h);
    const faults = misplaced(m, at, w, h);
    const worst = faults.reduce((a, f, k) => (f > faults[a] ? k : a), 0);
    if (!faults[worst]) {
      const all = markers.map((m) => project(m.lon, m.lat));
      kept.forEach((i, k) => (all[i] = at[k]));
      return all;
    }
    out.push(kept[worst]);
    out.sort((a, b) => a - b);
    kept.splice(worst, 1);
  }
}

/**
 * For each mark drawn at `at`: how many other places' points it covers (each with its white ring, 12), and 1 more if its
 * line, from its place to its edge, is hidden under other marks over more than half its length.
 */
function misplaced(markers: Marker[], at: [number, number][], w: number[], h: number[]): number[] {
  const fault = faultOf(markers, at, w, h);
  return markers.map((_, i) => fault(i));
}

/** misplaced() for one mark at a time, `at` read when it is asked (apart() tries places for a mark in it). */
function faultOf(markers: Marker[], at: [number, number][], w: number[], h: number[]): (i: number) => number {
  const places = markers.map((m) => project(m.lon, m.lat));
  // Whether `[x, y]` is under mark k, `pad` around it: a disc for a round mark, its box for the others.
  const under = (k: number, [x, y]: [number, number], pad: number) => {
    const [dx, dy] = [x - at[k][0], y - at[k][1]];
    return w[k] === h[k] ? Math.hypot(dx, dy) < w[k] / 2 + pad : Math.abs(dx) < w[k] / 2 + pad && Math.abs(dy) < h[k] / 2 + pad;
  };
  return (i: number) => {
    const covered = places.filter((q, j) => j !== i && under(i, q, 12)).length;
    if (onPlace(markers[i], at[i])) return covered;
    // The line from its place to its mark's edge (a disc's; a box's, about its half height).
    const [x0, y0] = places[i];
    const d = Math.hypot(at[i][0] - x0, at[i][1] - y0);
    const len = d - Math.min(w[i], h[i]) / 2;
    if (len <= 0) return covered;
    const steps = 40;
    let seen = 0;
    for (let s = 0; s < steps; s++) {
      const t = ((s + 0.5) / steps) * (len / d);
      const pt: [number, number] = [x0 + (at[i][0] - x0) * t, y0 + (at[i][1] - y0) * t];
      if (!markers.some((_, k) => k !== i && under(k, pt, 0))) seen++;
    }
    return covered + (seen * 2 < steps ? 1 : 0);
  };
}

/**
 * Two marks of one size whose lines cross swap their places, when that leaves fewer crossings on the map and no more
 * faults (misplaced()): the lines are then shorter together, and none passes under the other's mark (25/11/2026, /eau:
 * Hermitage centre's and La Saline-les-Bains's lines, 8° apart, La Saline's under Hermitage centre's round).
 */
function untangle(m: Marker[], at: [number, number][], w: number[], h: number[]) {
  const places = m.map((x) => project(x.lon, x.lat));
  const tied = (i: number) => !onPlace(m[i], at[i]);
  const side = (a: [number, number], b: [number, number], c: [number, number]) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const cross = (i: number, j: number) => tied(i) && tied(j) &&
    side(places[i], at[i], places[j]) * side(places[i], at[i], at[j]) < 0 && side(places[j], at[j], places[i]) * side(places[j], at[j], at[i]) < 0;
  const crossings = () => m.reduce((n, _, i) => n + m.filter((_, j) => j > i && cross(i, j)).length, 0);
  const faults = () => misplaced(m, at, w, h).reduce((a, b) => a + b, 0);
  for (let round = 0; round < 50; round++) {
    let swapped = false;
    for (let i = 0; i < m.length; i++) {
      for (let j = i + 1; j < m.length; j++) {
        if (w[i] !== w[j] || h[i] !== h[j] || !cross(i, j)) continue;
        const [n, f] = [crossings(), faults()];
        [at[i], at[j]] = [at[j], at[i]];
        if (crossings() < n && faults() <= f) swapped = true;
        else [at[i], at[j]] = [at[j], at[i]];
      }
    }
    if (!swapped) break;
  }
}

/** Whether mark i's line, from its place to its mark's edge, passes under another mark at all. */
function lineUnder(markers: Marker[], at: [number, number][], w: number[], h: number[], i: number): boolean {
  if (onPlace(markers[i], at[i])) return false;
  const [x0, y0] = project(markers[i].lon, markers[i].lat);
  const d = Math.hypot(at[i][0] - x0, at[i][1] - y0);
  const len = d - Math.min(w[i], h[i]) / 2;
  const steps = 40;
  for (let s = 0; len > 0 && s < steps; s++) {
    const t = ((s + 0.5) / steps) * (len / d);
    const [x, y] = [x0 + (at[i][0] - x0) * t, y0 + (at[i][1] - y0) * t];
    if (markers.some((_, k) => {
      if (k === i) return false;
      const [dx, dy] = [x - at[k][0], y - at[k][1]];
      return w[k] === h[k] ? Math.hypot(dx, dy) < w[k] / 2 : Math.abs(dx) < w[k] / 2 && Math.abs(dy) < h[k] / 2;
    })) return true;
  }
  return false;
}

/** For each mark drawn at `at`: 1 when its line passes under another mark at all (lineUnder()). */
const linesUnder = (markers: Marker[], at: [number, number][], w: number[], h: number[]) =>
  markers.map((_, i) => (lineUnder(markers, at, w, h, i) ? 1 : 0));

/** For each mark drawn at `at`: how many other marks' lines its line crosses, each from its place to its mark. */
function crossings(m: Marker[], at: [number, number][]): number[] {
  const places = m.map((x) => project(x.lon, x.lat));
  const tied = m.map((x, i) => !onPlace(x, at[i]));
  const side = (a: [number, number], b: [number, number], c: [number, number]) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  return m.map((_, i) => m.filter((_, j) => j !== i && tied[i] && tied[j] &&
    side(places[i], at[i], places[j]) * side(places[i], at[i], at[j]) < 0 && side(places[j], at[j], places[i]) * side(places[j], at[j], at[i]) < 0).length);
}

/**
 * A line that passes under another mark, even seen over half its length, its mark moved where it passes under none, when
 * such a place is free around its own: no mark covers more, no line is hidden, crosses or passes under a mark more than
 * before; else a mark over the line moved off it, on the same terms. Where none is, the marks stay: a cost, never a fault that leaves a mark off the map (24/11/2026, /eau online:
 * the Ermitage sud embouchure's line under the round of Trou d'Eau).
 */
function clearLines(m: Marker[], at: [number, number][], w: number[], h: number[]) {
  const places = m.map((x) => project(x.lon, x.lat));
  // Whether mark k's shape lies over some of i's line.
  const over = (k: number, i: number) => {
    const [x0, y0] = places[i];
    const d = Math.hypot(at[i][0] - x0, at[i][1] - y0);
    const len = d - Math.min(w[i], h[i]) / 2;
    for (let s = 0; len > 0 && s < 40; s++) {
      const t = ((s + 0.5) / 40) * (len / d);
      const [dx, dy] = [x0 + (at[i][0] - x0) * t - at[k][0], y0 + (at[i][1] - y0) * t - at[k][1]];
      if (w[k] === h[k] ? Math.hypot(dx, dy) < w[k] / 2 : Math.abs(dx) < w[k] / 2 && Math.abs(dy) < h[k] / 2) return true;
    }
    return false;
  };
  for (let i = 0; i < m.length; i++) {
    if (!lineUnder(m, at, w, h, i)) continue;
    const [f0, c0, u0] = [misplaced(m, at, w, h), crossings(m, at), linesUnder(m, at, w, h)];
    // The line's own mark first, then each mark over the line, each around its own place.
    for (const j of [i, ...m.map((_, k) => k).filter((k) => k !== i && over(k, i))]) {
      const [x0, y0] = places[j];
      const r = Math.max(w[j], h[j]) / 2;
      const free = (q: [number, number]) => {
        if (q[0] < w[j] / 2 + GAP || q[0] > W - w[j] / 2 - GAP || q[1] < h[j] / 2 + GAP || q[1] > H - h[j] / 2 - GAP) return false;
        if (at.some((o, k) => k !== j && Math.abs(o[0] - q[0]) < (w[j] + w[k]) / 2 + GAP && Math.abs(o[1] - q[1]) < (h[j] + h[k]) / 2 + GAP &&
          (w[j] !== h[j] || w[k] !== h[k] || Math.hypot(o[0] - q[0], o[1] - q[1]) < (w[j] + w[k]) / 2 + GAP))) return false;
        const tried = at.map((o, k): [number, number] => (k === j ? q : o));
        // The line itself first, the cheapest to tell and the one that rules out most places.
        if (lineUnder(m, tried, w, h, i)) return false;
        const [f, c, u] = [misplaced(m, tried, w, h), crossings(m, tried), linesUnder(m, tried, w, h)];
        return m.every((_, k) => f[k] <= f0[k] && c[k] <= c0[k] && (k === i || u[k] <= u0[k]));
      };
      let found: [number, number] | undefined;
      for (let d = r + DOT; d <= 8 * r && !found; d += r / 2) {
        for (let a = 0; a < 36 && !found; a++) {
          const q: [number, number] = [Math.round(x0 + d * Math.cos((a * Math.PI) / 18)), Math.round(y0 + d * Math.sin((a * Math.PI) / 18))];
          if (free(q)) found = q;
        }
      }
      if (found) {
        at[j] = found;
        break;
      }
    }
  }
}

/** How far `q` is from the segment from `a` to `b`. */
const toSegment = (q: [number, number], a: [number, number], b: [number, number]) => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = dx || dy ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy);
};

function layout(
  markers: Marker[], widths: number[], aside: number, heights: number[], avoid: [number, number, number][],
): [number, number][] {
  const places = markers.map((m) => project(m.lon, m.lat));
  const p = places.map(([x, y]): [number, number] => [x, y]);
  const w = widths;
  const h = heights;
  // Each pair of marks that overlap, half each; two at the same height or column apart in their order.
  const separate = () => {
    let moved = false;
    for (let i = 0; i < p.length; i++) {
      for (let j = i + 1; j < p.length; j++) {
        const dx = p[j][0] - p[i][0];
        const dy = p[j][1] - p[i][1];
        const ox = (w[i] + w[j]) / 2 + GAP - Math.abs(dx);
        const oy = (h[i] + h[j]) / 2 + GAP - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        if (ox < oy * aside) {
          const s = dx < 0 ? -1 : 1;
          p[i][0] -= (s * ox) / 2;
          p[j][0] += (s * ox) / 2;
        } else {
          const s = dy < 0 ? -1 : 1;
          p[i][1] -= (s * oy) / 2;
          p[j][1] += (s * oy) / 2;
        }
      }
    }
    return moved;
  };
  const inMap = () => {
    for (let i = 0; i < p.length; i++) {
      p[i][0] = Math.min(W - w[i] / 2 - GAP, Math.max(w[i] / 2 + GAP, p[i][0]));
      p[i][1] = Math.min(H - h[i] / 2 - GAP, Math.max(h[i] / 2 + GAP, p[i][1]));
    }
  };
  let settled = false;
  for (let round = 0; round < 200; round++) {
    let moved = separate();
    // A place stays where it is: the pill alone goes, all the way out, the shorter way that stays inside the map (a
    // place by the coast, at the top, sends it below or beside, never above).
    for (let i = 0; i < p.length; i++) {
      // Around a place's dot, DOT; around a dot to avoid, its radius, the mark's white edge (2) and the same air (4).
      const reach = (j: number) => (j < p.length ? DOT : avoid[j - p.length][2] + 6);
      const under = ([x, y]: [number, number], j: number) => {
        const [qx, qy] = j < p.length ? places[j] : avoid[j - p.length];
        return Math.abs(qx - x) < w[i] / 2 + reach(j) && Math.abs(qy - y) < h[i] / 2 + reach(j);
      };
      // What a mark at `at` covers: a place, another's or its own once it has left it, counts more than all the dots.
      const covers = (at: [number, number]) =>
        1000 * places.filter((_, j) => (j !== i || !onPlace(markers[i], at)) && under(at, j)).length +
        avoid.filter((_, k) => under(at, p.length + k)).length;
      for (let j = 0; j < p.length + avoid.length; j++) {
        if (i === j && onPlace(markers[i], p[i])) continue;
        if (!under(p[i], j)) continue;
        const [qx, qy] = j < p.length ? places[j] : avoid[j - p.length];
        const [hw, hh] = [w[i] / 2 + reach(j), h[i] / 2 + reach(j)];
        const ways: [number, number][] = [[qx - hw, p[i][1]], [qx + hw, p[i][1]], [p[i][0], qy - hh], [p[i][0], qy + hh]];
        const inside = ways.filter(([x, y]) => x >= w[i] / 2 + GAP && x <= W - w[i] / 2 - GAP && y >= h[i] / 2 + GAP && y <= H - h[i] / 2 - GAP);
        const far = ([x, y]: [number, number]) => Math.abs(x - p[i][0]) + Math.abs(y - p[i][1]);
        const pool = inside.length ? inside : ways;
        if (j < p.length) {
          const to = pool.reduce((a, b) => (far(b) < far(a) ? b : a));
          p[i] = [to[0], to[1]];
          moved = true;
          continue;
        }
        // A dot to avoid: the way that covers the fewest, the nearest of them, taken only if it covers fewer than here.
        const to = pool.reduce((a, b) => (covers(b) < covers(a) || (covers(b) === covers(a) && far(b) < far(a)) ? b : a));
        if (covers(to) >= covers(p[i])) continue;
        p[i] = [to[0], to[1]];
        moved = true;
      }
    }
    inMap();
    if (!moved) {
      settled = true;
      break;
    }
  }
  // Too many places for the room around them (24/11/2026, /eau: seven beaches on the 15 km of coast from Boucan Canot
  // to the Pointe des Trois Roches): clearing the places undid, round after round, what parted the marks, and two rounds
  // were left one over the other, their mark unread. Then the marks part at last, one over a place dot rather than over
  // each other: each place is still tied to its mark.
  for (let round = 0; !settled && round < 200; round++) {
    settled = !separate();
    inMap();
  }
  return p.map(([x, y]) => [Math.round(x), Math.round(y)]);
}

/** For each pill moved off its place (apart()), a dot at the place and a line to the pill: under every pill. */
function ties(markers: Marker[], at: [number, number][]): string {
  const out = markers.map((m, i) => {
    const [x0, y0] = project(m.lon, m.lat);
    const [x, y] = at[i];
    const fill = m.color ?? "var(--ink)";
    return !onPlace(m, at[i])
      ? `<line x1="${x0}" y1="${y0}" x2="${x}" y2="${y}" stroke="${fill}" stroke-width="4"/><circle cx="${x0}" cy="${y0}" r="10" fill="${fill}" stroke="#fff" stroke-width="4"/>`
      : "";
  }).join("");
  return out ? `<g class="ties" aria-hidden="true">${out}</g>` : "";
}

/**
 * The words of a text as a name is matched against what is shown: no accent, case or sign, nothing in brackets. A time
 * (« 19:24 ») or a date (« 06/11 ») is one word, so that a figure shown (« 24° ») is not found in the time of the
 * measure (« mesures du 06/11 à 19:24 »).
 */
const words = (s: string) =>
  s.normalize("NFKD").toLowerCase().replace(/\([^()]*\)/g, " ")
    .replace(/\b(\d{1,2}):(\d{2})\b/g, "$1h$2").replace(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g, (_, d, m, y) => `${d}d${m}${y ? `d${y}` : ""}`)
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);

/**
 * A link's name that holds what the link shows, word for word and in its order (WCAG 2.5.3): a voice command that says
 * what is seen (« clique sur 26 degrés ») finds it. When it does not, what is shown comes first, as shown (« 26° »),
 * then the name: « 26°, Saint-Denis : 25,7 °C… ». `shown`: the texts of the link, in their order.
 */
export function nameWithShown(shown: string[], said: string): string {
  const seen = shown.filter((t) => words(t).length);
  const [s, n] = [seen.flatMap(words), words(said)];
  if (!s.length || n.some((_, i) => s.every((w, j) => w === n[i + j]))) return said;
  // The last text shown, when the name already starts with it (the place under the figure), is not said twice.
  const last = words(seen[seen.length - 1]);
  const head = seen.length > 1 && last.every((w, j) => w === n[j]) ? seen.slice(0, -1) : seen;
  return `${head.join(", ")}, ${said}`;
}

/**
 * Where a marker's name is written, 23 units high, inside the frame: under it, centred on it, or from the frame's edge
 * inwards when centred it would go past the side (« L'Ermitage-les-Bains », « Anse des Cascades » on /mer's map, cut at
 * 1280 px). When there it would go past the bottom (« Grande Anse ») or cover another marker of the map (`others`, their
 * shapes: « Boucan-Canot » over L'Ermitage-les-Bains' disc): beside it, on its right then its left, then over it, the
 * first place that covers none; else under it, or over it at the bottom. Its width is guessed from its letters, a little
 * wide (the system font, its halo).
 */
function nameAt(name: string, x: number, y: number, others: Box[]): string {
  const wide = name.length * 23 * 0.62 + 7;
  const edge = 16;
  const [x0, x1, at] = x - wide / 2 < edge ? [edge, edge + wide, `x="${edge}" style="text-anchor:start"`]
    : x + wide / 2 > W - edge ? [W - edge - wide, W - edge, `x="${W - edge}" style="text-anchor:end"`]
    : [x - wide / 2, x + wide / 2, `x="${x}"`];
  // Each place: its box, then its attributes; the text's baseline is 18 under its top and 8 over its bottom.
  const under: [Box, string] = [[x0, y + 48, x1, y + 74], `${at} y="${y + 66}"`];
  const over: [Box, string] = [[x0, y - 72, x1, y - 46], `${at} y="${y - 54}"`];
  const right: [Box, string] = [[x + 42, y - 10, x + 42 + wide, y + 16], `x="${x + 42}" y="${y + 8}" style="text-anchor:start"`];
  const left: [Box, string] = [[x - 42 - wide, y - 10, x - 42, y + 16], `x="${x - 42}" y="${y + 8}" style="text-anchor:end"`];
  const inside = (b: Box) => b[0] >= edge && b[1] >= edge && b[2] <= W - edge && b[3] <= H - edge;
  const free = (b: Box) => inside(b) && !others.some((o) => touch(b, o));
  return ([under, right, left, over].find(([b]) => free(b)) ?? (inside(under[0]) ? under : over))[1];
}

/**
 * `at`: where it is drawn, when moved from its place (apart()). `others`: the shapes of the map's other markers, which
 * its name does not cover where it can (nameAt()).
 */
function marker(m: Marker, hit = HIT, at?: [number, number], listed = false, others: Box[] = []): string {
  const [x, y] = at ?? project(m.lon, m.lat);
  const fill = m.color ?? "var(--ink)";
  const w = pillW(m);
  const shape = m.triangle
    ? `<path class="sh" d="M${x} ${y - 38}L${x + 37} ${y + 28}H${x - 37}Z" fill="${fill}"/>`
    : m.round
    ? m.hollow
      ? `<circle class="sh" cx="${x}" cy="${y}" r="22" style="fill:none;stroke:${fill};stroke-width:6"/>`
      : m.big
      ? `<circle class="sh" cx="${x}" cy="${y}" r="48" fill="${fill}" style="stroke:#fff;stroke-width:9"/>`
      : `<circle class="sh" cx="${x}" cy="${y}" r="34" fill="${fill}"/>`
    : m.part
    ? twoParts(m, x, y, w)
    : `<rect class="sh" x="${x - w / 2}" y="${y - 24}" width="${w}" height="48" rx="24" fill="${fill}"/>`;
  const lw = m.part ? partW(m.label) : w;
  const tx = m.part ? x - w / 2 + lw / 2 : x;
  const inner = `<title>${esc(m.name)}</title>${shape}` +
    (m.big ? `<text x="${x}" y="${y + 15}" class="mv" style="font-size:42px">${esc(m.label)}</text>` : m.label ? `<text x="${tx}" y="${y + 11}" class="mv"${m.ink ? ` style="fill:${m.ink}"` : ""}>${esc(m.label)}</text>` : "") +
    (m.part ? `<text x="${x - w / 2 + lw + (w - lw) / 2}" y="${y + 11}" class="mv"${m.part.ink ? ` style="fill:${m.part.ink}"` : ""}>${esc(m.part.label)}</text>` : "") +
    (m.quiet ? "" : `<text ${nameAt(m.name, x, y, others)} class="mn">${esc(m.name)}</text>`);
  if (!m.href) return `<g class="mk">${inner}</g>`;
  // Its name starts with what it shows when it does not hold it already: « 26° » over « 25,7 °C » (nameWithShown()).
  const said = nameWithShown([m.label, m.quiet ? "" : m.name], m.tip ? `${m.tip.place} : ${m.tip.value}, ${m.tip.detail}, voir le détail` : `${m.place ?? m.name} : ${m.say ?? m.label}, voir le détail`);
  const tip = m.tip ? ` data-tp="${esc(m.tip.place)}" data-tv="${esc(m.tip.value)}" data-td="${esc(m.tip.detail)}"` : "";
  // What the bubble on hover says, and the list of close points on a tap (carte-points.ts); a marker with a bubble has its own.
  const lines = m.tip ? [] : [m.place ?? m.name, m.say ?? m.label];
  // The hit area under the marker, painted but invisible, so that a tap a little beside it still counts.
  return `<a class="mk" href="${esc(m.href)}" aria-label="${esc(said)}"${m.subject ? ` data-h="${esc(m.subject)}"` : ""}${tip}${pointData(lines)}${listed ? ' tabindex="-1"' : ""}>` +
    `<circle class="hit" cx="${x}" cy="${y}" r="${hit}" style="fill:transparent;stroke:none"/>${inner}</a>`;
}

/**
 * A pill of two parts (Marker's `part`): the whole pill in the second part's colour, edged as any pill, then the first
 * part over its left, rounded on its left only and without an edge of its own.
 */
function twoParts(m: Marker, x: number, y: number, w: number): string {
  const x0 = x - w / 2;
  const whole = `<rect class="sh" x="${x0}" y="${y - 24}" width="${w}" height="48" rx="24" fill="${m.part!.color}"/>`;
  if (!m.label) return whole;
  const xm = x0 + partW(m.label);
  return whole + `<path d="M${xm} ${y - 24}V${y + 24}H${x0 + 24}A24 24 0 0 1 ${x0 + 24} ${y - 24}Z" fill="${m.color ?? "var(--ink)"}" style="stroke:none"/>`;
}

/** A point's lines for carte-points.ts: its name, then its kind or value, then its address or time. */
const pointData = (lines: (string | undefined)[]) =>
  (["pn", "p2", "p3"] as const).map((k, i) => (lines[i] ? ` data-${k}="${esc(lines[i]!)}"` : "")).join("");

/**
 * Each commune given as a link over its shape, invisible until hovered or focused, with its bubble's lines (`data-pn`,
 * `data-p2`) and its link's words (`data-pv`, « Voir la commune → »). One without `href` has its bubble only, and is
 * not said: the map's legend says it. Under the names of /communes (`named`), a commune has neither bubble nor title:
 * its name is its link, and the page outlines it when hovered (carte-communes.ts).
 */
function zoneLinks(links: Record<string, ZoneLink>, named = false, listed = false): string {
  const out = island.paths
    .filter((p) => links[p.nom])
    .map((p) => {
      const l = links[p.nom];
      const said = l.say ? `${p.nom} : ${l.say}, voir le détail` : `${p.nom}, voir sa page`;
      const a11y = !l.href || named ? ' tabindex="-1" aria-hidden="true"' : ` aria-label="${esc(said)}"`;
      if (named) return `<a class="zn"${l.href ? ` href="${esc(l.href)}"` : ""}${a11y}><path d="${p.d}"/></a>`;
      return `<a class="zn"${l.href ? ` href="${esc(l.href)}"` : ""}${a11y}${pointData([p.nom, l.say])}${l.href ? ' data-pv="commune"' : ""}${l.href && listed ? ' tabindex="-1"' : ""}><title>${esc(p.nom)}</title><path d="${p.d}"/></a>`;
    })
    .join("");
  return out ? `<g class="zones">${out}</g>` : "";
}

// ---------------------------------------------------------------- roads and names of places, to tell where a point is

/** The bounds of a road of routes.json: « M » then relative moves, numbers only. */
function lineBounds(d: string): Box {
  const n = d.match(/-?(?:\d+\.?\d*|\.\d+)/g)!.map(Number);
  let [x, y] = n;
  let b: Box = [x, y, x, y];
  for (let i = 2; i + 1 < n.length; i += 2) {
    x += n[i];
    y += n[i + 1];
    b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
  }
  return b;
}

/** x0, y0, x1, y1, in the map's units. */
type Box = [number, number, number, number];
const touch = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** The roads of the maps close up (scripts/build-routes.py), with their bounds: a map takes those in its frame. */
const CLOSE = [routes.axes, routes.departementales].flatMap((list, k) => list.map((d) => ({ main: !k, d, b: lineBounds(d) })));

/**
 * The roads, under a map's data, the same width on screen at any zoom: on the island's map, the main ones alone (one
 * path); in a frame `[x, y, w, h]`, the main departmental roads as well, those that cross it.
 */
function roadsLayer(frame?: number[]): string {
  const cut: Box | undefined = frame && [frame[0], frame[1], frame[0] + frame[2], frame[1] + frame[3]];
  const of = (main: boolean) => (cut ? CLOSE.filter((r) => r.main === main && touch(r.b, cut)).map((r) => r.d).join("") : main ? routes.ile : "");
  const [a, d] = [of(true), of(false)];
  // Each drawn twice, its dark edge then its line; the departmental roads under the main ones.
  const def = (id: string, path: string) => (path ? `<path id="${id}" vector-effect="non-scaling-stroke" d="${path}"/>` : "");
  const use = (id: string, path: string, cls: string) => (path ? `<use href="#${id}" class="rh${cls}"/><use href="#${id}" class="rt${cls}"/>` : "");
  return `<g class="rd" aria-hidden="true"><defs>${def("rd-d", d)}${def("rd-a", a)}</defs>${use("rd-d", d, " dp")}${use("rd-a", a, "")}</g>`;
}

/** The island's map on a phone names these six: the prefecture, the sub-prefectures and the cirques. */
const SIX = new Set(["Saint-Denis", "Saint-Paul", "Saint-Pierre", "Saint-Benoît", "Cilaos", "Salazie"]);

/** A name's size on screen, in px, on a phone (the brand charter, § 2.4): a commune's, any other place's. NOMS_SCRIPT gives a commune 14 px on a map
 * 400 px wide or more; at 14 px on a phone, the points of /enfants left one of the six names out of four. */
const namePx = (rank: number) => (rank ? 11 : 12);

/** About how wide a name is, in ems of the system font: enough for the server's own placement (NOMS_SCRIPT measures). */
const EM = 0.56;
/** The room a name keeps from the map's frame, in px on screen: never on its edge. The same in NOMS_SCRIPT. */
const EDGE = 6;

/**
 * The names of places over a map, under its points: the communes, then, close up (`close`), the places of the frame
 * by importance. `frame` is the part of the map shown, `unit` its units per pixel on a phone (PHONE_PX), `busy` what a
 * name must not touch: points, pills and labels. A name is shown only if it touches nothing there nor a name already
 * shown, on its place or around it (NUDGE: a name stands for an area; a commune or a big quarter a little further, FAR),
 * so the lesser ones go first; a commune's name only on it, its middle and most of it (mostlyOn()), or at sea off its
 * coast, never on another, and on the island's map up to 6 times its size from its town, beyond 3 facing it (AROUND, coastNear()). On the island's map, a phone names only the six (SIX), while it shows the island nearly whole: zoomed in twice or more (a sector's map opened on its trails), NOMS_SCRIPT places the others as on a wide screen. `within`: the commune of the map
 * (`commune`), the places of importance 2 named only inside it, those of importance 3 only if far from all else
 * (isolated()), and the commune's own name always, first, at the free place inside it or off its coast nearest its
 * centre if none around is free. This is the placement for a phone and without a script: NOMS_SCRIPT does it again at the
 * map's real size, after each zoom. `hide`: none shown until then, for a map whose points the server does not know (`top`).
 */
function namesLayer(opts: {
  frame: number[]; unit: number; busy: Box[]; close?: boolean; hide?: boolean; within?: [number, number][]; centre?: [number, number]; commune?: string;
  first?: string[];
}): string {
  const [fx, fy, fw, fh] = opts.frame;
  const u = opts.unit;
  const shown: Box[] = [];
  const all = (routes.noms as [string, number, number, number][])
    .filter(([, rank, x, y]) => (opts.close || !rank) && x >= fx && x <= fx + fw && y >= fy && y <= fy + fh)
    .filter(([, rank, x, y]) => rank < 2 || !opts.within || (inRing(x, y, opts.within) && (rank === 2 || isolated(x, y))));
  // A name once in a frame: the most important of the places so named, then the nearest the centre.
  const [cx, cy] = opts.centre ?? [fx + fw / 2, fy + fh / 2];
  const far = ([, , x, y]: [string, number, number, number]) => (x - cx) ** 2 + (y - cy) ** 2;
  const best = new Map<string, [string, number, number, number]>();
  for (const n of all) {
    const o = best.get(n[0]);
    if (!o || n[1] < o[1] || (n[1] === o[1] && far(n) < far(o))) best.set(n[0], n);
  }
  // The commune's own name on its map, and the first of `first` on the island's: shown in any case (`data-c`), further
  // if need be.
  const own = (nom: string, rank: number) => !rank && ((!!opts.within && nom === opts.commune) || nom === opts.first?.[0]);
  // The names a map puts first (`first`), in its order, before the others: the script places them in the same order.
  const before = (nom: string) => { const i = opts.first?.indexOf(nom) ?? -1; return i < 0 ? Infinity : i; };
  const list = all.filter((n) => best.get(n[0]) === n).sort((a, b) => +own(b[0], b[1]) - +own(a[0], a[1]) || before(a[0]) - before(b[0]));
  const at = new Map<(typeof list)[number], [number, number] | undefined>();
  const place = (n: (typeof list)[number], look = false) => {
    const [nom, rank, x, y] = n;
    const fs = namePx(rank) * u;
    const half = (nom.length * EM * fs) / 2 + 2 * u;
    const boxAt = ([dx, dy]: [number, number]): Box => [x + dx - half, y + dy - fs * 0.6 - 2 * u, x + dx + half, y + dy + fs * 0.6 + 2 * u];
    // A commune's name, never on another commune: its middle inside its own, the commune of the map's whole
    // inside it, or at sea off its coast.
    const ring = rank ? undefined : LAND[COMMUNES.get(nom) ?? -1]?.ring;
    // On the island's map, a commune's name stands for its town: up to 6 times its size from it, beyond 3
    // times facing it, and at sea only where the nearest coast is the commune's.
    const isle = !opts.close && !!ring;
    const fits = (d: [number, number], far = false) => {
      const b = boxAt(d);
      const e = EDGE * u;
      if (b[0] < fx + e || b[1] < fy + e || b[2] > fx + fw - e || b[3] > fy + fh - e || [...opts.busy, ...shown].some((o) => touch(o, b))) return false;
      if (!ring) return true;
      if (far && !facesOwn([x + d[0], y + d[1]], [x, y], ring, fs / 2)) return false;
      const sea = () => towardsOwn([x + d[0], y + d[1]], [x, y], ring, fs / 2) && (!isle || coastNear(x + d[0], y + d[1], fs / 2).has(COMMUNES.get(nom)!));
      if (own(nom, rank)) return [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].every(([px, py]) => inRing(px, py, ring)) || (offCoast(b) && sea());
      // Another commune's name, on the whole of it: its middle and half of it or more on its commune, or at
      // sea off its coast. Measured on 9 points across by 3 up and down.
      return mostlyOn([x + d[0] - half + 2 * u, y + d[1] - fs * 0.6, x + d[0] + half - 2 * u, y + d[1] + fs * 0.6], ring, sea);
    };
    let d: [number, number] | undefined;
    // Further if need be (`look`), on the island's map too, as NOMS_SCRIPT does.
    if (isle && !look) {
      const k = AROUND.find(([i, j]) => fits([(i * fs) / 2, (j * fs) / 2], i * i + j * j > NEAR));
      d = k && [(k[0] * fs) / 2, (k[1] * fs) / 2];
    }
    else if (!look) d = (rank < 2 ? [...NUDGE, ...FAR] : NUDGE).map(([a, b, c]) => [a * half + b * fs, c * fs] as [number, number]).find((d) => fits(d));
    else {
      const grid: [number, number][] = [];
      for (let gx = fx + half; gx <= fx + fw - half; gx += fs / 2) for (let gy = fy + fs; gy <= fy + fh - fs; gy += fs / 2) grid.push([gx - x, gy - y]);
      grid.sort((a, b) => a[0] ** 2 + a[1] ** 2 - (b[0] ** 2 + b[1] ** 2));
      d = grid.find((d) => fits(d));
    }
    if (d) shown.push(boxAt(d));
    at.set(n, d);
    return d;
  };
  // The commune's own name, if nothing around its place is free: once the big names are placed, the free place inside
  // it or off its coast nearest that place.
  let late: (typeof list)[number] | undefined;
  for (const n of list) {
    if (late && n[1] > 1) {
      place(late, true);
      late = undefined;
    }
    if (opts.hide || (!opts.close && !SIX.has(n[0]))) continue;
    if (!place(n) && own(n[0], n[1])) late = n;
  }
  if (late) place(late, true);
  const texts = list.map((n) => {
    const [nom, rank, x, y] = n;
    const d = at.get(n);
    const fs = namePx(rank) * u;
    const wide = !opts.close && !SIX.has(nom);
    return `<text x="${r2(x + (d?.[0] ?? 0))}" y="${r2(y + (d?.[1] ?? 0))}" data-x="${x}" data-y="${y}" font-size="${r2(fs)}" data-r="${rank}"${wide ? ' data-w=""' : ""}${!rank && COMMUNES.has(nom) ? ` data-k="${COMMUNES.get(nom)}"` : ""}${own(nom, rank) ? ' data-c=""' : ""}${d ? "" : ' class="nx"'}>${esc(nom)}</text>`;
  });
  return texts.length ? `<g class="nm" aria-hidden="true"${opts.close ? "" : ' data-i=""'} stroke-width="${r2(3 * u)}">${texts.join("")}</g>` : "";
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Where a name may stand: on its place, then beside it on the right, on the left, above, below, then
 * aslant, then the same a little further, clear of a station on its place. Each `[a, b, c]`: across, `a` half its
 * width and `b` its size; up and down, `c` its size. The same in NOMS_SCRIPT.
 */
const NUDGE: [number, number, number][] = [
  [0, 0, 0], [1, 0.3, 0], [-1, -0.3, 0], [0, 0, -1.1], [0, 0, 1.1], [1, 0, -1.1], [-1, 0, -1.1], [1, 0, 1.1], [-1, 0, 1.1],
  [1, 1.3, 0], [-1, -1.3, 0], [0, 0, -2], [0, 0, 2],
];

/**
 * Where a commune or a big quarter (importance 0 or 1) may also stand: on the right, on the left, above, below, then
 * aslant, a quarter of its size further each time, up to 3 times its size from its place (the user: a quarter is an
 * area of several km). Further, it is not shown at that width. The same in NOMS_SCRIPT.
 */
const FAR = Array.from({ length: 12 }, (_, k) => (k + 1) / 4).flatMap((g) => {
  const c = 1.1 + g;
  return [[1, g, 0], [-1, -g, 0], [0, 0, -c], [0, 0, c], [1, g, -c], [-1, -g, -c], [1, g, c], [-1, -g, c]] as [number, number, number][];
});

/**
 * Where a commune's name may stand on the island's map, its middle half its size apart each time: the
 * nearest its town first, up to 6 times its size from it; beyond 3 times (NEAR, in half sizes squared), only facing its
 * town (facesOwn()). Further, it is not shown at that width. The same in NOMS_SCRIPT.
 */
export const AROUND = Array.from({ length: 25 * 25 }, (_, k) => [(k % 25) - 12, Math.floor(k / 25) - 12] as [number, number])
  .filter(([i, j]) => i * i + j * j <= 144)
  .sort((a, b) => a[0] ** 2 + a[1] ** 2 - (b[0] ** 2 + b[1] ** 2));
const NEAR = 36;

/** Kilometres per unit of the map, across and up and down alike. */
export const KM = ((LON1 - LON0) * 111.32 * Math.cos((((LAT0 + LAT1) / 2) * Math.PI) / 180)) / W;

/**
 * Whether a place of importance 3 is far from all else, a landmark in an empty area (the user, the îlets of Mafate,
 * Grand Bassin): 3 km or more from any main or departmental road, or 1.5 km or more from any name of importance 0 to
 * 2 and 1 km or more from any road. Measured once per place.
 */
function isolated(x: number, y: number): boolean {
  const key = `${x} ${y}`;
  let v = ISOLATED.get(key);
  if (v === undefined) {
    const road = roadKm(x, y, 3 / KM);
    const name = Math.min(...(routes.noms as [string, number, number, number][]).filter((n) => n[1] <= 2).map((n) => Math.hypot(n[2] - x, n[3] - y))) * KM;
    v = road >= 3 || (name >= 1.5 && road >= 1);
    ISOLATED.set(key, v);
  }
  return v;
}
const ISOLATED = new Map<string, boolean>();

/** The distance in km from a point to the nearest road of routes.json, looked for up to `reach` units away. */
function roadKm(x: number, y: number, reach: number): number {
  let best = Infinity;
  for (const r of CLOSE) {
    if (r.b[0] > x + reach || r.b[2] < x - reach || r.b[1] > y + reach || r.b[3] < y - reach) continue;
    const n = r.d.match(/-?(?:\d+\.?\d*|\.\d+)/g)!.map(Number);
    let [ax, ay] = n;
    for (let i = 2; i + 1 < n.length; i += 2) {
      const [bx, by] = [ax + n[i], ay + n[i + 1]];
      const [dx, dy] = [bx - ax, by - ay];
      const t = dx || dy ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y));
      [ax, ay] = [bx, by];
    }
  }
  return best * KM;
}

/** The outlines of the communes, with their bounds: land is inside one of them. */
const LAND = island.paths.map((p) => ringOf(p.d)).map((ring) => {
  const [xs, ys] = [ring.map((q) => q[0]), ring.map((q) => q[1])];
  return { ring, b: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as Box };
});
/** Each commune's outline in LAND (and in the maps' `#isl`), by its name. */
const COMMUNES = new Map(island.paths.map((p, k) => [p.nom, k]));
const onLand = (x: number, y: number) => LAND.some((l) => x >= l.b[0] && x <= l.b[2] && y >= l.b[1] && y <= l.b[3] && inRing(x, y, l.ring));

/** Whether a box is all at sea: its corners and middle. */
const offCoast = (b: Box) =>
  ![[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]], [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]].some(([px, py]) => onLand(px, py));

/** Whether the first land on the way from `from` to `to` (a commune's place), in steps of `step`, is the commune's own. */
function towardsOwn(from: [number, number], to: [number, number], ring: [number, number][], step: number): boolean {
  const n = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / step);
  for (let k = 1; k <= n; k++) {
    const [px, py] = [from[0] + ((to[0] - from[0]) * k) / n, from[1] + ((to[1] - from[1]) * k) / n];
    if (onLand(px, py)) return inRing(px, py, ring);
  }
  return false;
}

/**
 * Whether a name faces its commune's town: from its middle towards the town, the first land met, its middle's
 * own if on land, is the commune's.
 */
function facesOwn(from: [number, number], to: [number, number], ring: [number, number][], step: number): boolean {
  return onLand(from[0], from[1]) ? inRing(from[0], from[1], ring) : towardsOwn(from, to, ring, step);
}

/**
 * Whether a name's box is on its commune: of 9 points across by 3 up and down, its middle and 14 or more on
 * the commune, or at sea when `sea()` says it is off the commune's coast.
 */
function mostlyOn(b: Box, ring: [number, number][], sea: () => boolean): boolean {
  let atSea: boolean | undefined;
  let ok = 0, mid = false;
  for (let a = 0; a <= 8; a++)
    for (let j = 0; j <= 2; j++) {
      const [px, py] = [b[0] + ((b[2] - b[0]) * a) / 8, b[1] + (b[3] - b[1]) * (0.2 + 0.3 * j)];
      const v = inRing(px, py, ring) || (!onLand(px, py) && (atSea ??= sea()));
      if (v) ok++;
      if (a === 4 && j === 1) mid = v;
    }
  return mid && ok >= 14;
}

/**
 * The communes of the coast nearest a point at sea (the validated rule: a name at sea off its own coast, by the eye, not only on
 * the way to its town): those met first on circles around it, `step` wider each time, up to 12 steps.
 */
function coastNear(x: number, y: number, step: number): Set<number> {
  for (let r = 1; r <= 12; r++) {
    const near = new Set<number>();
    for (let a = 0; a < 16; a++) {
      const [px, py] = [x + r * step * Math.cos((a * Math.PI) / 8), y + r * step * Math.sin((a * Math.PI) / 8)];
      LAND.forEach((l, k) => px >= l.b[0] && px <= l.b[2] && py >= l.b[1] && py <= l.b[3] && inRing(px, py, l.ring) && near.add(k));
    }
    if (near.size) return near;
  }
  return new Set();
}

/** Where a commune's name stands on the maps: its chef-lieu (routes.json, rank 0). */
function chefLieu(commune: string): [number, number] | undefined {
  const n = (routes.noms as [string, number, number, number][]).find(([nom, rank]) => !rank && nom === commune);
  return n && [n[2], n[3]];
}

/** The points of a commune's outline (src/places/island.json: « M » then relative moves). */
function ringOf(d: string): [number, number][] {
  let x = 0, y = 0;
  return [...d.matchAll(/([Ml])(-?[\d.]+)[, ]?(-?[\d.]+)/g)].map(([, c, a, b]) => ([x, y] = c === "M" ? [+a, +b] : [x + +a, y + +b]) as [number, number]);
}

/** Whether a point is inside a ring (even-odd). */
function inRing(x: number, y: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** What a marker covers, its pill or its disc, at `at` (where apart() put it) or on its place. */
function markerBox(m: Marker, at?: [number, number]): Box {
  const [x, y] = at ?? project(m.lon, m.lat);
  const [hw, hh] = m.round ? [36, 36] : [pillW(m) / 2 + 2, PILL_H / 2 + 2];
  return [x - hw, y - hh, x + hw, y + hh];
}

/** The ids a map gives its own drawing: its island, the clip of its relief, the coast's glow, its roads, a commune's clip. */
const OWN_IDS = ["isl", "isl-clip", "glow", "rd-d", "rd-a", "com-clip"];
const OWN_REF = new RegExp(`( id="|href="#|url\\(#)(${OWN_IDS.join("|")})(?=[")])`, "g");

/**
 * The maps of a page, each with its own ids: from the second map that repeats one, its ids and the references inside it
 * get a number (`isl-2`, `url(#isl-clip-2)`). With the same ids, a second map's clip, island or roads would be the
 * first's: its roads those of another frame, its relief cut along a hidden map. The parts are read in order, as one page.
 */
export function ownIds(parts: string[]): string[] {
  const seen = new Set<string>();
  let n = 1;
  return parts.map((part) => part.replace(/<svg\b[^>]*\bclass="map\b[\s\S]*?<\/svg>/g, (svg) => {
    const own = OWN_IDS.filter((id) => svg.includes(` id="${id}"`));
    if (!own.some((id) => seen.has(id))) {
      own.forEach((id) => seen.add(id));
      return svg;
    }
    const k = ++n;
    return svg.replace(OWN_REF, (_, at: string, id: string) => (own.includes(id) ? `${at}${id}-${k}` : `${at}${id}`));
  }));
}

/**
 * The page's script for the names of places (namesLayer()), on every map that has them: each name at its size on
 * screen, then shown only if it touches no point (/carte's too, `.kcs .kl .sp`, each a disc: there, for a town inside the frame, farther from it first, up to 12 times its size; with no place free, the nearest that touches no point and hides one station figure at most (`kn`, back at the next zoom; a figure hidden only by that one comes back, `ko`); else on its place among them, drawn over them in `.nmo`), trail (`.trk-halo`), label or name already shown, on its place or around it (NUDGE, and
 * FAR for a commune or a big quarter), a commune's name on it, its middle and 14 of 27 points of it, or at sea off its coast (`home`, the outlines
 * of `#isl` by `data-k`), the commune's own name (`data-c`) after the big ones if nothing around its place is free
 * (`look`), and on the island's map (`data-i`) a commune's name up to 6 times its size from its town, for a town outside the frame only on the commune itself, from the edge nearest the town, never over a point nor a figure, beyond 3 facing it (`face`), at sea only
 * where the nearest coast is the commune's (`town`, AROUND), as the server does for a phone. First the summits (`peaks`), whatever the map's width a mark 13 px wide and its name and height in 12 px (the brand charter, § 2.4), the name below the summit, else above, on the right, on the
 * left, then aslant on either side, the first that touches no point; else, inside the frame (never cut by its edge: « Piton de la Fournaise » at 1280, the validated review of 31/10), the one that covers the least of the lines and dots and no marker's shape; else the name is not shown, the summit's mark is, as a name that would cover a marker (« 3 070 m » under « 13,1 », review n° 457); the name
 * moves, never the station. What is hidden takes no room (the wind's pills under the temperatures, the summits'
 * names on a phone). Again when the map changes size, when a map zooms (its viewBox) and when a tab
 * changes the points shown. A map put in the page later (laterMap()) is placed when it comes. Marks drawn smaller than
 * their shapes (`--mk`, /meteo's in its full screen) are avoided at the size drawn, about their group's point (`.mo`).
 */
/**
 * A map far under the hero, put in the page only when it nears the screen: in a `<template>` until then, so that the
 * first paint neither builds nor draws it (the island's shapes cost about 400 ms on a slow phone, 31/10/2026). Once
 * in, it says so (the event `carte`), and the scripts of the points and of the names take it as one of theirs.
 * Without a script, it is not shown: what it shows must be in the page besides (a list).
 */
export function laterMap(svg: string): string {
  return `<template class="carte">${svg}</template>${script(LATER_SCRIPT)}`;
}

// Once the page is read: the scripts of the points and of the names, at its end, listen before the map comes.
const LATER_SCRIPT = `(()=>{const t=document.currentScript&&document.currentScript.previousElementSibling;if(!t||t.tagName!=="TEMPLATE")return;
const go=()=>{if(document.readyState==="loading"){addEventListener("DOMContentLoaded",go,{once:true});return}if(!t.isConnected)return;const s=t.content.firstElementChild;t.replaceWith(t.content);if(s)s.dispatchEvent(new Event("carte",{bubbles:true}))};
if(!window.IntersectionObserver)return go();const o=new IntersectionObserver((e)=>{if(e.some((x)=>x.isIntersecting)){o.disconnect();go()}},{rootMargin:"100% 0px"});o.observe(t.parentElement)})();`;

export const NOMS_SCRIPT = `(()=>{const P=${JSON.stringify(NUDGE).replace(/</g, "\\u003c")},A=[...Array(625)].map((_,k)=>[k%25-12,Math.floor(k/25)-12]).filter(([i,j])=>i*i+j*j<=144).sort((a,b)=>a[0]*a[0]+a[1]*a[1]-(b[0]*b[0]+b[1]*b[1])),NEAR=${NEAR},A2=[...Array(2401)].map((_,k)=>[k%49-24,Math.floor(k/49)-24]).filter(([i,j])=>i*i+j*j<=576).sort((a,b)=>a[0]*a[0]+a[1]*a[1]-(b[0]*b[0]+b[1]*b[1])),F=[...Array(12)].flatMap((_,k)=>{const g=(k+1)/4,c=1.1+g;return[[1,g,0],[-1,-g,0],[0,0,-c],[0,0,c],[1,g,-c],[-1,-g,-c],[1,g,c],[-1,-g,c]]}),hit=(a,b)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3];
const run=(svg)=>{const g=svg.querySelector(".nm"),vb=svg.viewBox.baseVal,cw=svg.clientWidth;if(!g||!vb||!vb.width||!cw)return;
const u=vb.width/cw,wide=cw>=640,p=2*u,busy=[],kept=[],box=(b,r)=>[b.x-r-p,b.y-r-p,b.x+b.width+r+p,b.y+b.height+r+p],
e=${EDGE}*u,inn=(b)=>b[0]>=vb.x+e&&b[1]>=vb.y+e&&b[2]<=vb.x+vb.width-e&&b[3]<=vb.y+vb.height-e,dots=[],figs=[],far=svg.querySelector(".kcs")?A2:A;let lax=false,give=false,own;let fb;const cl=(o)=>!hit(o,fb),round=(o,b)=>Math.hypot(Math.max(b[0]-o[0],0,o[0]-b[2]),Math.max(b[1]-o[1],0,o[1]-b[3]))>=o[2],cd=(o)=>o[3]===own||round(o,fb),cf=(f)=>f[2]||cl(f[0]),free=(b)=>inn(b)&&(fb=b)&&busy.every(cl)&&kept.every(cl)&&(lax||dots.every(cd))&&(give?figs.filter((f)=>!cf(f)).length<2:figs.every(cf));const shown=(e)=>{for(;e&&e!==svg;e=e.parentNode)if(getComputedStyle(e).display==="none")return false;return true};
svg.querySelectorAll(".kn,.ko").forEach((e)=>e.classList.remove("kn","ko"));const hard=[],mk=+svg.style.getPropertyValue("--mk")||1;svg.querySelectorAll(".mk .sh,.mk .mn,.sp:not(.off) .rg,.sp:not(.off) .kt:not(.kx),.pin,.ties circle,.trk-start,.rj-st circle,.wt line,.wt circle").forEach((e)=>{let b;if(!shown(e))return;try{b=e.getBBox()}catch{return}if(mk!==1&&!e.matches("line")){const m=e.closest(".mo"),o=m?getComputedStyle(m).transformOrigin.split(" ").map(parseFloat):[b.x+b.width/2,b.y+b.height/2];b={x:o[0]+(b.x-o[0])*mk,y:o[1]+(b.y-o[1])*mk,width:b.width*mk,height:b.height*mk}}const r=e.matches(".rg,.trk-start")?9*u:0;if(b.width||b.height||r&&e.getClientRects().length){if(e.matches(".kcs .kt"))figs.push([box(b,r),e]);else busy.push(box(b,r));if(e.matches(".mk .sh,.kt"))hard.push(e.tagName==="circle"?[b.x+b.width/2,b.y+b.height/2,b.width/2]:box(b,0))}});
svg.querySelectorAll(".trk-halo").forEach((l)=>{const L=l.getTotalLength(),st=Math.max(6*u,L/800);for(let s=0;s<=L;s+=st){const q=l.getPointAtLength(s);busy.push([q.x-4*u-p,q.y-4*u-p,q.x+4*u+p,q.y+4*u+p])}});
svg.querySelectorAll(".kcs .kl").forEach((l)=>{if(!shown(l))return;const w=parseFloat(getComputedStyle(l).getPropertyValue("--w"))||9;l.querySelectorAll(".sp .hit").forEach((h)=>{const x=+h.getAttribute("cx"),y=+h.getAttribute("cy"),r=((parseFloat(h.parentNode.style.getPropertyValue("--w"))||w)+4)/2*u;if(x+r>=vb.x&&y+r>=vb.y&&x-r<=vb.x+vb.width&&y-r<=vb.y+vb.height)dots.push([x,y,r,h.parentNode])})});
const marks=[];svg.querySelectorAll(".pk").forEach((k)=>{const ts=[...k.querySelectorAll("text")],at=(d)=>ts.forEach((t)=>{t.setAttribute("x",+t.dataset.x+d[0]);t.setAttribute("y",+t.dataset.y+d[1])});
let T;const a=k.querySelector("path");if(!shown(k)||!a)return;try{a.removeAttribute("transform");T=a.getBBox()}catch{return}if(!T.width)return;
const z=13*u/T.width,ox=T.x+T.width/2,oy=T.y+T.height/2,pf=12*u;a.setAttribute("transform","translate("+ox+" "+oy+") scale("+z+") translate("+-ox+" "+-oy+")");T={x:ox-T.width*z/2,y:oy-T.height*z/2,width:T.width*z,height:T.height*z};
ts.forEach((t,i)=>{t.style.display="";t.style.fontSize=pf+"px";t.style.strokeWidth=3*u+"px";t.dataset.x=ox;t.dataset.y=T.y+T.height+4*u+pf*(.8+1.15*i)});at([0,0]);marks.push(box(T,0));let B=null;for(const t of ts){if(!shown(t))continue;const q=t.getBBox();if(q.width)B=B?[Math.min(B[0],q.x),Math.min(B[1],q.y),Math.max(B[2],q.x+q.width),Math.max(B[3],q.y+q.height)]:[q.x,q.y,q.x+q.width,q.y+q.height]}if(!B)return;
const s=4*u,cy=T.y+T.height/2-(B[1]+B[3])/2,hb=(B[3]-B[1])/2,R=T.x+T.width+s-B[0],L=T.x-s-B[2],at2=(d)=>[B[0]+d[0]-p,B[1]+d[1]-p,B[2]+d[0]+p,B[3]+d[1]+p],
ds=[[0,0],[0,T.y-s-B[3]],[R,cy],[L,cy],[R,cy-hb],[L,cy-hb],[R,cy+hb],[L,cy+hb]],area=(a,l)=>l.reduce((n,o)=>n+Math.max(0,Math.min(a[2],o[2])-Math.max(a[0],o[0]))*Math.max(0,Math.min(a[3],o[3])-Math.max(a[1],o[1])),0),
cut=(a,o)=>o.length===3?Math.hypot(Math.max(a[0]-o[0],0,o[0]-a[2]),Math.max(a[1]-o[1],0,o[1]-a[3]))<o[2]:hit(a,o),raw=(d)=>[B[0]+d[0]+u,B[1]+d[1]+u,B[2]+d[0]-u,B[3]+d[1]-u],ok=ds.filter((d)=>inn(at2(d))&&!hard.some((o)=>cut(raw(d),o))),go=ds.find((d)=>free(at2(d)))||(ok.length?ok.reduce((m,d)=>(area(at2(d),busy)<area(at2(m),busy)?d:m)):null);
if(!go){ts.forEach((t)=>t.style.display="none");return}at(go);marks.push(at2(go))});busy.push(...marks);
g.setAttribute("stroke-width",3*u);const isl=[...svg.querySelectorAll('g[id^="isl"] path')],pt=isl.length&&svg.createSVGPoint&&svg.createSVGPoint(),bx=isl.map((q)=>q.getBBox()),
isle=g.hasAttribute("data-i"),near=(x,y,st)=>{for(let r=1;r<=12;r++){const s=new Set();for(let a=0;a<16;a++){const l=land(x+r*st*Math.cos(a*Math.PI/8),y+r*st*Math.sin(a*Math.PI/8));if(l>=0)s.add(l)}if(s.size)return s}return new Set()},
on=(k,x,y)=>{const r=bx[k];if(r.width&&(x<r.x||y<r.y||x>r.x+r.width||y>r.y+r.height))return false;pt.x=x;pt.y=y;return isl[k].isPointInFill(pt)},land=(x,y)=>isl.findIndex((q,k)=>on(k,x,y)),
home=(b,t)=>{if(t.dataset.k===undefined||!pt)return true;const k=+t.dataset.k,c=[[b[0],b[1]],[b[2],b[1]],[b[0],b[3]],[b[2],b[3]]],mx=(b[0]+b[2])/2,my=(b[1]+b[3])/2;
const tx=+t.dataset.x,ty=+t.dataset.y,st=+t.getAttribute("font-size")/2,n=Math.ceil(Math.hypot(tx-mx,ty-my)/st),
sea=()=>{for(let i=1;i<=n;i++){const l=land(mx+(tx-mx)*i/n,my+(ty-my)*i/n);if(l>=0)return l===k&&(!isle||near(mx,my,st).has(k))}return false};
if(t.hasAttribute("data-c"))return c.every(([x,y])=>on(k,x,y))||!c.concat([[mx,my]]).some(([x,y])=>land(x,y)>=0)&&sea();
let s,ok=0,mid=false;const x0=b[0]+p,x1=b[2]-p,y0=b[1]+p,y1=b[3]-p;for(let a=0;a<=8;a++)for(let j=0;j<=2;j++){const x=x0+(x1-x0)*a/8,y=y0+(y1-y0)*(.2+.3*j),v=on(k,x,y)||land(x,y)<0&&(s===undefined?s=sea():s);if(v)ok++;if(a===4&&j===1)mid=v}
return mid&&ok>=14},
face=(b,t)=>{const mx=(b[0]+b[2])/2,my=(b[1]+b[3])/2,tx=+t.dataset.x,ty=+t.dataset.y,n=Math.ceil(Math.hypot(tx-mx,ty-my)/(+t.getAttribute("font-size")/2));for(let i=0;i<=n;i++){const l=land(mx+(tx-mx)*i/n,my+(ty-my)*i/n);if(l>=0)return l===+t.dataset.k}return false},
town=(t,fs)=>{const b0=box(t.getBBox(),0),tx=+t.dataset.x,ty=+t.dataset.y,cx=(b0[0]+b0[2])/2,cy=(b0[1]+b0[3])/2;
const o=tx<vb.x||tx>vb.x+vb.width||ty<vb.y||ty>vb.y+vb.height,ax=Math.min(Math.max(tx,vb.x),vb.x+vb.width),ay=Math.min(Math.max(ty,vb.y),vb.y+vb.height),k=+t.dataset.k,r=bx[k],x1=r.x+r.width,y1=r.y+r.height;if(o&&(lax||give||r.x>vb.x+vb.width||r.y>vb.y+vb.height||x1<vb.x||y1<vb.y))return false;
for(const [i,j] of far){const dx=ax+i*fs/2-cx,dy=ay+j*fs/2-cy,b=[b0[0]+dx,b0[1]+dy,b0[2]+dx,b0[3]+dy];if((!o||b[0]>=r.x&&b[1]>=r.y&&b[2]<=x1&&b[3]<=y1)&&free(b)&&(o?[[b[0],b[1]],[b[2],b[1]],[b[0],b[3]],[b[2],b[3]],[(b[0]+b[2])/2,(b[1]+b[3])/2]].every(([x,y])=>on(k,x,y)):home(b,t)&&(i*i+j*j<=NEAR||face(b,t)))){t.setAttribute("x",tx+dx);t.setAttribute("y",ty+dy);kept.push(b);return true}}return false},
look=(t)=>{t.classList.remove("nx");t.setAttribute("x",t.dataset.x);t.setAttribute("y",t.dataset.y);const b0=box(t.getBBox(),0),st=+t.getAttribute("font-size")/2,ds=[];
for(let dx=vb.x-b0[0];b0[2]+dx<=vb.x+vb.width;dx+=st)for(let dy=vb.y-b0[1];b0[3]+dy<=vb.y+vb.height;dy+=st)ds.push([dx,dy]);ds.sort((a,b)=>a[0]*a[0]+a[1]*a[1]-b[0]*b[0]-b[1]*b[1]);
for(const [dx,dy] of ds){const b=[b0[0]+dx,b0[1]+dy,b0[2]+dx,b0[3]+dy];if(free(b)&&home(b,t)){t.setAttribute("x",+t.dataset.x+dx);t.setAttribute("y",+t.dataset.y+dy);kept.push(b);return}}t.classList.add("nx")};
let late=null;for(const t of g.children){if(late&&+t.dataset.r>1){look(late);late=null}const fs=(t.dataset.r==="0"?(cw>=400?14:12):11)*u;t.setAttribute("font-size",fs);t.classList.remove("nx","up");
if(t.hasAttribute("data-w")&&!wide&&vb.width>${W / 2}){t.classList.add("nx");continue}const fit=()=>{t.setAttribute("x",t.dataset.x);t.setAttribute("y",t.dataset.y);const h=t.getBBox().width/2+p;if(isle&&t.dataset.k!==undefined&&pt)return town(t,fs);
for(const [ka,kb,kc] of +t.dataset.r<2?[...P,...F]:P){t.setAttribute("x",+t.dataset.x+ka*h+kb*fs);t.setAttribute("y",+t.dataset.y+kc*fs);const b=box(t.getBBox(),0);if(free(b)&&home(b,t)){kept.push(b);return true}}return false};
let ok=fit();if(!ok&&figs.length){give=true;ok=fit();give=false;if(ok)figs.forEach((f)=>{if(!f[2]&&hit(f[0],fb)){f[2]=1;f[1].classList.add("kn")}})}if(!ok&&dots.length){lax=true;ok=fit();lax=false;if(ok&&!dots.every(cd))t.classList.add("up")}
if(!ok){t.classList.add("nx");if(t.hasAttribute("data-c"))late=t}}if(late)look(late);
if(svg.querySelector(".kt.kn"))svg.querySelectorAll(".kcs .kt.kx").forEach((e)=>{if(!shown(e))return;const b=box(e.getBBox(),0);own=e.parentNode;if(free(b)){e.classList.add("ko");figs.push([b,e])}own=null});
const top=svg.querySelector(".nmo");if(top){top.setAttribute("stroke-width",3*u);top.replaceChildren(...[...g.querySelectorAll(".up")].map((t)=>{const c=t.cloneNode(true);c.classList.remove("up");return c}))}};
const maps=[...document.querySelectorAll("svg.map")].filter((s)=>s.querySelector(".nm"));const wait=new Map(),later=(s)=>{clearTimeout(wait.get(s));wait.set(s,setTimeout(()=>run(s),120))};
const wire=(s)=>{run(s);if(window.ResizeObserver)new ResizeObserver(()=>later(s)).observe(s);new MutationObserver(()=>later(s)).observe(s,{attributes:true,attributeFilter:["viewBox"]})};maps.forEach(wire);
document.addEventListener("carte",(e)=>{const s=e.target;if(s.matches&&s.matches("svg.map")&&s.querySelector(".nm")){maps.push(s);wire(s)}});
document.addEventListener("change",()=>maps.forEach(later))})();`;

/**
 * The relief map's definitions alone (the island, the clip of its relief, the coast's glow), in an svg of no size: for
 * a page that draws the island twice, each layout for its width, with `defs: false` (accueil-carte.ts). Never hidden
 * with `display:none`, where a clip or a filter would no longer apply to the maps that use it. `more`: the page's own
 * definitions besides (a filter of its own).
 */
export function reliefDefs(more = ""): string {
  const paths = island.paths.map((p) => `<path d="${p.d}"/>`).join("");
  return `<svg class="map defs" width="0" height="0" aria-hidden="true" focusable="false"><defs><g id="isl">${paths}</g>` +
    `<clipPath id="isl-clip">${paths}</clipPath><filter id="glow" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="14"/></filter>${more}</defs></svg>`;
}

/**
 * `highlight`: the commune whose page this is. `pin`: the place asked about, drawn as a dot with its name.
 * `peaks`: the two summits, for orientation on the island-wide map. `fills`: a colour per commune (the vigilance map).
 * Without `fills`, the land is the island's relief (the same image as the hero's), under the sea and coast of the
 * page's theme; with them, it stays flat so that the colours read.
 * `links` and the markers' `href` make the map a way into the page: with any of them, the map is a group of links
 * rather than an image, and works without the script.
 */
export function islandMap(opts: {
  markers?: Marker[];
  highlight?: string;
  pin?: { lon: number; lat: number; name: string };
  peaks?: boolean;
  fills?: Record<string, string>;
  /** A link per commune, over its shape. */
  links?: Record<string, ZoneLink>;
  /** The hero's island: the real relief (IGN altitudes, shaded), a lagoon glow along the coast, the two volcanoes marked. */
  relief?: boolean;
  /** Drawn over the land, under the roads: the colours of a measure (the weather's canvases). */
  under?: string;
  /** Drawn over the land and the roads, under the markers: lines, points of a layer. */
  overlay?: string;
  /**
   * Drawn over the markers, under `top`: points of a layer beside the markers, which a click reaches before a marker's
   * hit area around them (/evenements' venues beside their commune's round).
   */
  above?: string;
  /** Drawn over everything, the summits included: markers the page draws itself. */
  top?: string;
  /** Pills that would cover each other moved apart, each tied to its place (apart()). */
  apart?: boolean;
  /**
   * With `apart`: the markers that cannot be placed without covering another place's point or most of a line are left
   * off the map and put here, for the page to list them under it (/eau's beaches, 24/11/2026).
   */
  outside?: Marker[];
  /**
   * Markers in layers, one shown at a time by the page's CSS (`ly-<id>`, chosen by radio buttons, without a script):
   * the island drawn once for all of them; `on`, the one shown by default. Each layer is moved apart on its own, with
   * `apart`.
   */
  layers?: { id: string; markers: Marker[]; on?: boolean }[];
  /**
   * The communes' names the page places itself (carte-communes.ts), in place of those placed here, each a link: the
   * communes' own links are then for the mouse only, so that a keyboard or a screen reader meets each commune once.
   */
  names?: string;
  /**
   * The communes' names placed before the others, in this order: those of the places the map makes the most of. The
   * first is shown in any case: if nothing around its town is free, at the nearest free place on it or off its coast.
   */
  first?: string[];
  /** The key of the IGN's backgrounds drawn over the relief once picked (fondChoice()): their layer `fd-<key>`. */
  fond?: string;
  /**
   * The page lists the same places, each row with its links: the markers, and the communes' links, are then out of the
   * Tab order (`tabindex="-1"`, as /ecoles' and /carte's points), still a link for the mouse, a finger and a screen reader. Each would otherwise
   * cost three stops of Tab (the point, its bubble's link, the point again: 195 to cross /evenements' map, 06/11/2026).
   */
  listed?: boolean;
  /** The relief's map only: the part of the plane shown, `[x0, y0, x1, y1]` in map units, wider than the island. */
  frame?: [number, number, number, number];
  /** The relief's map only: a class more on the svg. */
  cls?: string;
  /** The relief's map only: the summits without their names. */
  peakNames?: boolean;
  /** The relief's map only: without its definitions, those of reliefDefs() drawn once in the page (a second layout). */
  defs?: boolean;
  label: string;
}): string {
  const paths = island.paths.map((p) => `<path d="${p.d}"/>`).join("");
  const hl = opts.highlight ? island.paths.find((p) => p.nom === opts.highlight) : undefined;
  const fills = island.paths
    .filter((p) => opts.fills?.[p.nom])
    .map((p) => `<path d="${p.d}" style="fill:${opts.fills![p.nom]}"/>`)
    .join("");
  // An image hides what it holds from screen readers: a map with links is a group, so that each link is reached.
  // Links drawn by the page itself count too (the schools' dots), even out of the Tab order: an image may hold none.
  const linked = !!opts.links || !!opts.top || !!opts.overlay?.includes("<a ") || [...(opts.markers ?? []), ...(opts.layers ?? []).flatMap((l) => l.markers)].some((m) => m.href);
  const role = linked ? `role="group"` : `role="img"`;
  const zones = opts.links ? zoneLinks(opts.links, !!opts.names, opts.listed) : "";
  // What the names of places must not touch (namesLayer()).
  const busy: Box[] = [];
  const draw = (all: Marker[]) => {
    const out: number[] | undefined = opts.outside ? [] : undefined;
    const placed = opts.apart ? apart(all, undefined, undefined, undefined, undefined, out) : undefined;
    const list = all.filter((_, i) => !out?.includes(i));
    const at = placed?.filter((_, i) => !out?.includes(i));
    if (out) opts.outside!.push(...out.map((i) => all[i]));
    // Around where each marker is drawn: apart() may have moved it.
    const radii = hitRadii(list, at);
    list.forEach((m, i) => {
      busy.push(markerBox(m, at?.[i]));
      if (at && !onPlace(m, at[i])) busy.push(markerBox({ ...m, round: true }));
    });
    const shapes = list.map((m, i) => markerBox(m, at?.[i]));
    return (at ? ties(list, at) : "") + list.map((m, i) => marker(m, radii[i], at?.[i], opts.listed, shapes.filter((_, j) => j !== i))).join("");
  };
  const markers = draw(opts.markers ?? []) + (opts.layers ?? []).map((l) => `<g class="ly ly-${esc(l.id)}${l.on ? " on" : ""}">${draw(l.markers)}</g>`).join("");
  let extra = "";
  if (hl) extra += `<path class="hl" d="${hl.d}"/>`;
  if (opts.peaks) {
    for (const p of PEAKS) {
      const [x, y] = project(p.lon, p.lat);
      // The summit and its two lines (23 units high): names keep off them (NOMS_SCRIPT moves the lines off a point).
      const half = (p.name.length * EM * 23) / 2;
      busy.push([x - 16, y - 16, x + 16, y + 12], [x - half, y + 26, x + half, y + 78]);
      extra += `<g class="pk"><path d="M${x - 14} ${y + 10}L${x} ${y - 14}L${x + 14} ${y + 10}Z"/>` +
        `<text x="${x}" y="${y + 40}">${esc(p.name)}</text><text x="${x}" y="${y + 66}">${p.alt}</text></g>`;
    }
  }
  if (opts.pin) {
    const [x, y] = project(opts.pin.lon, opts.pin.lat);
    const half = (opts.pin.name.length * EM * 34) / 2;
    busy.push([x - 36, y - 36, x + 36, y + 36], [x - half, y - 84, x + half, y - 40]);
    extra += `<g class="pin"><circle cx="${x}" cy="${y}" r="16"/><circle cx="${x}" cy="${y}" r="34" class="halo"/>` +
      `<text x="${x}" y="${y - 50}">${esc(opts.pin.name)}</text></g>`;
  }
  if (opts.relief) {
    // The relief image has the map's bounds and proportions, cut along the map's own coastline.
    const defs = `<clipPath id="isl-clip">${paths}</clipPath>` +
      `<filter id="glow" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="14"/></filter>`;
    const peaks = PEAKS.map((p) => {
      const [x, y] = project(p.lon, p.lat);
      // The name above the summit: the stations around it carry their temperature just below.
      const name = opts.peakNames === false ? "" : `<text x="${x}" y="${y - 28}">${esc(p.name)}</text>`;
      return `<g class="pk"><path d="M${x - 16} ${y + 12}L${x} ${y - 16}L${x + 16} ${y + 12}Z"/>${name}</g>`;
    }).join("");
    const [x0, y0, x1, y1] = opts.frame ?? [0, 0, W, H];
    return `<svg class="map relief${opts.cls ? ` ${esc(opts.cls)}` : ""}" viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}" ${role} aria-label="${esc(opts.label)}">` +
      (opts.defs === false ? "" : `<defs><g id="isl">${paths}</g>${defs}</defs>`) +
      `<use href="#isl" class="halo" filter="url(#glow)"/><use href="#isl" class="coast"/><use href="#isl" class="ground"/>` +
      reliefImage("isl-clip", RELIEF_PATH) +
      zones + peaks + markers + (opts.top ?? "") + `</svg>`;
  }
  const terrain = !fills;
  const land = terrain
    ? `<use href="#isl" class="land"/>${reliefImage("isl-clip")}` +
      (opts.fond ? finLayer(esc(opts.fond)) + `<g id="fd-${esc(opts.fond)}" class="fd"></g>` : "")
    : `<use href="#isl" class="land"/>${fills}`;
  // The six names on every map of the whole island, the maps in colours (fills) too (the brand charter, § 2.4).
  const names = opts.names ?? namesLayer({ frame: [0, 0, W, H], unit: W / PHONE_PX, busy, hide: !!opts.top, first: opts.first });
  return `<svg class="map${terrain ? " terrain" : ""}" viewBox="0 0 ${W} ${H}" ${role} aria-label="${esc(opts.label)}">` +
    `<defs><g id="isl">${paths}</g>${terrain ? `<clipPath id="isl-clip">${paths}</clipPath>` : ""}</defs>` +
    `<rect class="sea" width="${W}" height="${H}" rx="28"/>` +
    `<use href="#isl" class="coast"/>${land}<use href="#isl" class="borders"/>` +
    (opts.under ?? "") + roadsLayer() + (opts.overlay ?? "") + zones + extra + names + markers + (opts.above ?? "") + (opts.top ?? "") + `</svg>`;
}

// ---------------------------------------------------------------- every hike and trail of the island

/** Douglas-Peucker on projected points: what the island's map can show of a line. */
function thin(xy: [number, number][], tol: number): [number, number][] {
  if (xy.length < 3) return xy;
  const keep = new Uint8Array(xy.length);
  keep[0] = keep[xy.length - 1] = 1;
  const stack: [number, number][] = [[0, xy.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [x1, y1] = xy[a];
    const [x2, y2] = xy[b];
    const len = Math.hypot(x2 - x1, y2 - y1);
    let best = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = xy[i];
      const d = len ? Math.abs((y2 - y1) * (x - x1) - (x2 - x1) * (y - y1)) / len : Math.hypot(x - x1, y - y1);
      if (d > best) [best, at] = [d, i];
    }
    if (at >= 0 && best > tol) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return xy.filter((_, i) => keep[i]);
}

/** A line in the island's coordinates, about a unit (70 m) apart, relative moves: a few bytes a point. */
export function pathOf(points: [number, number][], tol = 0.6): string {
  const xy = thin(points.map(([lon, lat]) => exact(lon, lat) as [number, number]), tol).map(([x, y]) => [Math.round(x), Math.round(y)]);
  const out: string[] = [];
  let [px, py] = xy[0] ?? [0, 0];
  for (const [x, y] of xy.slice(1)) {
    if (x === px && y === py) continue;
    out.push(`${x - px} ${y - py}`);
    [px, py] = [x, y];
  }
  return out.length ? `M${xy[0][0]} ${xy[0][1]}l${out.join(" ").replace(/ -/g, "-")}` : "";
}

export interface HikeLine {
  k: string;
  genre: "randonnee" | "sentier";
  etat: string;
  d: string;
  href: string;
  nom: string;
}

/**
 * The island in relief with every hike and ONF trail: the trails open or unknown first, the hikes over them, the
 * closed trails on top so that no closure is hidden. `data-k` ties each line to its entry in the list below the map,
 * for the filter and for a click on it. Under it, the zoom (carte-zoom.ts, up to MAX_ZOOM: the lines are thinned to the
 * island's scale, pathOf()) and the backgrounds. With `cadre`, the lines it frames first (a sector's own trails): the map
 * opens on them with a margin, at the island's proportions, and still zooms out to the whole island.
 */
export function hikesMap(lines: HikeLine[], label: string, cadre?: HikeLine[]): string {
  // A link and a name on each of the few hundred lines would weigh more than the lines: the hikes get a name, and the
  // page's script opens the page of the line clicked, from the list. Their class is on a group of each kind, not on
  // each line, for the same reason.
  const draw = (l: HikeLine) => `<path data-k="${l.k}" d="${l.d}">${l.genre === "randonnee" ? `<title>${esc(l.nom)}</title>` : ""}</path>`;
  const cls = (l: HikeLine) => (l.genre === "randonnee" ? "rte" : `trk ${l.etat === "fermé" ? "ferme" : l.etat || "inconnu"}`);
  const groups = new Map<string, HikeLine[]>();
  for (const l of lines) (groups.get(cls(l)) ?? groups.set(cls(l), []).get(cls(l))!).push(l);
  const rank = (c: string) => (c === "trk ferme" ? 3 : c === "rte" ? 2 : c === "trk ouvert" ? 1 : 0);
  const overlay = [...groups].sort(([a], [b]) => rank(a) - rank(b)).map(([c, ls]) => `<g class="${esc(c)}">${ls.map(draw).join("")}</g>`).join("");
  const svg = islandMap({ label, overlay: `<g class="lines">${overlay}</g>`, fond: "h" });
  const box = cadre?.length ? frameOf(cadre.map((l) => l.d)) : undefined;
  return zoomIsland(svg, "h", { id: "hmap", cls: "hikes", box }) + `${script(HIKES_REACH)}`;
}

/** How much wider than the lines a frame is: a fifth of their width on each side. */
export const FRAME_MARGIN = 1.4;

/** How much closer than the island a frame opens, at most: closer, the relief blurs and no commune's name is left in it. */
export const FRAME_MOST = 4;

/**
 * The frame of lines drawn by pathOf() (« M x y l dx dy… »), in the island's units: their box with FRAME_MARGIN, at the
 * island's proportions, never more than FRAME_MOST times closer than the island, and kept within the island's frame.
 */
export function frameOf(paths: string[]): [number, number, number, number] | undefined {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const d of paths) {
    const n = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    let x = 0, y = 0;
    for (let i = 0; i + 1 < n.length; i += 2) {
      // The first pair is where the line starts, the others each a step from the last point.
      [x, y] = i ? [x + n[i], y + n[i + 1]] : [n[0], n[1]];
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  if (!(x1 >= x0)) return undefined;
  let w = Math.max((x1 - x0) * FRAME_MARGIN, W / FRAME_MOST);
  let h = (y1 - y0) * FRAME_MARGIN;
  if (w / h < W / H) w = (h * W) / H;
  else h = (w * H) / W;
  if (w >= W) return undefined;
  const clampTo = (c: number, size: number, most: number) => Math.min(Math.max(c - size / 2, 0), most - size);
  return [clampTo((x0 + x1) / 2, w, W), clampTo((y0 + y1) / 2, h, H), w, h].map((v) => Math.round(v * 100) / 100) as [number, number, number, number];
}

/**
 * A map of the whole island (islandMap() with `fond: key`) that zooms, as every such map does: up to MAX_ZOOM, or
 * `mostFd` times once an IGN background is picked (carte-zoom.ts), with the buttons and the backgrounds under it.
 */
export function zoomIsland(svg: string, key: string, opts: { id?: string; cls?: string; mostFd?: number; box?: number[] } = {}): string {
  // A map opened on part of the island keeps the whole island as its frame (`data-box`): it zooms out to it.
  if (opts.box) svg = svg.replace(`viewBox="0 0 ${W} ${H}"`, `viewBox="${opts.box.join(" ")}" data-box="0 0 ${W} ${H}"`);
  return svg.replace('<svg class="map terrain"', `<svg${opts.id ? ` id="${opts.id}"` : ""} class="map terrain${opts.cls ? ` ${opts.cls}` : ""}" data-fd="${key}" data-zoom="${MAX_ZOOM}"${opts.mostFd ? ` data-zoom-fd="${opts.mostFd}"` : ""}`) +
    zoomControls(key, "ile") + fondChoice(key);
}

// ---------------------------------------------------------------- a trail, close up

/** Unrounded, for a line drawn a few kilometres wide. */
const exact = (lon: number, lat: number) => [((lon - LON0) / (LON1 - LON0)) * W, ((LAT1 - lat) / (LAT1 - LAT0)) * H].map((v) => Math.round(v * 100) / 100);

export interface TraceLine {
  points: [number, number][];
  /** « ouvert », « ferme », « inconnu »: its colour. */
  etat: string;
}

/** How much closer than the relief a trail's map comes once an IGN background is picked: its tiles go to 1 m or less. */
export const FOND_ZOOM = 8;

/**
 * The island cropped around a trail: the relief and the coast as on the island's map, the trail drawn over it coloured
 * by its state, its start marked. The crop keeps the map's proportions, and is never closer than the relief reads
 * (MAX_ZOOM): a short trail gets room around it rather than a blurred relief. Under it, the zoom (carte-zoom.ts), up to
 * that same limit, or FOND_ZOOM times closer on the IGN's backgrounds, and the backgrounds. The names of places keep
 * off the trail.
 */
export function traceMap(opts: { lines: TraceLine[]; label: string }): string {
  const pts = opts.lines.flatMap((l) => l.points.map(([lon, lat]) => exact(lon, lat)));
  if (!pts.length) return "";
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const least = W / MAX_ZOOM;
  let w = Math.max((Math.max(...xs) - Math.min(...xs)) * 1.25, least);
  let h = Math.max((Math.max(...ys) - Math.min(...ys)) * 1.25, (least * 3) / 4);
  // The figure is 4:3, like the island's.
  if (w / h < 4 / 3) w = (h * 4) / 3;
  else h = (w * 3) / 4;
  const x0 = (Math.min(...xs) + Math.max(...xs)) / 2 - w / 2;
  const y0 = (Math.min(...ys) + Math.max(...ys)) / 2 - h / 2;
  const paths = island.paths.map((p) => `<path d="${p.d}"/>`).join("");
  const d = (l: TraceLine) => l.points.map(([lon, lat], i) => `${i ? "L" : "M"}${exact(lon, lat).join(" ")}`).join("");
  const [sx, sy] = exact(...opts.lines[0].points[0]);
  const frame = [x0, y0, w, h].map((v) => Math.round(v * 100) / 100);
  const box = frame.join(" ");
  const unit = w / PHONE_PX;
  // The trail, as boxes of its halo's width every few px along each line, and its start: what the names must not touch.
  const busy: Box[] = [[sx - 9 * unit, sy - 9 * unit, sx + 9 * unit, sy + 9 * unit]];
  const step = 4 * unit;
  for (const l of opts.lines) {
    let last: number[] | undefined;
    for (const p of l.points.map(([lon, lat]) => exact(lon, lat))) {
      const n = last ? Math.floor(Math.hypot(p[0] - last[0], p[1] - last[1]) / step) : 0;
      if (last && !n) continue;
      for (let i = 1; i <= Math.max(n, 1); i++) {
        const [x, y] = last ? [last[0] + ((p[0] - last[0]) * i) / Math.max(n, 1), last[1] + ((p[1] - last[1]) * i) / Math.max(n, 1)] : p;
        busy.push([x - step, y - step, x + step, y + step]);
      }
      last = p;
    }
  }
  const names = namesLayer({ frame, unit, busy, close: true });
  const most = Math.round((w / least) * 100) / 100;
  return `<svg class="map terrain zoom" viewBox="${box}" data-fd="t" data-zoom="${most}" data-zoom-fd="${most * FOND_ZOOM}" role="img" aria-label="${esc(opts.label)}">` +
    `<defs><g id="isl">${paths}</g><clipPath id="isl-clip">${paths}</clipPath></defs>` +
    `<rect class="sea" x="${x0 - w}" y="${y0 - h}" width="${w * 3}" height="${h * 3}"/>` +
    `<use href="#isl" class="coast"/><use href="#isl" class="land"/>` +
    reliefImage("isl-clip") +
    finLayer("t") + `<g id="fd-t" class="fd"></g>` + roadsLayer(frame) + names +
    opts.lines.map((l) => `<path class="trk-halo" d="${d(l)}"/><path class="trk ${esc(l.etat)}" d="${d(l)}"/>`).join("") +
    // A dot of its size on screen at any zoom (a stroke that does not scale), white ringed with night.
    `<path class="trk-start" d="M${sx} ${sy}h0"/><path class="trk-start in" d="M${sx} ${sy}h0"/></svg>` + zoomControls("t", "trace") + fondChoice("t");
}

// ---------------------------------------------------------------- the IGN's backgrounds, on the zoomed maps

/** Where the IGN serves its tiles (Géoplateforme, WMTS, Licence Ouverte): the only other site the pages' images come from. */
export const IGN_TUILES = "https://data.geopf.fr";

/**
 * The backgrounds of a zoomed map, the relief by default. The IGN's are its tiles in Web Mercator, each laid by its own
 * corners on the map's plain longitude and latitude (less than a metre off within a tile), at the zoom level of the
 * screen's pixels, and fetched only once the visitor has picked one. The Plan has its own roads and names: ours are
 * hidden over it. Its credit joins the line « Carte : » (mapCredit()).
 */
export const FONDS = [
  { id: "relief", nom: "Relief" },
  { id: "plan", nom: "Plan IGN", credit: "Plan IGN", attente: "Chargement du plan…", layer: "GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2", format: "png", max: 18 },
  { id: "photo", nom: "Photo aérienne", credit: "Photo aérienne IGN", attente: "Chargement de la photo aérienne…", layer: "ORTHOIMAGERY.ORTHOPHOTOS", format: "jpeg", max: 19 },
];

/** The choice under a zoomed map: shown by its script only, which then draws the tiles in the map's `fd-<key>`. */
function fondChoice(key: string): string {
  // The loading message, laid by the script over the map's bottom left corner: it takes no room under the buttons and
  // moves nothing when it shows.
  return `<p class="fd-w" id="fd-w-${key}" role="status"></p><div class="tabs fonds" role="radiogroup" aria-label="Fond de la carte" data-fd="${key}" hidden>` +
    FONDS.map((f, i) => `<input type="radio" name="fd-${key}" id="fd-${key}-${f.id}" value="${f.id}"${i ? "" : " checked"}><label for="fd-${key}-${f.id}">${f.nom}</label>`).join("") +
    `</div>${script(FONDS_SCRIPT)}`;
}

// The characters that could end a <script> or a line of JavaScript inside a string written into one, each as \uXXXX.
const UNSAFE: Record<string, string> = { "<": "\\u003c", ">": "\\u003e", "&": "\\u0026", "/": "\\u002f", "\u2028": "\\u2028", "\u2029": "\\u2029" };
/** A value written as a JavaScript literal inside an inline <script>. */
export const inScript = (v: unknown) => JSON.stringify(v).replace(/[<>&\/\u2028\u2029]/g, (c) => UNSAFE[c]);

/**
 * The relief's file for each map (reliefImage), once the page has loaded: RELIEF_LEGER when the map, at its width on
 * screen times the screen's density and its zoom (the island's width over its viewBox's), needs no more than
 * RELIEF_LEGER_W pixels, else RELIEF_PATH. Again when the map changes size or zooms, and for a map put in the page later
 * (laterMap(), the event `carte`); never back from RELIEF_PATH to the light one. RELIEF_PATH not there (offline, not
 * kept by the service worker): the light one. A commune's cut (`data-relief-commune`, communeMap()) not there: the light
 * relief again, over the whole island, and the finer tiles by the zoom as on any map.
 */
export const RELIEF_SCRIPT = `(()=>{const F=${inScript(RELIEF_PATH)},L=${inScript(RELIEF_LEGER)},LW=${RELIEF_LEGER_W},W=${W},seen=new Set();
const pick=(im)=>{const s=im.ownerSVGElement,h=im.getAttribute("href");if(!s||h===F)return;const c=s.clientWidth||s.getBoundingClientRect().width;if(!c)return;
const v=s.viewBox.baseVal,u=im.dataset.ko||c*(window.devicePixelRatio||1)*W/(v&&v.width||W)<=LW?L:F;if(u!==h)im.setAttribute("href",u)};
const again=(s)=>s.querySelectorAll("image[data-relief]").forEach(pick);
const ro=window.ResizeObserver&&new window.ResizeObserver((es)=>es.forEach((e)=>again(e.target))),mo=window.MutationObserver&&new window.MutationObserver((ms)=>ms.forEach((m)=>again(m.target)));
const take=(r)=>r.querySelectorAll("image[data-relief]").forEach((im)=>{const s=im.ownerSVGElement;if(seen.has(im)||!s)return;seen.add(im);
im.addEventListener("error",()=>{if(im.getAttribute("href")===F){im.dataset.ko="1";im.setAttribute("href",L)}});
if(!seen.has(s)){seen.add(s);if(ro)ro.observe(s);if(mo)mo.observe(s,{attributes:true,attributeFilter:["viewBox"]})}pick(im)});
const cut=(r)=>r.querySelectorAll("image[data-relief-commune]").forEach((im)=>{if(seen.has(im))return;seen.add(im);const p=new window.Image();
p.onerror=()=>{im.removeAttribute("data-relief-commune");[["x",0],["y",0],["width",W],["height",${H}]].forEach(([a,v])=>im.setAttribute(a,v));im.setAttribute("href",L);im.setAttribute("data-relief","");const s=im.ownerSVGElement;if(s)delete s.dataset.rpx;take(r)};p.src=im.getAttribute("href")});
const go=()=>{cut(document);take(document);document.addEventListener("carte",(e)=>{if(e.target.querySelectorAll){cut(e.target);take(e.target)}})};
if(document.readyState==="complete")go();else addEventListener("load",go,{once:true})})();`;

/**
 * The fine relief of a map in its full screen (`svg[data-fin]`, /meteo's): the tiles in view of its layer `rf-<key>`,
 * once the screen's pixels across the map (its width on screen, times the screen's density and its zoom) are more than
 * RELIEF_PX by a tenth, whatever the zoom; never out of the full screen. Each tile asked once, kept while the page lasts.
 */
export const FIN_SCRIPT = `(()=>{document.querySelectorAll("svg[data-fin]:not([data-fon])").forEach((svg)=>{svg.dataset.fon="1";const rg=svg.querySelector(".rf"),W=${W},H=${H},RN=${RELIEF_FIN_N},RF=${inScript(RELIEF_FIN)},NS="http://www.w3.org/2000/svg";if(!rg)return;let q=0;
const fin=()=>{q=0;const v=svg.viewBox.baseVal,c=svg.clientWidth;if(!c||!v||!svg.closest(".pe-on")||c*(devicePixelRatio||1)*W/v.width<=${RELIEF_PX}*1.1)return;const s=W/RN,t=H/RN;
for(let i=Math.max(0,Math.floor(v.x/s));i<=Math.min(RN-1,Math.floor((v.x+v.width)/s));i++)for(let j=Math.max(0,Math.floor(v.y/t));j<=Math.min(RN-1,Math.floor((v.y+v.height)/t));j++){const id=i+"-"+j;if(rg.querySelector('[data-t="'+id+'"]'))continue;
const im=document.createElementNS(NS,"image");im.dataset.t=id;im.setAttribute("x",i*s);im.setAttribute("y",j*t);im.setAttribute("width",s);im.setAttribute("height",t);im.setAttribute("preserveAspectRatio","none");im.setAttribute("href",RF+id+".webp");rg.appendChild(im)}};
const later=()=>{clearTimeout(q);q=setTimeout(fin,250)};new MutationObserver(later).observe(svg,{attributes:true,attributeFilter:["viewBox"]});addEventListener("resize",later)})})();`;

// New tiles only once a pinch or a drag has stopped (250 ms): the Géoplateforme takes at most 40 requests a second
// from one address, and a view asks for 96 tiles at most, a level lower if the screen's would take more (a wide map on
// a dense screen). The tiles of the new view are laid over the old ones, which go once every tile the view wants has
// come (`sweep`, after each tile): those of the latest view only, so that a view's last tile, coming after the
// next view was asked, takes nothing of the next one away. A tile refused (the Géoplateforme's limit, a lost
// connection) is asked again 1.5 s, then 3 s later, the old tiles kept meanwhile; after a third refusal, the relief shows
// under its place until the map moves. The finer relief's tiles come once the map is RELIEF_FIN_ZOOM times closer than the
// whole island; on a commune's map with its own cut (`data-rpx`, its pixels per unit), only once the screen needs more
// pixels than the cut has, by RELIEF_COMMUNE_ECART, and never when the cut is as fine as they are.
export const FONDS_SCRIPT = `(()=>{const T=${inScript(Object.fromEntries(FONDS.filter((f) => f.layer).map((f) => [f.id, { credit: f.credit, attente: f.attente, layer: f.layer, format: f.format, max: f.max }])))},A=${LON0},B=${LAT0},C=${LON1},D=${LAT1},W=${W},H=${H},NS="http://www.w3.org/2000/svg",RF=${inScript(RELIEF_FIN)},RN=${RELIEF_FIN_N},RZ=${RELIEF_FIN_ZOOM},RP=${(RELIEF_PX * RELIEF_FIN_N) / W};
const X=(o)=>(o-A)/(C-A)*W,Y=(a)=>(D-a)/(D-B)*H,lon=(x)=>A+x/W*(C-A),lat=(y)=>D-y/H*(D-B),n=(z)=>2**z,
tlon=(t,z)=>t/n(z)*360-180,tlat=(t,z)=>Math.atan(Math.sinh(Math.PI*(1-2*t/n(z))))*180/Math.PI,
tx=(o,z)=>Math.floor((o+180)/360*n(z)),ty=(a,z)=>{const r=a*Math.PI/180;return Math.floor((1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*n(z))},r3=(v)=>String(Math.round(v*1000)/1000);
document.querySelectorAll(".fonds[data-fd]:not([data-on])").forEach((f)=>{const k=f.dataset.fd,svg=document.querySelector('svg[data-fd="'+k+'"]'),g=document.getElementById("fd-"+k),msg=document.getElementById("fd-w-"+k);if(!svg||!g)return;f.dataset.on="1";
let cur=null,timer=0,slow=0,pend=0,epoch=0,want=new Set();const have=new Map(),tries=new Map(),again=new Set(),quiet=()=>{clearTimeout(slow);slow=0;if(msg)msg.textContent=""},
sweep=()=>{for(const key of want){const im=have.get(key);if(im?!im.dataset.ok:again.has(key))return}have.forEach((im,key)=>{if(!want.has(key)){im.remove();have.delete(key)}})},
place=()=>{const p=msg&&msg.offsetParent;if(!p)return;const a=p.getBoundingClientRect(),b=svg.getBoundingClientRect();msg.style.left=b.left-a.left-p.clientLeft+8+"px";msg.style.top=b.bottom-a.top-p.clientTop-msg.offsetHeight-8+"px"};
const rg=document.getElementById("rf-"+k),fin=()=>{const v=svg.viewBox.baseVal,s=W/RN,t=H/RN;const rp=+svg.dataset.rpx;if(cur||!rg||(rp?rp>=RP||(svg.clientWidth||svg.getBoundingClientRect().width)*(devicePixelRatio||1)/v.width<=rp*${RELIEF_COMMUNE_ECART}:W/v.width<RZ))return;
for(let c=Math.max(0,Math.floor(v.x/s));c<=Math.min(RN-1,Math.floor((v.x+v.width)/s));c++)for(let r=Math.max(0,Math.floor(v.y/t));r<=Math.min(RN-1,Math.floor((v.y+v.height)/t));r++){const id=c+"-"+r;if(rg.querySelector('[data-t="'+id+'"]'))continue;
const im=document.createElementNS(NS,"image");im.dataset.t=id;im.setAttribute("x",c*s);im.setAttribute("y",r*t);im.setAttribute("width",s);im.setAttribute("height",t);im.setAttribute("preserveAspectRatio","none");im.setAttribute("href",RF+id+".webp");rg.appendChild(im)}};
const draw=()=>{if(!cur)return;const v=svg.viewBox.baseVal,px=svg.getBoundingClientRect().width||340,dpp=v.width/W*(C-A)/px;
let z=Math.max(9,Math.min(cur.max,Math.round(Math.log2(360*Math.min(devicePixelRatio||1,2)/(256*dpp))))),x0,x1,y0,y1;
for(;;z--){x0=tx(lon(v.x),z);x1=tx(lon(v.x+v.width),z);y0=ty(lat(v.y),z);y1=ty(lat(v.y+v.height),z);if(z<=9||(x1-x0+1)*(y1-y0+1)<=96)break}
want=new Set();
for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++){const key=cur.layer+"/"+z+"/"+x+"/"+y;want.add(key);if(have.has(key)||again.has(key)||tries.get(key)>2)continue;
const im=document.createElementNS(NS,"image"),l=X(tlon(x,z)),t=Y(tlat(y,z)),w=X(tlon(x+1,z))-l,h=Y(tlat(y+1,z))-t;
im.setAttribute("x",r3(l));im.setAttribute("y",r3(t));im.setAttribute("width",r3(w*1.004));im.setAttribute("height",r3(h*1.004));im.setAttribute("preserveAspectRatio","none");
pend++;const ep=epoch,fin=()=>{if(ep===epoch&&--pend===0)quiet()};
if(!slow&&!(msg&&msg.textContent)){const say=cur.attente;slow=setTimeout(()=>{if(msg){msg.textContent=say;place()}},1000)}
im.addEventListener("load",()=>{im.dataset.ok="1";fin();sweep()},{once:true});im.addEventListener("error",()=>{im.remove();have.delete(key);fin();const t=(tries.get(key)||0)+1;tries.set(key,t);
if(t<3){again.add(key);setTimeout(()=>{again.delete(key);if(want.has(key))draw();else sweep()},1500*t)}sweep()},{once:true});
im.setAttribute("href","${IGN_TUILES}/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER="+cur.layer+"&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX="+z+"&TILEROW="+y+"&TILECOL="+x+"&FORMAT=image/"+cur.format);
g.appendChild(im);have.set(key,im)}sweep()};
const later=()=>{clearTimeout(timer);timer=setTimeout(()=>{tries.clear();place();draw();fin()},250)};
f.addEventListener("change",(e)=>{const id=e.target.value;cur=T[id]||null;epoch++;pend=0;quiet();have.forEach((im)=>im.remove());have.clear();again.clear();svg.classList.remove("fd-plan","fd-photo");if(cur)svg.classList.add("fd-"+id);
document.querySelectorAll(".fd-c").forEach((s)=>{s.textContent=cur?", "+cur.credit:""});draw();fin()});
new MutationObserver(later).observe(svg,{attributes:true,attributeFilter:["viewBox"]});addEventListener("resize",later);f.hidden=false;fin()})})();`;

// ---------------------------------------------------------------- a commune, close up

/** The bounds of a commune's outline, in the map's units: its path is « M » then relative « l » steps. */
function boundsOf(d: string): [number, number, number, number] {
  let x = 0, y = 0;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [, c, a, b] of d.matchAll(/([Ml])(-?[\d.]+)[, ]?(-?[\d.]+)/g)) {
    [x, y] = c === "M" ? [+a, +b] : [x + +a, y + +b];
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  }
  return [x0, y0, x1, y1];
}

export interface Spot {
  lon: number;
  lat: number;
  /** Its row in the page (`#<href>`), which the page's script also finds by `data-i`. */
  i: number;
  /** Its kind, which the page's filter hides by. */
  t: string;
  /** Its family, its colour (the legend's). */
  f: string;
  /** What it is, said aloud. */
  name: string;
  /** What the bubble on hover and the list of close points say of it (carte-points.ts): its name, kind and address. */
  tip?: { name: string; kind?: string; address?: string };
}

/** The width the map is drawn at on a phone of 390 px, in its card: what a finger's 44 px are worth in the map's units. */
const PHONE_PX = 340;

/**
 * A commune's map frame: its outline's bounds and its spots', with 8 % more, 1:1 to 4:3; `at`, the spots in the map's
 * units (a tenth of a unit is 7 m: enough for a dot). The cut of its relief (scripts/build-relief-communes.ts) is made
 * from the same frame.
 */
export function communeFrame(commune: string, spots: { lon: number; lat: number }[]): { at: number[][]; box: number[] } | undefined {
  const shape = island.paths.find((p) => p.nom === commune);
  if (!shape) return undefined;
  const at = spots.map((s) => exact(s.lon, s.lat).map((v) => Math.round(v * 10) / 10));
  let [x0, y0, x1, y1] = boundsOf(shape.d);
  for (const [x, y] of at) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  let w = (x1 - x0) * 1.08;
  let h = (y1 - y0) * 1.08;
  if (w / h < 1) w = h;
  else if (w / h > 4 / 3) h = (w * 3) / 4;
  return { at, box: [(x0 + x1) / 2 - w / 2, (y0 + y1) / 2 - h / 2, w, h].map((v) => Math.round(v * 100) / 100) };
}

/**
 * A commune close up (the children's page of a commune): the relief and the coast as on the island's map, the other
 * communes dimmed, its outline marked, and a dot per spot. The dots keep their size on screen when the page's script
 * zooms (a stroke that does not scale); each is a link to its row, its hit area as wide as a finger on a phone and no
 * wider than half the way to the next one. The frame is the commune's and its spots', 1:1 to 4:3, in `data-box`. Under
 * it, the zoom (carte-zoom.ts, up to 12 times closer), then the backgrounds, the order of every zoomed map.
 */
export function communeMap(opts: { commune: string; spots: Spot[]; label: string; id?: string; listed?: boolean }): string {
  const shape = island.paths.find((p) => p.nom === opts.commune);
  if (!shape) return "";
  const { at, box } = communeFrame(opts.commune, opts.spots)!;
  const [, , w, h] = box;
  const unit = w / PHONE_PX;
  const radii = spaced(at, at.map(() => true), 22 * unit, 9 * unit);
  const paths = island.paths.map((p) => `<path d="${p.d}"/>`).join("");
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const dots = opts.spots.map((s, k) => {
    const [x, y] = at[k];
    // Its title names the link, aloud and on hover.
    return `<a class="sp" href="#lieu-${s.i}" data-i="${s.i}" data-t="${esc(s.t)}"${pointData(s.tip ? [s.tip.name, s.tip.kind, s.tip.address] : [s.name])}${opts.listed ? ' tabindex="-1"' : ""}><title>${esc(s.name)}</title>` +
      `<circle class="hit" cx="${x}" cy="${y}" r="${r2(radii[k])}"/><path class="rg" d="M${x} ${y}h0"/><path class="pt f-${esc(s.f)}" d="M${x} ${y}h0"/></a>`;
  }).join("");
  const fd = esc(opts.id ?? "c");
  // The commune's own cut when it covers the frame, named in the page so that it comes at once (it is the page's LCP);
  // the finer tiles then only past its scale (data-rpx, its pixels per unit of the map, FONDS_SCRIPT).
  const cut = reliefCommune(opts.commune, box);
  const relief = (clip: string) => cut
    ? `<image data-relief-commune x="${cut[0]}" y="${cut[1]}" width="${cut[2]}" height="${cut[3]}" preserveAspectRatio="none" clip-path="url(#${clip})" href="${reliefCommunePath(opts.commune)}"/>`
    : reliefImage(clip);
  return `<svg${opts.id ? ` id="${opts.id}"` : ""} class="map terrain zoom commune" viewBox="${box.join(" ")}" data-box="${box.join(" ")}" data-fd="${fd}" data-zoom="12"${cut ? ` data-rpx="${r2(cut[4] / cut[2])}"` : ""} role="group" aria-label="${esc(opts.label)}">` +
    `<defs><g id="isl">${paths}</g><clipPath id="isl-clip">${paths}</clipPath><clipPath id="com-clip"><path d="${shape.d}"/></clipPath></defs>` +
    `<rect class="sea" x="${r2(box[0] - w)}" y="${r2(box[1] - h)}" width="${r2(w * 3)}" height="${r2(h * 3)}"/>` +
    `<use href="#isl" class="coast"/><use href="#isl" class="land"/>` +
    relief("isl-clip") +
    // The island dimmed, then the commune's relief again over it, clear; the finer relief and the IGN's tiles likewise.
    finLayer(fd) + `<g id="fd-${fd}" class="fd"></g>` +
    `<use href="#isl" class="dim"/>${relief("com-clip")}` +
    `<use href="#rf-${fd}" clip-path="url(#com-clip)"/>` +
    `<use href="#fd-${fd}" clip-path="url(#com-clip)"/>` +
    roadsLayer(box) + `<path class="hl" d="${shape.d}"/>` +
    namesLayer({ frame: box, unit, busy: at.map(([x, y]) => [x - 10 * unit, y - 10 * unit, x + 10 * unit, y + 10 * unit]), close: true, within: ringOf(shape.d), centre: chefLieu(opts.commune), commune: opts.commune }) +
    `<g class="spots">${dots}</g></svg>` + zoomControls(fd, "commune") + fondChoice(fd);
}

/** The axis text of the altitude profile on a phone, in the drawing's units (style.ts): 12 elsewhere. */
export const PROFILE_AXIS_PX = 18;

/** The altitude along the trail: an area, the axes in km and m. */
export function profile(points: { km: number; ele: number }[], label: string): string {
  if (points.length < 2) return "";
  const PW = 640;
  const PH = 200;
  const pad = { l: 50, r: 12, t: 28, b: 26 };
  const km = points[points.length - 1].km || 1;
  const lo = Math.min(...points.map((p) => p.ele));
  const hi = Math.max(...points.map((p) => p.ele));
  const step = [50, 100, 200, 250, 500, 1000].find((s) => (hi - lo) / s <= 5) ?? 1000;
  const zLo = Math.floor(lo / step) * step;
  const zHi = Math.max(Math.ceil(hi / step) * step, zLo + step);
  const x = (k: number) => pad.l + (k / km) * (PW - pad.l - pad.r);
  const y = (z: number) => pad.t + (1 - (z - zLo) / (zHi - zLo)) * (PH - pad.t - pad.b);
  const f = (n: number) => Math.round(n * 10) / 10;
  const line = points.map((p, i) => `${i ? "L" : "M"}${f(x(p.km))} ${f(y(p.ele))}`).join("");
  const area = `${line}L${f(x(km))} ${PH - pad.b}L${pad.l} ${PH - pad.b}Z`;
  const kmStep = [0.5, 1, 2, 5, 10, 20, 50].find((s) => km / s <= 8) ?? 50;
  const ticksY = Array.from({ length: Math.round((zHi - zLo) / step) + 1 }, (_, i) => zLo + i * step);
  // A tick label never reaches the unit « km » at the end of the axis, nor the edge: widths counted at the larger of the
  // two sizes the style gives the axis (PROFILE_AXIS_PX), a digit 0.6 em, a comma 0.3 em, « km » 1.5 em.
  const em = PROFILE_AXIS_PX;
  const kmLabel = (k: number) => String(k).replace(".", ",");
  const half = (s: string) => ([...s].reduce((w, c) => w + (c === "," ? 0.3 : 0.6), 0) * em) / 2;
  const room = PW - pad.r - 1.5 * em - 0.4 * em;
  const ticksX = Array.from({ length: Math.floor(km / kmStep) + 1 }, (_, i) => i * kmStep).filter((k) => f(x(k)) + half(kmLabel(k)) <= room);
  return `<svg class="profile" viewBox="0 0 ${PW} ${PH}" role="img" aria-label="${esc(label)}">` +
    ticksY.map((z) => `<line class="grid" x1="${pad.l}" x2="${PW - pad.r}" y1="${f(y(z))}" y2="${f(y(z))}"/><text class="ax" x="${pad.l - 6}" y="${f(y(z)) + 4}" text-anchor="end">${z}</text>`).join("") +
    ticksX.map((k) => `<text class="ax" x="${f(x(k))}" y="${PH - 8}" text-anchor="middle">${kmLabel(k)}</text>`).join("") +
    `<path class="fill" d="${area}"/><path class="line" d="${line}"/>` +
    `<text class="ax" x="${PW - pad.r}" y="${PH - 8}" text-anchor="end">km</text><text class="ax" x="${pad.l - 6}" y="14" text-anchor="end">m</text></svg>`;
}
