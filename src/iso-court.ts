/**
 * « 2026-10-21T18:00:00Z »: an instant to the second, as the grids and the measurement slots are keyed. A page build
 * asks for the same few hours hundreds of times (each grid and slot looked up by its key), and toISOString is costly
 * beside a map lookup: each one is written once, the memory bounded.
 */
const WRITTEN = new Map<number, string>();

export function isoCourt(ms: number): string {
  let s = WRITTEN.get(ms);
  if (s === undefined) {
    s = new Date(ms).toISOString().replace(".000Z", "Z");
    if (WRITTEN.size >= 4000) WRITTEN.clear();
    WRITTEN.set(ms, s);
  }
  return s;
}
