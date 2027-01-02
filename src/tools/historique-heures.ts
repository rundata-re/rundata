/**
 * historique_meteo with `mesure`, hour by hour: statistics over the hourly measurements of one station since 2000 (the
 * hours beyond a threshold, the means or the sums, by year, decade, season or calendar month), and by hour of the day:
 * « à quelle heure pleut-il le plus à Saint-Denis ? », « combien d'heures à 30 °C ou plus par an au Port ? ».
 *
 * One station at a time: one field of a station is some 315 rows and 1 MB at most, the whole island's 20 440 rows and 33
 * to 47 MB to hold in a Worker of 128 MB (measured on 02/01/2027).
 *
 * The rules are those of the days (historique-stats.ts): a year measured at less than 90 % is out of the means and the
 * extremes, a series whose level jumps says so. The hours are La Réunion's. The archive gives the rain, the gust and the
 * sunshine of an hour at the hour it ends: what fell at « 0 h » is of the day before, and of the year before on 1 January.
 */
import type { Cache } from "../cache.js";
import { resolvePlace } from "../places/resolve.js";
import * as climat from "../providers/climat.js";
import type { ColonneHoraire, HourField, PosteHoraire } from "../providers/climat.js";
import { kmh } from "../providers/meteofrance-stations.js";
import { why } from "../types.js";
import { rienTrouve } from "../vide.js";
import { slugify } from "../web/places.js";
import { credits, enTableaux, enumeration, fr, nombre, notFound, placeBlock, text } from "./format.js";
import { type Mesure, TOUTE_L_ILE } from "./historique-stats.js";
import { anneeDe, bornes, COMPLET, FIN, groupeDe, iso, joursDe, nomGroupe, nomUnite, type Par, PEU } from "./periodes.js";
import { fit, mieux, pluieDabord } from "./representativeness.js";

export type MesureHeure = Mesure | "temperature";
export type ParHeure = Par | "heure";
export interface QuestionHeures {
  mesure?: MesureHeure;
  au_moins?: number;
  au_plus?: number;
  par?: ParHeure;
}
/** Asked of the hours: the temperature (the days have its highest and its lowest), by hour of the day, or `detail` « heure ». */
export const enHeures = (q: QuestionHeures, detail?: "jour" | "heure") => q.mesure === "temperature" || q.par === "heure" || (detail === "heure" && q.mesure !== undefined);

interface Def {
  champ: HourField;
  nom: string;
  unite: string;
  lire: (v: number) => number;
  /** The value of the hour that ends at that time; the temperature is the one read at it. */
  duree?: true;
  /** Summed over a period, and in what unit; the others are averaged. */
  cumul?: { unite: string; lire: (v: number) => number };
  /** What the value of an hour is, said in the answer. */
  definition: string;
}
const round1 = (n: number) => Math.round(n * 10) / 10;
const FINIT = "l'heure « 14 h à 15 h » est celle qui finit à 15 h";
const TEMPERATURE: Def = {
  champ: "T", nom: "température relevée à chaque heure juste", unite: "°C", lire: (v) => v,
  definition: "Heure de La Réunion. La température est celle relevée à l'heure juste : le maximum du jour, pris entre deux relevés, peut être plus haut, et le minimum plus bas.",
};
const DEFS: Record<MesureHeure, Def> = {
  temperature: TEMPERATURE,
  tmax: TEMPERATURE,
  tmin: TEMPERATURE,
  pluie: { champ: "RR1", nom: "pluie d'une heure", unite: "mm", lire: (v) => v, duree: true, cumul: { unite: "mm", lire: (v) => v }, definition: `Heure de La Réunion. La pluie est celle tombée pendant l'heure : ${FINIT}.` },
  rafale: { champ: "FXI", nom: "plus forte rafale de l'heure", unite: "km/h", lire: kmh, duree: true, definition: `Heure de La Réunion. La rafale est la plus forte de l'heure : ${FINIT}.` },
  soleil: { champ: "INS", nom: "durée de soleil dans l'heure", unite: "min", lire: (v) => v, duree: true, cumul: { unite: "h", lire: (v) => v / 60 }, definition: `Heure de La Réunion. Le soleil est compté en minutes dans l'heure : ${FINIT}.` },
};
/** What a rain gauge tips at: below, no rain. */
const IL_PLEUT = 0.2;

