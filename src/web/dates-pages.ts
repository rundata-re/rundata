/**
 * The day each page of the list (web/sitemap-gardees.ts) last changed what it says: the sitemap's <lastmod>, and the
 * `dateModified` of a page's structured data. A page's copy is built again every few minutes, and each data center has its
 * own, so the copy's hour says when the sources were read, not when the page changed. One register in KV for them all,
 * written by the scheduled event (web/dates-releve.ts), read here.
 *
 * A page of measures or of the moment (EN_DIRECT) keeps its copy's hour as `dateModified`: what it says changes at each
 * reading, and the register, which looks at a page once a day, would give it a day's delay.
 */
import type { Cache } from "../cache.js";
import { later } from "../budget.js";

export const DATES_KEY = "pages:dates";

/** A page in the register: the fingerprint of its text, when that text was first seen, when the page was last looked at (ms). */
export type Vue = [empreinte: string, change: number, vue: number];
export type Registre = Record<string, Vue>;

// /volcan since 18/12/2026: its earthquakes, its camera and the observatory's bulletin are of the moment; dated by its
// text's change, its data read at 15:05 said 12:40, and the sources' check took the page for 2,7 hours old.
const EN_DIRECT = /^\/(?:$|(?:meteo|communes|mer|air|electricite|bus|trafic|velos|bornes|crues|vigilance|actualites|volcan)(?:\/|$))/;

/** Whether the page says what is measured or happens now: its copy's hour is its date. */
export const enDirect = (path: string) => EN_DIRECT.test(path);

/** How long this isolate keeps the register it read: it changes once a day for a page. */
const GARDE_MS = 15 * 60_000;
/** How long a view waits for the register: without it, the page goes without a date, never with a wrong one. */
export const ATTENTE_MS = 150;

let lu: { cache: Cache; le: number; registre: Registre } | undefined;

/** The register read from KV, kept GARDE_MS by this isolate; undefined when it cannot be read or is not written yet. */
export async function lireDates(cache: Cache): Promise<Registre | undefined> {
  if (lu?.cache === cache && cache.time() - lu.le < GARDE_MS) return lu.registre;
  const kept = await cache.kept<Registre>(DATES_KEY).catch(() => undefined);
  if (kept) lu = { cache, le: cache.time(), registre: kept.value };
  return kept?.value;
}

/** Before a page is written: the register at hand for `changeeLe`, waited for ATTENTE_MS at most, its read going on after. */
export async function preparerDates(cache: Cache): Promise<void> {
  const work = lireDates(cache);
  later(work);
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise<void>((r) => (timer = setTimeout(r, ATTENTE_MS)))]);
  clearTimeout(timer);
}

/** When `path` last changed what it says, from the register this isolate read; undefined when it does not know. */
export const changeeLe = (path: string): Date | undefined => {
  const v = lu?.registre[path];
  return v?.[1] ? new Date(v[1]) : undefined;
};
