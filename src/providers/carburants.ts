/**
 * The maximum prices of fuel at La Réunion, set each month by the prefect's order and published as a press release
 * of the prefecture (Licence Ouverte): the same in every station of the island, which may sell for less. The DOM are
 * not in the national feed of station prices. Read every day by scripts/carburants.ts, from a machine of the project,
 * into the Worker's KV store, where the Worker reads them; elsewhere, from the prefecture.
 */
import type { Cache, Cached } from "../cache.js";
import { getText, httpUrl, permis, UA_RUNDATA } from "../http.js";
import { type SourceInfo, UpstreamError } from "../types.js";
import { contexte } from "../contexte.js";

export const SOURCE: SourceInfo = {
  id: "prefecture_carburants",
  nom: "Prix maximum des carburants (arrêté préfectoral mensuel)",
  organisme: "Préfecture de La Réunion",
  licence: "Licence Ouverte Etalab 2.0",
  attribution: "Préfecture de La Réunion",
  url: "https://www.reunion.gouv.fr/Actualites/Communiques-de-presse",
};

export interface Produit {
  /** As the order names it: « Supercarburant », « Gazole », « Gaz (bouteille de 12,5 kg) ». */
  produit: string;
  unite: string;
  prix_eur: number;
  precedent_eur?: number;
  /** What the order says beside it: « 18 € avec aides de la Région ». */
  note?: string;
}

export interface Prix {
  /** The first day the prices apply, « 2026-10-01 ». */
  depuis: string;
  /** The previous month's first day, when the table gives it. */
  precedent_depuis?: string;
  produits: Produit[];
  titre: string;
  lien: string;
  /** The day the release's page gives (« Mis à jour le 31/10/2025 »), « 2025-10-31 ». */
  publie?: string;
  /** ISO time it was read. */
  lu: string;
}

/** The prices of one month: since its first day, product by product. */
export interface Mois {
  depuis: string;
  produits: Produit[];
}

const ORIGIN = "https://www.reunion.gouv.fr";
const HOST = new URL(ORIGIN).host;
const LIST = `${ORIGIN}/Actualites/Communiques-de-presse`;
const HEADERS = { "User-Agent": UA_RUNDATA };
const MONTHS = ["janv", "févr", "mars", "avr", "mai", "juin", "juil", "août", "sept", "oct", "nov", "déc"];
const MONTH_NAMES = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

// « &amp; » last, so that a « &amp;#39; » of the page stays the text « &#39; ».
const plain = (s: string) =>
  s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&#39;|&rsquo;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const euros = (s: string) => {
  const m = /(\d+),(\d{2})\s*€/.exec(s);
  return m ? Number(`${m[1]}.${m[2]}`) : undefined;
};

