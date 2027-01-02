/**
 * temperature_mer with `mesure`: statistics over the whole archive of the sea (providers/mer-historique.ts), the water
 * by satellite since 2003 and the waves of the buoys since 1996: the days beyond a threshold, or the means, by year,
 * decade, season or calendar month, with the arguments of historique_meteo's. « Combien de jours par an la mer a-t-elle
 * dépassé 29 °C à Saint-Gilles ? », « en quels mois la houle atteint-elle 2,5 m à Saint-Pierre ? ».
 *
 * What it must not let believe: that the satellite's cell, 5 km wide and off the coast, is the lagoon; that a year or a
 * month half measured is a calm one; that two buoys of different years compare; that a day not measured is a day it did
 * not happen; that the day's highest waves and the day's mean are the same measure.
 */
import type { Place } from "../places/resolve.js";
import { resolvePlace } from "../places/resolve.js";
import { distanceKm } from "../geo.js";
import * as mh from "../providers/mer-historique.js";
import { why } from "../types.js";
import { rienTrouve } from "../vide.js";
import { credits, enTableaux, enumeration, fr, nombre, notFound, placeBlock, text } from "./format.js";
import { anneesDites, aujourdhui, dateDite, degres, EN_COURS, metres } from "./mer-historique.js";
import { bornes, COMPLET, FIN, groupeDe, iso, joursDe, MOIS_365, MOIS_366, nomGroupe, nomUnite, type Par, PEU } from "./periodes.js";

export const MESURES_MER = ["eau", "houle_max", "houle_moyenne"] as const;
export type MesureMer = (typeof MESURES_MER)[number];

interface Def {
  source: mh.Source;
  champ: mh.Champ;
  nom: string;
  unite: string;
  dit: (v: number) => string;
  /** How the day is held to the threshold. */
  quand: string;
}
const DEFS: Record<MesureMer, Def> = {
  eau: { source: "crw", champ: "sst", nom: "température de surface de la mer", unite: "°C", dit: degres, quand: "" },
  houle_max: { source: "candhis", champ: "hs_max", nom: "houle la plus forte du jour (hauteur significative)", unite: "m", dit: metres, quand: ", seuil atteint au moins une fois dans la journée" },
  houle_moyenne: { source: "candhis", champ: "hs_moy", nom: "houle moyenne du jour (hauteur significative)", unite: "m", dit: metres, quand: ", seuil atteint en moyenne sur la journée" },
};

const DAY_MS = 86_400_000;
const LISTE = 10;
/** A calendar month is compared with the others from this many days measured, over this many years. */
const MOIS_JOURS = 60;
const MOIS_ANNEES = 3;
/** A buoy long enough to speak for a place: this many years of ANNEE_JOURS days. Else the longest of those near. */
const ANNEES_LONGUES = 3;
const ANNEE_JOURS = 200;
/** Years named one by one in the summary. */
const NOMMEES = 6;

const s = (n: number) => (n > 1 ? "s" : "");
const r2 = (v: number) => Math.round(v * 100) / 100;
const jourIso = (t: number) => iso(t * DAY_MS);
const km = (d: number) => fr(Math.round(d * 10) / 10);

export interface QuestionMer {
  mesure?: MesureMer;
  au_moins?: number;
  au_plus?: number;
  par?: Par;
  date?: string;
}
/** Asked for statistics: a threshold or a grouping alone is, and is told what it lacks. */
export const enStatsMer = (q: QuestionMer) => q.mesure !== undefined || q.au_moins !== undefined || q.au_plus !== undefined || q.par !== undefined;

/** What is wrong with the question, in words, or undefined. */
function manque(q: QuestionMer): string | undefined {
  if (!q.mesure) return "Il manque « mesure », la mesure à compter : « eau » (température de la mer, en °C), « houle_max » (la plus forte houle du jour, en mètres) ou « houle_moyenne » (la houle moyenne du jour, en mètres). Exemple : mesure « eau » et au_moins 29 pour les jours à 29 °C ou plus.";
  if (q.date?.trim()) return "« date » et « mesure » ne vont pas ensemble : « date » donne un seul jour, « mesure » compte sur toute la série. Garder l'un des deux.";
  if (q.au_moins !== undefined && q.au_plus !== undefined && q.au_moins > q.au_plus) return `Seuils inversés : au_moins (${fr(q.au_moins)}) est plus grand que au_plus (${fr(q.au_plus)}).`;
  return undefined;
}

