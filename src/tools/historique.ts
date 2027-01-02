/**
 * historique_meteo: the weather that was, measured by the Météo-France stations of the island, day by day back to the
 * station's first year, against the 1991-2020 normal and the station's records. « Il a beaucoup plu ce mois-ci ? »,
 * « il fait gris tous les jours depuis deux semaines ? », « quelle température hier à Cilaos ? », « record de chaleur
 * à Gillot ? », « il y a 20 ans ce jour-là ? ».
 *
 * Each kind of measurement comes from the best station that has it over the period (the same choice as meteo_actuelle:
 * distance, altitude, side of the island), since a rain gauge is often closer than a full station and only about
 * fifteen stations measure sunshine.
 *
 * For a few days (and back to 2000), the answer also goes hour by hour, from the hourly archive: « à quelle heure a-t-il
 * plu hier ? », « le soleil s'est caché à quelle heure ? », « rafale max cette nuit ? ». The hourly file of the current
 * period is published every morning with the night that just ended, so today's first hours are there too.
 */
import type { Cache } from "../cache.js";
import { type Place, resolvePlace } from "../places/resolve.js";
import * as climat from "../providers/climat.js";
import { type Field, type HourField, type Month, type Poste, type PosteHoraire, type Year } from "../providers/climat.js";
import { kmh, SOURCE as METEOFRANCE, STATIONS_974, VEILLE, type Veille } from "../providers/meteofrance-stations.js";
import { compass } from "../geo.js";
import type { Station } from "../types.js";
import { why } from "../types.js";
import { a, credits, fr, notFound, placeBlock, text } from "./format.js";
import { fit, mieux, pluieDabord } from "./representativeness.js";
import { gaugesOf } from "./pluie-commune.js";
import * as meteorOi from "../providers/meteor-oi.js";
import * as uv from "../providers/uv.js";
import * as uvMesure from "../providers/uv-mesure.js";
import { autorisee } from "../providers/autorisations.js";
import { rienTrouve } from "../vide.js";
import { meteoPath, pageOf, slugify } from "../web/places.js";
import { SITE_URL } from "./citer.js";
import { enHeures, type QuestionHeures, statistiquesHeures } from "./historique-heures.js";
import { enStats, type Question, statistiquesMeteo } from "./historique-stats.js";

/** Up to this many days, one row per day; up to 2 years one per month; beyond, one per year. */
const DAILY_MAX = 62;
const MONTHLY_MAX = 731;
/** The longest period one answer reads: every year read is a row of every station tried, to parse within the Worker's CPU time. */
const YEARS_MAX = 10;
const DEFAULT_DAYS = 30;
/**
 * A station speaks for a period when it measured at least this share of its days; below it, its rain is given without a
 * percentage of the normal. Over 71 009 whole windows of 30 days at the stations with a normal (1991-2026), one block of
 * days kept: with 24 days of 30 the percentage falls in another class of /historique (under 80 %, over 125 %) than the
 * whole window's 18 % of the time, with 18 days 30 %, with 15 days 34 %; over 365 days, 18, 29 and 34 %.
 */
const COVERAGE = 0.6;
/** Below this share of the possible sunshine, a day is grey. */
export const GREY_SIGMA = 30;
const SUNNY_SIGMA = 70;
const CANDIDATES = 8;
const LONG_CANDIDATES = 2;
/**
 * Beyond this difference of altitude with the place, the rain is also given at the station on the other side of the
 * place's altitude (higher when the first is lower). Over the 3 907 places of the island and each month from January
 * to October 2026, the rain of the station chosen and of the best one on the other side differ alike up to 150 m
 * (ratio of the larger to the smaller, 5 mm added to each, 2,2 at the 75th percentile and 3,6 at the 90th), then more
 * and more (2,6 and 4,2 from 150 to 200 m, 2,8 and 5,3 beyond). The same 150 m as the warning and the « bonne »
 * relevance of representativeness.ts. Petite-Île (306 m), from 1 to 23 October 2026: 2 mm at Pierrefonds (21 m), 12,7 mm
 * at Bras-Long (510 m), 15 and 17 km away.
 */
export const AUTRE_ALTITUDE_M = 150;
/** Hour by hour on its own up to this many days, on demand up to HOURLY_MAX. */
const HOURLY_AUTO = 3;
const HOURLY_MAX = 7;
const HOURLY_FROM = "2000-01-01";
const HOURLY_CANDIDATES = 3;
/** A rain gauge counts by 0.2 mm: one tip is rain. */
const RAIN_HOUR_MM = 0.2;
/** An hour with at least this many minutes of sunshine is sunny. */
const SUNNY_HOUR_MIN = 30;

// The island without a place: one station per climate (north coast, west, south, east, the Hauts, the cirques).
const TOUR = [
  ["97418110", "nord (Saint-Denis)"],
  ["97415590", "ouest (côte sous le vent)"],
  ["97416463", "sud (Saint-Pierre)"],
  ["97410238", "est (au vent)"],
  ["97422440", "Hauts (Plaine des Cafres)"],
  ["97424410", "cirque de Cilaos"],
] as const;

/** How many stations of reference /historique compares to the normal: one per climate. */
export const STATIONS_REFERENCE = TOUR.length;

export const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const DAY_MS = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const frDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const round1 = (n: number) => Math.round(n * 10) / 10;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export interface Period {
  du: string;
  au: string;
}

/** « 2026-10-01 », « 01/10/2026 », « 01/10 », « 2026-10 » (a month), « 2006 » (a year); null when not a date. */
export function parseDate(s: string, end: boolean, today: string): string | null {
  const t = s.trim();
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t))) return t;
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t))) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  if ((m = /^(\d{1,2})\/(\d{1,2})$/.exec(t))) {
    const d = `${today.slice(0, 4)}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    return d > today ? `${+today.slice(0, 4) - 1}${d.slice(4)}` : d;
  }
  if ((m = /^(\d{4})-(\d{2})$/.exec(t))) return end ? `${t}-${String(daysIn(+m[1], +m[2])).padStart(2, "0")}` : `${t}-01`;
  if ((m = /^(\d{4})$/.exec(t))) return end ? `${t}-12-31` : `${t}-01-01`;
  return null;
}

/**
 * The period asked: `jours` days up to yesterday, or from `du` to `au` (either alone means one day, month or year).
 * `today`: the hours of today may be asked (the hourly archive has the night that just ended), not only up to yesterday.
 * `longue`: for the statistics, which read one field: as many years as asked.
 */
export function period(now: Date, jours?: number, du?: string, au?: string, today = false, longue = false): Period | { erreur: string } {
  const yesterday = iso(now.getTime() + 4 * 3600_000 - DAY_MS);
  const last = today ? iso(now.getTime() + 4 * 3600_000) : yesterday;
  if (du || au) {
    // A day without its year read against today, not yesterday: « 01/01 » asked on 01/01 is today (TODAY below), not a year ago.
    const ref = iso(now.getTime() + 4 * 3600_000);
    const from = parseDate(du ?? au!, false, ref);
    const to = parseDate(au ?? du!, true, ref);
    if (!from || !to) return { erreur: "Date non comprise : écrire « 2026-10-01 », « 01/10/2026 », « 2026-10 » (un mois) ou « 2006 » (une année)." };
    const p = from <= to ? { du: from, au: to } : { du: to, au: from };
    if (p.au > last) p.au = last;
    if (p.du > p.au) return { erreur: p.du === iso(now.getTime() + 4 * 3600_000) ? TODAY : `Pas encore de mesure pour cette date : ${LOADED}. Pour aujourd'hui, voir meteo_actuelle.` };
    if (!longue && +p.au.slice(0, 4) - +p.du.slice(0, 4) >= YEARS_MAX) return { erreur: `Période trop longue : ${YEARS_MAX} ans au plus par question.` };
    return p;
  }
  const n = Math.min(Math.max(Math.round(jours ?? DEFAULT_DAYS), 1), YEARS_MAX * 365);
  return { du: iso(Date.parse(yesterday) - (n - 1) * DAY_MS), au: yesterday };
}

function* days(p: Period): Generator<string> {
  for (let t = Date.parse(p.du); t <= Date.parse(p.au); t += DAY_MS) yield iso(t);
}

const asStation = (p: Poste): Station => ({ source: "mf_climatologie", id: p.poste, nom: p.nom, lon: p.lon, lat: p.lat, altitude_m: p.alt, variables: p.params });

/** Daylight from sunrise to sunset, in minutes: what SIGMA divides the sunshine by, for the stations without it. */
function daylight(lat: number, doy: number): number {
  const decl = 23.44 * Math.sin(((2 * Math.PI) / 365) * (doy - 81));
  const r = Math.PI / 180;
  const x = -Math.tan(lat * r) * Math.tan(decl * r);
  return ((2 * Math.acos(Math.max(-1, Math.min(1, x)))) / r / 15) * 60;
}

interface Series {
  poste: Poste;
  ys: Map<number, Year>;
}

const value = (s: Series | undefined, f: Field, d: string) => (s ? climat.valueOn(s.ys, f, d) : null);
const share = (s: Series, f: Field, p: Period) => {
  let n = 0;
  let got = 0;
  for (const d of days(p)) {
    n++;
    if (climat.valueOn(s.ys, f, d) != null) got++;
  }
  return got / n;
};

function sigmaOn(s: Series, d: string): number | null {
  const sg = climat.valueOn(s.ys, "SIGMA", d);
  if (sg != null) return sg;
  const inst = climat.valueOn(s.ys, "INST", d);
  return inst == null ? null : Math.min(100, Math.round((100 * inst) / daylight(s.poste.lat, climat.dayOfYear(d))));
}

/** The dates of `p` a field was measured on, with their values. */
const measured = (p: Period, v: (d: string) => number | null): [string, number][] =>
  [...days(p)].flatMap((d) => {
    const x = v(d);
    return x == null ? [] : [[d, x] as [string, number]];
  });

/**
 * The normal of the days `ds` of a field: the rain's prorated day by day from the month's and summed, the others'
 * averaged. Given the days that field was measured on, never the whole period's: from 14 to 31/12/2026, Cilaos's 4.3 mm
 * of 12 days were compared with the 81 mm of 18 (5 %), not with the 54 mm of those 12 (8 %).
 */
function normalOn(n: climat.Normales | undefined, f: "rr" | "tx" | "tn" | "inst", ds: string[]): number | undefined {
  if (!n?.[f] || !ds.length) return undefined;
  const xs: number[] = [];
  for (const d of ds) {
    const m = +d.slice(5, 7) - 1;
    const x = n[f]![m];
    if (x != null) xs.push(f === "rr" ? x / daysIn(+d.slice(0, 4), m + 1) : x);
    else if (f === "rr") return undefined;
  }
  const sum = xs.reduce((s, x) => s + x, 0);
  return f === "rr" ? Math.round(sum) : xs.length ? sum / xs.length : undefined;
}

