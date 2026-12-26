/**
 * The map at the top of /meteo: every station that measured, one measure at a time (temperature, rain of the last
 * hour, wind), and under the temperatures a veil estimated between the stations with the altitude, drawn by the
 * page's script from a small grid of the island's altitudes (scripts/build-altitudes.py). Under the wind, particles
 * carried by a wind estimated between the anemometers, on a veil of its speed. The points are the measures; the veils
 * and the particles, estimates, say so in their legends.
 */
import { SOMBRE_JS } from "./theme.js";
import { RAIN_SCALE } from "./pluie-couleurs.js";
import { INSEE } from "../places/insee.js";
import { sun } from "../providers/calendrier.js";
import altitudes from "./altitudes.json" with { type: "json" };
import { fr } from "../tools/format.js";
import * as meteorOi from "../providers/meteor-oi.js";
import { ditAmateur, NETWORKS } from "../tools/meteo.js";
import type { StationNow } from "./data.js";
import { ZOOM_SCRIPT, zoomButtons } from "./carte-zoom.js";
// The map is built as text, as map.ts builds the island: each text read elsewhere escaped by echappe.
import { echappe } from "./html.js";
import { apart, FIN_SCRIPT, H, inScript, islandMap, KM, nameWithShown, project, W } from "./map.js";
import { CLASSES, ILE_H, ILE_W, MARGE, PATH as PLUIE_RADAR } from "./pluie-radar.js";
import { apresNom, chip, deg, shortName, stationId, thin, leAt, duAt } from "./pages.js";
import { STOPS } from "./style.js";
import { hash } from "./pwa.js";
import { PREMIER_JOUR } from "./radar-semaine.js";
import { DUREES, FINS, GRILLE, jourPath, JOURS, joursOf, PATHS as REJEU_PATHS } from "./rejeu.js";
import { VITESSE_JS, vitesseBouton } from "./vitesse.js";
import { script } from "./scripts-declares.js";

const COMMUNE_OF_INSEE = new Map(Object.entries(INSEE).map(([nom, code]) => [code, nom]));

/** The commune of a Météo-France station, from the INSEE code its id starts with. */
export const inseeCommune = (id: string) => COMMUNE_OF_INSEE.get(id.slice(0, 5));

/** The commune of a station: from its INSEE code for Météo-France, else the nearest Météo-France station's. */
export function communeOf(s: StationNow, all: StationNow[]): string | undefined {
  const own = (x: StationNow) => (x.source === "meteofrance" && x.id ? inseeCommune(x.id) : undefined);
  if (own(s)) return own(s);
  const near = all.filter((x) => own(x)).sort((a, b) => Math.hypot(a.lon - s.lon, a.lat - s.lat) - Math.hypot(b.lon - s.lon, b.lat - s.lat))[0];
  return near && own(near);
}

// An amateur station's bubble says what it is (the user's words, 10/11/2026), then its network's credit.
const by = (s: StationNow) =>
  s.source === "meteofrance" ? " par Météo-France" : s.source === "metar" ? " par l'aéroport (METAR)" : s.source === "ffvl" ? ` par la FFVL (${s.nom.replace(/^B/, "b")})`
    : s.amateur ? `, ${ditAmateur(s.source) ?? ""}. ${NETWORKS.find((n) => n.id === s.source)?.attribution ?? ""}` : "";

// Where the wind comes from, in words: abbreviations read badly (« vent O » as « vent 0 »).
export const VENT_DE = ["du nord", "du nord-est", "d'est", "du sud-est", "du sud", "du sud-ouest", "d'ouest", "du nord-ouest"];

/**
 * Where the wind comes from and a space (« d'est »), from `mots` (VENT_DE), or nothing: without a direction in degrees
 * (missing, null, a METAR's « variable ») or with no wind, the speed goes alone, never « vent undefined » nor a north
 * read from a null (/carte's stations, 06/11/2026). Put as is in /carte's script: expressions only.
 */
export const ventDe = (direction: unknown, vent: unknown, mots: string[]): string =>
  typeof direction === "number" && Number.isFinite(direction) && typeof vent === "number" && vent > 0 ? mots[((Math.round(direction / 45) % 8) + 8) % 8] + " " : "";

/** A tile's wind: an arrow where it goes, the speed; the whole said to a screen reader and on hover. */
export function windPill(s: StationNow): string {
  const said = ventText(s);
  if (!said) return "";
  const arrow = ventDe(s.direction, s.vent, VENT_DE) ? `<svg class="ar" viewBox="0 0 16 16" style="transform:rotate(${(s.direction! + 180) % 360}deg)"><path d="M8 14V3M4 7l4-4 4 4"/></svg>` : "";
  return `<span class="pl" title="${echappe(said)}"><span aria-hidden="true">${arrow}${thin(`${s.vent} km/h`)}</span><span class="sr">${echappe(said)}</span></span>`;
}

/** A tile's rain: of the last hour, else of the last 6 minutes; blue while it rains. */
export function rainPill(s: StationNow): string {
  const v = s.pluie_1h ?? s.pluie_6min;
  if (v == null) return "";
  const hour = s.pluie_1h != null;
  // Without its full hour, its last 6 minutes said in the pill too, never read as an hour beside the others (25/12/2026).
  const said = thin(v > 0 ? `${fr(v)} mm de pluie ${hour ? "dans l'heure" : "ces 6 dernières minutes"}` : `pas de pluie mesurée ${hour ? "depuis 1\u202fh" : "ces 6 dernières minutes"}`);
  const drop = `<svg class="dr" viewBox="0 0 16 16"><path d="M8 2C6 5 4 7.5 4 10a4 4 0 0 0 8 0c0-2.5-2-5-4-8z"/></svg>`;
  // Without the hour, the pill goes to the line after its comma (.pl.six): the drop and the figure stay together, and a
  // card of 171 px holds it (« 0,4 mm, 6 dernières minutes » on one line went 54 px past it).
  const seen = hour ? `${drop}${thin(`${fr(v)} mm`)}` : `<span class="nw">${drop}${thin(`${fr(v)} mm,`)}</span> 6 dernières minutes`;
  return `<span class="pl${v > 0 ? " wet" : ""}${hour ? "" : " six"}" title="${echappe(said)}"><span aria-hidden="true">${seen}</span><span class="sr">${echappe(said)}</span></span>`;
}

/**
 * The sea around the island on /meteo's map, in the map's units: the radar's margin (pluie-radar.ts, MARGE, about
 * 15 km), where a shower is seen coming before it reaches the coast. The map's frame (`CADRE_MER`) holds it on every
 * tab; the radar's layer covers it, its grid on the island's cells and that sea.
 */
export const MER_X = (MARGE * W) / ILE_W;
export const MER_Y = (MARGE * H) / ILE_H;
const CADRE_MER = `${-MER_X} ${-MER_Y} ${W + 2 * MER_X} ${H + 2 * MER_Y}`;
/**
 * How much wider the frame with the sea is than the island's: at MER_K, the stations' marks would keep on screen the
 * size they had on the island's frame.
 */
export const MER_K = (W + 2 * MER_X) / W;
/**
 * The marks' enlargement in that frame (--mk): less than MER_K, so that on the island's smaller place they keep room
 * enough to stand apart (at MER_K, the rain's discs of a shower in the north and the middle of the island covered each
 * other, their ties up to 50 px long on a phone). They are laid out at that size (apart(), nudge()), then drawn at
 * `place + way / MARQUES_K`, which the scale brings back to `place + way`.
 */
export const MARQUES_K = 1.2;
const versPlace = (at: [number, number][], places: [number, number][]) =>
  at.map(([x, y], i): [number, number] => [Math.round(places[i][0] + (x - places[i][0]) / MARQUES_K), Math.round(places[i][1] + (y - places[i][1]) / MARQUES_K)]);

/** « vent d'est 12 km/h, rafales 20 km/h ». */
export function ventText(s: StationNow): string | undefined {
  if (s.vent == null) return undefined;
  return thin(`vent ${ventDe(s.direction, s.vent, VENT_DE)}${s.vent} km/h${s.rafales != null ? `, rafales ${s.rafales} km/h` : ""}`);
}

// Rain of the last hour: deeper blue as it rains harder, from these mm (the replay's script draws the same).
const RAIN_STEPS: [number, string][] = [[10, "#1b3f8f"], [4, "#2456b8"], [1, "#3a73d0"], [0, "#5b8fd8"]];
const RAIN_DRY = "#7d93a8";
function rainColor(mm: number): string {
  return RAIN_STEPS.find(([v]) => mm >= v)![1];
}

// The veil's colours by temperature, lighter than the dots' (chip()), from the same 8 to 33 °C.
const VEIL: [number, number[]][] = [[8, [42, 106, 154]], [17, [36, 140, 120]], [24, [214, 168, 40]], [28, [222, 112, 40]], [33, [200, 48, 28]]];
// The radar's rain scale (web/pluie-couleurs.ts), read by /carte too.
export { RAIN_SCALE };
const RAIN_INK = "#0b1a3a";
const rgbOf = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
// Each class's colour as [red, green, blue, opacity], light theme then dark (the same); the drops' and the line's colour.
const RAIN_RGBA = [0, 1].map(() => RAIN_SCALE.map((h) => [...rgbOf(h), 1]));
const INK_RGB = [rgbOf(RAIN_INK), rgbOf(RAIN_INK)];
/**
 * How the drops move, three proposals to choose from (the user, 31/10/2026): M1, falling down the screen, leaning with
 * the wind's east-west part; M2, seen from above, short strokes going where the wind goes; M3, M2 with a small splash
 * where some end. And whether they fall during a replay (two motions at once say little).
 */
type Motion = "M1" | "M2" | "M3";
const MOTION: Motion = "M2";
const REPLAY_DROPS = true;
// Where the rain starts, in its first class spread between the cells (0.5: half way to a dry one; lower keeps a lone
// light cell from shrinking away); how much its edges are rounded, in pixels of the radar's grid spread 4 times.
const RAIN_CUT = 0.4;
const RAIN_SOFT = 1;
// The wind's colours by speed, in km/h, after the usual wind maps: blue when calm, red in a storm.
const WIND: [number, number[]][] = [[0, [70, 104, 176]], [10, [46, 150, 172]], [20, [74, 170, 98]], [30, [222, 184, 62]], [45, [222, 112, 46]], [60, [178, 44, 72]]];
const STOPS_LO = VEIL[0][0];
const STOPS_HI = VEIL[VEIL.length - 1][0];
const HIT = 66;

/** The island's altitudes on a small grid (scripts/build-altitudes.py), a file of public/; its address changes with it. */
export const ALT_PATH = `/altitudes-${altitudes.v}.png`;
/** Under the stations' sources: the altitudes of the colours estimated between them. */
export const ALTITUDES_CREDIT = { source: "IGN, RGE ALTI, pour les altitudes des couleurs estimées", licence: "Licence Ouverte 2.0", attribution: "IGN, RGE ALTI" };
/** And the radar's rain of the rain layer (web/pluie-radar.ts). */
export const RADAR_CREDIT = { source: "Météo-France, lame d'eau radar, pour la pluie estimée", licence: "Licence Ouverte 2.0", attribution: "Météo-France" };

/** The middle of the island: a coast's side and its sea are told from it. */
const MIDDLE = { lon: 55.53, lat: -21.13 };
/** A coast's anemometer: this high at most. */
const COAST_M = 150;

/**
 * The land breeze: at night, the air cooled on the slopes flows down to the sea. Said when the coast's anemometers blow
 * towards the sea on two sides of the island at least (most of a side's): by day the trade wind blows seaward too, but
 * on the west coast only. A side is a quarter of the island seen from its middle (north, east, south, west); a coast's
 * sea, straight away from the middle; seaward, a wind that goes within 60° of it. The night, the latest measure's,
 * between sunset and sunrise.
 */
export function landBreeze(list: StationNow[]): boolean {
  const live = list.filter((s) => !s.stale);
  const latest = live.reduce((m, s) => (s.time > m ? s.time : m), "");
  if (!latest) return false;
  const t = Date.parse(latest);
  const { lever, coucher } = sun(new Date(t + 4 * 3600_000).toISOString().slice(0, 10), MIDDLE.lon, MIDDLE.lat);
  if (t >= lever.getTime() && t <= coucher.getTime()) return false;
  // Seaward and all the coast's winds, by side.
  const sides = [0, 1, 2, 3].map(() => [0, 0]);
  const k = Math.cos((MIDDLE.lat * Math.PI) / 180);
  for (const s of live) {
    if (s.altitude_m > COAST_M || !s.vent || s.direction == null) continue;
    const x = (s.lon - MIDDLE.lon) * k, y = s.lat - MIDDLE.lat, a = (s.direction * Math.PI) / 180;
    // The wind goes the other way from where it comes: (-sin, -cos) east and north.
    const sea = (-Math.sin(a) * x - Math.cos(a) * y) / Math.hypot(x, y) >= 0.5;
    const side = sides[Math.round((((Math.atan2(x, y) * 180) / Math.PI + 360) % 360) / 90) % 4];
    side[1]++;
    if (sea) side[0]++;
  }
  return sides.filter(([n, all]) => n * 2 > all).length >= 2;
}

// The stations whose value the map writes: the tour of the island; the others are dots, told on hover or tap.
const NAMED = new Set(["97418110", "97407520", "97415590", "97416463", "97417360", "97410238", "97419350", "97422440", "97424410", "97415566"]);

/**
 * A disc's radius for its figure (dot()), the figure always 30 units high: 34 up to 3 characters; beyond, wide enough
 * for 3 px of disc around the figure at 390 px inside its white edge (« 12,3 » is 74 units wide, « 104,5 » 95, measured
 * in WebKit; the validated review n° 457). Without a figure, a small dot.
 */
export const discR = (label?: string) => (!label ? 17 : label.length <= 3 ? 34 : label.length === 4 ? 49 : 59);

/** A dot of one layer (`l`): a disc with its value, or a small one without, told by the bubble. */
function dot(l: string, x: number, y: number, fill: string, label: string | undefined, hollow = false): string {
  const r = discR(label);
  const shape = hollow
    ? `<circle class="sh l-${l}" cx="${x}" cy="${y}" r="${r - 3}" style="fill:#fff;stroke:${fill};stroke-width:5"/>`
    : `<circle class="sh l-${l}" cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
  return shape + (label ? `<text class="mv l-${l}" x="${x}" y="${y + 11}">${echappe(label)}</text>` : "");
}

/** A wind pill's width, as windMark() draws it. */
const WIND_W = 96;

/** A wind measure on the map: an arrow where it goes and the speed in km/h, in a dark pill over the particles; at `at` when moved off its place. */
function windMark(x0: number, y0: number, s: StationNow, at?: [number, number]): string {
  const [x, y] = at ?? [x0, y0];
  const arrow = s.direction != null && s.vent
    ? `<path d="M0 10V-10M-7-3l7-7 7 7" transform="translate(${x - 22} ${y}) rotate(${(s.direction + 180) % 360})"/>`
    : `<circle cx="${x - 22}" cy="${y}" r="5"/>`;
  return `<g class="sh l-v wv"><rect x="${x - 46}" y="${y - 24}" width="96" height="48" rx="24"/>${arrow}<text x="${x + 18}" y="${y + 11}">${s.vent}</text></g>`;
}

/** The wind legend's colours (.wgrad, style.ts) at their speeds in km/h, 0 to 60. */
const WIND_STOPS: [number, number[]][] = [[0, [70, 104, 176]], [10.2, [46, 150, 172]], [19.8, [74, 170, 98]], [30, [222, 184, 62]], [45, [222, 112, 46]], [60, [178, 44, 72]]];
/** A wind speed's colour, as the legend's scale. */
export function windColor(v: number): string {
  let i = 0;
  while (i < WIND_STOPS.length - 2 && v > WIND_STOPS[i + 1][0]) i++;
  const [[v0, c0], [v1, c1]] = [WIND_STOPS[i], WIND_STOPS[i + 1]];
  const k = Math.min(1, Math.max(0, (v - v0) / (v1 - v0)));
  return `#${c0.map((c, j) => Math.round(c + (c1[j] - c) * k).toString(16).padStart(2, "0")).join("")}`;
}

/** A rain point's radius with « Valeurs » unticked: larger as it rains harder, 12 to 30. */
export const rainPointR = (mm: number) => Math.min(30, Math.round(12 + 6 * Math.log2(1 + mm)));

/** A wind arrow's length and thickness with « Valeurs » unticked: longer and thicker with the speed, 34 and 6 at least. */
export const windArrow = (v: number): [number, number] => [Math.round(34 + 1.5 * Math.min(v, 60)), Math.round((6 + Math.min(v, 60) / 10) * 10) / 10];

/**
 * A station's marks with « Valeurs » unticked (the user, 10/11/2026: « en gardant toujours les points »), said in one
 * short attribute that the page's script (VALEURS_JS) turns into points on its place the first time the box is
 * unticked: drawn by the server, they doubled the map's marks and cost the page 70 % more before it is ready (DCL, CPU
 * ×4, 10/11/2026). Parts split by « | »: `t:<colour>` a point of the temperature's colour; `p:<radius>:<colour>` a rain
 * point, larger as it rains harder, radius 0 for no rain (a white one); `v:<length>:<width>:<turn>:<colour>` an arrow
 * from the station where the wind goes, of the legend's colour, longer and thicker with the speed, length 0 for a calm
 * or a wind without its direction (a small disc). Colours without their « # ».
 */
export function pointsData(s: StationNow, rain: number | undefined): string {
  const c = (h: string) => h.slice(1);
  const parts: string[] = [];
  if (s.temperature != null) parts.push(`t:${c(chip(s.temperature))}`);
  if (rain != null) parts.push(rain > 0 ? `p:${rainPointR(rain)}:${c(rainColor(rain))}` : "p:0");
  if (s.vent != null) {
    const col = c(windColor(s.vent));
    if (s.direction != null && s.vent > 0) {
      const [L, w] = windArrow(s.vent);
      parts.push(`v:${L}:${w}:${(s.direction + 180) % 360}:${col}`);
    } else parts.push(`v:0:0:0:${col}`);
  }
  return parts.join("|");
}

/**
 * One link per station for every layer, each drawing its own dot (`l-t`, `l-p`, `l-v`, shown by the page's CSS) and
 * giving the bubble its value (`data-tvt`, `data-tvp`, `data-tvv`); a station without a measure of the layer shown is
 * hidden (`has-…`). Its name for a screen reader says every measure. Out of the Tab order (islandMap's `listed`): the
 * list of the stations under the map gives each one, its measures and its link.
 */
function station(s: StationNow, named: boolean, rain: number | undefined, hour: boolean, at: Placed, six = false): string {
  const [x, y] = project(s.lon, s.lat);
  const [tx, ty] = at.t ?? [x, y];
  const [rx, ry] = at.p ?? [x, y];
  const span = hour ? "1\u202fh" : "6\u202fmin";
  const v = {
    t: s.temperature != null ? thin(deg(s.temperature)) : undefined,
    // Over 6 minutes, said in words, never « 6 min » that reads beside « 1 h »; « heure incomplète » in an hourly map (25/12/2026).
    p: rain == null ? undefined : !hour || six ? thin(`${rain > 0 ? `${fr(rain)} mm` : "pas de pluie mesurée"} ces 6 dernières minutes${six ? " (heure incomplète)" : ""}`)
      : rain > 0 ? thin(`${fr(rain)} mm en ${span}`) : thin(`pas de pluie mesurée en ${span}`),
    v: ventText(s),
  };
  const has = Object.entries(v).filter(([, x]) => x).map(([k]) => ` has-${k}`).join("");
  const place = `${shortName(s.nom)}${apresNom(s.nom, s.altitude_m)}`;
  const figure = {
    t: tFigure(s, named),
    p: !six && rain != null && rain > 0 && rainSaid(rain, named) ? rainFigure(rain) : undefined,
    v: s.vent != null ? String(s.vent) : undefined,
  };
  // One layer shown at a time: its figure, as shown, starts the name when the name does not hold it already (« 23° »
  // over « 22,6 °C »), the temperature's first.
  const said = [figure.v, figure.p, figure.t].reduce<string>(
    (n, f) => (f ? nameWithShown([f], n) : n),
    `${place} : ${[v.t, v.p, v.v].filter(Boolean).join(", ")}, mesures ${duAt(s.time)}${by(s)}, voir le détail`,
  );
  const shapes =
    (s.temperature != null ? dot("t", tx, ty, chip(s.temperature), figure.t) : "") +
    (rain != null ? (six ? dot("p", rx, ry, RAIN_DRY, undefined) : rain > 0 ? dot("p", rx, ry, rainColor(rain), figure.p) : dot("p", rx, ry, RAIN_DRY, undefined, true)) : "") +
    (s.vent != null ? windMark(x, y, s, at.v) : "");
  // A touch area per layer, on its dot and shown with it (hits()).
  const hit = Object.entries(at.hit).map(([l, [hx, hy, hr]]) => `<circle class="hit l-${l}" cx="${hx}" cy="${hy}" r="${hr}" style="fill:transparent;stroke:none"/>`).join("");
  const data = Object.entries(v).map(([k, x]) => (x ? ` data-tv${k}="${echappe(x)}"` : "")).join("");
  // Its marks in a group that the full screen scales about the station's place (MARQUES_JS): a mark moved off it comes
  // back towards it as it gets smaller, its tie with it.
  return `<a class="mk${has}${s.amateur ? " am" : ""}" href="#${stationId(s.nom)}" aria-label="${echappe(said)}" data-pt="${six ? `p:9:${RAIN_DRY.slice(1)}` : pointsData(s, rain)}" data-tp="${echappe(place)}" data-td="mesurée ${leAt(s.time)}${echappe(by(s))}"${data} tabindex="-1">` +
    `<g class="mo" style="transform-origin:${x}px ${y}px">${hit}${shapes}</g></a>`;
}

/** A temperature disc's figure: at a named station only, the others are small dots, told by the bubble. */
const tFigure = (s: StationNow, named: boolean) => (s.temperature != null && named ? `${Math.round(s.temperature)}°` : undefined);

/** Where a station's marks of each layer are drawn, when not on its place, and its touch area in each layer: x, y, r. */
interface Placed { t?: [number, number]; p?: [number, number]; v?: [number, number]; hit: Partial<Record<"t" | "p" | "v", [number, number, number]>> }

/**
 * Two dots of one layer a few hundred metres apart (Grand-Coude and Grand-Galet, 18 units on the map) drew the later
 * over most of the earlier. Each pair that overlaps goes apart along the line between them, half each, just enough to
 * touch, and never further from its place than its own radius: a station stays where it is measured, its place under
 * its own dot, so that no line is needed to tie it (a cluster too tight keeps what is left over).
 */
export function nudge(places: [number, number][], r: number[]): [number, number][] {
  const p = places.map(([x, y]): [number, number] => [x, y]);
  for (let round = 0; round < 50; round++) {
    let moved = false;
    for (let i = 0; i < p.length; i++) {
      for (let j = i + 1; j < p.length; j++) {
        const dx = p[j][0] - p[i][0], dy = p[j][1] - p[i][1], d = Math.hypot(dx, dy);
        const over = r[i] + r[j] - d;
        if (over <= 0.01) continue;
        const [ux, uy] = d > 0 ? [dx / d, dy / d] : [1, 0];
        for (const [k, side] of [[i, -1], [j, 1]] as const) {
          const ox = p[k][0] + (side * ux * over) / 2 - places[k][0], oy = p[k][1] + (side * uy * over) / 2 - places[k][1];
          const f = Math.min(1, r[k] / (Math.hypot(ox, oy) || 1));
          const q: [number, number] = [places[k][0] + ox * f, places[k][1] + oy * f];
          if (Math.hypot(q[0] - p[k][0], q[1] - p[k][1]) > 0.01) [p[k], moved] = [q, true];
        }
      }
    }
    if (!moved) break;
  }
  return p.map(([x, y]) => [Math.round(x), Math.round(y)]);
}

/** A mark to keep clear of: a disc (x, y, r), or a wind pill (windMark(), its centre's x and y, null). */
type Mark = [number, number, number | null];

/**
 * How far `x`, `y` is from a mark's white edge (0 inside it; the page's 4 units of stroke, half outside): a pill is the
 * line between its two round ends, 24 around it. `k`: the marks as large as seen (MARQUES_K).
 */
function gap(x: number, y: number, [mx, my, r]: Mark, k = 1): number {
  if (r != null) return Math.max(0, Math.hypot(x - mx, y - my) - r - 2 * k);
  const cx = Math.min(Math.max(x, mx - 22 * k), mx + 26 * k);
  return Math.max(0, Math.hypot(x - cx, y - my) - 26 * k);
}

/**
 * The touch areas of one layer, in the order the marks are drawn: each on its mark, as wide as HIT (half at a dot)
 * where it covers no mark of the layer drawn before it, else up to the nearest of them, never under its own mark's
 * size. A named station, drawn last, took with its 66 units the whole of a neighbour's dot (Palmiste Rouge under
 * Cilaos, Chaudron under Gillot): what is seen is what is touched.
 */
function hits(marks: Mark[], own: number[], wide: number[], k = 1): [number, number, number][] {
  return marks.map(([x, y], i) => {
    const pill = marks[i][2] == null;
    const cx = pill ? x + 2 * k : x;
    const room = marks.slice(0, i).reduce((m, o) => Math.min(m, gap(cx, y, o, k)), wide[i]);
    return [cx, y, Math.max(own[i], room)];
  });
}

/** A rain disc with its figure (dot()): at a named station, or from 1 mm; the others are small dots, told by the bubble. */
const rainSaid = (rain: number, named: boolean) => named || rain >= 1;

