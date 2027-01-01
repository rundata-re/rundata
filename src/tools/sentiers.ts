import type { Cache } from "../cache.js";
import { distanceKm } from "../geo.js";
import { communeAt, normalize, resolvePlace } from "../places/resolve.js";
import * as feux from "../providers/feux.js";
import * as onf from "../providers/sentiers.js";
import * as traces from "../providers/traces.js";
import * as aires from "../traces/aires.js";
import { type Bouts, carteBout, nomBout, reperesBout, retourDit, type VoieDite } from "./bouts.js";
import { AIRES_KM, AUTOUR_KM, chiffresRandonnee, kmRandonnee, LIEUX_KM, type Parcours, parcoursOf, type Pt, type Relief } from "./parcours.js";
import { chiffresDits, marcheOnf } from "./marche.js";
import { secteurNamed } from "../traces/secteurs.js";
import * as canyons from "../vie/canyons.js";
import * as marmailles from "../vie/marmailles.js";
import { why } from "../types.js";
import * as fire from "./feux.js";
import { a, credits, de, enTableauxOutil, entreGuillemets, nombre, notFound, placeBlock, text } from "./format.js";

const NEAR_KM = 4;
// A fire this close to the place asked is said first.
const FIRE_KM = 10;
const NAMED_MAX = 8;
// The open trails of a zone said in the answer: Mafate has 58, 11 KB of a 20 KB answer. The closed ones are all said.
const OPEN_MAX = 10;
const ROUTES_MAX = 10;
/** Where the traces and the trails' pages are served. */
export const SITE_URL = "https://rundata.re";
// The cirques have no single point: a question about one takes the trails of its sector, as its page does
// (/randonnees/mafate); the point and the distance, for the ONF's reception areas around it.
const CIRQUES: Record<string, { nom: string; secteur: string; lon: number; lat: number; km: number }> = {
  mafate: { nom: "le cirque de Mafate", secteur: "Mafate", lon: 55.43, lat: -21.055, km: 6 },
  cilaos: { nom: "le cirque de Cilaos", secteur: "Cilaos", lon: 55.475, lat: -21.13, km: 6 },
  salazie: { nom: "le cirque de Salazie", secteur: "Salazie", lon: 55.515, lat: -21.05, km: 7 },
};
const STOP = new Set(["sentier", "sentiers", "chemin", "route", "routes", "forestiere", "forestieres", "de", "des", "du", "la", "le", "les", "l", "d", "a", "au", "aux", "par", "et", "ferme", "fermes", "ouvert", "ouverts", "randonnee", "randonnees", "rando", "randos", "est", "il", "ce", "trace", "traces", "gps", "gpx", "itineraire", "parcours"]);

/** What a hiker may ask for: a length, a climb. */
export interface Filtre {
  longueur_min_km?: number;
  longueur_max_km?: number;
  denivele_max_m?: number;
}
/**
 * The dénivelé a filter compares: the bigger of the two. A trace runs the way it was drawn, not the way it is walked: the
 * ONF draws the Sentier de la Roche Écrite downhill (0 m up, 1 131 m down), and walked up it climbs 1 131 m.
 */
export const climb = (x: { dplus?: number; dmoins?: number }) => (x.dplus == null ? undefined : Math.max(x.dplus, x.dmoins ?? 0));

/**
 * The relief in words: the positive dénivelé of a trace that climbs at least as much as it goes down; else its lowest and
 * highest altitudes, which hold either way (« 0 m de dénivelé positif » would read as a flat walk).
 */
export function relief(x: { dplus?: number; dmoins?: number; alt_min?: number; alt_max?: number }): string | undefined {
  if (x.dplus == null) return undefined;
  // The page's number format (09/12/2026): « 1 926 m », never « 1926 m ».
  if ((x.dmoins ?? 0) <= x.dplus) return `${nombre(x.dplus)}\u00a0m de dénivelé positif`;
  return x.alt_min != null && x.alt_max != null ? `de ${nombre(x.alt_min)} à ${nombre(x.alt_max)}\u00a0m d'altitude` : `${nombre(x.dmoins ?? 0)}\u00a0m de dénivelé négatif`;
}

const filtering = (f?: Filtre): f is Filtre => !!f && (f.longueur_min_km != null || f.longueur_max_km != null || f.denivele_max_m != null);
/** `dp`: the trace's climb(). A length not known (0 km, a « bout ») passes no length filter. */
export const fits = (f: Filtre | undefined, km: number, dp?: number) =>
  !filtering(f) ||
  ((f.longueur_min_km == null || (km > 0 && km >= f.longueur_min_km)) && (f.longueur_max_km == null || (km > 0 && km <= f.longueur_max_km)) && (f.denivele_max_m == null || (dp != null && dp <= f.denivele_max_m)));
const PROPOSALS_MAX = 15;
// The ONF's reception areas said with a zone or a trail: the nearest, at most this many; along a trail, this close.
const AIRES_MAX = 10;
// The same distance as the page's « Le parcours en détail » (tools/parcours.ts).
const AIRES_TRAIL_KM = AIRES_KM;

/**
 * The hiking areas of the island, for a list of its trails: the three cirques, the volcano, then the rest by communes.
 * Mafate has no commune of its own (La Possession and Saint-Paul share it): a box inside their rims, leaving out the
 * Maïdo and Grand Bord side and Dos d'Âne. Approximate, from the middle of each trail.
 */
/**
 * The sectors of the hikes, in the order of the pages (src/traces/secteurs.ts). A trail's or a route's is computed when
 * the traces are built (scripts/build-traces.py); for a point, `secteur` tells it from its commune, as near as it can.
 */
export const SECTEURS: { nom: string; communes?: string[] }[] = [
  { nom: "Mafate" },
  { nom: "Cilaos", communes: ["Cilaos"] },
  { nom: "Salazie", communes: ["Salazie"] },
  { nom: "Volcan" },
  { nom: "Hauts de l'Ouest", communes: ["Saint-Paul", "Le Port", "Les Trois-Bassins", "Saint-Leu", "Les Avirons", "L'Étang-Salé"] },
  { nom: "Nord", communes: ["Saint-Denis", "Sainte-Marie", "Sainte-Suzanne", "La Possession"] },
  { nom: "Est", communes: ["Saint-André", "Bras-Panon", "Saint-Benoît", "La Plaine-des-Palmistes"] },
  { nom: "Sud", communes: ["Saint-Pierre", "Petite-Île", "Le Tampon", "Entre-Deux", "Saint-Louis", "Saint-Joseph"] },
  { nom: "Sud sauvage", communes: ["Sainte-Rose", "Saint-Philippe"] },
  { nom: "Littoral" },
];
const FOURNAISE = { lon: 55.7083, lat: -21.2444, km: 9 };

export function secteur(lon: number, lat: number): { secteur: string; commune: string } {
  const commune = communeAt(lon, lat);
  const mafate = (commune === "La Possession" || commune === "Saint-Paul") && lon >= 55.39 && lat >= -21.105 && lat <= -20.995 && !(lon < 55.4 && lat < -21.075);
  if (mafate) return { secteur: "Mafate", commune };
  if (commune !== "Cilaos" && commune !== "Salazie" && distanceKm(lon, lat, FOURNAISE.lon, FOURNAISE.lat) <= FOURNAISE.km) return { secteur: "Volcan", commune };
  return { secteur: SECTEURS.find((x) => x.communes?.includes(commune))?.nom ?? "Hauts de l'Ouest", commune };
}

/** An ONF trail's sector: the one computed with the traces, else the one of a point of it. */
export const trailSecteur = (nom: string, at?: [number, number]) => traces.SENTIERS[nom]?.secteur ?? (at ? secteur(...at).secteur : undefined);

const unique = (l: string[]) => [...new Set(l)];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const words = (s: string) => normalize(s).split(" ").filter((t) => t.length > 1 && !STOP.has(t));
/**
 * The words of a trail's or hike's name, singular and plural alike (« Margosier » finds the « Boucle des Margosiers »,
 * asked on 12/12/2026 and not found): a final s or x dropped from a word of four letters or more, on both sides.
 */
const keys = (s: string) => words(s).map((t) => (t.length > 3 ? t.replace(/[sx]$/, "") : t));
const day = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

const mid = (s: { points: [number, number][] }) => s.points[Math.floor(s.points.length / 2)];

/** A trail of the bundle the ONF's map of the day no longer lists, said as such (horsCarte). */
export interface HorsCarte {
  texte: string;
  carte_officielle: string;
  /** A deviation's main trail, and its state on the same map. */
  principal?: { sentier: string; etat: string; cause?: string; precision?: string; page: string };
}

/**
 * A trail of the bundle the ONF's map read no longer lists: neither open nor closed, said with the map's day and the
 * official map, and for a deviation its main trail and that one's state (24/11/2026: the Trou de Fer's deviation by
 * the RF Fleurs Jaunes, gone from the map while the Trou de Fer was closed, its page still « Ouvert d'après la carte de
 * l'ONF du 23/11 » from the trace kept; rule 3, never « ouvert » by deduction). Undefined when the map lists it.
 */
