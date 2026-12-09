/**
 * What a trace passes and has around it, for « Le parcours en détail » of its page (web/parcours.ts) and the tool
 * sentiers_randonnee asked a trail by its name: the communes and places it passes, the ONF trails around it with their
 * state on the map, the ONF's reception areas near it. Computed from the trace, the gazetteer, the distances between
 * trails (traces/voisins.ts) and the ONF's map, never written by hand.
 */
import { distanceKm } from "../geo.js";
import { communeAt, normalize, placesNear } from "../places/resolve.js";
import * as traces from "../providers/traces.js";
import * as aires from "../traces/aires.js";
import { voisins } from "../traces/voisins.js";

/** The state of the bundle's trails on one map of the ONF: the slugs closed, those without a state, the names gone. */
export interface EtatsCarte {
  fermes?: string[];
  en_partie?: string[];
  sans_etat?: string[];
  hors: Record<string, unknown>;
}

/** A point of a trace: longitude, latitude and, when the IGN gave it, altitude. */
export type Pt = [number, number] | [number, number, number];

/** Points of a trace's sections about every `km`, their ends kept, with their altitude when they have one. */
export function every(sections: { points: Pt[] }[], km = 0.5): Pt[] {
  const out: Pt[] = [];
  for (const s of sections) {
    let last: Pt | undefined;
    s.points.forEach((x, i) => {
      if (!last || i === s.points.length - 1 || distanceKm(last[0], last[1], x[0], x[1]) >= km) {
        last = x;
        const at: [number, number] = [Math.round(x[0] * 1e5) / 1e5, Math.round(x[1] * 1e5) / 1e5];
        out.push(x[2] != null ? [...at, x[2]] : at);
      }
    });
  }
  return out;
}

/** A trace's climb, descent and altitudes, from the one series its profile is drawn from; `casse` when it cannot be told. */
export interface Relief {
  dplus: number;
  dmoins: number;
  alt_min: number;
  alt_max: number;
  /** Why its figures are not said: a gap between two of its sections, a jump between two points, a kilometre too steep. */
  casse?: "écart" | "saut" | "pente";
}

// Climb and descent count from one turning point to the next once past this, as traces.measure does.
const STEP_M = 10;
/** Two sections further apart than this are not one walk: its profile would join them by a straight line. */
export const ECART_MAX_KM = 0.2;
/** A jump between two neighbouring points: more than this many metres, steeper than 100 %. */
const SAUT_M = 50;
/** No trail of the ONF climbs more than this on average over a kilometre: a trace steeper is broken (the Cage aux Lions said 184 %). */
export const PENTE_MAX = 0.6;

/**
 * The relief of a trace's sections end to end (traces.enChaine), from every point with an altitude: climb minus descent is
 * its arrival minus its start, within STEP_M. `undefined` without two altitudes.
 */
export function reliefOf(pieces: traces.Point[][], ecarts_km: number[] = []): Relief | undefined {
  const pts: { km: number; ele: number }[] = [];
  let km = 0;
  let prev: traces.Point | undefined;
  for (const p of pieces) {
    for (const x of p) {
      if (prev) km += distanceKm(prev.lon, prev.lat, x.lon, x.lat);
      prev = x;
      if (x.ele != null) pts.push({ km, ele: x.ele });
    }
  }
  if (pts.length < 2) return undefined;
  let up = 0;
  let down = 0;
  let ref = pts[0].ele;
  for (const { ele } of pts) {
    if (ele - ref >= STEP_M) (up += ele - ref), (ref = ele);
    else if (ref - ele >= STEP_M) (down += ref - ele), (ref = ele);
  }
  const eles = pts.map((x) => x.ele);
  const out: Relief = { dplus: Math.round(up), dmoins: Math.round(down), alt_min: Math.round(Math.min(...eles)), alt_max: Math.round(Math.max(...eles)) };
  if (ecarts_km.some((e) => e > ECART_MAX_KM)) return { ...out, casse: "écart" };
  for (let i = 1; i < pts.length; i++) {
    const dz = Math.abs(pts[i].ele - pts[i - 1].ele);
    if (dz > SAUT_M && dz > (pts[i].km - pts[i - 1].km) * 1000) return { ...out, casse: "saut" };
  }
  let j = 0;
  for (let i = 0; i < pts.length; i++) {
    while (j < pts.length && pts[j].km - pts[i].km < 1) j++;
    if (j >= pts.length) break;
    if (Math.abs(pts[j].ele - pts[i].ele) / ((pts[j].km - pts[i].km) * 1000) > PENTE_MAX) return { ...out, casse: "pente" };
  }
  return out;
}

