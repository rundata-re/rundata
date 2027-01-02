/**
 * historique_meteo with `mesure`: statistics over the whole archive of the daily measurements (1900 to yesterday) of one
 * station or of the island: the days beyond a threshold, the means or the sums, by year, decade, season or calendar
 * month, the highest and lowest days, the longest run of days. « Combien de jours à 35 °C depuis 1950 ? » (avis of
 * 02/01/2027) took dozens of questions of ten years.
 *
 * One column is read per station and year (providers/climat.ts `colonne`), and counted here: the whole island's rain is
 * 7 918 rows, where SQLite's json_each would have D1 count each of its 2,75 million days as a row read.
 *
 * What it must not let believe: that a count over the island shows a trend (one station measured the temperature in
 * 1921, 57 in 2025), that a year half measured is a low one, that two decades of a station whose level jumped compare,
 * or that a day not measured is a day it did not happen.
 */
import type { Cache } from "../cache.js";
import { resolvePlace } from "../places/resolve.js";
import * as climat from "../providers/climat.js";
import type { Colonne, Poste } from "../providers/climat.js";
import { kmh } from "../providers/meteofrance-stations.js";
import { why } from "../types.js";
import { rienTrouve } from "../vide.js";
import { slugify } from "../web/places.js";
import { a, credits, enTableaux, enumeration, fr, nombre, notFound, placeBlock, text } from "./format.js";
import { fit, mieux, pluieDabord } from "./representativeness.js";

export const MESURES = ["tmax", "tmin", "pluie", "rafale", "soleil"] as const;
export const PAR = ["annee", "decennie", "saison", "mois"] as const;
export type Mesure = (typeof MESURES)[number];
export type Par = (typeof PAR)[number];

interface Def {
  champ: climat.Field;
  nom: string;
  unite: string;
  /** From the archive's unit to the one said. */
  lire: (v: number) => number;
  /** Summed over a period; the others are averaged. */
  cumul?: true;
  /** Its lowest days are worth a list: « 0 mm » or « 0 h » are not. */
  bas?: true;
}
const round1 = (n: number) => Math.round(n * 10) / 10;
const DEFS: Record<Mesure, Def> = {
  tmax: { champ: "TX", nom: "température maximale du jour", unite: "°C", lire: (v) => v, bas: true },
  tmin: { champ: "TN", nom: "température minimale du jour", unite: "°C", lire: (v) => v, bas: true },
  pluie: { champ: "RR", nom: "pluie du jour", unite: "mm", lire: (v) => v, cumul: true },
  rafale: { champ: "FXI", nom: "plus forte rafale du jour", unite: "km/h", lire: kmh },
  soleil: { champ: "INST", nom: "durée de soleil du jour", unite: "h", lire: (v) => round1(v / 60) },
};

const DAY_MS = 86_400_000;
const LISTE = 10;
/** A year, a season or a month counts in the means and the extremes when at least this share of its days was measured. */
const COMPLET = 0.9;
/** A station long enough to speak for a place; below, the longest of those near is taken. */
const ANNEES_LONGUES = 20;
/** Over a shorter period, a share of its years (or of its days under a year): the place's own station missing two years
 *  of twelve is still the one to read, not another 8 km away. */
const COUVERTE = 0.75;
const CANDIDATES = 5;
/** Fewer complete years than this in a decade: said. */
const PEU = 5;
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
/** A measure younger than this may still be corrected by Météo-France. */
const RECENT_MS = 92 * DAY_MS;

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const frDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const s = (n: number) => (n > 1 ? "s" : "");

/**
 * Where the level of a station's temperatures jumps, against the other long stations': the year that best cuts in two
 * the gap between its yearly mean and the median of the others' (30 complete years at least, each series from its
 * 1991-2020 mean), kept when the two sides differ by 0,6 °C or more and the cut is a clear one (standard normal
 * homogeneity statistic of 12 or more). Computed on 02/01/2027 over the archive since 1900. A station moved or an
 * instrument changed does that; a rough check, the others having jumps of their own, so only the year « vers » is said.
 */
export const SAUTS: Partial<Record<Mesure, Readonly<Record<string, number>>>> = {
  tmax: {
    "97409240": 1972, // Menciol, +0,8
    "97422440": 2010, // Plaine des Cafres, +1,1
    "97416480": 1966, // Saint-Pierre, +1,1
    "97416465": 1994, // Ligne-Paradis, +0,8
    "97424410": 2011, // Cilaos, +1,4
    "97419380": 2002, // Bellecombe, +0,9
    "97408540": 1975, // Dos d'Âne, +0,9
    "97422465": 2003, // Le Tampon, +1,1
    "97414408": 2000, // Plaine des Makes, +1,7
    "97415590": 2005, // Pointe des Trois-Bassins, +0,7
    "97402240": 2015, // Bellevue Bras-Panon, +1,3
    "97411164": 1976, // Le Brûlé, +1,7
    "97415535": 1977, // Petite France, +0,7
    "97421270": 1983, // Hell-Bourg, −0,9
  },
  tmin: {
    "97406220": 1976, // Plaine des Palmistes, +0,6
    "97404520": 1998, // Étang-Salé les Bains, +1,0
    "97417380": 1991, // Saint-Philippe, +0,6
    "97411120": 1993, // La Montagne, +0,7
    "97411164": 1984, // Le Brûlé, −0,7
    "97412384": 1996, // Saint-Joseph, −0,7
  },
};