// --- The count ------------------------------------------------------------------------------------------------------

interface Jour {
  v: number;
  t: number;
}
/** Days measured, days within the threshold, sum of the values, years they are of. */
interface Unite {
  n: number;
  k: number;
  somme: number;
  annees: Set<number>;
}
interface Compte {
  unites: Map<number, Unite>;
  mesures: number;
  total: number;
  /** The days within the threshold, or every day without one. */
  jours: Jour[];
  serie?: { n: number; fin: number };
  premier: number;
  dernier: number;
  /** Years with ANNEE_JOURS days at least. */
  longues: number;
}

/** One pass over a point's years, in order. */
export function compterMer(rows: mh.Colonne[], q: Pick<QuestionMer, "au_moins" | "au_plus">, par: Par): Compte {
  const [min, max] = [q.au_moins ?? -Infinity, q.au_plus ?? Infinity];
  const c: Compte = { unites: new Map(), mesures: 0, total: 0, jours: [], premier: Infinity, dernier: -Infinity, longues: 0 };
  let suite = { t: NaN, n: 0 };
  for (const { annee, data } of [...rows].sort((a, b) => a.annee - b.annee)) {
    if (!data) continue;
    const debut = Date.UTC(annee, 0, 1) / DAY_MS;
    const mois = mh.bissextile(annee) ? MOIS_366 : MOIS_365;
    let n = 0;
    (JSON.parse(data) as (number | null)[]).forEach((v, i) => {
      if (typeof v !== "number") return;
      const t = debut + i;
      const id = FIN[par](annee, mois[i]);
      let u = c.unites.get(id);
      if (!u) c.unites.set(id, (u = { n: 0, k: 0, somme: 0, annees: new Set() }));
      n++;
      u.n++;
      u.somme += v;
      u.annees.add(annee);
      c.premier = Math.min(c.premier, t);
      c.dernier = t;
      if (v < min || v > max) return;
      u.k++;
      c.jours.push({ v, t });
      suite = { t, n: suite.t === t - 1 ? suite.n + 1 : 1 };
      if (suite.n > (c.serie?.n ?? 0)) c.serie = { n: suite.n, fin: t };
    });
    c.mesures += n;
    if (n >= ANNEE_JOURS) c.longues++;
  }
  c.total = c.jours.length;
  return c;
}

// --- The words ------------------------------------------------------------------------------------------------------

/** « d'au moins 29 °C », « d'au plus 1 m », « de 2 à 3 m »; empty without a threshold. */
function ditSeuil(q: QuestionMer, unite: string): string {
  const v = (n: number) => `${fr(n)}\u00a0${unite}`;
  if (q.au_moins !== undefined && q.au_plus !== undefined) return q.au_moins === q.au_plus ? `de ${v(q.au_moins)}` : `de ${fr(q.au_moins)} à ${v(q.au_plus)}`;
  return q.au_moins !== undefined ? `d'au moins ${v(q.au_moins)}` : q.au_plus !== undefined ? `d'au plus ${v(q.au_plus)}` : "";
}

interface Ligne {
  g: number;
  nom: string;
  /** Days within the threshold, or the mean. */
  v: number;
  n: number;
  part: number;
  /** Measured enough, and over: compared with the others. */
  compte: boolean;
  /** A decade's mean over its complete years. */
  par_an?: number;
  completes?: number;
  note?: string;
}

