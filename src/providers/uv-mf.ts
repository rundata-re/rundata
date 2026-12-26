/**
 * The UV index forecast by Météo-France (PHEALTH chain, grid INDIEN at 0.025°, about 2.5 km), from its open data on
 * data.gouv.fr: one GRIB2 file per run, 3.2 Mo, on Météo-France's public storage (no key, no robots.txt there). It holds
 * four fields: the UV index (clouds included) and the clear-sky one, each the HIGHEST over 24 hours of UTC time, for the
 * run's day and the next. A UTC day is 04:00 to 04:00 in La Réunion: it holds the island's whole sunny day, so it is
 * said as the day's highest, « aujourd'hui », « demain », without an hour.
 *
 * Runs at 0, 6, 12 and 18 h UTC, each out about 8 h 20 later (24/12/2026: 14:24, 20:18 and 02:24 UTC for 6, 12 and 18 h).
 * Only the run of 0 h UTC is read. Every run's two periods are the UTC days of its own date and the next (the run of
 * 25/12/2026 at 18 h UTC: 25/12 and 26/12), so the run of 0 h UTC is the first to give a day as tomorrow: until it is
 * read, about 12:30 in La Réunion, tomorrow's index is CAMS's, and the tools say so. It is read once a day, by the
 * scheduled event (collecteurs.ts), from 08:20 UTC until it is out; questions read only the copy it keeps in KV, never
 * the file.
 *
 * Of each run, only tomorrow's field is unpacked: it is tomorrow's index until the next run, and today's after it. Today's
 * field of a run comes out at 12:20 in La Réunion, when the day's highest is about past; it is unpacked only when the copy
 * has no index for today (the first run read, or after days without one). Unpacking a field is most of the work
 * (src/aec.ts: about 790,000 samples, up to the island's last row).
 *
 * When the copy has no index for a day (not read yet, Météo-France's file late or unreadable), the tools and the pages
 * give CAMS's (providers/uv.ts), and say whose it is (`source_uv`).
 */
import { gribWindow, readGrib2, type GribMessage } from "../grib2.js";
import { getBytes } from "../http.js";
import type { Cache, Cached } from "../cache.js";
import { contexte } from "../contexte.js";
import { UpstreamError, type SourceInfo } from "../types.js";

export const SOURCE: SourceInfo = {
  id: "meteofrance_uv",
  nom: "Indice UV prévu par Météo-France (chaîne PHEALTH, grille de 0,025° sur l'océan Indien)",
  organisme: "Météo-France",
  licence: "Licence Ouverte Etalab 2.0",
  attribution: "Météo-France",
  url: "https://www.data.gouv.fr/datasets/produits-dindices-biometeorologiques-uv",
};

/** Whose forecast the index is, next to each index the tools give (`source_uv`), as providers/uv.ts says CAMS's. */
export const SOURCE_COURTE = "Météo-France";
export const MODEL = { nom: "PHEALTH de Météo-France", maille_km: 2.5 };

const BASE = "https://meteofrance-pnt.s3.rbx.io.cloud.ovh.net/pnt";
/** The file of the run of 0 h UTC of a day (« 2026-12-25 »). */
export const fileOf = (day: string) => {
  const run = `${day}T00:00:00Z`;
  return `${BASE}/${run}/phealth/INDIEN0025/UVQ/phealth__INDIEN0025__UVQ__001H048H__${run}.grib2`;
};

export const KV_KEY = "uv-mf:copie";
// Kept 4 days: a copy older says nothing of today or tomorrow, and CAMS answers.
export const KV_TTL_SECONDS = 4 * 86_400;

/**
 * From 08:20 UTC (12:20 in La Réunion), every 30 minutes until the run of the day is read. Once this isolate has read it
 * or found it in the copy, not due again that day: the copy is not read from KV each time.
 */
export const FIRST_HOUR = 8;
export const REFRESH_OFFSET = 20;
let readHere: string | undefined;
export const refreshDue = (now: Date) =>
  readHere !== runOf(now) && now.getUTCHours() >= FIRST_HOUR && now.getUTCMinutes() % 30 >= REFRESH_OFFSET && now.getUTCMinutes() % 30 < REFRESH_OFFSET + 5;
/** The run of 0 h UTC of `now`'s UTC day. */
const runOf = (now: Date) => `${now.toISOString().slice(0, 10)}T00:00:00Z`;
/** For the tests: forgets the run read by this isolate. */
export const oublier = () => void (readHere = undefined);

// The island and a cell or two around it: 27 rows (20.80° to 21.45° S), 31 columns (55.15° to 55.90° E).
const NORTH = -20.8;
const SOUTH = -21.45;
const WEST = 55.15;
const EAST = 55.9;

/** What the collector keeps: the island's window of the grid, and each day's index at each of its points, × 10. */
export interface Copie {
  /** The run read last (« 2026-12-25T00:00:00Z ») and when (ISO). */
  calcul: string;
  lu: string;
  /** The window: its first point (north-west) and its size, in cells of `pas` degrees. */
  lat1: number;
  lon1: number;
  pas: number;
  ni: number;
  nj: number;
  /** By local date (« 2026-12-26 »): the day's highest index at each point, row by row from the north, × 10, rounded. */
  jours: Record<string, number[]>;
}