/** A rain disc's figure: mm to a tenth. */
const rainFigure = (rain: number) => fr(Math.round(rain * 10) / 10);

/** For each mark moved off its place (apart()): a white line on a night edge, to the mark (under it), and a white dot on its place. */
function ties(list: StationNow[], placed: [number, number][]): string {
  return list.map((s, i) => {
    const [x0, y0] = project(s.lon, s.lat), [x, y] = placed[i];
    const line = (c: string) => `<line class="${c}" x1="${x0}" y1="${y0}" x2="${x}" y2="${y}" style="transform-origin:${x0}px ${y0}px"/>`;
    return Math.hypot(x - x0, y - y0) > 1 ? `${line("o")}${line("i")}<circle cx="${x0}" cy="${y0}" r="9"/>` : "";
  }).join("");
}

/**
 * /meteo's map of the stations. Drawn at the copy's build and kept in it (`carte`, meteo-page.ts buildMeteo): a change of
 * what it draws raises RENDU_REVISION's `meteo` (revisions.ts), or the copies drawn before stay up to 6 hours.
 */
export function stationsMap(every: StationNow[], altPath = ALT_PATH): string {
  // The official networks' stations, shown; the amateur ones only once « Stations amateur » is ticked, laid out again
  // with the others in a group of their own, so that a station hidden never moves one shown (the user, 10/11/2026).
  const list = every.filter((s) => !s.amateur);
  const amateurs = every.filter((s) => s.amateur);
  // The rain of the last hour; of the last 6 minutes where no official station has the hour yet (a copy just after a
  // restart). Decided on the official stations only: the amateur ones always have their hour, and an hourly map whose
  // official gauges all missed one slot of 6 minutes left the rain's tab, and the radar with it, off the map (25/12/2026).
  const hour = list.some((s) => s.pluie_1h != null);
  // In an hourly map, a station without its full hour keeps its last 6 minutes: said so, drawn apart, never compared with an hour.
  const six = (s: StationNow) => hour && s.pluie_1h == null && s.pluie_6min != null;
  const mm = (s: StationNow) => (hour ? s.pluie_1h ?? s.pluie_6min : s.pluie_6min);
  /** The marks of a set of stations, laid out together, in a group of class `cls`. */
  const marks = (list: StationNow[], cls: string): string => {
    const t = list.filter((s) => s.temperature != null);
    const named = (s: StationNow) => NAMED.has(s.id ?? "");
    const w = list.filter((s) => s.vent != null);
    // No wind pill covers another (two beacons a few hundred metres apart): those that would are moved apart, each tied
    // to its place by a line and a dot, under every pill, as the home page's (map.ts, apart()); side by side rather than
    // one above the other, which would take the room of « Saint-Paul » on a phone.
    // Laid out at the size drawn (MARQUES_K), then brought back towards their place by as much (versPlace()).
    const placed = versPlace(apart(w.map((s) => ({ lon: s.lon, lat: s.lat, label: "", name: s.nom })), w.map(() => WIND_W * MARQUES_K), 3), w.map((s) => project(s.lon, s.lat)));
    const windAt = new Map(w.map((s, i) => [s, placed[i]]));
    const windTies = ties(w, placed);
    // No rain disc with its figure covers another (four over each other in the middle of the island under the rain of
    // 31/10 at 10:23, the validated review): moved apart and tied to their place the same way (#607's rounds). The small
    // dots stay on their place.
    const r = list.filter((s) => !six(s) && (mm(s) ?? 0) > 0 && rainSaid(mm(s)!, named(s)));
    // Each at its own size: a disc of 4 characters is wider.
    const across = r.map((s) => 2 * discR(rainFigure(mm(s)!)));
    // The small dots stay on their place, left free (a dot half under a disc reads as a smudge, and is hard to touch).
    // Their radius with the white edge: 17 and 2 (dot()).
    // Two of them too near apart, by no more than their radius (nudge()).
    const small = list.filter((s) => mm(s) != null && !r.includes(s));
    const smallAt = nudge(small.map((s) => project(s.lon, s.lat)), small.map(() => discR() * MARQUES_K));
    // As large as seen (MARQUES_K), the air apart() leaves too: 6 around a dot, 16 between two discs (map.ts GAP).
    const dots = smallAt.map(([x, y]): [number, number, number] => [x, y, 19 * MARQUES_K + 6 * (MARQUES_K - 1)]);
    const big = across.map((a) => a * MARQUES_K + 16 * (MARQUES_K - 1));
    const rainPlaced = apart(r.map((s) => ({ lon: s.lon, lat: s.lat, label: "", name: s.nom, round: true })), big, 1, big, dots);
    // A disc that apart() sent far off, across a crowd of places (Saint-François's to the south of the island under the
    // rain of 26/12/2026), takes the nearest room round its own place instead, free of the other discs, dots and places.
    const places = list.map((s) => project(s.lon, s.lat));
    rainPlaced.forEach((at, i) => {
      const [x0, y0] = project(r[i].lon, r[i].lat), far = 2 * big[i];
      if (Math.hypot(at[0] - x0, at[1] - y0) <= far) return;
      const room = ([x, y]: [number, number]) =>
        rainPlaced.every(([ox, oy], k) => k === i || Math.hypot(x - ox, y - oy) >= (big[i] + big[k]) / 2 + 16) &&
        dots.every(([ox, oy, or]) => Math.hypot(x - ox, y - oy) >= big[i] / 2 + or + 6) &&
        places.every(([ox, oy]) => (ox === x0 && oy === y0) || Math.hypot(x - ox, y - oy) >= big[i] / 2 + 18);
      for (let d = big[i] / 2 + 18; d <= far; d += big[i] / 4) {
        const q = Array.from({ length: 36 }, (_, a): [number, number] => [Math.round(x0 + d * Math.cos((a * Math.PI) / 18)), Math.round(y0 + d * Math.sin((a * Math.PI) / 18))]).find(room);
        if (q) { rainPlaced[i] = q; return; }
      }
    });
    // A small dot that a disc still covers (a corner with no free way for the disc: Gillot's over La Mare's, 19 units
    // apart) steps all the way out of it, their white edges touching, drawn over it and tied to its place as a disc
    // moved: half out, it covered the figure of the disc (« 1,4 » near Saint-Denis, the review of 26/12/2026).
    const lifted = new Set<StationNow>();
    const touch = (k: number) => (across[k] / 2 + discR() + 4) * MARQUES_K;
    const free = (i: number, [x, y]: [number, number]) =>
      rainPlaced.every(([cx, cy], k) => Math.hypot(x - cx, y - cy) >= touch(k) - 0.5) &&
      smallAt.every(([ox, oy], j) => j === i || Math.hypot(x - ox, y - oy) >= 2 * (discR() + 2) * MARQUES_K - 0.5);
    small.forEach((s, i) => {
      if (free(i, smallAt[i]) || rainPlaced.every(([cx, cy], k) => Math.hypot(smallAt[i][0] - cx, smallAt[i][1] - cy) >= touch(k) - 0.5)) return;
      // The nearest place to its own, all round each disc that covers it and a little further out, free of every disc and dot.
      const place = project(s.lon, s.lat);
      const ways: [number, number][] = [];
      for (const [k, [cx, cy]] of rainPlaced.entries()) {
        if (Math.hypot(smallAt[i][0] - cx, smallAt[i][1] - cy) >= touch(k) - 0.5) continue;
        for (let n = 0; n < 6; n++) for (let a = 0; a < 36; a++)
          ways.push([Math.round(cx + Math.cos((a * Math.PI) / 18) * (touch(k) + 8 * n)), Math.round(cy + Math.sin((a * Math.PI) / 18) * (touch(k) + 8 * n))]);
      }
      const far = ([x, y]: [number, number]) => Math.hypot(x - place[0], y - place[1]);
      const to = ways.filter((q) => free(i, q)).reduce<[number, number] | undefined>((m, q) => (!m || far(q) < far(m) ? q : m), undefined);
      if (!to) return;
      smallAt[i] = to;
      lifted.add(s);
    });
    // Back towards their place by the size drawn (versPlace()), as the wind's.
    const rainBack = versPlace(rainPlaced, r.map((s) => project(s.lon, s.lat))), smallBack = versPlace(smallAt, small.map((s) => project(s.lon, s.lat)));
    const rainAt = new Map([...r.map((s, i): [StationNow, [number, number]] => [s, rainBack[i]]), ...small.map((s, i): [StationNow, [number, number]] => [s, smallBack[i]])]);
    const rainTies = ties(r, rainBack) + ties(small.filter((s) => lifted.has(s)), small.flatMap((s, i) => (lifted.has(s) ? [smallBack[i]] : [])));
    // The temperature's discs the same way.
    const tPlaced = versPlace(nudge(t.map((s) => project(s.lon, s.lat)), t.map((s) => discR(tFigure(s, named(s))) * MARQUES_K)), t.map((s) => project(s.lon, s.lat)));
    const tAt = new Map(t.map((s, i) => [s, tPlaced[i]]));
    // The named ones last, over the dots; the dots lifted over a disc after them.
    const order = (s: StationNow) => (lifted.has(s) ? 2 : named(s) ? 1 : 0);
    const drawn = list.filter((s) => s.temperature != null || mm(s) != null || s.vent != null).sort((a, b) => order(a) - order(b));
    // Each layer's touch areas, in that order (hits()).
    const at = new Map(drawn.map((s): [StationNow, Placed] => [s, { t: tAt.get(s), p: rainAt.get(s), v: windAt.get(s), hit: {} }]));
    // Worked out where the marks are seen, each scaled by MARQUES_K about its place (--mk), then drawn back to their size.
    const layer = (l: "t" | "p" | "v", of: StationNow[], mark: (s: StationNow) => Mark, own: (s: StationNow) => number) => {
      const ps = of.map((s) => project(s.lon, s.lat));
      const seen = of.map((s, i): Mark => {
        const [x, y, r] = mark(s), [px, py] = ps[i];
        return [px + (x - px) * MARQUES_K, py + (y - py) * MARQUES_K, r == null ? null : r * MARQUES_K];
      });
      hits(seen, of.map((s) => own(s) * MARQUES_K), of.map((s) => (named(s) ? HIT : HIT / 2) * MARQUES_K), MARQUES_K).forEach(([hx, hy, hr], i) => {
        const [px, py] = ps[i];
        at.get(of[i])!.hit[l] = [Math.round(px + (hx - px) / MARQUES_K), Math.round(py + (hy - py) / MARQUES_K), Math.round(hr / MARQUES_K)];
      });
    };
    const place = (s: StationNow, m?: [number, number]) => m ?? project(s.lon, s.lat);
    const rainR = (s: StationNow) => (mm(s)! > 0 && r.includes(s) ? discR(rainFigure(mm(s)!)) : discR());
    layer("t", drawn.filter((s) => s.temperature != null), (s) => [...place(s, tAt.get(s)), discR(tFigure(s, named(s)))], (s) => discR(tFigure(s, named(s))));
    layer("p", drawn.filter((s) => mm(s) != null), (s) => [...place(s, rainAt.get(s)), rainR(s)], rainR);
    layer("v", drawn.filter((s) => s.vent != null), (s) => [...place(s, windAt.get(s)), null], () => 24);
    return `<g class="sts ${cls}">${windTies ? `<g class="l-v wt" aria-hidden="true">${windTies}</g>` : ""}${rainTies ? `<g class="l-p wt" aria-hidden="true">${rainTies}</g>` : ""}` +
      `${drawn.map((s) => station(s, named(s), mm(s), hour, at.get(s)!, six(s))).join("")}</g>`;
  };
  const t = list.filter((s) => s.temperature != null);
  const nRain = list.filter((s) => mm(s) != null).length;
  const nSix = list.filter(six).length;
  const latest = list.reduce((m, s) => (s.time > m ? s.time : m), "");
  const w = list.filter((s) => s.vent != null);
  const drawn = list.filter((s) => s.temperature != null || mm(s) != null || s.vent != null);
  // The replay's dots, its date, time and what they are (measured or estimated), on the sea at the bottom left, the
  // widest off the coast; shown only while it plays (REJEU_JS). In the corner of the frame with the sea, as far from its
  // edges as they were from the island's, at the marks' size (--mk): at the island's corner, the time now lay on the
  // coast of L'Étang-Salé and Saint-Louis, over their rain.
  const rj = (dy: number) => `x="${Math.round(-MER_X + 24 * MARQUES_K)}" y="${Math.round(H + MER_Y - dy * MARQUES_K)}"`;
  const top = marks(list, "sts-of") + (amateurs.length ? marks(every, "sts-am") : "") +
    `<g class="rj-st"></g><g class="rj-t" aria-hidden="true"><text class="rj-d" ${rj(114)}></text><text class="rj-h" ${rj(50)}></text><text class="rj-s" ${rj(10)}></text></g>`;
  // The veil's data: each station's place on the map, altitude and temperature; the script does the rest.
  // The amateur stations' apart (`-am`): the script adds them only once « Stations amateur » is ticked.
  const tData = (l: StationNow[]) => JSON.stringify(l.filter((s) => s.temperature != null).map((s) => [...project(s.lon, s.lat), s.altitude_m, s.temperature]));
  const voile = tData(t);
  const voileAm = amateurs.length ? ` data-voile-am="${echappe(tData(amateurs))}"` : "";
  // A canvas rather than an image: the site's policy lets no picture be made in the page (img-src 'self').
  // The wind's data: each anemometer's place and where its wind goes, in km/h along the map's x and y (y down).
  // A wind without its direction says nothing of where the air goes: left out (a calm is a measure, and stays).
  const winds = (l: StationNow[]) => l.filter((s) => s.vent != null && (s.direction != null || s.vent === 0));
  const vData = (l: StationNow[]) => JSON.stringify(winds(l).map((s) => {
    const a = ((s.direction ?? 0) * Math.PI) / 180, v = s.vent!;
    return [...project(s.lon, s.lat), Math.round(-Math.sin(a) * v * 10) / 10, Math.round(Math.cos(a) * v * 10) / 10];
  }));
  const wd = winds(w);
  const vent = vData(w);
  const ventAm = winds(amateurs).length ? ` data-vent-am="${echappe(vData(amateurs))}"` : "";
  // The rose zones live (pluieScript): the official rain gauges' last hour, those of the newest time only, so that the
  // map shows one hour; nothing when none of them measured rain enough for the lightest tone.
  const rainEnd = hour ? list.reduce((m, s) => (s.pluie_1h != null && s.time > m ? s.time : m), "") : "";
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const pzPts = rainEnd ? list.filter((s) => s.pluie_1h != null && s.time === rainEnd).map((s) => [...project(s.lon, s.lat).map(r1), s.pluie_1h!, s.altitude_m]) : [];
  // The amateur stations of MétéoR-OI whose hour ends at most 10 minutes from it (their measures come every 10
  // minutes), added by the script once « Stations amateur » is ticked: the zones then show their rain too.
  const pzAm = rainEnd ? amateurs.filter((s) => s.source === meteorOi.SOURCE.id && s.pluie_1h != null && Math.abs(Date.parse(s.time) - Date.parse(rainEnd)) <= meteorOi.HEURE_ECART_MS)
    .map((s) => [...project(s.lon, s.lat).map(r1), s.pluie_1h!, s.altitude_m]) : [];
  const pzWet = [...pzPts, ...pzAm].some((p) => p[2] >= PLUVIO_MM[0]);
  const fo = (l: string, canvas: string) => `<foreignObject class="l-${l}" width="${W}" height="${H}" clip-path="url(#isl-clip)">${canvas}</foreignObject>`;
  const overlay = fo("t", `<canvas class="voile" data-voile="${echappe(voile)}"${voileAm} data-alt="${echappe(altPath)}" width="1" height="1"></canvas>`) +
    // The radar's layer always: it does not depend on the gauges.
    (`<foreignObject class="l-p" x="${-MER_X}" y="${-MER_Y}" width="${W + 2 * MER_X}" height="${H + 2 * MER_Y}">` + (`<div class="vt"><canvas class="voile" data-pluie="${PLUIE_RADAR}${GRILLE}"${pzWet ? ` data-pz="${echappe(JSON.stringify(pzPts))}"${pzAm.length ? ` data-pz-am="${echappe(JSON.stringify(pzAm))}"` : ""}` : ""} data-alt="${echappe(altPath)}" width="1" height="1"></canvas><canvas class="flux" width="1" height="1"></canvas></div>`) + "</foreignObject>") +
    (wd.length ? fo("v", `<div class="vt"><canvas class="voile" data-vent="${echappe(vent)}"${ventAm} data-alt="${echappe(altPath)}" width="1" height="1"></canvas><canvas class="flux" width="1" height="1"></canvas></div>`) : "");
  const n = (k: number, one: string, many: string) => `${k} ${k > 1 ? many : one}`;
  // Once « Stations amateur » is ticked, each legend counts them apart, after the official ones, and dates the latest
  // of all those shown (wording validated on 10/11/2026); a layer that none of them measures keeps its legend.
  const tAm = amateurs.filter((s) => s.temperature != null).length;
  const pAm = amateurs.filter((s) => mm(s) != null).length;
  const wAm = amateurs.filter((s) => s.vent != null).length;
  const latestAll = every.reduce((m, s) => (s.time > m ? s.time : m), "");
  /** A legend's two versions, the box unticked then ticked; one only where the ticked box adds nothing to it. */
  const both = (of: string, am: string | false) => (am ? `<span class="lg-of">${of}</span> <span class="lg-am">${am}</span>` : of);
  const tEstime = (am: string) => ` Entre les stations, les couleurs sont <b>estimées selon l'altitude</b>${am} : ce n'est pas une mesure.`;
  const pFin = (at: string) => `${hour ? "pluie de la dernière heure en mm" : "pluie des 6 dernières minutes seulement, en mm"}, la plus récente ${leAt(at)}${hour ? "" : " : l'heure complète n'est pas encore disponible"}.`;
  const vFin = (at: string, am: string) => `vent moyen mesuré en km/h, le plus récent ${leAt(at)}. La flèche montre où va le vent (un vent d'est vient de l'est).${landBreeze(list) ? " La nuit, l'air descend des pentes vers la mer (brise de terre)." : ""} Entre les stations, le mouvement et les couleurs sont <b>estimés</b> à partir des stations voisines${am} : ce n'est pas une mesure.`;
  const COMPRISES = ", stations amateur comprises";
  const NON_VERIFIEE = "fiabilité non vérifiée";
  // A tab and a legend per measure that at least one station has; the first shown without a choice.
  const layers = [
    t.length && { id: "t", tab: "Température", legend: `<span class="lgs">${thin(deg(STOPS_LO))}<i class="vgrad"></i>${thin(deg(STOPS_HI))}</span>` + both(
      `Température mesurée sous abri à ${t.length} des ${list.length}\u00a0stations, la plus récente ${leAt(latest)}.${tEstime("")}`,
      !!tAm && `Température mesurée sous abri à ${t.length} des ${list.length}\u00a0stations officielles, et par ${n(tAm, "station amateur", "stations amateur")}, ${NON_VERIFIEE}. La plus récente ${leAt(latestAll)}.${tEstime(COMPRISES)}`,
    ) },
    // « Pluie » alone (the user, 01/11/2026): the legend says over how long, and the radar is in the same layer. Always
    // there, the radar with it: without a gauge measured, the legend says so and the radar shows alone (25/12/2026).
    { id: "p", tab: "Pluie", legend: (nRain ? both(
      `${n(nRain, "pluviomètre", "pluviomètres")}, ${pFin(latest)}`,
      !!pAm && `${n(nRain, "pluviomètre officiel", "pluviomètres officiels")} et ${pAm} amateur (${NON_VERIFIEE}), ${pFin(latestAll)}`,
    ) + ` Point blanc : pas de pluie mesurée.` + (nSix ? ` Point gris : ${n(nSix, "pluviomètre", "pluviomètres")} sans l'heure complète, avec la pluie des 6 dernières minutes.` : "") + " "
      : `Pluviomètres sans mesure${latest ? ` ${leAt(latest)}` : ""}. `) +
      // The rose zones' legend, shown once the page's script has drawn them, after the radar's: the radar's scale, above its
      // sentence, never read as the rose's (16/11/2026). With the amateur stations' rain among them once their box is
      // ticked, the legend that says so and their credit.
      `<span data-radar hidden></span>` +
      (pzWet ? ` <span class="pz-now" hidden> ${both(echappe(pluvioLive(rainEnd)), !!pzAm.length && `${echappe(pluvioLive(rainEnd, PLUVIO_LEGENDE_AM))} ${PLUVIO_CREDIT_AM}.`)} <a href="#${PLUVIO_ANCRE}">${echappe(PLUVIO_LIEN)}</a></span>` : "") },
    w.length && { id: "v", tab: "Vent", legend: `<span class="lgs">0<i class="vgrad wgrad"></i>${thin("60 km/h")}</span>` + both(
      `${n(w.length, "anémomètre", "anémomètres")}, ${vFin(latest, "")}`,
      !!wAm && `${n(w.length, "anémomètre officiel", "anémomètres officiels")} et ${wAm} amateur (${NON_VERIFIEE}), ${vFin(latestAll, COMPRISES)}`,
    ) },
  ].filter((l): l is { id: string; tab: string; legend: string } => !!l);
  const tabs = `<div class="tabs aqtabs" role="radiogroup" aria-label="Mesure affichée sur la carte">` +
    layers.map((l, i) => `<input type="radio" name="wxl" id="wxl-${l.id}"${i ? "" : ' class="on" checked'}><label for="wxl-${l.id}">${l.tab}</label>`).join("") + `</div>`;
  // Each legend, and the replay's in its place while it plays.
  const legend = layers.map((l, i) => `<span class="lg lg-${l.id}${i ? "" : " on"}"><span class="lg-now">${l.legend}</span> <span class="rj-lg"></span></span>`).join(" ");
  const replay = layers.length ? replayBar(latest) : "";
  const bubble = `<a class="mtip" data-mtip hidden aria-hidden="true" tabindex="-1" href="#stations"><span class="mt-p"></span><b class="mt-v"></b><span class="mt-d"></span><span class="mt-go">Voir la station →</span></a>`;
  // The replay bar just under the map, before the legend: on a phone, the map, the lengths and the slider fit in one
  // screen (the user, 01/11/2026, as /electricite).
  // The tabs in a bar, which the full screen's button joins (style.ts).
  // The amateur stations' box, unticked (the user, 10/11/2026): its words are the user's; ticked, the legend says what
  // the dotted outline is.
  const box = amateurs.length ? `<label class="amchk"><input type="checkbox" id="wx-am"> Stations amateur</label>` : "";
  // « Valeurs » (the user, 10/11/2026: « une option pour afficher/masquer les valeurs »), ticked: the discs and pills
  // with their figures; unticked, the points of pointsData(). One box for the three layers, kept by the browser (VALEURS_JS);
  // hidden without a script, which draws the points.
  const values = `<label class="amchk" data-js hidden><input type="checkbox" id="wx-val" checked> Valeurs</label>`;
  // « Radar » and « Pluviomètres » (the user, 16/11/2026: « des options radar et pluviomètres, cochées par défaut qu'on
  // peut décocher »; the validated words), on a line of their own under the boxes, on the rain's tab only (CSS, style.ts):
  // each hides its layer and its legend, live and in the replay. Shown by the site's script, which draws both.
  const pluvio = `<div class="wxchk wxpv" data-js hidden><label class="amchk"><input type="checkbox" id="wx-rd" checked> Radar</label><label class="amchk"><input type="checkbox" id="wx-pv" checked> Pluviomètres</label></div>`;
  // The map zooms in its full screen only, its buttons in the bar there (the user, 10/11/2026: « plus de commandes comme
  // le zoom »); its relief finer there when the screen asks for it, its marks at a size of their own (MARQUES_JS).
  const map = islandMap({ under: overlay, top, peaks: true, fond: FOND, label: `Carte de La Réunion (974) : la dernière mesure de ${drawn.length} des ${list.length} stations météo, ${leAt(latest)}` })
    .replace('<svg class="map terrain"', `<svg class="map terrain" data-fd="${FOND}" data-zoom="${ZOOM_METEO}" data-zpe data-fin`)
    // The sea around the island, where the radar sees a shower coming (MER): the map's frame, its sea with it.
    .replace(`viewBox="0 0 ${W} ${H}"`, `viewBox="${CADRE_MER}" data-box="${CADRE_MER}"`)
    .replace(`<rect class="sea" width="${W}" height="${H}"`, `<rect class="sea" x="${-MER_X}" y="${-MER_Y}" width="${W + 2 * MER_X}" height="${H + 2 * MER_Y}"`);
  const amLegend = amateurs.length ? `<span class="amlg">Contour pointillé\u00a0: station amateur.</span>` : "";
  return `<figure class="card mapcard airmap wxmap"><div class="wxbar">${tabs}<div class="wxchk">${values}${box}</div>${pluvio}${zoomButtons(FOND, "ile")}</div>` +
    // Before the map: the class set before its marks are read (set after, the page took 15 % longer to be ready).
    VALEURS_TAG +
    map + ZOOM_SCRIPT + MARQUES_TAG + bubble + `<figcaption class="note">${replay}${legend}${amLegend}<a class="wx-k" href="${CARTE_METEO}">${echappe(TOUTES_LES_COUCHES)}</a></figcaption></figure>`;
}

/** The key of /meteo's map for the zoom's buttons and its fine relief's layer (`rf-w`). */
const FOND = "w";

/**
 * How much closer than the whole island /meteo's map comes in its full screen: the canvases of the rain and the wind
 * are drawn at the whole map's size (ANIM) and grow with it, so not as close as the hikes' maps (MAX_ZOOM).
 */
export const ZOOM_METEO = 4;

