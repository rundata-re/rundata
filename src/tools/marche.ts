/**
 * How one walks an ONF trail, for its figures and its profile. The ONF gives a trail's sections in no order, draws some of
 * them twice, and draws variants and loops under one name: end to end as they come, La Nouvelle - Maison Laclos was 7,4 km
 * for a walk of 3,7 km (01/01/2027). What each trail is (`cas`) comes from scripts/formes.py, its ends from
 * src/traces/bouts.json; the walk is taken from the ONF's lines of the day, by the same rule as scripts/formes.py `across`.
 * Used by the trail's page and GPX (web/data.ts), the tool (tools/sentiers.ts) and the bundle (scripts/relief-sentiers.ts).
 */
import { distanceKm } from "../geo.js";
import { type CasSentier, enChaine, type Point, type SentierStats } from "../providers/traces.js";
import { boutsSentier } from "../traces/bouts.js";
import { type Relief, reliefOf } from "./parcours.js";

/** As scripts/formes.py: an end this close to a line is on it; a loose end this close to a point is joined to it. */
const JOINT_M = 2;
const TROU_M = 30;
/** An end of the bundle farther than this from the lines read today: the ONF drew the trail again. */
const MEME_M = 50;

const metres = (a: Point, b: Point) => distanceKm(a.lon, a.lat, b.lon, b.lat) * 1000;
const cle = (p: Point) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`;

/** Where p falls on the segment a-b, from 0 to 1, and how far from it in metres. */
function surSegment(p: Point, a: Point, b: Point): { t: number; m: number } {
  const k = Math.cos((p.lat * Math.PI) / 180);
  const dx = (b.lon - a.lon) * k;
  const dy = b.lat - a.lat;
  const n = dx * dx + dy * dy;
  const t = n ? Math.max(0, Math.min(1, ((p.lon - a.lon) * k * dx + (p.lat - a.lat) * dy) / n)) : 0;
  return { t, m: metres(p, { lon: a.lon + (b.lon - a.lon) * t, lat: a.lat + (b.lat - a.lat) * t }) };
}

/** The shortest way from one end to the other by the trail's own sections; `undefined` when they no longer lead there. */
export function dUnBoutALAutre(sections: Point[][], de: { lon: number; lat: number }, a: { lon: number; lat: number }): Point[] | undefined {
  const points = new Map<string, Point>();
  const voisins = new Map<string, Map<string, number>>();
  const noeud = (p: Point) => {
    const k = cle(p);
    const had = points.get(k);
    if (!had || (had.ele == null && p.ele != null)) points.set(k, p);
    if (!voisins.has(k)) voisins.set(k, new Map());
    return k;
  };
  const relie = (p: Point, q: Point) => {
    const [i, j] = [noeud(p), noeud(q)];
    if (i === j) return;
    const d = metres(p, q);
    voisins.get(i)!.set(j, d);
    voisins.get(j)!.set(i, d);
  };
  const ends = [...new Map(sections.flatMap((s) => [s[0], s[s.length - 1]]).map((p) => [cle(p), p])).values()];
  for (const s of sections) {
    // The end of a section on another's line, between two of its points: the line goes through it.
    const coupes = new Map<number, { t: number; p: Point }[]>();
    for (const e of ends) {
      let best = { i: -1, t: 0, m: Infinity };
      for (let i = 1; i < s.length; i++) {
        // About 200 m at most away in degrees: the rest is not looked at.
        if (Math.abs(s[i].lat - e.lat) > 0.01 || Math.abs(s[i].lon - e.lon) > 0.01) continue;
        const x = surSegment(e, s[i - 1], s[i]);
        if (x.m < best.m) best = { i, ...x };
      }
      if (best.m <= JOINT_M) coupes.set(best.i, [...(coupes.get(best.i) ?? []), { t: best.t, p: e }]);
    }
    for (let i = 1; i < s.length; i++) {
      const suite = [s[i - 1], ...(coupes.get(i) ?? []).sort((x, y) => x.t - y.t).map((x) => x.p), s[i]];
      for (let j = 1; j < suite.length; j++) relie(suite[j - 1], suite[j]);
    }
  }
  const proche = (x: { lon: number; lat: number }) => {
    let best = { k: "", m: Infinity };
    for (const [k, p] of points) {
      const m = metres(p, x);
      if (m < best.m) best = { k, m };
    }
    return best.m <= MEME_M ? best.k : undefined;
  };
  const [depart, arrivee] = [proche(de), proche(a)];
  if (!depart || !arrivee) return undefined;
  for (const k of [...voisins.keys()].filter((x) => voisins.get(x)!.size === 1 && x !== depart && x !== arrivee)) {
    for (const [j, p] of points) if (j !== k && !voisins.get(k)!.has(j) && metres(points.get(k)!, p) <= TROU_M) relie(points.get(k)!, p);
  }
  // Dijkstra, the nearest first from a sorted list: a trail has a few thousand points, one neighbour or two each.
  const loin = new Map([[depart, 0]]);
  const par = new Map<string, string>();
  const faits = new Set<string>();
  const file = [{ k: depart, d: 0 }];
  while (file.length) {
    const { k } = file.shift()!;
    if (k === arrivee) break;
    if (faits.has(k)) continue;
    faits.add(k);
    for (const [j, w] of voisins.get(k)!) {
      const d = loin.get(k)! + w;
      if (d >= (loin.get(j) ?? Infinity)) continue;
      loin.set(j, d);
      par.set(j, k);
      const at = file.findIndex((x) => x.d > d);
      file.splice(at < 0 ? file.length : at, 0, { k: j, d });
    }
  }
  if (!loin.has(arrivee)) return undefined;
  const out = [arrivee];
  while (out[0] !== depart) out.unshift(par.get(out[0])!);
  return out.map((k) => points.get(k)!);
}

export interface Marche<T> {
  /** Every section, in order, for the map and the GPX. */
  troncons: T[];
  /** What the profile and the figures follow: one walk from end to end, or the sections end to end. */
  pieces: Point[][];
  /** `casse: "parcours"`: no single walk, its altitudes only. */
  relief?: Relief;
}

/** `bouts`: the two ends of a trail walked from one to the other (forme « simple »). */
export function marcher<T extends { points: Point[] }>(troncons: T[], cas?: CasSentier, bouts?: { lon: number; lat: number }[]): Marche<T> {
  const { chaine, ecarts_km } = enChaine(troncons, troncons[0]?.points[0]);
  const pieces = chaine.map((x) => x.points);
  const relief = reliefOf(pieces, ecarts_km);
  if (cas === "boucle" || cas === "reseau" || cas === "bout") return { troncons: chaine, pieces, relief: relief && { ...relief, casse: "parcours" } };
  const sections = pieces.filter((p) => p.length > 1);
  const marche = sections.length > 1 && bouts?.length === 2 ? dUnBoutALAutre(sections, bouts[0], bouts[1]) : undefined;
  if (!marche) return { troncons: chaine, pieces, relief };
  // From its lower end, as enChaine; the map's first section starts there too (its dot).
  const [x, y] = [marche[0].ele, marche[marche.length - 1].ele];
  if (x != null && y != null && y < x) marche.reverse();
  const first = chaine.findIndex((t) => [t.points[0], t.points[t.points.length - 1]].some((p) => cle(p) === cle(marche[0])));
  if (first > 0 || (first === 0 && cle(chaine[0].points[0]) !== cle(marche[0]))) {
    const [t] = chaine.splice(first, 1);
    chaine.unshift(cle(t.points[0]) === cle(marche[0]) ? t : { ...t, points: [...t.points].reverse() });
  }
  return { troncons: chaine, pieces: [marche], relief: reliefOf([marche]) };
}

/** An ONF trail's sections as one walks them, and their relief: its profile and its figures come from this one series. */
export function marcheOnf<T extends { points: Point[] }>(t: Pick<SentierStats, "slug" | "cas">, troncons: T[]): Marche<T> {
  const b = boutsSentier(t.slug);
  return marcher(troncons, t.cas, b?.forme === "simple" ? b.bouts : undefined);
}

/** What the figures of a trail count or leave out, in the reviewed words (01/01/2027), for its page and the tool. */
export function chiffresDits(t: { cas?: CasSentier; dplus?: number }): string | undefined {
  const sans = "la longueur compte tous ses tronçons, une seule fois chacun. rundata.re ne donne ni montée ni profil.";
  if (t.cas === "variante") return "Ces chiffres vont d'un bout à l'autre par le chemin le plus court. L'ONF dessine aussi une variante.";
  if (t.cas === "boucle") return `Ce sentier a une boucle en chemin\u00a0: ${sans}`;
  if (t.cas === "reseau") return `Ce sentier n'a pas un parcours unique\u00a0: ${sans}`;
  if (t.cas === "bout") return "La carte de l'ONF en dessine moins de 50\u00a0m\u00a0: rundata.re ne donne ni longueur, ni dénivelé, ni profil.";
  if (t.cas === "raquette") return `La longueur${t.dplus != null ? ", la montée et la descente comptent" : " compte"} une seule fois la partie commune à l'aller et au retour.`;
  return undefined;
}
