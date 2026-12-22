/**
 * The initial formations given in La Réunion, place by place (src/vie/formations.json, scripts/build-formations.py):
 * the ONISEP's Idéo dataset (ODbL), for « où préparer tel diplôme ». For each place: its commune, its name, its UAI
 * when given, and its formations with their level and their page on onisep.fr when given. In alphabetical order:
 * never a ranking. Bundled: no read at all.
 */
import { normalize } from "../places/resolve.js";
import type { SourceInfo } from "../types.js";
import data from "./formations.json" with { type: "json" };

export interface Formation {
  intitule: string;
  /** The level of the diploma as LHEO codes it (« 3 » CAP … « 7 » master), when given. */
  niveau?: string;
  /** Its page on onisep.fr, when given in https. */
  fiche?: string;
}

export interface Lieu {
  commune: string;
  nom: string;
  uai?: string;
  formations: Formation[];
}

/** The day the list was built, « 2026-12-22 »; "" before its first build. */
export const BUILT: string = data.construit;

export const parse = (lieux: { commune: string; nom: string; uai?: string; formations: string[][] }[]): Lieu[] =>
  lieux.map((l) => ({
    commune: l.commune,
    nom: l.nom,
    ...(l.uai ? { uai: l.uai } : {}),
    formations: l.formations.map(([intitule, niveau, fiche]) => ({ intitule, ...(niveau ? { niveau } : {}), ...(fiche ? { fiche } : {}) })),
  }));

export const LIEUX: Lieu[] = parse(data.lieux as { commune: string; nom: string; uai?: string; formations: string[][] }[]);

/** Words too common to tell one formation from another. */
const VIDES = new Set(["de", "des", "du", "la", "le", "les", "l", "d", "et", "en", "a", "au", "aux", "un", "une", "ou", "pour", "formation", "formations", "diplome", "diplomes", "preparer", "faire", "passer", "suivre", "initiale", "initiales", "reunion", "ile"]);
export const mots = (s: string) => normalize(s).split(/[^a-z0-9]+/).filter((m) => m.length > 1 && !VIDES.has(m));

/**
 * The places that give a formation whose title holds every significant word asked (« BTS tourisme » → each BTS whose
 * title says « tourisme »), each with those formations alone; by commune then name. None when nothing is asked.
 */
export function cherche(quoi: string, lieux: Lieu[] = LIEUX): Lieu[] {
  const asked = mots(quoi);
  if (!asked.length) return [];
  return lieux
    .map((l) => ({ ...l, formations: l.formations.filter((f) => { const m = new Set(mots(f.intitule)); return asked.every((w) => m.has(w)); }) }))
    .filter((l) => l.formations.length);
}

export const SOURCE: SourceInfo = {
  id: "onisep_ideo",
  nom: "Idéo-Actions de formation-La Réunion",
  organisme: "ONISEP",
  licence: "ODbL",
  attribution: "ONISEP, Idéo-Actions de formation-La Réunion, ODbL",
  url: data.source.page,
};
