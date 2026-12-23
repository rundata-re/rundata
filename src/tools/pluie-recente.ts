/**
 * « Il a plu quand ? » for a place: the rain of the last hours at the nearest rain gauge, hour by hour, the time of
 * the last rain and the total since midnight, from the Météo-France stations (meteofrance.ts, hourly package and
 * 6-minute slots). Réunion time is UTC+4 all year.
 */
import { a, fr, paire, tranche } from "./format.js";
import type { RecentRain } from "../providers/meteofrance.js";
import type { Fit } from "./representativeness.js";

const HOUR_MS = 3_600_000;
const SLOT_MS = 6 * 60_000;
const LOCAL_MS = 4 * HOUR_MS;
// Hours listed: twelve, or all the hours kept when the last rain is older.
const LISTED = 12;
// Past this, the newest hour is not late: its copy is stuck (meteofrance.ts serves its last copy when it cannot read it).
const STUCK_MS = 90 * 60_000;

/**
 * Every hour, how it is written: from the first time to the second, Réunion time, its rain in mm (`unite`), the unit
 * said once for the hours (23/12/2026: « 0 mm » on each was the most repeated text of meteo_actuelle).
 */
export const CONVENTION =
  "« \"14:00–15:00\": 1.4 » : 1,4 mm de pluie tombée entre 14:00 et 15:00, heure de La Réunion\u00a0; null : heure non mesurée.";

export const day = (ms: number) => Math.floor((ms + LOCAL_MS) / (24 * HOUR_MS));
/**
 * Minutes since midnight, Réunion time. Every time is written with its minutes (« 19:12 », « 18:00–19:00 »): the
 * cumul runs to the last measure, « de 00:00 à 10:30 », and the kit writes all the hours of one place one way.
 */