export function horsCarte(nom: string, t: { onf: string[] }, carte: onf.Carte): HorsCarte | undefined {
  const names = new Set(carte.sentiers.map((s) => s.nom));
  if (t.onf.some((n) => names.has(n))) return undefined;
  const t0 = carte.mise_a_jour ? Date.parse(carte.mise_a_jour) : NaN;
  const jour = Number.isFinite(t0) ? ` du ${new Date(t0 + 4 * 3600_000).toISOString().slice(5, 10).split("-").reverse().join("/")}` : "";
  const main = /^(.+?)\s+[-–]\s+d[ée]viation\b/i.exec(nom)?.[1];
  const m = main ? traces.SENTIERS[main] : undefined;
  let principal: HorsCarte["principal"];
  if (main && m) {
    const segs = carte.sentiers.filter((s) => m.onf.includes(s.nom));
    const shut = segs.find((s) => s.statut === "fermé");
    const etat = shut ? "fermé" : segs.some((s) => s.statut === "ouvert") ? "ouvert" : segs.length ? "hors gestion ONF" : "absent de la carte";
    principal = { sentier: main, etat, cause: shut?.cause, precision: shut?.info, page: `${SITE_URL}/sentiers/${m.slug}` };
  }
  const dePrincipal = principal
    ? ` C'est une déviation du ${principal.sentier}, ${principal.etat} d'après la même carte${principal.cause ? `\u00a0: ${principal.cause}` : ""}.`
    : "";
  return {
    texte: `${nom} n'est plus sur la carte de l'ONF${jour}\u00a0: son état n'est pas connu ici, ni ouvert ni fermé.${dePrincipal} Voir la carte officielle de l'ONF avant de partir.`,
    carte_officielle: onf.SOURCE.url,
    ...(principal ? { principal } : {}),
  };
}

export interface Recouvert { par: { nom: string; m: number }; cause?: string; info?: string }

/**
 * What a trail's page takes from the ONF's whole map (onf.KEY, 97 Ko on 25/11/2026, read 1 234 times in 24 h by the
 * pages /sentiers/<un sentier>): the map's date, when it was read, and the bundle's trails it no longer lists. Each page
 * reads its own trail on its own (providers/traces.ts `traceOnf`).
 */
export interface RepereCarte {
  mise_a_jour?: string;
  /** When the map it was taken from was read (ISO): the page says this one, never when this index was built. */
  lue: string;
  /** By the trail's name in the bundle, those off the map (`horsCarte`). */
  hors: Record<string, HorsCarte>;
  /**
   * The slugs of the bundle's trails closed on the same map (no section of them open), closed in part (a section closed,
   * another open: « en partie fermé », as their own page says it), and listed without a state (outside the ONF's
   * management): what « the trails around » of a trail's page says of each (tools/parcours.ts), the others on the map
   * being open. About 2 Ko. Missing from an index built before them.
   */
  fermes?: string[];
  en_partie?: string[];
  sans_etat?: string[];
  /** The forest roads closed to traffic, by name: for the roads at a trail's ends (tools/bouts.ts). Missing from an index built before. */
  routes_fermees?: string[];
  /** By slug, the closed sections of other trails drawn on it (onf.avecRecouvrements). Missing from an index built before. */
  recouverts?: Record<string, Recouvert[]>;
  /** By slug, what has no state of a trail open elsewhere (onf.restesDe). Missing from an index built before. */
  restes?: Record<string, onf.Reste>;
}

const voieOut = (v: VoieDite) => ({ nom: v.nom, etat: v.etat, page: v.slug ? `${SITE_URL}/sentiers/${v.slug}` : undefined });
/** A trail's two ends, as its page says them (tools/bouts.ts). */
function boutsOut(b: Bouts) {
  return {
    forme: retourDit(b),
    points: b.bouts.map((x, i) => ({ bout: nomBout(b, i), lat: x.lat, lon: x.lon, altitude_m: x.alt, rejoint: x.touche.length ? x.touche.map(voieOut) : undefined, a_cote: reperesBout(x).join(", ") || undefined, carte: carteBout(x) })),
  };
}

/**
 * « Le parcours en détail » of a trail's page, for the tool (tools/parcours.ts, the same function): the communes and
 * places it passes, the ONF trails around it with their state on the same map. Its reception areas are `aires_accueil`.
 */
function parcoursOut(p: Parcours) {
  return {
    ...(p.bouts && { bouts: boutsOut(p.bouts) }),
    communes: p.communes,
    lieux_proches: { a_moins_de_km: LIEUX_KM, lieux: p.lieux.map((x) => (x.alt != null ? { nom: x.nom, altitude_m: x.alt } : { nom: x.nom })) },
    ...(p.autour && { sentiers_autour: { a_moins_de_km: AUTOUR_KM, nombre: p.autour_nombre, fermes: p.autour_fermes, en_partie_fermes: p.autour_en_partie, ouverts_en_partie: p.autour_ouverts_en_partie, plus_proches: p.autour.map((x) => ({ sentier: x.nom, distance_km: x.km, etat: x.etat, page: `${SITE_URL}/sentiers/${x.slug}` })) } }),
  };
}

export const REPERE_KEY = "onf:sentiers:repere";
// Built from the map in this data center's cache, which the scheduled event refreshes every hour: a trail gone from
// the map is said off it within 30 minutes of the map that says so, and the date given is the map's own.
const REPERE_FRESH_SECONDS = 30 * 60;

export function repereOf(carte: onf.Carte, lue: Date): RepereCarte {
  const hors: Record<string, HorsCarte> = {};
  for (const [nom, t] of Object.entries(traces.SENTIERS)) {
    const h = horsCarte(nom, t, carte);
    if (h) hors[nom] = h;
  }
  const fermes: string[] = [];
  const enPartie: string[] = [];
  const sansEtat: string[] = [];
  const recouverts: Record<string, Recouvert[]> = {};
  const restes: Record<string, onf.Reste> = {};
  for (const t of Object.values(traces.SENTIERS)) {
    const segs = carte.sentiers.filter((s) => t.onf.includes(s.nom));
    const open = segs.some((s) => s.statut === "ouvert");
    const sur = segs.flatMap((s): Recouvert[] => (s.par ? [{ par: { nom: s.par.nom, m: s.par.m }, cause: s.cause, info: s.info }] : []));
    if (sur.length) recouverts[t.slug] = sur;
    const reste = t.onf.map((n) => carte.restes?.[n]).find(Boolean);
    if (reste) restes[t.slug] = { hors: Math.round(reste.hors), inconnu: Math.round(reste.inconnu) };
    if (segs.some((s) => s.statut === "fermé")) (onf.enPartieFerme(segs) ? enPartie : fermes).push(t.slug);
    else if (segs.length && !open) sansEtat.push(t.slug);
  }
  return { ...(carte.mise_a_jour && { mise_a_jour: carte.mise_a_jour }), lue: lue.toISOString(), hors, recouverts, restes, fermes, en_partie: enPartie, sans_etat: sansEtat, routes_fermees: unique(carte.routes.filter((r) => /interdit/i.test(r.circulation)).map((r) => r.nom)) };
}

/** The index of the ONF's map for the trails' pages, from this data center's copy of the map. */
export async function repere(cache: Cache) {
  return cache.get(REPERE_KEY, REPERE_FRESH_SECONDS, async () => {
    const read = await onf.carte(cache);
    return repereOf(read.value, read.fetchedAt);
  });
}

/**
 * The communes of a trail, given all its sections: those where the middle of one of them lies, in the sections' order. One
 * rule for the tool, the communes' pages and their feeds, and the closed trails by commune: a trail of the commune is said
 * whole, a section closed past its limit included (04/11/2026: the Piste DFCI de la Glacière, open in Les Trois-Bassins,
 * closed over 1,8 km past its limit, was said open there).
 */
export const communesOf = (sections: { points: [number, number][] }[]) => unique(sections.filter((s) => s.points.length).map((s) => communeAt(...mid(s))));

/**
 * Where a trail is, as the pages /randonnees and /randonnees/<secteur> rank it: by name, its sector computed with the
 * traces, else the one of the middle of its first section with points. One rule for the pages and the tool, which
 * counted Mafate's trails section by section (64 against the page's 62, 20/11/2026).
 */
export function trailPlace(nom: string, sections: { points: [number, number][] }[]): { secteur: string; commune: string } {
  const at = sections.find((x) => x.points.length);
  const m = at && mid(at);
  return { secteur: trailSecteur(nom, m) ?? "Hauts de l'Ouest", commune: m ? secteur(...m).commune : "" };
}

/** A trail's length as the pages say it: that of its trace, else the sum of its sections on the ONF's map. */
export const trailKm = (nom: string, sections: { longueur_km: number }[]) =>
  traces.SENTIERS[nom]?.km ?? Math.round(sections.reduce((t, x) => t + x.longueur_km, 0) * 10) / 10;

/** What a trail's length and climb count or leave out, beside them, as its page says it. */
const precision = (nom: string) => { const s = traces.SENTIERS[nom] && chiffresDits(traces.SENTIERS[nom]); return s ? { chiffres_precision: s } : {}; };

/** The hikes of a sector, as its page lists them: those mostly in it, then those crossing it, each by name. */
export function routesOfSecteur(nom: string): traces.Randonnee[] {
  const byName = [...traces.RANDONNEES].sort((x, y) => x.nom.localeCompare(y.nom, "fr"));
  return [...byName.filter((r) => r.secteur === nom), ...byName.filter((r) => r.secteur !== nom && r.secteurs?.includes(nom))];
}

