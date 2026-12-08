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

/** Points of a trace's sections about every `km`, their ends kept. */
export function every(sections: { points: [number, number][] }[], km = 0.5): [number, number][] {
  const out: [number, number][] = [];
  for (const s of sections) {
    let last: [number, number] | undefined;
    s.points.forEach((x, i) => {
      if (!last || i === s.points.length - 1 || distanceKm(last[0], last[1], x[0], x[1]) >= km) {
        last = x;
        out.push([Math.round(x[0] * 1e5) / 1e5, Math.round(x[1] * 1e5) / 1e5]);
      }
    });
  }
  return out;
}

/** What the copy keeps of a trace's surroundings (web/data.ts buildTrail, buildRoute; the tool for a trail asked by its name). */
export interface Parcours {
  /** The communes it passes, in its order. */
  communes: string[];
  /** The places of the gazetteer it passes near (LIEUX_KM), in its order, at most LIEUX_MAX, with their altitude when known. */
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

export const LIEUX_KM = 1;
const LIEUX_MAX = 10;
/** As far as scripts/build-voisins.py looks. */
export const AUTOUR_KM = 2;
const AUTOUR_MAX = 12;
/** As the tool says the areas along a trail asked by its name (tools/sentiers.ts). */
export const AIRES_KM = 0.3;
const AIRES_MAX = 5;
// Places a trail does not « pass near » in words: a commune is said apart, roads and buildings are not where one walks.
const NOT_PLACES = new Set(["commune", "route", "equipement", "aeroport", "port"]);

/** A name without its article, to tell « Nez de Bœuf » and « Le Nez de Bœuf » one place. */
const bare = (s: string) => normalize(s).replace(/^(le|la|les|l) /, "");

/** The places of the gazetteer near a trace, in its order: each at the first point of the trace it is nearest to. */
function lieuxOf(points: [number, number][], nom: string): Parcours["lieux"] {
  const own = bare(nom);
  const best = new Map<string, { nom: string; alt: number | null; i: number; km: number }>();
  points.forEach(([lon, lat], i) => {
    for (const p of placesNear(lon, lat, LIEUX_KM)) {
      if (NOT_PLACES.has(p.type)) continue;
      const k = bare(p.nom);
      // The trail's own name says it already (« Sentier du Piton des Neiges » and the summit).
      if (!k || own.includes(k)) continue;
      const km = distanceKm(lon, lat, p.lon, p.lat);
      const had = best.get(k);
      if (!had || km < had.km) best.set(k, { nom: p.nom, alt: p.altitude_m, i, km });
    }
  });
  return [...best.values()].sort((x, y) => x.km - y.km).slice(0, LIEUX_MAX).sort((x, y) => x.i - y.i).map((x) => (x.alt != null ? { nom: x.nom, alt: Math.round(x.alt) } : { nom: x.nom }));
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
export function parcoursOf(lines: [number, number][][], nom: string, slug?: string, index?: EtatsCarte | null): Parcours {
  // Every 250 m: a commune crossed for less than that is not said, a place 1 km away is not missed.
  const points = every(lines.filter((l) => l.length).map((p) => ({ points: p })), 0.25);
  const communes = [...new Set(points.map(([lon, lat]) => communeAt(lon, lat)).filter(Boolean))];
  return {
    communes,
    lieux: lieuxOf(points, nom),
    // An index built before the states were kept in it: the trails around are not said.
    ...(slug && index?.fermes && index.en_partie && index.sans_etat ? autourOf(slug, { ...index, fermes: index.fermes, sans_etat: index.sans_etat }) : {}),
    aires: aires.along(points, AIRES_KM).slice(0, AIRES_MAX).map((x) => ({ nom: x.nom, km: x.distance_km })),
  };
}
