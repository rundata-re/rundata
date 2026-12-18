/**
 * The scheduled event's pass that keeps the register of the pages' dates (web/dates-pages.ts): each page of the sitemap
 * looked at once a day, PAR_PASSAGE at a time, the one looked at the longest ago first. A page is served to itself as a
 * visitor gets it, its text reduced to a fingerprint, and its date moves only when the fingerprint does.
 *
 * The fingerprint is the main text without its dates, its hours and the banners of the moment above it: « lu le 16/12 à
 * 14:16 » or « carte de l'ONF du 15/12 » is a reading, not a change. Measured on the pages of 14, 15 and 16/12/2026: from
 * a day to the next, none of the 49 trails changes, and 2 of the 18 hikes do, those that show the weather.
 *
 * A page seen for the first time takes that day as its date. One whose data is not read yet, or that does not answer
 * 200, keeps its date and waits for the next day.
 */
import type { Cache } from "../cache.js";
import { left, onCopy } from "../budget.js";
import { enChargement, texteVisible } from "../robots.js";
import { DATES_KEY, type Registre } from "./dates-pages.js";

/** Every 15 minutes, at 10, 25, 40 and 55 past the hour. */
export const RELEVE_EVERY = 15;
export const RELEVE_OFFSET = 10;
/** The pages looked at in one event at most: 96 events a day, for some 200 pages. */
export const PAR_PASSAGE = 4;
/** The subrequests of one event: PAR_PASSAGE pages, the dearest (a commune's) about 100 from cold. */
export const RELEVE_BUDGET = 400;
/** No page is begun with less than this left. */
const PAGE_AU_PLUS = 100;
/** A page looked at less than this ago is not due. */
const REVUE_MS = 23 * 3600_000;
/** A page not read and still without a date: looked at again at the next pass an hour on, not a day later. */
const REESSAI_MS = 3600_000;

export const releveDu = (now: Date) => now.getUTCMinutes() % RELEVE_EVERY >= RELEVE_OFFSET;

/** The text a page's date follows: its main text from its title's band on, without dates, hours, nor what separates them. */
export function texteDate(html: string): string {
  const main = /<main\b[^>]*>([\s\S]*?)<\/main>/.exec(html)?.[1] ?? "";
  const band = main.indexOf('<div class="band');
  return texteVisible(band < 0 ? main : main.slice(band))
    .replace(/&#39;/g, "'")
    .replace(/\b\d{1,2}\/\d{2}(?:\/\d{4})?\b/g, " ")
    .replace(/\b\d{1,2}:\d{2}\b/g, " ")
    .replace(/[\s  ,;·]+/g, " ")
    .trim();
}

/** A short fingerprint of `texte` (SHA-256, its first 12 hex digits). */
export async function empreinteTexte(texte: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte)));
  return [...d.subarray(0, 6)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface Releve {
  vues: number;
  changees: string[];
  /** Not read: no answer 200, or the data still loading. */
  ecartees: string[];
}

/** One pass: the pages due among `chemins`, served by `servir`, the register written once when one was looked at. */
export async function relever(cache: Cache, chemins: readonly string[], servir: (path: string) => Promise<Response | null>, now = new Date()): Promise<Releve> {
  // A recent copy does, as for a search engine's robot: nothing is built again for the pass.
  onCopy();
  const t = now.getTime();
  const avant = (await cache.kept<Registre>(DATES_KEY))?.value ?? {};
  // Only the pages still in the sitemap: one that left it loses its date.
  const registre: Registre = Object.fromEntries(chemins.flatMap((p) => (avant[p] ? [[p, avant[p]]] : [])));
  const due = (p: string) => t - (registre[p]?.[2] ?? 0) >= (registre[p] && !registre[p][1] ? REESSAI_MS : REVUE_MS);
  // A page still without a date first (its retry an hour on), then the one looked at the longest ago.
  const sansDate = (p: string) => (registre[p]?.[1] ? 1 : 0);
  const dues = chemins.filter(due).sort((a, b) => sansDate(a) - sansDate(b) || (registre[a]?.[2] ?? 0) - (registre[b]?.[2] ?? 0));
  const out: Releve = { vues: 0, changees: [], ecartees: [] };
  for (const path of dues.slice(0, PAR_PASSAGE)) {
    if (left() < PAGE_AU_PLUS) break;
    out.vues++;
    const r = await servir(path).catch(() => null);
    const html = r?.status === 200 ? await r.text() : "";
    const charge = !!html && enChargement(html);
    const texte = html && !charge ? texteDate(html) : "";
    const vue = registre[path];
    if (!texte) {
      // Why, in the log line: the page's status, its data still loading, or no text in its main part.
      out.ecartees.push(`${path} (${!r ? "sans réponse" : r.status !== 200 ? `HTTP ${r.status}` : charge ? "en chargement" : "sans texte"})`);
      // Looked at all the same, so that it does not hold up the others; with no date yet, it stays without one.
      registre[path] = vue ? [vue[0], vue[1], t] : ["", 0, t];
      continue;
    }
    const e = await empreinteTexte(texte);
    if (vue?.[0] === e) registre[path] = [e, vue[1], t];
    else {
      registre[path] = [e, t, t];
      out.changees.push(path);
    }
  }
  if (out.vues) await cache.keep(DATES_KEY, registre);
  return out;
}

/** The pass's log line. */
export const releveDit = (r: Releve, used: number) =>
  `${r.vues} pages relues, ${r.changees.length} changées${r.ecartees.length ? `, non lues : ${r.ecartees.join(", ")}` : ""}, sous-requêtes : ${used}`;