/** The gaps between a hike's pieces, in their order (OpenStreetMap's): its portions point into them, they are not reordered. */
export const ecartsOf = (pieces: traces.Point[][]) =>
  pieces.slice(1).map((p, i) => {
    const a = pieces[i][pieces[i].length - 1];
    return a && p[0] ? distanceKm(a.lon, a.lat, p[0].lon, p[0].lat) : 0;
  });

const RELIEFS = new Map<string, Relief | undefined>();
/** A hike's relief, from its pieces of the bundle: the same for its page and the tool, computed once. */
export function reliefRandonnee(r: traces.Randonnee): Relief | undefined {
  if (!RELIEFS.has(r.slug)) {
    const pieces = traces.routePieces(r);
    RELIEFS.set(r.slug, reliefOf(pieces, ecartsOf(pieces)));
  }
  return RELIEFS.get(r.slug);
}

/**
 * A hike's figures as its page says them (web/data.ts buildRoute) and the tool gives them: those of its relief, none
 * when its pieces are broken, else the bundle's.
 */
export function chiffresRandonnee(r: traces.Randonnee): { dplus?: number; dmoins?: number; alt_min?: number; alt_max?: number; profil_casse?: Relief["casse"] } {
  const x = reliefRandonnee(r);
  if (!x) return { dplus: r.dplus, dmoins: r.dmoins, alt_min: r.alt_min, alt_max: r.alt_max };
  return x.casse ? { profil_casse: x.casse } : { dplus: x.dplus, dmoins: x.dmoins, alt_min: x.alt_min, alt_max: x.alt_max };
}

/** What the copy keeps of a trace's surroundings (web/data.ts buildTrail, buildRoute; the tool for a trail asked by its name). */
export interface Parcours {
  /** The communes it passes, in its order. */
  communes: string[];
  /** The places of the gazetteer it passes near (LIEUX_KM, LIEUX_ALT_M), in its order, at most LIEUX_MAX, with their altitude. */
  lieux: { nom: string; alt?: number }[];
  /**
   * The ONF trails, open or closed on the same map, within AUTOUR_KM of the trace, the nearest first, at most AUTOUR_MAX;
   * missing when the map's index was not read.
   */
  autour?: { nom: string; slug: string; km: number; etat: "ouvert" | "fermé" | "en partie fermé" }[];
  /** How many there are within AUTOUR_KM, and how many of them closed, the list being cut. */
  autour_nombre?: number;
  autour_fermes?: number;
  autour_en_partie?: number;
  /** The ONF's reception areas within AIRES_KM, the nearest first, at most AIRES_MAX. */
  aires: { nom: string; km: number }[];
}

export const LIEUX_KM = 0.3;
const LIEUX_MAX = 6;
/** A place one passes near is about at the trail's height: not the ridge 500 m above nor the river 500 m below. */
export const LIEUX_ALT_M = 150;
/** As far as scripts/build-voisins.py looks. */
export const AUTOUR_KM = 2;
const AUTOUR_MAX = 12;
/** As the tool says the areas along a trail asked by its name (tools/sentiers.ts). */
export const AIRES_KM = 0.3;
const AIRES_MAX = 5;
// Places a trail does not « pass near » in words: a commune is said apart, roads and buildings are not where one walks;
// the gazetteer's « site » mixes museums with lodgings and people's names (« Chez Louise Yolande »).
const NOT_PLACES = new Set(["commune", "route", "equipement", "aeroport", "port", "site"]);
// Lodgings and shops, whatever their type, and trails: another trail is said in « the trails around ».
// The ONF's reception areas are said apart, with their distance.
const NOT_NAMES = /^(?:g[iî]te|camping|chez|auberge|h[oô]tel|restaurant|snack|boutique|[ée]picerie|chambres? d|table d.h[oô]te|sentier|chemin|piste|boucle|variante|acc[eè]s|route forest|aire d.accueil|aire de pique|parking)\b/i;
const TRAIL_NAMES = new Set(Object.keys(traces.SENTIERS).map((n) => normalize(n)));

/** A name without its article nor its accents, to tell « Nez de Bœuf » and « Le Nez de Bœuf », « Îlet » and « Ilet » one place. */
const bare = (s: string) => normalize(s).replace(/^(le|la|les|l) /, "");