/** « 01/10/2026 », « 1-oct.-26 », « 1-août-26 » → « 2026-10-01 ». */
export function headerDay(s: string): string | undefined {
  let m = /(\d{1,2})\/(\d{2})\/(\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1].padStart(2, "0")}`;
  m = /(\d{1,2})-([a-zéû]+)\.?-(\d{2})/i.exec(s);
  if (!m) return undefined;
  const month = MONTHS.findIndex((x) => m![2].toLowerCase().startsWith(x));
  return month < 0 ? undefined : `20${m[3]}-${String(month + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

/**
 * The links to the monthly releases on a page of the list of press releases, newest first. The address follows the
 * title, which changes: « Prix-des-carburants-en-octobre », « Baisse-de-11-centimes-du-gazole-hausse-du-sans-plomb… »
 * (November 2026). A release on fuel that has no table of prices is read and passed over.
 */
export function releases(html: string): string[] {
  const all = [...html.matchAll(/href="([^"]*Communiques-de-presse\/[^"]*(?:carburant|gazole|sans-plomb)[^"]*)"/gi)].flatMap((m) => httpUrl(m[1], ORIGIN) ?? []);
  // Only the prefecture's own pages: a link planted in its list is never read.
  return [...new Set(all)].filter((lien) => permis(SOURCE.id, lien, [HOST]));
}

/**
 * The table of prices of a release: the product, the previous month's price, this month's (the second and third
 * columns). It is the first table with both the unleaded and the diesel: November 2026's release puts a table of the
 * diesel with and without the State's aid before it.
 */
export function parseRelease(html: string, lien: string, now = new Date()): Prix | undefined {
  for (let at = html.indexOf("<table"); at >= 0; at = html.indexOf("<table", at + 1)) {
    const t = table(html.slice(at, html.indexOf("</table>", at)));
    if (!t) continue;
    const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html);
    const day = /Mis à jour le(?:&nbsp;|\s)*<\/span>\s*<span>(\d{2})\/(\d{2})\/(\d{4})<\/span>/.exec(html);
    return {
      ...t, titre: h1 ? plain(h1[1]) : "Prix des carburants", lien,
      publie: day ? `${day[3]}-${day[2]}-${day[1]}` : undefined, lu: now.toISOString(),
    };
  }
  return undefined;
}

function table(html: string): Pick<Prix, "depuis" | "precedent_depuis" | "produits"> | undefined {
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
    .map((r) => [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => plain(c[1])));
  const head = rows.find((r) => r.some((c) => headerDay(c)));
  if (!head || head.length < 3) return undefined;
  const depuis = headerDay(head[2]);
  if (!depuis) return undefined;
  const produits = rows.filter((r) => r !== head && euros(r[2] ?? "") != null).map((r): Produit => {
    const unit = /\(([^)]*)\)\s*$/.exec(r[0]);
    // Up to the closing bracket, or the end of the cell when the release forgets it (January 2027).
    const note = r.slice(3).map((c) => /\(([^)]*aide[^)]*)/i.exec(c)?.[1].trim()).find(Boolean);
    return {
      produit: (unit ? r[0].slice(0, unit.index) : r[0]).trim(),
      unite: (unit?.[1] ?? "").replace("12,5kg", "12,5 kg"),
      prix_eur: euros(r[2])!,
      precedent_eur: euros(r[1]),
      note: note?.replace(/(\d)€/, "$1 €"),
    };
  });
  if (!produits.some((p) => /supercarburant/i.test(p.produit)) || !produits.some((p) => /^gazole$/i.test(p.produit))) return undefined;
  return { depuis, precedent_depuis: headerDay(head[1]), produits };
}

/** « 2026-10-24 », the day in Réunion (UTC+4). */
export const localDay = (now: Date) => new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 10);

/**
 * The prices in force on `now`'s day, and those an order sets for a 1st still to come. An order is published a day
 * or two before the 1st: until then its prices are announced, and the month in force is its previous column. Nothing
 * is in force when the order gives no previous column.
 */
export function phases(p: Prix, now: Date): { vigueur?: Mois; avenir?: Mois } {
  if (p.depuis <= localDay(now)) return { vigueur: { depuis: p.depuis, produits: p.produits } };
  const before = p.precedent_depuis && p.precedent_depuis <= localDay(now)
    ? p.produits.filter((x) => x.precedent_eur != null).map(({ produit, unite, precedent_eur }) => ({ produit, unite, prix_eur: precedent_eur! }))
    : [];
  return { ...(before.length ? { vigueur: { depuis: p.precedent_depuis!, produits: before } } : {}), avenir: { depuis: p.depuis, produits: p.produits } };
}

/**
 * The product as people say it, in a few words for a table cell: the order's « Supercarburant » is « sans plomb », and
 * its long wordings (« GNR relevant des produits pétroliers mentionnés à l'annexe 1 de l'arrêté du … », 30 words) are
 * said short; the order's own wording stays in `produit`, given beside (`libelleArrete`). A wording none of these
 * matches is said as the order writes it.
 */
