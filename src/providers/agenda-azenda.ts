/**
 * Azenda.re's outings (azenda.re, an agenda of the island's concerts, shows and evenings), taken with its written
 * agreement of 03/12/2026: for each of its announcements the facts only (title, day, hour, place, commune, genre) with
 * the link to its page, said « Source : Azenda.re » with the hour it was read; never its text nor its pictures, nor its
 * price. The agreement holds while rundata.re stays free and does not make money of them.
 *
 * Its feed (https://azenda.re/feed/, its last 10 articles) gives each announcement's title, link and categories (its
 * genre, « Musique », and its part of the island, « Sud »), never its day nor its place: those are in the table of the
 * announcement's page (« post-ticket-table »: its day, as a link « ?date=2026-12-19 », its hour « 20h00 », its hall).
 * Read by the scheduled event, one request a reading, once an hour: the feed at most once an hour, else the page of one
 * announcement not read yet. Each page is read once: what it gave is kept beside the agenda's copy (`FICHES`) while its
 * announcement is in the feed or has a day to come.
 *
 * The site also gathers other sites' feeds (its « wprss_feed_item »): only the links of its own articles on azenda.re
 * are kept, never an article of another site said to come from Azenda.
 */
import { getText, UA_RUNDATA } from "../http.js";
import type { SourceInfo } from "../types.js";
// Types only from agenda.ts, which lists this agenda: a value imported from it would be read before it is defined.
import type { Agenda, AgendaStore, Evenement, Seance } from "./agenda.js";
import { statusOf } from "./agenda-mots.js";
import { communesIn, strip } from "./avis-eau.js";

export const SOURCE: SourceInfo = {
  id: "agenda_azenda",
  nom: "Azenda.re, agenda des sorties de La Réunion",
  organisme: "L'Azenda 974",
  licence: "Repris avec l'accord écrit d'Azenda.re du 03/12/2026 : le titre, le jour, l'heure, le lieu, la commune et le genre de chaque annonce, avec un lien vers sa page, ni texte ni photo, tant que rundata.re reste gratuit et n'en tire pas d'argent",
  attribution: "Azenda.re",
  url: "https://azenda.re/feed/",
};
export const ID = "azenda";
/** Who each announcement is credited to (the tool's `source`): the pages put « Source : » before it, which gives « Source : Azenda.re », as the agreement asks. */
export const CREDIT = "Azenda.re";
const SITE = "https://azenda.re/";
const HEADERS = { "User-Agent": UA_RUNDATA };
const TIMEOUT_MS = 15_000;
/** The feed read at most once an hour (the agreement); at least every FLUX_MAX_SECONDS, pages waiting or not. */
export const FLUX_SECONDS = 3600;
export const FLUX_MAX_SECONDS = 6 * 3600;
/** Beside the agenda's copy in the scheduled event's bundle: the feed's announcements, and what each page gave. */
export const FLUX = `agenda:${ID}|flux`;
export const FICHES = `agenda:${ID}|fiches`;

/** Its categories that are no genre: its parts of the island, its sections. */
const ZONES = ["Nord", "Sud", "Est", "Ouest"];
const PAS_GENRE = new Set(["sorties", "toute l'île", "toute l’île", "à ne pas louper", "non classé", ...ZONES.map((z) => z.toLowerCase())]);

/** An announcement of the feed: its own page on azenda.re, its title, its genres, its part of the island. */
export interface Annonce {
  lien: string;
  titre: string;
  genres: string[];
  zone?: string;
  /** Called off or postponed, as its title or its text says it (« [CONCERT ANNULÉ] »): its text is read for that only. */
  statut?: "annulé" | "reporté" | "complet";
}

/** A row of an announcement's table: its day, its hour when written, its hall. */
export interface Ligne {
  jour: string;
  heure?: string;
  salle?: string;
  zone?: string;
}

/** What is kept of an announcement whose page was read: its feed's facts and its rows (none when its page has no table). */
export interface Fiche extends Annonce {
  lignes: Ligne[];
}

const xml = (s: string) => strip(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).normalize("NFKC").replace(/\s+/g, " ").trim();

/** Its own link on azenda.re, an article's (« https://azenda.re/musique/rawb/ »), else nothing: no other site's link. */
export const lienAzenda = (lien: string): string | undefined => {
  const m = /^https:\/\/(?:www\.)?azenda\.re\/([a-z0-9-]+\/[a-z0-9-]+\/?)$/i.exec(lien.trim());
  return m && !/^(lieux|category|tag|author|feed|wprss|feed_item)\//i.test(m[1]) ? `${SITE}${m[1].replace(/\/?$/, "/")}` : undefined;
};

/** The feed's announcements, each once, those of its own articles only. */
export function parseFlux(text: string): Annonce[] {
  const seen = new Set<string>();
  return [...text.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, it]) => {
    const tag = (k: string) => new RegExp(`<${k}>([\\s\\S]*?)</${k}>`).exec(it)?.[1] ?? "";
    // An item another site wrote, gathered by Azenda's aggregator, is never said to come from it.
    if (/wprss|feed_item/i.test(tag("guid")) || /wprss|feed_item/i.test(tag("link"))) return [];
    const lien = lienAzenda(xml(tag("link")));
    const titre = xml(tag("title"));
    if (!lien || !titre || seen.has(lien)) return [];
    seen.add(lien);
    const cats = [...it.matchAll(/<category>([\s\S]*?)<\/category>/g)].map(([, c]) => xml(c)).filter(Boolean);
    const zone = cats.find((c) => ZONES.includes(c));
    const genres = cats.filter((c) => !PAS_GENRE.has(c.toLowerCase())).slice(0, 3);
    const statut = statusOf(titre, xml(tag("content:encoded")) || xml(tag("description")));
    return [{ lien, titre, genres, ...(zone ? { zone } : {}), ...(statut ? { statut } : {}) }];
  });
}