/** Distance from a point to the nearest point of a trail, in km. */
function near(s: onf.Sentier | onf.Route, lon: number, lat: number): number {
  let best = Infinity;
  for (const [x, y] of s.points) best = Math.min(best, distanceKm(lon, lat, x, y));
  return best;
}

/** The trails whose name holds every word of the question that is not filler (« Roche Plate » → 4 trails). */
export function trailsNamed(sentiers: onf.Sentier[], asked: string): onf.Sentier[] {
  const q = keys(asked);
  if (!q.length) return [];
  return sentiers.filter((s) => {
    const own = new Set(keys(s.nom));
    return q.every((t) => own.has(t));
  });
}

/** Where an ONF trail's page and GPS trace are, with its climb, from the bundle. */
function trailTrace(nom: string) {
  const t = traces.SENTIERS[nom];
  if (!t) return {};
  return {
    denivele_positif_m: t.dplus,
    denivele_negatif_m: t.dmoins,
    altitude_max_m: t.alt_max,
    trace_gpx: `${SITE_URL}/sentiers/${t.slug}.gpx`,
    page: `${SITE_URL}/sentiers/${t.slug}`,
  };
}

/** What a row of a trail open on a part only adds: never « ouvert » alone. */
const resteRow = (carte: onf.Carte, nom: string) => {
  const r = carte.restes?.[nom];
  return r ? { ouvert_en_partie: true, reste_sans_etat: onf.majuscule(onf.resteDit(r)) } : {};
};
const enPartie = (n: number) => (n ? ` (dont ${n} en partie, le reste sans état connu)` : "");

export function trailRow(s: onf.Sentier, from?: { lon: number; lat: number }, now = new Date()) {
  return {
    sentier: s.nom,
    etat: s.statut === "inconnu" ? ("état non connu" as const) : s.statut,
    cause: s.cause,
    precision: s.info,
    nuance: s.statut === "fermé" ? onf.nuance(s, now) : undefined,
    // Closed on that part only, under another trail's name: said so, as its page.
    ...(s.par && { ferme_en_partie: true, ferme_sous_un_autre_nom: onf.recouvertDit({ ...s, par: s.par }) }),
    longueur_km: s.longueur_km || undefined,
    distance_km: from && s.points.length ? Math.round(near(s, from.lon, from.lat) * 10) / 10 : undefined,
    ...trailTrace(s.nom),
  };
}

/** A closed trail in a list, the island's or a zone's: its length, and when it is closed in part only, so said with the closed length. */
function closedRow(nom: string, sections: onf.Sentier[], from: { lon: number; lat: number } | undefined, now: Date) {
  const shut = sections.filter((x) => x.statut === "fermé");
  const closedKm = Math.round(shut.reduce((t, x) => t + x.longueur_km, 0) * 10) / 10;
  return { ...trailRow(shut[0], from, now), longueur_km: trailKm(nom, sections) || undefined, ...(onf.enPartieFerme(sections) ? { ferme_en_partie: true, longueur_fermee_km: closedKm || undefined } : {}) };
}

/** The hikes of OpenStreetMap whose name holds every word asked (« Piton des Neiges », « GR R2 »). */
export function routesNamed(asked: string): traces.Randonnee[] {
  const q = keys(asked);
  if (!q.length) return [];
  return traces.RANDONNEES.filter((r) => {
    const own = new Set(keys(`${r.nom} ${r.ref ?? ""}`));
    return q.every((t) => own.has(t));
  });
}

/** The notice the ONF's map carries on a trail outside its management, quoted: « sur la carte de l'ONF : “Fermé le 02/06/26 · …” ». */
export const horsGestion = (x: { cause?: string; precision?: string }) =>
  `sur la carte de l'ONF\u00a0: ${entreGuillemets([x.cause, x.precision].filter((v): v is string => !!v).join(" · "))}`;

/** A hike with its trace, and the state of the ONF trails it follows, read live from the ONF's map. */
export function routeRow(r: traces.Randonnee, carte: onf.Carte, now = new Date()) {
  const states = r.sentiers_onf.map((nom) => {
    // Another trail's closed section drawn on this one cuts the hike only when the hike follows it, and once: GR R1 and R2
    // take the open side of La Nouvelle - Maison Laclos; PR25 names the closed trail itself.
    const parts = carte.sentiers.filter((s) => s.nom === nom && (!s.par || (s.par.suivi.includes(r.slug) && !r.sentiers_onf.includes(s.par.nom))));
    const shut = parts.find((s) => s.statut === "fermé");
    const s = shut ?? parts.find((x) => x.statut === "ouvert") ?? parts[0];
    // Neither open nor closed, but a notice on the ONF's map (« Fermé le 02/06/26 » on the Sentier Bayonne): kept.
    const noted = shut ? shut : s && s.statut !== "ouvert" && (s.cause || s.info) ? s : undefined;
    const t = traces.SENTIERS[nom];
    // Open where the map says so: what it is elsewhere, beside it.
    const a_savoir = carte.sentiers.some((x) => x.nom === nom && x.par?.suivi.includes(r.slug)) ? undefined : carte.sentiers.some((x) => x.nom === nom && x.par) ? "en partie fermé, hors de cet itinéraire" : carte.restes?.[nom] ? onf.OUVERT_EN_PARTIE : undefined;
    return { sentier: nom, etat: s?.statut ?? ("inconnu" as onf.Statut), cause: noted?.cause, precision: noted?.info, nuance: shut && onf.nuance(shut, now), ...(s?.statut === "ouvert" && a_savoir ? { a_savoir } : {}), page: t ? `${SITE_URL}/sentiers/${t.slug}` : undefined };
  });
  const closed = states.filter((s) => s.etat === "fermé");
  // A trail without a state of the map's (« inconnu ») is never said « hors gestion ONF »: only the ONF's word is.
  const notices = states.filter((s) => s.etat !== "fermé" && s.etat !== "ouvert" && (s.cause || s.precision)).map((s) => `${s.sentier}${s.etat === "hors gestion ONF" ? " (hors gestion ONF)" : ""}, ${horsGestion(s)}`);
  // Its figures as its page says them (tools/parcours.ts chiffresRandonnee): none when its pieces are broken.
  const c = chiffresRandonnee(r);
  return {
    randonnee: r.nom,
    longueur_km: kmRandonnee(r),
    denivele_positif_m: c.dplus,
    denivele_negatif_m: c.dmoins,
    altitude_min_m: c.alt_min,
    altitude_max_m: c.alt_max,
    // Its figures leave out a variant: said as its page says it.
    profil_partiel: c.profil_partiel,
    boucle: r.boucle || undefined,
    // Never « ouvert » for the whole hike: a notice of a trail outside the ONF's management follows the open ones.
    etat: [closed.length
      ? `${closed.length} tronçon${closed.length > 1 ? "s" : ""} fermé${closed.length > 1 ? "s" : ""} : ${closed.map((c) => c.sentier).join(", ")}`
      : states.some((s) => s.etat === "ouvert") ? "tronçons suivis par l'ONF ouverts" : "état non suivi par l'ONF", ...states.flatMap((s) => (s.a_savoir ? [`${s.sentier}, ${s.a_savoir}`] : [])), ...notices].join("\u00a0; "),
    troncons_onf: states.length ? states : undefined,
    trace_gpx: `${SITE_URL}/randonnees/${r.slug}.gpx`,
    page: `${SITE_URL}/randonnees/${r.slug}`,
  };
}

type RouteRow = ReturnType<typeof routeRow>;

/**
 * The closed ONF trails on these hikes, each once with the hikes it cuts, and the sentence that says it: what an
 * answer must give first. Nothing when none is closed.
 */
export function warning(rows: RouteRow[], trails: onf.Sentier[] = [], now = new Date()) {
  const by = new Map<string, { sentier: string; partiel?: boolean; cause?: string; reouverture?: string; nuance?: string; page?: string; randonnees: string[] }>();
  for (const s of trails.filter((x) => x.statut === "fermé")) {
    const t = traces.SENTIERS[s.nom];
    if (s.par && by.has(s.nom)) continue;
    by.set(s.nom, { sentier: s.nom, ...(s.par && { partiel: true }), cause: s.cause, reouverture: s.info, nuance: onf.nuance(s, now), page: t ? `${SITE_URL}/sentiers/${t.slug}` : undefined, randonnees: [] });
  }
  for (const r of rows) {
    for (const t of r.troncons_onf ?? []) {
      if (t.etat !== "fermé") continue;
      const w = by.get(t.sentier) ?? { sentier: t.sentier, cause: t.cause, reouverture: t.precision, nuance: onf.nuance(t, now), page: t.page, randonnees: [] };
      w.randonnees.push(r.randonnee);
      by.set(t.sentier, w);
    }
  }
  if (!by.size) return undefined;
  const hit = rows.filter((r) => r.troncons_onf?.some((t) => t.etat === "fermé"));
  const alone = [...by.values()].filter((w) => !w.randonnees.length);
  const message = "ATTENTION : " + [
    ...hit.map((r) => {
      const shut = r.troncons_onf!.filter((t) => t.etat === "fermé");
      return `${r.randonnee} emprunte ${shut.length} sentier${shut.length > 1 ? "s" : ""} fermé${shut.length > 1 ? "s" : ""} : ` +
        shut.map((t) => `${t.sentier}${onf.raison(t, now) ? ` (${onf.raison(t, now)})` : ""}`).join(", ");
    }),
    ...alone.map((w) => { const why = onf.raison({ cause: w.cause, info: w.reouverture }, now); return `${w.sentier} est ${w.partiel ? "en partie " : ""}fermé${why ? ` (${why})` : ""}`; }),
  ].join("\u00a0; ") + ". Un sentier fermé est interdit : ne pas s'y engager, prendre une variante ouverte ou renoncer.";
  // Said first in the summary when a hike is cut; a trail asked by its name already opens it with its state.
  return { message, sentiers_fermes: [...by.values()], routes: hit.length > 0 };
}