/** The groups of a count, each with the days measured beside those counted, and a word when it is not to be compared. */
function lignesDe(c: Compte, par: Par, seuil: boolean, today: string): Ligne[] {
  const unites = [...c.unites].sort(([a], [b]) => a - b).map(([u, e]) => {
    const b = bornes(par, u);
    // The series stops before the unit does (the archive some days late, a buoy removed): marked, were it nearly whole.
    const arret = b[1] > jourIso(c.dernier) ? `incomplète, mesurée jusqu'au ${dateDite(jourIso(c.dernier))}` : undefined;
    const note = b[1] >= today ? "en cours" : arret ?? (e.n < COMPLET * joursDe(b) ? "incomplète" : undefined);
    return { u, e, note };
  });
  const valeur = (k: number, n: number, somme: number) => (seuil ? k : r2(somme / n));
  const part = (k: number, n: number) => Math.round((1000 * k) / n) / 10;
  if (par === "annee" || par === "saison") {
    return unites.map(({ u, e, note }) => ({ g: u, nom: nomUnite(par, u), v: valeur(e.k, e.n, e.somme), n: e.n, part: part(e.k, e.n), compte: !note, ...(note ? { note } : {}) }));
  }
  const groupes = new Map<number, typeof unites>();
  for (const y of unites) groupes.set(groupeDe(par, y.u), [...(groupes.get(groupeDe(par, y.u)) ?? []), y]);
  return [...groupes].sort(([a], [b]) => a - b).map(([g, ys]) => {
    const somme = (f: (e: Unite) => number) => ys.reduce((t, y) => t + f(y.e), 0);
    const [n, k] = [somme((e) => e.n), somme((e) => e.k)];
    const base = { g, nom: nomGroupe(par, g), v: valeur(k, n, somme((e) => e.somme)), n, part: part(k, n) };
    if (par === "mois") {
      const annees = new Set(ys.flatMap((y) => [...y.e.annees])).size;
      const compte = n >= MOIS_JOURS && annees >= MOIS_ANNEES;
      return { ...base, compte, ...(compte ? {} : { note: `peu mesuré (${annees} année${s(annees)})` }) };
    }
    const pleines = ys.filter((y) => !y.note);
    const note = [
      ...(bornes("annee", g * 10 + 9)[1] >= today ? ["en cours"] : []),
      ...(pleines.length >= PEU ? [] : [pleines.length ? `${pleines.length} année${s(pleines.length)} complète${s(pleines.length)} seulement` : "aucune année complète"]),
    ].join(", ");
    return {
      ...base,
      compte: pleines.length > 0,
      completes: pleines.length,
      ...(pleines.length ? { par_an: seuil ? Math.round((10 * pleines.reduce((t, y) => t + y.e.k, 0)) / pleines.length) / 10 : r2(pleines.reduce((t, y) => t + y.e.somme / y.e.n, 0) / pleines.length) } : {}),
      ...(note ? { note } : {}),
    };
  });
}

const NOM_PAR: Record<Par, [string, string]> = { annee: ["année", "années"], decennie: ["décennie", "décennies"], saison: ["saison", "saisons"], mois: ["mois", "mois"] };
const pct = (v: number) => `${fr(v)}\u00a0%`;

