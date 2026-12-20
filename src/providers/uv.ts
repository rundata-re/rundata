/**
 * The UV index forecast by the Copernicus Atmosphere Monitoring Service (CAMS global, 0.4°, 5 days), served by
 * Open-Meteo's air-quality API. No key; free API for non-commercial use. There is no open UV measurement on the
 * island: this is a FORECAST, clouds included.
 *
 * Why not the ECMWF IFS of the weather forecast (openmeteo.ts): Open-Meteo has no UV for it. GFS has one, but gave
 * 6.8 at Saint-Leu on 23/10/2026 at noon where CAMS gave 9.5, under a clear-sky value of 13 that fits the season.
 * The island holds in six cells of the CAMS grid: one request, kept an hour, answers for every place.
 */
import type { Cache, Cached } from "../cache.js";
import { distanceKm } from "../geo.js";
import { getJson } from "../http.js";
import type { SourceInfo } from "../types.js";

export const SOURCE: SourceInfo = {
  id: "cams_uv",
  nom: "Indice UV du modèle du service Copernicus de surveillance de l'atmosphère (CAMS), via Open-Meteo",
  organisme: "Copernicus Atmosphere Monitoring Service (CAMS, ECMWF pour l'Union européenne), diffusé par Open-Meteo",
  licence: "Licence Copernicus (libre, citer CAMS) et CC BY 4.0 (Open-Meteo)\u00a0; API Open-Meteo gratuite réservée aux usages non commerciaux",
  attribution: "Generated using Copernicus Atmosphere Monitoring Service information\u00a0; data by Open-Meteo.com <https://open-meteo.com/>",
  url: "https://open-meteo.com/en/docs/air-quality-api",
};

export const MODEL = { nom: "CAMS global", maille_km: 45 };
/**
 * Whose forecast the UV index is, said next to each index the tools give (`source_uv`): next to a step's `modele`
 * (AROME, Météo-France), an assistant read the index as Météo-France's (07/12/2026).
 */
export const SOURCE_COURTE = "Copernicus CAMS";

const API = "https://air-quality-api.open-meteo.com/v1/air-quality";
const FRESH_SECONDS = 60 * 60; // the model runs twice a day
// The cells of the 0.4° grid that hold the island.
const CELLS = [-20.9, -21.3].flatMap((lat) => [55.1, 55.5, 55.9].map((lon) => ({ lat, lon })));

interface AirJson {
  latitude: number;
  longitude: number;
  hourly: { time: string[]; uv_index: (number | null)[] };
}

/**
 * One cell: the highest index of each day, by local date ("2026-10-24"); a day whose hours stop before the sun is high
 * is left out. And the index of each hour, by local date and hour ("2026-10-24T13"), rounded like the day's: the 3-hour
 * steps of prevision_meteo and the hour under way of meteo_actuelle (avis n° 32, 07/12/2026). A copy kept from before
 * has no hours.
 */
export interface UvCell {
  lat: number;
  lon: number;
  max: Record<string, number>;
  heures?: Record<string, number>;
}

/** The key of an hour in `heures`: « 2026-10-24T13 ». */
export const hourKey = (date: string, hour: number) => `${date}T${String(hour).padStart(2, "0")}`;

/** The highest index of these hours over a cell, when the cell has them all. */
export function hoursMax(cell: UvCell | undefined, keys: string[]): number | undefined {
  const v = keys.map((k) => cell?.heures?.[k]);
  return keys.length && v.every((x) => typeof x === "number") ? Math.max(...(v as number[])) : undefined;
}

function url(): string {
  const q = new URLSearchParams({
    latitude: CELLS.map((c) => c.lat).join(","),
    longitude: CELLS.map((c) => c.lon).join(","),
    hourly: "uv_index",
    timezone: "Indian/Reunion",
    forecast_days: "5",
  });
  return `${API}?${q}`;
}

/**
 * The hours a day's highest index falls in, local time: the sun is highest near noon on the island, so the index peaks
 * between 10 h and 14 h. CAMS's last day may hold only its first hours (00 h-04 h on 10/11/2026): its highest index, 0,
 * read « UV 0 (faible) ». A day is kept only when it has every one of these hours.
 */
const SUN_HOURS = ["10", "11", "12", "13", "14"];

export function parse(raw: AirJson | AirJson[]): UvCell[] {
  return (Array.isArray(raw) ? raw : [raw]).map((j) => {
    const max: Record<string, number> = {};
    const heures: Record<string, number> = {};
    const sun: Record<string, Set<string>> = {};
    j.hourly.time.forEach((t, i) => {
      const v = j.hourly.uv_index[i];
      if (typeof v !== "number") return;
      const day = t.slice(0, 10);
      heures[t.slice(0, 13)] = Math.round(v);
      max[day] = Math.max(max[day] ?? 0, v);
      if (SUN_HOURS.includes(t.slice(11, 13))) (sun[day] ??= new Set()).add(t.slice(11, 13));
    });
    for (const d of Object.keys(max)) {
      if ((sun[d]?.size ?? 0) < SUN_HOURS.length) delete max[d];
      else max[d] = Math.round(max[d]);
    }
    return { lat: j.latitude, lon: j.longitude, max, heures };
  });
}

export async function island(cache: Cache): Promise<Cached<UvCell[]>> {
  return cache.island("uv:ile", FRESH_SECONDS, async () => parse(await getJson<AirJson | AirJson[]>(SOURCE.id, url())));
}

/**
 * The days gone, CAMS's own estimate of them (avis n° 33, 07/12/2026: « l'indice UV d'hier ? »): the same air-quality
 * API with `past_days`, its hours since that many days before today. No measure: there is no open UV measurement on
 * the island; historique_meteo says it an estimate of the model, never a measurement. A day gone does not change: read
 * again every six hours, for the day that just ended.
 */
export const PAST_DAYS = 31;
const PAST_FRESH_SECONDS = 6 * 60 * 60;

function pastUrl(): string {
  const q = new URLSearchParams({
    latitude: CELLS.map((c) => c.lat).join(","),
    longitude: CELLS.map((c) => c.lon).join(","),
    hourly: "uv_index",
    timezone: "Indian/Reunion",
    past_days: String(PAST_DAYS),
    forecast_days: "1",
  });
  return `${API}?${q}`;
}

export async function islandPast(cache: Cache): Promise<Cached<UvCell[]>> {
  return cache.island("uv:passe", PAST_FRESH_SECONDS, async () => parse(await getJson<AirJson | AirJson[]>(SOURCE.id, pastUrl())));
}

/** The cell over a place. */
export function at(cells: UvCell[], lon: number, lat: number): UvCell | undefined {
  let best: UvCell | undefined;
  for (const c of cells) if (!best || distanceKm(lon, lat, c.lon, c.lat) < distanceKm(lon, lat, best.lon, best.lat)) best = c;
  return best;
}

/** CAMS's index of the hour under way over a place, and that local hour (0 to 23); none when CAMS lacks it. */
export function heureEnCours(cells: UvCell[] | undefined, lon: number, lat: number, now: Date): { v: number; heure: number } | undefined {
  const key = new Date(now.getTime() + 4 * 3_600_000).toISOString().slice(0, 13);
  const v = cells ? hoursMax(at(cells, lon, lat), [key]) : undefined;
  return v == null ? undefined : { v, heure: Number(key.slice(11)) };
}

/** The scale of the World Health Organization. */
export function level(uv: number): string {
  return uv < 3 ? "faible" : uv < 6 ? "modéré" : uv < 8 ? "élevé" : uv < 11 ? "très élevé" : "extrême";
}