/** The hourly archive starts there (scripts/build-climat-h.py). */
export const DEPUIS = "2000-01-01";
const DAY_MS = 86_400_000;
const LISTE = 10;
/** Complete years enough for a station to speak for a place: the archive has 27 at most, and 40 of its 102 gauges have 20. */
const ANNEES_LONGUES = 10;
const COUVERTE = 0.75;
const CANDIDATES = 5;
/** A poorly placed station further than this says nothing of the place: seven stations measure the sunshine by the hour. */
const TROP_LOIN_KM = 15;
const RECENT_MS = 92 * DAY_MS;

const frDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const s = (n: number) => (n > 1 ? "s" : "");

/**
 * Where the level of a station's hourly temperatures jumps, by the test of historique-stats.ts SAUTS on its yearly mean,
 * on its 12 h to 14 h or on its 4 h to 6 h (10 complete years at least, against the median of the stations of 15 or
 * more). Computed on 02/01/2027 over the archive since 2000.
 */
export const SAUTS_HEURES: Readonly<Record<string, number>> = {
  "97402240": 2022, // Bellevue Bras-Panon, +0,6
  "97413545": 2017, // Saint-Leu - CIRAD, −1,0
  "97413580": 2019, // Piton Saint-Leu, +0,7
  "97415566": 2017, // Maïdo, +1,4 at midday, −1,2 before dawn
  "97416415": 2012, // Pierrefonds - CIRAD, −0,6
  "97416463": 2011, // Pierrefonds-Aéroport, +0,7 before dawn
  "97422440": 2010, // Plaine des Cafres, +0,7 at midday
  "97424410": 2011, // Cilaos, +0,7 at midday
};

/**
 * Left out: the hourly temperatures of Hauts de Sainte-Rose (820 m) from 2 March to 3 May 2004, up to 11 °C above the
 * highest the same station gave for the same day (35,9 °C at 14 h on 13 March), though not marked doubtful.
 */
const ECARTEES = { poste: "97419320", nom: "Hauts de Sainte-Rose", du: Date.parse("2004-03-02") / DAY_MS, au: Date.parse("2004-05-03") / DAY_MS };

// --- The count ------------------------------------------------------------------------------------------------------

/** One hour of the day over some days: hours measured, within the threshold, with rain, and the sum of the values. */
interface Case { n: number; k: number; pluie: number; somme: number }
interface Unite { n: number; k: number; somme: number; heures: Case[] }
/** An hour: its value and its number since 1970, local time, the one it starts at for a `duree`. */
interface Heure { v: number; t: number }
export interface Compte {
  unites: Map<number, Unite>;
  mesures: number;
  total: number;
  hauts: Heure[];
  bas: Heure[];
  serie?: { n: number; fin: number };
  premier?: number;
  dernier?: number;
  ecartees: number;
}

function classer(xs: Heure[], x: Heure, avant: (x: Heure, y: Heure) => boolean) {
  if (xs.length === LISTE && !avant(x, xs[LISTE - 1])) return;
  let i = xs.length;
  while (i > 0 && avant(x, xs[i - 1])) i--;
  xs.splice(i, 0, x);
  if (xs.length > LISTE) xs.pop();
}
// The hours come in order: of equal values, the latest first.
const plusHaut = (x: Heure, y: Heure) => x.v >= y.v;
const plusBas = (x: Heure, y: Heure) => x.v <= y.v;

const vide = (): Unite => ({ n: 0, k: 0, somme: 0, heures: Array.from({ length: 24 }, () => ({ n: 0, k: 0, pluie: 0, somme: 0 })) });