/** What is compared, said: the highest groups and the lowest, among those measured enough. */
function comparer(ls: Ligne[], par: Par, seuil: boolean, def: Def): { phrase?: string; bloc?: Record<string, unknown> } {
  const ok = ls.filter((l) => l.compte);
  if (ok.length < 2) return {};
  // A month by its share of the days measured, a decade by its mean of a year, a year by its days.
  const cle = (l: Ligne) => (par === "decennie" ? l.par_an! : par === "mois" && seuil ? l.part : l.v);
  const dit = (l: Ligne) => (!seuil ? def.dit(cle(l)) : par === "mois" ? pct(l.part) : par === "decennie" ? `${fr(cle(l))} jour${s(cle(l))} par an` : `${nombre(l.v)} jour${s(l.v)}`);
  const trois = (ys: Ligne[], sens: 1 | -1) => {
    // « 0 jour » is never among the most.
    const t = [...ys].filter((l) => !seuil || sens < 0 || cle(l) > 0).sort((a, b) => sens * (cle(b) - cle(a)) || b.g - a.g);
    if (!t.length) return [];
    const egaux = t.filter((l) => cle(l) === cle(t[0]));
    return egaux.length > 3 ? [`${dit(t[0])} : ${egaux.length} ${NOM_PAR[par][1]}`] : t.slice(0, 3).map((l) => `${l.nom} : ${dit(l)}`);
  };
  // A handful of decades: all of them, in order.
  if (par === "decennie") {
    const tous = ok.map((l) => `${l.nom} : ${dit(l)}`);
    return { phrase: `En moyenne des années complètes, ${tous.join(", ")}.`, bloc: { [seuil ? "le_plus_de_jours" : "les_plus_hautes"]: trois(ok, 1).slice(0, 1), compares: ok.length } };
  }
  const [plus, moins] = !seuil ? ["les plus hautes moyennes", "les plus basses"] : par === "mois" ? ["la plus grande part des jours mesurés", "la plus petite"] : ["le plus de jours", "le moins"];
  const groupe = (ys: Ligne[], titre: string) => {
    if (ys.length < 2) return undefined;
    const egal = ys.every((l) => cle(l) === cle(ys[0]));
    const [haut, bas] = [trois(ys, 1), egal ? undefined : trois(ys, -1)];
    if (!haut.length) return { phrase: `${titre} : aucun jour à ce seuil.`, bloc: { compares: ys.length } };
    return {
      phrase: `${titre}, ${plus} : ${haut.join(", ")}${bas ? `\u00a0; ${moins} : ${bas.join(", ")}` : ""}.`,
      bloc: { [seuil ? "le_plus_de_jours" : "les_plus_hautes"]: haut, ...(bas ? { [seuil ? "le_moins_de_jours" : "les_plus_basses"]: bas } : {}), compares: ys.length },
    };
  };
  if (par === "saison") {
    const [ete, hiver] = [groupe(ok.filter((l) => l.g % 2 === 0), "Saisons complètes de novembre à avril"), groupe(ok.filter((l) => l.g % 2 === 1), "Saisons complètes de mai à octobre")];
    return { phrase: [ete?.phrase, hiver?.phrase].filter(Boolean).join(" "), bloc: { ...(ete ? { novembre_a_avril: ete.bloc } : {}), ...(hiver ? { mai_a_octobre: hiver.bloc } : {}) } };
  }
  return groupe(ok, par === "annee" ? "Années complètes" : "Par mois") ?? {};
}

/** The groups not compared, in one sentence: the summary alone must not let a half-measured year pass for a low one. */
function ecartees(ls: Ligne[], par: Par, seuil: boolean, def: Def): string[] {
  if (par === "decennie") {
    const peu = ls.filter((l) => l.note);
    return peu.length ? [`À lire avec prudence : ${peu.map((l) => `${l.nom} (${l.note})`).join(", ")}.`] : [];
  }
  const out: string[] = [];
  for (const l of ls.filter((x) => x.note === "en cours")) out.push(`${NOM_PAR[par][0] === "année" ? "Année" : "Saison"} en cours, hors comparaison : ${l.nom}, ${seuil ? `${nombre(l.v)} jour${s(l.v)}` : def.dit(l.v)} sur ${nombre(l.n)} jour${s(l.n)} mesuré${s(l.n)}.`);
  const inc = ls.filter((l) => l.note && l.note !== "en cours");
  if (inc.length) {
    const noms = inc.slice(0, NOMMEES).map((l) => `${l.nom} (${nombre(l.n)} jour${s(l.n)} mesuré${s(l.n)}${/, mesurée( jusqu'au .*)/.exec(l.note!)?.[1].replace(/^/, ",") ?? ""})`);
    const titre = par === "mois" ? "Mois trop peu mesurés" : `${par === "annee" ? "Années" : "Saisons"} incomplètes`;
    out.push(`${titre}, hors comparaison : ${noms.join(", ")}${inc.length > NOMMEES ? ` et ${inc.length - NOMMEES} autre${s(inc.length - NOMMEES)}` : ""}.`);
  }
  return out;
}

interface Contexte {
  q: QuestionMer & { mesure: MesureMer };
  par: Par;
  today: string;
}