export const mins = (ms: number) => {
  const d = new Date(ms + LOCAL_MS);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
const hm = (ms: number) => paire(mins(ms), mins(ms), true)[0];
const span = (from: number, to: number) => tranche(mins(from), mins(to), true);
const between = (from: number, to: number) => paire(mins(from), mins(to), true);
/** « aujourd'hui », « hier », or the date, for the day `ms` falls in. */
const dayWord = (ms: number, now: number) =>
  day(ms) === day(now) ? "aujourd'hui" : day(ms) === day(now) - 1 ? "hier" : new Date(ms + LOCAL_MS).toISOString().slice(8, 10) + "/" + new Date(ms + LOCAL_MS).toISOString().slice(5, 7);
const mm1 = (x: number) => Math.round(x * 10) / 10;
const mm = (x: number) => `${fr(mm1(x))} mm`;

/**
 * When the hours listed, the newest ending at `end`, reach into yesterday without covering all of it: where they start
 * and end in it, read from those hours (the last ending at midnight, « 24:00 »), and that its whole day is in
 * historique_meteo. Undefined when none is of yesterday, or when yesterday is whole.
 */
export function hierPartiel(end: number, listed: number, now: number): string | undefined {
  const ends = Array.from({ length: listed }, (_, k) => end - k * HOUR_MS).filter((e) => day(e - HOUR_MS) === day(now) - 1);
  if (!ends.length) return undefined;
  const last = Math.max(...ends);
  const from = mins(Math.min(...ends) - HOUR_MS);
  const to = day(last) > day(last - HOUR_MS) ? 24 * 60 : mins(last);
  if (from === 0 && to === 24 * 60) return undefined;
  const [x, y] = paire(from, to, true);
  return `Les heures d'hier ci-dessus ne vont que de ${x} à ${y} : pour la pluie de toute la journée d'hier, historique_meteo.`;
}

export interface StationRain {
  id: string;
  nom: string;
  fit: Fit;
}

/**
 * The rain since midnight (Réunion time) at a station of the hourly package: the full hours that began today, then the
 * hour under way from its 6-minute slots. `missing` when an hour or a slot was not read: the total is then a floor.
 * Undefined when the station has no hourly rain.
 */
export function sinceMidnight(rain: RecentRain, id: string, now: Date): { total: number; missing: boolean; upTo: number; cumul: string } | undefined {
  const hours = rain.hourly.rr[id];
  if (!hours) return undefined;
  const t = now.getTime();
  const end = Date.parse(rain.hourly.end);
  const slots = rain.slots(id);
  const newest = slots[0] ? Date.parse(slots[0].time) : undefined;
  const first = slots.length ? Date.parse(slots.at(-1)!.time) - SLOT_MS : end;
  const stuck = newest != null && newest - end > STUCK_MS && first > end;
  const from = stuck ? first : end;
  const expected = newest ? Math.round((newest - from) / SLOT_MS) : 0;
  const read = slots.filter((s) => s.rr != null);
  const partial = read.reduce((sum, s) => sum + s.rr!, 0);
  const midnight = day(t) * 24 * HOUR_MS - LOCAL_MS;
  const today = hours.filter((_, k) => end - (k + 1) * HOUR_MS >= midnight);
  const missing = stuck || today.some((v) => v == null) || read.length !== expected || end - today.length * HOUR_MS > midnight;
  const total = Math.round((today.reduce<number>((sum, v) => sum + (v ?? 0), 0) + partial) * 10) / 10;
  const upTo = newest ?? end;
  const [c0, c1] = paire(0, mins(upTo), true);
  return { total, missing, upTo, cumul: `${missing ? "au moins " : ""}${mm(total)} de ${c0} à ${c1}` };
}

/**
 * The block for `station`, or undefined when it has no hourly rain. `drizzle` says the sky is loaded while the gauge
 * and the radar measure nothing: the gauge counts by steps of 0.2 mm, so a light drizzle may not show.
 */
export function recentRainBlock(rain: RecentRain, station: StationRain, lieu: string, now: Date, drizzle: boolean) {
  const hours = rain.hourly.rr[station.id];
  if (!hours) return undefined;
  const t = now.getTime();
  const end = Date.parse(rain.hourly.end);
  const slots = rain.slots(station.id);

  // The hour under way, from the 6-minute slots after the newest full hour.
  const newest = slots[0] ? Date.parse(slots[0].time) : undefined;
  // The hours stuck on an old copy: the slots kept (an hour) start well after its end, the time between was not read.
  const first = slots.length ? Date.parse(slots.at(-1)!.time) - SLOT_MS : end;
  const stuck = newest != null && newest - end > STUCK_MS && first > end;
  const from = stuck ? first : end;
  const expected = newest ? Math.round((newest - from) / SLOT_MS) : 0;
  const read = slots.filter((s) => s.rr != null);
  const partial = read.reduce((sum, s) => sum + s.rr!, 0);
  const partialWhole = read.length === expected;

  // The last rain: in the hour under way to the 6 minutes, else to the hour.
  let derniere: string | undefined;
  const wetSlot = slots.find((s) => s.rr != null && s.rr > 0);
  if (wetSlot) {
    const e = Date.parse(wetSlot.time);
    const [x, y] = between(e - SLOT_MS, e);
    derniere = `${dayWord(e - SLOT_MS, t)} entre ${x} et ${y}`;
  } else {
    const k = hours.findIndex((v) => v != null && v > 0);
    if (k >= 0) {
      const e = end - k * HOUR_MS;
      // Before hours not read: it may have rained since.
      const [g0, g1] = between(end, from);
      const gap = stuck ? ` (de ${g0} à ${g1}, non lue : il a pu pleuvoir pendant ce temps)` : "";
      const [x, y] = between(e - HOUR_MS, e);
      derniere = `${dayWord(e - HOUR_MS, t)} entre ${x} et ${y}${gap}`;
    }
  }
  const allRead = !stuck && hours.every((v) => v != null);
  const since = end - hours.length * HOUR_MS;
  // The hours not read said, or an assistant would read a dry evening into it.
  const [u0, u1] = between(end, from);
  const unread = stuck ? ` (de ${u0} à ${u1}, non lue)` : "";
  derniere ??= allRead ? `pas de pluie mesurée depuis ${dayWord(since, t)} ${hm(since)}` : `pas de pluie mesurée dans les heures disponibles${unread}`;

  const { cumul } = sinceMidnight(rain, station.id, now)!;

  const k0 = hours.findIndex((v) => v != null && v > 0);
  const listed = k0 >= LISTED ? hours.length : LISTED;
  // Dry hours in a row in one line (« hier 19:00–07:00 : 0 mm »), each hour of rain or not measured on its own: a dry
  // night was 13 lines of « 0 mm », the most of meteo_actuelle's size.
  const lines: [string, number | string | null][] = [];
  const shown = hours.slice(0, listed);
  for (let k = 0; k < shown.length; ) {
    let j = k;
    if (shown[k] === 0) while (shown[j + 1] === 0) j++;
    const e = end - k * HOUR_MS;
    const b = end - (j + 1) * HOUR_MS;
    const prefix = day(b) < day(t) ? `${dayWord(b, t)} ` : "";
    lines.push([`${prefix}${span(b, e)}`, shown[k] == null ? null : mm1(shown[k]!)]);
    k = j + 1;
  }
  // Yesterday's hours listed cover part of it only: their sum is not yesterday's rain (« il a plu combien hier ? »).
  const hier = hierPartiel(end, listed, t);
  if (stuck) lines.unshift([`${day(end) < day(t) ? `${dayWord(end, t)} ` : ""}${span(end, from)}`, "non lue (la lecture de rundata.re n'a pas abouti)"]);
  // The hour under way (or, stuck, the last 6-minute measures read) named beside the hours, its sum a floor when a slot is missing.
  const enCours = newest ? span(from, newest) : undefined;
  if (enCours) lines.unshift([enCours, partialWhole ? mm1(partial) : `au moins ${fr(mm1(partial))}`]);

  const avertissements = [...station.fit.avertissements];
  if (station.fit.pertinence !== "bonne") {
    avertissements.push(`Pluie mesurée ${a(station.nom)}, pas ${a(lieu)} : elle peut y être très différente. Ne pas dire qu'il a plu ou non ${a(lieu)} sans le préciser.`);
  }
  const bruine = drizzle
    ? "Le pluviomètre et le radar ne mesurent pas de pluie, mais le ciel est chargé : une bruine ou une pluie très faible peut leur échapper (un pluviomètre compte la pluie par 0,2 mm)."
    : undefined;
  return {
    station: station.nom,
    distance_km: station.fit.distance_km,
    ecart_altitude_m: station.fit.ecart_altitude_m,
    pertinence: station.fit.pertinence,
    nature: "mesure (pluviomètre Météo-France)",
    derniere_pluie: derniere,
    cumul_depuis_minuit: cumul,
    unite: "mm",
    par_heure: Object.fromEntries(lines),
    ...(enCours ? (stuck ? { dernieres_mesures_lues: `${enCours}, toutes les 6 minutes` } : { heure_en_cours: enCours }) : {}),
    hier_partiel: hier,
    convention: CONVENTION,
    bruine,
    avertissements,
    resume: `Pluie ${a(station.nom)} (pluviomètre, ${fr(station.fit.distance_km)} km) : ${derniere.startsWith("pas de") ? derniere : `dernière pluie ${derniere}`}\u00a0; ${cumul} (depuis minuit).${bruine ? ` ${bruine}` : ""}`,
  };
}