/** One pass over the months of one station, in order, for the days from `du` to `au`. */
export function compter(rows: ColonneHoraire[], q: QuestionHeures & { mesure: MesureHeure }, du: string, au: string): Compte {
  const def = DEFS[q.mesure];
  const par = q.par === "heure" || !q.par ? "annee" : q.par;
  const [min, max] = [q.au_moins ?? -Infinity, q.au_plus ?? Infinity];
  const [t0, t1] = [(Date.parse(du) / DAY_MS) * 24, (Date.parse(au) / DAY_MS) * 24 + 23];
  const decale = def.duree ? 1 : 0;
  const c: Compte = { unites: new Map(), mesures: 0, total: 0, hauts: [], bas: [], ecartees: 0 };
  let suite = { t: NaN, n: 0 };
  for (const { poste, mois, data } of rows) {
    if (!data) continue;
    const col = JSON.parse(data) as (number | null)[];
    const [an, m] = [Math.floor(mois / 100), (mois % 100) - 1];
    const debut = (Date.UTC(an, m, 1) / DAY_MS) * 24 - decale;
    const unite = (a: number, b: number) => {
      const id = FIN[par](a, b);
      let u = c.unites.get(id);
      if (!u) c.unites.set(id, (u = vide()));
      return u;
    };
    let u: Unite | undefined;
    for (let i = Math.max(0, t0 - debut), stop = Math.min(col.length, t1 - debut + 1); i < stop; i++) {
      const brut = col[i];
      if (brut === null) continue;
      const t = debut + i;
      if (def === TEMPERATURE && poste === ECARTEES.poste && t >= ECARTEES.du * 24 && t < (ECARTEES.au + 1) * 24) {
        c.ecartees++;
        continue;
      }
      // The first hour of a month belongs, for what fell in it, to the month before.
      const ici = decale && i === 0 ? (m ? unite(an, m - 1) : unite(an - 1, 11)) : (u ??= unite(an, m));
      const v = def.lire(brut);
      const h = ici.heures[t % 24];
      c.mesures++;
      ici.n++;
      h.n++;
      ici.somme += v;
      h.somme += v;
      if (v >= IL_PLEUT) h.pluie++;
      c.premier ??= t;
      c.dernier = t;
      if (v < min || v > max) continue;
      c.total++;
      ici.k++;
      h.k++;
      suite = suite.t === t - 1 ? { t, n: suite.n + 1 } : { t, n: 1 };
      if (suite.n > (c.serie?.n ?? 0)) c.serie = { n: suite.n, fin: t };
      classer(c.hauts, { v, t }, plusHaut);
      classer(c.bas, { v, t }, plusBas);
    }
  }
  return c;
}

// --- The words ------------------------------------------------------------------------------------------------------

const jourDe = (t: number) => iso(Math.floor(t / 24) * DAY_MS);
/** « 14 h », or « 14 h à 15 h » for what is measured over the hour. */
const nomHeure = (def: Def, h: number) => (def.duree ? `${h}\u00a0h à ${h + 1}\u00a0h` : `${h}\u00a0h`);
/** In a sentence: « à 14 h », « de 14 h à 15 h ». */
const ditHeure = (def: Def, h: number) => `${def.duree ? "de" : "à"} ${nomHeure(def, h)}`;

function ditSeuil(q: QuestionHeures, unite: string): string {
  const v = (n: number) => `${fr(n)}\u00a0${unite}`;
  if (q.au_moins !== undefined && q.au_plus !== undefined) return q.au_moins === q.au_plus ? `de ${v(q.au_moins)}` : `de ${fr(q.au_moins)} à ${v(q.au_plus)}`;
  return q.au_moins !== undefined ? `d'au moins ${v(q.au_moins)}` : q.au_plus !== undefined ? `d'au plus ${v(q.au_plus)}` : "";
}

interface Contexte { q: QuestionHeures & { mesure: MesureHeure }; du: string; au: string; today: string; poste: PosteHoraire; ou: string }