/**
 * The marks' size in the full screen: in the page, the map is at most about this wide, in px; in its full screen, wider
 * or zoomed, the stations' discs, pills, figures, touch areas and the replay's dots keep the size they would have on a
 * map this wide (`--mk`, CSS: a station's marks scaled about its place, so that one moved off it comes back towards it
 * with its tie; the replay's dots about their centre), never larger than drawn (at 1920 px they were twice the size,
 * the user, 10/11/2026). The names of places avoid them at that size (NOMS_SCRIPT). The map's frame takes the radar's
 * sea around the island (`data-box`, MER_X): the marks scaled by as much, in the page too, so that the island's smaller
 * place on the screen never makes them smaller than on the island's frame.
 */
export const MARQUES_PX = 560;

export const MARQUES_JS = `(()=>{const f=document.currentScript&&document.currentScript.closest("figure"),svg=f&&f.querySelector("svg.map");if(!svg)return;
const set=()=>{const c=svg.clientWidth,v=svg.viewBox.baseVal,b=+((svg.dataset&&svg.dataset.box)||"").split(" ")[2]||${W},top=b>${W}?${MARQUES_K}:1,k=svg.closest(".pe-on")&&c&&v&&v.width?Math.min(top,${MARQUES_PX}*v.width/(${W}*c)):top;
if(k!==1)svg.style.setProperty("--mk",String(Math.round(k*1000)/1000));else svg.style.removeProperty("--mk")};
if(window.ResizeObserver)new ResizeObserver(set).observe(svg);new MutationObserver(set).observe(svg,{attributes:true,attributeFilter:["viewBox"]});addEventListener("resize",set);set()})();`;

/**
 * « Valeurs » as the reader left it, in this browser only (ticked when the storage says nothing or refuses), and the
 * points of pointsData(), made once, the first time the box is unticked. Left unticked, the marks wait unseen
 * (`vatt`, still laid out) until the page is ready, then the points come: the names' script reads the style of every
 * mark while the page loads, slowly for marks hidden, and the page took 30 % longer to be ready (DCL, CPU ×4, 10/11/2026).
 * Each point in its station's group (`.mo`), on its place, with its touch area (HIT / 2). Unticked, the figure takes the class `sansv`, which hides the discs, pills and
 * their ties (style.ts); ticked again, the points hidden.
 */
export const VALEURS_JS = `(()=>{const b=document.getElementById("wx-val"),f=b&&b.closest("figure");if(!f)return;const N="http://www.w3.org/2000/svg";let made=false;
const el=(n,a)=>{const e=document.createElementNS(N,n);for(const k in a)e.setAttribute(k,a[k]);return e};
const make=()=>{made=true;f.querySelectorAll("a.mk[data-pt]").forEach((a)=>{const g=a.querySelector(".mo"),o=/transform-origin:\\s*([\\d.]+)px ([\\d.]+)px/.exec(g&&g.getAttribute("style")||"");if(!o)return;const x=o[1],y=o[2];
const hit=(l)=>el("circle",{class:"hit pt l-"+l,cx:x,cy:y,r:${HIT / 2},style:"fill:transparent;stroke:none"});
a.getAttribute("data-pt").split("|").forEach((p)=>{const q=p.split(":"),l=q[0];
if(l==="t")g.append(el("circle",{class:"pt l-t",cx:x,cy:y,r:14,fill:"#"+q[1]}));
else if(l==="p")g.append(q[1]==="0"?el("circle",{class:"pt l-p",cx:x,cy:y,r:9,style:"fill:#fff;stroke:${RAIN_DRY};stroke-width:4"}):el("circle",{class:"pt l-p",cx:x,cy:y,r:q[1],fill:"#"+q[2]}));
else if(l==="v"){if(q[1]==="0")g.append(el("circle",{class:"pt l-v",cx:x,cy:y,r:9,fill:"#"+q[4]}));else{const L=+q[1],w=+q[2],h=Math.round(w*1.6+6),d="M0 0V"+(-L)+"M"+(-h)+" "+(h-L)+"l"+h+" "+(-h)+" "+h+" "+h,
v=el("g",{class:"pt l-v wa",transform:"translate("+x+" "+y+") rotate("+q[3]+")"});v.append(el("path",{class:"wa-f",d,style:"stroke-width:"+(w+6)}),el("path",{class:"wa-c",d,style:"stroke:#"+q[4]+";stroke-width:"+w}));g.append(v)}}
else return;g.append(hit(l))})})};
const set=()=>{if(!b.checked&&!made)make();f.classList.toggle("sansv",!b.checked)};
let left=false;try{left=localStorage.getItem("wx-valeurs")==="0"}catch(e){}
if(left){b.checked=false;f.classList.add("vatt");const later=()=>setTimeout(()=>{f.classList.remove("vatt");set()});if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",later);else later()}
b.addEventListener("change",()=>{set();try{localStorage.setItem("wx-valeurs",b.checked?"1":"0")}catch(e){}})})();`;

/**
 * The map's two scripts, declared to the page's policy when the module loads, as ZOOM_SCRIPT is: the map is drawn at the
 * copy's build and kept in it, and the isolate that serves a visit has often never drawn one, so never declared them.
 * Their hashes were then missing from the header, and the browser blocked them (24/12/2026: « Valeurs » did nothing, an
 * unticked choice kept was ignored, and the marks lost their size in the full screen, 3 loads out of 4).
 */
const VALEURS_TAG = script(VALEURS_JS);
const MARQUES_TAG = script(MARQUES_JS + FIN_SCRIPT);

/** Under the stations' map, the way to /carte, its view of the weather now: the same rain and stations, the others to tick. */
export const TOUTES_LES_COUCHES = "La météo avec les rivières, les sentiers et le volcan, sur une seule carte →";
const CARTE_METEO = "/carte#meteo";

/** The replay bar's words: each length, and the button's full name for it. */
export const REVOIR: Record<(typeof DUREES)[number], [string, string]> = {
  "6h": ["6\u00a0h", "Lire les 6\u00a0dernières heures"],
  "24h": ["24\u00a0h", "Lire les 24\u00a0dernières heures"],
  "7j": ["7\u00a0jours", "Lire les 7\u00a0derniers jours"],
};

/**
 * Under the map, the replay bar: a length to choose, a button to play and pause, the slider of the moment shown; more
 * images to ask (the radar every 5 minutes over 24 hours, every quarter of an hour over 7 days), and with them a day to
 * replay. Hidden without a script; the page's own (METEO_SCRIPT) shows it, and asks REJEU_JS and the length's file on the
 * first touch. `fin`: the latest measure, where the bar ends. Its lengths are a radiogroup named by « Revoir : », not a
 * fieldset's legend: WebKit (Safari) puts a legend on a line of its own above the choices, even floated.
 */
function replayBar(fin: string): string {
  const radios = DUREES.map((d) => `<input type="radio" name="rjd" id="rjd-${d}" value="${d}"><label for="rjd-${d}">${REVOIR[d][0]}</label>`).join("");
  return `<div class="rj" data-rejeu="${rejeuScriptPath()}" data-fin="${echappe(fin)}" hidden><div class="tabs" role="radiogroup" aria-labelledby="rjd-n"><span class="tabs-n" id="rjd-n">Revoir :</span>${radios}</div>` +
    `<button type="button" class="rj-b" aria-label="${REVOIR["6h"][1]}">▶ Lire</button>${vitesseBouton("rj-v")}` +
    `<input type="range" min="0" max="1" step="any" value="1" aria-label="Moment affiché sur la carte" hidden>` +
    `<label class="rj-plus"><input type="checkbox"> Plus d'images</label><select class="rj-j" aria-label="Choisir un jour" hidden><option value="">Choisir un jour</option></select><span class="rj-q" hidden></span>` +
    `<span class="rj-ko" hidden>L'historique n'a pas pu être chargé : la carte reste sur la dernière mesure. <button type="button">Réessayer</button></span>` +
    `<span class="sr" aria-live="polite"></span></div>`;
}

/**
 * The temperature of the rows y0 to y1 (at most h) of the grid q.T, w cells wide: the altitude's line (q.k, q.b, a metre
 * every pas of the altitudes' grid a) and, by inverse distance, the stations' rest (q.p: x, y on the grid, °C off the
 * line); the sea left out. The row after the last made, for the next slice. The page's script takes it as its text.
 */
export const veilRows = (q: { k: number; b: number; p: number[][]; T: Float32Array }, a: ArrayLike<number>, w: number, h: number, y0: number, y1: number, pas: number): number => {
  const y2 = Math.min(h, y1);
  for (let y = y0; y < y2; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x, v = a[i * 4];
      if (!v) continue;
      let sw = 0, sr = 0;
      for (const [px, py, r] of q.p) {
        const g = 1 / ((px - x) ** 2 + (py - y) ** 2 + 0.5);
        sw += g;
        sr += g * r;
      }
      q.T[i] = q.k + q.b * (v - 1) * pas + sr / sw;
    }
  return y2;
};
/**
 * The wind of the rows y0 to y1 (at most h) of the fields q.U, q.V, w cells wide, by inverse distance from the
 * anemometers q.p (x, y on the grid, u, v). The row after the last made. The page's script takes it as its text.
 */
export const fieldRows = (q: { p: number[][]; U: Float32Array; V: Float32Array }, w: number, h: number, y0: number, y1: number): number => {
  const y2 = Math.min(h, y1);
  for (let j = y0; j < y2; j++)
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      let sw = 0, su = 0, sv = 0;
      for (const [px, py, u, v] of q.p) {
        const g = 1 / ((px - i) ** 2 + (py - j) ** 2 + 0.5);
        sw += g;
        su += g * u;
        sv += g * v;
      }
      if (sw) {
        q.U[k] = su / sw;
        q.V[k] = sv / sw;
      }
    }
  return y2;
};
/**
 * The rows of a grid made in one slice of the replay's work between its frames: the 112 rows of a grid took 16 to 22 ms
 * on a computer, 4 about 0.7 ms.
 */
const GRID_ROWS = 4;

/**
 * The veil, computed in the browser: the altitude explains most of it, the stations the rest (inverse distance). For
 * the replay (RJ.t): the grid of any set of stations, drawn alone or mixed with another's, at once or a few rows at a time
 * (part: each call goes on until dl, and gives the grid once made).
 */
const VOILE_SCRIPT = `const vo=document.querySelector("[data-voile]");if(vo){const st=JSON.parse(vo.dataset.voile),sa=JSON.parse(vo.dataset.voileAm||"[]"),im=new Image();im.onload=()=>{
const w=im.width,h=im.height,c=vo;c.width=w;c.height=h;const g=c2d(c);g.drawImage(im,0,0);const a=g.getImageData(0,0,w,h).data,S=${inScript(VEIL)};
const col=(t)=>{let i=0;while(i<S.length-2&&t>S[i+1][0])i++;const[[t0,c0],[t1,c1]]=[S[i],S[i+1]],f=Math.min(1,Math.max(0,(t-t0)/(t1-t0)));return c0.map((v,j)=>v+(c1[j]-v)*f)};
// The temperature of each cell from a set of stations [x, y, altitude, °C]: the altitude's line through them, the rest by inverse distance.
const rows=${veilRows},part=(st)=>{const n=st.length;if(!n)return()=>null;let sz=0,st2=0,sz2=0,szt=0;st.forEach(([,,z,t])=>{sz+=z;st2+=t;sz2+=z*z;szt+=z*t});let b=(n*szt-sz*st2)/(n*sz2-sz*sz);if(!(b<-.003&&b>-.01))b=-.0065;const k=(st2-b*sz)/n;
const q={k,b,p:st.map(([x,y,z,t])=>[x*w/${W},y*h/${H},t-(k+b*z)]),T:new Float32Array(w*h)};let y=0;return(dl)=>{while(y<h){y=rows(q,a,w,h,y,y+${GRID_ROWS},${altitudes.pas_m});if(y<h&&performance.now()>dl)return undefined}return q.T}},grid=(st)=>part(st)(Infinity);
const o=g.createImageData(w,h),M=new Float32Array(w*h),paint=(T)=>{for(let i=0;i<w*h;i++){if(!a[i*4])continue;if(!T){o.data[i*4+3]=0;continue}const[R,G,B]=col(T[i]);o.data[i*4]=R;o.data[i*4+1]=G;o.data[i*4+2]=B;o.data[i*4+3]=215}g.putImageData(o,0,0)};
// The amateur stations only once their box is ticked (the user, 10/11/2026), the live colours made again when it changes.
const amb=document.getElementById("wx-am"),live=()=>amb&&amb.checked?st.concat(sa):st,now=grid(live());paint(now);
RJ.t={live:live(),now,grid,part,show:paint,mix:(A,B,f)=>{for(let i=0;i<w*h;i++)M[i]=A[i]+(B[i]-A[i])*f;paint(M)},back:()=>paint(RJ.t.now)};
if(amb&&sa.length)amb.addEventListener("change",()=>{RJ.t.live=live();RJ.t.now=grid(RJ.t.live);if(!RJ.on)paint(RJ.t.now)})};im.src=vo.dataset.alt}`;

/**
 * A frame every 1000 / `fps` ms, 30 a second unless asked (written out: the page's scripts take this function as its
 * text), for a rAF callback at the time `t`, `last` the previous frame's time and `nx` the next's: null when it is too
 * soon, else the time gone by in frames of 1/30 s, how far things move, and the next frame's time. A frame is drawn as
 * soon as its time is within a quarter of a frame (8 ms at 30), so that a screen's 60 Hz, never quite even, gives every
 * other frame of its own (a frame at 32 ms at least drew one in four instead, 15 a second, 31/10/2026), and at 60 a
 * second every frame of a 60 Hz screen and every other of a 120 Hz one; a frame late by more than one starts the count
 * again.
 */
export const pace = (t: number, last: number, nx: number, fps = 30): [number, number] | null => {
  if (t < nx - Math.min(8, 250 / fps)) return null;
  return [last ? Math.min(t - last, 100) / (1000 / 30) : 1, t - nx > 1000 / fps ? t + 1000 / fps : nx + 1000 / fps];
};
/** The step of a script's rAF callback that has `pace`, `t`, `last` and `nx`, at `fps` frames a second if named (30 else): `k`, how far things move. */
const stepAt = (fps = "") => `const p=pace(t,last,nx${fps && "," + fps});if(!p)return;const k=p[0];nx=p[1];last=t;`;
const STEP = stepAt();

/**
 * What the wind and the rain share in the browser: a canvas animated 30 frames a second (STEP), only while its layer
 * is shown, the map on screen and the tab in front; drawn again when the map's width changes (a phone's address bar
 * that hides changes its height alone); one still picture for those who ask for less motion, or when nothing moves
 * (`o.moving()`). `o.ready()` says when its data has come; the function returned, called then, starts it; `o.again()`
 * draws it all again, for the replay's images. Its size is the whole map's on screen, out of any zoom of the full
 * screen (`rect()`, against the map's frame, `data-box`): zoomed, the canvas grows with the map rather than holding up
 * to 16 times the pixels.
 */
const ANIM = `const anim=(o)=>{const inp=document.getElementById(o.id);let run=false,seen=false,raf=0,last=0,nx=0,cw=0;
const pace=${pace},loop=(t)=>{raf=requestAnimationFrame(loop);${STEP}o.frame(k)};
const rect=()=>{const r=o.fl.getBoundingClientRect(),s=o.fl.closest("svg"),b=s&&+(s.dataset.box||"").split(" ")[2]||${W},z=s&&s.viewBox.baseVal.width?s.viewBox.baseVal.width/b:1;return{width:r.width*z,height:r.height*z}};
const go=()=>{const on=inp&&inp.checked&&seen&&!document.hidden&&o.ready();if(on&&!run){run=true;last=nx=0;const r=rect();cw=Math.round(r.width);o.size(r);
if(o.moving&&!o.moving()||o.held&&o.held()||matchMedia("(prefers-reduced-motion: reduce)").matches){o.still();return}raf=requestAnimationFrame(loop)}else if(!on&&run){run=false;cancelAnimationFrame(raf)}};
new IntersectionObserver((e)=>{seen=e[0].isIntersecting;go()}).observe(o.fl.closest("figure"));document.addEventListener("visibilitychange",go);
document.querySelectorAll("[name=wxl]").forEach((i)=>i.addEventListener("change",go));addEventListener("resize",()=>{if(run&&Math.round(rect().width)!==cw){run=false;cancelAnimationFrame(raf);go()}});
o.again=()=>{if(run){run=false;cancelAnimationFrame(raf)}go()};document.addEventListener("theme",()=>{if(inp&&inp.checked)o.again()});return go};`;


/**
 * The wind, in the browser: the anemometers' winds spread on the altitudes' grid by inverse distance, coloured by speed
 * (the veil, drawn once), and particles carried by it, leaving a trail (the second canvas, one pixel a CSS pixel:
 * at the screen's full resolution the fading of the trails cost a slow phone three times as much). A number of
 * particles bound to the map's size; a picture of arrows for those who ask for less motion. For the replay (RJ.v): the
 * field of any set of anemometers, drawn alone or mixed with another's, cell by cell.
 */
const VENT_SCRIPT = `const ve=document.querySelector("[data-vent]");if(ve){const st=JSON.parse(ve.dataset.vent),sa=JSON.parse(ve.dataset.ventAm||"[]"),fl=ve.nextElementSibling,im=new Image();
let w=0,h=0,U,V,M,land=[],ps=[],cw=0,ch=0,g;const S=${inScript(WIND)};
const col=(t)=>{let i=0;while(i<S.length-2&&t>S[i+1][0])i++;const[[t0,c0],[t1,c1]]=[S[i],S[i+1]],f=Math.min(1,Math.max(0,(t-t0)/(t1-t0)));return c0.map((v,j)=>v+(c1[j]-v)*f)};
const at=(x,y)=>{const gx=Math.min(w-1.001,Math.max(0,x*w/${W}-.5)),gy=Math.min(h-1.001,Math.max(0,y*h/${H}-.5)),i=gx|0,j=gy|0,fx=gx-i,fy=gy-j,k=j*w+i;
const m=(A)=>(A[k]*(1-fx)+A[k+1]*fx)*(1-fy)+(A[k+w]*(1-fx)+A[k+w+1]*fx)*fy;return[m(U),m(V)]};
const on_=(x,y)=>M[(Math.min(h-1,y*h/${H}|0))*w+Math.min(w-1,x*w/${W}|0)];
const born=(p)=>{const c=land[(Math.random()*land.length)|0];p.x=(c%w+Math.random())*${W}/w;p.y=((c/w|0)+Math.random())*${H}/h;p.a=(Math.random()*80)|0};
const o={fl,id:"wxl-v",ready:()=>land.length,
size:(r)=>{cw=fl.width=Math.max(1,Math.round(r.width));ch=fl.height=Math.max(1,Math.round(r.height));g=c2d(fl);
const n=Math.min(900,Math.round(r.width*r.height/150));ps=[];for(let i=0;i<n;i++){const p={};born(p);ps.push(p)}},
still:()=>{g.clearRect(0,0,cw,ch);g.strokeStyle="rgba(255,255,255,.9)";g.lineWidth=1.5;g.lineCap="round";const e=22*w/cw;
for(let j=e/2;j<h;j+=e)for(let i=e/2;i<w;i+=e){if(!M[(j|0)*w+(i|0)])continue;const[u,v]=at(i*${W}/w,j*${H}/h),q=Math.hypot(u,v);if(q<.5)continue;
const X=i*cw/w,Y=j*ch/h,dx=u/q*8,dy=v/q*8,a=Math.atan2(dy,dx);g.beginPath();g.moveTo(X-dx,Y-dy);g.lineTo(X+dx,Y+dy);
g.lineTo(X+dx-5*Math.cos(a-.5),Y+dy-5*Math.sin(a-.5));g.moveTo(X+dx,Y+dy);g.lineTo(X+dx-5*Math.cos(a+.5),Y+dy-5*Math.sin(a+.5));g.stroke()}},
frame:(k)=>{const s=cw/${W};g.globalCompositeOperation="destination-in";g.fillStyle="rgba(0,0,0,.94)";g.fillRect(0,0,cw,ch);g.globalCompositeOperation="source-over";
g.strokeStyle="rgba(255,255,255,.9)";g.lineWidth=Math.max(1.2,cw/330);g.beginPath();
for(const p of ps){const[u,v]=at(p.x,p.y),x=p.x+u*.3*k,y=p.y+v*.3*k;if((p.a+=k)>100||x<0||y<0||x>=${W}||y>=${H}||!on_(x,y)){born(p);continue}g.moveTo(p.x*s,p.y*s);g.lineTo(x*s,y*s);p.x=x;p.y=y}g.stroke()}};const go=anim(o);
// The field of a set of anemometers [x, y, u, v]: the live ones, or those of a round hour of the replay.
// At once, or a few rows at a time (part: each call goes on until dl, and gives the field once made).
let A,x;const rows=${fieldRows},part=(sx)=>{const q={p:sx.map(([X,Y,u,v])=>[X*w/${W},Y*h/${H},u,v]),U:new Float32Array(w*h),V:new Float32Array(w*h)};let y=0;
return(dl)=>{while(y<h){y=rows(q,w,h,y,y+${GRID_ROWS});if(y<h&&performance.now()>dl)return undefined}return[q.U,q.V]}},field=(sx)=>part(sx)(Infinity);
// The field drawn: the veil of its speed; the arrows again for those who ask for less motion, the particles following it alone.
const veil=()=>{const e=x.createImageData(w,h);for(const k of land){const[R,G,B]=col(Math.hypot(U[k],V[k]));e.data[k*4]=R;e.data[k*4+1]=G;e.data[k*4+2]=B;e.data[k*4+3]=200}x.putImageData(e,0,0);
if(g&&matchMedia("(prefers-reduced-motion: reduce)").matches)o.still()};
const set=(F)=>{if(F){U.set(F[0]);V.set(F[1])}else{U.fill(0);V.fill(0)}veil()};
im.onload=()=>{w=im.width;h=im.height;const c=ve;c.width=w;c.height=h;x=c2d(c);x.drawImage(im,0,0);A=x.getImageData(0,0,w,h).data;U=new Float32Array(w*h);V=new Float32Array(w*h);M=new Uint8Array(w*h);
for(let k=0;k<w*h;k++)if(A[k*4]){M[k]=1;land.push(k)}
// The amateur anemometers only once their box is ticked (the user, 10/11/2026), the live field made again when it changes.
const amb=document.getElementById("wx-am"),live=()=>amb&&amb.checked?st.concat(sa):st,now=field(live());set(now);
RJ.v={live:live(),now,grid:field,part,show:set,mix:(F,G,f)=>{for(let k=0;k<w*h;k++){U[k]=F[0][k]+(G[0][k]-F[0][k])*f;V[k]=F[1][k]+(G[1][k]-F[1][k])*f}veil()},back:()=>set(RJ.v.now)};
if(amb&&sa.length)amb.addEventListener("change",()=>{RJ.v.live=live();RJ.v.now=field(RJ.v.live);if(!RJ.on)set(RJ.v.now)});go()};im.src=ve.dataset.alt}`;

/**
 * The land cells seen badly on an image (of 8 382) from which the sentence of the hatches is said under the map; the
 * hatches are drawn from the first. Under it, an ordinary day: 0 to 98 cells, median 38.5, over 330 surveys of
 * 29/10-2/11/2026, 100 or more only during the two episodes (the validated choice).
 */
export const HACHURES_DITES = 100;

/** Whether an image's land (`land`, cell by cell) has at least `from` cells seen badly (`mal`, "1" each). */
export const badlyEnough = (land: ArrayLike<number>, mal: string, from: number) => {
  let n = 0;
  for (let k = 0; k < mal.length; k++) if (land[k] && mal[k] === "1" && ++n >= from) return true;
  return false;
};

/** Where the radars saw badly on an image, cell by cell from 0 to 1 (`z`: nowhere). */
type Badly = Float32Array & { z: boolean };
/**
 * The veil between two images into `o`: with a trail, each of its images as much as it has left (the one drawn among
 * them), and the next once its time is the one shown, from half way through the fade (all of it on an image, `same`);
 * without one, the two faded. Null where nothing is seen badly. The rain's script takes it as its text.
 */
export const blend = (a: Badly, z: Badly, same: boolean, f: number, tr: [Badly, number][] | null, o: Float32Array) => {
  const fz = same ? 1 : Math.max(0, 2 * f - 1);
  let any = false;
  if (tr) {
    o.fill(0);
    if (!z.z && fz) {
      for (let k = 0; k < o.length; k++) o[k] = z[k] * fz;
      any = true;
    }
    for (const [b, w] of tr) {
      if (b.z) continue;
      any = true;
      for (let k = 0; k < o.length; k++) if (b[k] * w > o[k]) o[k] = b[k] * w;
    }
  } else {
    any = !a.z || !z.z;
    if (any) for (let k = 0; k < o.length; k++) o[k] = a[k] * (1 - f) + z[k] * f;
  }
  return any ? o : null;
};
/** The legend of a trail: how long, in minutes, the zones seen badly linger before the time shown. */
export const ago = (m: number) =>
  m === 60
    ? "au cours de l'heure précédente"
    : m % 60
      ? "au cours des " + m + "\u00a0minutes précédentes"
      : "au cours des " + m / 60 + "\u00a0heures précédentes";

/**
 * The radar's grid spread smoothly to the map's size (`s`, its red: the class times `step`) drawn in `o` in clear-cut
 * steps, one blue a class (`pal`, [red, green, blue, opacity]), with a line (`edge`) a pixel wide around the rain (from
 * `cut` of the first class), its outer side smoothed by how far each pixel is from there (the user, 31/10/2026,
 * « délimiter plus franchement les zones de pluie »). The page's script takes it as its text.
 */