const COURTS: [RegExp, string][] = [
  [/^supercarburant$/i, "Sans plomb"],
  [/^supercarburant\b.*professionnels de la mer/i, "Sans plomb, professionnels de la mer"],
  [/^gazole\b.*professionnels de la mer/i, "Gazole, professionnels de la mer"],
  [/^gnr\b.*(?:autre code|non mentionn)/i, "GNR, autres usages"],
  [/^gnr\b/i, "GNR"],
];
export const label = (produit: string) => COURTS.find(([re]) => re.test(produit))?.[1] ?? produit;
/** The order's wording when the short one leaves words out (not for « Supercarburant », said « sans plomb »). */
export const libelleArrete = (produit: string) =>
  label(produit) === produit || /^supercarburant$/i.test(produit) ? undefined : produit.replace(/\s*\(€\/[^)]*\)/, "");
/** The unit, also when the order writes it inside the product (« GNR (€/litre) relevant d'un autre code … »). */
export const uniteOf = (p: Pick<Produit, "produit" | "unite">) => p.unite || (/\((€\/[^)]*)\)/.exec(p.produit)?.[1] ?? "");

/** « octobre 2026 ». */
export const monthOf = (day: string) => `${MONTH_NAMES[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

/** How many times a page is asked when the connection fails (the site refuses some addresses now and then). */
const TRIES = 3;

/**
 * The newest release with a table of prices, from the first pages of the list. `pauseMs` is waited between two pages
 * of the prefecture's site, never a burst of them (scripts/carburants.ts: a minute); none for a local server. With a
 * pause, a page whose connection fails (no HTTP answer) is asked again after it, up to TRIES times; an HTTP error is
 * never asked again. The Worker never reads the site (`prix`).
 */
export async function gather(now = new Date(), pages = 4, pauseMs = 0): Promise<Prix | undefined> {
  let asked = 0;
  const read = async (url: string) => {
    for (let n = 1; ; n++) {
      if (asked++ && pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
      try {
        return await getText(SOURCE.id, url, 20_000, HEADERS);
      } catch (err) {
        if (!pauseMs || n >= TRIES || !(err instanceof UpstreamError) || err.status !== undefined) throw err;
        console.error(`${err.message} (${url}), essai ${n} sur ${TRIES} : nouvel essai dans ${pauseMs / 1000} s`);
      }
    }
  };
  for (let i = 0; i < pages; i++) {
    const list = await read(i ? `${LIST}/(offset)/${i * 10}` : LIST);
    for (const lien of releases(list)) {
      const p = parseRelease(await read(lien), lien, now);
      if (p) return p;
    }
  }
  return undefined;
}

/** Where scripts/carburants.ts keeps the prices: the Worker reads them there only. */
export const KV_KEY = "carburants:prix";

// The order changes once a month; a few hours is plenty, and the stored copy is served while the store does not answer.
const FRESH_SECONDS = 6 * 3600;
// While the new order may be in the store and the copy does not have it (from the 28th, or the copy is an older
// month's): asked again every quarter of an hour, as the collector reads the prefecture more often then. So on the 1st
// and the 2nd, when the prices are looked up most: what was read of the new order, put right in the store, shows soon.
const EARLY_SECONDS = 15 * 60;

export async function prix(cache: Cache, now = new Date()): Promise<Cached<Prix>> {
  const load = async () => {
    // The Worker reads the stored copy only, never the prefecture: its site bans our address on bursts, and an isolate
    // finding the store empty would read up to 22 of its pages in a row (26/10/2026). The prices are then unavailable until
    // the collector stores them. Only a local server, with no store, reads the prefecture itself.
    const { worker, kv } = contexte();
    const v = worker ? (kv ? await kv.json<Prix>(KV_KEY) : null) : await gather(now, 2);
    if (!v?.produits?.length) throw new Error(worker ? "prix des carburants absents du stockage" : "prix des carburants absents");
    return v;
  };
  const got = await cache.getCopy("carburants:prix", FRESH_SECONDS, load, (v) => v.lu, SOURCE.id);
  const today = localDay(now);
  const day = Number(today.slice(8, 10));
  const early = got.value.depuis.slice(0, 7) < today.slice(0, 7) || day <= 2 || (day >= 28 && got.value.depuis <= today);
  return early && now.getTime() - got.fetchedAt.getTime() > EARLY_SECONDS * 1000 ? cache.getCopy("carburants:prix", EARLY_SECONDS, load, (v) => v.lu, SOURCE.id) : got;
}