/** A hike in a list: its figures, its state, its trace. */
const routeBrief = (r: traces.Randonnee, carte: onf.Carte, now = new Date()) => {
  const row = routeRow(r, carte, now);
  const c = chiffresRandonnee(r);
  return { randonnee: r.nom, longueur_km: kmRandonnee(r), denivele_positif_m: c.dplus, denivele_negatif_m: c.dmoins, profil_partiel: c.profil_partiel, boucle: row.boucle, etat: row.etat, trace_gpx: row.trace_gpx, page: row.page };
};

/** The hikes of OpenStreetMap that pass within `km` of a point. */
function routesNear(lon: number, lat: number, km: number): traces.Randonnee[] {
  return traces.RANDONNEES.filter((r) => r.lignes.some((l) => traces.decode(l).some(([x, y]) => distanceKm(lon, lat, x, y) <= km)));
}

function roadRow(r: onf.Route) {
  return { route: r.nom, circulation: r.circulation, cause: r.cause, precision: r.info, vitesse_max: r.vitesse_max };
}

// A question about forest roads: their words, or the ONF's code (« RF », « RF20 », « RF 5 »).
const ROAD = /\b(routes? forestieres?|rfs? ?\d*)\b/;
// Words that ask for nothing more than the forest roads: such a question is about all of them, on the island.
const ROADS_ONLY = new Set(["forestieres", "rf", "rfs", "onf", "fermee", "fermees", "ouverte", "ouvertes", "interdite", "interdites", "circulation", "etat", "toutes", "quelles", "sont", "sur", "en", "ile", "reunion", "acces", "liste"]);

type RoadsAsked = { toutes: true } | { routes: onf.Route[] } | { introuvable: string; code: boolean };

/**
 * The forest roads a question asks for: all of them for « route forestière » or « RF » alone, those its code or its words
 * name otherwise, or the code or name that no road of the map has. Undefined when the question is not about them.
 */
export function roadsAsked(routes: onf.Route[], lieu: string): RoadsAsked | undefined {
  const q = normalize(lieu);
  if (!ROAD.test(q)) return undefined;
  const code = q.match(/\brf ?(\d+)\b/)?.[1];
  const w = words(lieu).filter((t) => !ROADS_ONLY.has(t));
  if (!code && !w.length) return { toutes: true };
  const hit = routes.filter((r) => code ? new RegExp(`\\(RF0*${Number(code)}\\)`).test(r.nom) : w.every((t) => normalize(r.nom).split(" ").includes(t)));
  if (hit.length) return { routes: hit };
  // Said as asked, without the words that only say it is a forest road.
  const name = lieu.replace(/^\s*(?:(?:les?|la)\s+)?routes?\s+foresti[eè]res?\s+(?:de\s+la|de\s+l'|des|du|de|d')?\s*/i, "").replace(/\s*\?\s*$/, "").trim();
  return { introuvable: code ? `RF${code}` : name || lieu.trim(), code: !!code };
}

const km = (x: number) => String(x).replace(".", ",");
const state = (r: onf.Route) => `${r.circulation}${r.cause ? ` (${r.cause})` : ""}`;

/**
 * The forest roads asked, in the validated words: the island counts roads, not the
 * pieces of the map; a road asked by its name gives each piece with its length when they are not in the same state.
 */
function roadsAnswer(asked: RoadsAsked, routes: onf.Route[], common: Record<string, unknown>, fireSentence: string) {
  // The map answered without its roads: never « aucune ».
  if (!routes.length) return { ...text({ erreur: "La carte des sentiers de l'ONF ne répond pas pour le moment.", consulter: onf.SOURCE.url }), isError: true };
  const seen = new Set<string>();
  // One row per road and state: the ONF's map cuts some roads in several pieces.
  const rows = routes.filter((r) => {
    const k = `${r.nom}|${state(r)}`;
    return !seen.has(k) && !!seen.add(k);
  });
  const shut = (r: onf.Route) => /interdit/i.test(r.circulation);
  const where = (r: onf.Route) => (r.points.length ? communeAt(...mid(r)) : undefined);
  const all = rows.map((r) => ({ ...roadRow(r), commune: where(r) }));
  const n = unique(rows.map((r) => r.nom)).length;
  if ("introuvable" in asked) {
    return text({ resume: `Pas de route forestière « ${asked.introuvable} » sur la carte de l'ONF. L'état des ${n} routes est dans routes_forestieres.`, routes_forestieres: all, ...common });
  }
  if ("toutes" in asked) {
    const names = unique(rows.filter(shut).map((r) => r.nom)).map((nom) =>
      // Closed on a piece only: said so after its code.
      rows.some((r) => r.nom === nom && !shut(r)) ? (nom.endsWith(")") ? `${nom.slice(0, -1)}, sur une partie)` : `${nom} (sur une partie)`) : nom);
    return text({
      resume: `Routes forestières sur la carte de l'ONF : ${n}, ` +
        (names.length ? `dont ${names.length} en circulation interdite : ${names.join(", ")}.` : "aucune en circulation interdite.") +
        " L'état de chacune est dans routes_forestieres." + fireSentence,
      routes_forestieres_fermees: rows.filter(shut).map(roadRow),
      routes_forestieres: all,
      ...common,
    });
  }
  const said = unique(asked.routes.map((r) => r.nom)).map((nom) => {
    const pieces = asked.routes.filter((r) => r.nom === nom);
    return unique(pieces.map(state)).length === 1
      ? `${nom} : ${state(pieces[0])}.`
      : `${nom}, en ${pieces.length} tronçons : ${pieces.map((r) => `${state(r)} sur ${km(r.longueur_km)} km`).join("\u00a0; ")}.`;
  });
  return text({
    resume: said.join(" "),
    routes_forestieres: asked.routes.map((r) => ({ ...roadRow(r), longueur_km: r.longueur_km, commune: where(r) })),
    ...common,
  });
}

/** The closed trails by commune (communesOf: in each of a trail's communes, once), the communes with the most first. */
export function closedByCommune(sentiers: onf.Sentier[], now = new Date()) {
  const by = new Map<string, ReturnType<typeof closedRow>[]>();
  for (const nom of unique(sentiers.filter((x) => x.statut === "fermé").map((x) => x.nom))) {
    const sections = sentiers.filter((x) => x.nom === nom);
    for (const c of communesOf(sections)) by.set(c, [...(by.get(c) ?? []), closedRow(nom, sections, undefined, now)]);
  }
  return [...by.entries()]
    .sort((x, y) => y[1].length - x[1].length || x[0].localeCompare(y[0], "fr"))
    .map(([commune, list]) => ({ commune, sentiers_fermes: list.sort((x, y) => x.sentier.localeCompare(y.sentier, "fr")) }));
}

const COMMON = {
  a_savoir: [
    "Un sentier fermé l'est par arrêté préfectoral ou décision de l'ONF (éboulement, passage effondré, coulée, travaux) : s'y engager est interdit et dangereux.",
    "Les sentiers « hors gestion ONF » (communes, Département, privés) n'ont pas d'état connu ici : se renseigner auprès de la commune ou du Parc national.",
    "En cas de vigilance fortes pluies ou orages, la préfecture peut fermer d'autres sentiers ou interdire l'accès aux ravines : vérifier la vigilance avant de partir. Urgence en montagne : 112.",
    "Traces GPS (GPX) : sentiers de l'ONF tels que sa carte les trace, itinéraires complets d'OpenStreetMap (© les contributeurs d'OpenStreetMap, ODbL)\u00a0; altitudes, dénivelés et profils d'après l'IGN (RGE ALTI). Une trace ne remplace ni le balisage ni l'état du sentier.",
  ],
};

/**
 * The ONF's reception areas of a zone or along a trail (traces/aires.ts), the nearest first, in the validated words: each
 * under the ONF's name, codes and all, never said to be for camping or a picnic unless its name says so. `ou`: where,
 * as the summary says it (« à moins de 4 km de Maïdo », « dans la commune de Saint-Paul »).
 */
export function airesBlock(list: (aires.Aire & { distance_km?: number })[], ou: string, rayon_km?: number) {
  return {
    ou,
    rayon_km,
    nombre: list.length,
    aires: list.slice(0, AIRES_MAX).map((x) => ({ nom: x.nom, distance_km: x.distance_km, carte: aires.carte(x) })),
    a_savoir: AIRES_A_SAVOIR,
  };
}

/** The validated words on the ONF's reception areas: said by the tool (airesBlock) and under them on a trail's page (web/parcours.ts). */
/** The day the ONF's map of reception areas bundled here was updated, « 20/05/2026 »; undefined when it does not say. */
export const AIRES_MISE_A_JOUR = aires.MISE_A_JOUR ? day(aires.MISE_A_JOUR) : undefined;