export const bands = (s: Uint8ClampedArray, o: Uint8ClampedArray, w: number, h: number, pal: number[][], edge: number[], step: number, cut: number) =>
  bandsRows(s, o, w, h, pal, edge, step, cut, 0, h);
/**
 * The rows y0 to y1 (y1 left out) of bands: the replay draws an image's blues a few rows at a time between its frames,
 * never in one long task. The page's script takes it as its text.
 */
export const bandsRows = (s: Uint8ClampedArray, o: Uint8ClampedArray, w: number, h: number, pal: number[][], edge: number[], step: number, cut: number, y0: number, y1: number) => {
  for (let y = y0; y < Math.min(h, y1); y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, v = s[i * 4];
    if (v < (step * cut) / 2) continue;
    const gx = (s[(x < w - 1 ? i + 1 : i) * 4] - s[(x > 0 ? i - 1 : i) * 4]) / 2;
    const gy = (s[(y < h - 1 ? i + w : i) * 4] - s[(y > 0 ? i - w : i) * 4]) / 2;
    // How far inside the rain, in pixels: below 0 outside, the line from 0 to 1, the blue past 2.
    const d = (v - step * cut) / Math.max(Math.hypot(gx, gy), 1e-3) + 0.5;
    if (d <= 0) continue;
    const f = pal[Math.max(1, Math.min(pal.length, Math.round(v / step))) - 1];
    const m = d < 1 ? 0 : Math.min(1, d - 1);
    for (let c = 0; c < 3; c++) o[i * 4 + c] = edge[c] + (f[c] - edge[c]) * m;
    o[i * 4 + 3] = (edge[3] + (f[3] - edge[3]) * m) * Math.min(1, d) * 255;
  }
  return o;
};
/**
 * The red of an image (RGBA, w by h) blurred in place, a box of 2r+1 pixels across and down, twice: the radar's cells
 * spread 4 times, then blurred, have round edges once cut (bands), never the corners of the cells. The page's script
 * takes it as its text.
 */
export const soften = (a: Uint8ClampedArray, w: number, h: number, r: number) => {
  const t = new Float32Array(w * h);
  for (let pass = 0; pass < 4; pass++) softenRows(a, t, w, h, r, pass, 0, Infinity);
  return a;
};
/**
 * The lines j0 to j1 (j1 left out) of one of soften's 4 passes (`pass`: rows on even passes, columns on odd ones), `t`
 * the pass's sums (w × h); the pass's last line writes them back into `a`. The replay spreads an image a few lines at a
 * time between its frames, never in one long task. The page's script takes it as its text.
 */
export const softenRows = (a: Uint8ClampedArray, t: Float32Array, w: number, h: number, r: number, pass: number, j0: number, j1: number) => {
  const across = pass % 2 === 0, n = across ? w : h, m = across ? h : w;
  for (let j = j0; j < Math.min(m, j1); j++) {
    // The line's first cell and the step between two (no inner function: the page's copy of it would not run).
    const o = across ? j * w : j, st = across ? 1 : w;
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += a[(o + Math.max(0, Math.min(n - 1, i)) * st) * 4];
    for (let i = 0; i < n; i++) {
      t[o + i * st] = sum / (2 * r + 1);
      sum += a[(o + Math.min(n - 1, i + r + 1) * st) * 4] - a[(o + Math.max(0, i - r) * st) * 4];
    }
  }
  if (j1 >= m) for (let k = 0; k < w * h; k++) a[k * 4] = t[k];
  return j1 >= m;
};
/**
 * Where the rain went between two images of the radar, for the replay to move it rather than fade it (the user,
 * 01/11/2026: « une vraie transition entre les images », then « toujours un effet de fondu »). The functions below are
 * the page's script's as their text (no inner function: the page's copy of it would not run). `downOf`: grid `v`
 * (w × h) averaged over k × k cells, with its size.
 */
export const downOf = (v: Float32Array, w: number, h: number, k: number): [Float32Array, number, number] => {
  const W = Math.ceil(w / k), H = Math.ceil(h / k), o = new Float32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[((y / k) | 0) * W + ((x / k) | 0)] += v[y * w + x] / (k * k);
  return [o, W, H];
};
/** The sum of differences of a window of grid a (W × H, centre cx, cy, half-size K) with grid z moved by (u, v), stopped past stop. */
export const sadOf = (a: Float32Array, z: Float32Array, W: number, H: number, cx: number, cy: number, K: number, u: number, v: number, stop: number) => {
  let s = 0;
  for (let y = cy - K; y <= cy + K && s <= stop; y++) {
    if (y < 0 || y >= H) continue;
    for (let x = cx - K; x <= cx + K; x++) {
      if (x < 0 || x >= W) continue;
      const X = x + u, Y = y + v;
      s += Math.abs(a[y * W + x] - (X < 0 || Y < 0 || X >= W || Y >= H ? 0 : z[Y * W + X]));
    }
  }
  return s;
};
/**
 * Each of BW × BH blocks of grid a (W × H) found in z within R cells of its way given (U, V, in cells, changed in place),
 * held to that way the more the block is wet. At the first size (`first`): a dry block is left to be filled from its
 * neighbours (0 in what it returns), and rain that keeps its place nearly as well as it moves stays (held by the relief).
 */
export const matchOf = (a: Float32Array, z: Float32Array, W: number, H: number, BW: number, BH: number, K: number, R: number, U: Float32Array, V: Float32Array, first: boolean) => {
  const S = new Uint8Array(BW * BH);
  for (let by = 0; by < BH; by++) for (let bx = 0; bx < BW; bx++) {
    const cx = Math.round(((bx + 0.5) * W) / BW - 0.5), cy = Math.round(((by + 0.5) * H) / BH - 0.5), i = by * BW + bx;
    let wet = 0;
    for (let y = cy - K; y <= cy + K; y++) for (let x = cx - K; x <= cx + K; x++) if (x >= 0 && y >= 0 && x < W && y < H && (a[y * W + x] > 0.2 || z[y * W + x] > 0.2)) wet++;
    S[i] = first ? 0 : 1;
    if (wet < 4) continue;
    S[i] = 1;
    const u0 = Math.round(U[i]), v0 = Math.round(V[i]);
    let best = sadOf(a, z, W, H, cx, cy, K, u0, v0, Infinity), bu = u0, bv = v0, bp = 0;
    for (let v = v0 - R; v <= v0 + R; v++) for (let u = u0 - R; u <= u0 + R; u++) {
      const p = 0.08 * wet * ((u - u0) ** 2 + (v - v0) ** 2), s = sadOf(a, z, W, H, cx, cy, K, u, v, best - p) + p;
      if (s < best) { best = s; bu = u; bv = v; bp = p; }
    }
    if (first && sadOf(a, z, W, H, cx, cy, K, 0, 0, Infinity) <= 1.15 * (best - bp)) bu = bv = 0;
    U[i] = bu; V[i] = bv;
  }
  return S;
};
/** A field of BW × BH blocks (U, V) smoothed in place: each block the mean of the 3 × 3 around it, `passes` times. */
export const blurOf = (U: Float32Array, V: Float32Array, BW: number, BH: number, passes: number) => {
  for (let pass = 0; pass < passes; pass++) {
    const U2 = U.slice(), V2 = V.slice();
    for (let i = 0; i < U.length; i++) {
      let su = 0, sv = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = (i % BW) + dx, y = ((i / BW) | 0) + dy;
        if (x < 0 || y < 0 || x >= BW || y >= BH) continue;
        su += U2[y * BW + x]; sv += V2[y * BW + x]; c++;
      }
      U[i] = su / c; V[i] = sv / c;
    }
  }
};
/** A field of BW × BH blocks read at BW2 × BH2 blocks (bilinear), times k (the next size's cells). */
export const upOf = (U: Float32Array, BW: number, BH: number, BW2: number, BH2: number, k: number) => {
  const o = new Float32Array(BW2 * BH2);
  for (let y = 0; y < BH2; y++) for (let x = 0; x < BW2; x++) {
    const fx = Math.max(0, Math.min(BW - 1, ((x + 0.5) * BW) / BW2 - 0.5)), fy = Math.max(0, Math.min(BH - 1, ((y + 0.5) * BH) / BH2 - 0.5));
    const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(BW - 1, x0 + 1), y1 = Math.min(BH - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
    o[y * BW2 + x] = k * ((U[y0 * BW + x0] * (1 - ax) + U[y0 * BW + x1] * ax) * (1 - ay) + (U[y1 * BW + x0] * (1 - ax) + U[y1 * BW + x1] * ax) * ay);
  }
  return o;
};
/**
 * Where the rain of grid a went in grid z (both w × h, classes), `dt` minutes apart: the whole image's way first, then
 * 16 × 14 blocks at a quarter of the grid's size held to it (the dry ones filled from their neighbours), smoothed, then
 * refined at half and at the full size, a cell around the coarser way. The field in cells (U, V), at about two cells a
 * block (w, h), and as an image for the page's WebGL (t: red and green 128 + 4 × the way, quarter cells).
 */
export const flowOf = (a: Float32Array, z: Float32Array, w: number, h: number, dt: number) => {
  const s: FlowState = { a, z, w, h, dt, k: 0 };
  while (!flowStage(s));
  return s.r!;
};
/** What flowOf has found so far between two grids (flowStage), and what it gives once done (r). */
export type FlowState = {
  a: Float32Array; z: Float32Array; w: number; h: number; dt: number; k: number;
  R?: number; U?: Float32Array; V?: Float32Array; BW?: number; BH?: number; a2?: Float32Array; z2?: Float32Array; W2?: number; H2?: number;
  r?: { U: Float32Array; V: Float32Array; w: number; h: number; t: Uint8Array };
};
/**
 * One step of flowOf (s.k, 0 to 3, then 4 once done): the whole image's way and the blocks at a quarter of the grid's size, then the half
 * size, the full size and the image for the WebGL; true once done (s.r). The replay finds the way between two images a
 * step at a time between its frames, never in one long task. The page's script takes it as its text.
 */
export const flowStage = (s: FlowState): boolean => {
  const { a, z, w, h } = s;
  if (s.k === 0) {
    const [a4, W4, H4] = downOf(a, w, h, 4), [z4] = downOf(z, w, h, 4);
    const R = Math.max(2, Math.min(6, Math.ceil((s.dt / 15) * 3))), all = Math.max(W4, H4);
    // The whole image's way: what the blocks are held to, unless staying is nearly as good, or the rain more than
    // doubles or halves (it forms or ends more than it moves). Scattered showers 15 minutes apart once matched 6 cells
    // to the east and then 12 to the south, where the images 5 minutes apart moved them west: the whole rain slid.
    let gu = 0, gv = 0, gb = sadOf(a4, z4, W4, H4, W4 >> 1, H4 >> 1, all, 0, 0, Infinity), ma = 0, mz = 0;
    const g0 = gb;
    for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) {
      const d = sadOf(a4, z4, W4, H4, W4 >> 1, H4 >> 1, all, u, v, gb);
      if (d < gb) { gb = d; gu = u; gv = v; }
    }
    for (let k = 0; k < a4.length; k++) { ma += a4[k]; mz += z4[k]; }
    if (gb > 0.8 * g0 || ma > 2 * mz || mz > 2 * ma) gu = gv = 0;
    const BW = 16, BH = 14, U = new Float32Array(BW * BH).fill(gu), V = new Float32Array(BW * BH).fill(gv);
    const S = matchOf(a4, z4, W4, H4, BW, BH, 3, R, U, V, true);
    for (let pass = 0; pass < 6; pass++) {
      const S2 = S.slice();
      for (let i = 0; i < S.length; i++) {
        if (S[i]) continue;
        let su = 0, sv = 0, c = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = (i % BW) + dx, y = ((i / BW) | 0) + dy;
          if (x < 0 || y < 0 || x >= BW || y >= BH || !S[y * BW + x]) continue;
          su += U[y * BW + x]; sv += V[y * BW + x]; c++;
        }
        if (c) { U[i] = su / c; V[i] = sv / c; S2[i] = 1; }
      }
      S.set(S2);
    }
    blurOf(U, V, BW, BH, 3);
    Object.assign(s, { R, U, V, BW, BH, k: 1 });
    return false;
  }
  if (s.k === 1 || s.k === 2) {
    if (s.k === 1) { const [a2, W2, H2] = downOf(a, w, h, 2), [z2] = downOf(z, w, h, 2); Object.assign(s, { a2, z2, W2, H2 }); }
    const [ga, gz, GW, GH] = s.k === 1 ? [s.a2!, s.z2!, s.W2!, s.H2!] : [a, z, w, h];
    const BW2 = Math.ceil(GW / 2), BH2 = Math.ceil(GH / 2), U = upOf(s.U!, s.BW!, s.BH!, BW2, BH2, 2), V = upOf(s.V!, s.BW!, s.BH!, BW2, BH2, 2);
    matchOf(ga, gz, GW, GH, BW2, BH2, 2, 1, U, V, false);
    blurOf(U, V, BW2, BH2, 2);
    Object.assign(s, { U, V, BW: BW2, BH: BH2, k: s.k + 1 });
    return false;
  }
  const U = s.U!, V = s.V!, n = s.BW! * s.BH!, t = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    t[i * 4] = Math.max(0, Math.min(255, Math.round(128 + U[i] * 4)));
    t[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(128 + V[i] * 4)));
    t[i * 4 + 3] = 255;
  }
  s.r = { U, V, w: s.BW!, h: s.BH!, t };
  s.k = 4;
  return true;
};
/**
 * The order in which the rain's script makes n images ready ahead of the play, from the next one shown: each image read
 * (g) and its smooth field (s), then the way between it and the one before (p). The page's script takes it as its text.
 */
export const prepPlan = (n: number): [string, number][] => {
  const o: [string, number][] = [];
  for (let i = 0; i < n; i++) {
    o.push(["g", i], ["s", i]);
    if (i) o.push(["p", i]);
  }
  return o;
};
/**
 * The wind at (x, y) on the map, from the anemometers `ws` ([x, y, u, v], km/h, y down) less than `r` away, by inverse
 * distance; null with none so near: a drop there falls straight, no wind made up. The page's script takes it as its text.
 */
export const windAt = (x: number, y: number, ws: number[][], r: number): [number, number] | null => {
  let sw = 0, su = 0, sv = 0;
  for (const [X, Y, u, v] of ws) {
    const d2 = (X - x) ** 2 + (Y - y) ** 2;
    if (d2 > r * r) continue;
    const q = 1 / (d2 + 1);
    sw += q;
    su += q * u;
    sv += q * v;
  }
  return sw ? [su / sw, sv / sw] : null;
};
/**
 * The rain between the rain gauges, on the land's cells (`L`, w by h) by inverse distance from `pts` ([x, y, mm/h] in
 * cells), as the radar's classes (`cl`, their lower bounds): one digit a cell. Each gauge counts within `r` cells only,
 * less and less up to there: a dry gauge keeps its surroundings dry, and a cell far from every gauge is left without
 * rain, never given the island's (the user, 01/11/2026: rain at Saint-Pierre, whose gauge measured none, from the
 * gauges of the north and the east). The replay's script takes it as its text.
 */
export const gaugeField = (pts: number[][], L: ArrayLike<number>, w: number, h: number, cl: number[], r: number): string => {
  let out = "";
  for (let k = 0; k < w * h; k++) {
    if (!L[k] || !pts.length) {
      out += "0";
      continue;
    }
    const x = k % w, y = (k / w) | 0;
    let sw = 0, sv = 0;
    for (const [px, py, v] of pts) {
      const d2 = (px - x) ** 2 + (py - y) ** 2;
      if (d2 >= r * r) continue;
      const q = 1 / (d2 + 0.5) - 1 / (r * r);
      sw += q;
      sv += q * v;
    }
    let c = 0;
    while (sw && c < cl.length && sv / sw >= cl[c]) c++;
    out += c;
  }
  return out;
};
/**
 * The rain around the rain gauges, the replay's rose zones over 6 and 24 hours (15/11/2026; the user: « une
 * zone autour des pluviomètres, sans montrer tous les points »): on the land's cells (`L`, w by h, altitude levels of
 * `m` metres from 1, 0 the sea), each gauge of `pts` ([x, y, mm in its hour, altitude in m], in cells) counts within
 * `r` cells and only where the land is within `a` metres of its own altitude: the coast's rain does not climb the
 * volcano. A cell's rain is their mean, weighted more the nearer ((1 − d²/r²)² / (d² + 1): a gauge's own cell keeps
 * its measure) and the closer in altitude; a dry gauge counts too, pulling its surroundings to none. Two numbers a cell: 1 where it rains at least the first of `cl` (mm),
 * else 0, then its rain in mm. The zone stops at `r`: it never fades with distance (the user, 16/11/2026: « plus
 * marquée … plus proche du style des zones radar »). The replay's script takes it as its text.
 */
export const pluvioZone = (pts: number[][], L: ArrayLike<number>, w: number, h: number, r: number, a: number, m: number, cl: number[]): Float32Array => {
  const out = new Float32Array(w * h * 2);
  for (let k = 0; k < w * h; k++) {
    if (!L[k]) continue;
    const x = k % w, y = (k / w) | 0, z = (L[k] - 1) * m;
    let sw = 0, sv = 0;
    for (const [px, py, v, pa] of pts) {
      const d2 = (px - x) ** 2 + (py - y) ** 2;
      if (d2 >= r * r) continue;
      const near = 1 - d2 / (r * r), q = (near * near) / (d2 + 1) * (Number.isFinite(pa) ? Math.max(0, 1 - Math.abs(z - pa) / a) : 1);
      if (!q) continue;
      sw += q;
      sv += q * v;
    }
    if (!sw) continue;
    const v = sv / sw;
    out[2 * k] = v >= cl[0] ? 1 : 0;
    out[2 * k + 1] = v;
  }
  return out;
};
/**
 * pluvioZone's cells drawn at `W` by `H` pixels (RGBA) as the radar's rain is (bands): its zone rounded (each cell the
 * share of zone in the 3 by 3 around it, spread smoothly, cut at half), one opaque tone a class of `cl` (`pal`, [red,
 * green, blue]) with clear-cut steps, and a line (`edge`) a pixel wide around, its outer side smoothed. The replay's
 * script takes it as its text.
 */
export const pluvioBands = (z: ArrayLike<number>, w: number, h: number, W: number, H: number, cl: number[], pal: number[][], edge: number[]): Uint8ClampedArray => {
  const P = new Float32Array(w * h), V = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sp = 0, sv = 0;
    for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) {
      const i = x + c, j = y + b;
      if (i < 0 || j < 0 || i >= w || j >= h) continue;
      const p = z[2 * (j * w + i)];
      sp += p;
      sv += p * z[2 * (j * w + i) + 1];
    }
    P[y * w + x] = sp / 9;
    V[y * w + x] = sp ? sv / sp : 0;
  }
  const S = new Float32Array(W * H), M = new Float32Array(W * H), o = new Uint8ClampedArray(W * H * 4);
  for (let Y = 0; Y < H; Y++) {
    const gy = Math.min(h - 1, Math.max(0, ((Y + 0.5) * h) / H - 0.5)), y0 = Math.min(h - 2, gy | 0), fy = gy - y0;
    for (let X = 0; X < W; X++) {
      const gx = Math.min(w - 1, Math.max(0, ((X + 0.5) * w) / W - 0.5)), x0 = Math.min(w - 2, gx | 0), fx = gx - x0;
      let sp = 0, sv = 0;
      for (const [i, q] of [[y0 * w + x0, (1 - fx) * (1 - fy)], [y0 * w + x0 + 1, fx * (1 - fy)], [(y0 + 1) * w + x0, (1 - fx) * fy], [(y0 + 1) * w + x0 + 1, fx * fy]]) {
        sp += q * P[i];
        sv += q * P[i] * V[i];
      }
      S[Y * W + X] = sp;
      M[Y * W + X] = sp ? sv / sp : 0;
    }
  }
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    const i = Y * W + X, s = S[i];
    if (s < 0.25) continue;
    const gx = (S[X < W - 1 ? i + 1 : i] - S[X > 0 ? i - 1 : i]) / 2, gy = (S[Y < H - 1 ? i + W : i] - S[Y > 0 ? i - W : i]) / 2;
    // How far inside the zone, in pixels: below 0 outside, the line from 0 to 1, the tone past 2.
    const d = (s - 0.5) / Math.max(Math.hypot(gx, gy), 1e-3) + 0.5;
    if (d <= 0) continue;
    let c = 0;
    while (c < cl.length && M[i] >= cl[c]) c++;
    const f = pal[Math.max(1, c) - 1], m = d < 1 ? 0 : Math.min(1, d - 1);
    for (let k = 0; k < 3; k++) o[i * 4 + k] = edge[k] + (f[k] - edge[k]) * m;
    o[i * 4 + 3] = Math.min(1, d) * 255;
  }
  return o;
};
/**
 * The rose zones' reach and altitude, in km and m: a gauge every 6.6 km on average (57 over the island), a shower a
 * few km wide, so 5 km ties neighbours without spreading one gauge's rain over the island; 500 m of altitude.
 */
export const PLUVIO_KM = 5;
export const PLUVIO_ALT_M = 500;
/**
 * Their four tones by the hour's rain from these mm, rose, a colour the radar's scale (RAIN_SCALE) never takes: the
 * gauges give the rain of an hour measured at a point, the radar a rain rate over 5 minutes, and both are shown at once
 * (« radar et pluviomètres »), so each keeps its own colours. Opaque: darker as it rains harder in the light theme, lighter in the dark one; the line
 * around them a dark rose, a light one in the dark theme, never the radar's.
 */
export const PLUVIO_MM = [0.2, 2, 8, 20];
/** Their legend in the replay, before the radar's, and the word under the time while they are shown (wording validated on 16/11/2026). */
export const PLUVIO_LEGENDE = "En rose\u00a0: la pluie de l'heure autour des pluviomètres de Météo-France qui en ont mesuré, jusqu'à 5\u00a0km, avec un ton par force de pluie, comme pour le radar. Elle n'est mesurée qu'au pluviomètre\u00a0: autour, c'est une estimation.";
export const PLUVIO_MOT = "radar et pluviomètres";
/**
 * The same once « Stations amateur » is ticked and their rain is among the zones (wording validated on 16/11/2026), then the
 * association's credit with its link, as it asked (providers/meteor-oi.ts).
 */
export const PLUVIO_LEGENDE_AM = "En rose\u00a0: la pluie de l'heure autour des pluviomètres de Météo-France et des stations amateur qui en ont mesuré, jusqu'à 5\u00a0km, avec un ton par force de pluie, comme pour le radar. Elle n'est mesurée qu'au pluviomètre ou à la station\u00a0: autour, c'est une estimation.";
export const PLUVIO_CREDIT_AM = `Données\u00a0: <a href="${meteorOi.SITE}" rel="noopener">MétéoR-OI</a>, licence <a href="${meteorOi.CC_BY_NC}" rel="noopener">CC BY-NC 4.0</a>`;
export const PLUVIO_TONES = { light: ["#fec0e0", "#f691c9", "#e461ae", "#c6338f"].map(rgbOf), dark: ["#733057", "#9a3772", "#c03f8e", "#e250a8"].map(rgbOf) };
export const PLUVIO_EDGE = { light: [92, 14, 66], dark: [255, 222, 242] };
/** The rose zones' numbers for the page's scripts, live and in the replay. */
const PLUVIO_JS = JSON.stringify({ r: PLUVIO_KM / KM, a: PLUVIO_ALT_M, m: altitudes.pas_m, cl: PLUVIO_MM, c: PLUVIO_TONES, e: PLUVIO_EDGE });
/** Where their legend leads, the question of /meteo's FAQ that says how they are worked out (the user, 16/11/2026), and its words. */
export const PLUVIO_ANCRE = "h-zones-roses";
export const PLUVIO_LIEN = "Comment c'est calculé →";
/** Two times of La Réunion as a span of hours, by the site's rule for hours: « 14 h–15 h », « 14:18–15:18 ». */
const hoursOf = (a: number, z: number) => {
  const [x, y] = [a, z].map((ms) => new Date(ms + 4 * 3_600_000)), p2 = (n: number) => String(n).padStart(2, "0");
  return x.getUTCMinutes() || y.getUTCMinutes()
    ? `${p2(x.getUTCHours())}:${p2(x.getUTCMinutes())}–${p2(y.getUTCHours())}:${p2(y.getUTCMinutes())}`
    : `${x.getUTCHours()}\u00a0h–${y.getUTCHours()}\u00a0h`;
};
/**
 * The live map's rose legend: the rain gauges' last hour, the one that ends at `fin`, said with its hours (the user,
 * 16/11/2026: the hour of that rain stated, « pluie de 0 h–1 h »).
 */
export const pluvioLive = (fin: string, legende = PLUVIO_LEGENDE) =>
  legende.replace("de l'heure", `de ${hoursOf(Date.parse(fin) - 3_600_000, Date.parse(fin))}`);
/** How far a rain gauge's rain is spread in the replay, in the map's units: 10 km. */
const GAUGE_REACH = Math.round((10 / KM) * 10) / 10;
/** How near an anemometer must be for its wind to lean the drops, in the map's units: 15 km. */
const WIND_REACH = Math.round((15 / KM) * 10) / 10;
/**
 * The drops, to tune (31/10/2026). By the radar's class, 1 to 8: how many a cell asks for 100 × 100 px of
 * the map (×1.4 a class), how long, how wide, in CSS pixels. They go `slow` px a second, up to `fast` with a wind of
 * `strong` km/h, never faster where it rains harder; each lives `life` s, faded in and out over `fade` s; `max` at most
 * on the map. M1 leans `lean` degrees a km/h of east-west wind, `tilt` at most; M2 and M3 go the wind's way, to one of
 * `ways` directions; under `calm` km/h, or with no anemometer near, straight down the screen. M3: a splash where `share`
 * of them end. A phone whose drops take over `budget` ms a frame (the median of 30) gets half of them, then none move.
 */