/** « 12 jours mesurés sur 18 », empty when every day of the period was measured. */
export const joursMesures = (n: number | undefined, sur: number | undefined): string =>
  n == null || sur == null || n >= sur ? "" : `${n} jour${n > 1 ? "s mesurés" : " mesuré"} sur ${sur}`;
/** « pour ces 12 jours », after a normal that covers only them. */
const pourCesJours = (n: number) => (n > 1 ? ` pour ces ${n} jours` : " pour ce jour");

function stationBlock(place: Place | null, p: Poste, what: string) {
  const f = place ? fit(place, asStation(p)) : undefined;
  return {
    mesure: what,
    station: p.nom,
    altitude_m: p.alt,
    mesures_depuis: p.debut,
    ...(f ? { distance_km: f.distance_km, direction: f.direction, ecart_altitude_m: f.ecart_altitude_m, pertinence: f.pertinence, avertissements: f.avertissements.length ? f.avertissements : undefined } : {}),
  };
}

/** Each station used once, with everything taken from it. */
function stationsUsed(place: Place, uses: [Series | undefined, string][]) {
  const by = new Map<Poste, string[]>();
  for (const [s, what] of uses) if (s) by.set(s.poste, [...(by.get(s.poste) ?? []), what]);
  return [...by].map(([p, what]) => stationBlock(place, p, what.join(", ")));
}

/** Sums and means of a period at the chosen stations, each against the normal of the days it was measured on. */
function summary(p: Period, rain?: Series, temp?: Series, sun?: Series) {
  const out: Record<string, unknown> = {};
  const n = [...days(p)].length;
  const dates = (xs: [string, number][]) => xs.map(([d]) => d);
  const mean = (xs: [string, number][]) => xs.reduce((s, [, v]) => s + v, 0) / xs.length;
  const r1 = (x: number | undefined) => (x == null ? undefined : round1(x));
  if (rain) {
    const vals = measured(p, (d) => value(rain, "RR", d));
    const total = round1(vals.reduce((s, [, v]) => s + v, 0));
    const wettest = vals.reduce<[string, number] | null>((b, x) => (!b || x[1] > b[1] ? x : b), null);
    const norm = normalOn(climat.normalesOf(rain.poste.poste), "rr", dates(vals));
    out.pluie = {
      total_mm: total,
      jours_de_pluie: vals.filter(([, v]) => v >= 1).length,
      jours_mesures: vals.length,
      jours_periode: n,
      normale_mm: norm,
      rapport_a_la_normale: norm && vals.length >= COVERAGE * n ? `${Math.round((100 * total) / norm)} %` : undefined,
      jour_le_plus_pluvieux: wettest && wettest[1] > 0 ? { date: frDate(wettest[0]), mm: wettest[1] } : undefined,
    };
  }
  if (temp) {
    const tx = measured(p, (d) => value(temp, "TX", d));
    const tn = measured(p, (d) => value(temp, "TN", d));
    const norm = climat.normalesOf(temp.poste.poste);
    const hot = tx.reduce<[string, number] | null>((b, x) => (!b || x[1] > b[1] ? x : b), null);
    const cold = tn.reduce<[string, number] | null>((b, x) => (!b || x[1] < b[1] ? x : b), null);
    out.temperatures = {
      maximales_moyenne: tx.length ? round1(mean(tx)) : undefined,
      maximales_normale: r1(normalOn(norm, "tx", dates(tx))),
      minimales_moyenne: tn.length ? round1(mean(tn)) : undefined,
      minimales_normale: r1(normalOn(norm, "tn", dates(tn))),
      // Only when days are missing: how many each mean and its normal stand on.
      ...(tx.length < n || tn.length < n ? { jours_mesures_maximales: tx.length, jours_mesures_minimales: tn.length, jours_periode: n } : {}),
      jour_le_plus_chaud: hot ? { date: frDate(hot[0]), tx: hot[1] } : undefined,
      nuit_la_plus_fraiche: cold ? { date: frDate(cold[0]), tn: cold[1] } : undefined,
    };
  }
  if (sun) {
    const inst = measured(p, (d) => value(sun, "INST", d));
    const sig = measured(p, (d) => sigmaOn(sun, d)).map(([, v]) => v);
    const norm = normalOn(climat.normalesOf(sun.poste.poste), "inst", dates(inst));
    out.ensoleillement = {
      heures_par_jour: inst.length ? round1(mean(inst) / 60) : undefined,
      normale_heures_par_jour: norm ? round1(norm / 60) : undefined,
      jours_gris: sig.filter((v) => v < GREY_SIGMA).length,
      jours_ensoleilles: sig.filter((v) => v >= SUNNY_SIGMA).length,
      jours_mesures: sig.length,
      ...(inst.length < n ? { jours_mesures_heures: inst.length, jours_periode: n } : {}),
      definition: `Jour gris : moins de ${GREY_SIGMA} % du soleil possible ce jour-là\u00a0; ensoleillé : ${SUNNY_SIGMA} % ou plus.`,
    };
  }
  return out;
}

function dailyRows(p: Period, rain?: Series, temp?: Series, sun?: Series) {
  return [...days(p)].map((d) => {
    const fxi = value(temp, "FXI", d);
    const inst = value(sun, "INST", d);
    return {
      date: frDate(d),
      pluie_mm: value(rain, "RR", d) ?? undefined,
      tmin: value(temp, "TN", d) ?? undefined,
      tmax: value(temp, "TX", d) ?? undefined,
      soleil_h: inst != null ? round1(inst / 60) : undefined,
      soleil_pct: sun ? (sigmaOn(sun, d) ?? undefined) : undefined,
      rafale_max_kmh: fxi != null ? kmh(fxi) : undefined,
    };
  });
}

/**
 * The normal of each day of the period, from the station's monthly normals: the day's share of the month's rain, the
 * month's mean maximum, minimum and sunshine. For the charts of /historique; a field without its normal is left out.
 */
function dailyNormals(p: Period, rain?: Series, temp?: Series, sun?: Series) {
  const ds = [...days(p)];
  const month = (d: string) => +d.slice(5, 7) - 1;
  const each = (n: climat.Normales | undefined, f: "rr" | "tx" | "tn" | "inst", v: (x: number, d: string) => number) => {
    const xs = ds.map((d) => n?.[f]?.[month(d)]);
    return xs.every((x) => x != null) ? xs.map((x, i) => round1(v(x!, ds[i]))) : undefined;
  };
  const nr = rain && climat.normalesOf(rain.poste.poste);
  const nt = temp && climat.normalesOf(temp.poste.poste);
  const ns = sun && climat.normalesOf(sun.poste.poste);
  return {
    pluie_mm: each(nr, "rr", (x, d) => x / daysIn(+d.slice(0, 4), month(d) + 1)),
    tmax: each(nt, "tx", (x) => x),
    tmin: each(nt, "tn", (x) => x),
    soleil_h: each(ns, "inst", (x) => x / 60),
  };
}

/** What `summary` gives, as its readers here and the pages use it. */
export interface Resume {
  pluie?: { total_mm: number; jours_de_pluie: number; jours_mesures: number; jours_periode: number; normale_mm?: number; rapport_a_la_normale?: string };
  temperatures?: { maximales_moyenne?: number; maximales_normale?: number; minimales_moyenne?: number; minimales_normale?: number; jours_mesures_maximales?: number; jours_mesures_minimales?: number; jours_periode?: number };
  ensoleillement?: { heures_par_jour?: number; normale_heures_par_jour?: number; jours_gris: number; jours_mesures: number; jours_mesures_heures?: number; jours_periode?: number };
}

/** One row per month (or per year), each against the normal of the days measured. */
function groupedRows(p: Period, by: "mois" | "annee", rain?: Series, temp?: Series, sun?: Series) {
  const groups = new Map<string, Period>();
  for (const d of days(p)) {
    const k = by === "mois" ? d.slice(0, 7) : d.slice(0, 4);
    const g = groups.get(k);
    if (g) g.au = d;
    else groups.set(k, { du: d, au: d });
  }
  return [...groups].map(([k, g]) => {
    const s = summary(g, rain, temp, sun) as Resume;
    const n = [...days(g)].length;
    const got = {
      pluie: s.pluie?.jours_mesures,
      maximales: s.temperatures && (s.temperatures.jours_mesures_maximales ?? n),
      minimales: s.temperatures && (s.temperatures.jours_mesures_minimales ?? n),
      soleil: s.ensoleillement && (s.ensoleillement.jours_mesures_heures ?? n),
    };
    const partial = Object.entries(got).filter(([, v]) => v != null && v < n) as [keyof typeof got, number][];
    return {
      ...({ [by]: by === "mois" ? `${MONTHS[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}` : k } as { mois?: string; annee?: string }),
      pluie_mm: s.pluie?.jours_mesures ? s.pluie.total_mm : undefined,
      pluie_normale_mm: s.pluie?.normale_mm,
      jours_de_pluie: s.pluie?.jours_mesures ? s.pluie.jours_de_pluie : undefined,
      tmax_moyenne: s.temperatures?.maximales_moyenne,
      tmax_normale: s.temperatures?.maximales_normale,
      tmin_moyenne: s.temperatures?.minimales_moyenne,
      soleil_h_par_jour: s.ensoleillement?.heures_par_jour,
      soleil_normale_h: s.ensoleillement?.normale_heures_par_jour,
      // Only what has days missing: its figures and its normal stand on these days alone.
      ...(partial.length ? { jours_mesures: Object.fromEntries(partial) as Partial<Record<keyof typeof got, number>>, jours_periode: n } : {}),
    };
  });
}

/** The station's records, with the years after the stored ones. */
async function recordsOf(s: Series, months: number[], now: Date) {
  const r = await climat.records(s.poste.poste);
  if (!r) return undefined;
  const thisYear = +iso(now.getTime() + 4 * 3600_000).slice(0, 4);
  const extra = r.jusqu_a < thisYear ? (await climat.years([s.poste.poste], r.jusqu_a + 1, thisYear)).get(s.poste.poste) : undefined;
  return recordsFrom(s.poste, r, extra, months);
}