/**
 * Left out: the temperatures of Hauts de Sainte-Rose (820 m) in January and February 1994 and from September 1997 to
 * March 1999, 4 to 9 °C under the station's usual ones of the month while no other station's were (5,5 °C in March 1999,
 * 18,3 °C as a rule), though the archive does not mark them doubtful.
 */
const ECARTEES = { poste: "97419320", nom: "Hauts de Sainte-Rose", mesures: ["tmax", "tmin"] as Mesure[], periodes: [["1994-01-01", "1994-02-28"], ["1997-09-01", "1999-03-31"]] as const };
/** Kept, with a word: nights of 29 to 31 °C at Saint-Denis, that no other station of the time can confirm. */
const RESERVE = { poste: "97411102", mesure: "tmin" as Mesure, du: 1915, au: 1927 };

export interface Question {
  mesure?: Mesure;
  au_moins?: number;
  au_plus?: number;
  par?: Par;
}
/** Asked for statistics: a threshold or a grouping alone is, and is told what it lacks. */
export const enStats = (q: Question) => q.mesure !== undefined || q.au_moins !== undefined || q.au_plus !== undefined || q.par !== undefined;

/** What is wrong with the question, in words, or undefined. */
function manque(q: Question): string | undefined {
  if (!q.mesure) return `Il manque « mesure », la mesure à compter : ${MESURES.slice(0, -1).map((m) => `« ${m} »`).join(", ")} ou « ${MESURES[MESURES.length - 1]} » (en °C, °C, mm, km/h et heures). Exemple : mesure « tmax » et au_moins 35 pour les jours à 35 °C ou plus.`;
  if (q.au_moins !== undefined && q.au_plus !== undefined && q.au_moins > q.au_plus) return `Seuils inversés : au_moins (${fr(q.au_moins)}) est plus grand que au_plus (${fr(q.au_plus)}).`;
  return undefined;
}

// --- The groups: a year, a decade, a season or a month of the year -------------------------------------------------

// The unit measured whole or not: a year, a season or one month of one year; a decade and a calendar month gather them.
type Fin = (annee: number, mois: number) => number;
const FIN: Record<Par, Fin> = {
  annee: (y) => y,
  decennie: (y) => y,
  // November to April is the season of the year it ends in; May to October, of its own.
  saison: (y, m) => (m >= 10 ? (y + 1) * 2 : m <= 3 ? y * 2 : y * 2 + 1),
  mois: (y, m) => y * 12 + m,
};
/** The first and the last day of a unit. */
function bornes(par: Par, u: number): [string, string] {
  if (par === "saison") {
    const y = Math.floor(u / 2);
    return u % 2 ? [`${y}-05-01`, `${y}-10-31`] : [`${y - 1}-11-01`, iso(Date.UTC(y, 4, 0))];
  }
  if (par === "mois") {
    const [y, m] = [Math.floor(u / 12), u % 12];
    return [iso(Date.UTC(y, m, 1)), iso(Date.UTC(y, m + 1, 0))];
  }
  return [`${u}-01-01`, `${u}-12-31`];
}
const joursDe = ([du, au]: [string, string]) => Math.round((Date.parse(au) - Date.parse(du)) / DAY_MS) + 1;
function nomUnite(par: Par, u: number): string {
  if (par !== "saison") return String(u);
  const y = Math.floor(u / 2);
  return u % 2 ? `mai à octobre ${y}` : `novembre ${y - 1} à avril ${y}`;
}
/** The year a unit is of, a season's being the one it ends in. */
const anneeDe = (par: Par, u: number) => (par === "saison" ? Math.floor(u / 2) : par === "mois" ? Math.floor(u / 12) : u);
/** The group a unit is shown in, and its name. */
const groupeDe = (par: Par, u: number) => (par === "decennie" ? Math.floor(u / 10) : par === "mois" ? u % 12 : u);
const nomGroupe = (par: Par, g: number) => (par === "decennie" ? `${g * 10}-${g * 10 + 9}` : par === "mois" ? MOIS[g] : nomUnite(par, g));