/** One point's statistics: the sentences, and the figures under them. */
function unPoint(c: Compte, x: Contexte, ou: string) {
  const def = DEFS[x.q.mesure];
  const seuil = ditSeuil(x.q, def.unite);
  const ls = lignesDe(c, x.par, !!seuil, x.today);
  const span = `du ${dateDite(jourIso(c.premier))} au ${dateDite(jourIso(c.dernier))}`;
  const phrases = [
    !seuil ? `${ou}, ${def.nom}, ${span}, ${nombre(c.mesures)} jours mesurés.`
      : c.total ? `${ou}, ${def.nom} ${seuil}, ${span} : ${nombre(c.total)} jour${s(c.total)} sur ${nombre(c.mesures)} mesurés (${pct(Math.round((1000 * c.total) / c.mesures) / 10)})${def.quand}.`
        : `${ou}, ${def.nom} ${seuil}, ${span} : aucun jour à ce seuil sur ${nombre(c.mesures)} mesurés.`,
  ];
  const rien = !!seuil && !c.total;
  const comparaison = rien ? {} : comparer(ls, x.par, !!seuil, def);
  if (!rien) {
    const pleines = x.par === "annee" ? ls.filter((l) => l.compte) : [];
    if (pleines.length >= PEU) {
      const m = pleines.reduce((t, l) => t + l.v, 0) / pleines.length;
      const arrondi = Math.round(m * 10) / 10;
      phrases.push(`En moyenne ${seuil ? `${fr(arrondi)} jour${s(arrondi)} par an` : def.dit(m)} sur ${pleines.length} années complètes.`);
    }
    phrases.push(comparaison.phrase ?? `Trop peu ${x.par === "mois" ? "de mois assez mesurés" : `${x.par === "saison" ? "de saisons" : "d'années"} complètes pour les comparer`}.`);
  }
  phrases.push(...ecartees(ls, x.par, !!seuil, def));
  // The lowest days for « au plus » alone; the highest else.
  const bas = x.q.au_plus !== undefined && x.q.au_moins === undefined;
  const tries = [...c.jours].sort((a, b) => (bas ? a.v - b.v : b.v - a.v) || b.t - a.t).slice(0, LISTE);
  if (tries.length) phrases.push(`Le jour le plus ${bas ? "bas" : "haut"} : ${def.dit(tries[0].v)}, le ${dateDite(jourIso(tries[0].t))}.`);
  const serie = seuil && c.serie && c.serie.n > 1 ? { jours: c.serie.n, du: dateDite(jourIso(c.serie.fin - c.serie.n + 1)), au: dateDite(jourIso(c.serie.fin)) } : undefined;
  if (serie) phrases.push(`Plus longue suite : ${serie.jours} jours, du ${serie.du} au ${serie.au}.`);
  return {
    resume: phrases.join(" "),
    mesure: seuil ? `${def.nom} ${seuil}` : def.nom,
    periode: { du: dateDite(jourIso(c.premier)), au: dateDite(jourIso(c.dernier)) },
    total: { ...(seuil ? { jours: c.total } : {}), jours_mesures: c.mesures },
    [`par_${x.par}`]: enTableaux(ls.map((l) => ({
      [x.par]: l.nom, [seuil ? "jours" : "moyenne"]: l.v, jours_mesures: l.n,
      ...(seuil ? { part_des_jours_mesures_pct: l.part } : {}),
      ...(x.par === "decennie" ? { [seuil ? "jours_par_annee_complete" : "moyenne_des_annees_completes"]: l.par_an ?? null, annees_completes: l.completes } : {}),
      ...(l.note ? { note: l.note } : {}),
    }))),
    ...(comparaison.bloc ? { extremes: comparaison.bloc } : {}),
    ...(tries.length ? { [bas ? "jours_les_plus_bas" : "jours_les_plus_hauts"]: tries.map((j) => `${dateDite(jourIso(j.t))} : ${def.dit(j.v)}`) } : {}),
    ...(serie ? { plus_longue_suite: serie } : {}),
  };
}

// --- What could mislead ---------------------------------------------------------------------------------------------