/** A station's records, as the tool says them: those stored, beaten by a day of the years after them (`extra`). */
function recordsFrom(poste: Poste, r: climat.Records, extra: Map<number, Year> | undefined, months: number[]) {
  const best = (f: Field, cur: climat.Extreme | undefined | null, beats: (a: number, b: number) => boolean, month?: number) => {
    let b = cur ?? undefined;
    for (const [y, yr] of extra ?? []) {
      (yr[f] ?? []).forEach((v, i) => {
        if (v == null) return;
        const d = iso(Date.UTC(y, 0, 1) + i * DAY_MS);
        if (month != null && +d.slice(5, 7) - 1 !== month) return;
        if (!b || beats(v, b[0])) b = [v, d];
      });
    }
    return b && { valeur: b[0], date: frDate(b[1]) };
  };
  const hi = (x: number, y: number) => x > y;
  const lo = (x: number, y: number) => x < y;
  return {
    station: poste.nom,
    depuis: poste.debut,
    temperature_max: best("TX", r.tx, hi),
    temperature_min: best("TN", r.tn, lo),
    pluie_en_un_jour_mm: best("RR", r.rr, hi),
    rafale_max_kmh: (() => {
      const x = best("FXI", r.fxi, hi);
      return x && { valeur: kmh(x.valeur), date: x.date };
    })(),
    par_mois: months.length <= 3
      ? months.map((m) => ({
          mois: MONTHS[m],
          temperature_max: best("TX", r.mois.tx?.[m], hi, m),
          temperature_min: best("TN", r.mois.tn?.[m], lo, m),
          pluie_en_un_jour_mm: best("RR", r.mois.rr?.[m], hi, m),
        }))
      : undefined,
  };
}

/** The records of a station of reference, with its climate. */
export type RecordsReference = NonNullable<ReturnType<typeof recordsFrom>> & { zone: string; poste: string };

/**
 * The records of the stations of reference of /historique (one per climate), for /meteo's block « Records » : two
 * queries (their records, then the days of the years after them), none when the archive is not there.
 */
export async function recordsReference(cache: Cache, now: Date): Promise<RecordsReference[]> {
  if (!climat.enabled()) return [];
  const postes = (await climat.postes(cache)).value;
  const tour = TOUR.flatMap(([id, zone]) => {
    const poste = postes.find((p) => p.poste === id);
    return poste ? [{ zone, poste }] : [];
  });
  const rs = await climat.recordsMany(tour.map((t) => t.poste.poste));
  if (!rs.size) return [];
  const thisYear = +iso(now.getTime() + 4 * 3600_000).slice(0, 4);
  const from = Math.min(...[...rs.values()].map((r) => r.jusqu_a)) + 1;
  const days = from <= thisYear ? await climat.years([...rs.keys()], from, thisYear) : new Map<string, Map<number, Year>>();
  return tour.flatMap(({ zone, poste }) => {
    const r = rs.get(poste.poste);
    if (!r) return [];
    // Only the years after this station's own records.
    const extra = new Map([...(days.get(poste.poste) ?? [])].filter(([y]) => y > r.jusqu_a));
    return [{ zone, poste: poste.poste, ...recordsFrom(poste, r, extra, []) }];
  });
}

/**
 * « Repères du mois » of a place's weather page (web/lieu-page.ts, wording validated on 14/11/2026): this month's 1991-2020 normals of
 * the station that speaks best for the place among those that have all three (maximum, minimum, rain), and its records
 * of the month since its first measure, from the archive. Its first part from the bundled normals, its records from two
 * queries at most (the stored records, then the days of the years after them).
 */
export interface ReperesMois {
  poste: string;
  station: string;
  distance_km: number;
  /** 0 = January, the month of the build in La Réunion: a page viewed in another month leaves the block out. */
  mois: number;
  /** « 1991-2020 », from the normals' file. */
  periode: string;
  normale: { tx: number; tn: number; rr: number };
  /** The year of its first daily measure in the archive. */
  depuis?: number;
  /** Absent when the archive has none for the station, or does not answer. */
  chaleur?: { valeur: number; annee: number };
  pluie?: { valeur: number; annee: number };
}

/**
 * The station of the « Repères du mois »: the same order as meteo_actuelle (relevance, then score), never a « faible »
 * one, the threshold the measure warns at (too far, too much higher or lower, the other side). Undefined when no such
 * station has the month's three normals: the page then has no block. `jour` (« 2026-12-31 »): the month of that day, the
 * one historique_meteo was asked about, not the current one (asked on 01/01 about the day before: December's).
 */
export async function reperesMois(cache: Cache, place: Place, now: Date, jour?: string): Promise<ReperesMois | undefined> {
  if (!climat.enabled()) return undefined;
  const mois = +(jour ?? iso(now.getTime() + 4 * 3600_000)).slice(5, 7) - 1;
  const of = (x: Poste) => {
    const n = climat.normalesOf(x.poste);
    const [tx, tn, rr] = [n?.tx?.[mois], n?.tn?.[mois], n?.rr?.[mois]];
    return tx != null && tn != null && rr != null ? { tx, tn, rr } : undefined;
  };
  const best = (await climat.postes(cache)).value
    .flatMap((x) => {
      const normale = of(x);
      return normale ? [{ x, normale, f: fit(place, asStation(x)) }] : [];
    })
    .filter((c) => c.f.pertinence !== "faible")
    .sort((u, v) => mieux(u.f, v.f))[0];
  if (!best) return undefined;
  const out: ReperesMois = {
    poste: best.x.poste,
    station: best.x.nom,
    distance_km: best.f.distance_km,
    mois,
    periode: climat.NORMALES_PERIODE,
    normale: best.normale,
    ...(best.x.debut ? { depuis: best.x.debut } : {}),
  };
  try {
    const m = (await recordsOf({ poste: best.x, ys: new Map() }, [mois], now))?.par_mois?.[0];
    const year = (r?: { valeur: number; date: string }) => r && { valeur: r.valeur, annee: +r.date.slice(-4) };
    const chaleur = year(m?.temperature_max);
    const pluie = year(m?.pluie_en_un_jour_mm);
    if (chaleur) out.chaleur = chaleur;
    if (pluie) out.pluie = { valeur: round1(pluie.valeur), annee: pluie.annee };
  } catch (err) {
    console.error(`repères ${best.x.poste} : records indisponibles`, why(err));
  }
  return out;
}

