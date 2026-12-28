/**
 * The calendars of each intercommunality, one file a year (scripts/build-collecte*.py). Next year's calendars, once
 * published, go into a file of their own beside this year's (« collecte-cirest-2027.json »), added to JEUX: never in
 * this year's place, which stays until its 31st of December. vie/collecte.ts picks the year of the day at La Réunion
 * for each intercommunality: nothing of a year is said of another.
 */
import tco2026 from "./collecte.json" with { type: "json" };
import cirest2026 from "./collecte-cirest.json" with { type: "json" };
import cinor2026 from "./collecte-cinor.json" with { type: "json" };
import casud2026 from "./collecte-casud.json" with { type: "json" };
import civis2026 from "./collecte-civis.json" with { type: "json" };
import cirest2027 from "./collecte-cirest-2027.json" with { type: "json" };

export type EpciId = "tco" | "cirest" | "cinor" | "casud" | "civis";

/** A calendar as its file keeps it: its days as day numbers of its own year, 1 for 1 January. */
export interface CalendarFile {
  code: string;
  pdf: string;
  OM?: number[];
  BIO?: number[];
  CS?: number[];
  DV?: number[];
  EN?: number[];
  F?: number[];
}

/** One intercommunality's calendars of one year. */
export interface Jeu {
  epci: EpciId;
  annee: number;
  /** The day the calendars were put online (TCO) or read (the others, whose pages give none), YYYY-MM-DD. */
  mis_a_jour: string;
  calendriers: CalendarFile[];
  /** [name, commune, index in calendriers, -1 for a street the TCO lists without one]. */
  voies: [string, string, number][];
}

const jeu = (epci: EpciId, f: { annee: number; mis_a_jour: string; calendriers: unknown[]; voies: unknown[] }): Jeu =>
  ({ epci, annee: f.annee, mis_a_jour: f.mis_a_jour, calendriers: f.calendriers as CalendarFile[], voies: f.voies as Jeu["voies"] });

// In this order: the streets of the five, their names alike, are found in it.
export const JEUX: Jeu[] = [
  jeu("tco", tco2026),
  jeu("cirest", cirest2026),
  jeu("cinor", cinor2026),
  jeu("casud", casud2026),
  jeu("civis", civis2026),
  // Saint-André and Salazie only: the CIREST's other communes have no 2027 calendar out yet (read on 28/12/2026).
  jeu("cirest", cirest2027),
];