/** The month of each day of a year, by its index. */
const moisDesJours = (bissextile: boolean) => {
  const out = new Uint8Array(366);
  for (let m = 0, i = 0; m < 12; m++) for (let d = new Date(Date.UTC(bissextile ? 2024 : 2023, m + 1, 0)).getUTCDate(); d > 0; d--) out[i++] = m;
  return out;
};
const MOIS_366 = moisDesJours(true);
const MOIS_365 = moisDesJours(false);

// --- The count ------------------------------------------------------------------------------------------------------

interface Unite {
  /** Days measured, days within the threshold, sum of the values. */
  n: number;
  k: number;
  somme: number;
  premier?: number;
  dernier?: number;
}
interface Jour {
  v: number;
  poste: string;
  t: number;
}
interface Compte {
  unites: Map<number, Unite>;
  /** Over the island: each group's days-stations, days and stations. */
  groupes: Map<number, { k: number; jours: Set<number>; stations: Set<string> }>;
  mesures: number;
  total: number;
  jours: Set<number>;
  stations: Set<string>;
  auSeuil: Set<string>;
  hauts: Jour[];
  bas: Jour[];
  serie?: { n: number; fin: number; poste: string };
  premier?: number;
  dernier?: number;
  /** Values left out (ECARTEES) that the question would have counted. */
  ecartees: number;
  /** The years they are of, whatever the threshold: measured, so not « aucune mesure ». */
  anneesEcartees: Set<number>;
  /** A day counted among those kept with a word (RESERVE). */
  reserve: boolean;
}

/** `xs`, its LISTE first by `avant`, with `x` put in its place. */
function classer(xs: Jour[], x: Jour, avant: (x: Jour, y: Jour) => boolean) {
  if (xs.length === LISTE && !avant(x, xs[LISTE - 1])) return;
  let i = xs.length;
  while (i > 0 && avant(x, xs[i - 1])) i--;
  xs.splice(i, 0, x);
  if (xs.length > LISTE) xs.pop();
}
// Equal values: the latest first.
const plusHaut = (x: Jour, y: Jour) => x.v > y.v || (x.v === y.v && x.t > y.t);
const plusBas = (x: Jour, y: Jour) => x.v < y.v || (x.v === y.v && x.t > y.t);

/** One pass over the columns read, ordered by station and year, for the days from `du` to `au`. */
export function compter(rows: Colonne[], q: Required<Pick<Question, "mesure">> & Question, par: Par, du: string, au: string, ile: boolean): Compte {
  const def = DEFS[q.mesure];
  const [min, max] = [q.au_moins ?? -Infinity, q.au_plus ?? Infinity];
  const seuil = q.au_moins !== undefined || q.au_plus !== undefined;
  const [t0, t1] = [Date.parse(du) / DAY_MS, Date.parse(au) / DAY_MS];
  const ecartes = ECARTEES.mesures.includes(q.mesure) ? ECARTEES.periodes.map((p) => p.map((d) => Date.parse(d) / DAY_MS)) : [];
  const c: Compte = { unites: new Map(), groupes: new Map(), mesures: 0, total: 0, jours: new Set(), stations: new Set(), auSeuil: new Set(), hauts: [], bas: [], ecartees: 0, anneesEcartees: new Set(), reserve: false };
  const fin = FIN[par];
  let suite = { poste: "", t: NaN, n: 0 };
  for (const { poste, annee, data } of rows) {
    if (!data) continue;
    const col = JSON.parse(data) as (number | null)[];
    const debut = Date.UTC(annee, 0, 1) / DAY_MS;
    const mois = Date.UTC(annee + 1, 0, 1) / DAY_MS - debut === 366 ? MOIS_366 : MOIS_365;
    const douteux = poste === ECARTEES.poste ? ecartes : [];
    let m = -1;
    let u!: Unite;
    let g!: { k: number; jours: Set<number>; stations: Set<string> };
    for (let i = Math.max(0, t0 - debut), stop = Math.min(col.length, t1 - debut + 1); i < stop; i++) {
      const brut = col[i];
      if (brut === null) continue;
      const t = debut + i;
      const v = def.lire(brut);
      const dedans = v >= min && v <= max;
      if (douteux.some(([x, y]) => t >= x && t <= y)) {
        if (dedans) c.ecartees++;
        c.anneesEcartees.add(anneeDe(par, fin(annee, mois[i])));
        continue;
      }
      if (mois[i] !== m) {
        m = mois[i];
        const id = fin(annee, m);
        if (!(u = c.unites.get(id)!)) c.unites.set(id, (u = { n: 0, k: 0, somme: 0 }));
        if (ile) {
          const gid = groupeDe(par, id);
          if (!(g = c.groupes.get(gid)!)) c.groupes.set(gid, (g = { k: 0, jours: new Set(), stations: new Set() }));
          g.stations.add(poste);
        }
      }
      c.mesures++;
      u.n++;
      u.somme += v;
      if (c.premier === undefined || t < c.premier) c.premier = t;
      if (c.dernier === undefined || t > c.dernier) c.dernier = t;
      if (!dedans) continue;
      c.total++;
      u.k++;
      if (u.premier === undefined) u.premier = t;
      u.dernier = t;
      if (seuil) {
        if (ile) {
          g.k++;
          g.jours.add(t);
          c.jours.add(t);
        }
        c.auSeuil.add(poste);
        suite = suite.poste === poste && suite.t === t - 1 ? { poste, t, n: suite.n + 1 } : { poste, t, n: 1 };
        if (suite.n > (c.serie?.n ?? 0)) c.serie = { n: suite.n, fin: t, poste };
      }
      if (poste === RESERVE.poste && q.mesure === RESERVE.mesure && annee >= RESERVE.du && annee <= RESERVE.au) c.reserve = true;
      const last = c.hauts[LISTE - 1];
      if (!last || v >= last.v) classer(c.hauts, { v, poste, t }, plusHaut);
      const low = c.bas[LISTE - 1];
      if (!low || v <= low.v) classer(c.bas, { v, poste, t }, plusBas);
    }
    if (u) c.stations.add(poste);
  }
  return c;
}