/** The page's « Repères » block, for historique_meteo: the same station, normals and records, in the tool's words. */
function reperesOut(r: ReperesMois) {
  const mois = MONTHS[r.mois];
  return {
    station: r.station,
    distance_km: r.distance_km,
    mois,
    normale: { maximale: r.normale.tx, minimale: r.normale.tn, pluie_du_mois_mm: r.normale.rr, periode: r.periode },
    ...(r.chaleur ? { record_de_chaleur: { valeur: r.chaleur.valeur, annee: r.chaleur.annee } } : {}),
    ...(r.pluie ? { record_de_pluie_en_un_jour_mm: { valeur: r.pluie.valeur, annee: r.pluie.annee } } : {}),
    ...(r.depuis ? { releves_depuis: r.depuis } : {}),
    a_savoir: `Les repères ${/^[aeiouéâ]/.test(mois) ? `d'${mois}` : `de ${mois}`} de la page du lieu sur rundata.re (/meteo), à la station ${r.station}, qui a les normales du mois : une autre station que celle des records ci-dessus. Pour un record, donner les deux, chacun avec sa station et l'année de début de ses relevés.`,
  };
}

/** The page of a station (web/station.ts): its last 30 days, its year month by month, its records. */
export interface StationHistory {
  /** The first year of its measurements. */
  depuis: number;
  /** The last day the archive has, YYYY-MM-DD. */
  jusqu_au: string;
  trente: { du: string; au: string; resume: ReturnType<typeof summary>; jours: ReturnType<typeof dailyRows> };
  annee: { annee: number; resume: ReturnType<typeof summary>; mois: ReturnType<typeof groupedRows> };
  records?: Awaited<ReturnType<typeof recordsOf>>;
}

/**
 * A station's history, from the days of this year and the year before (one query) and its records (one, and one more
 * for the years after them); undefined when the archive is not there or does not have the station, or has nothing of
 * its last two years.
 */
export async function stationHistory(cache: Cache, id: string, now: Date): Promise<StationHistory | undefined> {
  if (!climat.enabled()) return undefined;
  const poste = (await climat.postes(cache)).value.find((p) => p.poste === id);
  if (!poste) return undefined;
  const yesterday = iso(now.getTime() + 4 * 3600_000 - DAY_MS);
  const year = +yesterday.slice(0, 4);
  const ys = (await climat.years([id], year - 1, year)).get(id);
  const last = ys && lastDay(new Map([[id, ys]]), yesterday);
  if (!ys || !last) return undefined;
  const s: Series = { poste, ys };
  const has = (f: Field) => (poste.params.includes(f) ? s : undefined);
  const [rain, temp, sun] = [has("RR"), has("TX"), has("INST")];
  const trente = { du: iso(Date.parse(last) - 29 * DAY_MS), au: last };
  const annee = { du: `${last.slice(0, 4)}-01-01`, au: last };
  return {
    depuis: poste.debut,
    jusqu_au: last,
    trente: { ...trente, resume: summary(trente, rain, temp, sun), jours: dailyRows(trente, rain, temp, sun) },
    annee: { annee: +last.slice(0, 4), resume: summary(annee, rain, temp, sun), mois: groupedRows(annee, "mois", rain, temp, sun) },
    records: await recordsOf(s, [], now),
  };
}

/** The hourly archive or the records not read: said, with where to look, never the days given as if nothing were missing. */
export const HEURES_NON_LUES = `rundata.re n'a pas pu relire sa copie de l'archive horaire de Météo-France\u00a0: les mesures heure par heure ne sont pas données pour le moment. Météo-France les publie sur ${climat.SOURCE_HORAIRE.url}.`;
export const RECORDS_NON_LUS = `rundata.re n'a pas pu relire sa copie de l'archive des mesures de Météo-France\u00a0: les records de la station ne sont pas donnés pour le moment. Météo-France publie les mesures quotidiennes sur ${climat.SOURCE.url}.`;
export const JOURS_NON_LUS = "rundata.re n'a pas pu relire sa copie de l'archive des mesures de Météo-France\u00a0: les jours demandés ne sont pas donnés pour le moment.";

/**
 * When a day's measurements reach rundata.re: Météo-France publishes them the next morning (its files seen at 09:56 for
 * the days, 10:52 for the hours, 24 and 25 October 2026), and .github/workflows/climat.yml loads them at 11:45.
 */
const LOADED = "Météo-France publie les mesures d'un jour le lendemain, d'habitude dans la matinée, et rundata.re les charge vers midi (heure de La Réunion), ou dans l'après-midi quand Météo-France publie plus tard";

/**
 * Today asked: never « the day's readings come tomorrow ». meteo_actuelle has today since midnight from the hourly package
 * of Météo-France (the highest and lowest temperature, the rain), read for every question.
 */
export const TODAY =
  "Aujourd'hui n'est pas dans cette archive, mais ses mesures depuis minuit sont déjà connues : la température la plus haute et la plus basse depuis minuit, et la pluie depuis minuit, sont dans meteo_actuelle (stations Météo-France, heure par heure).";

/** TODAY, after the rest, when the period asked ends today. */
export function todayNote(p: Period, now: Date): string {
  return p.au >= iso(now.getTime() + 4 * 3600_000) ? ` ${TODAY}` : "";
}

/** The last day the stations read have a rain or a temperature for, up to `yesterday`: what the archive has now. */
export function lastDay(read: Map<string, Map<number, Year>>, yesterday: string): string | undefined {
  let last: string | undefined;
  for (const ys of read.values())
    for (const [year, y] of ys)
      for (const col of [y.RR, y.TX]) {
        let i = (col?.length ?? 0) - 1;
        while (i >= 0 && col![i] == null) i--;
        const d = i >= 0 ? iso(Date.UTC(year, 0, 1) + i * DAY_MS) : undefined;
        if (d && d <= yesterday && (!last || d > last)) last = d;
      }
  return last;
}

/** The days of the period after the last day loaded: « 24/10/2026 », « 23/10/2026 au 24/10/2026 »; none when all are. */
function pending(p: Period, now: Date, last: string | undefined): string | undefined {
  const yesterday = iso(now.getTime() + 4 * 3600_000 - DAY_MS);
  const au = p.au < yesterday ? p.au : yesterday;
  if (!last || last >= au) return undefined;
  const du = p.du > last ? p.du : iso(Date.parse(last) + DAY_MS);
  return `${frDate(du)}${du !== au ? ` au ${frDate(au)}` : ""}`;
}

/** Said after the figures when the period's last days are not loaded yet. */
export function notYet(p: Period, now: Date, last: string | undefined): string {
  const days = pending(p, now, last);
  return (days ? ` Les mesures du ${days} ne sont pas encore disponibles : ${LOADED}. Dernier jour disponible : ${frDate(last!)}.` : "") + todayNote(p, now);
}

// Nothing measured over the period asked. Its days not loaded yet are said as such, with the last day loaded; never as
// « no station », which is false for a town with a station and would send the model to donner_avis for nothing.
const RECENT_DAYS = 3;
export function nothing(where: string, p: Period, now: Date, last?: string): string {
  if (p.du >= iso(now.getTime() + 4 * 3600_000)) return TODAY;
  return nothingBefore(where, p, now, last) + todayNote(p, now);
}

function nothingBefore(where: string, p: Period, now: Date, last?: string): string {
  const days = pending(p, now, last);
  if (days) return `Les mesures du ${days} ne sont pas encore disponibles : ${LOADED}. Dernier jour disponible : ${frDate(last!)}. Pour maintenant, meteo_actuelle.`;
  // Nothing read at all: the archive cannot say its last day.
  const yesterday = iso(now.getTime() + 4 * 3600_000 - DAY_MS);
  const recent = !last && p.au >= yesterday && Math.round((Date.parse(p.au) - Date.parse(p.du)) / DAY_MS) < RECENT_DAYS;
  return recent
    ? `Les mesures du ${frDate(p.du)}${p.du !== p.au ? ` au ${frDate(p.au)}` : ""} ne sont peut-être pas encore disponibles : ${LOADED}. Réessayer plus tard\u00a0; pour maintenant, meteo_actuelle.`
    : `Aucune station ne mesurait ${a(where)} ou près de là sur cette période.`;
}

const COMMON = {
  nature: "mesure",
  a_savoir: [
    "Mesures quotidiennes des stations Météo-France, chargées chaque jour avec la veille, vers midi (heure de La Réunion) ou dans l'après-midi quand Météo-France publie plus tard\u00a0: le dernier jour disponible est hier après le chargement, avant-hier avant\u00a0; avant ce chargement, hier est donné dans hier_provisoire\u00a0: le cumul des mesures horaires de Météo-France de 0 h à 24 h, gardé peu après minuit, pas la valeur quotidienne officielle. Pour aujourd'hui depuis minuit (température la plus haute et la plus basse, pluie), voir meteo_actuelle\u00a0; pour les jours à venir, prevision_meteo.",
    "La pluie d'un jour est celle tombée de 10 h ce jour-là à 10 h le lendemain (heure de La Réunion), comme Météo-France la compte.",
    `Normales : moyennes 1991-2020 de la station, calculées sur les mesures de Météo-France (au moins 10 années).`,
    `Heure par heure (depuis 2000) : donné pour ${HOURLY_AUTO} jours ou moins, et jusqu'à ${HOURLY_MAX} jours avec detail « heure »\u00a0; chargé chaque jour avec la nuit qui vient de finir, vers midi (heure de La Réunion) ou dans l'après-midi quand Météo-France publie plus tard\u00a0: après ce chargement, les premières heures d'aujourd'hui y sont.`,
  ],
};

/**
 * Météo-France's monthly climate bulletin for La Réunion: a PDF a month, its facts of note (rain, heat, sunshine, events),
 * under the Licence Ouverte, one file per month at a fixed address since January 2004 (none before: read 25/12/2026).
 * A link given, nothing read from it: the page /historique and historique_meteo give the same bulletins.
 */
export const BULLETIN_CLIMATIQUE = {
  jeu: "https://www.data.gouv.fr/datasets/bulletin-climatique-mensuel-outre-mer",
  premier: "2004-01",
  pdf: (mois: string) => `https://meteofrance.s3.sbg.io.cloud.ovh.net/data/BULLETIN/BULLETIN_CLIMATIQUE/BCMOM/${mois.slice(0, 4)}/BCMOM_974_${mois.slice(0, 4)}${mois.slice(5, 7)}.pdf`,
};

/** At most this many months of a period linked one by one; beyond, the list of all the bulletins. */
export const BULLETINS_MAX = 3;

const shiftMonth = (mois: string, by: number) => {
  const n = +mois.slice(0, 4) * 12 + +mois.slice(5, 7) - 1 + by;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
};
const monthName = (mois: string) => `${MONTHS[+mois.slice(5, 7) - 1]} ${mois.slice(0, 4)}`;

/**
 * The last month whose bulletin is surely out. Météo-France publishes it three to four weeks after the month (September
 * 2026 on 27/10, October on 21/11, November not yet on 25/12): counted out from the 10th of the second month after,
 * so that no link leads to a file not published yet.
 */
export function dernierBulletin(now: Date): string {
  const d = iso(now.getTime() + 4 * 3600_000);
  return shiftMonth(d.slice(0, 7), +d.slice(8, 10) >= 10 ? -2 : -3);
}

export interface Bulletins {
  texte: string;
  mois: { mois: string; lien: string }[];
  tous: string;
  /** The period's months are not out yet: the one given is the latest published. */
  plus_recent?: true;
}

/** The bulletins of a period's months, each linked when out; none out yet (a recent period), the latest one. */
export function bulletins(p: Period, now: Date): Bulletins {
  const last = dernierBulletin(now);
  const from = p.du.slice(0, 7) < BULLETIN_CLIMATIQUE.premier ? BULLETIN_CLIMATIQUE.premier : p.du.slice(0, 7);
  const to = p.au.slice(0, 7) > last ? last : p.au.slice(0, 7);
  const months: string[] = [];
  for (let m = from; m <= to && months.length <= BULLETINS_MAX; m = shiftMonth(m, 1)) months.push(m);
  const of = (m: string) => ({ mois: monthName(m), lien: BULLETIN_CLIMATIQUE.pdf(m) });
  const tous = `Tous les bulletins depuis janvier 2004\u00a0: ${BULLETIN_CLIMATIQUE.jeu}.`;
  if (p.au.slice(0, 7) < BULLETIN_CLIMATIQUE.premier) return { texte: `Météo-France publie un bilan climatique de chaque mois (PDF, Licence Ouverte) depuis janvier 2004 seulement. ${tous}`, mois: [], tous: BULLETIN_CLIMATIQUE.jeu };
  if (months.length > BULLETINS_MAX) return { texte: `Bilan climatique de chaque mois par Météo-France (PDF, Licence Ouverte), avec ses faits marquants. ${tous}`, mois: [], tous: BULLETIN_CLIMATIQUE.jeu };
  if (months.length) return { texte: `Bilan climatique du mois par Météo-France (PDF, Licence Ouverte), avec ses faits marquants. ${tous}`, mois: months.map(of), tous: BULLETIN_CLIMATIQUE.jeu };
  return { texte: `Bilan climatique du mois par Météo-France (PDF, Licence Ouverte), avec ses faits marquants\u00a0: celui de ${monthName(last)} est le plus récent, publié trois à quatre semaines après la fin du mois. ${tous}`, mois: [of(last)], tous: BULLETIN_CLIMATIQUE.jeu, plus_recent: true };
}

function sentence(where: string, p: Period, s: Record<string, unknown>, names: { rain?: string; temp?: string; sun?: string }): string {
  if (p.du === p.au) return oneDay(where, p.du, s, names);
  const parts: string[] = [];
  const { pluie: pl, temperatures: t, ensoleillement: e } = s as Resume;
  const plus = (xs: string[]) => (xs.some(Boolean) ? ` (${xs.filter(Boolean).join(", ")})` : "");
  if (pl?.jours_mesures) {
    const sur = joursMesures(pl.jours_mesures, pl.jours_periode);
    parts.push(`${fr(pl.total_mm)} mm de pluie ${a(names.rain!)}${plus([`${pl.jours_de_pluie} jour${pl.jours_de_pluie > 1 ? "s" : ""} de pluie`, sur, pl.normale_mm != null ? `normale ≈ ${pl.normale_mm} mm${sur ? pourCesJours(pl.jours_mesures) : ""}` : ""])}`);
  }
  if (t?.maximales_moyenne != null) {
    const [surTx, surTn] = [joursMesures(t.jours_mesures_maximales, t.jours_periode), joursMesures(t.jours_mesures_minimales, t.jours_periode)];
    parts.push(`maximales ${fr(t.maximales_moyenne)} °C en moyenne${plus([t.maximales_normale != null ? `normale ${fr(t.maximales_normale)} °C` : "", surTx])}, minimales ${t.minimales_moyenne != null ? `${fr(t.minimales_moyenne)} °C` : "non mesurées"}${surTn !== surTx && t.minimales_moyenne != null ? plus([surTn || "tous les jours mesurés"]) : ""} ${a(names.temp!)}`);
  }
  if (e?.jours_mesures) {
    const sur = joursMesures(e.jours_mesures_heures, e.jours_periode);
    parts.push(`soleil ${e.heures_par_jour != null ? `${fr(e.heures_par_jour)} h par jour` : ""}${plus([e.normale_heures_par_jour != null ? `normale ${fr(e.normale_heures_par_jour)} h` : "", sur])}, ${e.jours_gris} jour${e.jours_gris > 1 ? "s" : ""} gris sur ${e.jours_mesures} ${a(names.sun!)}`);
  }
  const span = p.du === p.au ? `le ${frDate(p.du)}` : `du ${frDate(p.du)} au ${frDate(p.au)}`;
  return `${where}, ${span} : ${parts.join("\u00a0; ") || "aucune mesure publiée"}.`;
}

/** The rain at the station on the other side of the place's altitude, said after the first one's. */
function autreAltitude(place: Place, p: Period, rain: Series, autre: Series): string {
  const pl = (summary(p, autre) as Resume).pluie!;
  const sur = joursMesures(pl.jours_mesures, pl.jours_periode);
  const f = fit(place, asStation(autre.poste));
  const dz = rain.poste.alt - place.altitude_m!;
  const same = p.du === p.au ? "le même jour" : "sur la même période";
  return `${rain.poste.nom} est ${fr(Math.abs(dz))}\u00a0m plus ${dz < 0 ? "bas" : "haut"} que ${place.nom}\u00a0; plus ${dz < 0 ? "haut" : "bas"}, ${a(autre.poste.nom)} (${fr(autre.poste.alt)}\u00a0m, ${fr(f.distance_km)}\u00a0km, direction ${f.direction}), ${fr(pl.total_mm)}\u00a0mm de pluie ${same}${sur ? ` (${sur})` : ""}.`;
}

function oneDay(where: string, d: string, s: Record<string, unknown>, names: { rain?: string; temp?: string; sun?: string }): string {
  const parts: string[] = [];
  const pl = s.pluie as { total_mm: number; jours_mesures: number; normale_mm?: number } | undefined;
  // Météo-France's day of rain, said where it is given: the 0,4 mm « du 03/11 » at Cilaos fell on 04/11 between 0 h and 1 h, which
  // the hours of 03/11 given after (« pas de pluie ») seemed to deny.
  const next = new Date(Date.parse(`${d}T12:00:00Z`) + 86400_000).toISOString().slice(0, 10);
  const dm = (x: string) => `${x.slice(8, 10)}/${x.slice(5, 7)}`;
  if (pl?.jours_mesures) parts.push(`${fr(pl.total_mm)} mm de pluie ${a(names.rain!)}, du ${dm(d)} 10\u00a0h au ${dm(next)} 10\u00a0h`);
  const t = s.temperatures as { maximales_moyenne?: number; minimales_moyenne?: number; maximales_normale?: number } | undefined;
  if (t?.maximales_moyenne != null || t?.minimales_moyenne != null) {
    parts.push(`minimale ${t.minimales_moyenne != null ? `${fr(t.minimales_moyenne)} °C` : "non mesurée"}, maximale ${t.maximales_moyenne != null ? `${fr(t.maximales_moyenne)} °C` : "non mesurée"}${t.maximales_normale != null ? ` (normale du mois ${fr(t.maximales_normale)} °C)` : ""} ${a(names.temp!)}`);
  }
  const e = s.ensoleillement as { heures_par_jour?: number; jours_mesures: number } | undefined;
  if (e?.jours_mesures && e.heures_par_jour != null) parts.push(`${fr(e.heures_par_jour)} h de soleil ${a(names.sun!)}`);
  return `${where}, le ${frDate(d)} : ${parts.join("\u00a0; ") || "aucune mesure publiée"}.`;
}

interface HourSeries {
  poste: PosteHoraire;
  ms: Map<number, Month>;
}

const asHourStation = (p: PosteHoraire): Station => ({ source: "mf_climatologie_horaire", id: p.poste, nom: p.nom, lon: p.lon, lat: p.lat, altitude_m: p.alt, variables: p.params });
const asPoste = (p: PosteHoraire): Poste => ({ ...p, debut: Math.floor(p.debut / 100), fin: Math.floor(p.fin / 100), params: [] });
const ym = (d: string) => +d.slice(0, 4) * 100 + +d.slice(5, 7);
const at = (s: HourSeries | undefined, f: HourField, h: Hour) => (s ? climat.valueAt(s.ms, f, h.day, h.hour) : null);

interface Hour {
  day: string;
  hour: number;
}

/** Every hour of the period, up to the current one when it ends today. */
function hours(p: Period, now: Date): Hour[] {
  const local = new Date(now.getTime() + 4 * 3600_000).toISOString();
  const out: Hour[] = [];
  for (const day of days(p)) {
    for (let hour = 0; hour < 24; hour++) {
      if (day > local.slice(0, 10) || (day === local.slice(0, 10) && hour > +local.slice(11, 13))) break;
      out.push({ day, hour });
    }
  }
  return out;
}

/** « 13 h », « entre 13 h et 17 h »: each value is the one of the hour ending at its time. */
function spans(hs: number[]): string[] {
  const out: string[] = [];
  let start = -1;
  hs.forEach((h, i) => {
    if (start < 0) start = h;
    if (hs[i + 1] !== h + 1) {
      out.push(`entre ${start === 0 ? "23 h (la veille)" : `${start - 1} h`} et ${h} h`);
      start = -1;
    }
  });
  return out;
}

/**
 * What one day was like hour by hour, in a sentence and as figures. `upTo`: the last hour published when the day is
 * cut short (today, or yesterday before its file is complete), null when none is; its figures are then those of these
 * hours only, and said so, never as the whole day's.
 */
function dayFacts(day: string, hs: Hour[], rain?: HourSeries, temp?: HourSeries, sun?: HourSeries, wind?: HourSeries, upTo?: number | null) {
  if (upTo === null) return { texte: `${frDate(day).slice(0, 5)} : pas encore publié`, chiffres: { date: frDate(day), jour_incomplet: "aucune heure de ce jour n'est encore publiée" } };
  const mine = hs.filter((h) => h.day === day && (upTo === undefined || h.hour <= upTo));
  const rr = mine.map((h) => [h.hour, at(rain, "RR1", h)] as const).filter(([, v]) => v != null) as [number, number][];
  const wet = rr.filter(([, v]) => v >= RAIN_HOUR_MM);
  const t = mine.map((h) => [h.hour, at(temp, "T", h)] as const).filter(([, v]) => v != null) as [number, number][];
  const ins = mine.map((h) => [h.hour, at(sun, "INS", h)] as const).filter(([, v]) => v != null) as [number, number][];
  const sunny = ins.filter(([, v]) => v >= SUNNY_HOUR_MIN).map(([h]) => h);
  const gusts = mine.map((h) => [h.hour, at(wind, "FXI", h)] as const).filter(([, v]) => v != null) as [number, number][];
  const max = <T extends [number, number]>(xs: T[], lower = false) => xs.reduce<T | null>((b, x) => (!b || (lower ? x[1] < b[1] : x[1] > b[1]) ? x : b), null);
  const wettest = max(wet);
  const hot = max(t);
  const cold = max(t, true);
  const gust = max(gusts);
  const total = round1(rr.reduce((s, [, v]) => s + v, 0));
  const parts: string[] = [];
  const most = wettest && wet.length > 1 ? `, dont ${fr(wettest[1])} mm en une heure, entre ${wettest[0] === 0 ? "23 h (la veille)" : `${wettest[0] - 1} h`} et ${wettest[0]} h` : "";
  if (rr.length) parts.push(wet.length ? `pluie ${spans(wet.map(([h]) => h)).join(", ")} (${fr(total)} mm${most})` : "pas de pluie");
  if (ins.length) {
    const daylight = ins.filter(([h]) => h >= 7 && h <= 18);
    parts.push(sunny.length ? `soleil ${spans(sunny).join(", ")}` : daylight.length ? "pas une heure de vrai soleil" : "");
  }
  if (hot && cold) parts.push(`${fr(cold[1])} °C à ${cold[0]} h, ${fr(hot[1])} °C à ${hot[0]} h`);
  if (gust) parts.push(`rafale max ${kmh(gust[1])} km/h vers ${gust[0]} h`);
  const label = upTo === undefined ? frDate(day).slice(0, 5) : `${frDate(day).slice(0, 5)} (jour incomplet, publié jusqu'à ${upTo} h)`;
  return {
    texte: `${label} : ${parts.filter(Boolean).join("\u00a0; ") || "aucune mesure"}`,
    chiffres: {
      date: frDate(day),
      ...(upTo === undefined
        ? {}
        : { jusqu_a: `${upTo} h`, jour_incomplet: `mesures publiées jusqu'à ${upTo} h seulement : pluie, températures, soleil et rafale ne valent que pour ces heures, pas pour la journée entière` }),
      pluie_mm: rr.length ? total : undefined,
      heures_de_pluie: rr.length ? wet.map(([h, v]) => `${h} h : ${fr(v)} mm`) : undefined,
      heures_ensoleillees: ins.length ? sunny.length : undefined,
      tmin: cold ? { valeur: cold[1], heure: `${cold[0]} h` } : undefined,
      tmax: hot ? { valeur: hot[1], heure: `${hot[0]} h` } : undefined,
      rafale_max_kmh: gust ? { valeur: kmh(gust[1]), heure: `${gust[0]} h` } : undefined,
    },
  };
}

/** The period hour by hour at the best stations of the hourly archive near the place. */
async function hourly(cache: Cache, place: Place, p: Period, now: Date) {
  const m0 = ym(p.du);
  const m1 = ym(p.au);
  const all = (await climat.postesHoraires(cache)).value.filter((x) => x.debut <= m1 && x.fin >= m0);
  const ranked = all.map((x) => ({ x, f: fit(place, asHourStation(x)), r: pluieDabord(place, asHourStation(x)) })).sort((u, v) => u.f.score - v.f.score);
  // The rain at the nearest gauge, as for the days (pluieDabord).
  const gauges = [...ranked].sort((u, v) => u.r - v.r);
  const pick = (f: HourField) => (f === "RR1" ? gauges : ranked).filter((r) => r.x.params.includes(f)).slice(0, HOURLY_CANDIDATES).map((r) => r.x);
  const wanted = [...new Set([...pick("RR1"), ...pick("T"), ...pick("INS").slice(0, 2), ...pick("FXI").slice(0, 2)])];
  const read = await climat.months(wanted.map((x) => x.poste), m0, m1);
  const hs = hours(p, now);
  const series = (x: PosteHoraire): HourSeries => ({ poste: x, ms: read.get(x.poste) ?? new Map() });
  const covered = (s: HourSeries, f: HourField) => hs.filter((h) => at(s, f, h) != null).length / Math.max(hs.length, 1);
  const best = (f: HourField) => pick(f).map(series).find((s) => covered(s, f) >= COVERAGE);
  const temp = best("T");
  const rain = best("RR1");
  const sun = best("INS");
  // The gusts of the temperature station when it has them, so that both read the same place.
  const wind = temp && covered(temp, "FXI") >= COVERAGE ? temp : best("FXI");
  if (!rain && !temp && !sun) return undefined;
  const lignes = hs.map((h) => {
    const ff = at(wind, "FF", h);
    const dd = at(wind, "DD", h);
    const fxi = at(wind, "FXI", h);
    const row = {
      heure: `${frDate(h.day).slice(0, 5)} ${h.hour} h`,
      pluie_mm: at(rain, "RR1", h) ?? undefined,
      temperature: at(temp, "T", h) ?? undefined,
      humidite_pct: at(temp, "U", h) ?? undefined,
      vent_kmh: ff != null ? kmh(ff) : undefined,
      vent_de: dd != null && ff ? compass(dd) : undefined,
      rafale_kmh: fxi != null ? kmh(fxi) : undefined,
      soleil_min: at(sun, "INS", h) ?? undefined,
    };
    return Object.values(row).filter((v) => v !== undefined).length > 1 ? row : null;
  }).filter((r) => r !== null);
  // The last hour published: the hourly file of a day comes out in the morning with the night just ended, so yesterday
  // may stop at 8 h until the next file, and today always stops early. A day it cuts is said to be incomplete. Only
  // yesterday and today can be cut so: an older day missing its last hours is a gap of the station, not a file to come.
  const lastHour = [...hs].reverse().find((h) => [rain, temp, sun].some((x) => x && (at(x, "RR1", h) ?? at(x, "T", h) ?? at(x, "INS", h)) != null));
  const yesterday = iso(now.getTime() + 4 * 3600_000 - DAY_MS);
  const cut = (d: string) => (!lastHour || d < yesterday || d < lastHour.day || (d === lastHour.day && lastHour.hour === 23) ? undefined : d === lastHour.day ? lastHour.hour : null);
  const facts = [...days(p)].map((d) => dayFacts(d, hs, rain, temp, sun, wind, cut(d)));
  const used = new Map<PosteHoraire, string[]>();
  for (const [s, what] of [[rain, "pluie"], [temp, "température, humidité"], [wind, "vent et rafales"], [sun, "ensoleillement"]] as [HourSeries | undefined, string][]) {
    if (s) used.set(s.poste, [...(used.get(s.poste) ?? []), what]);
  }
  // The hours may come from another station than the days (the place's own has gaps): name it, with how far it is.
  const where = [...used.keys()].map((x) => {
    const b = stationBlock(place, asPoste(x), "") as { distance_km?: number; ecart_altitude_m?: number };
    const km = b.distance_km ?? 0;
    const dz = b.ecart_altitude_m ?? 0;
    if (km < 2 && Math.abs(dz) < 100) return x.nom;
    return `${x.nom}, à ${fr(km)} km${Math.abs(dz) >= 100 ? ` et ${fr(Math.abs(dz))}\u00a0m plus ${dz > 0 ? "haut" : "bas"}` : ""}`;
  }).join("\u00a0; ");
  return {
    ou: where,
    dernier: lastHour,
    texte: facts.map((f) => f.texte).join(". "),
    bloc: {
      definition: "Heure de La Réunion. Chaque valeur est celle de l'heure qui se termine à l'heure indiquée : la pluie de « 15 h » est tombée entre 14 h et 15 h, le soleil de « 15 h » est en minutes sur cette heure-là, la rafale est la plus forte de l'heure. La température est celle relevée à l'heure pile : le maximum et le minimum de la journée, mesurés en continu, peuvent la dépasser un peu.",
      jusqu_a: lastHour ? `${frDate(lastHour.day)} ${lastHour.hour} h` : undefined,
      stations: [...used].map(([x, what]) => stationBlock(place, asPoste(x), `heure par heure : ${what.join(", ")}`)),
      par_jour: facts.map((f) => f.chiffres),
      heures: lignes,
    },
  };
}

// Yesterday as kept at 00:20, said for what it is: the hours added up, not Météo-France's day of 10 h to 10 h.
const VEILLE_NATURE = "cumul des mesures horaires";
const VEILLE_NOTE =
  "Pluie additionnée heure par heure de 0 h à 24 h, température la plus basse et la plus haute de ces 24 heures, aux stations Météo-France\u00a0: pas la valeur quotidienne officielle de climatologie, qui compte la pluie de 10 h à 10 h le lendemain et arrive d'habitude vers midi.";

/** Yesterday at each station, as kept at 00:20 by the scheduled event (providers/meteofrance.ts keepVeille). */
async function keptVeille(cache: Cache, jour: string): Promise<Veille | undefined> {
  try {
    const kept = (await cache.kept<Veille>(VEILLE))?.value;
    return kept?.jour === jour ? kept : undefined;
  } catch (err) {
    console.error("veille indisponible", why(err));
    return undefined;
  }
}

/**
 * Yesterday's rain hour by hour, as kept at 00:20 (`rr_h`), while the hourly archive does not have it (its file of a day
 * comes out with the morning after, and is loaded the day after that): at every gauge of a commune asked as a whole, else
 * at the best-placed gauge. Undefined when none has its hours (a day kept before they were).
 */
export function heuresHier(kept: Veille, place: Place) {
  const has = (id: string) => kept.stations[id]?.rr_h?.length === 24;
  const commune = place.type === "commune" ? gaugesOf(place.nom).filter(([id]) => has(id)) : [];
  const near = STATIONS_974.filter(([id]) => has(id))
    .map(([id, nom, lat, lon, altitude_m]) => ({ id, nom, r: pluieDabord(place, { source: "meteofrance", id, nom, lat, lon, altitude_m, variables: [] }) }))
    // The nearest gauge, as the answer's own rain is (pluieDabord), so that both blocks name the same gauge.
    .sort((u, v) => u.r - v.r)[0];
  const picked = commune.length ? commune.map(([id, nom]) => ({ id, nom })) : near ? [near] : [];
  if (!picked.length) return undefined;
  const hours = (id: string) => kept.stations[id].rr_h!.map((mm, h) => ({ h, mm })).filter((x) => x.mm > 0);
  const ligne = (h: number, mm: number) => `entre ${h} h et ${h + 1} h : ${fr(mm)} mm`;
  const stations = picked
    .map(({ id, nom }) => ({ station: nom, pluie_mm: kept.stations[id].rr!, heures_de_pluie: hours(id).map((x) => ligne(x.h, x.mm)) }))
    .sort((x, y) => y.pluie_mm - x.pluie_mm);
  const said = stations
    .map((x) => `${x.station} ${fr(x.pluie_mm)} mm${x.heures_de_pluie.length ? ` (${x.heures_de_pluie.join(", ")})` : ""}`)
    .join("\u00a0; ");
  return {
    texte: `Pluie d'hier heure par heure, ${frDate(kept.jour)}, ${VEILLE_NATURE} de Météo-France${commune.length ? ` aux pluviomètres de ${place.nom}` : ""} : ${said}. Les autres heures, pas de pluie mesurée.`,
    bloc: {
      jour: frDate(kept.jour),
      nature: VEILLE_NATURE,
      definition: "Heure de La Réunion. « entre 7 h et 8 h » : la pluie tombée de 7 h à 8 h ; seules les heures où il a plu sont listées.",
      stations,
    },
  };
}

/**
 * Yesterday 0 h to 24 h near the place: the rain at the best station that measured it every hour, the lowest and highest
 * temperature at the best one that measured both every hour. Said until the daily file is loaded at noon.
 */
function provisoire(kept: Veille, place: Place) {
  const near = (has: (v: Veille["stations"][string]) => boolean, rain = false) =>
    STATIONS_974.filter(([id]) => kept.stations[id] && has(kept.stations[id]))
      .map(([id, nom, lat, lon, altitude_m]): Station => ({ source: "meteofrance", id, nom, lat, lon, altitude_m, variables: [] }))
      .map((s) => ({ s, f: fit(place, s), k: rain ? pluieDabord(place, s) : fit(place, s).score })).sort((u, v) => u.k - v.k)[0];
  // The rain at the nearest gauge (pluieDabord), the temperatures at the best-placed station that measured both.
  const rain = near((v) => v.rr != null, true);
  const temp = near((v) => v.tn != null && v.tx != null);
  if (!rain && !temp) return undefined;
  const at = (b: { s: Station; f: ReturnType<typeof fit> }) => ({
    station: b.s.nom,
    distance_km: b.f.distance_km,
    altitude_m: b.s.altitude_m,
    avertissements: b.f.avertissements.length ? b.f.avertissements : undefined,
  });
  const rr = rain && kept.stations[rain.s.id].rr!;
  const t = temp && kept.stations[temp.s.id];
  const two = !!rain && !!temp && rain.s.id !== temp.s.id;
  const said = [
    rain ? `pluie ${fr(rr!)} mm${two ? ` ${a(rain.s.nom)}` : ""}` : "",
    t ? `${fr(t.tn!) === fr(t.tx!) ? `température de ${fr(t.tx!)} °C` : `températures de ${fr(t.tn!)} °C à ${fr(t.tx!)} °C`}${two ? ` ${a(temp!.s.nom)}` : ""}` : "",
  ].filter(Boolean).join(", ") + (two ? "" : ` ${a((rain ?? temp)!.s.nom)}`);
  return {
    etiquette: `Hier, ${frDate(kept.jour)} de 0 h à 24 h (heure de La Réunion), ${VEILLE_NATURE} de Météo-France, pas la valeur quotidienne officielle\u00a0: ${said}.`,
    bloc: {
      jour: frDate(kept.jour),
      periode: "0 h–24 h, heure de La Réunion",
      nature: VEILLE_NATURE,
      a_savoir: VEILLE_NOTE,
      ...(rain ? { pluie: { mm: rr, ...at(rain) } } : {}),
      ...(t ? { temperatures: { min: t.tn, max: t.tx, ...at(temp!) } } : {}),
    },
  };
}

/** What MétéoR-OI's days are said to be, wherever one is given. */
export const MOR_NATURE = `station amateur (${meteorOi.SOURCE.court}), fiabilité non vérifiée`;
export const morNote = (debut: string) =>
  `Jour compté de minuit à minuit (heure de La Réunion), comme l'association le compte, relevé à 23:53 : les 7 dernières minutes de chaque jour au moins y manquent. Jours gardés par rundata.re depuis le ${frDate(debut)}.`;

/**
 * MétéoR-OI's days near the place (providers/meteor-oi.ts JOURS_KEY), only beside Météo-France's and after them: its
 * station of « bonne » or « moyenne » pertinence, in the order of meteo_actuelle, that kept at least COVERAGE of the
 * days asked since its first day kept, said as an amateur station's with the association's credit and link beside it.
 * Nothing before the first day the code could keep, so that older periods read nothing more; nothing once the
 * association's agreement is withdrawn.
 */
async function morJours(cache: Cache, place: Place, p: Period) {
  if (p.au < meteorOi.JOURS_PREMIER || !autorisee(meteorOi.AUTORISATION)) return undefined;
  let kept: meteorOi.Jours | undefined;
  try {
    kept = (await cache.kept<meteorOi.Jours>(meteorOi.JOURS_KEY))?.value;
  } catch (err) {
    console.error("jours de MétéoR-OI indisponibles", why(err));
  }
  if (!kept?.debut) return undefined;
  const q: Period = { du: p.du > kept.debut ? p.du : kept.debut, au: p.au };
  if (q.du > q.au) return undefined;
  const all = [...days(q)];
  const near = meteorOi.STATIONS.map((s) => ({ s, f: fit(place, meteorOi.station(s)) })).filter((x) => x.f.pertinence !== "faible").sort((u, v) => mieux(u.f, v.f));
  for (const { s, f } of near) {
    const js = all.map((d) => kept.jours[d]?.[s.code]).filter((j): j is meteorOi.JourStation => !!j);
    const rr = js.filter((j) => j.pluie_mm != null);
    const tt = js.filter((j) => j.tmin != null && j.tmax != null);
    const pluie = rr.length >= COVERAGE * all.length ? round1(rr.reduce((t, j) => t + j.pluie_mm!, 0)) : undefined;
    const tmin = tt.length >= COVERAGE * all.length ? Math.min(...tt.map((j) => j.tmin!)) : undefined;
    const tmax = tmin != null ? Math.max(...tt.map((j) => j.tmax!)) : undefined;
    if (pluie == null && tmin == null) continue;
    const span = q.du === q.au ? `le ${frDate(q.du)}` : `du ${frDate(q.du)} au ${frDate(q.au)}`;
    const said = [pluie != null ? `${fr(pluie)} mm de pluie` : "", tmin != null ? `températures de ${fr(tmin)} °C à ${fr(tmax!)} °C` : ""].filter(Boolean).join(", ");
    return {
      phrase: `Aussi, ${MOR_NATURE}, ${a(s.nom)} (${s.altitude_m} m, ${fr(f.distance_km)} km, direction ${f.direction}) : ${said} ${span}, de minuit à minuit (${meteorOi.CREDIT}, ${meteorOi.SITE}).`,
      bloc: {
        station: s.nom,
        nature: MOR_NATURE,
        altitude_m: s.altitude_m,
        distance_km: f.distance_km,
        direction: f.direction,
        du: frDate(q.du),
        au: frDate(q.au),
        jours: all.length,
        jours_mesures: js.length,
        ...(pluie != null ? { pluie_mm: pluie } : {}),
        ...(tmin != null ? { temperature_min: tmin, temperature_max: tmax } : {}),
        a_savoir: morNote(kept.debut),
        credit: meteorOi.CREDIT,
        lien: meteorOi.SITE,
        licence: meteorOi.CC_BY_NC,
      },
    };
  }
  return undefined;
}

/**
 * The UV index of the days gone, at the place's cell: the highest of each day in CAMS's estimate (avis n° 33,
 * 07/12/2026), from yesterday back to uv.PAST_DAYS days. An ESTIMATE of the model, never a measure: there is no open UV
 * measurement on the island. Nothing for today (meteo_actuelle, prevision_meteo), nor when CAMS does not answer.
 */
export const UV_NATURE = "estimation du modèle, pas une mesure";
async function uvPasse(cache: Cache, place: Place, p: Period, now: Date) {
  const today = iso(now.getTime() + 4 * 3600_000);
  const from = iso(Date.parse(today) - uv.PAST_DAYS * DAY_MS);
  const wanted = [...days(p)].filter((d) => d >= from && d < today);
  if (!wanted.length) return undefined;
  let cells;
  try {
    cells = (await uv.islandPast(cache)).value;
  } catch (err) {
    console.error(`source ${uv.SOURCE.id} indisponible:`, why(err));
    return undefined;
  }
  const cell = uv.at(cells, place.lon, place.lat);
  const jours = wanted.flatMap((d) => (cell?.max[d] == null ? [] : [{ jour: frDate(d), indice_uv_max: `${cell.max[d]} (${uv.level(cell.max[d])})` }]));
  if (!jours.length) return undefined;
  const top = wanted.filter((d) => cell!.max[d] != null).reduce((a, b) => (cell!.max[b] > cell!.max[a] ? b : a));
  const v = cell!.max[top];
  return {
    phrase: `Indice UV estimé par le modèle Copernicus CAMS, pas mesuré : ${jours.length === 1 ? "" : "jusqu'à "}${v} (${uv.level(v)}) le ${frDate(top)}.`,
    bloc: {
      nature: UV_NATURE,
      source_uv: uv.SOURCE_COURTE,
      jours,
      a_savoir: `L'indice le plus haut de chaque jour, estimé par le modèle (maille de ${uv.MODEL.maille_km} km), pas mesuré.`,
    },
  };
}

export async function historiqueMeteo(
  cache: Cache,
  lieu: string | undefined,
  opts: { jours?: number; du?: string; au?: string; detail?: "jour" | "heure"; series?: boolean; uvMesure?: boolean } & QuestionHeures = {},
  now = new Date(),
) {
  if (!climat.enabled()) {
    return { ...text({ erreur: "L'historique météo n'est disponible que sur le serveur en ligne (https://rundata.re/mcp).", consulter: climat.SOURCE.url }), isError: true };
  }
  if (enStats(opts)) {
    // Statistics (historique-stats.ts): the whole archive without a period, one end alone open to the other.
    const q = opts.jours || opts.du || opts.au
      ? period(now, opts.jours, opts.du ?? (opts.au && "1900"), opts.au ?? (opts.du && iso(now.getTime() + 4 * 3600_000 - DAY_MS)), false, true)
      : { du: "1900-01-01", au: iso(now.getTime() + 4 * 3600_000 - DAY_MS) };
    if ("erreur" in q) return { ...text(q), isError: true };
    const question = { mesure: opts.mesure, au_moins: opts.au_moins, au_plus: opts.au_plus, par: opts.par };
    return enHeures(question, opts.detail) ? statistiquesHeures(cache, lieu, question, q, now) : statistiquesMeteo(cache, lieu, question as Question, q, now);
  }
  const canHour = climat.hourlyEnabled() && opts.detail !== "jour";
  const p = period(now, opts.jours, opts.du, opts.au, canHour && !!(opts.du || opts.au));
  if ("erreur" in p) return { ...text(p), isError: true };
  const y0 = +p.du.slice(0, 4);
  const y1 = +p.au.slice(0, 4);
  const n = Math.round((Date.parse(p.au) - Date.parse(p.du)) / DAY_MS) + 1;
  const months = [...new Set([...days(p)].map((d) => +d.slice(5, 7) - 1))];
  const shape = (rain?: Series, temp?: Series, sun?: Series) =>
    n <= DAILY_MAX ? { jours: dailyRows(p, rain, temp, sun) } : n <= MONTHLY_MAX ? { mois: groupedRows(p, "mois", rain, temp, sun) } : { annees: groupedRows(p, "annee", rain, temp, sun) };

  let all: Poste[];
  try {
    all = (await climat.postes(cache)).value;
  } catch (err) {
    console.error(`source ${climat.SOURCE.id} indisponible:`, why(err));
    return { ...text({ erreur: JOURS_NON_LUS, consulter: climat.SOURCE.url }), isError: true };
  }
  const covers = (x: Poste) => x.debut <= y1 && x.fin >= y0;
  const common = { ...COMMON, periode: { du: frDate(p.du), au: frDate(p.au), jours: n }, bulletin_climatique: bulletins(p, now), sources: credits([climat.SOURCE]) };

  if (!lieu?.trim()) {
    const tour = TOUR.map(([id, zone]) => ({ zone, poste: all.find((x) => x.poste === id) })).filter((t) => t.poste && covers(t.poste)) as { zone: string; poste: Poste }[];
    const ids = tour.map((t) => t.poste.poste);
    let read = await climat.years(ids, y0, y1);
    const last = lastDay(read, iso(now.getTime() + 4 * 3600_000 - DAY_MS));
    // The page's days end on the last day loaded: before the load of about noon, yesterday is not there yet, and its
    // header, map and charts would all end on a day without a measure. The tool's answer keeps the days asked.
    let q: Period = p;
    if (opts.series && !opts.du && !opts.au && last && last < p.au) {
      q = { du: iso(Date.parse(last) - (n - 1) * DAY_MS), au: last };
      if (+q.du.slice(0, 4) < y0) read = await climat.years(ids, +q.du.slice(0, 4), y1);
    }
    const rows = tour.map((t) => {
      const s = { poste: t.poste, ys: read.get(t.poste.poste) ?? new Map() };
      const has = (f: Field) => share(s, f, q) >= COVERAGE;
      const [rain, temp, sun] = [has("RR") ? s : undefined, has("TX") ? s : undefined, has("INST") ? s : undefined];
      // Day by day, for the charts of /historique only: the tool's answer stays the summaries.
      const series = opts.series ? { jours: dailyRows(q, rain, temp, sun).map(({ rafale_max_kmh: _, ...j }) => j), normale_jour: dailyNormals(q, rain, temp, sun) } : {};
      return { zone: t.zone, station: t.poste.nom, altitude_m: t.poste.alt, lon: t.poste.lon, lat: t.poste.lat, ...summary(q, rain, temp, sun), ...series };
    });
    const resume = rows.map((r) => {
      const { pluie: pl, temperatures: t } = r as Resume;
      const sur = pl && joursMesures(pl.jours_mesures, pl.jours_periode);
      const notes = pl ? [sur, pl.normale_mm != null ? `normale ${pl.normale_mm}${sur ? pourCesJours(pl.jours_mesures) : ""}` : ""].filter(Boolean) : [];
      return `${r.station} : ${pl ? `${fr(pl.total_mm)} mm${notes.length ? ` (${notes.join(", ")})` : ""}` : "pluie non mesurée"}${t?.maximales_moyenne != null ? `, max ${fr(t.maximales_moyenne)} °C` : ""}`;
    }).join("\u00a0; ");
    // Yesterday asked and not loaded yet: each station's day as the scheduled event kept it, instead of « not yet ».
    const yesterday = iso(now.getTime() + 4 * 3600_000 - DAY_MS);
    const kept = p.au >= yesterday && (!last || last < yesterday) ? await keptVeille(cache, yesterday) : undefined;
    const hier = kept && tour.flatMap((t) => {
      const v = kept.stations[t.poste.poste];
      return v ? [{ zone: t.zone, station: t.poste.nom, pluie_mm: v.rr, temperature_min: v.tn, temperature_max: v.tx }] : [];
    });
    const veille = hier?.length
      ? ` Hier, ${frDate(yesterday)} de 0 h à 24 h, ${VEILLE_NATURE} de Météo-France, pas la valeur quotidienne officielle\u00a0: ${hier.map((h) => `${h.station} ${h.pluie_mm != null ? `${fr(h.pluie_mm)} mm` : "pluie non mesurée toutes les heures"}`).join("\u00a0; ")}.`
      : undefined;
    return text({
      resume: `La Réunion du ${frDate(q.du)} au ${frDate(q.au)} — ${resume}.${veille ? `${veille}${todayNote(p, now)}` : notYet(p, now, last)}`,
      stations: rows,
      ...(veille ? { hier_provisoire: { jour: frDate(yesterday), periode: "0 h–24 h, heure de La Réunion", nature: VEILLE_NATURE, a_savoir: VEILLE_NOTE, stations: hier } } : {}),
      ...common,
      ...(veille ? { sources: credits([climat.SOURCE, METEOFRANCE]) } : {}),
      periode: { du: frDate(q.du), au: frDate(q.au), jours: n },
    });
  }

  const res = resolvePlace(lieu);
  if (!res) return notFound(lieu);
  const place = res.lieu;
  // In the order of meteo_actuelle: the better relevance, then the lower score.
  const ranked = all.filter(covers).map((x) => ({ x, f: fit(place, asStation(x)), r: pluieDabord(place, asStation(x)) })).sort((u, v) => mieux(u.f, v.f));
  // The rain at the nearest gauge (pluieDabord), the temperature and the sun at the best-placed station.
  const gauges = [...ranked].sort((u, v) => u.r - v.r);
  const take = y1 - y0 >= 2 ? LONG_CANDIDATES : CANDIDATES;
  const pick = (f: Field) => (f === "RR" ? gauges : ranked).filter((r) => r.x.params.includes(f)).slice(0, take).map((r) => r.x);
  // The rain gauges above and below the place, for a rain station far from its altitude: never a « faible » one.
  const z = place.altitude_m;
  const side = (up: boolean) =>
    z == null ? [] : gauges.filter((r) => r.x.params.includes("RR") && r.f.pertinence !== "faible" && (up ? r.x.alt > z : r.x.alt < z)).slice(0, take === LONG_CANDIDATES ? 1 : 2).map((r) => r.x);
  const wanted = [...new Set([...pick("RR"), ...pick("TX"), ...pick("INST").slice(0, take === LONG_CANDIDATES ? 1 : 2), ...side(true), ...side(false)])];
  let read: Map<string, Map<number, Year>>;
  try {
    read = await climat.years(wanted.map((x) => x.poste), y0, y1);
  } catch (err) {
    console.error(`source ${climat.SOURCE.id} indisponible:`, why(err));
    return { ...text({ erreur: JOURS_NON_LUS, consulter: climat.SOURCE.url }), isError: true };
  }
  const series = (x: Poste): Series => ({ poste: x, ys: read.get(x.poste) ?? new Map() });
  const best = (f: Field) => pick(f).map(series).find((s) => share(s, f, p) >= COVERAGE);
  const rain = best("RR");
  const temp = best("TX");
  const sun = best("INST");
  const dz = rain && z != null ? rain.poste.alt - z : 0;
  const autre = Math.abs(dz) > AUTRE_ALTITUDE_M ? side(dz < 0).map(series).find((x) => share(x, "RR", p) >= COVERAGE) : undefined;

  const s = summary(p, rain, temp, sun);
  const names = { rain: rain?.poste.nom, temp: temp?.poste.nom, sun: sun?.poste.nom };
  let recs;
  const nonLu: string[] = [];
  try {
    recs = temp ? await recordsOf(temp, months, now) : undefined;
  } catch (err) {
    console.error("records indisponibles", why(err));
    nonLu.push(RECORDS_NON_LUS);
  }
  const warn = [rain, temp, sun].filter((x): x is Series => !!x).map((x) => ({ x, f: fit(place, asStation(x.poste)) }))
    .filter(({ f }) => f.pertinence === "faible").map(({ x, f }) => `${x.poste.nom} : ${f.avertissements[0] ?? "station éloignée"}`);
  let hh: Awaited<ReturnType<typeof hourly>>;
  if (canHour && p.du >= HOURLY_FROM && n <= (opts.detail === "heure" ? HOURLY_MAX : HOURLY_AUTO)) {
    try {
      hh = await hourly(cache, place, p, now);
    } catch (err) {
      console.error(`source ${climat.SOURCE_HORAIRE.id} indisponible:`, why(err));
      nonLu.unshift(HEURES_NON_LUES);
    }
  }
  const daily = rain || temp ? sentence(`${place.nom}`, p, s, names) : "";
  const yesterday = iso(now.getTime() + 4 * 3600_000 - DAY_MS);
  const last = lastDay(read, yesterday);
  // Yesterday asked and not loaded yet: the day as the scheduled event kept it from the hourly package. Its hours too
  // while the hourly archive does not reach yesterday's last one (it has the night just ended a day later).
  const notLoaded = !last || last < yesterday;
  const hoursMissing = !hh?.dernier || hh.dernier.day < yesterday || (hh.dernier.day === yesterday && hh.dernier.hour !== 23);
  const kept = p.au >= yesterday && p.du <= yesterday && (notLoaded || hoursMissing) ? await keptVeille(cache, yesterday) : undefined;
  const veille = kept && notLoaded ? provisoire(kept, place) : undefined;
  const hier = kept && hoursMissing ? heuresHier(kept, place) : undefined;
  // No measure of the period, at no station near: its days not loaded yet, or none measuring there.
  if (!rain && !temp && !sun && !hh && !veille && !hier) rienTrouve("historique_meteo");
  const mor = await morJours(cache, place, p);
  const uvp = n <= DAILY_MAX ? await uvPasse(cache, place, p, now) : undefined;
  // The UV index MEASURED at Moufia, near it: each day's highest and its hours, kept since the series started (avis n° 38).
  const uvm = n <= DAILY_MAX && opts.uvMesure !== false ? await uvMesure.passePres(cache, place, [...days(p)], now) : undefined;
  // The « Repères » of the place's page on /meteo (reperesMois, the same function): when its station is not the one of
  // the records above, given too, so that « le record de novembre à Saint-Pierre » reads here the page's figure as well,
  // each with its station (audit of the AI tools, 20/11/2026). Only with days measured: not hour by hour, not « nothing yet ».
  // Of the month of the last day asked: « hier » asked on 01/01 gives December's, not January's.
  const rep = !hh && (rain || temp) ? await reperesMois(cache, place, now, p.au).catch(() => undefined) : undefined;
  const reperes = rep && rep.poste !== temp?.poste.poste ? reperesOut(rep) : undefined;
  // Only yesterday's sum of the hourly readings to give (before the daily load of about noon): /historique does not show
  // it, the place's weather page does (« Hier, … provisoire, d'après les relevés horaires »): that page is the one cited
  // (veille of the site, 01/12/2026: the answer cited /historique, which had nothing of that day). Yesterday alone,
  // loaded or not, likewise: /historique shows summaries of 7 and 30 days, the place's page shows yesterday (« Hier, »,
  // web/en-chiffres.ts) with the figures of the answer (veille of the site, 07/12/2026).
  const yesterdayOnly = p.du === yesterday && p.au === yesterday;
  const pageMeteo = yesterdayOnly || (veille && !rain && !temp && !hh) ? pageOf(slugify(place.nom)) ?? pageOf(slugify(place.commune)) : undefined;
  const out = {
    lieu: placeBlock(lieu, res),
    ...(nonLu.length ? { avertissements: nonLu } : {}),
    ...(pageMeteo ? { page: `${SITE_URL}${meteoPath(pageMeteo.slug)}` } : {}),
    resume: ([daily, autre ? autreAltitude(place, p, rain!, autre) : "", hh ? `Heure par heure (station ${hh.ou}) — ${hh.texte}.` : ""].filter(Boolean).join(" ") +
      (warn.length ? ` Attention : ${[...new Set(warn)].join(" ")}` : "") +
      // Yesterday kept from the hourly readings: said instead of « not loaded yet ».
      (veille ? ` ${veille.etiquette}${todayNote(p, now)}` : !rain && !temp && !hh ? ` ${nothing(place.nom, p, now, last)}` : rain || temp ? notYet(p, now, last) : todayNote(p, now)) +
      (hier ? ` ${hier.texte}` : "")).trim(),
    stations: stationsUsed(place, [[rain, "pluie"], [temp, "températures et rafales"], [sun, "ensoleillement"], [autre, "pluie, à une autre altitude"]]),
    ...s,
    pluie_autre_altitude: autre && { ...stationBlock(place, autre.poste, "pluie"), ...(summary(p, autre).pluie as object), pourquoi: `${rain!.poste.nom} est à ${fr(Math.abs(dz))}\u00a0m de l'altitude de ${place.nom}.` },
    ...shape(rain, temp, sun),
    hier_provisoire: veille?.bloc,
    hier_heure_par_heure: hier?.bloc,
    heure_par_heure: hh?.bloc,
    records: recs,
    reperes_du_mois: reperes,
    ...common,
    ...(hh || veille || hier ? { sources: credits([climat.SOURCE, ...(hh ? [climat.SOURCE_HORAIRE] : []), ...(veille || hier ? [METEOFRANCE] : [])]) } : {}),
  };
  // MétéoR-OI's station last, never first nor instead of Météo-France's: its sentence at the end of the summary, its
  // block after everything else, its credit with the sources.
  // The UV index measured at Moufia, then CAMS's estimate, said an estimate, each with its source and its credit.
  const withUvm = uvm ? { ...out, resume: uvm.phrase ? `${out.resume} ${uvm.phrase}` : out.resume, indice_uv_mesure: uvm.bloc, sources: [...out.sources, ...credits([uvMesure.SOURCE, uvMesure.SOURCE_OZONE])] } : out;
  const withUv = uvp ? { ...withUvm, resume: `${withUvm.resume} ${uvp.phrase}`, indice_uv_estime: uvp.bloc, sources: [...withUvm.sources, ...credits([uv.SOURCE])] } : withUvm;
  return text(mor ? { ...withUv, resume: `${withUv.resume} ${mor.phrase}`, sources: [...withUv.sources, ...credits([meteorOi.SOURCE])], station_amateur: mor.bloc } : withUv);
}
