/**
 * METAR of the two airports, from NOAA aviationweather.gov. No key, every 30 minutes, ~20 min latency.
 * Temperature and dew point are whole degrees, so the humidity computed from them is ±5 %.
 */
import { isScheduled } from "../budget.js";
import type { Cache } from "../cache.js";
import { getJson, patiently } from "../http.js";
import type { Observation, Reading, SourceInfo, Station } from "../types.js";

export const SOURCE: SourceInfo = {
  id: "metar",
  nom: "Observations aéroport (METAR)",
  organisme: "Météo-France, diffusé par NOAA aviationweather.gov",
  licence: "Données OMM diffusées librement (NOAA, domaine public)",
  attribution: "Météo-France / NOAA aviationweather.gov",
  url: "https://aviationweather.gov/data/api/",
};

const URL = "https://aviationweather.gov/api/data/metar?ids=FMEE,FMEP&format=json&hours=3";
/**
 * Shared through KV (web/partagees.ts), brought up to date by the scheduled event every SHARED_EVERY minutes with its
 * patience: a visit or a question reads the source itself only when that copy is older than this. Visits read it with
 * 15 s, and from 06/11 to 13/11/2026 it gave up on aviationweather.gov 6 to 14 times a day, mostly between 16:00 and
 * 23:00 in La Réunion, the source up to date (Worker's logs).
 */
const FRESH_SECONDS = 15 * 60;
/** The scheduled event's refresh of the shared copy, minutes: the airports send a METAR every half hour or hour. */
export const SHARED_EVERY = 10;
export const KEY = "metar";

/**
 * The scheduled event's patience with aviationweather.gov, which nobody waits for: past the 21,7 s of its slowest answer
 * in 171 reads of 09/11/2026 (one every 5 minutes, 09:17 to 23:27; median 1,68 s, 8 over 15 s, each held before its
 * first byte, none lost). A visit or a question keeps the usual 15 s, and the copy of less than 5 minutes.
 */
export const PATIENCE_MS = 25_000;

// Positions and altitudes from the Météo-France station list (the METAR feed rounds them).
const STATIONS: Record<string, Station> = {
  FMEE: {
    source: "metar", id: "FMEE", nom: "Saint-Denis Gillot (aéroport Roland-Garros)", lon: 55.528667, lat: -20.892167,
    altitude_m: 8, variables: ["temperature", "humidite", "vent", "pression", "temps_present", "ciel"],
  },
  FMEP: {
    source: "metar", id: "FMEP", nom: "Saint-Pierre Pierrefonds (aéroport)", lon: 55.4255, lat: -21.32,
    altitude_m: 21, variables: ["temperature", "humidite", "vent", "pression", "temps_present", "ciel"],
  },
};

export interface MetarJson {
  icaoId: string;
  obsTime: number;
  temp?: number | null;
  dewp?: number | null;
  wdir?: number | string | null;
  wspd?: number | null;
  wgst?: number | null;
  altim?: number | null;
  wxString?: string | null;
  cover?: string | null;
  clouds?: { cover: string; base: number | null }[];
  rawOb: string;
}

/** Relative humidity from temperature and dew point (Magnus formula). */
export function humidity(t: number, td: number): number {
  const f = (x: number) => Math.exp((17.625 * x) / (243.04 + x));
  return Math.round((100 * f(td)) / f(t));
}

const KT_TO_KMH = 1.852;

const COVER: Record<string, string> = {
  CAVOK: "dégagé", SKC: "dégagé", CLR: "dégagé", NSC: "pas de nuage significatif", NCD: "dégagé",
  FEW: "quelques nuages", SCT: "nuages épars", BKN: "très nuageux", OVC: "couvert", OVX: "ciel invisible",
};

const COVER_ORDER = ["CAVOK", "SKC", "CLR", "NCD", "NSC", "FEW", "SCT", "BKN", "OVC", "OVX"];

const WX: Record<string, string> = {
  RA: "pluie", DZ: "bruine", SHRA: "averses", SH: "averses", TS: "orage", TSRA: "orage avec pluie",
  BR: "brume", FG: "brouillard", HZ: "brume sèche", FU: "fumée", VA: "cendres volcaniques", SQ: "grains",
  GR: "grêle", GS: "grésil", DU: "poussière", SA: "sable", PRFG: "brouillard partiel", BCFG: "bancs de brouillard",
  MIFG: "brouillard mince", VCSH: "averses à proximité", VCTS: "orage à proximité", VCFG: "brouillard à proximité",
};

/** The gender and number of each phenomenon's noun, for its intensity: « averses faibles », « pluie forte », « orage fort ». */
const ACCORD: Record<string, "f" | "fp" | "mp"> = {
  pluie: "f", bruine: "f", averses: "fp", brume: "f", fumée: "f", cendres: "fp", grains: "mp", grêle: "f", poussière: "f",
  neige: "f",
};

/** The precipitations a METAR may join in one group, the dominant first: « RADZ » → « pluie et bruine ». */
const PRECIP: Record<string, string> = { RA: "pluie", DZ: "bruine", GR: "grêle", GS: "grésil", SN: "neige" };

/** « RADZ », « DZRA », « RAGR »: each two letters a precipitation, joined by « et »; anything else undefined. */
function mixed(code: string): string | undefined {
  const parts = code.match(/.{2}/g);
  if (!parts || parts.length < 2 || code.length % 2 || !parts.every((c) => PRECIP[c])) return undefined;
  const names = parts.map((c) => PRECIP[c]);
  return `${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}`;
}