/** One letter apart, for names of 8 letters or more: « Ilet Cambourg » and « Îlet Cambour », two spellings of one place. */
function presque(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 8 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  // One letter changed, added or removed at the first difference, the rest the same.
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}

/**
 * The places of the gazetteer a trace passes near, in its order: within LIEUX_KM of it and LIEUX_ALT_M of its altitude
 * there, each at the point of the trace it is nearest to, the nearest LIEUX_MAX. A place or a point without an altitude
 * is not said: near on the map is not near on foot.
 */
function lieuxOf(points: Pt[], nom: string): Parcours["lieux"] {
  const own = bare(nom);
  const best: { k: string; nom: string; alt: number; i: number; km: number }[] = [];
  points.forEach(([lon, lat, ele], i) => {
    if (ele == null) return;
    for (const p of placesNear(lon, lat, LIEUX_KM)) {
      if (NOT_PLACES.has(p.type) || NOT_NAMES.test(p.nom) || TRAIL_NAMES.has(normalize(p.nom)) || p.altitude_m == null) continue;
      if (Math.abs(p.altitude_m - ele) > LIEUX_ALT_M) continue;
      const k = bare(p.nom);
      // The trail's own name says it already (« Sentier du Piton des Neiges » and the summit), in another spelling too
      // (« Ilet Alcide » beside the Sentier d'Ilet Alcipe).
      if (!k || own.includes(k) || [-1, 0, 1].some((e) => [...own].some((_, a) => presque(own.slice(a, a + k.length + e), k)))) continue;
      const km = distanceKm(lon, lat, p.lon, p.lat);
      const had = best.findIndex((x) => presque(x.k, k));
      if (had < 0) best.push({ k, nom: p.nom, alt: p.altitude_m, i, km });
      else if (km < best[had].km) best[had] = { k: best[had].k, nom: best[had].nom, alt: best[had].alt, i, km };
    }
  });
  return best.sort((x, y) => x.km - y.km).slice(0, LIEUX_MAX).sort((x, y) => x.i - y.i).map((x) => ({ nom: x.nom, alt: Math.round(x.alt) }));
}

/**
 * The ONF trails around a trail (traces/voisins.ts), with their state on the map of the index: closed, open, or left
 * out when the map lists them without a state or no longer lists them.
 */
function autourOf(slug: string, index: EtatsCarte & { fermes: string[]; sans_etat: string[] }) {
  const fermes = new Set(index.fermes);
  const enPartie = new Set(index.en_partie);
  const sans = new Set(index.sans_etat);
  const horsSlugs = new Set(Object.keys(index.hors).map((n) => traces.SENTIERS[n]?.slug));
  const near = voisins(slug)
    .filter((v) => v.km <= AUTOUR_KM && !sans.has(v.slug) && !horsSlugs.has(v.slug) && traces.sentier(v.slug))
    .map((v) => ({ nom: traces.sentier(v.slug)!.nom, slug: v.slug, km: v.km, etat: fermes.has(v.slug) ? ("fermé" as const) : enPartie.has(v.slug) ? ("en partie fermé" as const) : ("ouvert" as const) }));
  return { autour: near.slice(0, AUTOUR_MAX), autour_nombre: near.length, autour_fermes: near.filter((x) => x.etat === "fermé").length, autour_en_partie: near.filter((x) => x.etat === "en partie fermé").length };
}

/**
 * A trace's surroundings, for its copy. `lines`: its sections, longitude and latitude; `slug`: an ONF trail's
 * slug, whose neighbours are the trails around (a hike has none); `index`: the ONF map's index, without which they are not said.
 */
export function parcoursOf(lines: Pt[][], nom: string, slug?: string, index?: EtatsCarte | null): Parcours {
  const sections = lines.filter((l) => l.length).map((p) => ({ points: p }));
  // Every 250 m: a commune crossed for less than that is not said; every 100 m, a place 300 m away is not missed.
  const points = every(sections, 0.25);
  const communes = [...new Set(points.map(([lon, lat]) => communeAt(lon, lat)).filter(Boolean))];
  return {
    communes,
    lieux: lieuxOf(every(sections, 0.1), nom),
    // An index built before the states were kept in it: the trails around are not said.
    ...(slug && index?.fermes && index.en_partie && index.sans_etat ? autourOf(slug, { ...index, fermes: index.fermes, sans_etat: index.sans_etat }) : {}),
    aires: aires.along(points.map(([lon, lat]) => [lon, lat] as [number, number]), AIRES_KM).slice(0, AIRES_MAX).map((x) => ({ nom: x.nom, km: x.distance_km })),
  };
}