const DROPS = {
  density: [3, 4, 6, 8, 12, 16, 23, 32],
  length: [5, 5.5, 6, 6.7, 7.3, 8.1, 8.9, 9.7],
  width: [1, 1, 1, 1.25, 1.25, 1.5, 1.5, 1.75],
  slow: 30,
  fast: 60,
  strong: 50,
  life: [0.6, 1.2],
  fade: 0.15,
  max: 600,
  lean: 0.75,
  tilt: 30,
  ways: 16,
  calm: 2,
  splash: { share: 0.1, life: 0.33, radius: 4, alpha: 0.5 },
  budget: 30,
};

/**
 * The most two radar images may be apart for the rain to move from one to the other (flowOf); further apart, faded.
 * Played fast, the replay keeps one image in 4 of the 5 minutes, 20 minutes apart: the showers born and gone between
 * them make the way found turn back from one pair to the next, 7 times in 34 on the 24 hours of 06/11/2026, by 4 to
 * 13 km (none in 139 one image after the other), so the rain went one way then back (the user, 07/11/2026: « des
 * déplacements latéraux de la pluie aussi parfois à haute vitesse, c'est très bizarre »).
 */
const WAY_MS = 15 * 6e4;
/**
 * How much of the next image shows at `f` of the way between two images faded rather than moved: none for the first
 * third, all of it for the last, faded in the third between. Faded the whole way, the rain of both stayed on the map
 * side by side, the stronger one going over from one to the other: over 7 days, its images an hour apart (all faded,
 * 723 pairs in 723) or 30 minutes at ×2, the rain looked as if it slid sideways (the user, 07/11/2026: « l'impression
 * de décalage latéral toujours »). Half way still half of each, when the legend and the time go over (shownAt, mix).
 * The page's script takes it as its text.
 */
export const fadeOf = (f: number) => Math.min(1, Math.max(0, 3 * f - 1));
/**
 * The way of the rain of grid `a` (w × h) along a field found by flowOf (U, V at bw × bh blocks, in cells): each block's
 * way weighted by the rain of `a` over it; [0, 0] where it is dry. The page's script takes it as its text.
 */
export const meanWay = (U: Float32Array, V: Float32Array, bw: number, bh: number, a: Float32Array, w: number, h: number): [number, number] => {
  let su = 0, sv = 0, s = 0;
  for (let y = 0; y < h; y++) {
    const by = Math.min(bh - 1, Math.floor((y * bh) / h));
    for (let x = 0; x < w; x++) {
      const q = a[y * w + x];
      if (!q) continue;
      const i = by * bw + Math.min(bw - 1, Math.floor((x * bw) / w));
      su += U[i] * q;
      sv += V[i] * q;
      s += q;
    }
  }
  return s ? [su / s, sv / s] : [0, 0];
};
/**
 * Whether way `q` turns back from way `p`, both a cell or more, more than 120° apart: the rain moved one way between two
 * images then back between the next two. Then the first two are faded, not moved (the user, 07/11/2026, over 7 days:
 * « l'impression de décalage latéral toujours »; on the 7 days of 09/11/2026, an image every quarter of an hour, 17
 * pairs in 231). The page's script takes it as its text.
 */
export const turnsBack = (p: number[], q: number[]) => {
  const a = Math.hypot(p[0], p[1]), b = Math.hypot(q[0], q[1]);
  return a >= 1 && b >= 1 && (p[0] * q[0] + p[1] * q[1]) / (a * b) < -0.5;
};

/**
 * What the radar misses, said under the rain's legend, live and in the replay, its 7 days too (15/11/2026;
 * the validated words): the gauges measured over 01–13/11 against the radar's images of those days, the median of
 * 154 rainy days at a gauge (radar + 1) / (gauge + 1). A new measure changes the dates and the share together.
 */
export const RADAR_SOUS = "Le radar sous-estime la pluie, surtout dans l'Est, le Sud-Est et les hauts\u00a0: du 01 au 13/11, il a vu en médiane 17\u00a0% de la pluie mesurée par les pluviomètres de Météo-France. Là où il ne montre rien, il peut pleuvoir fort\u00a0: les pluviomètres font foi.";

/**
 * The rain the radar sees, in the browser, asked for when the layer is first shown (web/pluie-radar.ts): its cells
 * washed in blue by class, drawn one pixel a cell then spread smoothly to the screen's size (the radar's cells made
 * steps on every edge), and where the radars see badly a light veil, with soft edges too, and fine hatches; and drops
 * falling in the wet cells, more and faster where it rains harder (the second canvas, cleared each frame), never so
 * many that they hide the blue: in a downpour, 26 drops a cell for 1 in the lightest made white stripes over it
 * (31/10/2026). Each drop comes and goes faded, and falls to its end: an image that changes moves none, those born
 * after it are born in its rain. The legend says the image's time, that the radar sees no rain, or that its image is
 * too old to say anything about now. For the replay (RJ.p): an image of the history, or two moved one into the other
 * (flowOf), the drops born in each by its share of the passage; where the radars saw badly lingers a while, fading (the user,
 * 31/10/2026: a zone that moves rather than patches that jump). The replay's legend is written once for the file
 * played, the same for every image.
 */
const pluieScript = (motion: Motion, rd: boolean) => `const pr=document.querySelector("[data-pluie]");if(pr){const fl=pr.nextElementSibling,say=document.querySelector("[data-radar]"),inp=document.getElementById("wxl-p");
let d=null,live=null,L=null,LW=0,LH=0,Lp=null,P=null,ds=[],cw=0,ch=0,g,asked=false,mx=null;const TI=${inScript([RAIN_SCALE, RAIN_SCALE])},MG=${MARGE},MX=${MER_X},MY=${MER_Y},KA=${inScript(RAIN_RGBA)},INK=${inScript(INK_RGB)},DN=${inScript(DROPS.density)},DL=${inScript(DROPS.length)},DW=${inScript(DROPS.width)},SC=${inScript([`${fr(CLASSES[0])}\u202fmm/h`, `plus de ${CLASSES[CLASSES.length - 1]}\u202fmm/h`])},SM=${inScript([`${fr(CLASSES[0])}\u202fmm`, `plus de ${CLASSES[CLASSES.length - 1]}\u202fmm en 3\u00a0h`])},Wt=[0,...DN];
// The theme the map is drawn in; during a replay without drops (rd), none move.
const dark=()=>${SOMBRE_JS},hush=()=>!${rd}&&!!RJ.on;

const BW="Hachures",BAD=" "+BW+"\u00a0: zones que le radar voit mal, où la pluie peut être manquée.",enough=${badlyEnough},calm=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
const when=(t)=>{const x=loc(t),n=loc(new Date().toISOString());return x.toISOString().slice(0,10)===n.toISOString().slice(0,10)?"de "+hm(t):"du "+p2(x.getUTCDate())+"/"+p2(x.getUTCMonth()+1)+" à "+hm(t)};
const radars=(l,part)=>{const of=(n)=>(n==="Colorado"?"du ":"de ")+n;return(l.length>1?"Radars ":"Radar ")+l.slice(0,-1).map(of).join(", ")+(l.length>1?" et ":"")+of(l[l.length-1])+" en défaut"+(part?" pendant une partie du rejeu":"")+", selon Météo-France : de la pluie peut manquer sur la carte."};
// A grid's rainy cells, the island's and the sea's around it (the map shows both: a shower is seen coming), each weighed
// by its class, and whether the radars see badly somewhere on the island; counted once.
const DI=new Map(),dist=(j)=>{let r=DI.get(j);if(r)return r;const cells=[],acc=[],bad=enough(L,j.mal_vu,${HACHURES_DITES})?BAD:"";for(let k=0;k<j.w*j.h;k++){const c=+j.pluie[k];if(c>0){cells.push(k);acc.push((acc[acc.length-1]||0)+Wt[c])}}
r={j,cells,acc,bad,n:acc[acc.length-1]||0};DI.set(j,r);if(DI.size>8)DI.delete(DI.keys().next().value);return r};
// The wind the drops follow (windAt): the anemometers of now, or of the replay's hour (RJ.p.wind); each drop takes it
// where it is born, its way and its pace (DROPS), its size by its class.
const WV=document.querySelector("[data-vent]"),WL=WV?JSON.parse(WV.dataset.vent):[];let WS=WL,WT=WV?"live":null,SP=[];const wat=${windAt};
const aim=(p,c)=>{const w=wat(p.x*${W + 2 * MER_X}/cw-${MER_X},p.y*${H + 2 * MER_Y}/ch-${MER_Y},WS,${WIND_REACH}),q=w?Math.hypot(w[0],w[1]):0;p.w=DW[c-1];p.l=DL[c-1];
p.v=(${DROPS.slow}+${DROPS.fast - DROPS.slow}*Math.min(q,${DROPS.strong})/${DROPS.strong})/30;${motion === "M1"
    ? `const t=w?Math.min(${DROPS.tilt},Math.abs(w[0])*${DROPS.lean})*Math.PI/180:0;p.dx=w?Math.sign(w[0])*Math.sin(t):0;p.dy=Math.cos(t)`
    : `if(q>=${DROPS.calm}){const s=Math.PI*2/${DROPS.ways},a=Math.round(Math.atan2(w[1],w[0])/s)*s;p.dx=Math.cos(a);p.dy=Math.sin(a)}else{p.dx=0;p.dy=1}`}};
// Where a drop is born (P): in the image drawn, or in one of the two faded, as much as it shows.
const pick=(s)=>{const r=Math.random()*s.n;let a=0,b=s.acc.length-1;while(a<b){const m=(a+b)>>1;if(s.acc[m]<r)a=m+1;else b=m}return s.cells[a]};
const born=(p)=>{const[A,Z,f]=P,s=Z&&Z.n&&(!A.n||Math.random()<f)?Z:A;if(!s.n)return false;const k=pick(s),c=+s.j.pluie[k];p.x=(k%s.j.w+Math.random())*cw/s.j.w;p.y=((k/s.j.w|0)+Math.random())*ch/s.j.h;aim(p,c);p.a=0;p.m=(${DROPS.life[0]}+Math.random()*${DROPS.life[1] - DROPS.life[0]})*30;return true};
// So many drops a 100 × 100 px of each class's cells (DN), on a cell's share of the map, 600 at most; half of them on a
// phone too slow, none moving if still too slow (QF, FT).
let QF=1,FT=[];const want=()=>{if(!P)return 0;const[A,Z,f]=P,n=Z?A.n*(1-f)+Z.n*f:A.n;return n?Math.max(1,Math.min(${DROPS.max},Math.round(n*cw*ch/(A.j.w*A.j.h)/1e4*QF))):0};
const moving=()=>!hush()&&QF>0&&!!P&&(P[0].n>0||!!P[1]&&P[1].n>0);
// Each drop faded in and out over its first and last 0.15 s (in thirds), from where it goes back along its way, in the
// theme's colour; one stroke a width and a third.
const drops=()=>{if(hush())return;const c=INK[dark()?1:0].join(","),e=${DROPS.fade * 30},B=new Map();g.lineCap="round";for(const p of ds){const q=Math.min(3,Math.max(1,Math.ceil(3*Math.min(p.a+.01,p.m-p.a)/e))),key=q+" "+p.w;let b=B.get(key);if(!b)B.set(key,b=[q,p.w,[]]);b[2].push(p)}
for(const[q,w,l]of B.values()){g.lineWidth=w;g.strokeStyle="rgba("+c+","+(q*.9/3).toFixed(2)+")";g.beginPath();for(const p of l){g.moveTo(p.x,p.y);g.lineTo(p.x-p.dx*p.l,p.y-p.dy*p.l)}g.stroke()}${motion === "M3"
    ? `
