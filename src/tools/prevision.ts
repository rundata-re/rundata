import { later, left, outOfBudget } from "../budget.js";
import { type Cache, type Cached, illisible } from "../cache.js";
import { compass, localTime, sinceMidnight } from "../geo.js";
import { normalize, resolvePlace, type Place } from "../places/resolve.js";
import * as arome from "../providers/arome.js";
import * as cal from "../providers/calendrier.js";
import * as ensemble from "../providers/ensemble.js";
import * as openmeteo from "../providers/openmeteo.js";
import * as uv from "../providers/uv.js";
import * as uvMf from "../providers/uv-mf.js";
import * as uvMesure from "../providers/uv-mesure.js";
import { type Forecast, type ForecastDay, type ForecastHour, why } from "../types.js";
import { credits, de, enTableaux, fourchette, le, fr, heure, nombre, notFound, paire, placeBlock, placeWarning, text, tranche } from "./format.js";
import * as nuages from "./nuages.js";

const TOUR = ["Saint-Denis", "Saint-Pierre", "Saint-Gilles-les-Bains", "Saint-Benoît", "Cilaos", "Plaine des Cafres"];
const HOUR = 3600_000;

export function coverage(): string {
  const ecmwf = `modèle ${openmeteo.MODEL.nom} (maille d'environ ${openmeteo.MODEL.maille_km} km, ${openmeteo.MODEL.echeance_jours} jours, ` +
    `nouveau calcul ${openmeteo.MODEL.mise_a_jour}, via Open-Meteo)`;
  return arome.enabled()
    ? `Prévisions du modèle ${arome.MODEL.nom} (maille de 2,5 km, 48 h, ${arome.MODEL.mise_a_jour})\u00a0; au-delà, et quand ` +
        `AROME ne répond pas ou que rundata.re n'arrive pas à le lire, ${ecmwf}. Ce sont des prévisions, jamais mélangées aux mesures.`
    : `Prévisions du ${ecmwf}. Ce sont des prévisions, jamais mélangées aux mesures.`;
}

const REUNION_OFFSET_MS = 4 * 3600 * 1000; // UTC+4 all year
const ENS_MIN_LEFT = 2;
/**
 * How long the tool waits for AROME (server.ts). Past it, the answer gives Open-Meteo's forecast, said as such
 * (« prévision AROME pas encore chargée »), and AROME's grids go on loading after the response, into the run's bundle
 * that the next question reads. On 03/11 three questions waited 17 to 19 s for it (a token, a run not out yet), with
 * 26 to 59 ms of CPU; over the 14 days before, half the answers took under 0.3 s and 95 % under 2.6 s.
 */
export const AROME_WAIT_MS = 4_000;
const LATE = Symbol("late");

/** `work`'s result if it settles within `ms`, else LATE: the work then goes on after the response (`later`). */
async function inTime<T>(work: Promise<T>, ms: number): Promise<T | typeof LATE> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof LATE>((resolve) => (timer = setTimeout(() => resolve(LATE), ms)));
  const r = await Promise.race([work, late]);
  clearTimeout(timer);
  if (r === LATE) later(work);
  return r;
}

/** "2026-10-23" in Réunion time. */
export function localDate(d: Date): string {
  // Asked for the same few hours over and over while a forecast is told (each day filters every hour by its date).
  const t = d.getTime();
  let s = LOCAL_DATES.get(t);
  if (s === undefined) {
    s = new Date(t + REUNION_OFFSET_MS).toISOString().slice(0, 10);
    if (LOCAL_DATES.size >= 2000) LOCAL_DATES.clear();
    LOCAL_DATES.set(t, s);
  }
  return s;
}
const LOCAL_DATES = new Map<number, string>();

export function localHour(d: Date): number {
  return new Date(d.getTime() + REUNION_OFFSET_MS).getUTCHours();
}

function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

const DAY_NAMES = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