function reponse(c: Compte, { q, du, au, today, poste, ou }: Contexte) {
  const def = DEFS[q.mesure];
  const seuil = ditSeuil(q, def.unite);
  const quoi = seuil ? `${def.nom} ${seuil}` : def.nom;
  const v = (n: number) => `${fr(n)}\u00a0${def.unite}`;
  const parHeure = q.par === "heure";
  const par = parHeure || !q.par ? "annee" : (q.par as Par);
  const [premier, dernier] = [c.premier === undefined ? undefined : jourDe(c.premier), c.dernier === undefined ? undefined : jourDe(c.dernier)];
  const span = `du ${frDate(premier ?? du)} au ${frDate(dernier ?? au)}`;
  const recent = (t: number) => Date.parse(today) - (t / 24) * DAY_MS < RECENT_MS;
  const ligne = (x: Heure) => `${frDate(jourDe(x.t))}, ${ditHeure(def, x.t % 24)} : ${v(x.v)}${recent(x.t) ? " (mesure récente)" : ""}`;
  const limites = [def.definition];

  const unites = [...c.unites].sort(([p], [r]) => p - r).map(([u, e]) => {
    const b = bornes(par, u);
    const note = b[1] >= today ? "en cours" : e.n < COMPLET * joursDe(b) * 24 ? "incomplète" : undefined;
    return { u, e, note, v: seuil ? e.k : def.cumul ? round1(def.cumul.lire(e.somme)) : round1(e.somme / e.n) };
  });
  const pleines = unites.filter((y) => !y.note);
  const moyenne = (ys: { v: number }[]) => round1(ys.reduce((t, y) => t + y.v, 0) / ys.length);
  const unite = def.cumul?.unite ?? def.unite;
  const champ = seuil ? "heures" : def.cumul ? `cumul_${unite}` : "moyenne";
  const dite = (n: number) => (seuil ? `${nombre(n)} heure${s(n)}` : `${fr(n)}\u00a0${unite}`);
  const phrases: string[] = [];

  let lignes: Record<string, unknown>[] = [];
  let extremes: Record<string, unknown> | undefined;
  if (!c.mesures) phrases.push(`${ou} : aucune mesure heure par heure de ${def.nom} ${span}.`);
  else if (parHeure) {
    // Whole years only, each season weighing the same; without any, every hour measured, and it is said.
    const prises = pleines.length ? pleines : unites;
    const cases = Array.from({ length: 24 }, (_, h) => prises.reduce((t, y) => {
      const x = y.e.heures[h];
      return { n: t.n + x.n, k: t.k + x.k, pluie: t.pluie + x.pluie, somme: t.somme + x.somme };
    }, { n: 0, k: 0, pluie: 0, somme: 0 }));
    const somme = cases.reduce((t, x) => t + x.somme, 0);
    const parAn = (k: number) => round1(k / pleines.length);
    const pluie = def.champ === "RR1" && !seuil;
    const val = (x: Case) => (!x.n ? null : seuil ? (pleines.length ? parAn(x.k) : x.k) : pluie ? (somme ? round1((100 * x.somme) / somme) : 0) : round1(x.somme / x.n));
    const nomVal = seuil ? (pleines.length ? "heures_par_an" : "heures") : pluie ? "part_de_la_pluie_pourcent" : def.champ === "INS" ? "minutes_en_moyenne" : "moyenne";
    lignes = cases.map((x, h) => ({
      heure: nomHeure(def, h), [nomVal]: val(x),
      ...(pluie ? { jours_ou_il_pleut_pourcent: x.n ? round1((100 * x.pluie) / x.n) : null } : {}),
    }));
    const base = pleines.length ? `sur ${pleines.length} année${s(pleines.length)} complète${s(pleines.length)}` : `sur ${nombre(c.mesures)} heures mesurées, sans année complète`;
    phrases.push(`${ou}, ${quoi}, par heure de la journée, ${span}, ${base}.`);
    // The three hours the most, the one the least; « 0 min » of sun at night says nothing.
    const tri = (f: (x: Case) => number | null) => cases.map((x, h) => ({ h, v: f(x) })).filter((x): x is { h: number; v: number } => x.v !== null).sort((x, y) => y.v - x.v || x.h - y.h);
    // What the figure is, said with the first only: « (5,9 % de la pluie), … (5,6 %) ».
    const unite1 = seuil ? (n: number) => ` heure${s(n)}${pleines.length ? " par an" : ""}` : () => (pluie ? "\u00a0% de la pluie" : `\u00a0${def.unite}`);
    const court = seuil ? "" : pluie ? "\u00a0%" : `\u00a0${def.unite}`;
    const trois = (ts: { h: number; v: number }[], premier: (n: number) => string, suite: string) => ts.slice(0, 3).map((x, i) => `${ditHeure(def, x.h)} (${fr(x.v)}${i ? suite : premier(x.v)})`).join(", ");
    const t = tri(val);
    const mots = { RR1: "Il tombe le plus de pluie", T: "Le plus chaud en moyenne", FXI: "Les plus fortes rafales en moyenne", INS: "Le plus de soleil" }[def.champ as "RR1" | "T" | "FXI" | "INS"];
    if (seuil && !c.total) phrases.push("Aucune heure mesurée à ce seuil par cette station.");
    else if (t.length && t[0].v > 0) {
      phrases.push(`${seuil ? "Le plus d'heures à ce seuil" : mots} : ${trois(t, unite1, court)}.`);
      const bas = t[t.length - 1];
      if (bas.v > 0) phrases.push(`Le moins : ${ditHeure(def, bas.h)} (${fr(bas.v)}${unite1(bas.v)}).`);
      if (pluie) phrases.push(`Il pleut le plus souvent : ${trois(tri((x) => (x.n ? round1((100 * x.pluie) / x.n) : null)), () => "\u00a0% des jours", "\u00a0%")}.`);
    }
    if (pluie) limites.push(`Une heure compte comme une heure de pluie à partir de ${fr(IL_PLEUT)}\u00a0mm.`);
    limites.push(pleines.length
      ? `Calculé sur les seules années mesurées à ${COMPLET * 100} % au moins : ${listeAnnees(pleines.map((y) => y.u))}.`
      : "Aucune année complète dans la période demandée : calculé sur toutes les heures mesurées, et l'heure qui ressort peut tenir à la saison ou à quelques jours.");
  } else if (seuil && !c.total) phrases.push(`${ou}, ${quoi}, ${span} : aucune heure mesurée à ce seuil par cette station, sur ${nombre(c.mesures)} mesurées.`);
  else {
    if (par === "annee" || par === "saison") {
      lignes = unites.map((y) => ({ [par]: nomUnite(par, y.u), [champ]: y.v, heures_mesurees: y.e.n, ...(y.note ? { note: y.note } : {}) }));
    } else {
      const groupes = new Map<number, typeof pleines>();
      for (const y of pleines) groupes.set(groupeDe(par, y.u), [...(groupes.get(groupeDe(par, y.u)) ?? []), y]);
      lignes = [...groupes].sort(([p], [r]) => p - r).map(([g, ys]) => ({
        [par]: nomGroupe(par, g), [par === "mois" || champ === "moyenne" ? `${champ}${champ === "moyenne" ? "" : "_en_moyenne"}` : `${champ}_par_an`]: moyenne(ys), annees_completes: ys.length,
        ...(par === "decennie" && ys.length < PEU ? { note: "peu d'années" } : {}),
      }));
    }
    phrases.push(seuil ? `${ou}, ${quoi}, ${span} : ${nombre(c.total)} heure${s(c.total)} sur ${nombre(c.mesures)} mesurées.` : `${ou}, ${def.nom}, ${span}, ${nombre(c.mesures)} heures mesurées.`);
    if ((par === "annee" || par === "decennie") && pleines.length) {
      const moy = moyenne(pleines);
      phrases.push(`En moyenne ${dite(moy)}${seuil || def.cumul ? " par an" : ""} sur ${pleines.length} année${s(pleines.length)} complète${s(pleines.length)}.`);
    }
    if (par !== "mois" && par !== "decennie") {
      const rang = (ys: typeof pleines) => {
        if (ys.length < PEU) return undefined;
        const trois = (sens: 1 | -1) => {
          const t = [...ys].sort((p, r) => sens * (r.v - p.v) || r.u - p.u);
          const egales = t.filter((y) => y.v === t[0].v).length;
          return egales > 3 ? [`${dite(t[0].v)} : ${egales} ${par === "saison" ? "saisons" : "années"}`] : t.slice(0, 3).map((y) => `${nomUnite(par, y.u)} : ${dite(y.v)}`);
        };
        return { le_plus: trois(1), ...(ys.every((y) => y.v === ys[0].v) ? {} : { le_moins: trois(-1) }) };
      };
      const dits: [string, ReturnType<typeof rang>][] = par === "annee" ? [["Années complètes", rang(pleines)]]
        : [["Saisons de novembre à avril", rang(pleines.filter((y) => y.u % 2 === 0))], ["Saisons de mai à octobre", rang(pleines.filter((y) => y.u % 2 === 1))]];
      for (const [nom, e] of dits) {
        if (!e) continue;
        phrases.push(`${nom}, le plus : ${e.le_plus.join(", ")}${e.le_moins ? `\u00a0; le moins : ${e.le_moins.join(", ")}` : ""}.`);
        extremes = par === "annee" ? e : { ...extremes, [slugify(nom).replaceAll("-", "_")]: e };
      }
    } else if (lignes.length) {
      phrases.push(`En moyenne${par === "decennie" && (seuil || def.cumul) ? " par an" : ""}, ${seuil ? "en heures" : `en ${unite}`} : ${lignes.map((l) => `${l[par]} ${fr(Object.values(l)[1] as number)}${l.note ? ` (${l.annees_completes} année${s(l.annees_completes as number)})` : ""}`).join("\u00a0; ")}.`);
    }
    if (unites.some((y) => y.note)) limites.push(`Les années, saisons ou mois en cours ou mesurés à moins de ${COMPLET * 100} % de leurs heures ne comptent ni dans les moyennes, ni parmi les plus hauts et les plus bas.`);
  }
  const annees = new Set([...c.unites.keys()].map((u) => anneeDe(par, u)));
  const trous = annees.size ? Array.from({ length: Math.max(...annees) - Math.min(...annees) + 1 }, (_, i) => Math.min(...annees) + i).filter((y) => !annees.has(y)) : [];
  if (trous.length) limites.push(`Aucune mesure en ${enumeration(trous.map(String))}.`);
  const saut = def === TEMPERATURE && par !== "mois" && !parHeure ? SAUTS_HEURES[poste.poste] : undefined;
  if (saut && pleines.some((y) => anneeDe(par, y.u) < saut) && pleines.some((y) => anneeDe(par, y.u) >= saut)) {
    const dit = `Le niveau de cette série change vers ${saut} (contrôle de rundata.re) : ne pas comparer les ${{ annee: "années", saison: "saisons", decennie: "décennies", mois: "" }[par]} avant et après.`;
    limites.push(dit);
    phrases.push(dit);
  } else if (par === "decennie") limites.push("Une station déplacée ou un appareil changé peut aussi faire bouger une série d'une décennie à l'autre.");
  if (c.ecartees) limites.push(`${ECARTEES.nom} : températures heure par heure du 2 mars au 3 mai 2004 écartées, bien plus hautes que le maximum de la même station ces jours-là (contrôle de rundata.re).`);

  // The single hours: the highest, or the lowest of a cold asked; « 0 mm » or « 60 min » ten times say nothing.
  const froid = q.au_plus !== undefined && q.au_moins === undefined;
  const liste = def.champ === "INS" || (froid && def !== TEMPERATURE) ? [] : froid ? c.bas : c.hauts;
  const serie = seuil && c.serie && c.serie.n > 1 ? { heures: c.serie.n, du: ditInstant(c.serie.fin - c.serie.n + 1, 0), au: ditInstant(c.serie.fin, def.duree ? 1 : 0) } : undefined;
  if (c.total && liste.length) {
    const x = liste[0];
    phrases.push(`L'heure la plus ${def === TEMPERATURE ? (froid ? "froide" : "chaude") : "forte"} : ${v(x.v)}, le ${frDate(jourDe(x.t))} ${ditHeure(def, x.t % 24)}${recent(x.t) ? " (mesure récente, que Météo-France peut encore corriger)" : ""}.`);
    if (liste.some((y) => recent(y.t))) limites.push("Mesure récente : de moins de trois mois, Météo-France peut encore la corriger.");
    limites.push("Les heures les plus hautes ou les plus basses sont celles de ces mesures, pas des records officiels.");
  }
  if (serie) phrases.push(`Plus longue suite : ${serie.heures} heures, du ${serie.du} au ${serie.au}.`);

  return {
    resume: phrases.join(" "),
    mesure: quoi,
    periode: { du: frDate(premier ?? du), au: frDate(dernier ?? au), dernier_jour_lu: dernier && frDate(dernier) },
    ...(c.mesures ? { total: { ...(seuil ? { heures: c.total } : {}), heures_mesurees: c.mesures, annees_completes: par === "annee" ? pleines.length : undefined } } : {}),
    ...(lignes.length ? { [`par_${q.par ?? "annee"}`]: enTableaux(lignes) } : {}),
    ...(extremes ? { extremes } : {}),
    ...(c.total && liste.length ? { [froid ? "heures_les_plus_basses" : "heures_les_plus_hautes"]: liste.map(ligne) } : {}),
    ...(serie ? { plus_longue_suite: serie } : {}),
    limites,
  };
}