/** A group's code in words: a known code, precipitations joined, or after « SH » or « TS ». */
function phenomenon(code: string): string | undefined {
  const known = WX[code] ?? mixed(code);
  if (known) return known;
  const rest = code.slice(2), words = WX[rest] ?? mixed(rest);
  if (!words) return undefined;
  return code.startsWith("SH") ? `averses (${words})` : code.startsWith("TS") ? `orage avec ${words}` : undefined;
}

/**
 * « faible » or « fort » agreed with the noun it follows: the last noun of « orage avec pluie », else the first word;
 * nouns joined by « et » in the plural, feminine only when all are (« pluie et bruine faibles »).
 */
function intense(text: string, plus: boolean): string {
  const [head, tail] = text.includes(" (") ? [text.slice(0, text.indexOf(" (")), text.slice(text.indexOf(" ("))] : [text, ""];
  const words = head.split(" ");
  const after = words.includes("avec") ? words.slice(words.indexOf("avec") + 1) : words;
  const nouns = after.includes("et") ? after.filter((w) => w !== "et").map((w) => w.replace(/,$/, "")) : [words.includes("avec") ? words[words.length - 1] : words[0]];
  const g = nouns.length > 1 ? (nouns.every((n) => ACCORD[n]?.startsWith("f")) ? "fp" : "mp") : ACCORD[nouns[0]] ?? "m";
  const adj = plus ? { m: "fort", f: "forte", mp: "forts", fp: "fortes" }[g] : g.endsWith("p") ? "faibles" : "faible";
  return `${head} ${adj}${tail}`;
}

/** "-SHRA BR" → "averses faibles, brume". Unknown groups are passed through. */
export function presentWeather(wx: string): string {
  return wx
    .trim()
    .split(/\s+/)
    .map((g) => {
      const code = g.replace(/^[-+]/, "");
      const text = phenomenon(code) ?? code;
      return g.startsWith("-") || g.startsWith("+") ? intense(text, g.startsWith("+")) : text;
    })
    .join(", ");
}

export function parseMetar(rows: MetarJson[]): Observation[] {
  const latest = new Map<string, MetarJson>();
  for (const r of rows) {
    if (!STATIONS[r.icaoId]) continue;
    const cur = latest.get(r.icaoId);
    if (!cur || r.obsTime > cur.obsTime) latest.set(r.icaoId, r);
  }
  return [...latest.values()].map((m) => {
    const readings: Reading[] = [];
    if (m.temp != null) readings.push({ variable: "temperature", valeur: m.temp, unite: "°C", nature: "mesure" });
    if (m.temp != null && m.dewp != null) {
      readings.push({ variable: "humidite", valeur: humidity(m.temp, m.dewp), unite: "%", nature: "derive" });
      readings.push({ variable: "point_de_rosee", valeur: m.dewp, unite: "°C", nature: "mesure" });
    }
    if (m.wspd != null) {
      readings.push({ variable: "vent_moyen", valeur: Math.round(m.wspd * KT_TO_KMH), unite: "km/h", nature: "mesure" });
      if (typeof m.wdir === "number") {
        readings.push({ variable: "vent_direction", valeur: m.wdir, unite: "° (d'où vient le vent)", nature: "mesure" });
      } else if (m.wdir === "VRB") {
        readings.push({ variable: "vent_direction", valeur: "variable", nature: "mesure" });
      }
    }
    if (m.wgst != null) {
      readings.push({ variable: "rafales", valeur: Math.round(m.wgst * KT_TO_KMH), unite: "km/h", nature: "mesure" });
    }
    if (m.altim != null) readings.push({ variable: "pression_mer", valeur: m.altim, unite: "hPa", nature: "mesure" });
    if (m.wxString) readings.push({ variable: "temps_present", valeur: presentWeather(m.wxString), nature: "mesure" });
    // The most covering layer says how the sky looks: "SCT030 OVC048" is overcast, "BKN030 FEW250" is not.
    const cover = m.clouds?.length
      ? m.clouds.map((c) => c.cover).sort((a, b) => COVER_ORDER.indexOf(b) - COVER_ORDER.indexOf(a))[0]
      : m.cover;
    if (cover && COVER[cover]) readings.push({ variable: "ciel", valeur: COVER[cover], nature: "mesure" });
    return { station: STATIONS[m.icaoId], time: new Date(m.obsTime * 1000), readings, brut: m.rawOb };
  });
}

export function stations(): Station[] {
  return Object.values(STATIONS);
}

const read = () => getJson<MetarJson[]>(SOURCE.id, URL);

/**
 * The upstream JSON as received, so that any store (memory, KV) can hold it: patiently in the scheduled event, which
 * logs how long aviationweather.gov took to answer from Cloudflare (« METAR lu en 1 680 ms »), the measure the probes
 * from La Réunion could not give. A failure is logged by the cache (« source metar sans réponse »).
 */
export async function lire(): Promise<MetarJson[]> {
  if (!isScheduled()) return read();
  const t0 = Date.now();
  const rows = await patiently(PATIENCE_MS, read);
  console.log(`METAR lu en ${Date.now() - t0} ms`);
  return rows;
}

export async function observations(cache: Cache) {
  const raw = await cache.get(KEY, FRESH_SECONDS, lire);
  return { ...raw, value: parseMetar(raw.value) };
}
