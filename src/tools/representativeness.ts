/**
 * How well a station speaks for the place asked about. La Réunion goes from sea level to 3 000 m within
 * 20 km and has a wet windward east and a dry leeward west: a seaside station must never quietly answer
 * for Cilaos. Every answer says how far, how much lower or higher, and on which side the station is.
 */
import { bearingDeg, compass, distanceKm, versant, type Versant } from "../geo.js";
import { fr } from "./format.js";
import type { Place } from "../places/resolve.js";
import type { Station } from "../types.js";

export type Pertinence = "bonne" | "moyenne" | "faible";

export interface Fit {
  distance_km: number;
  direction: string;
  ecart_altitude_m: number | null;
  versant: Versant;
  pertinence: Pertinence;
  avertissements: string[];
  /** Lower is better: km, plus 3 km per 100 m of altitude difference, plus 8 km for the other side. */
  score: number;
}

// The sides of the coast, in their order around the island: two neighbours meet on a line drawn from the centre.
const RING: Versant[] = ["nord", "est (au vent)", "sud", "ouest (sous le vent)"];

/**
 * Neighbouring sides of the coast, less than 10 km apart: one coast across the line between two sides, not two climates.
 * The beach of L'Étang-Salé (« ouest », just past 230°) and Pont-Mathurin, 5,4 km away in the same commune (« sud »).
 * The centre stays apart: a cirque is not the coast below it.
 */
function sameCoast(a: Versant, b: Versant, km: number): boolean {
  const i = RING.indexOf(a);
  const j = RING.indexOf(b);
  return km < 10 && i >= 0 && j >= 0 && (Math.abs(i - j) === 1 || Math.abs(i - j) === 3);
}

/** Whether the station is on the place's side of the island, or across the line between two sides of one coast. */
function onSide(place: Place, station: Station, d: number): boolean {
  const vPlace = versant(place.lon, place.lat);
  const vStation = versant(station.lon, station.lat);
  return vPlace === vStation || sameCoast(vPlace, vStation, d);
}

export function fit(place: Place, station: Station): Fit {
  const d = distanceKm(place.lon, place.lat, station.lon, station.lat);
  const dAlt = place.altitude_m == null ? null : station.altitude_m - place.altitude_m;
  const vPlace = versant(place.lon, place.lat);
  const vStation = versant(station.lon, station.lat);
  const sameSide = onSide(place, station, d);
  const absAlt = Math.abs(dAlt ?? 0);

  const avertissements: string[] = [];
  if (absAlt > 150) {
    const sens = dAlt! < 0 ? "plus bas" : "plus haut";
    avertissements.push(
      `La station est ${fr(absAlt)} m ${sens} que ${place.nom} : la température y est généralement différente ` +
        `(de l'ordre de 0,6 °C de moins par 100 m de montée), le vent et la pluie aussi.`,
    );
  }
  if (!sameSide) {
    avertissements.push(
      `La station est sur le versant ${vStation}, ${place.nom} sur le versant ${vPlace} : ` +
        `nuages, pluie et vent peuvent y être très différents.`,
    );
  }
  if (d > 20) avertissements.push(`La station est loin (${Math.round(d)} km).`);

  const pertinence: Pertinence =
    d <= 8 && absAlt <= 150 && sameSide ? "bonne" : d <= 20 && absAlt <= 400 ? "moyenne" : "faible";

  return {
    distance_km: Math.round(d * 10) / 10,
    direction: compass(bearingDeg(place.lon, place.lat, station.lon, station.lat)),
    ecart_altitude_m: dAlt,
    versant: vStation,
    pertinence,
    avertissements,
    score: d + (3 * absAlt) / 100 + (sameSide ? 0 : 8),
  };
}

/**
 * The rain gauges' order for a place: km, plus 1 km per 100 m of altitude difference, plus 8 km for the other side of
 * the island. Lower is better. The score's 3 km per 100 m are the temperature's: with them, the gauge of Colimaçons,
 * 1,6 km from the place and 354 m higher, came after Piton Saint-Leu, 9,1 km away (21/11/2026). Without any, Saint-Denis
 * would read Le Colorado, 668 m up the slope, before Le Chaudron by the sea.
 */
export function pluieDabord(place: Place, station: Station): number {
  const d = distanceKm(place.lon, place.lat, station.lon, station.lat);
  const dAlt = place.altitude_m == null ? 0 : Math.abs(station.altitude_m - place.altitude_m);
  return d + dAlt / 100 + (onSide(place, station, d) ? 0 : 8);
}

const RANG: Record<Pertinence, number> = { bonne: 0, moyenne: 1, faible: 2 };

/**
 * The better station first: the better relevance, then, at equal relevance, the lower score. By score alone, a
 * « moyenne » station at 10,8 km and 43 m came before a « bonne » one at 6,9 km and 181 m for Sainte-Rose.
 */
export const mieux = (a: Fit, b: Fit) => RANG[a.pertinence] - RANG[b.pertinence] || a.score - b.score;

/**
 * The station a page or a summary names first for a place, from the stations of `meteo_actuelle` (in the order of
 * mieux): of those of an official network with a temperature, the first « bonne », else the first « moyenne », else the first. One rule, so that
 * /meteo, /aujourdhui, the commune's page and `resume_du_jour` name the same station.
 */
export function enTete<S extends { mesures: Record<string, string>; pertinence?: string; amateur?: boolean }>(stations: S[] = []): S | undefined {
  // Never an amateur station's (tools/meteo.ts): its reliability is not checked.
  const warm = stations.filter((s) => s.mesures.temperature && !s.amateur);
  return warm.find((s) => s.pertinence === "bonne") ?? warm.find((s) => s.pertinence !== "faible") ?? warm[0];
}
