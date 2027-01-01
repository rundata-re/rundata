/**
 * Where the ONF draws a section of one trail on another (src/traces/bouts.json `recouvrements`, scripts/build-bouts.py):
 * geometry only, computed with the trails' ends. Whether that section is closed is the map's of the hour
 * (providers/sentiers.ts avecRecouvrements).
 */
import data from "./bouts.json" with { type: "json" };

export interface Recouvrement {
  /** The trail whose section it is, and that section's length in metres as the ONF's map gives it. */
  par: string;
  long: number;
  /** The trail it lies on, over how many metres, and where. */
  sur: string;
  m: number;
  points: [number, number][];
  /** The slugs of the hikes that follow that stretch. */
  suivi: string[];
}

/** Google's polyline encoding, as src/providers/traces.ts `decode`, which imports the map's provider: written here to keep them apart. */
function points(s: string): [number, number][] {
  const out: [number, number][] = [];
  const at = [0, 0];
  let i = 0;
  while (i < s.length) {
    for (const k of [0, 1]) {
      let shift = 0;
      let v = 0;
      let b: number;
      do {
        b = s.charCodeAt(i++) - 63;
        v |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      at[k] += v & 1 ? ~(v >> 1) : v >> 1;
    }
    out.push([at[1] / 1e5, at[0] / 1e5]);
  }
  return out;
}

/**
 * A trail drawn in several sections, its course cut where the sections covering it change. `t`: each section by its length
 * in metres, with its trail's name when it is another's; `p`: metres and the indexes of `t` that cover them, `[0]` a break.
 */
export interface Portions { t: [number, string?][]; p: number[][] }
export const portions = data.portions as unknown as Record<string, Portions>;

export const recouvrements: Recouvrement[] = data.recouvrements.map(({ ligne, ...r }) => ({ ...r, points: points(ligne) }));