/** The UTC day a field's 24 hours cover, which is the local date of its sunny hours (« 2026-12-26 »). */
const dayOf = (m: GribMessage) => new Date(Date.parse(m.validEnd) - 86_400_000).toISOString().slice(0, 10);

/** The island's window of a field, × 10 and rounded, and where it starts. */
function window(m: GribMessage) {
  const { lat1, lon1, di, dj } = m.grid;
  const j0 = Math.round((lat1 - NORTH) / dj);
  const j1 = Math.round((lat1 - SOUTH) / dj);
  const i0 = Math.round((WEST - lon1) / di);
  const i1 = Math.round((EAST - lon1) / di);
  const rows = gribWindow(m, j0, j1, i0, i1);
  const values = rows.flat().map((v) => Math.round(v * 10));
  if (values.some((v) => !Number.isFinite(v) || v < 0 || v > 300)) throw new UpstreamError(SOURCE.id, "indice hors d'échelle");
  return { lat1: Math.round((lat1 - j0 * dj) * 1e6) / 1e6, lon1: Math.round((lon1 + i0 * di) * 1e6) / 1e6, pas: di, ni: i1 - i0 + 1, nj: j1 - j0 + 1, values };
}

/**
 * The scheduled event's read: the run of 0 h UTC of the day, unless the copy holds it already. Not out yet (404 or 403
 * of the storage): nothing written, the copy before stays. A file it cannot read throws: the copy before stays, and
 * CAMS answers for the days it lacks.
 */
export async function collect(before: Copie | null, write: (copie: Copie) => Promise<void>, now = new Date()): Promise<string> {
  const d = now.toISOString().slice(0, 10);
  const run = runOf(now);
  if (before?.calcul === run) {
    readHere = run;
    return `calcul du ${d} à 0 h UTC déjà lu`;
  }
  let file: ArrayBuffer;
  try {
    file = await getBytes(SOURCE.id, fileOf(d), 30_000);
  } catch (err) {
    if (err instanceof UpstreamError && (err.status === 404 || err.status === 403)) return `calcul du ${d} à 0 h UTC pas encore publié`;
    throw err;
  }
  const uv = readGrib2(file).filter((m) => m.discipline === 0 && m.category === 4 && m.parameter === 51 && m.reference === run && m.statistic === 2 && m.periodHours === 24);
  const today = localDate(now);
  const tomorrow = uv.find((m) => dayOf(m) > today);
  if (!tomorrow) throw new UpstreamError(SOURCE.id, `calcul du ${d} sans l'indice UV de demain`);
  const w = window(tomorrow);
  // The days kept: today's from the copy before (tomorrow's of the run before), unless that copy has another window.
  const same = before && before.lat1 === w.lat1 && before.lon1 === w.lon1 && before.ni === w.ni && before.nj === w.nj && before.pas === w.pas;
  const jours: Record<string, number[]> = {};
  for (const [k, v] of Object.entries(same ? before.jours : {})) if (k >= today && k < dayOf(tomorrow)) jours[k] = v;
  if (!jours[today]) {
    const m = uv.find((x) => dayOf(x) === today);
    if (m) jours[today] = window(m).values;
  }
  jours[dayOf(tomorrow)] = w.values;
  await write({ calcul: run, lu: now.toISOString(), lat1: w.lat1, lon1: w.lon1, pas: w.pas, ni: w.ni, nj: w.nj, jours });
  readHere = run;
  const max = (v: number[]) => Math.max(...v) / 10;
  return `calcul du ${d} à 0 h UTC lu : ${Object.entries(jours).map(([k, v]) => `${k} jusqu'à ${max(v)}`).join(", ")}`;
}

const localDate = (t: Date) => new Date(t.getTime() + 4 * 3_600_000).toISOString().slice(0, 10);

const FRESH_SECONDS = 30 * 60;

/** The stored copy; null outside the Worker (a local server, the tests), or when nothing is stored yet or it cannot be read. */
export async function copie(cache: Cache): Promise<Cached<Copie> | null> {
  const { worker, kv } = contexte();
  if (!worker) return null;
  try {
    const c = await cache.getCopy(KV_KEY, FRESH_SECONDS, async () => {
      const v = kv ? await kv.json<Copie>(KV_KEY) : null;
      if (!v) throw new Error("indice UV de Météo-France absent du stockage");
      return v;
    }, (v) => v.lu, SOURCE.id);
    return { ...c, fetchedAt: new Date(c.value.lu) };
  } catch {
    return null;
  }
}

/** The day's highest index at the point of the grid nearest a place, rounded as CAMS's (providers/uv.ts); none outside the window or without that day. */
export function maxAt(c: Copie | null | undefined, lon: number, lat: number, date: string): number | undefined {
  const v = c?.jours[date];
  if (!v) return undefined;
  const j = Math.round((c.lat1 - lat) / c.pas);
  const i = Math.round((lon - c.lon1) / c.pas);
  if (j < 0 || j >= c.nj || i < 0 || i >= c.ni) return undefined;
  const x = v[j * c.ni + i];
  return x == null ? undefined : Math.round(x / 10);
}
