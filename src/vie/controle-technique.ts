/**
 * The prices of the vehicle inspection centres of La Réunion (src/vie/controle-technique.json,
 * scripts/build-controle-technique.py): for each centre, the price of the inspection and of the re-inspection by kind of
 * vehicle and energy, as the centre declared it to prix.conso.gouv.fr, each with the day it applies from. The DGCCRF's
 * dataset, Licence Ouverte 2.0. Bundled: no read at all. Shown in the block « Contrôle technique » of /carburants and
 * answered by annuaire_services_publics: the same words in both (rule 3 sexies). A price is a declaration, never said
 * as checked, and never without its day, said once on its line (« Tarif du »); one declared more than two years ago
 * says only its year (« tarif déclaré en 2021 »).
 */
import { communeAt } from "../places/resolve.js";
import { casseArret, SIGLES } from "../tools/casse.js";
import type { SourceInfo } from "../types.js";
import data from "./controle-technique.json" with { type: "json" };

/** [vehicle, energy, inspection €, its day, re-inspection lowest €, highest €, their day]. */
export type Tarif = [number, number, number | null, string, number | null, number | null, string];

export interface Centre {
  siret: string;
  /** As declared, often in capitals. */
  nom: string;
  adresse: string;
  code_postal: string;
  /** The declared locality, sometimes a quarter (« Sainte Anne »): the commune is read from the position. */
  localite: string;
  telephone?: string;
  site?: string;
  lon: number;
  lat: number;
  /** The day the centre last updated its sheet. */
  maj: string;
  tarifs: Tarif[];
}

/** The sigles of the centres' names and addresses kept in capitals: the networks and the companies' forms. */
const CT_SIGLES = new Set([...SIGLES, "ACB", "AUTOSUR", "DEKRA", "SARL", "SAS", "SASU", "EURL", "XXIII", "ZAC", "ZI"]);
/** The accents the declarations leave out, of the words they use most. */
const CT_ACCENTS: Record<string, string> = { Controle: "Contrôle", Reunion: "Réunion", General: "Général" };

/**
 * A name or an address written all in capitals, as people read it, by the tool that writes the employers of the offers
 * (casseArret): « DEKRA AUTOMOTIVE LA REUNION » → « DEKRA Automotive La Réunion », « 23 AV DE L EUROPE » → « 23 Av de
 * l'Europe ». As declared otherwise (« Mon Contrôle Technique Saint Joseph »).
 */
export function ecrit(s: string): string {
  if (/\p{Ll}/u.test(s)) return s;
  return casseArret(s.replace(/(?<![\p{L}])([LD]) (?=\p{L}{2})/gu, "$1'"), CT_SIGLES)
    .replace(/\p{L}+/gu, (w) => CT_ACCENTS[w] ?? w)
    .replace(/(?<=\p{L} )([LD])'(?=\p{L})/gu, (_, l: string) => `${l.toLowerCase()}'`);
}

/** The centres, each with its commune read from its position, its name and address as people read them. */
export const CENTRES = (data.centres as Centre[]).map((c) => ({ ...c, nom: ecrit(c.nom), adresse: ecrit(c.adresse), commune: communeAt(c.lon, c.lat) }));
export type CentreCommune = (typeof CENTRES)[number];
/** The dataset's labels (« 4 x 4 »), but for the accents it leaves out: the data itself is kept as given. */
const AFFICHE: Record<string, string> = { Electrique: "Électrique" };
export const VEHICULES: Record<string, string> = data.vehicules;
export const ENERGIES: Record<string, string> = Object.fromEntries(Object.entries(data.energies).map(([k, v]) => [k, AFFICHE[v] ?? v]));
/** The day the list was read. */
export const LU_LE = data.construit;

export const SOURCE: SourceInfo = {
  id: "dgccrf_controle_technique",
  nom: "Prix des contrôles techniques",
  organisme: "Ministères économiques et financiers (DGCCRF)",
  licence: "Licence Ouverte 2.0",
  attribution: "prix déclarés par les centres de contrôle technique, jeu de données de la DGCCRF",
  url: data.source.page,
};

/** Shown under the prices, on the page and in the tool (22/12/2026). */
export const A_SAVOIR = "Un centre peut avoir changé ses prix depuis la date de son tarif : appelez-le avant d'y aller.";

/** « 72 € », « 72,50 € ». */
export const euros = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace(".", ",")} €`;

/** A price or a span of prices: « 78 € », « de 70 à 85 € », « gratuite, d'après le centre », « non déclaré ». */
export function prix(min: number | null, max: number | null = min): string {
  if (min == null && max == null) return "non déclaré";
  const [a, b] = [min ?? max!, max ?? min!];
  if (a === 0 && b === 0) return "gratuite, d'après le centre";
  return a === b ? euros(a) : `de ${a} à ${euros(b)}`;
}

/** Whether the day is more than two years before `now`. */
export const ancien = (day: string, now: Date) => Date.parse(`${day}T00:00:00Z`) < Date.UTC(now.getUTCFullYear() - 2, now.getUTCMonth(), now.getUTCDate());

/** « 14/03/2025 », or « tarif déclaré en 2021 » past two years. */
export const tarifDu = (day: string, now: Date) => (ancien(day, now) ? `tarif déclaré en ${day.slice(0, 4)}` : `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`);

/** The day of a line: the older of the inspection's and the re-inspection's, said once. */
export const jourDu = (t: Tarif) => (t[6] && t[6] < t[3] ? t[6] : t[3]);

/** The day of a line in a sentence: « tarif du 14/03/2025 », or « tarif déclaré en 2021 » alone past two years. */
export const tarifDit = (day: string, now: Date) => (ancien(day, now) ? tarifDu(day, now) : `tarif du ${tarifDu(day, now)}`);

/** The centre's price for this vehicle and energy, if it declared one. */
export const tarifOf = (c: Centre, vehicule: number, energie: number) => c.tarifs.find((t) => t[0] === vehicule && t[1] === energie);

/** The inspection's line of a centre, the same on the page and in the tool. */
export function ligne(c: CentreCommune, t: Tarif, now: Date) {
  return {
    centre: c.nom,
    commune: c.commune,
    visite: prix(t[2], t[2]),
    contre_visite: prix(t[4], t[5]),
    tarif_du: tarifDu(jourDu(t), now),
  };
}