g.lineWidth=1;for(let q=0;q<3;q++){g.strokeStyle="rgba("+c+","+(${DROPS.splash.alpha}*(1-q/3)).toFixed(2)+")";g.beginPath();for(const s of SP){if(Math.min(2,s.a*3/${DROPS.splash.life * 30}|0)!==q)continue;const r=1+s.a*${(DROPS.splash.radius - 1) / (DROPS.splash.life * 30)};g.moveTo(s.x+r,s.y);g.arc(s.x,s.y,r,0,7)}g.stroke()}`
    : ""}};
const smooth=(x)=>{x.imageSmoothingEnabled=true;x.imageSmoothingQuality="high"};
// Spreading the rain's grid: bilinear, the cheapest smooth one (« high » cost the replay half its frames on a slow phone).
const lin=(x)=>{x.imageSmoothingEnabled=true;x.imageSmoothingQuality="low"};
// Where the radars see badly, on the radar's grid with one cell of margin: each cell's share of bad cells around it, a
// veil from 0 to 1 past half; counted once an image (z: nowhere).
const bad=(j)=>{let a=j.bd;if(a)return a;const w=j.w,h=j.h,W2=w+2,v=(i,k)=>i>=0&&k>=0&&i<w&&k<h&&j.mal_vu[k*w+i]==="1"?1:0;a=new Float32Array(W2*(h+2));a.z=!j.mal_vu.includes("1");
if(!a.z)for(let k=-1;k<=h;k++)for(let i=-1;i<=w;i++){let s=0;for(let q=-1;q<2;q++)for(let b=-1;b<2;b++)s+=v(i+q,k+b);a[(k+1)*W2+i+1]=Math.max(0,Math.min(1,(s/9-.3)/.4))}
j.bd=a;return a};
// The veil and its hatches in the map's two tones at the map's size, drawn once; shown through a veil of the radar's
// grid spread smoothly, its edges soft.
let VC=null,WC=null,M=null,MI=null;
const veil=()=>{if(VC&&VC.width===cw&&VC.height===ch)return VC;VC=document.createElement("canvas");VC.width=cw;VC.height=ch;const c=VC.getContext("2d");c.fillStyle="rgba(255,255,255,.3)";c.fillRect(0,0,cw,ch);
const t=document.createElement("canvas");t.width=t.height=12;const tg=t.getContext("2d");for(const[s,lw,o]of[["rgba(11,31,54,.62)",1.4,0],["rgba(255,255,255,.6)",1,6]]){tg.lineWidth=lw;tg.strokeStyle=s;tg.beginPath();for(const k of[-12,0,12]){tg.moveTo(k+o-1,13);tg.lineTo(k+o+13,-1)}tg.stroke()}
c.fillStyle=c.createPattern(t,"repeat");c.fillRect(0,0,cw,ch);return VC};
const badly=(x,a,w,h)=>{const W2=w+2,H2=h+2;if(!M)M=document.createElement("canvas");if(!MI||M.width!==W2||M.height!==H2){M.width=W2;M.height=H2;MI=M.getContext("2d").createImageData(W2,H2);MI.data.fill(255)}const mg=M.getContext("2d"),e=MI;for(let i=0;i<a.length;i++)e.data[i*4+3]=a[i]*255;mg.putImageData(e,0,0);
if(!WC||WC.width!==cw||WC.height!==ch){WC=document.createElement("canvas");WC.width=cw;WC.height=ch}const c=WC.getContext("2d");c.globalCompositeOperation="copy";c.drawImage(veil(),0,0);
c.globalCompositeOperation="destination-in";smooth(c);c.drawImage(M,-cw/w,-ch/h,W2*cw/w,H2*ch/h);c.globalCompositeOperation="source-over";x.drawImage(WC,0,0)};
// The veil between two images (blend), in one array kept.
let O=null;const blend=${blend},veils=(A,Z,f,tr)=>{const za=bad(Z);if(!O||O.length!==za.length)O=new Float32Array(za.length);
return blend(bad(A),za,A===Z,f,tr&&tr.map(([j,w])=>[bad(j),w]),O)};
const bands=${bands},soften=${soften};const bandsRows=${bandsRows},softenRows=${softenRows};
// The replay's work between its frames (AQ), a slice at a time, about 7 ms (never a long task), when the browser is idle,
// else as soon as it can (Safari has no requestIdleCallback); each step says when it is done.
let AQ=[],AT=0,HP=null,NK="";const idle=(f)=>self.requestIdleCallback?requestIdleCallback(f,{timeout:120}):setTimeout(f,0);
const work=()=>{AT=0;const dl=performance.now()+7;while(AQ.length&&performance.now()<dl){const f=AQ[0];if(f(dl)){const i=AQ.indexOf(f);if(i>=0)AQ.splice(i,1)}}if(AQ.length)AT=idle(work)},kick=()=>{if(!AT&&AQ.length)AT=idle(work)};
// A grid's classes spread smoothly (soft, kept with the grid: also what the replay moves), a few lines at a time until
// dl (softStep), kept as its red alone (sf); then to the map's size, drawn in clear-cut blues (bands).
const softStep=(j,dl)=>{if(j.sf)return true;let q=j.sq;if(!q){const t=document.createElement("canvas");t.width=j.w*4;t.height=j.h*4;const tg=c2d(t),e=tg.createImageData(j.w,j.h);
for(let k=0;k<j.w*j.h;k++){e.data[k*4]=(+j.pluie[k]||0)*28;e.data[k*4+3]=255}tg.putImageData(e,0,0);lin(tg);tg.drawImage(t,0,0,j.w,j.h,0,0,t.width,t.height);j.sq=q={t,tg,b:null,s:null,p:0,r:0};return false}
const W=q.t.width,H=q.t.height;if(!q.b){q.b=q.tg.getImageData(0,0,W,H);q.s=new Float32Array(W*H);return false}
while(q.p<4){const m=q.p%2?W:H,r=Math.min(m,q.r+16);softenRows(q.b.data,q.s,W,H,${RAIN_SOFT},q.p,q.r,r);q.r=r;if(r>=m){q.p++;q.r=0}if(q.p<4&&performance.now()>dl)return false}
const f=new Uint8Array(W*H);for(let k=0;k<W*H;k++)f[k]=q.b.data[k*4];j.sf=f;j.sq=null;return true};
const soft=(j)=>{while(!softStep(j,Infinity));return j.sf};
// Each image washed once on a canvas of its own (cvStep, a few rows at a time), the 6 last; the layer's, the image drawn,
// or the two moved one into the other, or faded where they cannot be (added, each by its share: no dip half way).
// The rain gauges' estimate (pg) hatched over its blues: never read as the radar's.
const C=new Map(),cvOk=(j)=>{const c=C.get(j);return!!c&&c.width===cw&&c.height===ch&&c.dk===dark()};
const cvStep=(j,dl)=>{if(cvOk(j))return true;if(!softStep(j,dl))return false;const dk=dark();let q=j.cq;
if(!q||q.w!==cw||q.h!==ch||q.dk!==dk){const W=j.w*4,H=j.h*4,t=document.createElement("canvas");t.width=W;t.height=H;const e=new ImageData(W,H);for(let k=0;k<W*H;k++){e.data[k*4]=j.sf[k];e.data[k*4+3]=255}c2d(t).putImageData(e,0,0);
const u=document.createElement("canvas");u.width=cw;u.height=ch;const ug=c2d(u);lin(ug);ug.drawImage(t,0,0,cw,ch);j.cq=q={w:cw,h:ch,dk,ug,s:null,o:null,y:0};return false}
if(!q.s){q.s=q.ug.getImageData(0,0,cw,ch).data;q.o=new ImageData(cw,ch);return false}
while(q.y<ch){const y=Math.min(ch,q.y+24);bandsRows(q.s,q.o.data,cw,ch,KA[dk?1:0],[...INK[dk?1:0],1],28,${RAIN_CUT},q.y,y);q.y=y;if(q.y<ch&&performance.now()>dl)return false}
const c=document.createElement("canvas");c.width=cw;c.height=ch;c.dk=dk;const x=c.getContext("2d");x.putImageData(q.o,0,0);
if(j.pg){x.globalCompositeOperation="source-atop";x.strokeStyle="rgba("+INK[dk?1:0].join(",")+",.45)";x.lineWidth=1;x.beginPath();for(let k=-ch;k<cw;k+=6){x.moveTo(k,ch);x.lineTo(k+ch,0)}x.stroke();x.globalCompositeOperation="source-over"}
C.delete(j);C.set(j,c);if(C.size>6)C.delete(C.keys().next().value);j.cq=null;return true};
const cv=(j)=>{while(!cvStep(j,Infinity));return C.get(j)};
// Between two images of the radar, the rain moved rather than faded (flowOf): the two images' smooth fields (before their
// blues) pushed along the way found and mixed as amounts of rain, then cut in blues as one image (WebGL), as bands does:
// no image seen through the other, rain that forms or ends grows or shrinks. The sea cut by the map's outline as before.
// The way found a step at a time (flowStep), kept for as many pairs as images are kept (KP).
const downOf=${downOf},sadOf=${sadOf},matchOf=${matchOf},blurOf=${blurOf},upOf=${upOf},flowStage=${flowStage};
const FL=new Map(),FQ=new Map(),gv=(j)=>{if(!j.v){const v=new Float32Array(j.w*j.h);for(let k=0;k<v.length;k++)v[k]=+j.pluie[k]||0;j.v=v}return j.v};
const fk=(A,Z)=>A.fin+" "+Z.fin,flowStep=(A,Z,dl)=>{const key=fk(A,Z);if(FL.has(key))return true;let s=FQ.get(key);if(!s){if(FQ.size>4)FQ.clear();s={a:gv(A),z:gv(Z),w:A.w,h:A.h,dt:(Date.parse(Z.fin)-Date.parse(A.fin))/6e4,k:0};FQ.set(key,s)}
while(!flowStage(s))if(performance.now()>dl)return false;FQ.delete(key);FL.set(key,s.r);if(FL.size>KP(A))FL.delete(FL.keys().next().value);return true};
const flow=(A,Z)=>{const key=fk(A,Z);flowStep(A,Z,Infinity);const r=FL.get(key);FL.delete(key);FL.set(key,r);return r};
// The images kept from one play to the next: as many as about 40 MB hold (26 bytes a cell: the grid read, its veil and
// its smooth field), never fewer than 16.
const KP=(j)=>Math.max(16,Math.floor(4e7/(26*j.w*j.h)));
let GC=null,GL=null,GQ=null,GX=0;const GU=[null,null,null];
const glInit=()=>{if(GL!==null)return GL;GC=document.createElement("canvas");const gl=GC.getContext("webgl",{premultipliedAlpha:true,antialias:false});if(!gl)return GL=false;
// A context lost (the GPU reset): its textures gone with it, a new one at the next frame, the fade after the third.
GC.addEventListener("webglcontextlost",(e)=>{e.preventDefault();TX.clear();GU[2]=null;GL=++GX>2?false:null});
const sh=(t,src)=>{const o=gl.createShader(t);gl.shaderSource(o,src);gl.compileShader(o);return o},p=gl.createProgram();
gl.attachShader(p,sh(gl.VERTEX_SHADER,"attribute vec2 q;varying vec2 u;void main(){u=vec2(q.x*.5+.5,.5-q.y*.5);gl_Position=vec4(q,0.,1.);}"));
// The amount of rain at q, the two fields pushed and mixed; then the blues and the line of bands, as the page draws them.
gl.attachShader(p,sh(gl.FRAGMENT_SHADER,"precision highp float;varying vec2 u;uniform sampler2D A,Z,F;uniform float f,cut;uniform vec2 n,px;uniform vec3 P[8];uniform vec3 E;"+
"float r(vec2 q){vec2 m=(texture2D(F,q).xy*255.-128.)/4./n;return(texture2D(A,q-f*m).r*(1.-f)+texture2D(Z,q+(1.-f)*m).r*f)*255.;}"+
"void main(){float v=r(u);gl_FragColor=vec4(0.);if(v<14.*cut)return;float gx=(r(u+vec2(px.x,0.))-r(u-vec2(px.x,0.)))/2.,gy=(r(u+vec2(0.,px.y))-r(u-vec2(0.,px.y)))/2.;"+
"float d=(v-28.*cut)/max(length(vec2(gx,gy)),1e-3)+.5;if(d<=0.)return;int c=int(clamp(floor(v/28.+.5),1.,8.))-1;vec3 b=P[0];for(int i=1;i<8;i++)if(i==c)b=P[i];"+
"float m=d<1.?0.:min(1.,d-1.),a=min(1.,d);gl_FragColor=vec4((E+(b-E)*m)*a,a);}"));
gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))return GL=false;gl.useProgram(p);
gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);const l=gl.getAttribLocation(p,"q");gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,2,gl.FLOAT,false,0,0);
for(let i=0;i<3;i++){gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());for(const[k,v]of[[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,v)}
gl.uniform1i(gl.getUniformLocation(p,"A"),0);gl.uniform1i(gl.getUniformLocation(p,"Z"),1);gl.uniform1i(gl.getUniformLocation(p,"F"),2);gl.uniform1f(gl.getUniformLocation(p,"cut"),${RAIN_CUT});
GQ={f:gl.getUniformLocation(p,"f"),n:gl.getUniformLocation(p,"n"),px:gl.getUniformLocation(p,"px"),P:gl.getUniformLocation(p,"P[0]"),E:gl.getUniformLocation(p,"E")};return GL=gl};
// Each image's smooth field a texture of its own (tex), the 16 last used kept; the way between two (F) on the third.
const TX=new Map(),tex=(j)=>{const gl=GL;let t=TX.get(j);if(t){TX.delete(j);TX.set(j,t);return t}t=gl.createTexture();gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,t);
for(const[k,v]of[[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,v);
gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);gl.texImage2D(gl.TEXTURE_2D,0,gl.LUMINANCE,j.w*4,j.h*4,0,gl.LUMINANCE,gl.UNSIGNED_BYTE,soft(j));TX.set(j,t);
if(TX.size>16){const[k,v]=TX.entries().next().value;gl.deleteTexture(v);TX.delete(k)}return t};
const warp=(A,Z,F,f)=>{const gl=GL;if(GC.width!==cw||GC.height!==ch){GC.width=cw;GC.height=ch;gl.viewport(0,0,cw,ch)}
for(const[i,j]of[[0,A],[1,Z]]){const t=tex(j);gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,t)}
if(GU[2]!==F){gl.activeTexture(gl.TEXTURE2);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,F.w,F.h,0,gl.RGBA,gl.UNSIGNED_BYTE,F.t);GU[2]=F}
const k=dark()?1:0;gl.uniform3fv(GQ.P,KA[k].flatMap((c)=>c.slice(0,3).map((x)=>x/255)));gl.uniform3fv(GQ.E,INK[k].map((x)=>x/255));
gl.uniform1f(GQ.f,f);gl.uniform2f(GQ.n,A.w,A.h);gl.uniform2f(GQ.px,1/cw,1/ch);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.TRIANGLE_STRIP,0,4)};
// Moved where the browser draws with WebGL, neither image is the rain gauges' estimate, and they are WAY_MS apart at
// most (wy); faded otherwise.
const wy=(A,Z)=>A!==Z&&!A.pg&&!Z.pg&&Date.parse(Z.fin)-Date.parse(A.fin)<=${WAY_MS}&&glInit();
// And the way of the next pair (Z to the next image shown, N) does not turn back (turnsBack): decided once a pair, as
// soon as both ways are found (decide; undefined until then), kept (WB). No next image (null: the file's last, or a
// page's script from before), faded.
const meanWay=${meanWay},turnsBack=${turnsBack},fadeOf=${fadeOf},WB=new Map();
const decide=(A,Z,N)=>{if(!N||!wy(A,Z))return false;const key=fk(A,Z)+" "+N.fin;let b=WB.get(key);if(b!==undefined)return b;const r=FL.get(fk(A,Z)),nx=wy(Z,N),q=nx&&FL.get(fk(Z,N));if(!r||nx&&!q)return undefined;
b=!q||!turnsBack(meanWay(r.U,r.V,r.w,r.h,gv(A),A.w,A.h),meanWay(q.U,q.V,q.w,q.h,gv(Z),Z.w,Z.h));WB.set(key,b);if(WB.size>KP(A))WB.delete(WB.keys().next().value);return b};
// Paused, or not made ready in time: the ways found now.
const way=(A,Z,N)=>{let b=decide(A,Z,N);if(b===undefined){flowStep(A,Z,Infinity);if(wy(Z,N))flowStep(Z,N,Infinity);b=decide(A,Z,N)}return b};
const paint=()=>{const x=c2d(pr);x.clearRect(0,0,cw,ch);if(!mx){if(d){x.drawImage(cv(d),0,0);const a=bad(d);if(!a.z)badly(x,a,d.w,d.h)}return}
const F=way(mx[0],mx[1],mx[4])&&flow(mx[0],mx[1]);
if(F){warp(mx[0],mx[1],F,mx[2]);x.drawImage(GC,0,0)}else{const e=fadeOf(mx[2]);
x.globalCompositeOperation="lighter";x.globalAlpha=1-e;x.drawImage(cv(mx[0]),0,0);x.globalAlpha=e;x.drawImage(cv(mx[1]),0,0);x.globalAlpha=1;x.globalCompositeOperation="source-over"}
const a=veils(...mx);if(a)badly(x,a,mx[1].w,mx[1].h)};
const o={fl,id:"wxl-p",ready:()=>!!d,moving,
size:(r)=>{cw=fl.width=pr.width=Math.max(1,Math.round(r.width));ch=fl.height=pr.height=Math.max(1,Math.round(r.height));g=c2d(fl);paint();rose();
ds=[];const n=want();for(let i=0;i<n;i++){const p={};if(!born(p))break;p.a=Math.random()*p.m;ds.push(p)}},
still:()=>{g.clearRect(0,0,cw,ch);drops()},held:()=>QF===0||stop,
// A drop at its end is born again, unless there are more than the rain wants; a tenth of those it lacks come each frame.
frame:(k)=>{const t0=performance.now();g.clearRect(0,0,cw,ch);if(hush())return;const n=want();${motion === "M3" ? `SP=SP.filter((s)=>(s.a+=k)<=${DROPS.splash.life * 30});` : ""}for(let i=ds.length-1;i>=0;i--){const p=ds[i];p.x+=p.dx*p.v*k;p.y+=p.dy*p.v*k;
if((p.a+=k)>p.m){${motion === "M3" ? `if(Math.random()<${DROPS.splash.share})SP.push({x:p.x,y:p.y,a:0});` : ""}if(ds.length>n||!born(p))ds.splice(i,1)}}
for(let a=Math.min(n-ds.length,Math.ceil(n/10));a>0;a--){const p={};if(!born(p))break;ds.push(p)}drops();
FT.push(performance.now()-t0);if(FT.length===30){FT.sort((a,b)=>a-b);if(FT[15]>${DROPS.budget}){QF=QF===1?.5:0;if(!QF)o.again()}FT=[]}}};const go=anim(o);
// A button that stops the drops and starts them again (WCAG 2.2.2), after the layer's legend; stopped, they stay drawn.
let stop=false;const gb=document.createElement("button"),gl=()=>{gb.textContent=stop?"▶ Animer les gouttes":"❚❚ Arrêter les gouttes";gb.setAttribute("aria-pressed",String(stop))};
gb.type="button";gb.className="gp";gl();gb.addEventListener("click",()=>{stop=!stop;gl();o.again()});const lp=pr.closest("figure").querySelector(".lg-p");if(lp)lp.append(gb);
// The hatched square ties the sentence to the hatches on the map, however small they are; it never leaves its word.
// The radar's scale on its own line above its sentence (.lgr), never read as part of it: its first and last classes,
// its blues (TI), the theme's.
const scale=(mm)=>{const s=document.createElement("span"),i=document.createElement("i");s.className="lgs lgr";i.className="vgrad";i.style.background="linear-gradient(90deg,"+TI[dark()?1:0].map((c,n,a)=>c+" "+n*100/a.length+"% "+(n+1)*100/a.length+"%").join(",")+")";const c=mm?SM:SC;s.append(c[0],i,c[1]);return s};
const show=(el,t,bad,down,mm)=>{el.textContent=t;if(t.startsWith("En couleur"))el.prepend(scale(mm));if(bad){const i=document.createElement("i"),w=document.createElement("span");i.className="hsw";w.className="hsn";w.append(i,"\u00a0"+BW);el.append(" ",w,bad.slice(BW.length+1))}if(down)el.append(down);el.append(" "+${inScript(RADAR_SOUS)});el.hidden=false};
const land=()=>Lp||(Lp=new Promise((ok,ko)=>{const im=new Image();im.onload=()=>{const c=document.createElement("canvas");c.width=im.width;c.height=im.height;const x=c.getContext("2d");x.drawImage(im,0,0);
const a=x.getImageData(0,0,im.width,im.height).data;LW=im.width+2*MG;LH=im.height+2*MG;L=new Uint8Array(LW*LH);for(let y=0;y<im.height;y++)for(let i=0;i<im.width;i++)L[(y+MG)*LW+i+MG]=a[(y*im.width+i)*4];ok(L)};im.onerror=ko;im.src=pr.dataset.alt}));
// The rose zones live (the user, 16/11/2026): the rain gauges' last hour (data-pz, stationsMap), worked out once on the
// land's grid and drawn as in the replay (pluvioZone, pluvioBands) on a canvas under the radar's, 640 pixels across at
// most, again for a new size or theme; its legend shown with them. Hidden while a replay plays (CSS, style.ts). The
// amateur stations' (data-pz-am) with them while « Stations amateur » is ticked, each way worked out once.
const PLD=pr.dataset.pz?JSON.parse(pr.dataset.pz):[],PLA=pr.dataset.pzAm?JSON.parse(pr.dataset.pzAm):[],PLB=document.getElementById("wx-am"),PLZ=${PLUVIO_JS},plZone=${pluvioZone},plBands=${pluvioBands},PLN=document.querySelector(".pz-now"),PLG={};let PLC=null,PLK="";
const rose=()=>{if(!PLD.length||!L||!cw)return;const am=PLA.length&&PLB&&PLB.checked?1:0,th=dark()?1:0,rs=Math.min(1,640/cw),W2=Math.round(cw*rs),H2=Math.round(ch*rs),key=am+"|"+th+"|"+W2+"|"+H2;if(key===PLK)return;PLK=key;
if(!(am in PLG)){const sc=(LW-2*MG)/${W};let z=plZone(PLD.concat(am?PLA:[]).map(([x,y,v,a])=>[x*sc+MG,y*sc+MG,v,a]),L,LW,LH,PLZ.r*sc,PLZ.a,PLZ.m,PLZ.cl),any=false;for(let k=0;k<LW*LH&&!any;k++)any=z[2*k]>0;PLG[am]=any?z:null}
const z=PLG[am];if(PLN)PLN.hidden=!z;if(PLC)PLC.style.display=z?"":"none";if(!z)return;
if(!PLC){PLC=document.createElement("canvas");PLC.className="pvz pvl";pr.before(PLC)}PLC.width=W2;PLC.height=H2;
PLC.getContext("2d",{willReadFrequently:true}).putImageData(new ImageData(plBands(z,LW,LH,W2,H2,PLZ.cl,th?PLZ.c.dark:PLZ.c.light,th?PLZ.e.dark:PLZ.e.light),W2,H2),0,0)};
if(PLA.length&&PLB)PLB.addEventListener("change",rose);
// A grid made the one drawn, alone.
const use=(j)=>{d=j;P=[dist(j),null,0];return dist(j).bad};
// The drops stay where they fall when the image changes; the animation starts when rain comes, and for those who ask
// for less motion, the still picture is drawn again with the image.
const turn=(was,nw)=>{if(cw)paint();if(!was&&moving()||nw&&calm())o.again()};
// The blues get darker with the rain in light, lighter in dark: the legend says which.
const fo=()=>"du bleu pour la pluie faible au rouge pour la plus forte.";
const hx=(t)=>{const x=loc(t),m=x.getUTCMinutes();return x.getUTCHours()+"\u00a0h"+(m?"\u00a0"+p2(m):"")};
// The drops' sentence, after the legend: what they show, and the wind they follow (WT: "live", the round
// hour of the replay's, or none); the replay's (all), the same for every hour.
const gd=(all)=>(all?!${rd}:hush())?"":"Les gouttes sont un effet visuel\u00a0: plus la pluie est forte, plus elles sont nombreuses et grosses"+(all?", et elles ${motion === "M1" ? "penchent" : "vont"} dans le sens du vent estimé d'après les anémomètres de Météo-France les plus proches, mesuré chaque heure. Loin de tout anémomètre, ou quand le vent de l'heure n'est pas connu, elles tombent droit.":WT==null?". Le vent de cette heure n'est pas connu\u00a0: elles tombent droit.":
", et elles ${motion === "M1" ? "penchent" : "vont"} dans le sens du vent estimé d'après les anémomètres "+(WT==="live"?"les plus proches, à leur dernière mesure.":"de Météo-France les plus proches, à "+hm(new Date(WT).toISOString())+".")+" Loin de tout anémomètre, elles tombent droit.");
const say_=(j,bad)=>show(say,(dist(j).cells.length?"En couleur\u00a0: la pluie estimée par le radar de Météo-France "+at_(j.fin)+"\u00a0; "+fo():"Le radar de Météo-France ne voit pas de pluie "+at_(j.fin)+"."),bad,(j.pannes.length?" "+radars(j.pannes):"")+" "+gd());
const get=()=>{if(asked||!inp.checked)return;asked=true;if(PLD.length)land().then(rose,()=>{});Promise.all([fetch(pr.dataset.pluie).then((r)=>{if(!r.ok)throw new Error(String(r.status));return r.json()}),land()]).then(([j])=>{
if(L.length!==j.w*j.h)throw new Error("grille");
if(Date.now()-Date.parse(j.fin)>45*6e4){show(say,"Pas d'image radar récente : la dernière date "+when(j.fin)+" et n'est pas affichée.");return}live=j;
if(RJ.on){say_(j,"");RJ.redraw();return}say_(j,use(j));go()}).catch(()=>{})};
// The replay's images (pluie-retro.ts): each its own rain and hatches, kept once read; a gap, nothing but its sentence.
// The legend of a trail: how long the zones seen badly linger, before the time shown.
const ago=${ago};
const none=(w,h)=>({fin:"",pannes:[],w,h,pluie:"0".repeat(w*h),mal_vu:"0".repeat(w*h)});
const un=(s)=>s.split(",").map((r)=>r?r[0].repeat(parseInt(r.slice(1),36)):"").join("");
// Kept as long as they can be (KP), the last used last: a second play draws them again without reading them again.
const Dg=new Map(),grid=(e,gr)=>{let j=Dg.get(e);if(j){Dg.delete(e);Dg.set(e,j);return j}j={fin:e.fin,pg:e.pg,pannes:e.pannes,w:gr.w,h:gr.h,pluie:un(e.pluie),mal_vu:un(e.mal_vu)};Dg.set(e,j);if(Dg.size>KP(j))Dg.delete(Dg.keys().next().value);return j};
// What the two images need to be drawn without a long task, made ready or not (fit); made ready first (need), the
// picture then drawn again (HP). The next images, made ready in the order of prepPlan (ahead, from the replay's script).
// The next image N: null for none, undefined while not known (the last of those made ready ahead: its way found, the
// rest once the next is known).
const fit=(A,Z,N)=>{if(!(A.bd&&Z.bd))return false;if(A===Z)return cvOk(A);const b=decide(A,Z,N);return b===undefined?false:b?!!(A.sf&&Z.sf&&FL.has(fk(A,Z))&&TX.has(A)&&TX.has(Z)):cvOk(A)&&cvOk(Z)};
const pair=(A,Z,N,dl)=>{if(A===Z)return cvStep(A,dl);if(!wy(A,Z)||N===null)return cvStep(A,dl)&&cvStep(Z,dl);if(!(softStep(A,dl)&&softStep(Z,dl)&&flowStep(A,Z,dl)))return false;if(N===undefined)return true;
if(wy(Z,N)&&!flowStep(Z,N,dl))return false;return decide(A,Z,N)?!!(tex(A)&&tex(Z)):cvStep(A,dl)&&cvStep(Z,dl)};
const need=(A,Z,N)=>{const key=fk(A,Z);if(NK===key&&AQ.length)return;NK=key;AQ.unshift((dl)=>{bad(A);bad(Z);if(!pair(A,Z,N,dl))return false;if(HP){const h=HP;HP=null;RJ.p.mix(...h)}return true});kick()};
const prepPlan=${prepPlan};
const ok=(gr)=>L&&L.length===gr.w*gr.h,empty=(w,h)=>{mx=null;use(none(w,h));turn(true,true)};
RJ.p={prep:land,dims:()=>L&&{w:LW,h:LH,L},wind:(ws,t)=>{WS=ws||[];WT=ws?t:null},
// Between two images (f of the way), with the trail of those before as [image, share left], over wm minutes.
// Playing on from the picture shown, two images not ready yet leave it there while they are made ready (need): the
// play never waits for them.
mix:(a,z,f,el,gr,tr,wm,nx)=>{if(!ok(gr))return;const A=grid(a,gr),Z=grid(z,gr),N=nx?grid(nx,gr):null;if(RJ.pl&&mx&&(A.fin===mx[0].fin||A.fin===mx[1].fin)&&!fit(A,Z,N)){HP=[a,z,f,el,gr,tr,wm,nx];need(A,Z,N);return}HP=null;
const n=f<.5?A:Z,was=moving(),nw=d!==n,tg=tr&&tr.map(([e,w])=>[grid(e,gr),w]);mx=[A,Z,f,tg,N];d=n;P=[dist(A),dist(Z),f];
turn(was,nw)},
gap:(e,el,gr)=>{if(ok(gr))empty(gr.w,gr.h)},
// The images xs (or what gives each, a rain gauges' estimate) from the next one shown, made ready in the order of
// prepPlan; the textures and the work left when the layer changes (flush).
ahead:(xs,gr)=>{if(!ok(gr))return;const js=[];AQ=prepPlan(xs.length).map(([k,i])=>k==="g"?()=>{js[i]=grid(typeof xs[i]==="function"?xs[i]():xs[i],gr);bad(js[i]);return true}:k==="s"?(dl)=>softStep(js[i],dl):(dl)=>pair(js[i-1],js[i],i+1<xs.length&&typeof xs[i+1]!=="function"?grid(xs[i+1],gr):undefined,dl));NK="";kick()},
flush:()=>{AQ=[];HP=null;NK="";FQ.clear();if(GL)for(const t of TX.values())GL.deleteTexture(t);TX.clear()},
clear:()=>{if(d)empty(d.w,d.h)},
// The replay's legend, written once for the file played (the user, 01/11/2026: « garde le même texte pour la légende,
// c'est inutile de changer le texte selon l'image »): the time is on the map. o: radar images (r), each the strongest
// rain of the hours written (de), rain gauges' 3 hours where the radar has none (g), the hatches' trail in minutes (wm),
// the radars out of order at some point (pannes).
say:(el,o)=>{if(!el)return;const g="la pluie mesurée par les pluviomètres de Météo-France pendant les heures écrites sur la carte, étalée entre eux par calcul",
e=" Entre deux pluviomètres, c'est une estimation, pas une mesure\u00a0: une averse qui tombe loin d'eux peut manquer.";
if(!o.r){show(el,"En couleur\u00a0: "+g+"\u00a0; "+fo()+e,""," "+gd(1),1);return}
show(el,"En couleur\u00a0: "+(o.de?"à chaque endroit, la pluie la plus forte vue par le radar de Météo-France pendant les heures écrites sur la carte":"la pluie estimée par le radar de Météo-France à l'heure écrite sur la carte")+"\u00a0; "+fo()+
(o.g?" Aux heures sans image du radar, "+g+" (mêmes couleurs, de "+SM[0]+" à "+SM[1]+")."+e:""),
" "+BW+"\u00a0: zones que le radar a mal vues"+(o.wm?" "+ago(o.wm):"")+", où la pluie peut être manquée.",(o.pannes.length?" "+radars(o.pannes,1):"")+" "+gd(1))},
back:()=>{const was=moving();mx=null;WS=WL;WT=WV?"live":null;if(live)say_(live,use(live));else if(d)use(none(d.w,d.h));turn(was,true)}};
inp.addEventListener("change",get);get()}`;
const PLUIE_SCRIPT = pluieScript(MOTION, REPLAY_DROPS);

/**
 * The replay bar (replayBar), shown by the page's script. Its own script (REJEU_JS) is asked on the first touch of a
 * length or of the button, which then plays it; until it has come, the button says it loads, and the bar says so if it
 * cannot come.
 */
const REJEU_SCRIPT = `const rb=document.querySelector("[data-rejeu]");if(rb){const b=rb.querySelector(".rj-b"),ko=rb.querySelector(".rj-ko");let s=null,name="";rb.hidden=false;
RJ.ko=()=>{b.textContent="▶ Lire";b.disabled=false;if(name)b.setAttribute("aria-label",name);ko.hidden=false};
RJ.load=(d)=>{ko.hidden=true;if(RJ.go)return RJ.go(d);RJ.want=d;if(s)return;name=b.getAttribute("aria-label")||name;b.textContent="Chargement…";b.disabled=true;b.removeAttribute("aria-label");
s=document.createElement("script");s.src=rb.dataset.rejeu;s.onerror=()=>{s.remove();s=null;RJ.ko()};document.head.append(s)};
const pick=()=>{const c=rb.querySelector("[name=rjd]:checked")||rb.querySelector("[name=rjd]");c.checked=true;return c.value};
rb.addEventListener("change",(e)=>{if(e.target.name==="rjd")RJ.load(e.target.value)});b.addEventListener("click",()=>{if(!RJ.go)RJ.load(pick())});ko.querySelector("button").addEventListener("click",()=>RJ.load(pick()))}`;

/**
 * The date written over the hours on the map (ms, UTC): the start's and the end's when the hours shown cross midnight
 * in La Réunion (« 31/10 – 01/11 » over « 23 h 15 – 0 h 15 »), else the end's; with the day of the week over 7 days.
 * `de` 0: a moment, not hours. The replay's script takes it as its text.
 */
