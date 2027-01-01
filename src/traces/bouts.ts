/**
 * Where the ends of each ONF trail are, what touches them, and the ways back from one to the other (src/traces/bouts.json,
 * scripts/build-bouts.py): computed once from the ONF's lines, which do not change from one day to the next. Their state
 * is the map's of the hour (tools/bouts.ts). Rebuilt with the traces.
 */
import data from "./bouts.json" with { type: "json" };

/** « simple »: two ends apart; « raquette »: one end, then a loop; « branches »: 3 or 4 ends; « autre »: pieces, or a network. */
export type Forme = "boucle" | "raquette" | "simple" | "branches" | "autre";
/** An ONF trail by its slug, or a forest road of the ONF's own layer by its name. */
export type Voie = { slug: string } | { route: string };
export interface Bout {
  lon: number;
  lat: number;
  /** What comes to it, the nearest first, trails then roads. */
  touche: Voie[];
  /** The nearest road named in OpenStreetMap, and how far in metres. */
  route?: { nom: string; m: number };
}
export interface Retour {
  /** With the trail itself. */
  km: number;
  dplus?: number;
  par: Voie[];
  /** The short stretches it takes besides: each must be open too. */
  prend: Voie[];
}
export interface BoutsSentier {
  forme: Forme;
  bouts: Bout[];
  retours: Retour[];
  /** A way back was found, not given: the trail has a variant, so the loop has no single length. */
  variante?: true;
}

type BoutBrut = [number, number, number[], string?, number?];
type Brut = [Forme, BoutBrut[], [number, number | null, number[], number[]][], 1?];
const TRACES = data.traces as unknown as Brut[];
const AT = new Map(data.sentiers.map((s, i) => [s, i]));
const voie = (i: number): Voie => (i < 0 ? { route: data.routes[-1 - i] } : { slug: data.sentiers[i] });

export function boutsSentier(slug: string): BoutsSentier | undefined {
  const i = AT.get(slug);
  if (i == null) return undefined;
  const [forme, bouts, retours, variante] = TRACES[i];
  return {
    forme,
    bouts: bouts.map(([lon, lat, touche, nom, m]) => ({ lon, lat, touche: touche.map(voie), ...(nom != null && m != null ? { route: { nom, m } } : {}) })),
    retours: retours.map(([km, dplus, par, prend]) => ({ km, ...(dplus != null ? { dplus } : {}), par: par.map(voie), prend: prend.map(voie) })),
    ...(variante && { variante: true as const }),
  };
}

/** A trail one comes back from to where one set out: a loop, or a loop at the end of a way in. */
export const enBoucle = (slug: string | undefined): boolean => {
  const i = slug == null ? undefined : AT.get(slug);
  return i != null && (TRACES[i][0] === "boucle" || TRACES[i][0] === "raquette");
};
