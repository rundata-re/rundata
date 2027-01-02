/**
 * The periods the statistics over an archive group its days by: a year, a decade, a season or a calendar month, the same
 * for every tool that takes `par`, with their names and when one is measured whole enough to be compared.
 */
const DAY_MS = 86_400_000;
export const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export const PAR = ["annee", "decennie", "saison", "mois"] as const;
export type Par = (typeof PAR)[number];

/** A year, a season or a month counts in the means and the extremes when at least this share of its days was measured. */
export const COMPLET = 0.9;
/** Fewer complete years than this in a decade: said. */
export const PEU = 5;
export const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

// The unit measured whole or not: a year, a season or one month of one year; a decade and a calendar month gather them.
type Fin = (annee: number, mois: number) => number;
export const FIN: Record<Par, Fin> = {
  annee: (y) => y,
  decennie: (y) => y,
  // November to April is the season of the year it ends in; May to October, of its own.
  saison: (y, m) => (m >= 10 ? (y + 1) * 2 : m <= 3 ? y * 2 : y * 2 + 1),
  mois: (y, m) => y * 12 + m,
};
/** The first and the last day of a unit. */
export function bornes(par: Par, u: number): [string, string] {
  if (par === "saison") {
    const y = Math.floor(u / 2);
    return u % 2 ? [`${y}-05-01`, `${y}-10-31`] : [`${y - 1}-11-01`, iso(Date.UTC(y, 4, 0))];
  }
  if (par === "mois") {
    const [y, m] = [Math.floor(u / 12), u % 12];
    return [iso(Date.UTC(y, m, 1)), iso(Date.UTC(y, m + 1, 0))];
  }
  return [`${u}-01-01`, `${u}-12-31`];
}
export const joursDe = ([du, au]: [string, string]) => Math.round((Date.parse(au) - Date.parse(du)) / DAY_MS) + 1;
export function nomUnite(par: Par, u: number): string {
  if (par !== "saison") return String(u);
  const y = Math.floor(u / 2);
  return u % 2 ? `mai à octobre ${y}` : `novembre ${y - 1} à avril ${y}`;
}
/** The year a unit is of, a season's being the one it ends in. */
export const anneeDe = (par: Par, u: number) => (par === "saison" ? Math.floor(u / 2) : par === "mois" ? Math.floor(u / 12) : u);
/** The group a unit is shown in, and its name. */
export const groupeDe = (par: Par, u: number) => (par === "decennie" ? Math.floor(u / 10) : par === "mois" ? u % 12 : u);
export const nomGroupe = (par: Par, g: number) => (par === "decennie" ? `${g * 10}-${g * 10 + 9}` : par === "mois" ? MOIS[g] : nomUnite(par, g));

/** The month of each day of a year, by its index. */
const moisDesJours = (bissextile: boolean) => {
  const out = new Uint8Array(366);
  for (let m = 0, i = 0; m < 12; m++) for (let d = new Date(Date.UTC(bissextile ? 2024 : 2023, m + 1, 0)).getUTCDate(); d > 0; d--) out[i++] = m;
  return out;
};
export const MOIS_366 = moisDesJours(true);
export const MOIS_365 = moisDesJours(false);