export const AIRES_A_SAVOIR = `Aires d'accueil de l'ONF, sous le nom que leur donne sa carte des sentiers${AIRES_MISE_A_JOUR ? ` (mise à jour le ${AIRES_MISE_A_JOUR})` : ""}, codes compris : « RF » désigne une route forestière, et « pk » le point kilométrique sur cette route. La carte ne dit pas ce qu'on trouve sur chaque aire, ni ce qu'on a le droit d'y faire (camper, faire du feu) : se renseigner auprès de l'ONF.`;

// A walk for a family, or a canyon, around a place that is not a commune nor a cirque: this close to it, the nearest first.
const FAMILLE_KM = 10;
const FAMILLE_NEAREST = 3;

/**
 * The zone asked of a list of bundled lines (walks, canyons): a cirque, a commune, around a place, or the island, as the
 * summary says it (« Dans le cirque de Cilaos », « À moins de 10 km de Maïdo »); `null` when the place is not found.
 */
function zone<T>(lieu: string | undefined, all: T[], milieu: (x: T) => [number, number], communeOf: (x: T) => string) {
  const q = normalize(lieu ?? "");
  const cirque = Object.entries(CIRQUES).find(([k]) => q.split(" ").includes(k))?.[1];
  const res = !lieu?.trim() || cirque ? null : resolvePlace(lieu);
  if (lieu?.trim() && !cirque && !res) return null;
  let from: { lon: number; lat: number } | undefined;
  let dans = "À La Réunion";
  let list = all;
  if (cirque) {
    dans = `Dans ${cirque.nom}`;
    list = list.filter((x) => secteur(...milieu(x)).secteur === cirque.secteur);
  } else if (res?.lieu.type === "commune") {
    dans = cap(a(res.lieu.commune));
    list = list.filter((x) => communeOf(x) === res.lieu.commune);
  } else if (res) {
    from = { lon: res.lieu.lon, lat: res.lieu.lat };
    const d = (x: T) => distanceKm(from!.lon, from!.lat, ...milieu(x));
    const sorted = [...list].sort((x, y) => d(x) - d(y));
    const near = sorted.filter((x) => d(x) <= FAMILLE_KM);
    dans = near.length ? `À moins de ${FAMILLE_KM} km ${de(res.lieu.nom)}` : `Les plus proches ${de(res.lieu.nom)}`;
    list = near.length ? near : sorted.slice(0, FAMILLE_NEAREST);
  }
  return { res, from, dans, list, island: !lieu?.trim() };
}

const onfPages = (noms: string[]) =>
  noms.length ? noms.map((nom) => ({ sentier: nom, page: traces.SENTIERS[nom] ? `${SITE_URL}/sentiers/${traces.SENTIERS[nom].slug}` : undefined })) : undefined;

/** A walk for a family in an answer, its state from the ONF's map on the trails it follows only. */
export function marmailleRow(m: marmailles.Marmaille, carte: onf.Carte, from?: { lon: number; lat: number }) {
  const e = marmailles.etat(m, carte.sentiers, carte.restes);
  return {
    sentier: m.nom,
    commune: marmailles.communeOf(m),
    longueur_km: m.km,
    parcours: m.parcours,
    duree: m.duree,
    etat: e.etat,
    etat_detail: e.texte,
    sentiers_fermes: e.fermes,
    distance_km: from ? Math.round(distanceKm(from.lon, from.lat, ...marmailles.milieu(m)) * 10) / 10 : undefined,
    sentiers_onf: onfPages(m.sentiers_onf),
  };
}

/**
 * The answer for a family (`famille`): the « sentiers marmailles » of the zone asked (a cirque, a commune, around a place)
 * or of the island, those the ONF closes on a trail they follow said first, each with what the ONF's map says of it and
 * never more, and the source's age.
 */
function familleAnswer(carte: onf.Carte, lieu: string | undefined, filtre: Filtre | undefined, common: Record<string, unknown>) {
  const fit = (m: marmailles.Marmaille) => fits({ ...filtre, denivele_max_m: undefined }, m.km);
  const sorted = marmailles.SENTIERS.filter(fit).sort((x, y) => marmailles.communeOf(x).localeCompare(marmailles.communeOf(y), "fr") || x.nom.localeCompare(y.nom, "fr"));
  const z = zone(lieu, sorted, marmailles.milieu, marmailles.communeOf);
  if (!z) return notFound(lieu!);
  const { res, from, dans, list } = z;
  const rows = list.map((m) => marmailleRow(m, carte, from));
  const shut = rows.filter((r) => r.etat === "fermé");
  const n = rows.length;
  const parts = [
    ...(shut.length ? [`ATTENTION : ${shut.map((r) => {
      const f = r.sentiers_fermes!;
      return `${r.sentier} emprunte ${f.length > 1 ? `${f.length} sentiers fermés` : "un sentier fermé"} par l'ONF : ${f.map((x) => `${x.sentier}${x.cause ? ` (${x.cause})` : ""}`).join(", ")}.`;
    }).join(" ")} Un sentier fermé est interdit : ne pas s'y engager.`] : []),
    n
      ? `${dans} : ${n} sentier${n > 1 ? "s" : ""} marmaille${n > 1 ? "s" : ""}, balade${n > 1 ? "s" : ""} pour toute la famille recensée${n > 1 ? "s" : ""} par le Conseil Général et l'AGORAH${shut.length ? `, dont ${shut.length} qui emprunte${shut.length > 1 ? "nt" : ""} un sentier fermé par l'ONF` : ""}.`
      : `${dans} : aucun sentier marmaille${filtering(filtre) ? " de cette longueur" : ""} dans la liste du Conseil Général et de l'AGORAH.`,
    marmailles.AVERTISSEMENT,
    "Leur état est celui des sentiers de l'ONF qu'ils empruntent, quand ils en empruntent : voir etat_detail.",
  ];
  return text({
    lieu: res ? placeBlock(lieu!, res) : undefined,
    resume: parts.join(" "),
    sentiers_marmailles: { zone: dans, nombre: n, avertissement: marmailles.AVERTISSEMENT, liste_lue_le: day(marmailles.LU_LE), sentiers: rows },
    ...common,
    sources: credits([marmailles.SOURCE, onf.SOURCE]),
  });
}

/** A canyon in an answer: what the inventory says of it, as said, and the ONF trails it runs along with their state. */
export function canyonRow(c: canyons.Canyon, carte: onf.Carte, from?: { lon: number; lat: number }) {
  const shut = canyons.fermes(c, carte.sentiers);
  return {
    canyon: c.nom,
    commune: canyons.communeOf(c),
    longueur_km: c.km,
    coeur_du_parc_national: c.coeur,
    signalement: canyons.signalement(c),
    sentiers_fermes: shut.length ? shut : undefined,
    distance_km: from ? Math.round(distanceKm(from.lon, from.lat, ...canyons.milieu(c)) * 10) / 10 : undefined,
    sentiers_onf_longes: onfPages(c.sentiers_onf),
  };
}

/**
 * The answer for canyoning (`canyon`): the canyons of the Parc national's inventory in the zone asked, never said open
 * nor allowed. First what closes or bans: an ONF trail along one closed, then the bans the inventory gives, as given by
 * it, then the safety. Over the island, the count by commune only: the list is asked with a place.
 */