const MAILLE = "Satellite : une maille de 5 km de côté, au large. Ce n'est ni la température à la plage, ni celle du lagon.";
// NOAA's own page on its series (coralreefwatch.noaa.gov/product/5km/methodology.php, read 02/01/2027).
const RACCORD = "La série de NOAA change de chaîne de calcul en octobre 2016, avec un raccord d'un mois : un petit écart entre les années d'avant et d'après peut en venir.";
function limitesDe(x: Contexte): string[] {
  const def = DEFS[x.q.mesure];
  const complet = x.par === "mois"
    ? `Un mois compte dans la comparaison avec au moins ${MOIS_JOURS} jours mesurés, sur au moins ${MOIS_ANNEES} années.`
    : `Une année ou une saison en cours, que la série n'a pas finie, ou mesurée à moins de ${COMPLET * 100} % de ses jours, n'est pas comparée aux autres.`;
  return def.source === "crw"
    ? [MAILLE, mh.CRW_POURQUOI, ...(x.par === "mois" ? [] : [RACCORD]), complet]
    : [
        "Un jour sans mesure n'est pas compté, même si la houle y était forte\u00a0; il coupe aussi une suite de jours.",
        ...(x.q.mesure === "houle_max" ? ["Les premières années, la bouée mesurait toutes les 3 heures et non toutes les 30 minutes : la plus forte houle d'un jour a pu lui échapper."] : []),
        "Hauteur significative : la moyenne du tiers des plus hautes vagues, au large. Des vagues isolées sont bien plus hautes.",
        complet,
      ];
}

const NATURE: Record<mh.Source, string> = {
  crw: "température de surface estimée par satellite, analyse quotidienne de NOAA Coral Reef Watch (CoralTemp), jours comptés par rundata.re",
  candhis: "mesures des houlographes du réseau Candhis (Cerema), jours comptés par rundata.re",
};
const PAGE = "https://rundata.re/mer/historique";
const COMPARER_BOUEES = "Deux bouées n'ont pas mesuré les mêmes années : ne pas comparer leurs nombres de jours.";

/** The island's four satellite points, which measure the same days: one table, a column a point. */
function satelliteIle(points: { p: mh.PointMer; c: Compte }[], x: Contexte) {
  const def = DEFS.eau;
  const seuil = ditSeuil(x.q, def.unite);
  const tous = points.map(({ p, c }) => ({ p, c, ls: lignesDe(c, x.par, !!seuil, x.today) }));
  const phrases = tous.map(({ p, c, ls }) => {
    const plus = comparer(ls, x.par, !!seuil, def).bloc as { le_plus_de_jours?: string[]; les_plus_hautes?: string[] } | undefined;
    const haut = (plus?.le_plus_de_jours ?? plus?.les_plus_hautes)?.[0];
    return `${p.nom} : ${seuil ? `${nombre(c.total)} jour${s(c.total)} sur ${nombre(c.mesures)} mesurés` : `${nombre(c.mesures)} jours mesurés`}${haut && (c.total || !seuil) ? `, au plus haut ${haut}` : ""}`;
  });
  const groupes = new Map<number, { nom: string; n: number; notes: Set<string>; v: Record<string, number | null> }>();
  for (const { p, ls } of tous) {
    for (const l of ls) {
      const g = groupes.get(l.g) ?? { nom: l.nom, n: l.n, notes: new Set<string>(), v: {} };
      groupes.set(l.g, g);
      g.n = Math.min(g.n, l.n);
      if (l.note) g.notes.add(l.note);
      g.v[p.nom] = x.par === "decennie" ? (l.par_an ?? null) : x.par === "mois" && seuil ? l.part : l.v;
    }
  }
  const hors = [...groupes].sort(([a], [b]) => a - b).filter(([, g]) => g.notes.size).map(([, g]) => `${g.nom} (${[...g.notes].join(", ")}, ${nombre(g.n)} jour${s(g.n)} mesuré${s(g.n)})`);
  const unite = !seuil ? "moyenne, en °C" : x.par === "mois" ? "part des jours mesurés, en %" : x.par === "decennie" ? "jours par année complète" : "jours";
  const du = Math.min(...points.map(({ c }) => c.premier));
  const au = Math.max(...points.map(({ c }) => c.dernier));
  return {
    resume: [`Au large de quatre points de l'île, ${def.nom}${seuil ? ` ${seuil}` : ""}, du ${dateDite(jourIso(du))} au ${dateDite(jourIso(au))}. ${phrases.join("\u00a0; ")}.`, ...(hors.length ? [`${x.par === "decennie" ? "À lire avec prudence" : "Hors comparaison"} : ${hors.slice(0, NOMMEES).join(", ")}${hors.length > NOMMEES ? ` et ${hors.length - NOMMEES} autre${s(hors.length - NOMMEES)}` : ""}.`] : []), "Satellite, maille de 5 km au large : pas la plage ni le lagon."].join(" "),
    mesure: seuil ? `${def.nom} ${seuil}` : def.nom,
    periode: { du: dateDite(jourIso(du)), au: dateDite(jourIso(au)) },
    valeurs: unite,
    [`par_${x.par}`]: enTableaux([...groupes].sort(([a], [b]) => a - b).map(([, g]) => ({ [x.par]: g.nom, ...g.v, jours_mesures: g.n, ...(g.notes.size ? { note: [...g.notes].join(", ") } : {}) }))),
    dernier: au,
  };
}