// --- The words ------------------------------------------------------------------------------------------------------

/** « d'au moins 35 °C », « d'au plus 5 °C », « de 20 à 25 °C »; empty without a threshold. */
function ditSeuil(q: Question, unite: string): string {
  const v = (n: number) => `${fr(n)}\u00a0${unite}`;
  // No rain, no sun: « d'au plus 0 mm » is the same.
  if (q.au_plus === 0 && q.au_moins === undefined && !DEFS[q.mesure!].bas) return `de ${v(0)}`;
  if (q.au_moins !== undefined && q.au_plus !== undefined) return q.au_moins === q.au_plus ? `de ${v(q.au_moins)}` : `de ${fr(q.au_moins)} à ${v(q.au_plus)}`;
  return q.au_moins !== undefined ? `d'au moins ${v(q.au_moins)}` : q.au_plus !== undefined ? `d'au plus ${v(q.au_plus)}` : "";
}

const jourIso = (t: number) => iso(t * DAY_MS);

interface Contexte {
  q: Required<Pick<Question, "mesure">> & Question;
  par: Par;
  du: string;
  au: string;
  today: string;
  noms: Map<string, string>;
  /** The one station, none over the island, and how it is named in the summary. */
  poste?: Poste;
  ou?: string;
}

function reponse(c: Compte, x: Contexte) {
  const { q, par, poste } = x;
  const def = DEFS[q.mesure];
  const seuil = ditSeuil(q, def.unite);
  const quoi = seuil ? `${def.nom} ${seuil}` : def.nom;
  const nom = (id: string) => x.noms.get(id) ?? id;
  const v = (n: number) => `${fr(n)}\u00a0${def.unite}`;
  const dernier = c.dernier === undefined ? undefined : jourIso(c.dernier);
  const premier = c.premier === undefined ? undefined : jourIso(c.premier);
  const span = premier && dernier ? `du ${frDate(premier)} au ${frDate(dernier)}` : `du ${frDate(x.du)} au ${frDate(x.au)}`;
  const recent = (t: number) => Date.parse(x.today) - t * DAY_MS < RECENT_MS;
  const ligne = (j: Jour) => `${frDate(jourIso(j.t))}${poste ? "" : `, ${nom(j.poste)}`} : ${v(j.v)}${recent(j.t) ? " (mesure récente)" : ""}`;
  const limites: string[] = [];

  // A unit whole enough, and over: the others are in the list, marked, and out of the means and the extremes.
  const etat = (u: number, e: Unite) => {
    const b = bornes(par, u);
    return b[1] >= x.today ? "en cours" : e.n < COMPLET * joursDe(b) ? "incomplète" : undefined;
  };
  const valeur = (e: Unite) => (seuil ? e.k : def.cumul ? round1(e.somme) : round1(e.somme / e.n));
  const unites = [...c.unites].sort(([p], [r]) => p - r).map(([u, e]) => ({ u, e, note: etat(u, e), v: valeur(e) }));
  const pleines = unites.filter((y) => !y.note);
  const moyenne = (ys: { v: number }[]) => round1(ys.reduce((t, y) => t + y.v, 0) / ys.length);
  const champ = seuil ? "jours" : def.cumul ? "cumul_mm" : "moyenne";
  const dite = (n: number) => (seuil ? `${nombre(n)} jour${s(n)}` : v(n));
  const nomDe = { annee: "année", decennie: "année", saison: "saison", mois: "mois" }[par];

  // The list by group.
  const froid = poste && seuil && q.au_plus !== undefined && q.au_moins === undefined && def.bas && par === "annee";
  const jm = (t?: number) => (t === undefined ? undefined : frDate(jourIso(t)).slice(0, 5));
  let lignes: Record<string, unknown>[];
  if (!poste) {
    lignes = [...c.groupes].sort(([p], [r]) => p - r).map(([g, e]) => ({ [par]: nomGroupe(par, g), jours: e.jours.size, jours_station: e.k, stations_qui_mesuraient: e.stations.size }));
  } else if (par === "annee" || par === "saison") {
    lignes = unites.map((y) => ({
      [par]: nomUnite(par, y.u), [champ]: y.v, jours_mesures: y.e.n,
      ...(froid ? { premier: jm(y.e.premier), dernier: jm(y.e.dernier) } : {}),
      ...(y.note ? { note: y.note } : {}),
    }));
  } else {
    const par2 = new Map<number, typeof pleines>();
    for (const y of pleines) par2.set(groupeDe(par, y.u), [...(par2.get(groupeDe(par, y.u)) ?? []), y]);
    lignes = [...par2].sort(([p], [r]) => p - r).map(([g, ys]) => {
      const haut = ys.reduce((p, y) => (y.v > p.v ? y : p));
      return {
        [par]: nomGroupe(par, g),
        [par === "mois" ? `${champ}_en_moyenne` : `${champ}_par_an`.replace("moyenne_par_an", "moyenne")]: moyenne(ys),
        annees_completes: ys.length,
        ...(par === "mois" ? { le_plus_haut: `${fr(haut.v)} en ${Math.floor(haut.u / 12)}` } : ys.length < PEU ? { note: "peu d'années" } : {}),
      };
    });
  }

  // The highest and the lowest years (or seasons, each kind apart), at one station, whole ones only.
  const extremes = (ys: typeof pleines) => {
    if (ys.length < PEU) return undefined;
    const trois = (sens: 1 | -1) => {
      const t = [...ys].sort((p, r) => sens * (r.v - p.v) || r.u - p.u);
      const egales = t.filter((y) => y.v === t[0].v).length;
      return egales > 3 ? [`${dite(t[0].v)} : ${egales} ${nomDe}s`] : t.slice(0, 3).map((y) => `${nomUnite(par, y.u)} : ${dite(y.v)}`);
    };
    const [haut, bas] = [trois(1), trois(-1)];
    return { [seuil ? "le_plus_de_jours" : "les_plus_hautes"]: haut, ...(ys.every((y) => y.v === ys[0].v) ? {} : { [seuil ? "le_moins_de_jours" : "les_plus_basses"]: bas }), [par === "saison" ? "saisons_completes" : "annees_completes"]: ys.length };
  };
  const ditExtremes = (quoi: string, e: ReturnType<typeof extremes>) => {
    if (!e) return "";
    const [haut, bas] = Object.values(e) as [string[], string[] | number];
    return `${quoi}, ${seuil ? "le plus de jours" : "les plus hautes"} : ${haut.join(", ")}${Array.isArray(bas) ? `\u00a0; ${seuil ? "le moins" : "les plus basses"} : ${bas.join(", ")}` : ""}.`;
  };
  const parAnnee = poste && par === "annee" ? extremes(pleines) : undefined;
  const parSaison = poste && par === "saison" ? { novembre_a_avril: extremes(pleines.filter((y) => y.u % 2 === 0)), mai_a_octobre: extremes(pleines.filter((y) => y.u % 2 === 1)) } : undefined;
  const ext = parAnnee ?? parSaison;

  const [liste, autre] = q.au_plus !== undefined && q.au_moins === undefined ? [c.bas, undefined] : [c.hauts, seuil || !def.bas ? undefined : c.bas];
  // « 0 mm » ten times, for the dry days asked, says nothing.
  if (liste === c.bas && !def.bas) liste.length = 0;
  const serie = c.serie && { jours: c.serie.n, du: frDate(jourIso(c.serie.fin - c.serie.n + 1)), au: frDate(jourIso(c.serie.fin)), ...(poste ? {} : { station: nom(c.serie.poste) }) };

  // What could mislead, only when it bears on the question.
  if (seuil && !poste) limites.push("Un jour-station est un jour compté une fois par station. Le nombre de stations change d'une année à l'autre : ce décompte ne montre pas une évolution du climat.");
  if (poste && unites.some((y) => y.note)) limites.push(`Les années, saisons ou mois en cours ou mesurés à moins de ${COMPLET * 100} % de leurs jours ne comptent ni dans les moyennes, ni parmi les plus hauts et les plus bas.`);
  const annees = new Set([...c.unites.keys()].map((u) => anneeDe(par, u)));
  const trous = poste && annees.size ? Array.from({ length: Math.max(...annees) - Math.min(...annees) + 1 }, (_, i) => Math.min(...annees) + i).filter((y) => !annees.has(y) && !c.anneesEcartees.has(y)) : [];
  if (trous.length) limites.push(`Aucune mesure en ${trous.length > 8 ? `${trous.slice(0, 8).join(", ")} et ${trous.length - 8} autres années` : enumeration(trous.map(String))}.`);
  // Said only when whole years (or seasons) of both sides are there to be compared.
  const saut = poste && par !== "mois" ? SAUTS[q.mesure]?.[poste.poste] : undefined;
  const ditSaut = saut && pleines.some((y) => anneeDe(par, y.u) < saut) && pleines.some((y) => anneeDe(par, y.u) >= saut)
    ? `Le niveau de cette série change vers ${saut} (contrôle de rundata.re) : ne pas comparer les ${{ annee: "années", saison: "saisons", decennie: "décennies", mois: "" }[par]} avant et après.`
    : undefined;
  if (ditSaut) limites.push(ditSaut);
  else if (poste && par === "decennie") limites.push("Une station déplacée ou un appareil changé peut aussi faire bouger une série d'une décennie à l'autre.");
  if (c.ecartees) limites.push(`${ECARTEES.nom} : températures de janvier et février 1994 et de septembre 1997 à mars 1999 écartées, trop basses pour cette station (contrôle de rundata.re).`);
  if (c.reserve) limites.push(`Saint-Denis ville, minimales de ${RESERVE.du} à ${RESERVE.au} : des nuits à 29 °C et plus y sont notées, qu'aucune autre station de l'époque ne permet de vérifier.`);
  if (q.mesure === "pluie") limites.push("La pluie d'un jour est celle tombée de 10 h ce jour-là à 10 h le lendemain (heure de La Réunion).");
  const vus = [...liste, ...(autre ?? [])];
  if (vus.some((j) => recent(j.t))) limites.push("Mesure récente : de moins de trois mois, Météo-France peut encore la corriger.");
  if (vus.length) limites.push("Les jours les plus hauts ou les plus bas sont ceux de ces mesures, pas des records officiels.");

  // The answer in a few sentences.
  const phrases: string[] = [];
  const ou = x.ou ?? "La Réunion";
  if (!c.mesures) phrases.push(`${ou} : aucune mesure de ${def.nom} ${span}.`);
  else if (seuil && !c.total) phrases.push(`${ou}, ${quoi}, ${span} : aucun jour mesuré à ce seuil par ${poste ? "cette station" : `ces ${c.stations.size} stations`}.`);
  else {
    if (seuil && !poste) {
      phrases.push(`${ou}, ${quoi}, ${span} : ${nombre(c.jours.size)} jour${s(c.jours.size)}, à ${c.auSeuil.size} des ${c.stations.size} stations qui ont mesuré (${nombre(c.total)} ${c.total > 1 ? "jours-station" : "jour-station"}).`);
    } else if (seuil) {
      phrases.push(`${ou}, ${quoi}, ${span} : ${nombre(c.total)} jour${s(c.total)} sur ${nombre(c.mesures)} mesurés.`);
    } else phrases.push(`${ou}, ${def.nom}, ${span}${poste ? "" : `, ${c.stations.size} stations`}.`);
    const moy = poste && (par === "annee" || par === "decennie") && pleines.length >= PEU ? moyenne(pleines) : undefined;
    if (moy !== undefined && !(seuil && moy === 0)) {
      phrases.push(`En moyenne ${seuil ? `${fr(moy)} jour${s(moy)} par an` : def.cumul ? `${v(moy)} par an` : v(moy)} sur ${pleines.length} années complètes.`);
    }
    phrases.push(ditExtremes("Années complètes", parAnnee), ditExtremes("Saisons de novembre à avril", parSaison?.novembre_a_avril), ditExtremes("Saisons de mai à octobre", parSaison?.mai_a_octobre));
    // « 1960-1969 : 61 », « janvier : 410 mm »: the second field of each row is its figure.
    if (poste && (par === "decennie" || par === "mois") && lignes.length) {
      phrases.push(`En moyenne${par === "decennie" && (seuil || def.cumul) ? " par an" : ""}, ${seuil ? "en jours" : `en ${def.unite}`} : ${lignes.map((l) => `${l[par]} ${fr(Object.values(l)[1] as number)}${l.note ? ` (${l.annees_completes} année${s(l.annees_completes as number)})` : ""}`).join("\u00a0; ")}.`);
    }
    if (ditSaut) phrases.push(ditSaut);
    const jour = (j: Jour | undefined, mot: string) => {
      if (j) phrases.push(`Le jour le plus ${mot} : ${v(j.v)}${poste ? "" : ` ${a(nom(j.poste))}`}, le ${frDate(jourIso(j.t))}${recent(j.t) ? " (mesure récente, que Météo-France peut encore corriger)" : ""}.`);
    };
    jour(liste[0], liste === c.bas ? "bas" : "haut");
    jour(autre?.[0], "bas");
    if (serie && serie.jours > 1) phrases.push(`Plus longue suite : ${serie.jours} jours, du ${serie.du} au ${serie.au}${"station" in serie ? `, ${a(serie.station!)}` : ""}.`);
  }

  return {
    resume: phrases.filter(Boolean).join(" "),
    mesure: quoi,
    periode: { du: frDate(premier ?? x.du), au: frDate(dernier ?? x.au), dernier_jour_lu: dernier && frDate(dernier) },
    ...(c.mesures ? {
      total: {
        ...(seuil ? (poste ? { jours: c.total } : { jours: c.jours.size, jours_station: c.total, stations_au_seuil: c.auSeuil.size }) : {}),
        jours_mesures: c.mesures,
        ...(poste ? {} : { stations_qui_ont_mesure: c.stations.size }),
      },
    } : {}),
    // Over the island without a threshold, nothing to count by group: a mean of stations that change says nothing.
    ...(lignes.length && (poste || (seuil && c.total)) ? { [`par_${par}`]: enTableaux(lignes) } : {}),
    ...(ext ? { extremes: ext } : {}),
    ...(liste.length ? { [liste === c.bas ? "jours_les_plus_bas" : "jours_les_plus_hauts"]: liste.map(ligne) } : {}),
    ...(autre?.length ? { jours_les_plus_bas: autre.map(ligne) } : {}),
    ...(seuil && c.total > LISTE ? { autres: poste ? `${nombre(c.total - LISTE)} autre${s(c.total - LISTE)} jour${s(c.total - LISTE)}` : `${nombre(c.total - LISTE)} autre${s(c.total - LISTE)} ${c.total - LISTE > 1 ? "jours-station" : "jour-station"}` } : {}),
    ...(serie ? { plus_longue_suite: serie } : {}),
    limites,
  };
}