/** « 28/02/2025 à 10 h », `plus` hours after the start of hour `t`. */
function ditInstant(t: number, plus: number): string {
  const x = t + plus;
  // The end of a day is said as its 24 h, not as the next day's 0 h.
  return plus && x % 24 === 0 ? `${frDate(jourDe(t))} à 24\u00a0h` : `${frDate(jourDe(x))} à ${x % 24}\u00a0h`;
}

/** « 2000, 2001, 2003 à 2008 et 2012 à 2026 ». */
function listeAnnees(ys: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < ys.length; i++) {
    const d = i;
    while (ys[i + 1] === ys[i] + 1) i++;
    out.push(...(i - d > 1 ? [`${ys[d]} à ${ys[i]}`] : ys.slice(d, i + 1).map(String)));
  }
  return enumeration(out);
}

// --- The question ---------------------------------------------------------------------------------------------------

const NON_LU = { erreur: "L'archive horaire de Météo-France ne répond pas pour le moment. Réessayer dans un moment.", consulter: climat.SOURCE_HORAIRE.url };
const NATURE = "mesures horaires des stations Météo-France, comptées par rundata.re";
const moisDe = (d: string) => +d.slice(0, 4) * 100 + +d.slice(5, 7);

/** `p`: the days asked, the whole archive without any. */
export async function statistiquesHeures(cache: Cache, lieu: string | undefined, q: QuestionHeures, p: { du: string; au: string }, now: Date) {
  const refus = (erreur: string) => ({ ...text({ erreur }), isError: true });
  if (!q.mesure) return refus("Il manque « mesure », la mesure à compter par heure : « temperature » (°C), « pluie » (mm), « rafale » (km/h) ou « soleil » (minutes).");
  if (q.au_moins !== undefined && q.au_plus !== undefined && q.au_moins > q.au_plus) return refus(`Seuils inversés : au_moins (${fr(q.au_moins)}) est plus grand que au_plus (${fr(q.au_plus)}).`);
  if (!climat.hourlyEnabled()) return refus("L'archive heure par heure n'est disponible que sur le serveur en ligne (https://rundata.re/mcp).");
  if (p.au < DEPUIS) return refus("L'archive heure par heure commence en 2000. Avant, les statistiques se font par jour : mesure « tmax », « tmin », « pluie », « rafale » ou « soleil », sans detail ni par « heure ».");
  if (!lieu?.trim() || TOUTE_L_ILE.test(lieu.trim())) {
    return refus("Heure par heure, les statistiques se font à une station : donner « lieu », une commune ou une station (« Saint-Denis », « Le Port »). Toute l'île en une question serait trop de mesures à lire : elle se compte par jour, avec mesure « tmax », « tmin », « pluie », « rafale » ou « soleil », sans detail ni par « heure ».");
  }
  const question = { ...q, mesure: q.mesure };
  const def = DEFS[q.mesure];
  const du = p.du < DEPUIS ? DEPUIS : p.du;
  const today = iso(now.getTime() + 4 * 3600_000);
  const sources = credits([climat.SOURCE_HORAIRE]);
  // What falls in the last hour of a day is at 0 h of the next one in the archive.
  const [m0, m1] = [moisDe(du), moisDe(iso(Date.parse(p.au) + DAY_MS))];
  try {
    const mesurent = (await climat.postesHoraires(cache)).value.filter((x) => x.params.includes(def.champ) && x.debut <= m1 && x.fin >= m0);
    const res = resolvePlace(lieu);
    const nommee = res?.lieu.type === "commune" ? undefined : mesurent.find((x) => slugify(x.nom) === slugify(lieu));
    if (!res && !nommee) return notFound(lieu);
    const station = (x: PosteHoraire) => ({ source: "mf_climatologie_horaire", id: x.poste, nom: x.nom, lon: x.lon, lat: x.lat, altitude_m: x.alt, variables: x.params });
    let proches = nommee ? [nommee] : [];
    if (!nommee) {
      const ranked = mesurent.map((x) => ({ x, f: fit(res!.lieu, station(x)), r: pluieDabord(res!.lieu, station(x)) })).sort((u, w) => (def.champ === "RR1" ? u.r - w.r : mieux(u.f, w.f)));
      const ouvertes = ranked.filter((r) => r.x.fin >= m1 - 100);
      const bonnes = (ouvertes.length ? ouvertes : ranked).filter((r) => r.f.pertinence !== "faible");
      proches = (bonnes.length ? bonnes.slice(0, CANDIDATES) : (ouvertes.length ? ouvertes : ranked).slice(0, 1)).map((r) => r.x);
    }
    const loin = res && !nommee && proches.length === 1 ? fit(res.lieu, station(proches[0])) : undefined;
    if (loin?.pertinence === "faible" && loin.distance_km > TROP_LOIN_KM) {
      rienTrouve("historique_meteo");
      return text({
        lieu: placeBlock(lieu, res!),
        resume: `Aucune station ne mesure heure par heure la ${def.nom} assez près de ${res!.lieu.nom}. La mieux placée est ${proches[0].nom} (${fr(proches[0].alt)}\u00a0m), à ${fr(loin.distance_km)}\u00a0km : ses mesures ne disent pas celles de ce lieu. Pour elles, donner son nom comme lieu.`,
        stations_qui_mesurent: mesurent.filter((x) => x.fin >= m1 - 100).map((x) => `${x.nom} (${fr(x.alt)}\u00a0m)`),
        nature: NATURE, sources,
      });
    }
    if (!proches.length) {
      rienTrouve("historique_meteo");
      return text({ ...(res ? { lieu: placeBlock(lieu, res) } : {}), resume: `Aucune station ne mesurait heure par heure la ${def.nom} près de ce lieu du ${frDate(du)} au ${frDate(p.au)}.`, nature: NATURE, sources });
    }
    // The stations read one after the other, the best placed first, up to one measured long enough; else the longest.
    const jours = joursDe([du, p.au]);
    const ans = Math.floor(jours / 365);
    const lues: { x: PosteHoraire; c: Compte; longues: number }[] = [];
    const assez = (k: (typeof lues)[number]) => (ans ? k.longues >= Math.min(ANNEES_LONGUES, COUVERTE * ans) : k.c.mesures >= COUVERTE * jours * 24);
    const arretee = (k: (typeof lues)[number]) => k.c.dernier !== undefined && Date.parse(p.au) / DAY_MS - k.c.dernier / 24 > 366;
    let choisie: (typeof lues)[number] | undefined;
    for (const x of proches) {
      const c = compter(await climat.colonneHoraire(def.champ, x.poste, m0, m1), question, du, p.au);
      const parAn = new Map<number, number>();
      const par = q.par === "heure" || !q.par ? "annee" : q.par;
      for (const [u, e] of c.unites) parAn.set(anneeDe(par, u), (parAn.get(anneeDe(par, u)) ?? 0) + e.n);
      const k = { x, c, longues: [...parAn.values()].filter((n) => n >= COMPLET * 8760).length };
      lues.push(k);
      if (assez(k) && !arretee(k)) {
        choisie = k;
        break;
      }
    }
    choisie ??= lues.reduce((m, k) => (k.longues > m.longues || (k.longues === m.longues && k.c.mesures > m.c.mesures) ? k : m));
    const { x, c, longues } = choisie;
    const f = res && !nommee ? fit(res.lieu, station(x)) : undefined;
    const r = reponse(c, { q: question, du, au: p.au, today, poste: x, ou: f ? `${res!.lieu.nom}, station ${x.nom} (${fr(x.alt)}\u00a0m, à ${fr(f.distance_km)}\u00a0km)` : `${x.nom} (${fr(x.alt)}\u00a0m)` });
    const finie = arretee(choisie) ? `Cette série s'arrête le ${frDate(jourDe(c.dernier!))}.` : undefined;
    const courte = ans && !assez(choisie) ? `Série courte : ${longues} année${s(longues)} complète${s(longues)} seulement${nommee ? "" : ", et pas de station plus longue assez proche"}.` : undefined;
    return text({
      ...(res && !nommee ? { lieu: placeBlock(lieu, res) } : {}),
      ...r,
      resume: [r.resume, finie ?? "", courte ?? "", f?.pertinence === "faible" ? `Attention : ${f.avertissements[0] ?? "station éloignée"}` : ""].filter(Boolean).join(" "),
      station: {
        nom: x.nom, altitude_m: x.alt, annees_completes: longues,
        ...(f ? { distance_km: f.distance_km, ecart_altitude_m: f.ecart_altitude_m, pertinence: f.pertinence, avertissements: f.avertissements.length ? f.avertissements : undefined } : {}),
      },
      limites: [...[finie, courte].filter((l): l is string => !!l), ...r.limites, ...(p.du < DEPUIS ? ["Une seule station, et depuis 2000 au plus tôt : l'archive heure par heure commence là."] : ["Une seule station."])],
      nature: NATURE,
      sources,
    });
  } catch (err) {
    console.error(`source ${climat.SOURCE_HORAIRE.id} indisponible:`, why(err));
    return { ...text(NON_LU), isError: true };
  }
}