export const daysOf = (de: number, t: number, wd: boolean): string => {
  const [a, z] = [de || t, t].map((x) => {
    const y = new Date(x + 144e5);
    return (wd ? ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."][y.getUTCDay()] + " " : "") + String(y.getUTCDate()).padStart(2, "0") + "/" + String(y.getUTCMonth() + 1).padStart(2, "0");
  });
  return a === z ? z : a + " – " + z;
};
/** A radar image of the replay, as its script keeps them: its time and its grid. */
type Kept = { t: number; e: unknown };
/**
 * The trail at T of the radar's images `p`, each with its share left, from 1 at its time to 0 `w` ms of radar later:
 * those of the span before the time shown s, s itself in, alone (the legend says « au cours de l'heure précédente »).
 * The replay's script takes it as its text.
 */
export const trailOf = (p: Kept[], T: number, s: number, w: number): [unknown, number][] =>
  p.filter((x) => x.t <= T && x.t <= s && x.t > s - w && T - x.t < w).map((x) => [x.e, 1 - (T - x.t) / w]);
/** Where the replay is: on a measure (`m`), or between two (`a`, `z`, `f` the share of the way). */
type At = { m?: { t: number }; a?: { t: number }; z?: { t: number }; f?: number } | null;
/**
 * The time of what the map shows at T: a measure's, or between the radar's two images the one its legend names (the
 * next from half way through the fade, as mix() swaps them), never a minute the radar has no image of; else T. The
 * replay's script takes it as its text.
 */
export const shownAt = (T: number, r: At, l: string): number =>
  r && r.m ? r.m.t : r && r.a && r.z && l === "p" ? ((r.f ?? 0) < 0.5 ? r.a : r.z).t : T;
/**
 * A layer's moment at T among its moments k (time t, in order): on one, within sn of it (null before the first by more),
 * or between two (f of the way), or none across a hole longer than gap. Playing, sn is 0: the rain or the temperature
 * held on each image a few minutes either side, then moved a fifth of the way at once, stopped the play at every image
 * (the user, 06/11/2026: « la vidéo ralentit à chaque passage sur une image radar »); paused, the slider lands on an
 * image within sn. The replay's script takes it as its text.
 */
export const momentAt = <K extends { t: number }>(k: K[] | null | undefined, T: number, sn: number, gap: number): { m: K } | { a: K; z: K; f: number } | null => {
  if (!k || !k.length || T < k[0].t - sn) return null;
  let i = 0;
  while (i < k.length - 1 && k[i + 1].t <= T) i++;
  const a = k[i], z = k[i + 1];
  if (!z || T - a.t <= sn) return { m: a };
  if (z.t - T <= sn) return { m: z };
  if (z.t - a.t > gap) return null;
  return { a, z, f: (T - a.t) / (z.t - a.t) };
};
/** The moment z and the n after it in k, for the rain's images to be made ready before the play reaches them. The replay's script takes it as its text. */
export const aheadOf = <K>(k: K[] | null | undefined, z: K, n: number): K[] => {
  const i = k ? k.indexOf(z) : -1;
  return i < 0 || !k ? [] : k.slice(i, i + n + 1);
};
/**
 * The play's time between two frames at t and was, in ms: the time gone by, up to 250 ms (a tab put back after a while
 * starts again where it was); 0 for the first. The replay's script takes it as its text.
 */
export const lapse = (t: number, was: number) => (was ? Math.min(t - was, 250) : 0);
/**
 * The grids of the temperature and of the wind kept from one frame or one play to the next, the last used: the 25 hours
 * of 24 hours of both layers (16 before: the second tour made them all again, 16 to 22 ms each in the frame of the
 * hour's change on a computer). About 56 KB a temperature's, 112 KB a wind's.
 */
export const GRIDS_KEPT = 52;
/**
 * A full play: 12 s (29/10); 24 s over 24 hours and 7 days, whose images follow each other every quarter of an
 * hour and every hour (01/11/2026: in 12 s, a slow phone drew the rain's 8 and 14 new images a second at 11 and 6 frames).
 * The finer files, for a device that keeps up: 54 s for the 288 images of 24 hours or of a day (5 a second), 96 s for
 * the 672 of 7 days (7 a second); their images fade into each other the whole way, never held (SN 0): held 2 minutes
 * then faded in 2 frames, 8 images a second moved by steps (01/11/2026).
 */
export const PLAY_MS: Record<Mode, number> = { "6h": 12_000, "24h": 24_000, "7j": 24_000, "24h+": 54_000, "7j+": 96_000, jour: 54_000 };
/** What the replay plays: a length, its finer file (« + »), or a day. */
type Mode = (typeof DUREES)[number] | "24h+" | "7j+" | "jour";
/**
 * A device keeps up with a finer file when the rain's new images it asks a second, at the time each took to draw in the
 * first seconds of a play, and 30 frames at the time each other took, fill less than this share of a second (the browser
 * draws the page in the rest).
 */
const KEEPS_UP = 0.6;
/** And when it drew at least so many frames a second in those seconds: what the browser takes to paint is not in the time measured. */
const KEEPS_UP_FPS = 25;
/**
 * How long, in a play, where the radars saw badly lingers on the map, fading: an hour of the radar over 6 hours, 4 hours
 * over 24 (the user, 31/10/2026: « on verra plutôt une grande zone grise »). Never in the live map, nor for those who
 * ask for less motion.
 */
const TRAIL_MS = 2_000;
/**
 * The most new images a layer shows a second, whatever the speed (vitesse.ts): those of 7 days, the most at ×1. Faster,
 * images are skipped, one in 2, 3…, rather than frames: a new image of the rain is drawn again whole, and a slow phone
 * drew 8 a second at 10 to 15 frames (01/11/2026). The finer files are asked automatically on the new images shown.
 */
export const IMAGES_MAX = 7;
/**
 * The most new images of the rain a second for a device that keeps up with them (keepsUp, measured as for the finer
 * files): at ×4, an image every 10 minutes moved one into the other, rather than every 20 faded (the user, 07/11/2026,
 * at ×4: « pas fluide »; 09/11/2026: the rain of two images 20 minutes apart covered the same cells at 13 %).
 */
export const IMAGES_FAST = 14;
/**
 * Over 7 days, whose file has an image an hour, the most new images of the rain a second for a device that keeps up with
 * them: 28, every hourly image at ×4, none skipped. The user's choice of 24/11/2026 between three films of 7 days at ×4
 * (B): at IMAGES_FAST, one image in 2, two hours apart faded into each other, the rain jumped from one place to another.
 */
export const IMAGES_HEURES = 28;
/** At speed `v`, one image shown in so many of a layer that has `n` new ones a second at ×1, for `max` at most a second. */
export const skipOf = (v: number, n: number, max: number) => Math.max(1, Math.ceil((v * n) / max - 1e-9));
/**
 * How far over its most a second (IMAGES_MAX, IMAGES_FAST) the rain goes for its images to stay WAY_MS apart at most,
 * moved one into the other rather than faded: a play at ×4, one image in 4 of the 5 minutes, 20 apart, was all faded,
 * 5 new images a second (10/11/2026, WebKit at 390 px: 90 pairs in 90 over 6 hours; the user, 07/11/2026, at ×4:
 * « pas fluide »). 1.2: 8 a second over 6 hours at ×4 for the slow device's 7, 16 over 24 hours for the 14 of one
 * that keeps up; not over 7 days of the finer file (28). A device that then draws fewer than KEEPS_UP_FPS frames a
 * second goes back to skipOf for the rest of its visit.
 */
export const IMAGES_OVER = 1.2;
/**
 * As skipOf, or one in `most` (the most images of the layer within WAY_MS) when skipOf would take them further apart
 * and `most` shows at most `over` times `max` a second. The replay's script takes it as its text, with skipOf.
 */
export const skipNear = (v: number, n: number, max: number, most: number, over: number) => {
  const k = skipOf(v, n, max);
  return most >= 1 && k > most && (v * n) / most <= max * over + 1e-9 ? most : k;
};
/** A window of the radar as the replay's files hold it (pluie-retro.ts): its cells and hatches run-length encoded. */
type Fenetre = { fin: string; de?: string; pannes?: string[]; pluie: string; mal_vu: string };
/**
 * Windows played one in so many (skipOf) as one: from the first one's start to the last one's end, at each cell the
 * strongest rain and the hatches of any, worked out when first drawn. One window of 3 hours in 4 over 7 days at ×4,
 * an hour of the rain was never shown, and two images in a row shared 15 % of their rain (10 % in WebKit at 390 px,
 * 28 pairs in 28 faded 4 hours apart, the rain 23 cells further on): the rain jumped sideways (the user, 07/11/2026:
 * « l'impression de décalage latéral toujours »); the 4 windows as one, 40 %. The replay's script takes it as its text.
 */
export const unionOf = (es: Fenetre[]): Fenetre => {
  const z = es[es.length - 1];
  const o = { fin: z.fin, de: es[0].de ?? z.de, pannes: [...new Set(es.flatMap((e) => e.pannes ?? []))] } as Fenetre;
  for (const k of ["pluie", "mal_vu"] as const) {
    let m = "";
    const p: PropertyDescriptor = { enumerable: true };
    p.get = () => {
      if (m) return m;
      const g = es.map((e) => e[k].split(",").map((r) => (r ? r[0].repeat(parseInt(r.slice(1), 36)) : "")).join(""));
      const c = g[0].split("");
      for (const x of g) for (let i = 0; i < c.length; i++) if (x[i] > c[i]) c[i] = x[i];
      m = c.join("").replace(/(.)\1*/g, (r) => r[0] + r.length.toString(36) + ",");
      return m;
    };
    Object.defineProperty(o, k, p);
  }
  return o;
};
/**
 * Whether a device keeps up with `n` new images of the rain a second and `frames` frames drawn a second (30 unless
 * asked): its time measured (cw: a new image's, another frame's, the frames a second; null before the measure) fits
 * within `share` of a second and it draws `fps` frames a second, never on a connection that saves data or is slow. The
 * replay's script takes it as its text.
 */
export const keepsUp = (cw: number[] | null, slow: boolean, n: number, share: number, fps: number, frames = 30) =>
  !!cw && !slow && cw[2] >= fps && n * cw[0] + frames * cw[1] < share * 1000;
/**
 * The most new images of the rain a second at speed `v`, for a layer of `n` a second at ×1: `hi` for a device that
 * keeps up with those it would then show, else `lo`. The replay's script takes it as its text (with keepsUp and skipOf).
 */
export const imagesMaxOf = (cw: number[] | null, slow: boolean, v: number, n: number, share: number, fps: number, lo: number, hi: number) =>
  keepsUp(cw, slow, (v * n) / skipOf(v, n, hi), share, fps) ? hi : lo;
/**
 * As imagesMaxOf, for the mode `m` played: over 7 days (« 7j », its hourly file), `heures` (IMAGES_HEURES) for a device
 * that keeps up with the images it would then show, else as imagesMaxOf. The replay's script takes it as its text.
 */
export const imagesMaxFor = (m: string, cw: number[] | null, slow: boolean, v: number, n: number, share: number, fps: number, lo: number, hi: number, heures: number) =>
  m === "7j" && keepsUp(cw, slow, (v * n) / skipOf(v, n, heures), share, fps) ? heures : imagesMaxOf(cw, slow, v, n, share, fps, lo, hi);

/**
 * The replay, asked by REJEU_SCRIPT when its visitor first touches the bar: the file of the length chosen
 * (rejeu.ts), then the moment shown, from the first measure kept to the latest, on the layer shown. Each layer's
 * measures are its moments: the radar's images (5 minutes apart, or 15 over 24 hours), the stations' round hours, and
 * the live measures at the end. A moment on one (within SNAP) shows it, « mesuré »; between two, the temperatures' and
 * the wind's grids are mixed cell by cell and the radar's images faded, « estimé », never past the latest measure (the
 * radar's rain, on an image or between two, « estimé par radar »: an estimate, as its legend says, never « mesuré »); a
 * gap is said; the stations' rain, an hour's total, is shown for its hour and never mixed. The end of the bar is the
 * live map. A play takes PLAY_MS[d] at ×1, at the speed chosen (vitesse.ts); those who ask for less motion get the slider alone. The time is written on the
 * map; to a screen reader, the slider says it, and it is said once the play stops or the slider is let go.
 */
function rejeuJs(): string {
  const js = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
  const labels = Object.fromEntries(DUREES.map((d) => [d, REVOIR[d][1]]));
  return `(()=>{const rb=document.querySelector("[data-rejeu]");if(!rb||typeof RJ!=="object")return;
${VITESSE_JS}
const P=${js(Object.fromEntries(Object.entries({ ...REJEU_PATHS, "24h+": FINS["24h"], "7j+": FINS["7j"] }).map(([k, v]) => [k, v + GRILLE])))},JP=${js(jourPath("JOUR") + GRILLE)},LB=${js(labels)},N=new Set(${js([...NAMED])}),C=${js(STOPS)},PL=${js(PLAY_MS)},TRAIL=${TRAIL_MS};
// A layer's new images a second at ×1 (the radar's, or one an hour), at the speed one in kk of them (IMAGES_MAX), and so
// many shown a second (ne); the rain's, up to IM (IMAGES_FAST for a device that keeps up), or one in m of them, its
// images within WAY_MS, up to IMAGES_OVER times IM (skipNear), unless the device fell behind (DN).
const skipOf=${skipOf},skipNear=${skipNear},keepsUp=${keepsUp},imagesMaxOf=${imagesMaxOf},imagesMaxFor=${imagesMaxFor},unite=${unionOf};
const kk=(n,x,m)=>skipNear(V,n,x||${IMAGES_MAX},DN?0:m||0,${IMAGES_OVER}),ne=(n)=>V*n/kk(n),ips=(l)=>(l==="p"?DU[d]/ST[d]:DU[d]/36e5)*1e3/PL[d];
const ST={"6h":3e5,"24h":9e5,"7j":36e5,"24h+":3e5,"7j+":9e5,jour:3e5},SN={"6h":6e4,"24h":18e4,"7j":6e5,"24h+":0,"7j+":0,jour:0},DU={"6h":216e5,"24h":864e5,"7j":6048e5,"24h+":864e5,"7j+":6048e5,jour:864e5};
// The longest time between two images of the radar faded into each other: 10 minutes over 6 hours, half an hour in the
// finer files (their first day, a quarter of an hour apart), 2 hours between the images of an hour.
const GP={"6h":6e5,"24h+":18e5,"7j+":18e5,jour:18e5},FI={"24h":"24h+","7j":"7j+"},BA=(m)=>m==="24h+"||m==="jour"?"24h":m==="7j+"?"7j":m;
// A page kept from before more images has neither their box nor the days (the script is served at any address, site.ts): stand-ins.
const fig=rb.closest("figure"),b=rb.querySelector(".rj-b"),box=rb.querySelector(".rj-plus input")||document.createElement("input"),sel=rb.querySelector(".rj-j")||document.createElement("select"),rng=rb.querySelector("input[type=range]"),q=rb.querySelector(".rj-q"),ann=rb.querySelector("[aria-live]"),
hd=fig.querySelector(".rj-d"),hh=fig.querySelector(".rj-h"),hs=fig.querySelector(".rj-s"),dots=fig.querySelector(".rj-st"),lg=(l)=>fig.querySelector(".lg-"+l+" .rj-lg"),
rm=matchMedia("(prefers-reduced-motion: reduce)").matches,F={},G=new Map();
let d="",J=null,st=[],n=0,fin=0,S=0,E=0,T=0,K={},TR=[],RT=Infinity,LT=new Map(),TD=null,playing=false,raf=0,last=0,nx=0,cur="",was=null;
// The file shown and the one asked last; the day asked and its first midnight. More images: asked (USER), or for a
// device that keeps up, measured in the first seconds of a play of the rain (MS: the time of the frames with a new image
// and their number, of the others and theirs, all the frames, the time of the first measured; CW: the time of a new
// image, of another frame, the frames a second), never on a connection that saves data or is slow.
let DK="",WK="",DY="",J0=0,FINE=box.checked,USER=FINE,MZ=false,NWF=false,PK=0,AZ=null,CW=null,SW=0;const MS=[0,0,0,0,0,0],cx=navigator.connection,
slow=!!cx&&(cx.saveData||/2g|3g/.test(cx.effectiveType||"")),nps=(m)=>DU[m]/ST[m]*1e3/PL[m],can=(m)=>keepsUp(CW,slow,ne(nps(m)),${KEEPS_UP},${KEEPS_UP_FPS}),
fine=(x)=>!!FI[x]&&FINE&&(USER||can(FI[x]));
const lx=(t)=>new Date(t+144e5),hmm=(t)=>{const x=lx(t);return p2(x.getUTCHours())+":"+p2(x.getUTCMinutes())},dm=(t)=>{const x=lx(t);return p2(x.getUTCDate())+"/"+p2(x.getUTCMonth()+1)};
const lay=()=>["t","p","v"].find((l)=>{const i=document.getElementById("wxl-"+l);return i&&i.checked})||"";
const chip=(t)=>{let i=0;while(i<C.length-2&&t>C[i+1][0])i++;const[[t0,c0],[t1,c1]]=[C[i],C[i+1]],k=Math.min(1,Math.max(0,(t-t0)/(t1-t0)));return"rgb("+c0.map((c,j)=>Math.round(c+(c1[j]-c)*k)).join(",")+")"};
const NS="http://www.w3.org/2000/svg",mk=(e,a,p)=>{const x=document.createElementNS(NS,e);for(const k in a)x.setAttribute(k,a[k]);p.append(x);return x};
// The names of places are placed again around what the map shows (NOMS_SCRIPT, on a change): the replay's dots, or the live ones.
const renames=()=>document.dispatchEvent(new Event("change"));
// Each station's dot for a measure of the file, with its value for the tour's stations.
const ring=(f)=>{const g=mk("g",{},dots),out=[];g.style.display="none";for(const s of st){if(!s[f].some((v)=>v!=null))continue;const big=N.has(s.id);
out.push({s,big,c:mk("circle",{cx:s.x,cy:s.y,r:big?34:17},g),t:big?mk("text",{class:"mv",x:s.x,y:s.y+11},g):null})}return{g,out}};
// The rose zones around the rain gauges over 6 and 24 hours, none over 7 days (pluvioZone; the user, 15/11/2026: « une
// zone autour des pluviomètres, sans montrer tous les points et leurs valeurs »): each hour's zone worked out once on
// the radar's grid and kept, then drawn as the radar's rain (pluvioBands) at the radar canvas's size, 640 pixels across
// at most, the 6 last kept, by theme; at a time, the two hours around it added, each by its share (no dip half way),
// each worth its middle (an image of the hour up to 07:00 shows the hour of 06:00 to 07:00 alone); on a canvas under
// the radar's, so the radar's rain stays in front. Their legend after the radar's, whose scale is never read as theirs; the word under the time names both
// while rose is shown at that time. The amateur stations' hours (the file's am, rejeu.ts) among them while « Stations
// amateur » is ticked, with their legend and the association's credit; the hours worked out again when it changes.
const PZ=${PLUVIO_JS},zone=${pluvioZone},pzBands=${pluvioBands},PZL=${js(PLUVIO_LEGENDE)},PZLA=${js(PLUVIO_LEGENDE_AM)},PZW=${js(PLUVIO_MOT)},
dk=()=>${SOMBRE_JS},PZG=new Map(),PZI=new Map(),pzA=()=>{const i=document.getElementById("wx-am");return i&&i.checked?SA:[]};let PZC=null,PZK="",PZO=false,SA=[];
const pzZone=(i,gr)=>{if(PZG.has(i))return PZG.get(i);const sc=(gr.w-2*${MARGE})/${W},pts=[];for(const s of st.concat(pzA())){const v=s.rr[i];if(v!=null)pts.push([s.x*sc+${MARGE},s.y*sc+${MARGE},v,s.alt])}
let z=null;if(pts.some((x)=>x[2]>0)){z=zone(pts,gr.L,gr.w,gr.h,PZ.r*sc,PZ.a,PZ.m,PZ.cl);let any=false;for(let k=0;k<gr.w*gr.h&&!any;k++)any=z[2*k]>0;if(!any)z=null}PZG.set(i,z);return z};
const pzImg=(i,gr,W,H)=>{if(i<0||i>=n)return null;const th=dk()?1:0,key=i+"|"+th+"|"+W;if(PZI.has(key))return PZI.get(key);const z=pzZone(i,gr);
const c=z?new ImageData(pzBands(z,gr.w,gr.h,W,H,PZ.cl,th?PZ.c.dark:PZ.c.light,th?PZ.e.dark:PZ.e.light),W,H):null;PZI.set(key,c);if(PZI.size>6)PZI.delete(PZI.keys().next().value);return c};
// The canvas read often (drawn in software), as the radar's: Safari draws a larger GPU canvas at the wrong place and size
// inside the map's foreignObject. The two hours put straight in, mixed by hand.
let PZM=null;const pz=(t,de)=>{if(!PZC)return false;const gr=RJ.p.dims(),rc=PZC.nextElementSibling;if(!gr||!rc||rc.width<2)return false;const rs=Math.min(1,640/rc.width),W=Math.round(rc.width*rs),H=Math.round(rc.height*rs);
const x=((de?(de+t)/2:t)-(fin-(n-1)*36e5-18e5))/36e5,i=Math.floor(x),f=x-i,k=i+"|"+Math.round(f*20)+"|"+dk()+"|"+W;
if(k===PZK)return PZO;PZK=k;const A=f<.95?pzImg(i,gr,W,H):null,B=f>.05?pzImg(i+1,gr,W,H):null,g=PZC.getContext("2d",{willReadFrequently:true});if(PZC.width!==W||PZC.height!==H){PZC.width=W;PZC.height=H}
if(A&&B){if(!PZM||PZM.width!==W||PZM.height!==H)PZM=new ImageData(W,H);const a=A.data,b=B.data,o=PZM.data,e=1-f;for(let p=0;p<o.length;p+=4){const u=a[p+3]*e,v=b[p+3]*f,s=u+v;o[p+3]=s;if(!s)continue;for(let q=0;q<3;q++)o[p+q]=(a[p+q]*u+b[p+q]*v)/s}g.putImageData(PZM,0,0)}
else if(A||B)g.putImageData(A||B,0,0);else g.clearRect(0,0,W,H);PZO=!!(A||B);
const el=lg("p"),pa=pzA().length?"1":"",ow=el&&el.querySelector(".rj-pz");if(ow&&ow.dataset.am!==pa)ow.remove();
if(el&&(!ow||ow.dataset.am!==pa)){const sp=document.createElement("span"),a=document.createElement("a"),ln=(h,t)=>{const x=document.createElement("a");x.href=h;x.rel="noopener";x.textContent=t;return x};sp.className="rj-pz";sp.dataset.am=pa;a.href="#${PLUVIO_ANCRE}";a.textContent=${js(PLUVIO_LIEN)};
if(pa)sp.append(" "+PZLA+" Données\u00a0: ",ln(${js(meteorOi.SITE)},"MétéoR-OI"),", licence ",ln(${js(meteorOi.CC_BY_NC)},"CC BY-NC 4.0"),". ",a);else sp.append(" "+PZL+" ",a);el.append(sp)}return PZO};
// « Radar » and « Pluviomètres » (stationsMap): a box missing (a page from before) is ticked.
const ck=(id)=>{const i=document.getElementById(id);return!i||i.checked};
// The rain's legend for the file played, in a span of its own after the rose zones': the radar's images and the rain
// gauges' 3 hours, each only while its box is ticked, nothing when neither is.
const sayP=()=>{const el=lg("p");if(!RJ.p||!RJ.p.say||!el||!J)return;let s=el.querySelector(".rj-rd");if(!s){s=document.createElement("span");s.className="rj-rd";el.append(s)}
const R=K.p.length>0&&ck("wx-rd"),G=K.g.length>0&&ck("wx-pv");s.hidden=!R&&!G;if(R||G)RJ.p.say(s,{r:R,de:R&&K.p.some((k)=>k.e.de),g:G,wm:rm?0:wm(),pannes:R?[...new Set(K.p.flatMap((k)=>k.e.pannes||[]))]:[]})};
// A layer's moments at T: on one, or between two (f of the way), or none (before its first, or across a long hole).
// Playing faster than its images can follow, one in n of them, the last kept (sub); paused, every one.
// The rain's most a second (IM), chosen when a play starts and when its speed changes (IQ), never during it: a device
// that keeps up gets IMAGES_FAST, over 7 days IMAGES_HEURES if it keeps up with them (imagesMaxFor); one that then
// draws fewer than KEEPS_UP_FPS frames a second over the
// last 30 (FW) goes back to IMAGES_MAX at once, until the page is left (DN). Its images within WAY_MS (NR, one in so
// many at most). The frames drawn a second (FD): 60 for a device that keeps up with them as with IMAGES_FAST (the user,
// 07/11/2026, at ×4: « pas fluide »; at 30, the rain moved 5 px a frame over 6 hours at ×4), back to 30 for the rest of
// the visit once it draws fewer than 50 (D6).
let IM=${IMAGES_MAX},IQ="",DN=false,PN=0,FD=30,D6=false;const FW=[],NR=()=>Math.floor(${WAY_MS}/ST[d]);
const imx=()=>{const q=V+" "+PN+" "+d;if(IQ!==q){IQ=q;IM=DN?${IMAGES_MAX}:imagesMaxFor(d,CW,slow,V,ips("p"),${KEEPS_UP},${KEEPS_UP_FPS},${IMAGES_MAX},${IMAGES_FAST},${IMAGES_HEURES});
FD=!D6&&IM>${IMAGES_MAX}&&keepsUp(CW,slow,V*ips("p")/kk(ips("p"),IM,NR()),${KEEPS_UP},${KEEPS_UP_FPS},60)?60:30}return IM};
const KS=new WeakMap(),sub=(l)=>{const k=K[l],n=playing?kk(ips(l),l==="p"?imx():0,l==="p"?NR():0):1;if(!k||n<2)return k;let c=KS.get(k);if(!c||c[0]!==n){
// The rain's windows (each its start, de) shown one in n further apart than WAY_MS, faded: each with those it skips (unite).
const w=l==="p"&&n*ST[d]>${WAY_MS},o=[];let j=0;k.forEach((x,i)=>{if(i%n===0||i===k.length-1){const g=k.slice(j,i+1);o.push(w&&g.length>1&&g.every((y)=>y.e&&y.e.de)?{t:x.t,e:unite(g.map((y)=>y.e))}:x);j=i+1}});c=[n,o];KS.set(k,c)}return c[1]};
// Playing, never held on a moment (momentAt): the time written moves on with the picture.
const moment=${momentAt},at=(l)=>{const k=sub(l),n=k===K[l]?1:KS.get(K[l])[0];return moment(k,T,playing?0:SN[d],((l==="p"&&GP[d]||72e5)+6e4)*n)};
// The stations of an hour, as the page's scripts take them: [x, y, altitude, °C], or [x, y, u, v] in km/h (y down).
const sx=(l,i)=>l==="t"?st.filter((s)=>s.t[i]!=null).map((s)=>[s.x,s.y,s.alt,s.t[i]]):st.filter((s)=>s.ff[i]!=null&&(s.dd[i]!=null||s.ff[i]===0)).map((s)=>{const a=(s.dd[i]||0)*Math.PI/180,v=s.ff[i];return[s.x,s.y,-Math.sin(a)*v,Math.cos(a)*v]});
// The grid of an hour: kept (G, the last GRIDS_KEPT used), or finished if begun between the frames (HJ), or made.
const gkeep=(key,g)=>{G.delete(key);G.set(key,g);if(G.size>${GRIDS_KEPT})G.delete(G.keys().next().value)};
const gridOf=(l,k)=>{if(k.i<0)return RJ[l].now;const key=l+k.i;let g=G.get(key);if(g===undefined){const j=HJ.get(key);g=j?j(Infinity):RJ[l].grid(sx(l,k.i));HJ.delete(key)}gkeep(key,g);return g};
// Playing, the grids of the hours to come (RJ[l].part), a few rows at a time between the frames drawn, about 7 ms when
// the browser is idle, else as soon as it can (Safari has no requestIdleCallback): never in the frame of an hour's change.
let HQ=[],HT=0,HZ={};const HJ=new Map(),hidle=(f)=>self.requestIdleCallback?requestIdleCallback(f,{timeout:120}):setTimeout(f,0);
const hwork=()=>{HT=0;const dl=performance.now()+7;while(HQ.length&&performance.now()<dl){const key=HQ[0],j=HJ.get(key);if(!j||G.has(key)){HQ.shift();HJ.delete(key);continue}
const g=j(dl);if(g!==undefined){HQ.shift();HJ.delete(key);gkeep(key,g)}}if(HQ.length)HT=hidle(hwork)};
const hours=(l,nz)=>{if(nz===HZ[l])return;HZ[l]=nz;for(const x of ahead(sub(l),nz,2)){const key=l+x.i;if(x.i>=0&&!G.has(key)&&!HJ.has(key)){HJ.set(key,RJ[l].part(sx(l,x.i)));HQ.push(key)}}if(!HT&&HQ.length)HT=hidle(hwork)};
const tv=(s,k)=>k.i<0?LT.get(s.x+","+s.y)??null:s.t[k.i];
const once=(k,f)=>{if(cur!==k){cur=k;f()}};
// The radar's images of the trail at T (trailOf), lingering TRAIL of a play: none for those who ask for less motion.
// An hour of the radar in the finer files of 24 hours and of a day, as over 6 hours.
const ahead=${aheadOf};const keep=${trailOf},tw=()=>d==="6h"?DU[d]*TRAIL/PL[d]:d==="24h+"||d==="jour"?36e5:0,trail=(s)=>rm||!tw()?null:keep(sub("p"),T,s,tw()),wm=()=>Math.round(tw()/6e4);
// The wind the drops follow (RJ.p.wind): the anemometers of the round hour nearest t, within 1 h 30 min; none without.
let WH=0;const blow=(t)=>{if(!RJ.p)return;let b=null;for(const x of K.v||[])if(Math.abs(x.t-t)<=54e5&&(!b||Math.abs(x.t-t)<Math.abs(b.t-t)))b=x;const key=b?b.t:-1;if(key===WH)return;WH=key;
RJ.p.wind(b?(b.i<0?RJ.v&&RJ.v.live:sx("v",b.i)):null,b&&b.t)};
// A station's rain over 3 hours, with all three measured; and the 3 hours spread between the gauges, as the radar's images.
const three=(s,k)=>k.w.some((i)=>s.rr[i]==null)?null:k.w.reduce((a,i)=>a+s.rr[i],0);
const RN=new Map(),field=${gaugeField},enc=(x)=>x.replace(/(.)\\1*/g,(m)=>m[0]+m.length.toString(36)+",");
const rain=(k)=>{let e=RN.get(k.t);if(e)return e;const gr=RJ.p.dims(),sc=(gr.w-2*${MARGE})/${W},pts=[];for(const s of st){const v=three(s,k);if(v!=null)pts.push([s.x*sc+${MARGE},s.y*sc+${MARGE},v])}
e={fin:new Date(k.end).toISOString(),pg:1,pannes:[],pluie:enc(field(pts,gr.L,gr.w,gr.h,${inScript(CLASSES)},${GAUGE_REACH}*sc)),mal_vu:"0"+(gr.w*gr.h).toString(36)+","};RN.set(k.t,e);return e};
// The rain's image shown after z (null after the last): the next pair's way decides whether this one is moved.
let NX=[];const nxt=(z)=>{const k=sub("p");if(NX[0]!==k||NX[1]!==z){const i=k.indexOf(z);NX=[k,z,i>=0&&k[i+1]?k[i+1].e:null]}return NX[2]};
// The layer shown at T; what it is, for the word under the time.
const draw=(l)=>{TD&&(TD.g.style.display=l==="t"?"":"none");
if(l==="p"&&(BA(d)!=="7j"||J.radar&&T>=RT)){const gr=J.radar,el=lg("p");if(!RJ.p||!gr)return null;
// A hole in the radar's images, said only where the rain cannot fade across it (GP) or nothing follows; a missed image,
// faded across (the user, 07/11/2026: « la pluie disparaît d'un coup »).
const r=at("p"),h=TR.find(([a,z])=>T>a&&T<z&&(!r||z>K.p[K.p.length-1].t));if(h){once("g"+h[0],()=>RJ.p.gap(h[2],el,gr));return{gap:h}}
const pk=r?(r.m||r.z).t:0;if(pk!==PK){PK=pk;NWF=true}
// Playing, the next images made ready before the play reaches them (RJ.p.ahead; a page kept from before has none).
const nz=r&&(r.z||r.m);if(playing&&RJ.p.ahead&&nz&&nz!==AZ){AZ=nz;RJ.p.ahead(ahead(sub("p"),nz,3).map((x)=>x.e),gr)}if(r)blow(shown(T,r,l));if(!r)once("n",()=>RJ.p.clear(el));else if(r.m)once("m"+r.m.t,()=>RJ.p.mix(r.m.e,r.m.e,0,el,gr,trail(r.m.t),wm()));else{cur="";RJ.p.mix(r.a.e,r.z.e,r.f,el,gr,trail(shown(T,r,l)),wm(),nxt(r.z))}return r}
// 7 days, until the radar's week is whole (rejeu.ts; then its 3 hours an hour apart, as the 24 hours above): the rain
// gauges' 3 hours spread between them (rain), faded from one to the next, without their dots (the
// user, 01/11/2026: « beaucoup trop chargé »); the time and the legend those of the 3 hours shown (k), switched half way.
if(l==="p"){const gr=RJ.p&&RJ.p.dims(),el=lg("p"),r=at("g");const k=r?r.m||(r.f<.5?r.a:r.z):null;if(gr){blow(k?k.t:T);
const gz=r&&(r.z||r.m);if(playing&&RJ.p.ahead&&gz&&gz!==AZ){AZ=gz;RJ.p.ahead(ahead(sub("g"),gz,3).map((x)=>()=>rain(x)),gr)}
if(!r)once("n",()=>RJ.p.clear(el));else if(r.m)once("m"+r.m.t,()=>RJ.p.mix(rain(r.m),rain(r.m),0,el,gr,null,0));else{cur="";RJ.p.mix(rain(r.a),rain(r.z),r.f,el,gr,null,0)}}
return k?{h:k}:null}
const r=at(l);if(!RJ[l])return r;const hz=r&&(r.z||r.m);if(playing&&RJ[l].part&&hz)hours(l,hz);if(!r)once("x"+l,()=>RJ[l].show(null));else if(r.m)once(l+r.m.t,()=>RJ[l].show(gridOf(l,r.m)));else{cur="";RJ[l].mix(gridOf(l,r.a),gridOf(l,r.z),r.f)}
if(l==="t"&&TD)for(const o of TD.out){let v=null;if(r){const a=tv(o.s,r.m||r.a),z=r.m?a:tv(o.s,r.z);if(a!=null&&z!=null)v=r.m?a:a+(z-a)*r.f}
o.c.style.display=v==null?"none":"";if(v==null){if(o.t)o.t.textContent="";continue}o.c.setAttribute("fill",chip(v));if(o.t)o.t.textContent=Math.round(v)+"°"}return r};
// The time of what the map shows (shownAt); the date or dates over it (daysOf).
const shown=${shownAt},days=${daysOf};
// The time written on the map, the word under it, and what the slider says.
const show=()=>{const l=lay();if(!l||!J)return"";const end=T>=E&&d!=="jour";fig.classList.toggle("rj-fin",end);RJ.on=!end;let r=null,t=T;if(end!==was){was=end;renames()}
if(end){once("fin",()=>{for(const x of["t","v","p"])if(RJ[x])RJ[x].back()})}else r=draw(l);
t=end?E:shown(T,r,l);let w="",said=dm(t)+" à "+hmm(t);
if(end){w="dernière mesure";said+=", dernière mesure"}else if(r&&r.gap){w="pas d'image radar";said+=". Pas d'image radar de "+hmm(r.gap[0])+" à "+hmm(r.gap[1])+"."}
else if(r&&r.h){w="estimé entre les pluviomètres";said+=", pluie de "+hmm(r.h.end-108e5)+" à "+hmm(r.h.end)+", estimée entre les pluviomètres"}
else if(r&&l==="p"&&r.a&&TR.some(([a,z])=>a>=r.a.t&&z<=r.z.t)){const x="entre les images radar de "+hmm(r.a.t)+" et de "+hmm(r.z.t);w=playing?"estimé par radar":x;said+=", pluie "+x}
else if(r&&l==="p"){w="estimé par radar";said+=r.m?", pluie estimée par le radar":", pluie estimée par le radar entre ses images de "+hmm(r.a.t)+" et de "+hmm(r.z.t)}
else if(r&&r.m){w="mesuré";said+=", mesuré"}else if(r){w="estimé";said+=", estimé entre les mesures de "+hmm(r.a.t)+" et de "+hmm(r.z.t)}
// The hours of the rain shown, an hour's or 3 hours', by the site's rule for hours: « 14 h–15 h », « 14:15–15:15 ».
const im=l==="p"&&r&&(r.m||(r.a&&(r.f<.5?r.a:r.z))),de=r&&r.h?r.h.end-108e5:im&&im.e&&im.e.de?Date.parse(im.e.de):0,hx=(a,z)=>{const x=lx(a),y=lx(z);return x.getUTCMinutes()||y.getUTCMinutes()?p2(x.getUTCHours())+":"+p2(x.getUTCMinutes())+"–"+p2(y.getUTCHours())+":"+p2(y.getUTCMinutes()):x.getUTCHours()+"\u00a0h–"+y.getUTCHours()+"\u00a0h"};
if(r&&r.h)t=r.h.end;hd.textContent=d!=="6h"||dm(S)!==dm(E)?days(!end&&de,t,BA(d)==="7j"||d==="jour"):"";hh.textContent=!end&&de?hx(de,t):hmm(t);
// The rain gauges' 3 hours over 7 days are drawn where the radar's images are (rj-g): « Pluviomètres » hides them there,
// « Radar » elsewhere (CSS, style.ts). The word names what the boxes leave shown: the radar, the rose zones, or both.
fig.classList.toggle("rj-g",!end&&l==="p"&&!!(r&&r.h));let po=false;if(PZC){const on=l==="p"&&!end;PZC.style.display=on?"":"none";po=on&&pz(t,de)}
if(l==="p"&&!end){const pR=ck("wx-rd"),pV=ck("wx-pv"),at0=dm(t)+" à "+hmm(t);if(r&&r.h){if(!pV){w="";said=at0}}else if(!pR){w=pV&&BA(d)!=="7j"?"pluviomètres":"";said=at0+(po&&pV?", pluie autour des pluviomètres":"")}
else if(po&&pV&&w==="estimé par radar"){w=PZW;said+=", et pluie autour des pluviomètres"}}hs.textContent=w;
rng.value=String((T-S)/ST[d]);rng.setAttribute("aria-valuetext",said);return said};
const lb=()=>d==="jour"?"Lire la journée du "+days(0,J0+432e5,true):LB[BA(d||"6h")];
const btn=()=>{const end=!!J&&T>=E;b.disabled=false;b.textContent=playing?"❚❚ Pause":end?"↻ Relire":"▶ Lire";b.setAttribute("aria-label",playing?"Mettre en pause":end?"Relire":lb())};
// The bar of the layer shown: from its first measure in the file (not before the length asked), to the latest; its
// steps on the clock's (every 5 minutes, quarter of an hour or hour), where the measures are.
// A day's, from its midnight.
const range=()=>{const l=lay(),k=l==="p"?[...K.g,...K.p]:K[l]||[],t0=Math.min(...k.map((x)=>x.t),...(l==="p"?TR.map((x)=>x[0]):[])),lo=d==="jour"?J0:E-DU[d];S=Math.min(E,Math.ceil(Math.max(lo,isFinite(t0)?t0:E)/ST[d])*ST[d]);
const late=S>lo+(l==="p"&&!K.g.length?2*ST[d]:36e5+6e4);q.hidden=!late;q.textContent=late?"Historique gardé depuis le "+dm(S)+" à "+hmm(S)+".":"";
T=Math.max(S,Math.min(E,T));rng.max=String((E-S)/ST[d]||0)};
// The live map's colour scale in front, the same for the whole play.
const legend=(l,k,one,many,text)=>{const el=lg(l);if(!el||!K[l].length)return;const c=st.filter((s)=>s[k].some((v)=>v!=null)).length,sc=fig.querySelector(".lg-"+l+" .lg-now .lgs");
el.replaceChildren(...(sc?[sc.cloneNode(true)]:[]),text(c+" "+(c>1?many:one)))};
const setup=()=>{const h=J.heures;st=h?h.st:[];n=h?h.heures:0;fin=h?Date.parse(h.fin):0;G.clear();HQ=[];HJ.clear();HZ={};cur="";was=null;
const live=Date.parse(rb.dataset.fin)||0,th=(i)=>fin-(n-1-i)*36e5,hours=(f)=>{const k=[];for(let i=0;i<n;i++)if(st.some((s)=>s[f][i]!=null))k.push({t:th(i),i});return k};
// The week's rain by 3 hours, one every hour (the user, 01/11/2026: 3 hours apart, « moins fluide que 24h et plus
// brutal »), two in a row sharing 2 of their 3 hours: each at its middle, the time its spread is drawn whole.
const windows=()=>{const k=[];for(let i=2;i<n;i++){const w=[i-2,i-1,i];if(st.some((s)=>three(s,{w})!=null))k.push({t:th(i)-54e5,end:th(i),i,w})}return k};
// A day's ends with the day, without the live map.
K={t:RJ.t?hours("t"):[],v:RJ.v?hours("ff"):[],p:[],g:[]};if(d!=="jour")for(const l of["t","v"])if(K[l].length&&live>fin)K[l].push({t:live,i:-1});
// Over 7 days, the radar's week for the hours it holds, and the rain gauges' windows ended before its first (K.g, RT
// the first image's time, where the map goes from one to the other).
TR=[];RN.clear();WH=0;PK=0;if(RJ.p){if(J.radar)for(const e of J.radar.entrees)if(e.trou)TR.push([Date.parse(e.de),Date.parse(e.a),e]);else K.p.push({t:Date.parse(e.fin),e});
if(BA(d)==="7j"){const r0=K.p.length?Date.parse(K.p[0].e.de||K.p[0].e.fin):Infinity;K.g=windows().filter((k)=>k.end<=r0)}}RT=K.p.length?K.p[0].t:Infinity;
E=Math.max(d==="jour"?0:live,fin,...K.p.map((x)=>x.t),...TR.map((x)=>x[1]));LT=new Map();if(RJ.t)for(const[x,y,,t]of RJ.t.live)LT.set(Math.round(x*10)/10+","+Math.round(y*10)/10,t);
dots.replaceChildren();TD=RJ.t?ring("t"):null;
legend("t","t","station","stations",(x)=>"Température sous abri de "+x+" de Météo-France, une mesure par heure. Entre les stations, les couleurs sont estimées selon l'altitude : ce n'est pas une mesure.");
legend("v","ff","anémomètre","anémomètres",(x)=>"Vent moyen sur 10 minutes de "+x+" de Météo-France, une mesure par heure. Entre eux, le mouvement et les couleurs sont estimés : ce n'est pas une mesure. Les aéroports et les balises de vent ne sont pas dans ce rejeu.");
// A page kept from before (the script is served at any address) writes its legend image by image.
const lp=lg("p");if(lp)lp.replaceChildren();sayP();
if(PZC){PZC.remove();PZC=null}PZK="";PZO=false;PZI.clear();PZG.clear();SA=J.heures&&J.heures.am||[];const pr=RJ.p&&BA(d)!=="7j"&&st.concat(SA).some((s)=>s.rr&&s.rr.some((v)=>v>0))&&fig.querySelector("canvas[data-pluie]");
if(pr){PZC=document.createElement("canvas");PZC.className="pvz";PZC.width=PZC.height=1;pr.before(PZC)}
fig.classList.add("rejeu");rng.hidden=false;range();return K.t.length||K.v.length||K.p.length||K.g.length};
// The time of a frame, after the first 10 of the measure: once 6 with a new image of the rain and 30 others are known,
// more images for a device that keeps up with those of 24 hours, and the file of 24 hours played swapped for its finer
// once the play stops, at its end or paused: a play keeps its pace (PL) to the end.
const gauge=(ms)=>{const n=++MS[4];if(n===11)MS[5]=performance.now();if(n>10){const i=NWF?0:2;MS[i]+=ms;MS[i+1]++}NWF=false;if(MS[1]<6||MS[3]<30)return;MZ=false;const o=MS[2]/MS[3];
CW=[Math.max(0,MS[0]/MS[1]-o),o,(n-11)*1e3/Math.max(1,performance.now()-MS[5])];
if(!USER&&can("24h+")){FINE=true;box.checked=true;sel.hidden=false;if(d==="24h")RJ.go("24h",2)}};
const lapse=${lapse};const pace=${pace},tick=(t)=>{raf=requestAnimationFrame(tick);const was=last;${stepAt("FD")}const dt=lapse(t,was);
if(was&&t-was<250){FW.push(t-was);if(FW.length>30)FW.shift();if(FW.length===30){const s=FW.reduce((a,b)=>a+b,0);if(s>30e3/${KEEPS_UP_FPS}){DN=true;IM=${IMAGES_MAX};FD=30}else if(FD>30&&s>30e3/50){FD=30;D6=true}}}T=Math.min(E,T+(E-S)*dt*V/PL[d]);const t1=performance.now();show();if(MZ)gauge(performance.now()-t1);if(T>=E)stop(true)};
// The measure, in a play of the rain over 6 or 24 hours, until it is known or more images are asked.
const play=()=>{if(T>=E)T=S;playing=true;RJ.pl=true;AZ=null;last=nx=0;PN++;FD=30;FW.length=0;NWF=false;MZ=!CW&&!USER&&!slow&&(d==="6h"||d==="24h")&&lay()==="p";cancelAnimationFrame(raf);raf=requestAnimationFrame(tick);btn()};
const stop=(say)=>{playing=false;RJ.pl=false;cancelAnimationFrame(raf);btn();if(say)ann.textContent=show();if(SW){SW=0;RJ.go(BA(d),2)}};
// Back to the live map when the file cannot come: the bar says so.
const fail=()=>{if(PZC)PZC.style.display="none";J=null;DK="";fig.classList.remove("rejeu","rj-fin");RJ.on=false;rng.hidden=true;q.hidden=true;cur="";was=null;renames();for(const x of["t","v","p"])if(RJ[x])RJ[x].back();RJ.ko();b.setAttribute("aria-label",lb())};
// A length (x), with its finer file when more images are shown (fine), or the day DY. With swap, the file shown is swapped
// for this one once it is here, at the same moment (the end kept at the end), playing on; kept when it has no radar. With
// swap 2, it waits for the play to stop (SW). The file shown asked again while another comes: the other one dropped.
RJ.go=(x,swap)=>{const m=x==="jour"?x:fine(x)?FI[x]:x,key=m==="jour"?m+DY:m;if(swap&&(!J||key===DK)){if(J)WK=key;return}WK=key;
if(!swap){SW=0;stop(false);d=m;for(const c of rb.querySelectorAll("[name=rjd]"))c.checked=c.value===x;if(x!=="jour")sel.value="";b.textContent="Chargement…";b.disabled=true;b.removeAttribute("aria-label")}
(F[key]||(F[key]=Promise.all([fetch(m==="jour"?JP.replace("JOUR",DY):P[m]).then((r)=>{if(!r.ok)throw new Error(String(r.status));return r.json()}),RJ.p?RJ.p.prep():0]).then(([j])=>j))).then((j)=>{if(WK!==key||swap&&!j.radar)return;if(swap===2&&playing){SW=1;return}
const t=T,te=T>=E,old=[J,d,DK];d=m;DK=key;J=j;if(m==="jour")J0=Date.parse(DY+"T20:00:00Z")-864e5;if(!setup()){if(!swap)throw new Error("vide");[J,d,DK]=old;setup();T=t;return}
if(swap){T=te?E:Math.max(S,Math.min(E,t));cur="";show();btn()}else{T=S;if(rm){btn();ann.textContent=show()}else{show();play()}}}).catch(()=>{delete F[key];if(WK===key&&!swap)fail()})};
// More images, asked or not: the same length, swapped at the same moment; a day, back to 24 hours without them.
box.addEventListener("change",()=>{USER=true;MZ=false;FINE=box.checked;sel.hidden=!FINE;if(!J)return;if(d==="jour"&&!FINE)RJ.go("24h");else if(d!=="jour")RJ.go(BA(d),true)});
// The days one can replay (joursOf), as the map writes them: « dim. 01/11 ».
for(const x of(${joursOf})(Date.parse(rb.dataset.fin)||Date.now(),${js(PREMIER_JOUR)},${JOURS})){const o=document.createElement("option");o.value=x;o.textContent=days(0,Date.parse(x+"T08:00:00Z"),true);sel.append(o)}
sel.hidden=!FINE;sel.addEventListener("change",()=>{if(!sel.value)return;DY=sel.value;rb.querySelector(".rj-ko").hidden=true;RJ.go("jour")});
RJ.redraw=()=>{if(J){cur="";show()}};
b.addEventListener("click",()=>{if(J)playing?stop(true):play()});vbind([rb.querySelector(".rj-v")].filter(Boolean));
rng.addEventListener("input",()=>{if(playing)stop(false);T=S+(+rng.value)*ST[d];show();btn()});rng.addEventListener("change",()=>{ann.textContent=show()});
rng.addEventListener("keydown",(e)=>{const v=+rng.value,m=+rng.max;let x=null;if(e.key==="ArrowRight"||e.key==="ArrowUp")x=Math.floor(v+1e-6)+1;else if(e.key==="ArrowLeft"||e.key==="ArrowDown")x=Math.ceil(v-1e-6)-1;
else if(e.key==="Home")x=0;else if(e.key==="End")x=m;else if(e.key===" "){e.preventDefault();b.click();return}else return;e.preventDefault();if(playing)stop(false);T=S+Math.max(0,Math.min(m,x))*ST[d];ann.textContent=show();btn()});
document.querySelectorAll("[name=wxl]").forEach((i)=>i.addEventListener("change",()=>{MZ=false;AZ=null;if(RJ.p&&RJ.p.flush)RJ.p.flush();if(J){cur="";range();show()}}));
for(const id of["wx-rd","wx-pv"]){const i=document.getElementById(id);if(i)i.addEventListener("change",()=>{if(J){sayP();show()}})}
{const i=document.getElementById("wx-am");if(i)i.addEventListener("change",()=>{if(J&&SA.length){PZG.clear();PZI.clear();PZK="";show()}})}
if(RJ.want)RJ.go(RJ.want)})()`;
}

let rejeuText: string | undefined;
/** The replay's script, served at its address (site.ts), kept a year there: it changes with the script. */
export const rejeuScript = () => (rejeuText ??= rejeuJs());
let rejeuPath: string | undefined;
export const rejeuScriptPath = () => (rejeuPath ??= `/meteo/rejeu-${hash(rejeuScript())}.js`);

/** The stations' list of /meteo (filter, sort, unfold, unfolded for the station a link aims at): the start of METEO_SCRIPT. */
// The stations of /meteo, folded by micro-region (pages.ts stationsList): the commune chosen shows its stations, its
// folds opened; a sort orders each fold; « La station la plus proche de moi » asks the position only once pressed, then
// puts the nearest station first, its fold first and open, marked; the message « La plus proche : X, à N km » and the
// station both on the screen, else the station in view with the message said again in its row. Anything aimed at by a link (a station's marker of the map,
// « Comment lire cette page », a question) in a closed fold or hidden by the commune: shown, and brought into view.
export const LISTE_STATIONS_JS = `const stl=document.getElementById("stl");if(stl){const sel=document.getElementById("stc"),bs=document.querySelectorAll("[data-s]");
const f=()=>{const c=sel.value;stl.querySelectorAll("details").forEach((d)=>{let n=0;d.querySelectorAll("li").forEach((li)=>{li.hidden=!!c&&li.dataset.c!==c;if(!li.hidden)n++});d.hidden=!n;if(c&&n)d.open=true})};sel.addEventListener("change",f);
const vise=()=>{let id="";try{id=decodeURIComponent(location.hash.slice(1))}catch{}const el=id&&document.getElementById(id);if(!el)return;let moved=false;
if(el.hidden&&stl.contains(el)){sel.value="";f();moved=true}const d=el.closest("details");if(d&&!d.open){d.open=true;moved=true}if(moved)el.scrollIntoView({block:"start"})};
addEventListener("hashchange",vise);if(document.readyState==="loading")addEventListener("DOMContentLoaded",vise,{once:true});else vise();
bs.forEach((b)=>b.addEventListener("click",()=>{const k=b.dataset.s;bs.forEach((x)=>x.setAttribute("aria-pressed",x===b));
stl.querySelectorAll("ul").forEach((ul)=>[...ul.children].sort((a,z)=>k==="n"?a.dataset.n.localeCompare(z.dataset.n,"fr"):k==="t"?(z.dataset.t===""?-99:+z.dataset.t)-(a.dataset.t===""?-99:+a.dataset.t):a.dataset.z-z.dataset.z).forEach((li)=>ul.append(li)))}));
const pr=document.getElementById("stp"),msg=document.getElementById("stpm");if(pr)pr.addEventListener("click",()=>{const non=()=>{msg.textContent="Position non disponible : choisissez une région ci-dessous."};
if(!navigator.geolocation)return non();msg.textContent="Recherche de votre position…";navigator.geolocation.getCurrentPosition((p)=>{const la=p.coords.latitude,lo=p.coords.longitude,k=Math.cos(la*Math.PI/180);let best=null,bd=1/0;
stl.querySelectorAll("li").forEach((li)=>{const d=Math.hypot(li.dataset.la-la,(li.dataset.lo-lo)*k);if(d<bd){bd=d;best=li}});
if(!best||bd>1){msg.textContent="Vous semblez loin de l'île : choisissez une région ci-dessous.";return}sel.value="";f();const d=best.closest("details");best.parentElement.prepend(best);stl.prepend(d);d.open=true;
msg.textContent="La plus proche : "+best.dataset.n+", à "+Math.max(1,Math.round(bd*111))+" km.";stl.querySelectorAll(".stv").forEach((x)=>x.classList.remove("stv"));void best.offsetWidth;best.classList.add("stv");stl.querySelectorAll(".stvd").forEach((x)=>x.remove());const t=pr.parentElement;if(best.getBoundingClientRect().bottom-t.getBoundingClientRect().top<=innerHeight-100)t.scrollIntoView({block:"start"});else{const r=document.createElement("span");r.className="stvd";r.textContent=msg.textContent;best.append(r);best.scrollIntoView({block:"start"})}},non,{timeout:10000,maximumAge:600000})})}`;

/** /meteo's own script: the stations' list (filter, sort, unfold, unfolded for the station a link aims at), then the veil, the wind and the radar's rain, and their replay. */
export const METEO_SCRIPT = `${LISTE_STATIONS_JS}
// What the layers share: the time in La Réunion (UTC+4, no summer time), « hier » before midnight, and the replay's
// hooks (RJ, read by REJEU_JS too, a script of the page's own).
const p2=(n)=>String(n).padStart(2,"0"),loc=(t)=>new Date(Date.parse(t)+144e5),hm=(t)=>{const x=loc(t);return p2(x.getUTCHours())+":"+p2(x.getUTCMinutes())};
const at_=(t)=>(loc(t).toISOString().slice(0,10)===loc(new Date().toISOString()).toISOString().slice(0,10)?"à ":"hier à ")+hm(t),RJ={};
// The map's canvases drawn by the processor, not the graphics card: Safari puts a canvas drawn on the card in a layer
// of its own, which a foreignObject then paints unscaled, off the map and over the text below (iPhone, 29/10).
const c2d=(c)=>c.getContext("2d",{willReadFrequently:true});
${VOILE_SCRIPT}
${ANIM}
${VENT_SCRIPT}
${PLUIE_SCRIPT}
${REJEU_SCRIPT}`;

/** /meteo's script with another motion of the drops, or none in a replay, for the proposals to choose from. */
export const meteoVariant = (motion: Motion, rd = REPLAY_DROPS) => METEO_SCRIPT.replace(PLUIE_SCRIPT, pluieScript(motion, rd));