// --- The question ---------------------------------------------------------------------------------------------------

/** The job climat.yml loads the day before at 07:45, 09:45, 11:45 and 14:45 UTC: a copy older than the last of these, and a quarter of an hour, is read again. */
const CHARGEMENTS = [8, 10, 12, 15];
export function depuisChargement(now: Date): number {
  const h = now.getUTCHours();
  const dernier = CHARGEMENTS.filter((x) => x <= h).pop();
  const t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (dernier === undefined ? 1 : 0), dernier ?? CHARGEMENTS[CHARGEMENTS.length - 1]);
  return Math.max(60, Math.round((now.getTime() - t) / 1000));
}

const TOUTE_L_ILE = /^(?:toute?\s+)?(?:l['’ ]?\s*)?(?:[iî]le(?:\s+de\s+la\s+r[ée]union)?|(?:la\s+)?r[ée]union|974)$/i;
const NON_LU = { erreur: "L'archive climatologique ne répond pas pour le moment. Réessayer dans un moment.", consulter: climat.SOURCE.url };
const NATURE = "mesures quotidiennes des stations Météo-France, comptées par rundata.re";

/** `p`: the days asked, the whole archive without any. */
export async function statistiquesMeteo(cache: Cache, lieu: string | undefined, question: Question, p: { du: string; au: string }, now: Date) {
  const faux = manque(question);
  if (faux) return { ...text({ erreur: faux }), isError: true };
  const q = question as Contexte["q"];
  const par = q.par ?? "annee";
  const def = DEFS[q.mesure];
  const today = iso(now.getTime() + 4 * 3600_000);
  const sources = credits([climat.SOURCE]);
  const [y0, y1] = [+p.du.slice(0, 4), +p.au.slice(0, 4)];
  try {
    const all = (await climat.postes(cache)).value;
    const noms = new Map(all.map((x) => [x.poste, x.nom]));
    const base = { q, par, ...p, today, noms };
    if (!lieu?.trim() || TOUTE_L_ILE.test(lieu.trim())) {
      // The end is left out of the key only when it is yesterday: kept until the next load, such an answer serves the
      // next morning too. Any other end, of this year as well, is a question of its own.
      const hier = iso(Date.parse(today) - DAY_MS);
      const cle = `climat:stats:${[q.mesure, q.au_moins ?? "", q.au_plus ?? "", par, p.du, p.au === hier ? "" : p.au].join(":")}`;
      const r = await cache.get(cle, depuisChargement(now), async () => reponse(compter(await climat.colonne(def.champ, y0, y1), q, par, p.du, p.au, true), base));
      return text({ ...r.value, nature: NATURE, sources });
    }
    const res = resolvePlace(lieu);
    // A station by its own name (« Gillot-Aéroport »), unless it is a commune's: « Saint-Pierre » is the town, not the
    // station of that name closed in 2004.
    const mesurent = all.filter((x) => x.params.includes(def.champ) && x.debut <= y1 && x.fin >= y0);
    const nommee = res?.lieu.type === "commune" ? undefined : mesurent.find((x) => slugify(x.nom) === slugify(lieu));
    if (!res && !nommee) return notFound(lieu);
    let proches = nommee ? [nommee] : [];
    if (!nommee) {
      const st = (x: Poste) => ({ source: "mf_climatologie", id: x.poste, nom: x.nom, lon: x.lon, lat: x.lat, altitude_m: x.alt, variables: x.params });
      const ranked = mesurent.map((x) => ({ x, f: fit(res!.lieu, st(x)), r: pluieDabord(res!.lieu, st(x)) })).sort((u, w) => (def.champ === "RR" ? u.r - w.r : mieux(u.f, w.f)));
      // Those still measuring at the end of the period first: a town's old station does not say its last years.
      const ouvertes = ranked.filter((r) => r.x.fin >= y1 - 1);
      const bonnes = (ouvertes.length ? ouvertes : ranked).filter((r) => r.f.pertinence !== "faible");
      proches = (bonnes.length ? bonnes.slice(0, CANDIDATES) : (ouvertes.length ? ouvertes : ranked).slice(0, 1)).map((r) => r.x);
    }
    if (!proches.length) {
      rienTrouve("historique_meteo");
      return text({ ...(res ? { lieu: placeBlock(lieu, res) } : {}), resume: `Aucune station ne mesurait la ${def.nom} près de ce lieu du ${frDate(p.du)} au ${frDate(p.au)}.`, nature: NATURE, sources });
    }
    const rows = await climat.colonne(def.champ, y0, y1, proches.map((x) => x.poste));
    const comptes = proches.map((x) => {
      const c = compter(rows.filter((r) => r.poste === x.poste), q, par, p.du, p.au, false);
      const parAn = new Map<number, number>();
      for (const [u, e] of c.unites) { const y = anneeDe(par, u); parAn.set(y, (parAn.get(y) ?? 0) + e.n); }
      return { x, c, longues: [...parAn.values()].filter((n) => n >= COMPLET * 365).length };
    });
    // The best-placed one long enough and still measuring at the end of the period; else long enough; else the longest.
    const jours = joursDe([p.du, p.au]);
    const ans = Math.floor(jours / 365);
    const assez = (k: (typeof comptes)[number]) => (ans ? k.longues >= Math.min(ANNEES_LONGUES, COUVERTE * ans) : k.c.mesures >= COUVERTE * jours);
    const arretee = (k: (typeof comptes)[number]) => k.c.dernier !== undefined && Date.parse(p.au) / DAY_MS - k.c.dernier > 366;
    const choisie = comptes.find((k) => assez(k) && !arretee(k)) ?? comptes.find((k) => assez(k)) ?? comptes.reduce((m, k) => (k.longues > m.longues || (k.longues === m.longues && k.c.mesures > m.c.mesures) ? k : m));
    const f = res && !nommee ? fit(res.lieu, { source: "mf_climatologie", id: choisie.x.poste, nom: choisie.x.nom, lon: choisie.x.lon, lat: choisie.x.lat, altitude_m: choisie.x.alt, variables: choisie.x.params }) : undefined;
    const r = reponse(choisie.c, { ...base, poste: choisie.x, ou: f ? `${res!.lieu.nom}, station ${choisie.x.nom} (${fr(choisie.x.alt)}\u00a0m, à ${fr(f.distance_km)}\u00a0km)` : `${choisie.x.nom} (${fr(choisie.x.alt)}\u00a0m)` });
    const finie = arretee(choisie) ? `Cette série s'arrête le ${frDate(jourIso(choisie.c.dernier!))}.` : undefined;
    const courte = ans && !assez(choisie) ? `Série courte : ${choisie.longues} année${s(choisie.longues)} complète${s(choisie.longues)} seulement${nommee ? "" : ", et pas de station plus longue assez proche"}.` : undefined;
    return text({
      ...(res && !nommee ? { lieu: placeBlock(lieu, res) } : {}),
      ...r,
      resume: [r.resume, finie ?? "", courte ?? "", f?.pertinence === "faible" ? `Attention : ${f.avertissements[0] ?? "station éloignée"}` : ""].filter(Boolean).join(" "),
      station: {
        nom: choisie.x.nom, altitude_m: choisie.x.alt, annees_completes: choisie.longues,
        ...(f ? { distance_km: f.distance_km, ecart_altitude_m: f.ecart_altitude_m, pertinence: f.pertinence, avertissements: f.avertissements.length ? f.avertissements : undefined } : {}),
      },
      ...(comptes.length > 1 ? { autres_stations: comptes.filter((k) => k !== choisie && k.c.mesures).map((k) => `${k.x.nom} (${fr(k.x.alt)}\u00a0m, ${k.longues} année${s(k.longues)} complète${s(k.longues)})`) } : {}),
      limites: [...[finie, courte].filter((l): l is string => !!l), ...r.limites],
      nature: NATURE,
      sources,
    });
  } catch (err) {
    console.error(`source ${climat.SOURCE.id} indisponible:`, why(err));
    return { ...text(NON_LU), isError: true };
  }
}
