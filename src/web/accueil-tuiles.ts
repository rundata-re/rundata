/**
 * The home page's quiet tiles in one copy of the data center's cache, with the map's drawings, so that a view reads one
 * entry where it read some twenty. On 19/12/2026, three days of views of / from La Réunion answered in 769 ms (median)
 * and 939 ms (p75), each with 33 to 64 subrequests before its answer: every tile read the data center's cache, then KV
 * when that copy was over five minutes old (web/partagees.ts), and the Worker opens six connections at once. On a
 * bench that plays the same stores with those six connections, the reads of the tiles took about 330 ms in waves of
 * six, behind the weather's and before the map's.
 *
 * Only tiles that never say an alert nor a safety instruction go in it (`GROUPEES`); the others, and the vigilance, are
 * read one by one as before. Each tile keeps its copy's own time, stamp and failure: the page says the same as from the
 * copies themselves. The entry is written by a view after its answer, from the copies it read, and served for
 * GROUPEES_MAX_MS while made since the last midnight in La Réunion: a tile may then be that much behind its copy. An entry
 * of another version of the code, of another form or missing a tile is not used: the view reads the tiles one by one.
 */
import { afterAnswer, left } from "../budget.js";
import type { Cache, Cached } from "../cache.js";
import { sinceMidnight } from "../geo.js";
import { why } from "../types.js";
import { cleCarte, dessinsCarte, reprendreCarte, type HomeLive } from "./accueil-carte.js";
import type { Background } from "./data.js";

/** Its key in the data center's cache only (web/partagees.ts keeps no such key in KV). */
export const TUILES_GROUPEES = "accueil:tuiles";
/** Its form: raised when what it holds changes, so that an entry of the old form is not used. */
export const GROUPEES_FORME = 1;
/** How long it is served after its write. */
export const GROUPEES_MAX_MS = 15 * 60_000;

/**
 * The tiles read from it: those that never carry an alert or a safety instruction. Not the volcano, the cyclones, the
 * floods, the water (cuts, quality, drought), the electricity (cuts), the roads, the news (blockades), the trails
 * (closed) nor the air (pollution): read one by one, as the vigilance, at each view.
 */
export const GROUPEES: ReadonlySet<string> = new Set(["web:calendrier", "web:bus", "web:velos", "web:bornes", "web:sport", "web:historique", "web:agenda", "web:emploi", "web:marches-publics"]);

/**
 * What the tiles leave of the invocation's subrequests to the reads started with them: the weather's copy, the
 * vigilance and the volcano's state (the data center's cache, KV, a write back, a failure noted in KV, each). Before
 * they were read at once, the tiles had what those reads had left; a tile past it waits for the next view, as before.
 */
export const HOME_RESERVE = 12;

/** A tile's copy as kept in it: `Cached`, its time in ms. */
type Gardee = Omit<Cached<unknown>, "fetchedAt"> & { fetchedAt: number };

interface Groupees {
  forme: number;
  /** The version of the code that wrote it (server.ts): a deploy may raise a tile's revision, so it is not used after one. */
  version?: string;
  tuiles: Record<string, Gardee>;
  dessins?: unknown;
}

/** What a view read: each tile's copy (undefined where none), and whether it came from the grouped copy. */
export interface TuilesLues {
  copies: (Cached<any> | undefined)[];
  groupees: boolean;
  dessins?: unknown;
}

/**
 * The copies of `keys` (`peek`: the tile's reader, with its view), those of GROUPEES from the grouped copy when it is
 * there, young enough and whole; the others, and all of them otherwise, one read each while the invocation has
 * subrequests left.
 */
export async function lireTuiles(cache: Cache, keys: string[], peek: (key: string) => Promise<Cached<any> | undefined>, now: Date): Promise<TuilesLues> {
  const budget = left() - HOME_RESERVE;
  const one = (k: string, i: number) => (i < budget ? peek(k).catch(() => undefined) : Promise.resolve(undefined));
  const grouped = budget > 0 ? groupeesLues(cache, keys, now) : Promise.resolve(null);
  // Without it, the quiet tiles are read as soon as that is known, not after the others.
  const copies = await Promise.all(keys.map((k, i) => (GROUPEES.has(k) ? grouped.then((g) => (g ? g.copies[i] : one(k, i + 1))) : one(k, i + 1))));
  const g = await grouped;
  return g ? { copies, groupees: true, dessins: g.dessins } : { copies, groupees: false };
}

async function groupeesLues(cache: Cache, keys: string[], now: Date): Promise<{ copies: (Cached<any> | undefined)[]; dessins?: unknown } | null> {
  try {
    const since = Math.max(now.getTime() - GROUPEES_MAX_MS, now.getTime() - sinceMidnight(now) * 1000);
    const got = await cache.peek<Groupees>(TUILES_GROUPEES, since);
    if (!got || got.fetchedAt.getTime() < since) return null;
    const v = got.value;
    if (!v || v.forme !== GROUPEES_FORME || v.version !== cache.version || !v.tuiles || typeof v.tuiles !== "object") return null;
    const copies = keys.map((k) => (GROUPEES.has(k) ? tuile(v.tuiles[k]) : undefined));
    if (keys.some((k, i) => GROUPEES.has(k) && !copies[i])) return null;
    return { copies, dessins: v.dessins };
  } catch {
    return null; // a cache problem must never cost a page: the tiles one by one
  }
}

const tuile = (g: Gardee | undefined): Cached<any> | undefined =>
  g && typeof g === "object" && "value" in g && Number.isFinite(g.fetchedAt) ? { ...g, fetchedAt: new Date(g.fetchedAt) } : undefined;

/**
 * Before the page is drawn: the map's drawings kept in the grouped copy given to this isolate when they are those of
 * this page (`cleCarte`), so that it neither reads them in KV nor draws them (web/accueil-dessins.ts).
 */
export function reprendreDessins(lues: TuilesLues, h: HomeLive, now: Date): void {
  if (!lues.dessins) return;
  try {
    const c = cleCarte(h, now);
    if (c && !c.ici) reprendreCarte(lues.dessins, c.cle);
  } catch {
    // drawn as before
  }
}

/**
 * After the answer: the grouped copy written from what this view read, when it did not come from it and every tile of
 * GROUPEES had a copy of this version of the code, with the map's drawings of this page. One write.
 */
export function ecrireTuiles(cache: Cache, keys: string[], lues: TuilesLues, h: HomeLive, now: Date, background: Background): void {
  if (lues.groupees) return;
  const tuiles: Record<string, Gardee> = {};
  for (const [i, k] of keys.entries()) {
    if (!GROUPEES.has(k)) continue;
    const c = lues.copies[i];
    if (!c || c.outdated) return;
    tuiles[k] = { ...c, fetchedAt: c.fetchedAt.getTime() };
  }
  if (!Object.keys(tuiles).length) return;
  background(afterAnswer(async () => {
    let dessins: unknown;
    try {
      dessins = dessinsCarte(h, now) ?? undefined;
    } catch {
      dessins = undefined;
    }
    const v: Groupees = { forme: GROUPEES_FORME, ...(cache.version != null && { version: cache.version }), tuiles, ...(dessins !== undefined && { dessins }) };
    await cache.putValue(TUILES_GROUPEES, v);
  }).catch((err) => console.error("accueil : tuiles groupées non écrites", why(err))));
}
