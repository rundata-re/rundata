/**
 * The ONF trails within 2 km of each other (src/traces/voisins.json, scripts/build-voisins.py): their lines do not change
 * from one day to the next, so the distances are computed once from the ONF's map, and the state of each is the map's
 * of the hour (tools/sentiers.ts `repere`). Rebuilt with the traces.
 */
import data from "./voisins.json" with { type: "json" };

export const RAYON_KM = data.rayon_km;
const SLUGS = data.sentiers;
const BY_SLUG = new Map(SLUGS.map((s, i) => [s, i]));

/** The trails within RAYON_KM of a trail, the nearest first, with how far (km, one decimal); none for a trail unknown here. */
export function voisins(slug: string): { slug: string; km: number }[] {
  const i = BY_SLUG.get(slug);
  if (i == null) return [];
  const flat = data.voisins[i];
  const out: { slug: string; km: number }[] = [];
  for (let k = 0; k < flat.length; k += 2) out.push({ slug: SLUGS[flat[k]], km: flat[k + 1] / 10 });
  return out;
}
