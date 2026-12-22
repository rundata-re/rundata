/**
 * The TCO's points of voluntary drop-off (bornes d'apport volontaire), bundled (src/vie/bornes-tco.json,
 * scripts/build-bornes-tco.py): where each one is, its street, the TCO's own landmark, its district and its number of
 * bins. The dataset does not say which waste each bin takes (glass, packaging or textile): never said here either, the
 * page and annuaire_services_publics both say so with the same sentence.
 */
import { distanceKm } from "../geo.js";
import type { SourceInfo } from "../types.js";
import data from "./bornes-tco.json" with { type: "json" };

export const SOURCE: SourceInfo = {
  id: "tco_bornes",
  nom: "Bornes d'apport volontaire du Territoire de l'Ouest",
  organisme: "Territoire de l'Ouest (TCO)",
  licence: "Licence Ouverte Etalab",
  attribution: "Territoire de l'Ouest (TCO)",
  url: "https://data.tco.re/explore/assets/geolocalisation-des-bornes-a-apport-volontaire-du-tco/",
};

export interface Point {
  id: string;
  rue?: string;
  /** The TCO's landmark, as it writes it (often in capitals): quoted, never rewritten. */
  repere?: string;
  quartier?: string;
  commune: string;
  bornes: number;
  lon: number;
  lat: number;
}

type Row = [string, string | null, string | null, string | null, string, number, number, number];
export const POINTS: Point[] = (data.points as Row[]).map(([id, rue, repere, quartier, commune, bornes, lon, lat]) => ({
  id, rue: rue ?? undefined, repere: repere ?? undefined, quartier: quartier ?? undefined, commune, bornes, lon, lat,
}));
export const COMMUNES = [...new Set(POINTS.map((p) => p.commune))];
/** The day of the TCO's card for the dataset (« 2026-11-30 »). */
export const UPDATED: string = data.mis_a_jour;
const dayMonthYear = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
/** « d'après le TCO (data.tco.re, fiche du 30/11/2026) » */
export const FROM_TCO = `d'après le TCO (data.tco.re, fiche du ${dayMonthYear(UPDATED)})`;
/** Validated on 22/12/2026: the page and the tool say it word for word. */
export const KIND_UNKNOWN = "Le TCO ne précise pas quel déchet prend chaque borne (verre, emballages ou textile)\u00a0: regardez sur place.";

/** Whether `quoi` asks about a bin of the street rather than a déchèterie: a « borne », glass, packaging, clothes. */
export const ASKS_BORNE = /\bbornes? (?:d'apport|à verre|de tri|textile)|apport volontaire|\bconteneurs?\b|\bcolonnes? à verre|\bverres?\b|\bbouteilles?\b|emballage|textile|v[êe]tement|chaussure/i;

/** The nearest points, nearest first. */
export function nearest(lon: number, lat: number, max = 5) {
  return POINTS.map((p) => ({ ...p, km: distanceKm(lon, lat, p.lon, p.lat) })).sort((a, b) => a.km - b.km).slice(0, max);
}

/** « Rue des Cités Unies, Camp Magloire : 2 bornes », the landmark apart. */
export function placeOf(p: Point): string {
  const where = [p.rue, p.quartier].filter(Boolean).join(", ") || p.commune;
  return `${where}\u00a0: ${p.bornes}\u00a0borne${p.bornes > 1 ? "s" : ""}`;
}