/** "jeudi 23/10". */
export function dayLabel(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${DAY_NAMES[d.getUTCDay()]} ${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

// WMO weather codes, as Open-Meteo uses them.
const WEATHER: Record<number, string> = {
  0: "ciel dégagé", 1: "plutôt dégagé", 2: "partiellement nuageux", 3: "couvert",
  45: "brouillard", 48: "brouillard givrant",
  51: "bruine faible", 53: "bruine", 55: "bruine forte", 56: "bruine verglaçante", 57: "bruine verglaçante forte",
  61: "pluie faible", 63: "pluie", 65: "pluie forte", 66: "pluie verglaçante", 67: "pluie verglaçante forte",
  71: "neige faible", 73: "neige", 75: "neige forte", 77: "grains de neige",
  80: "averses faibles", 81: "averses", 82: "averses violentes", 85: "averses de neige", 86: "fortes averses de neige",
  95: "orage", 96: "orage avec grêle", 99: "orage avec forte grêle",
};

const sky = (code: number | null) => (code == null ? undefined : (WEATHER[code] ?? `code météo ${code}`));
const deg = (t: number | null) => (t == null ? undefined : `${fr(Math.round(t * 10) / 10)} °C`);

function rain(mm: number | null): string | undefined {
  if (mm == null) return undefined;
  if (mm === 0) return "pas de pluie prévue";
  if (mm < 1) return `quelques gouttes possibles (${fr(mm)} mm)`;
  return `${fr(Math.round(mm * 10) / 10)} mm de pluie`;
}

/**
 * The hours today's figures cover, from the hours still to come only (ahead()): « de 15\u00a0h à minuit ». None for the
 * other days, nor just after midnight. The time is that of the answer, which a copy of the page keeps with it.
 */
function restOfDay(d: ForecastDay, now: Date): string | undefined {
  // The hour under way, whose part left is counted (ahead): « de 4 h » at 04:09, never the minute of the question.
  const from = hourOfDay(now);
  return from && d.date === localDate(now) ? `de ${heure(from * 60)} à minuit` : undefined;
}

/** The hour under way in La Réunion, 0 to 23. */
const hourOfDay = (now: Date) => Math.floor(sinceMidnight(now) / 3600);

/** A day's rain; today's says from when (restOfDay): « 1,6 mm de pluie de 15\u00a0h à minuit ». */
function dayRain(d: ForecastDay, now: Date): string | undefined {
  const r = rain(d.pluie_mm);
  const rest = restOfDay(d, now);
  return r && rest ? `${r} ${rest}` : r;
}

// --- When: free text → days and hours ---------------------------------------------------------------------------

interface Slot {
  jour: string;
  de: number; // local hour, inclusive
  a: number; // local hour, exclusive
}

export interface Period {
  libelle: string;
  slots: Slot[];
  /** False when `quand` was given but not understood: the default period is used instead. */
  compris: boolean;
  defaut?: boolean;
}

// Parts of a day. The night runs over midnight into the next day.
const PARTS: { re: RegExp; nom: string; ceJour: string; slots: (jour: string) => Slot[] }[] = [
  { re: /\b(matin|morning)\b/, nom: "matin", ceJour: "ce matin", slots: (j) => [{ jour: j, de: 6, a: 12 }] },
  { re: /\b(apres midi|aprem|afternoon)\b/, nom: "après-midi", ceJour: "cet après-midi", slots: (j) => [{ jour: j, de: 12, a: 18 }] },
  { re: /\b(soir|soiree|evening|tonight)\b/, nom: "soir", ceJour: "ce soir", slots: (j) => [{ jour: j, de: 18, a: 24 }] },
  { re: /\b(nuit|night)\b/, nom: "nuit", ceJour: "cette nuit", slots: (j) => [{ jour: j, de: 21, a: 24 }, { jour: addDays(j, 1), de: 0, a: 6 }] },
];

const WEEKDAYS: [RegExp, number][] = [
  [/\b(dimanche|sunday)\b/, 0], [/\b(lundi|monday)\b/, 1], [/\b(mardi|tuesday)\b/, 2], [/\b(mercredi|wednesday)\b/, 3],
  [/\b(jeudi|thursday)\b/, 4], [/\b(vendredi|friday)\b/, 5], [/\b(samedi|saturday)\b/, 6],
];

export function parsePeriod(quand: string | undefined, now: Date): Period {
  const today = localDate(now);
  const all: Slot[] = [];
  if (!quand?.trim()) return { libelle: "les prochaines 24 h et les jours suivants", slots: all, compris: true, defaut: true };
  const q = normalize(quand);
  if (/\b(semaine|week|prochains jours|next days|coming days)\b/.test(q) && !/\bweek end\b|\bweekend\b/.test(q)) {
    return { libelle: "les prochaines 24 h et les jours suivants", slots: all, compris: true, defaut: true };
  }

  let days: string[] | null = null;
  let label = "";
  let m: RegExpMatchArray | null;
  if (/\b(apres demain|day after tomorrow)\b/.test(q)) [days, label] = [[addDays(today, 2)], "après-demain"];
  else if (/\b(demain|tomorrow)\b/.test(q)) [days, label] = [[addDays(today, 1)], "demain"];
  else if (/\b(week end|weekend)\b/.test(q)) {
    const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
    const sat = addDays(today, dow === 0 ? -1 : 6 - dow);
    days = [sat, addDays(sat, 1)].filter((d) => d >= today);
    label = "ce week-end";
  } else if ((m = q.match(/\b(?:dans|in) (\d+) (?:jours?|days?)\b/))) [days, label] = [[addDays(today, Number(m[1]))], `dans ${m[1]} jours`];
  else {
    const wd = WEEKDAYS.find(([re]) => re.test(q));
    if (wd) {
      const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
      const date = addDays(today, (wd[1] - dow + 7) % 7);
      [days, label] = [[date], dayLabel(date)];
    } else if (/\b(aujourd hui|today|ce|cet|cette|this)\b/.test(q)) [days, label] = [[today], "aujourd'hui"];
  }

  const part = PARTS.find((p) => p.re.test(q));
  if (!days && part) [days, label] = [[today], "aujourd'hui"];
  if (!days) return { libelle: "les prochaines 24 h et les jours suivants", slots: all, compris: false, defaut: true };
  if (!part) return { libelle: label, slots: days.map((jour) => ({ jour, de: 0, a: 24 })), compris: true };
  return {
    libelle: label === "aujourd'hui" ? part.ceJour : `${label} ${part.nom}`,
    slots: days.flatMap(part.slots),
    compris: true,
  };
}

// --- Getting the forecast -----------------------------------------------------------------------------------------

/** Starts of the 3-hour steps (local hours 0, 3, 6…) of these days, from the step under way. */
function stepStarts(days: string[], now: Date, keep: (jour: string, hour: number) => boolean = () => true): Date[] {
  const out: Date[] = [];
  for (const d of days) {
    const midnight = Date.parse(`${d}T00:00:00Z`) - REUNION_OFFSET_MS;
    for (let h = 0; h < 24; h += 3) {
      const t = midnight + h * HOUR;
      if (t + 3 * HOUR > now.getTime() && keep(d, h)) out.push(new Date(t));
    }
  }
  return out.sort((a, b) => a.getTime() - b.getTime());
}

/** The hours of a day, whichever model they come from. */
function dayFromHours(date: string, hours: ForecastHour[]): ForecastDay {
  const hs = hours.filter((h) => localDate(h.time) === date);
  const temps = hs.map((h) => h.temperature).filter((t): t is number => t != null);
  // The highest of the hours between the steps' starts, where the model gives it: the starts miss the warmest hour.
  const highs = temps.concat(hs.map((h) => h.temperature_max).filter((t): t is number => t != null));
  const rains = hs.map((h) => h.pluie_mm).filter((r): r is number => r != null);
  const gusts = hs.map((h) => h.rafales_kmh).filter((g): g is number => g != null);
  const wet = hs.map((h) => h.code).filter((c): c is number => c != null && c >= 51);
  const segments: { nom: string; de: number; a: number }[] = [];
  for (const h of hs) {
    const nom = h.modele?.nom ?? "";
    const de = localHour(h.time);
    const last = segments[segments.length - 1];
    if (last && last.nom === nom) last.a = de + h.duree_h;
    else segments.push({ nom, de, a: de + h.duree_h });
  }
  return {
    date,
    code: wet.length ? Math.max(...wet) : null,
    tmin: temps.length ? Math.min(...temps) : null,
    tmax: highs.length ? Math.max(...highs) : null,
    pluie_mm: rains.length ? Math.round(rains.reduce((a, b) => a + b, 0) * 10) / 10 : null,
    rafales_max_kmh: gusts.length ? Math.max(...gusts) : null,
    modeles: segments.length > 1 ? segments.map((x) => `${x.nom} de ${paire(x.de * 60, x.a * 60).join(" à ")}`).join(", puis ") : undefined,
  };
}

/** AROME where it has steps; ECMWF for the hours and days it does not cover. */
export function merge(e: Forecast | null, a: Forecast | null): Forecast | null {
  if (!a?.hours.length) return e;
  const covered = (t: number) => a.hours.some((h) => t >= h.time.getTime() && t < h.time.getTime() + h.duree_h * HOUR);
  const eHours = e ? e.hours.filter((h) => !covered(h.time.getTime())).map((h) => ({ ...h, modele: e.model })) : [];
  const hours = [...a.hours, ...eHours].sort((x, y) => x.time.getTime() - y.time.getTime());
  const aromeDays = new Set(a.hours.map((h) => localDate(h.time)));
  const dates = [...new Set([...(e?.days.map((d) => d.date) ?? []), ...aromeDays])].sort();
  const last = a.hours[a.hours.length - 1];
  return {
    ...a,
    hours,
    days: dates.map((date) => (aromeDays.has(date) ? dayFromHours(date, hours) : e!.days.find((d) => d.date === date)!)),
    relais: e ? [{ model: e.model, source: e.source, runAt: e.runAt, from: new Date(last.time.getTime() + last.duree_h * HOUR) }] : undefined,
  };
}

/**
 * Today from the hours still to come only, in La Réunion time: the rain of the morning is no forecast at 15h, and a
 * total from midnight said « aujourd'hui » would announce it as to come. The stretch under way counts for the part of it
 * left, its rain shared out evenly. The lowest and highest temperatures too: the whole day's were shown beside a
 * measurement since midnight already past them (Cilaos, 19,8 °C forecast, 23,7 °C measured at 10:00), so they are those
 * of the hours left, said as such (restOfDay). The other days are left as the model gives them.
 */
function ahead(f: Forecast, now: Date): Forecast {
  const today = localDate(now);
  if (!f.days.some((d) => d.date === today)) return f;
  const t = now.getTime();
  const hours = f.hours.flatMap((h) => {
    const start = h.time.getTime();
    const end = start + h.duree_h * HOUR;
    if (end <= t) return [];
    if (start >= t || h.pluie_mm == null) return [h];
    return [{ ...h, pluie_mm: (h.pluie_mm * (end - t)) / (end - start) }];
  });
  // In the first hour, said as the whole day (restOfDay): the model's own lowest and highest.
  const whole = hourOfDay(now) === 0;
  return {
    ...f,
    days: f.days.map((d) => (d.date !== today ? d : whole ? { ...dayFromHours(today, hours), tmin: d.tmin, tmax: d.tmax } : dayFromHours(today, hours))),
  };
}

interface Got {
  results: PromiseSettledResult<Cached<Forecast>>[];
  /** The UV index of the island, a forecast of its own (CAMS); missing when it does not answer. */
  uv: Cached<uv.UvCell[]> | null;
  /** Météo-France's highest index of today and tomorrow, kept by the scheduled event; missing when not read. */
  mf: Cached<uvMf.Copie> | null;
  /** How much the ensemble's scenarios agree, day by day; missing when it does not answer. */
  ens: ensemble.Ensemble | null;
  /** Why AROME is missing from answers it should be in. */
  aromeDown?: string;
  /** AROME answered, and our read of it failed (cache.ts `illisible`): said apart from an AROME that does not answer. */
  aromeIllisible?: boolean;
  /**
   * AROME is wanted and up, but none of its grids is stored yet and the invocation had no room to download them, or
   * they were not ready within the time the tool waits (AROME_WAIT_MS).
   */
  aromeLater?: boolean;
}

/** `aromeWaitMs`: how long AROME is waited for (AROME_WAIT_MS for the tool); Infinity for the pages' copies. */
async function forecasts(cache: Cache, places: Place[], starts: Date[], now: Date, aromeWaitMs = Infinity): Promise<Got> {
  // Not even the run list is asked for when the period is beyond AROME's 48 hours.
  const wanted = starts.filter((t) => t.getTime() < now.getTime() + 48 * HOUR);
  // Set aside what the ECMWF answers may cost cold (each read at the edge and in KV, fetched, stored in both: 5), plus
  // its run time (read at the edge, fetched, stored: 3) and the UV index (a copy for the island, as a cell: 5).
  const reserve = 5 * places.length + 8;
  const aromeP = wanted.length
    ? arome.prepare(cache, wanted, reserve).catch((err) => {
        console.error(`source ${arome.SOURCE.id} indisponible:`, why(err));
        return err instanceof Error ? err : new Error(String(err));
      })
    : Promise.resolve(null);
  const uvP = uv.island(cache).catch((err) => {
    console.error(`source ${uv.SOURCE.id} indisponible:`, why(err));
    return null;
  });
  const mfP = uvMf.copie(cache);
  const timely = wanted.length && Number.isFinite(aromeWaitMs) ? inTime(aromeP, aromeWaitMs) : aromeP;
  const [a, ecmwf, uvi, mf] = await Promise.all([timely, Promise.allSettled(places.map((p) => openmeteo.forecast(cache, p))), uvP, mfP]);
  const late = a === LATE;
  if (late) console.log(`source ${arome.SOURCE.id} : pas prête en ${aromeWaitMs} ms, prévision d'Open-Meteo cette fois, grilles chargées après la réponse`);
  // The ensemble's copy last, one read, and only when the forecast leaves room for it and for the rest of a page.
  const ens = left() >= ENS_MIN_LEFT
    ? await ensemble.island(cache, now).catch((err) => {
        console.error(`source ${ensemble.SOURCE.id} indisponible:`, why(err));
        return null;
      })
    : null;
  const data = a instanceof Error || late ? null : a;
  // AROME is asked for the period's steps only: when it has them all, where its run ends is not known here, and the end
  // of the period was said as its own (« après 05/11 06:00 » for today, « après 06/11 03:00 » for the week, 04/11/2026).
  const askedEnd = starts.length ? Math.max(...starts.map((t) => t.getTime())) + 3 * HOUR : 0;
  const results = places.map((p, i): PromiseSettledResult<Cached<Forecast>> => {
    const e = ecmwf[i].status === "fulfilled" ? ecmwf[i].value : null;
    const merged = merge(e?.value ?? null, data ? arome.atPlace(data, p) : null);
    const f = merged?.relais?.every((r) => r.from.getTime() >= askedEnd) ? { ...merged, relais: undefined } : merged;
    if (!f) return ecmwf[i] as PromiseRejectedResult;
    return { status: "fulfilled", value: { value: ahead(f, now), fetchedAt: e?.fetchedAt ?? now, stale: e?.stale ?? false, ...(e?.illisible && { illisible: true as const }) } };
  });
  return { results, uv: uvi, mf, ens, aromeDown: a instanceof Error ? a.message : undefined, aromeIllisible: a instanceof Error && illisible(a) && !outOfBudget(a), aromeLater: wanted.length > 0 && (a === null || late) && arome.enabled() };
}

/**
 * For the Worker's scheduled event: fills the latest AROME run's bundle, nearest steps first, as far as the
 * invocation allows. A few runs of it after a new run appears, questions download no grid at all.
 */
export async function prefetchForecasts(cache: Cache, now = new Date()) {
  const today = localDate(now);
  const d = await arome.prepare(cache, stepStarts([today, addDays(today, 1), addDays(today, 2)], now), 0, arome.FOR_PREFETCH);
  return d ? { run: d.run, steps: d.steps.length, later: d.later } : null;
}

// --- Shaping the forecast ----------------------------------------------------------------------------------------

/**
 * The day's sky from its daytime hours, not from the model's daily code: that one is the "worst" hour of the day,
 * and the night-time low cloud of the Hauts turns most days into "brouillard". Today's from its hours still to come
 * (ahead()), the day's own code only when none is left.
 */
function daySky(f: Forecast, date: string, now: Date): string | undefined {
  const day = f.hours.filter((h) => localDate(h.time) === date && localHour(h.time) >= 6 && localHour(h.time) < 18 && h.time.getTime() + h.duree_h * HOUR > now.getTime());
  const wet = day.map((h) => h.code).filter((c): c is number => c != null && c >= 51);
  if (wet.length) return sky(Math.max(...wet));
  const clouds = day.map((h) => h.nuages_pct).filter((c): c is number => c != null);
  if (!clouds.length) return sky(f.days.find((d) => d.date === date)?.code ?? null);
  const mean = clouds.reduce((a, b) => a + b, 0) / clouds.length;
  return mean < 25 ? "ciel dégagé" : mean < 60 ? "partiellement nuageux" : mean < 85 ? "nuageux" : "couvert";
}

/** The days of the default summary (today and the next two): the week stays in `jours`. */
const RESUME_JOURS = 3;

/**
 * The day's highest UV index over a place, and whose forecast it is (`source_uv`); or, for tomorrow before Météo-France's
 * is read, that it is to come (`attendu`): CAMS's then said 14 at Saint-Denis where Météo-France's gave 6 an hour later
 * (27/12/2026), its 45 km cell seeing few of the island's clouds.
 */
type UvDay = { v: number; source: string } | { attendu: true };
type UvOf = (date: string) => UvDay | undefined;
const uvValue = (u: UvDay | undefined) => (u && "v" in u ? u : undefined);

const uvText = (v: number) => `${v} (${uv.level(v)})`;

/**
 * Météo-France's for the days its copy has (today, and tomorrow from about 13:00, providers/uv-mf.ts), else CAMS's, but
 * never CAMS's for tomorrow: until Météo-France's comes, tomorrow's is to come (UvDay). None for today when
 * its hours left (restOfDay()) start at the place's sunset or after, as calendrier gives it: the day's highest is past,
 * and « de 22 h à minuit, UV 13 » would read as a UV of the night.
 */
function uvAt(u: Cached<uv.UvCell[]> | null, mf: Cached<uvMf.Copie> | null, place: Place, now: Date): UvOf {
  const cell = u ? uv.at(u.value, place.lon, place.lat) : undefined;
  const today = localDate(now);
  const from = hourOfDay(now);
  const start = now.getTime() - (sinceMidnight(now) - from * 3600) * 1000;
  const night = from > 0 && start >= cal.sun(today, place.lon, place.lat, cal.horizonDe(place)).coucher.getTime();
  return (date) => {
    if (night && date === today) return undefined;
    const m = uvMf.maxAt(mf?.value, place.lon, place.lat, date);
    if (m != null) return { v: m, source: uvMf.SOURCE_COURTE };
    if (date === addDays(today, 1)) return { attendu: true };
    const c = cell?.max[date];
    return c == null ? undefined : { v: c, source: uv.SOURCE_COURTE };
  };
}

/** The confidence of a day over a place, from the ensemble. */
type ConfOf = (date: string) => ensemble.Confidence | undefined;

function confAt(e: ensemble.Ensemble | null, place: Place, now: Date): ConfOf {
  return ensemble.confidenceAt(e, place.lon, place.lat, now);
}

function dayBlock(f: Forecast, d: ForecastDay, now: Date, uvOf?: UvOf, confOf?: ConfOf) {
  const held = uvOf?.(d.date);
  const u = uvValue(held);
  const c = confOf?.(d.date);
  return {
    jour: dayLabel(d.date),
    /** Today's figures are those of the hours left: « de 15\u00a0h à minuit » (ahead()). */
    periode: restOfDay(d, now),
    ciel_en_journee: daySky(f, d.date, now),
    temperature_min: deg(d.tmin),
    temperature_max: deg(d.tmax),
    pluie: dayRain(d, now),
    rafales_max: d.rafales_max_kmh == null ? undefined : `${Math.round(d.rafales_max_kmh)} km/h`,
    indice_uv_max: u == null ? undefined : uvText(u.v),
    source_uv: u?.source,
    /** Tomorrow's, before Météo-France's is read: none of CAMS's in its place (uvAt). */
    indice_uv_attendu: held && "attendu" in held ? UV_DEMAIN_ATTENDU : undefined,
    confiance: c?.niveau,
    confiance_pourquoi: c?.pourquoi,
    modeles: d.modeles,
  };
}

/** Today's starts with the hours it covers, said once for all its figures: « de 15\u00a0h à minuit, nuageux, 18 à 20 °C… ». */
function daySentence(f: Forecast, d: ForecastDay, now: Date, uvOf?: UvOf, confOf?: ConfOf): string {
  const rest = restOfDay(d, now);
  const parts = [rest, daySky(f, d.date, now), d.tmin != null && d.tmax != null ? `${fourchette(fr(d.tmin), fr(d.tmax))} °C` : undefined, rain(d.pluie_mm)];
  if (d.rafales_max_kmh != null) parts.push(`rafales jusqu'à ${Math.round(d.rafales_max_kmh)} km/h`);
  const u = uvValue(uvOf?.(d.date));
  if (u != null) parts.push(`UV ${uvText(u.v)}`);
  const c = confOf?.(d.date);
  return parts.filter(Boolean).join(", ") + (c ? ` (confiance ${c.niveau})` : "");
}

/** Rain or storm if any; fog only when it lasts the three hours (models put it on many Hauts nights). */
function stepCode(codes: number[]): number | null {
  if (!codes.length) return null;
  const notFog = codes.filter((c) => c !== 45 && c !== 48);
  return notFog.length ? Math.max(...notFog) : Math.max(...codes);
}

/**
 * The sky of three hours: « couvert (nuages élevés) » when AROME puts all its clouds above 4 000 m, so that it reads with
 * the night of the Hauts that the same step gives (tools/nuages.ts, nightSky): « voilé par des nuages élevés, sans nuages
 * plus bas » from 80 % of cloud, « dégagé sous des nuages élevés » below.
 */
export function stepSky(hours: ForecastHour[], code: number | null): string | undefined {
  const s = sky(code);
  return s && code != null && code >= 1 && code <= 3 && hours.every(nuages.eleves) ? `${s} (nuages élevés)` : s;
}

/**
 * Three hours: temperature at the start, rain summed, the worst weather and gust. The UV index, the highest of its
 * three hours in CAMS's own forecast (avis n° 32, 07/12/2026), said from 1: a night's 0 says nothing.
 */
function stepBlock(hours: ForecastHour[], mixed: boolean, uvCell?: uv.UvCell, uvHeld?: (day: string) => boolean) {
  const first = hours[0];
  const day = localDate(first.time);
  const from = localHour(first.time);
  // Tomorrow's steps say no index of CAMS's while the day's is to come (uvAt).
  const u = uvHeld?.(day) ? undefined : uv.hoursMax(uvCell, [0, 1, 2].map((i) => uv.hourKey(day, from + i)).filter((k) => Number(k.slice(11)) < 24));
  const end = new Date(first.time.getTime() + hours.reduce((s, h) => s + h.duree_h, 0) * HOUR);
  const sum = hours.reduce((s, h) => s + (h.pluie_mm ?? 0), 0);
  const codes = hours.map((h) => h.code).filter((c): c is number => c != null);
  const gust = Math.round(Math.max(...hours.map((h) => h.rafales_kmh ?? 0)));
  const wind = first.vent_kmh == null
    ? (hours.some((h) => h.rafales_kmh != null) ? `rafales ${gust} km/h` : undefined)
    : `${first.vent_dir == null ? "" : `${compass(first.vent_dir)} `}${Math.round(first.vent_kmh)} km/h, rafales ${gust} km/h`;
  return {
    heures: `${dayLabel(localDate(first.time))} ${tranche(localHour(first.time) * 60, (localHour(end) || 24) * 60)}`,
    ciel: stepSky(hours, stepCode(codes)),
    temperature: deg(first.temperature),
    pluie: rain(Math.round(sum * 10) / 10),
    vent: wind,
    indice_uv: u == null || u < 1 ? undefined : uvText(u),
    source_uv: u == null || u < 1 ? undefined : uv.SOURCE_COURTE,
    modele: mixed ? first.modele?.nom : undefined,
  };
}

/** Steps of three hours starting on hours 0, 3, 6…, keeping those not over yet. */
function steps(f: Forecast, keep: (h: ForecastHour) => boolean, now: Date, uvCell?: uv.UvCell, uvHeld?: (day: string) => boolean) {
  const out = [];
  for (const h of f.hours) {
    if (localHour(h.time) % 3 !== 0 || !keep(h)) continue;
    const start = h.time.getTime();
    if (start + 3 * HOUR <= now.getTime()) continue;
    out.push(stepBlock(f.hours.filter((x) => x.time.getTime() >= start && x.time.getTime() < start + 3 * HOUR), Boolean(f.relais), uvCell, uvHeld));
  }
  return out;
}

const km = (m: { maille_km: number }) => fr(m.maille_km);

/**
 * AROME's daily maximum against the measures, beside the days when their figures come from it: measured from 10/11 to
 * 31/12/2026 at 51 Météo-France stations (1.4 °C too low in November, 1.4 in December too, 1.5 on dry days), the run of the day before as the tool serves it since 1.0.505 (interpolated,
 * brought to the station's altitude, the highest of its 3-hour steps). The minimums were measured from 29/10 to
 * 04/11/2026 only. The figures are not corrected: said, with their bias.
 */
export const MAXIMALES_AROME =
  "Les maximales prévues par AROME sont en général plus basses que les mesures : environ 1,4 °C de moins en moyenne, " +
  "2 à 3 °C sur les côtes ouest et sud, 3 à 3,5 °C au Maïdo et à la Plaine des Chicots, 4 à 5 °C à Cilaos et à Palmiste-Rouge " +
  "(51 stations Météo-France, du 10/11 au 31/12/2026). Les minimales étaient justes à 1 °C près du 29/10 au 04/11/2026.";

/** MAXIMALES_AROME when one of `dates` has hours of AROME, not only those of the model that relays it. */
export function maximalesArome(f: Forecast, dates: string[]): string | undefined {
  const own = (h: ForecastHour) => (h.modele ?? f.model) === arome.MODEL;
  return f.model === arome.MODEL && f.hours.some((h) => own(h) && dates.includes(localDate(h.time))) ? MAXIMALES_AROME : undefined;
}

/** Always given, whatever the question: the forecast must never pass for a measurement. */
function warnings(f: Forecast, place?: Place): string[] {
  const names = [f.model, ...(f.relais ?? []).map((r) => r.model)].map((m) => m.nom).join(", puis ");
  const out = [
    `Ceci est une PRÉVISION calculée par un modèle numérique (${names}), pas une mesure : elle peut se tromper, ` +
      "de plus en plus au fil des jours.",
  ];
  if (f.model === arome.MODEL) {
    const altitude = place
      ? `À cet endroit, le relief du modèle est à ${f.relief_m != null ? nombre(f.relief_m) : "?"} m : les températures sont ramenées à l'altitude de ` +
        `${place.nom} (${nombre(f.altitude_m)} m).`
      : "Les températures sont ramenées à l'altitude de chaque lieu.";
    out.push(
      "AROME calcule sur des carrés d'environ 2,5 km : il voit le relief de l'île bien mieux qu'un modèle mondial, mais pas " +
        `ses microclimats fins (fond des ravines et des cirques, brises, un versant plutôt que l'autre). ${altitude}`,
      "Températures données toutes les 3 heures : le maximum et le minimum de la journée peuvent être un peu plus marqués.",
    );
    for (const x of f.suite ?? []) {
      out.push(
        `Le calcul d'AROME de ${localTime(f.runAt!)} n'est pas encore entièrement publié par Météo-France : à partir de ` +
          `${localTime(x.from)}, les valeurs viennent du calcul de ${localTime(x.runAt)}.`,
      );
    }
    for (const r of f.relais ?? []) {
      out.push(
        `Là où AROME ne va pas (après ${localTime(r.from)}, ou heures pas encore chargées), les valeurs viennent du modèle ` +
          `${r.model.nom}, à maille de ${km(r.model)} km, qui ne distingue pas les microclimats de l'île : voir « modeles » par jour.`,
      );
    }
  } else {
    const altitude = place
      ? `Les températures sont ramenées à l'altitude ${de(place.nom)} (${nombre(f.altitude_m)} m)\u00a0; la pluie, le vent et les nuages ` +
        "sont ceux de tout le carré."
      : "Les températures sont ramenées à l'altitude de chaque lieu\u00a0; la pluie, le vent et les nuages sont ceux de tout le carré.";
    out.push(
      `Le modèle calcule sur des carrés d'environ ${km(f.model)} km : il ne distingue pas les microclimats de La Réunion ` +
        `(cirques, Hauts, versant au vent ou sous le vent, brises de mer). ${altitude}`,
    );
  }
  out.push(
    "Cyclone, fortes pluies, orages : seules comptent la vigilance officielle de Météo-France (meteofrance.re) et les " +
      "alertes de la préfecture.",
  );
  return out;
}

/**
 * The summary's opening: a forecast, said so, and nothing more. Its model, mesh and run are in `avertissements` and
 * `modele` (06/11/2026: some 250 characters before the first figure). `later`: AROME not loaded yet (Got.aromeLater).
 */
function header(later = false): string {
  return `PRÉVISION (${later ? "prévision AROME pas encore chargée\u00a0; " : ""}pas une mesure)`;
}

function modelBlock(c: Cached<Forecast>) {
  const f = c.value;
  return {
    nom: f.model.nom,
    maille_km: f.model.maille_km,
    run_du_modele: f.runAt ? localTime(f.runAt) : undefined,
    calculs_suivants: f.suite?.map((x) => ({ run_du_modele: localTime(x.runAt), a_partir_de: localTime(x.from) })),
    mis_a_jour: localTime(c.fetchedAt),
    fuseau: "heure de La Réunion (UTC+4)",
    carre_du_modele: f.grid,
    relief_du_modele_m: f.relief_m,
    relais: f.relais?.map((r) => ({
      nom: r.model.nom,
      maille_km: r.model.maille_km,
      run_du_modele: r.runAt ? localTime(r.runAt) : undefined,
      apres: localTime(r.from),
    })),
  };
}

function sourcesOf(f?: Forecast, u?: Cached<uv.UvCell[]> | null, e?: ensemble.Ensemble | null, dits?: UvDits) {
  if (!f) return credits(arome.enabled() ? [arome.SOURCE, openmeteo.SOURCE] : [openmeteo.SOURCE]);
  return credits([f.source, ...(f.relais ?? []).map((r) => r.source), ...(dits?.mf ? [uvMf.SOURCE] : []), ...(u && dits?.cams !== false ? [uv.SOURCE] : []), ...(e ? [ensemble.SOURCE] : [])]);
}

/**
 * What the confidence says, after « Confiance : »: in each answer that gives one, with the time of the scenarios'
 * computation, and once on /meteo (web/meteo-page.ts), without it, where each place page's forecast links.
 */
export const confianceExplication = (calcul?: string) =>
  `elle dit si les ${ensemble.MODEL.membres} scénarios du Centre européen de prévision (ECMWF) s'accordent, sur un carré d'environ ${ensemble.MODEL.maille_km} km` +
  `${calcul ? ` (calcul du ${calcul})` : ""}. Ce n'est pas la probabilité que la prévision soit juste, et ces scénarios ne viennent pas du ` +
  "modèle de la prévision affichée. Confiance faible : les scénarios divergent, revoyez la prévision plus près du jour.";

/** Said whenever the answer gives a confidence. */
function ensWarnings(e: ensemble.Ensemble | null): string[] {
  if (!e) return [];
  return [`Confiance : ${confianceExplication(localTime(new Date(e.runAt)).replace(" ", " à "))}`];
}

/**
 * The UV index MEASURED at Moufia, for a place within its radius (providers/uv-mesure.ts): the block the place's page
 * shows too. Nothing without the token, the state, or past the radius: then nothing is said of it.
 */
export const uvMesureAt = (cache: Cache, place: Place, now: Date): Promise<uvMesure.Bloc | undefined> => uvMesure.pres(cache, place, now);

/**
 * Whose UV indexes an answer says: Météo-France's for a day's highest (today, and tomorrow once its run of the day is
 * read), CAMS's for the other days and the 3-hour steps. `mfJours`: the days Météo-France's are for, as the answer
 * names them (26/12/2026: « demain » said Météo-France's at 00:35 while the day after gave CAMS's); tomorrow's is to
 * come until about 13:00 in La Réunion (`attendu`).
 */
export interface UvDits {
  mf: boolean;
  cams: boolean;
  mfJours?: string[];
  /** Tomorrow's is to come (uvAt). */
  attendu?: boolean;
}
export const uvDits = (jours: { source_uv?: string; jour?: string; indice_uv_attendu?: string }[], pas: { indice_uv?: string }[] = []): UvDits => {
  const mfDays = jours.filter((j) => j.source_uv === uvMf.SOURCE_COURTE);
  return {
    mf: mfDays.length > 0,
    cams: jours.some((j) => j.source_uv === uv.SOURCE_COURTE) || pas.some((s) => s.indice_uv),
    mfJours: [...new Set(mfDays.flatMap((j) => (j.jour ? [j.jour] : [])))],
    attendu: jours.some((j) => j.indice_uv_attendu),
  };
};

const UV_CONSEILS = "Il est plus fort en altitude, d'environ 10 % " +
  "par 1 000 m. Dès 3, se protéger\u00a0; à 8 et plus, éviter le soleil autour de midi, de 10\u00a0h à 14\u00a0h environ à La Réunion " +
  "(seuils de l'échelle de l'OMS, qui ne fixe pas d'heures).";
/**
 * CAMS's, as it is: its cell of about 45 km sees few of the island's clouds. At Saint-Denis it stays near its clear sky
 * (90 % in the median over 31 days, 95 % for 28/12/2026) where Météo-France's took 56 % off for the clouds (27/12/2026).
 */
const UV_CAMS = `Copernicus CAMS, maille d'environ ${uv.MODEL.maille_km}\u00a0km qui voit peu les nuages de l'île\u00a0: proche de l'indice par ciel clair, plutôt un maximum possible que la valeur attendue`;

/** CAMS's said beside its index on the place page, when the days mix two forecasts (web/lieu-page.ts). */
export const UV_CAMS_PAGE = `${uv.SOURCE_COURTE}, proche du ciel clair`;
/** The place page's word for tomorrow before Météo-France's is read (`indice_uv_attendu`). */
export const UV_DEMAIN_PAGE = "Indice UV de demain\u00a0: celui de Météo-France arrive vers 13\u00a0h.";

/** Météo-France's index for the next day comes with its run of 0 h UTC, read from 08:20 UTC (providers/uv-mf.ts). */
export const UV_MF_LENDEMAIN = "Celui de Météo-France pour le lendemain arrive chaque jour vers 13\u00a0h, heure de La Réunion.";
/** Said of tomorrow before Météo-France's is read (uvAt): no index of CAMS's in its place. */
export const UV_DEMAIN_ATTENDU = `Indice UV de demain\u00a0: pas encore de chiffre. ${UV_MF_LENDEMAIN}`;

/** The days of Météo-France's index, as the answer names them: « samedi 26/12 et dimanche 27/12 ». */
const uvMfDays = (jours: string[] = []) =>
  jours.length ? jours.length === 1 ? jours[0] : `${jours.slice(0, -1).join(", ")} et ${jours[jours.length - 1]}` : "les jours où source_uv dit Météo-France";

/**
 * Said whenever the answer gives a UV index. Météo-France's is the highest of a UTC day, 04:00 to 04:00 in La Réunion:
 * said as the day's highest, without an hour.
 */
export function uvWarnings(u: Cached<uv.UvCell[]> | null, dits: UvDits): string[] {
  const cams = dits.cams && !!u;
  const attendu = dits.attendu ? [UV_DEMAIN_ATTENDU] : [];
  if (!dits.mf && !cams) return attendu;
  const said = dits.mf
    ? [`Indice UV maximal prévu ${uvMfDays(dits.mfJours)} : PRÉVISION de Météo-France (${uvMf.MODEL.nom}, maille d'environ ${fr(uvMf.MODEL.maille_km)} km), nuages compris, le plus fort de la journée\u00a0; pas une mesure.` +
        (cams ? ` Les autres jours et chaque créneau de 3\u00a0h (le plus fort de ses heures)\u00a0: PRÉVISION de ${UV_CAMS}.` : "") + ` ${UV_CONSEILS}`]
    : [`Indice UV, pour le plus fort de la journée (vers midi) et pour chaque créneau de 3\u00a0h (le plus fort de ses heures)\u00a0: PRÉVISION de ${UV_CAMS}\u00a0; pas une mesure. ${UV_CONSEILS}`];
  return [...said, ...attendu, ...(cams && u!.stale ? ["Indice UV : service momentanément injoignable, prévision précédente."] : [])];
}

function unavailable() {
  return {
    ...text({
      nature: "prevision",
      erreur: "Les services de prévision ne répondent pas pour le moment et aucune prévision n'est en cache.",
      sources: sourcesOf(),
    }),
    isError: true,
  };
}

const aromeDownWarning = (unread?: boolean) => unread
  ? "Le modèle AROME de Météo-France répond, mais rundata.re n'arrive pas à lire sa prévision\u00a0: prévision du modèle mondial, moins fine sur l'île."
  : "Le modèle AROME de Météo-France n'a pas répondu : prévision du modèle mondial, moins fine sur l'île.";

/** `aromeWaitMs`: how long AROME is waited for, AROME_WAIT_MS for the tool (server.ts); the pages wait for it. */
export async function previsionMeteo(cache: Cache, lieu: string | undefined, quand: string | undefined, now = new Date(), aromeWaitMs = Infinity) {
  const period = parsePeriod(quand, now);
  const today = localDate(now);

  if (!lieu?.trim()) {
    const places = TOUR.map((n) => resolvePlace(n)!.lieu);
    const wanted = period.defaut ? [today, addDays(today, 1)] : [...new Set(period.slots.map((s) => s.jour))];
    const { results, uv: u, mf, ens, aromeDown, aromeIllisible, aromeLater } = await forecasts(cache, places, stepStarts(wanted, now), now, aromeWaitMs);
    const ok = places.flatMap((p, i) => (results[i].status === "fulfilled" ? [{ p, c: (results[i] as PromiseFulfilledResult<Cached<Forecast>>).value }] : []));
    if (!ok.length) return unavailable();
    const lieux = ok.map(({ p, c }) => ({
      lieu: p.nom,
      altitude_m: p.altitude_m ?? undefined,
      jours: c.value.days.filter((d) => wanted.includes(d.date)).map((d) => dayBlock(c.value, d, now, uvAt(u, mf, p, now), confAt(ens, p, now))),
    }));
    const dits = uvDits(lieux.flatMap((l) => l.jours));
    const shown = dits.cams ? u : null;
    const ensShown = lieux.some((l) => l.jours.some((j) => j.confiance)) ? ens : null;
    const avertissements = [...warnings(ok[0].c.value), ...uvWarnings(shown, dits), ...ensWarnings(ensShown)];
    if (aromeDown) avertissements.push(aromeDownWarning(aromeIllisible));
    return text({
      nature: "prevision",
      resume:
        `${header(aromeLater)}, tour de l'île — ` +
        ok.map(({ p, c }) => `${p.nom} : ` + c.value.days.filter((d) => wanted.includes(d.date))
          .map((d) => `${d.date === today ? "aujourd'hui" : dayLabel(d.date)} ${daySentence(c.value, d, now, uvAt(u, mf, p, now), confAt(ens, p, now))}`).join("\u00a0; ")).join(" | "),
      periode: period.defaut ? "aujourd'hui et demain" : period.libelle,
      lieux,
      maximales_arome: maximalesArome(ok[0].c.value, wanted),
      modele: modelBlock(ok[0].c),
      avertissements,
      couverture: coverage(),
      sources: sourcesOf(ok[0].c.value, shown, ensShown, dits),
    });
  }

  const r = resolvePlace(lieu);
  if (!r) return notFound(lieu);
  // A place found on part of its name, said before the forecast (« Paris », Le Petit Paris).
  const first = placeWarning(lieu, r) ? `${placeWarning(lieu, r)} ` : "";
  // The steps AROME is asked for: those the answer shows first, and in the Hauts the morning of the cloud sea.
  const hauts = (r.lieu.altitude_m ?? 0) >= nuages.HAUTS_MIN_M;
  const shown = period.defaut
    ? stepStarts([today, addDays(today, 1), addDays(today, 2)], now)
    : stepStarts([...new Set(period.slots.map((s) => s.jour))], now, (jour, h) => period.slots.some((s) => s.jour === jour && h >= s.de && h < s.a));
  // The cloud sea of the day asked (today's or tomorrow's morning), or of the coming morning by default.
  const cloudDay = period.defaut ? undefined : [...period.slots.map((s) => s.jour)].sort()[0];
  // The sky of the night: tonight's by default, else that of the evening asked, or of the night a morning ends.
  const evening = period.slots.find((s) => s.a > 18)?.jour ?? period.slots.filter((s) => s.de < 6).map((s) => addDays(s.jour, -1))[0];
  const nightWanted = period.defaut || evening !== undefined;
  const nightDay = period.defaut ? undefined : evening;
  const starts = [...new Map([...shown, ...(hauts ? nuages.morningStarts(now, cloudDay) : []), ...(nightWanted ? nuages.nightStarts(now, nightDay) : [])]
    .map((t) => [t.getTime(), t])).values()].sort((a, b) => a.getTime() - b.getTime());
  // The UV index measured: said for today only, asked beside the forecast.
  const mesureP = period.defaut || period.slots.some((s) => s.jour === today) ? uvMesureAt(cache, r.lieu, now) : Promise.resolve(undefined);
  const { results, uv: u, mf, ens, aromeDown, aromeIllisible, aromeLater } = await forecasts(cache, [r.lieu], starts, now, aromeWaitMs);
  const uvCell = u ? uv.at(u.value, r.lieu.lon, r.lieu.lat) : undefined;
  // CAMS's forecast for the place beside the measurement (avis n° 37, 19/12/2026: one station taken for the island).
  const enCours = uv.heureEnCours(u?.value, r.lieu.lon, r.lieu.lat, now);
  const mesure = await mesureP;
  const uvMesure_ = mesure && uvMesure.avecPrevision(mesure, enCours && { nature: "prevision", lieu: r.lieu.nom, heure: heure(enCours.heure * 60), valeur: uvText(enCours.v), source: uv.SOURCE_COURTE });
  const uvOf = uvAt(u, mf, r.lieu, now);
  const uvHeld = (day: string) => { const x = uvOf(day); return !!x && "attendu" in x; };
  const confOf = confAt(ens, r.lieu, now);
  if (results[0].status === "rejected") {
    console.error("prévision indisponible:", why(results[0].reason));
    return unavailable();
  }
  const c = results[0].value;
  const f = c.value;
  const HEADER = header(aromeLater);
  const last = f.days[f.days.length - 1]?.date;
  const avertissements = warnings(f, r.lieu);
  if (aromeDown) avertissements.push(aromeDownWarning(aromeIllisible));
  if (c.stale) {
    avertissements.push(c.illisible
      ? "Le service de prévision répond, mais rundata.re n'arrive pas à lire sa dernière prévision\u00a0: prévision précédente, plus ancienne."
      : "Service de prévision momentanément injoignable : prévision précédente, plus ancienne.");
  }
  if (!period.compris) avertissements.push(`« ${quand} » n'a pas été compris : voici les prochaines 24 h et les jours suivants.`);

  let jours: ReturnType<typeof dayBlock>[];
  let pas: ReturnType<typeof stepBlock>[];
  let resume: string;
  // The days shown: AROME's word on its maxima goes with them when their figures are its own.
  let dates: string[];
  if (period.defaut) {
    const horizon = now.getTime() + 24 * HOUR;
    pas = steps(f, (h) => h.time.getTime() < horizon, now, uvCell, uvHeld);
    const days = f.days.filter((d) => d.date >= today);
    dates = days.map((d) => d.date);
    jours = days.map((d) => dayBlock(f, d, now, uvOf, confOf));
    // The summary's first days only: all of them in `jours`.
    resume = `${HEADER} pour ${le(r.lieu.nom)} — ` +
      days.slice(0, RESUME_JOURS).map((d) => `${d.date === today ? "aujourd'hui" : dayLabel(d.date)} : ${daySentence(f, d, now, uvOf, confOf)}`).join("\u00a0; ") + ".";
  } else {
    const inRange = period.slots.filter((s) => s.jour <= last);
    if (!inRange.length) {
      const furthest = f.relais?.[0]?.model ?? f.model;
      return text({
        nature: "prevision",
        lieu: placeBlock(lieu, r),
        resume: `${first}Pas de prévision pour ${period.libelle} : le modèle ${furthest.nom} ne va que jusqu'au ${dayLabel(last)}.`,
        modele: modelBlock(c),
        avertissements: hauts ? [...avertissements, nuages.BEYOND] : avertissements,
        sources: sourcesOf(f),
      });
    }
    const days = f.days.filter((d) => inRange.some((s) => s.jour === d.date));
    dates = days.map((d) => d.date);
    jours = days.map((d) => dayBlock(f, d, now, uvOf, confOf));
    pas = steps(f, (h) => inRange.some((s) => s.jour === localDate(h.time) && localHour(h.time) >= s.de && localHour(h.time) < s.a), now, uvCell, uvHeld);
    const partial = inRange.some((s) => s.de > 0 || s.a < 24);
    resume = partial && pas.length
      ? `${HEADER} pour ${le(r.lieu.nom)}, ${period.libelle} : ` +
        pas.map((s) => `${s.heures.split(" ").pop()} ${[s.ciel, s.temperature, s.pluie, s.indice_uv && `UV ${s.indice_uv}`].filter(Boolean).join(", ")}`).join("\u00a0; ") + "."
      : days.length === 1
        ? `${HEADER} pour ${le(r.lieu.nom)}, ${period.libelle === dayLabel(days[0].date) ? period.libelle : `${period.libelle} (${dayLabel(days[0].date)})`} : ` +
          `${daySentence(f, days[0], now, uvOf, confOf)}.`
        : `${HEADER} pour ${le(r.lieu.nom)}, ${period.libelle} — ` +
          days.map((d) => `${dayLabel(d.date)} : ${daySentence(f, d, now, uvOf, confOf)}`).join("\u00a0; ") + ".";
    if (inRange.length < period.slots.length) avertissements.push(`Le modèle ne va que jusqu'au ${dayLabel(last)}.`);
    if (hauts && inRange.some((s) => s.jour > addDays(today, 2))) avertissements.push(nuages.BEYOND);
  }
  const mer = hauts ? nuages.merDeNuages(f, r.lieu, now, { jour: cloudDay }) : null;
  const ciel = nightWanted ? nuages.cielDeNuit(f, r.lieu, now, { jour: nightDay }) : null;

  const dits = uvDits(jours, pas);
  const uvShown = dits.cams ? u : null;
  const ensShown = jours.some((j) => j.confiance) ? ens : null;
  avertissements.push(...uvWarnings(uvShown, dits), ...ensWarnings(ensShown));
  // The measured UV index's error and citation are said once, in its own block (`incertitude`, `citation`) and in
  // `sources`: their copy here as a warning (535 bytes) put the answer past the daily check's cap (13,7 Ko on 24/11).
  return text({
    nature: "prevision",
    lieu: placeBlock(lieu, r),
    periode: period.libelle,
    // The cloud sea after the days, labelled: a forecast of the model's cell. The UV index measured last, a MEASUREMENT.
    resume: `${first}${resume}${mer ? ` Mer de nuages, ${nuages.LABEL} : ${mer.resume}` : ""}${ciel ? ` Ciel de nuit, ${nuages.LABEL} : ${ciel.resume}` : ""}${uvMesure_ ? ` ${uvMesure_.resume}` : ""}`,
    jours,
    ...(uvMesure_ ? { indice_uv_mesure: uvMesure_ } : {}),
    maximales_arome: maximalesArome(f, dates),
    pas_de_3h: pas,
    ...(mer ? { mer_de_nuages: mer } : {}),
    ...(ciel ? { ciel_de_nuit: ciel } : {}),
    modele: modelBlock(c),
    avertissements,
    couverture: coverage(),
    sources: [...sourcesOf(f, uvShown, ensShown, dits), ...(uvMesure_ ? credits([uvMesure.SOURCE, uvMesure.SOURCE_OZONE]) : [])],
  });
}

/**
 * The tool prevision_meteo (server.ts): previsionMeteo, its measured UV block without what the answer already says once,
 * as meteo_actuelle's: its summary is in `resume`, CAMS's forecast for the place in `resume` and `pas_de_3h`, ENERGY-Lab's
 * citation and its link in `sources`. The place's copy (web/data.ts) calls previsionMeteo and keeps the whole block, which
 * the page and resume_du_jour read (23/12/2026: the answer for Saint-Denis at 14,3 KB for the daily check's 14 KB, the
 * block 1,5 KB of it). Its rows are said in tables, the page unchanged.
 */
export async function previsionMeteoOutil(cache: Cache, lieu: string | undefined, quand: string | undefined, now = new Date(), aromeWaitMs = Infinity) {
  const r = await previsionMeteo(cache, lieu, quand, now, aromeWaitMs);
  if ("isError" in r && r.isError) return r as { content: { type: "text"; text: string }[]; isError?: boolean };
  const payload = JSON.parse(r.content[0].text) as { indice_uv_mesure?: Record<string, unknown> };
  let out: Record<string, unknown> = payload;
  if (payload.indice_uv_mesure) {
    const { resume: _r, prevision_lieu: _p, citation: _c, lien: _l, ...block } = payload.indice_uv_mesure;
    out = { ...payload, indice_uv_mesure: block };
  }
  // Said once where it repeats (format.ts enTableaux): the days, the 3-hour steps, the places of the island as tables.
  return { content: [{ type: "text" as const, text: JSON.stringify(enTableaux(out, GARDES_OUTIL)) }] };
}
/** Left whole: the credits, each beside its source. */
const GARDES_OUTIL = new Set(["sources"]);
