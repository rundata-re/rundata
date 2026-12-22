/**
 * « Appel à projet » of the Territoire de l'Ouest (data.tco.re, Licence Ouverte): what the TCO puts in its page of calls
 * (tco.re/appel_a_projets), each with its title as the TCO writes it (« Appel à projets… », « Avis de concertation
 * préalable… », « Enquête publique… »), its day of publication, the last day it is valid and its page on tco.re. About
 * one a month; read on a view of /marches-publics or a question, kept six hours. Only the entries whose last day is not
 * past are shown, with their title and that day, never a summary of what the TCO decides.
 */
import type { Cache, Cached } from "../cache.js";
import { httpUrl } from "../http.js";
import type { SourceInfo } from "../types.js";
import { decodeText } from "./avis-eau.js";
import { readFirst } from "./tco.js";

export const SOURCE: SourceInfo = {
  id: "tco_appels",
  nom: "Appels à projets du TCO (Territoire de la Côte Ouest)",
  organisme: "Territoire de l'Ouest (TCO)",
  licence: "Licence Ouverte Etalab",
  attribution: "Territoire de l'Ouest (TCO)",
  url: "https://data.tco.re/explore/assets/appel-a-projet-du-territoire-de-la-cote-ouest/",
};

/** All of them: twelve on 22/12/2026, the oldest of April 2026. */
const PATH = "/api/explore/v2.1/catalog/datasets/appel-a-projet-du-territoire-de-la-cote-ouest/records?limit=100";

/** The dataset changes about once a month: six hours. */
export const FRESH_SECONDS = 6 * 3600;

export interface Appel {
  /** As the TCO writes it. */
  titre: string;
  /** Its page on tco.re. */
  lien: string;
  /** « 2026-11-23 », at La Réunion. */
  publication?: string;
  /** The last day it is valid: « 2026-12-23 ». */
  fin: string;
}

const DAY = /^\d{4}-\d\d-\d\d/;

/** The records, each with a title, a page on tco.re and a last day; the others are left out. Latest day first. */
export function parse(json: { results?: Record<string, unknown>[] }): Appel[] {
  return (json.results ?? [])
    .flatMap((r) => {
      const titre = typeof r.titre === "string" ? decodeText(r.titre).replace(/\s+/g, " ").trim() : "";
      const lien = typeof r.lien === "string" ? httpUrl(r.lien) : undefined;
      const fin = typeof r.date_fin_de_validite === "string" && DAY.test(r.date_fin_de_validite) ? r.date_fin_de_validite.slice(0, 10) : undefined;
      const pub = typeof r.date_publication === "string" && DAY.test(r.date_publication) ? r.date_publication.slice(0, 10) : undefined;
      if (!titre || !lien || !fin || !/^https:\/\/(?:www\.)?tco\.re\//.test(lien)) return [];
      return [{ titre, lien, fin, ...(pub ? { publication: pub } : {}) }];
    })
    .sort((a, b) => b.fin.localeCompare(a.fin) || a.titre.localeCompare(b.titre, "fr"));
}

/** Today at La Réunion: « 2026-12-22 ». */
const today = (now: Date) => new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 10);

/** Those whose last day is today or later, the nearest end first. */
export const ouverts = (list: Appel[], now: Date): Appel[] => list.filter((a) => a.fin >= today(now)).sort((a, b) => a.fin.localeCompare(b.fin) || a.titre.localeCompare(b.titre, "fr"));

export function appels(cache: Cache): Promise<Cached<Appel[]>> {
  return cache.get("tco:appels", FRESH_SECONDS, async () => parse(await readFirst(PATH, SOURCE.id)));
}