function canyonAnswer(carte: onf.Carte, lieu: string | undefined, filtre: Filtre | undefined, common: Record<string, unknown>) {
  const fit = (c: canyons.Canyon) => fits({ ...filtre, denivele_max_m: undefined }, c.km);
  const sorted = canyons.CANYONS.filter(fit).sort((x, y) => canyons.communeOf(x).localeCompare(canyons.communeOf(y), "fr") || x.nom.localeCompare(y.nom, "fr"));
  const z = zone(lieu, sorted, canyons.milieu, canyons.communeOf);
  if (!z) return notFound(lieu!);
  const { res, from, dans, list, island } = z;
  const rows = list.map((c) => canyonRow(c, carte, from));
  const shut = rows.filter((r) => r.sentiers_fermes);
  const banned = list.filter((c) => c.interdit);
  const asked = list.filter((c) => c.autorisation && !c.interdit);
  const n = rows.length;
  const parts = [
    ...(shut.length ? [`ATTENTION : ${shut.map((r) => `${r.canyon} longe ${r.sentiers_fermes!.length > 1 ? `${r.sentiers_fermes!.length} sentiers fermés` : "un sentier fermé"} par l'ONF : ${r.sentiers_fermes!.map((x) => `${x.sentier}${x.cause ? ` (${x.cause})` : ""}`).join(", ")}.`).join(" ")} Un sentier fermé est interdit : ne pas s'y engager.`] : []),
    // Over the island, their number only: each is said with its zone.
    ...(banned.length && island ? [`${banned.length} canyons signalés interdits dans l'inventaire du Parc national (sans date) : chacun se dit avec un lieu.`] : []),
    ...(banned.length && !island ? [`Signalé${banned.length > 1 ? "s" : ""} interdit${banned.length > 1 ? "s" : ""} dans l'inventaire du Parc national (sans date) : ${banned.map((c) => `${c.nom}, ${c.interdit}`).join("\u00a0; ")}.`] : []),
    ...(asked.length ? [`Soumis à autorisation d'après l'inventaire : ${asked.map((c) => c.nom).join(", ")}.`] : []),
    canyons.AUTORISE,
    `${canyons.SECURITE} Avant de partir : la vigilance (vigilance_meteo) et les rivières (crues_rivieres).`,
    n
      ? `${dans} : ${n} canyon${n > 1 ? "s" : ""} recensé${n > 1 ? "s" : ""} par le Parc national, inventaire sans date${banned.length ? `, dont ${banned.length} signalé${banned.length > 1 ? "s" : ""} interdit${banned.length > 1 ? "s" : ""}` : ""}${shut.length ? `${banned.length ? " et" : ", dont"} ${shut.length} qui longe${shut.length > 1 ? "nt" : ""} un sentier fermé par l'ONF` : ""}.`
      : `${dans} : aucun canyon${filtering(filtre) ? " de cette longueur" : ""} dans l'inventaire du Parc national.`,
    ...(island && n ? ["La liste se demande avec un lieu : un cirque, une commune (voir par_commune)."] : []),
  ];
  const byCommune = [...new Set(list.map(canyons.communeOf))].map((commune) => {
    const here = list.filter((c) => canyons.communeOf(c) === commune);
    return { commune, canyons: here.length, signales_interdits: here.filter((c) => c.interdit).length };
  });
  return text({
    lieu: res ? placeBlock(lieu!, res) : undefined,
    resume: parts.join(" "),
    canyons: {
      zone: dans,
      nombre: n,
      securite: canyons.SECURITE,
      autorisation: canyons.AUTORISE,
      inventaire_lu_le: day(canyons.LU_LE),
      ...(island ? { par_commune: byCommune } : { canyons: rows }),
    },
    ...common,
    sources: credits([canyons.SOURCE, onf.SOURCE]),
  });
}

/**
 * The tool's answer, said once where it repeats (format.ts enTableaux): the rows of trails, roads and areas as tables,
 * a state the same on every row said once. The page /sentiers reads sentiersRandonnee, unchanged. The warning, said
 * first, and the credits stay whole.
 */
export async function pourOutil<R extends { content: { type: "text"; text: string }[]; isError?: boolean }>(answer: Promise<R>): Promise<R> {
  return enTableauxOutil(answer, GARDES_OUTIL);
}
const GARDES_OUTIL = new Set(["avertissement", "sources"]);

export async function sentiersRandonnee(cache: Cache, lieu: string | undefined, now = new Date(), filtre?: Filtre, famille = false, canyon = false) {
  let carte: onf.Carte;
  // The fires seen by satellite, beside the trails: nothing without FIRMS's key (providers/feux.ts).
  const seen = feux.feuxNow(cache, now);
  try {
    carte = (await onf.carte(cache, now)).value;
  } catch (err) {
    console.error(`source ${onf.SOURCE.id} indisponible:`, why(err));
    return { ...text({ erreur: "La carte des sentiers de l'ONF ne répond pas pour le moment.", consulter: onf.SOURCE.url }), isError: true };
  }
  const closed = carte.sentiers.filter((s) => s.statut === "fermé");
  const roadsClosed = carte.routes.filter((r) => /interdit/i.test(r.circulation));
  const fires = await seen;
  const common = {
    feux_detectes: fires ? fire.block(fires, now) : undefined,
    // The map's day in La Réunion, as /randonnees says it: one edited at 00:10 on the 1st of January is of that day (28/12/2026).
    carte_mise_a_jour: carte.mise_a_jour ? `${day(new Date(Date.parse(carte.mise_a_jour) + 4 * 3600_000).toISOString())} (ONF)` : undefined,
    ...COMMON,
    consulter: onf.SOURCE.url,
    sources: credits(fires ? [onf.SOURCE, feux.SOURCE] : [onf.SOURCE]),
  };
  // Said after the trails on the island: a list of the closures is what was asked.
  const fireSentence = fires?.detections.length ? ` ${fire.vigilanceLine(fires, now)!.replace(" Détails avec sentiers_randonnee.", "")}` : "";
  // An open trail's figures as its page says them: those of its kept ONF trace when its page read it (web/data.ts enOrdre),
  // none when that trace is broken, else the bundle's, computed the same way from the same trace (scripts/relief-sentiers.ts).
  // Never a read of the ONF more for the tool.
  const chiffresSentier = async (t: traces.SentierStats) => {
    const kept = await cache.peek<traces.TraceOnf>(`onf:trace:${t.slug}`).catch(() => undefined);
    if (!kept) return { denivele_positif_m: t.dplus, denivele_negatif_m: t.dmoins };
    const r = marcheOnf(t, kept.value.troncons).relief;
    return !r ? { denivele_positif_m: t.dplus, denivele_negatif_m: t.dmoins } : r.casse ? {} : { denivele_positif_m: r.dplus, denivele_negatif_m: r.dmoins };
  };
  if (canyon) return canyonAnswer(carte, lieu, filtre, common);
  if (famille) return familleAnswer(carte, lieu, filtre, common);

  if (!lieu?.trim() && filtering(filtre)) {
    // A hike of a given length or climb anywhere: the full routes first, then the ONF trails, open ones only.
    const routes = traces.RANDONNEES.filter((r) => fits(filtre, kmRandonnee(r), climb(chiffresRandonnee(r)))).slice(0, PROPOSALS_MAX);
    const rows = routes.map((r) => routeRow(r, carte, now));
    const open = unique(carte.sentiers.filter((x) => x.statut === "ouvert").map((x) => x.nom))
      .map((nom) => ({ nom, t: traces.SENTIERS[nom] }))
      .filter((x) => x.t && fits(filtre, x.t.km, climb(x.t)))
      .slice(0, PROPOSALS_MAX);
    const warn = warning(rows, [], now);
    return text({
      ...(warn ? { avertissement: { message: warn.message, sentiers_fermes: warn.sentiers_fermes } } : {}),
      resume: `${warn ? `${warn.message} ` : ""}${routes.length} itinéraire${routes.length > 1 ? "s" : ""} complet${routes.length > 1 ? "s" : ""} et ${open.length} sentier${open.length > 1 ? "s" : ""} ouvert${open.length > 1 ? "s" : ""} de l'ONF${enPartie(open.filter((x) => carte.restes?.[x.nom]).length)} correspondent (listes limitées à ${PROPOSALS_MAX}). Préciser un lieu (cirque, commune, sommet) pour choisir.`,
      randonnees_avec_trace: routes.map((r) => routeBrief(r, carte, now)),
      sentiers_ouverts: await Promise.all(open.map(async ({ nom, t }) => ({ sentier: nom, longueur_km: t.km || undefined, ...(await chiffresSentier(t)), ...precision(nom), ...resteRow(carte, nom), secteur: (() => { const s = carte.sentiers.find((x) => x.nom === nom && x.points.length); return trailSecteur(nom, s && mid(s)); })(), trace_gpx: `${SITE_URL}/sentiers/${t.slug}.gpx`, page: `${SITE_URL}/sentiers/${t.slug}` }))),
      ...common,
    });
  }

  if (!lieu?.trim()) {
    const shutNames = unique(closed.map((s) => s.nom));
    const partly = shutNames.filter((n) => onf.enPartieFerme(carte.sentiers.filter((s) => s.nom === n))).length;
    return text({
      // By name, as the pages count them: the ONF's map cuts some trails in several pieces.
      resume: `${shutNames.length} sentiers fermés${partly ? ` (dont ${partly} en partie)` : ""} sur ${onf.geres(carte.sentiers).size} suivis par l'ONF à La Réunion` +
        (roadsClosed.length ? `, et ${roadsClosed.length} route${roadsClosed.length > 1 ? "s" : ""} forestière${roadsClosed.length > 1 ? "s" : ""} interdite${roadsClosed.length > 1 ? "s" : ""} à la circulation` : "") + "." + fireSentence,
      fermes_par_commune: closedByCommune(carte.sentiers, now),
      routes_forestieres_fermees: roadsClosed.map(roadRow),
      ...common,
    });
  }

  // The forest roads, all or named; a name that no road has may still be a place (« routes forestières à Cilaos »).
  const asked = roadsAsked(carte.routes, lieu);
  // So is a code that a trail bears and no road (« Route Forestière du Gol (RF61) », closed): the trail is the answer.
  const codeDeSentier = asked && "introuvable" in asked && asked.code && carte.sentiers.some((s) => new RegExp(`\\(${asked.introuvable.replace("RF", "RF0*")}\\)`).test(s.nom));
  if (codeDeSentier) lieu = lieu.replace(/\brf\s+(?=\d)/i, "RF");
  if (asked && !codeDeSentier && !("introuvable" in asked && !asked.code)) return roadsAnswer(asked, carte.routes, common, fireSentence);

  const q = normalize(lieu);
  const cirqueKey = Object.keys(CIRQUES).find((k) => q.split(" ").includes(k));
  let cirque = cirqueKey ? CIRQUES[cirqueKey] : undefined;
  let res = cirque ? null : resolvePlace(lieu);
  // A cirque or a commune is a zone; its name in a few trails' names (« Cilaos - Bras Sec ») is not what is asked.
  const wide = !!cirque || res?.lieu.type === "commune";
  // A trail's name with its cirque or commune (24/11/2026: « sentier des Porteurs Cilaos » answered for the whole
  // cirque, 10 of its open trails without that one): the name in the whole text first, then in the words that are not
  // the place's, the place a filter only (its trails first) and no longer the answer.
  const placeWords = new Set(words(cirqueKey ?? (res?.lieu.type === "commune" ? `${res.lieu.commune} ${res.lieu.nom}` : "")));
  const rest = wide ? words(lieu).filter((w) => !placeWords.has(w)) : [];
  const whole = !wide || rest.length || /\bsentier\b/.test(q) ? trailsNamed(carte.sentiers, lieu) : [];
  const zoneOf = (s: onf.Sentier) => cirque
    ? trailPlace(s.nom, carte.sentiers.filter((x) => x.nom === s.nom)).secteur === cirque.secteur
    : s.points.length > 0 && communeAt(...mid(s)) === res?.lieu.commune;
  const byRest = !whole.length && rest.length ? trailsNamed(carte.sentiers, rest.join(" ")) : [];
  const named = (whole.length ? whole : byRest.some(zoneOf) ? byRest.filter(zoneOf) : byRest).slice(0, NAMED_MAX);
  if (byRest.length) {
    cirque = undefined;
    res = null;
  }
  // A trail found by every word asked, a place that left some of them aside: the trail is what is asked, not the place
  // (23/11/2026: « Piste DFCI de la Glacière », 2 175 to 2 493 m, answered around La Glacière of Saint-Denis, 367 m,
  // « piste dfci » left aside). Only a word of the trail's own name counts: « Sentier du Maïdo » is still around the Maïdo.
  const own = (res?.ignores ?? []).filter((w) => !/^(sentiers?|chemins?|traces?|gpx|randos?|randonnees?|balades?|du|de|des|la|le|les)$/.test(normalize(w)));
  if (named.length && !wide && (own.length || res?.correspondance === "approchee")) res = null;
  const hikes = wide && !/\b(sentier|trace|gpx|gr)\b/.test(q) ? [] : routesNamed(lieu).slice(0, NAMED_MAX);
  if (!cirque && !res && !named.length && !hikes.length) return asked ? roadsAnswer(asked, carte.routes, common, fireSentence) : notFound(lieu);

  let zone: { nom: string; dans: string; sentiers: onf.Sentier[]; routes: onf.Route[]; from?: { lon: number; lat: number } } | null = null;
  if (cirque) {
    zone = {
      nom: cirque.nom,
      dans: `Dans ${cirque.nom}`,
      // By trail, as its page ranks them (trailPlace): all its sections, wherever they lie.
      sentiers: carte.sentiers.filter((s) => trailPlace(s.nom, carte.sentiers.filter((x) => x.nom === s.nom)).secteur === cirque.secteur),
      routes: carte.routes.filter((r) => r.points.length > 0 && secteur(...mid(r)).secteur === cirque.secteur),
    };
  } else if (res && res.lieu.type === "commune") {
    const inCommune = (s: { points: [number, number][] }) => s.points.length > 0 && communeAt(...mid(s)) === res.lieu.commune;
    // A trail of the commune said whole, all its sections wherever they lie (communesOf).
    const here = new Set(carte.sentiers.filter(inCommune).map((s) => s.nom));
    zone = { nom: res.lieu.commune, dans: cap(a(res.lieu.commune)), sentiers: carte.sentiers.filter((s) => here.has(s.nom)), routes: carte.routes.filter(inCommune) };
  } else if (res) {
    const from = { lon: res.lieu.lon, lat: res.lieu.lat };
    zone = {
      nom: `${NEAR_KM} km autour ${de(res.lieu.nom)}`,
      dans: `À moins de ${NEAR_KM} km ${de(res.lieu.nom)}`,
      sentiers: carte.sentiers.filter((s) => near(s, from.lon, from.lat) <= NEAR_KM),
      routes: carte.routes.filter((r) => near(r, from.lon, from.lat) <= NEAR_KM),
      from,
    };
  }

  const parts: string[] = [];
  const center = zone ? cirque ?? (res ? { lon: res.lieu.lon, lat: res.lieu.lat, km: res.lieu.type === "commune" ? 6 : NEAR_KM } : null) : null;
  // A cirque's hikes are those of its page (routesOfSecteur), never one of the next cirque passing within its radius.
  const around = center && !hikes.length
    ? (cirque ? routesOfSecteur(cirque.secteur) : routesNear(center.lon, center.lat, center.km)).filter((r) => fits(filtre, kmRandonnee(r), climb(chiffresRandonnee(r)))).slice(0, ROUTES_MAX)
    : [];
  const warn = warning([...hikes, ...around].map((r) => routeRow(r, carte, now)), named, now);
  // A fire seen near the place goes first, before the closures.
  const nearby = center && fires ? fires.detections.filter((d) => distanceKm(center.lon, center.lat, d.lon, d.lat) <= center.km + FIRE_KM) : [];
  if (nearby.length) parts.push(`Point chaud détecté par satellite près ${de(nearby[0].lieu)} (${nearby[0].commune}), ${fire.when(nearby[0].t, now)}, confiance ${nearby[0].confiance}${nearby.length > 1 ? ` (${nearby.length} détections dans le secteur)` : ""} : ${feux.LABEL}, pas forcément un feu. ${fire.URGENCE} La carte : ${fire.PAGE}.`);
  if (warn?.routes) parts.push(warn.message);
  for (const h of hikes.slice(0, 3)) {
    const row = routeRow(h, carte, now);
    const said = relief(chiffresRandonnee(h));
    parts.push(`${h.nom} (OpenStreetMap) : ${String(kmRandonnee(h)).replace(".", ",")} km${said ? `, ${said}` : ""}${h.boucle ? ", en boucle" : ""}\u00a0; ${row.etat}\u00a0; trace GPS ${row.trace_gpx}.`);
  }
  // One row per trail, as its page says it: the ONF's map cuts some in several sections (« Piste DFCI de la Glacière »,
  // 2.4 km open and 1.8 km closed, was two trails of the same name; its page, one of 4.2 km, closed in part).
  // The state of every trail on this map, for the trails around a trail asked by its name, as its page says them.
  const etats = named.length ? repereOf(carte, now) : null;
  // Each named trail's own trace when its page read it (the same lines as « Le parcours en détail »), else its sections on
  // the map: never a read of the ONF more for the tool.
  const lignesDe = new Map(await Promise.all(unique(named.map((s) => s.nom)).map(async (nom) => {
    const slug = traces.SENTIERS[nom]?.slug;
    const kept = slug ? await cache.peek<traces.TraceOnf>(`onf:trace:${slug}`).catch(() => undefined) : undefined;
    if (!kept) return [nom, undefined] as const;
    // In the order one walks it, and its relief from the same series, as its page (web/data.ts enOrdre).
    const { troncons, relief } = marcheOnf(traces.SENTIERS[nom], kept.value.troncons);
    const lignes = troncons.map((x) => x.points.map((p): Pt => (p.ele != null ? [p.lon, p.lat, p.ele] : [p.lon, p.lat])));
    return [nom, { lignes, relief }] as const;
  })));
  // Its figures as its page says them: those of its relief, none when its trace is broken, else the bundle's.
  const reliefOut = (r: Relief | undefined) => (!r ? {} : r.casse ? { denivele_positif_m: undefined, denivele_negatif_m: undefined, altitude_max_m: r.casse === "parcours" ? r.alt_max : undefined } : { denivele_positif_m: r.dplus, denivele_negatif_m: r.dmoins, altitude_max_m: r.alt_max });
  const namedTrails = unique(named.map((s) => s.nom)).map((nom) => {
    const all = named.filter((x) => x.nom === nom);
    const closed = all.filter((x) => x.statut === "fermé");
    const partly = onf.enPartieFerme(all);
    const closedKm = Math.round(closed.reduce((t, x) => t + x.longueur_km, 0) * 10) / 10;
    const s = closed[0] ?? all.find((x) => x.statut === "ouvert") ?? all[0];
    const kept = lignesDe.get(nom);
    const p = parcoursOf(kept?.lignes ?? all.map((x) => x.points), nom, traces.SENTIERS[nom]?.slug, etats);
    return { s, partly, bouts: p.bouts, row: { ...trailRow(s, undefined, now), ...reliefOut(kept?.relief), longueur_km: trailKm(nom, all) || undefined, ...precision(nom), ...resteRow(carte, nom), ...(partly ? { ferme_en_partie: true, longueur_fermee_km: closedKm || undefined } : {}), parcours: parcoursOut(p) } };
  });
  if (namedTrails.length) {
    const shut = namedTrails.filter((t) => t.s.statut === "fermé");
    const [{ s: one, partly }] = namedTrails;
    parts.push(namedTrails.length === 1
      ? `${one.nom} : ${one.statut === "fermé" ? (onf.nuance(one, now) ? onf.motifs(one, now).join(" · ") : `${partly ? "EN PARTIE FERMÉ" : "FERMÉ"}${one.cause ? ` (${one.cause})` : ""}`) : one.statut === "ouvert" ? (carte.restes?.[one.nom] ? onf.OUVERT_EN_PARTIE : "ouvert") : `état non connu${one.statut === "hors gestion ONF" ? " (hors gestion ONF)" : ""}`}.`
      : `${namedTrails.length} sentiers portent ce nom : ${shut.length ? `${shut.length} fermé${shut.length > 1 ? "s" : ""} (${shut.map((t) => t.s.nom + (t.partly ? " en partie" : "")).join(", ")})` : "aucun fermé"}.`);
    // A closed section the ONF gives under another name, for each trail named.
    for (const x of named) if (x.par) parts.push(`${namedTrails.length > 1 ? `${x.nom}\u00a0: ` : ""}${onf.recouvertDit({ ...x, par: x.par })}`);
    for (const { s } of namedTrails) { const r = carte.restes?.[s.nom]; if (r) parts.push(`${namedTrails.length > 1 ? `${s.nom}\u00a0: ` : ""}${namedTrails.length > 1 ? onf.resteDit(r) : onf.majuscule(onf.resteDit(r))}`); }
    // Its ends and whether it comes back, as its page says them: what one asks of a trail by its name (01/01/2027).
    const b = namedTrails.length === 1 ? namedTrails[0].bouts : undefined;
    if (b) parts.push([retourDit(b), ...b.bouts.map((x, i) => {
      const ou = [...(x.touche.length ? [`rejoint ${x.touche.map((v) => v.nom + (v.etat ? ` (${v.etat})` : "")).join(", ")}`] : []), ...reperesBout(x)];
      return ou.length ? `${nomBout(b, i)}\u00a0: ${ou.join("\u00a0; ")}.` : "";
    })].filter(Boolean).join(" "));
  }
  let zoneOut: Record<string, unknown> | undefined;
  // The ONF's reception areas of the zone, else along the trail asked by its name.
  const reception = cirque
    ? airesBlock(aires.near(cirque.lon, cirque.lat, cirque.km), `dans ${cirque.nom}`, cirque.km)
    : res?.lieu.type === "commune"
      ? airesBlock(aires.inCommune(res.lieu.commune), `dans la commune ${de(res.lieu.commune)}`)
      : zone?.from
        ? airesBlock(aires.near(zone.from.lon, zone.from.lat, NEAR_KM), `à moins de ${NEAR_KM} km ${de(res!.lieu.nom)}`, NEAR_KM)
        : named.length
          ? airesBlock(aires.along(named.flatMap((s) => s.points), AIRES_TRAIL_KM), `à moins de ${AIRES_TRAIL_KM * 1000} m ${named.length > 1 ? "de ces sentiers" : "du sentier"}`, AIRES_TRAIL_KM)
          : undefined;
  const receptionSaid = reception?.nombre ? `${reception.nombre} aire${reception.nombre > 1 ? "s" : ""} d'accueil de l'ONF ${reception.ou} (voir aires_accueil).` : undefined;
  if (zone) {
    // By trail, not by section: one closed anywhere is closed (« en partie » when another is open), never also open.
    const zClosed = zone.sentiers.filter((s) => s.statut === "fermé");
    const shut = unique(zClosed.map((s) => s.nom));
    const partly = shut.filter((n) => onf.enPartieFerme(zone!.sentiers.filter((s) => s.nom === n)));
    const openNames = unique(zone.sentiers.filter((s) => s.statut === "ouvert").map((s) => s.nom)).filter((n) => !shut.includes(n));
    const zOpen = openNames.length;
    // A trail whose sections are all « hors gestion ONF » or without a state: one open elsewhere is open, as on the pages
    // (it was counted twice, open and out of management: 64 trails in Mafate against the page's 62, 20/11/2026).
    const others = unique(zone.sentiers.filter((s) => s.statut !== "ouvert" && s.statut !== "fermé").map((s) => s.nom)).filter((n) => !shut.includes(n) && !openNames.includes(n));
    const zOther = others.length;
    const zRoads = zone.routes.filter((r) => /interdit/i.test(r.circulation));
    parts.push(zone.sentiers.length
      ? `${zone.dans} : ${shut.length} sentier${shut.length > 1 ? "s" : ""} fermé${shut.length > 1 ? "s" : ""}${partly.length ? ` (dont ${partly.length} en partie)` : ""}, ${zOpen} ouvert${zOpen > 1 ? "s" : ""}${enPartie(openNames.filter((n) => carte.restes?.[n]).length)}` +
        (zOther ? `, ${zOther} hors gestion ONF (état non connu)` : "") + (zRoads.length ? `\u00a0; ${zRoads.length} route${zRoads.length > 1 ? "s" : ""} forestière${zRoads.length > 1 ? "s" : ""} interdite${zRoads.length > 1 ? "s" : ""}` : "") + "."
      : `${zone.dans} : aucun sentier suivi par l'ONF.`);
    if (receptionSaid) parts.push(receptionSaid);
    if (filtering(filtre)) {
      const n = around.length;
      parts.push(n ? `${n} itinéraire${n > 1 ? "s" : ""} complet${n > 1 ? "s" : ""} avec trace GPS correspond${n > 1 ? "ent" : ""} à la longueur ou au dénivelé demandés.` : "Aucun itinéraire complet avec trace ne correspond à la longueur ou au dénivelé demandés : voir les sentiers ouverts de la zone, à combiner.");
    }
    // Around a precise place the nearest open trails, in a cirque or a commune the first by name: past OPEN_MAX, the
    // answer says how many there are, in which order, and where the whole list is (words validated on 26/10/2026.
    const from = zone.from;
    const kept = openNames.filter((nom) => {
      const t = traces.SENTIERS[nom];
      return !filtering(filtre) || (t && fits(filtre, t.km, climb(t)));
    });
    const ordered = from
      ? kept.map((nom) => ({ nom, km: Math.min(...zone!.sentiers.filter((s) => s.nom === nom && s.points.length).map((s) => near(s, from.lon, from.lat)), Infinity) })).sort((x, y) => x.km - y.km).map((x) => x.nom)
      : [...kept].sort((x, y) => x.localeCompare(y, "fr"));
    const cut = ordered.length > OPEN_MAX;
    if (cut) {
      const sect = cirque ? secteurNamed(cirque.secteur) : undefined;
      const all = sect ? `${SITE_URL}/randonnees/${sect.slug}#h-sentiers` : `${SITE_URL}/randonnees#h-secteurs`;
      const where = zone.dans.charAt(0).toLowerCase() + zone.dans.slice(1);
      parts.push(from
        ? `${ordered.length} sentiers ouverts ${where} : les ${OPEN_MAX} plus proches ici, avec tous les sentiers fermés. La liste complète : ${all}`
        : `${ordered.length} sentiers ouverts ${where} : ${OPEN_MAX} d'entre eux ici, par ordre alphabétique, avec tous les sentiers fermés. La liste complète : ${all}`);
    }
    zoneOut = {
      zone: zone.nom,
      randonnees_avec_trace: around.length ? around.map((r) => routeBrief(r, carte, now)) : undefined,
      // One row per trail, as on the pages, with its length there (trailKm), not the closed section's.
      sentiers_fermes: shut.map((nom) => {
        return { ...closedRow(nom, zone!.sentiers.filter((x) => x.nom === nom), zone!.from, now), ...precision(nom), ...resteRow(carte, nom) };
      }),
      sentiers_ouverts: await Promise.all(ordered.slice(0, OPEN_MAX).map(async (nom) => {
        const t = traces.SENTIERS[nom];
        return t ? { sentier: nom, longueur_km: t.km || undefined, ...(await chiffresSentier(t)), ...precision(nom), ...resteRow(carte, nom), trace_gpx: `${SITE_URL}/sentiers/${t.slug}.gpx` } : { sentier: nom, longueur_km: trailKm(nom, zone!.sentiers.filter((x) => x.nom === nom)) };
      })),
      sentiers_ouverts_en_tout: cut ? ordered.length : undefined,
      hors_gestion_onf: zOther ? others : undefined,
      routes_forestieres: zone.routes.length ? zone.routes.map(roadRow) : undefined,
    };
  }

  if (receptionSaid && !zone) parts.push(receptionSaid);
  // A trail asked by its name that the map of the day no longer lists: said first, as its page says it (horsCarte).
  const offMap = Object.entries(traces.SENTIERS)
    .filter(([nom]) => q.includes(normalize(nom)))
    .flatMap(([nom, t]) => { const h = horsCarte(nom, t, carte); return h ? [{ sentier: nom, ...h }] : []; });
  return text({
    ...(warn ? { avertissement: { message: warn.message, sentiers_fermes: warn.sentiers_fermes } } : {}),
    lieu: res ? placeBlock(lieu, res) : undefined,
    hors_carte: offMap.length ? offMap : undefined,
    resume: [...offMap.map((x) => x.texte), ...parts].join(" "),
    randonnees: hikes.length ? hikes.map((h) => routeRow(h, carte, now)) : undefined,
    sentiers_nommes: namedTrails.length ? namedTrails.map((t) => t.row) : undefined,
    ...(zoneOut ? { autour: zoneOut } : {}),
    aires_accueil: reception?.nombre ? reception : undefined,
    ...common,
    feux_detectes: fires ? fire.block(fires, now, center ?? undefined) : undefined,
    sources: credits([onf.SOURCE, ...(namedTrails.some((x) => x.bouts?.bouts.some((y) => y.route || y.lieu)) ? [traces.SOURCES.osm] : []), ...(reception?.nombre ? [aires.SOURCE] : []), ...(fires ? [feux.SOURCE] : [])]),
  });
}