/**
 * An announcement's page: the rows of its table « post-ticket-table », each its day (from its link « ?date=… »), its
 * hour (« 20h00 », « 19h30 »), its hall and its part of the island. Its price column is never read.
 */
export function parseFiche(html: string): Ligne[] {
  const table = /<table class="post-ticket-table">([\s\S]*?)<\/table>/.exec(html)?.[1];
  if (!table) return [];
  return [...table.matchAll(/<tr class="ticket-\d+">([\s\S]*?)<\/tr>/g)].flatMap(([, tr]) => {
    const td = (k: string) => new RegExp(`<td class="${k}">([\\s\\S]*?)</td>`).exec(tr)?.[1] ?? "";
    const jour = /[?&]date=(\d{4}-\d\d-\d\d)/.exec(td("event-date"))?.[1];
    if (!jour) return [];
    const h = /^(\d{1,2})\s*[hH:]\s*(\d\d)?$/.exec(xml(td("time")));
    const salle = xml(td("artists")) || undefined;
    const zone = xml(td("location"));
    return [{ jour, ...(h ? { heure: `${h[1].padStart(2, "0")}:${h[2] ?? "00"}` } : {}), ...(salle ? { salle } : {}), ...(ZONES.includes(zone) ? { zone } : {}) }];
  });
}

/** The commune a hall or a title names, when it names only one: never guessed from its part of the island. */
export const communeSure = (...textes: (string | undefined)[]): string | undefined => {
  for (const t of textes) {
    const cs = t ? [...new Set(communesIn(t))] : [];
    if (cs.length === 1) return cs[0];
  }
  return undefined;
};

/** The events of the announcements read, their days today or later: one by hall, its rows its sessions. */
export function evenements(fiches: Fiche[], now: Date): Evenement[] {
  const today = new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 10);
  return fiches.flatMap((f) => {
    const parSalle = new Map<string, Ligne[]>();
    for (const l of f.lignes.filter((x) => x.jour >= today)) parSalle.set(l.salle ?? "", [...(parSalle.get(l.salle ?? "") ?? []), l]);
    return [...parSalle].map(([salle, ls], i): Evenement => {
      const commune = communeSure(salle, f.titre);
      const zone = ls[0].zone ?? f.zone;
      const seances: Seance[] = ls.sort((a, b) => (a.jour + (a.heure ?? "")).localeCompare(b.jour + (b.heure ?? ""))).map((l) => ({ debut: l.heure ? `${l.jour}T${l.heure}` : l.jour }));
      // Without a commune it names, its part of the island beside its hall: « Alidou Culture Bar (Sud) ».
      const lieu = salle ? (commune || !zone ? salle : `${salle} (${zone})`) : zone && !commune ? `${zone} de l'île` : undefined;
      return {
        ...(f.statut ? { statut: f.statut } : {}),
        id: i ? `${f.lien}#${i}` : f.lien,
        titre: f.titre,
        seances,
        ...(lieu ? { lieu } : {}),
        ...(commune ? { commune } : {}),
        categories: f.genres,
        lien: f.lien,
        publie_par: "Azenda.re",
      };
    });
  });
}

/**
 * One reading: the feed when its copy is an hour old and no page waits, or FLUX_MAX_SECONDS old; else the page of the
 * oldest announcement of the feed not read yet. What was read is kept beside the copy (`store.set`), what the scheduled
 * event's bundle had is read back (`store.peek`). The announcements kept: those of the feed, and those with a day to come.
 */
export async function lire(store: AgendaStore, now: Date, fetch = (url: string) => getText(SOURCE.id, url, TIMEOUT_MS, HEADERS)): Promise<Evenement[]> {
  const flux = store.peek?.(FLUX);
  const avant = (store.peek?.(FICHES)?.value as Record<string, Fiche> | undefined) ?? {};
  let annonces = (flux?.value as Annonce[] | undefined) ?? [];
  const attend = annonces.filter((a) => !avant[a.lien]);
  const fiches = { ...avant };
  if (!flux || flux.ageMs >= FLUX_MAX_SECONDS * 1000 || (!attend.length && flux.ageMs >= FLUX_SECONDS * 1000)) {
    annonces = parseFlux(await fetch(SOURCE.url));
    store.set?.(FLUX, annonces);
    // A title, a genre or a state changed since its page was read: the feed's.
    for (const a of annonces) if (fiches[a.lien]) fiches[a.lien] = { ...a, lignes: fiches[a.lien].lignes };
  } else if (attend.length) {
    // The oldest first (the feed's last): one page a reading.
    const a = attend.at(-1)!;
    fiches[a.lien] = { ...a, lignes: parseFiche(await fetch(a.lien)) };
  }
  const today = new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 10);
  const dansLeFlux = new Set(annonces.map((a) => a.lien));
  const gardees = Object.fromEntries(Object.entries(fiches).filter(([lien, f]) => dansLeFlux.has(lien) || f.lignes.some((l) => l.jour >= today)));
  store.set?.(FICHES, gardees);
  return evenements(Object.values(gardees), now);
}

/** Read by the scheduled event once an hour, one request a reading (above). */
export const AZENDA: Agenda = {
  id: ID,
  nom: "Azenda.re",
  source: SOURCE,
  requetes: 1,
  planifie: true,
  relecture: 3600,
  credit: CREDIT,
  faits: true,
  load: (store, now) => store.get(`agenda:${ID}`, FLUX_SECONDS, () => lire(store, now)),
};