// --- The question ---------------------------------------------------------------------------------------------------

const TOUTE_L_ILE = /^(?:toute?\s+)?(?:l['’ ]?\s*)?(?:[iî]le(?:\s+de\s+la\s+r[ée]union)?|(?:la\s+)?r[ée]union|974)$/i;

/** `rayon`: how far a buoy speaks for a place, in km. */
export async function statistiquesMer(lieu: string | undefined, question: QuestionMer, rayon: number, now: Date) {
  const faux = manque(question);
  if (faux) return { ...text({ erreur: faux }), isError: true };
  if (!mh.enabled()) return { ...text({ erreur: "L'historique de la mer n'est disponible que sur le serveur en ligne (https://rundata.re/mcp).", consulter: PAGE }), isError: true };
  const q = question as Contexte["q"];
  const def = DEFS[q.mesure];
  const x: Contexte = { q, par: q.par ?? "annee", today: aujourdhui(now) };
  const ile = !lieu?.trim() || TOUTE_L_ILE.test(lieu.trim());
  const res = ile ? undefined : resolvePlace(lieu!);
  if (!ile && !res) return notFound(lieu!);
  const source = def.source === "crw" ? mh.SOURCE_CRW : mh.SOURCE_CANDHIS;
  try {
    const { points, rows } = await mh.colonne(def.source, def.champ);
    const lus = points.map((p) => ({ p, c: compterMer(rows.filter((r) => r.point === p.point), q, x.par) })).filter(({ c }) => c.mesures);
    if (!lus.length) return text({ resume: EN_COURS, page: PAGE, sources: credits([source]) });
    const fin = (dernier: number) => ({ limites: limitesDe(x), nature: NATURE[def.source], jour_mesure: jourIso(dernier), page: PAGE, sources: credits([source]) });
    if (!res) {
      if (def.source === "crw") {
        const { dernier, ...r } = satelliteIle(lus, x);
        return text({ ...r, ...fin(dernier) });
      }
      // Each buoy on its own, never one against another nor added up: their years differ.
      const seuil = ditSeuil(q, def.unite);
      const bouees = lus.sort((a, b) => b.c.mesures - a.c.mesures).map(({ p, c }) => {
        const top = comparer(lignesDe(c, x.par, !!seuil, x.today), x.par, !!seuil, def).bloc;
        return {
          bouee: p.nom, periode: `${dateDite(jourIso(c.premier))} au ${dateDite(jourIso(c.dernier))}`,
          ...(seuil ? { jours: c.total, part_des_jours_mesures_pct: Math.round((1000 * c.total) / c.mesures) / 10 } : { moyenne: r2(c.jours.reduce((t, j) => t + j.v, 0) / c.mesures) }),
          jours_mesures: c.mesures,
          ...(top && (c.total || !seuil) && x.par !== "saison" ? { [seuil ? "le_plus_de_jours" : "les_plus_hautes"]: (top.le_plus_de_jours ?? top.les_plus_hautes) as string[] } : {}),
        };
      });
      const lignes = lus.map(({ p, c }) => `${p.nom} (${anneesDites({ du: +jourIso(c.premier).slice(0, 4), au: +jourIso(c.dernier).slice(0, 4) })}) : ${seuil ? `${nombre(c.total)} jour${s(c.total)} sur ${nombre(c.mesures)} mesurés` : def.dit(c.jours.reduce((t, j) => t + j.v, 0) / c.mesures)}`);
      return text({
        resume: `Houle mesurée, bouée par bouée, ${def.nom}${seuil ? ` ${seuil}` : ""}. ${lignes.join("\u00a0; ")}. ${COMPARER_BOUEES} Avec un lieu, le détail ${x.par === "mois" ? "par mois" : `par ${NOM_PAR[x.par][0]}`} de sa bouée.`,
        mesure: seuil ? `${def.nom} ${seuil}` : def.nom,
        bouees: enTableaux(bouees),
        ...fin(Math.max(...lus.map(({ c }) => c.dernier))),
      });
    }
    const place: Place = res.lieu;
    const proches = lus.map((l) => ({ ...l, d: distanceKm(place.lon, place.lat, l.p.lon, l.p.lat) })).sort((a, b) => a.d - b.d);
    if (def.source === "crw") {
      const { p, c, d } = proches[0];
      const r = unPoint(c, x, `Au large de ${p.nom} (satellite, maille de 5 km à ${km(d)} km ${place.nom === p.nom ? "du lieu" : `de ${place.nom}`}, pas le lagon)`);
      return text({ lieu: placeBlock(lieu!, res), ...r, point: { au_large_de: p.nom, distance_km: Math.round(d * 10) / 10, maille_km: 5 }, ...fin(c.dernier) });
    }
    const pres = proches.filter((l) => l.d <= rayon);
    const dites = (ls: typeof proches) => ls.map((l) => `${l.p.nom} (${anneesDites({ du: +jourIso(l.c.premier).slice(0, 4), au: +jourIso(l.c.dernier).slice(0, 4) })}, ${nombre(l.c.mesures)} jours mesurés, à ${km(l.d)} km)`);
    if (!pres.length) {
      rienTrouve("temperature_mer");
      return text({ lieu: placeBlock(lieu!, res), resume: `Aucune bouée n'a mesuré la houle à moins de ${rayon} km de ce lieu. Les plus proches : ${enumeration(dites(proches.slice(0, 2)))}.`, ...fin(proches[0].c.dernier) });
    }
    const choisie = pres.find((l) => l.c.longues >= ANNEES_LONGUES) ?? pres.reduce((m, l) => (l.c.mesures > m.c.mesures ? l : m));
    const autres = pres.filter((l) => l !== choisie);
    const r = unPoint(choisie.c, x, `Bouée « ${choisie.p.nom} », à ${km(choisie.d)} km`);
    const finie = Date.parse(x.today) / DAY_MS - choisie.c.dernier > 366 ? `Cette bouée ne mesure plus depuis le ${dateDite(jourIso(choisie.c.dernier))} : rien sur les années suivantes.` : undefined;
    const courte = choisie.c.longues < ANNEES_LONGUES ? `Série courte : ${nombre(choisie.c.mesures)} jours mesurés en tout, et pas de bouée plus longue à moins de ${rayon} km.` : undefined;
    const mots = [courte, finie].filter((m): m is string => !!m);
    const bloc = fin(choisie.c.dernier);
    return text({
      lieu: placeBlock(lieu!, res), ...r,
      resume: [r.resume, ...mots].join(" "),
      bouee: { nom: choisie.p.nom, distance_km: Math.round(choisie.d * 10) / 10, credit: choisie.p.credit },
      ...(autres.length ? { autres_bouees: dites(autres) } : {}),
      ...bloc,
      limites: [...mots, ...(autres.length ? [COMPARER_BOUEES] : []), ...bloc.limites],
    });
  } catch (err) {
    console.error(`source ${source.id} indisponible:`, why(err));
    return { ...text({ erreur: "L'archive de la mer ne répond pas pour le moment. Réessayer dans un moment.", consulter: PAGE }), isError: true };
  }
}
