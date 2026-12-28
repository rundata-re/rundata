/**
 * What is on in La Réunion: fêtes, concerts, marchés, festivals, municipal events. No one publishes the whole island,
 * so the agendas that can be read are put together:
 * - Saint-Paul, Le Port and Les Trois-Bassins run The Events Calendar on WordPress, whose REST API gives each event
 *   with its hours, place and price;
 * - the CINOR (Saint-Denis, Sainte-Marie, Sainte-Suzanne) and the tourist office of the North publish on OpenAgenda;
 * - Le Tampon, Saint-Louis, Saint-André and L'Étang-Salé publish an RSS feed of their agenda whose dates are in the
 *   text (« Du 5 au 10 octobre 2026 », « 19 et 20 désanm »);
 * - La Possession publishes its agenda (IntraMuros) as an RSS feed with each date as data;
 * - Petite-Île shows its agenda as a page, « Du 28 octobre au 31 octobre », « Le 14 octobre de 10h00 à 11h00 »;
 * - Bras-Panon (a page a month) and Saint-Benoît show theirs as pages too, and the tourist office of the East (OTI Est)
 *   lists the events of its six communes on one page;
 * - the concert halls and theatres publish their programme on their own site (src/providers/salles.ts), Le Séchoir
 *   (Saint-Leu) with The Events Calendar.
 * Each source cached on its own: one that fails leaves the others answering.
 *
 * The agendas of the mairies are public information (CRPA, art. L321-1): each event keeps its facts only, at most the
 * first sentence of its text, the name of who published it, a link to its page and the hour it was read. Each says it
 * comes from its commune's site, with that hour (art. L322-1, `site_commune`). Where the site's terms ask for an
 * authorisation, not even the sentence (`faits`) until it is given; where they allow a link to the home page only, a
 * link there (`accueil`). Each source is one line of AGENDAS: taking it out stops its reading, its events, its credit
 * and its coverage at once.
 */
import { de } from "../articles.js";
import type { Bundle, Cache, Cached } from "../cache.js";
import { getBytes, getText, httpUrl, sansIndexPhp, sharedSite, UA_RUNDATA } from "../http.js";
import { inReunion } from "../geo.js";
import { INSEE } from "../places/insee.js";
import { normalize, resolvePlace } from "../places/resolve.js";
import { type SourceInfo, UpstreamError } from "../types.js";
import { communesIn, parseSaintJoseph, strip } from "./avis-eau.js";
import { AVIS_SAINT_JOSEPH, PLANIFIES, planifiees } from "./agendas-planifies.js";
import { CIREST as EST_CIREST } from "../eau/distributeurs.js";
import { annonceEvenement, avisDeService, extrait, lead, monthOf, nommeEvenement, premiere, statusOf, type Statut } from "./agenda-mots.js";
import { SALLES, SOURCE as SALLES_SOURCE, TIMEOUT_MS, tokens } from "./salles.js";
import { SOURCES as SPORT_SOURCES } from "./sport.js";
import { PROPOSITIONS } from "./agenda-propositions.js";
import { CONNECTEURS } from "./agenda-connecteurs.js";
import { AZENDA } from "./agenda-azenda.js";
import { AUTORISATIONS, autorisee, NON_REPRISES } from "./autorisations.js";
import { sansLien } from "../liens.js";

export { communesIn, lead, monthOf, statusOf, type Statut };

export const SOURCES = {
  mairies: {
    id: "agenda_mairies",
    // Named after the mairies read, once AGENDAS is known.
    nom: "Agendas des mairies",
    organisme: "Communes de La Réunion",
    licence: "Information publique (agendas municipaux)",
    attribution: "Villes",
    url: "https://www.mairie-saintpaul.re/evenements/",
  },
  openagenda: {
    id: "openagenda",
    nom: "OpenAgenda : agendas de la CINOR et de l'Office de tourisme intercommunal du Nord",
    organisme: "CINOR, Office de Tourisme Intercommunal du Nord de La Réunion",
    licence: "Licence Ouverte Etalab 2.0",
    attribution: "CINOR, Office de Tourisme Intercommunal du Nord de La Réunion, via OpenAgenda",
    url: "https://openagenda.com/fr/cinor-territoire-du-nord-de-la-reunion",
  },
} satisfies Record<string, SourceInfo>;

/** A commune's agenda as its own source: credited only while its line is in AGENDAS. */
function mairie(id: string, nom: string, url: string, licence = "Information publique (agenda municipal)"): SourceInfo {
  return { id: `agenda_${id}`, nom: `Agenda de la ${nom}`, organisme: nom, licence, attribution: nom, url };
}

/**
 * The clause of Saint-Louis's, Saint-Leu's and La Plaine-des-Palmistes's legal notices (read on 25/10/2026): their
 * information may be reproduced « à des fins d'information et en aucune manière à des fins commerciales ». Saint-Louis
 * and La Plaine-des-Palmistes add « ne pas modifier »: their titles, days and places are kept as they write them.
 */
const REPRISE_INFORMATION = "Reprise autorisée à des fins d'information, sans usage commercial (mentions légales du site)";

/**
 * The licence of a commune's site that writes no condition of reuse (Sainte-Marie, Salazie, as read on 25/10/2026):
 * never said to allow it, only that it writes nothing (wording validated on 25/10).
 */
const SANS_CONDITION = "\u00a0; aucune condition de reprise écrite sur le site";

// The sites are asked who is reading: some answer an unnamed robot with an error page.
// An honest name, with the page that says who reads and why (a commune's site is read as public information since
// 20/11/2026, autorisations.ts « publique »).
const HEADERS = { "User-Agent": UA_RUNDATA };
const FRESH_SECONDS = 3600;
const AHEAD_DAYS = 45;
/** What the tourist office of the East's terms ask to show with what is taken from it. */
export const OTI_EST = "OTI EST REUNION — Droits réservés";

/** One occurrence, in local time: « 2026-10-24T14:00 », or « 2026-10-24 » when the source gives no hour. */
export interface Seance {
  debut: string;
  fin?: string;
}

export interface Evenement {
  /** To recognise the same event published twice. */
  id: string;
  titre: string;
  seances: Seance[];
  lieu?: string;
  commune?: string;
  lon?: number;
  lat?: number;
  prix?: string;
  categories: string[];
  description?: string;
  /**
   * The genres the rest of its text named, beyond its first sentence (« concert » in a programme's third line): for the
   * search only, never shown nor returned. Only the first sentence of a source's text is kept (extrait()).
   */
  themes?: string[];
  /** The children's ages its text gives, in its words (« de 6 mois à 6 ans », « dès 10 ans »): never guessed. */
  age?: string;
  lien: string;
  /** Who publishes it: « Mairie de Saint-Paul », « CINOR ». */
  publie_par: string;
  /** When the source says so; « reporté » keeps the dates the source gives (the new ones, when it has them). */
  statut?: Statut;
  /** When the state comes from the news, not from the organiser (src/providers/agenda-presse.ts): who said it. */
  selon?: { media: string; lien: string; publie: string };
  /** The new day the news gives a postponed event, « 2026-12-05 ». */
  reporte_au?: string;
  /** Where to book, when it is not the event's own page. */
  billetterie?: string;
  /** A call to stallholders or candidates given as its outing (tools/appel.ts): set by the tool, not by the source. */
  appel?: "exposants" | "candidatures";
  /**
   * The championship matches its text lists, the volley league's weekends (`matchsLigue`): for the sport tool, to set
   * beside the FFVB's, never shown nor returned.
   */
  matchs?: MatchLigue[];
  /** When rundata.re read it, in local time: set by the tool from the agenda's copy, not by the source. */
  lu_le?: string;
  /** « site de la commune du Tampon », when it comes from a commune's site: set by the tool from its agenda. */
  site_commune?: string;
  /** « Théâtre Luc Donat », when its agreement asks to name it: set by the tool from its agenda (`credit`). */
  credit?: string;
  /** Its commune's agreement asks its `site_commune` with each event, in the tool too: set by the tool from its agenda. */
  mention?: true;
  /** The source of the agenda it was read from: set by the tool, for the sources of the events it shows. */
  source_agenda?: SourceInfo;
  /**
   * The club that publishes it, and the commune of its address (Sportsregions): for the sport tool, never said as the
   * event's place.
   */
  organisateur?: { nom: string; commune?: string; sport?: string; site?: string };
  /** A session for the club's members (« Jeu libre », a weekly outing): told only to who says they are one. */
  reserve_adherents?: boolean;
  /** Who organises it, as the site's own agenda names them (The Events Calendar): never the town hall that publishes it. */
  organise_par?: string[];
  /**
   * The event's own picture, only from OpenAgenda under the Licence Ouverte 2.0, with its author (the picture's credits,
   * else the agenda that licenses it): for the search engines' box (JSON-LD), never shown on the page.
   */
  image?: { url: string; auteur: string };
  /**
   * Proposed by its organiser on rundata.re (src/providers/agenda-propositions.ts): the day it was, and the contact its
   * author chose to show, if any. Never « checked ».
   */
  propose?: { le: string; contact?: string; /** Read in a press release its organiser sent: the day it came, and the organiser « du … ». */ communique?: { recu_le: string; de: string } };
  /**
   * Read on the platform its association linked to rundata.re (src/providers/agenda-connecteurs.ts): the platform
   * (« HelloAsso »), its last successful reading (local, « 2026-10-24T08:00 »), and whether it did not answer since.
   */
  via?: { plateforme: string; lu: string; sans_reponse?: true };
}

/**
 * A commune's sports programme (« Agenda sportif du 22 au 24 octobre », « Planning des compétitions sportives du 23 au
 * 25 octobre 2026 », L'Étang-Salé's « Compétitions sportives : 06 - 08 novembre » since November 2026): the matches of
 * all its clubs in one document, not an event. Read with its agenda, it is told by the sport tool, not by evenements
 * (tools/sport.ts); a sports event with its own title (a rally, a match) stays.
 */
export const PROGRAMME_SPORTIF = /^(?:(?:le|la|l['’])\s*)?(?:(?:agenda|planning|programme|calendrier)s?\s+(?:sporti(?:f|ve)s?|des\s+(?:comp[ée]titions|manifestations|rencontres|matchs)\s+sportives?)(?![\p{L}])|comp[ée]titions\s+sportives\s*(?::|du\s))/iu;
export const programmeSportif = (e: Pick<Evenement, "titre">) => PROGRAMME_SPORTIF.test(e.titre);

/**
 * Where an agenda keeps its copy: its entry in the bundle of all the agendas (tools/agenda.ts), one read and one write
 * per invocation whatever their number. A `Cache` will do too.
 */
/**
 * `set`: where the scheduled event keeps what a reading gives besides its events (`news`, `aussi`); `peek`: what it kept
 * there at the readings before (Azenda's pages, each read once: agenda-azenda.ts).
 */
export type AgendaStore = Pick<Bundle, "get"> & { set?: Bundle["set"]; peek?: Bundle["peek"] };

// Every agenda's copy in one entry of the cache: one read and at most one write per invocation, whatever their number
// (a read and a write each would take two subrequests per agenda). An isolate looks for another's copies once a minute.
// The data center's cache: those of the agendas read by the questions.
export const BUNDLE = "agendas";
export const BUNDLE_SYNC_SECONDS = 60;
// Those of the agendas read by the scheduled event (`planifie`), in KV: providers/agendas-planifies.ts.
export { PLANIFIES, planifiees };

/** How long the copy of an agenda read by the scheduled event is served: past it, a tournament may have been called off. */
export const PLANIFIE_MAX_AGE_SECONDS = 48 * 3600;

/** How long the copy of this agenda is served: its own `garde`, else PLANIFIE_MAX_AGE_SECONDS. */
export const gardeMs = (agenda: Agenda) => (agenda.garde ?? PLANIFIE_MAX_AGE_SECONDS) * 1000;

/** The copy of an agenda read by the scheduled event, if young enough to be served, with the time it was read. */
export function copiePlanifiee(bundle: Pick<Bundle, "peek">, agenda: Agenda): Cached<Evenement[]> | undefined {
  // One not read until it agrees (src/providers/autorisations.ts): its copy, read before, is not served either.
  if (!autorisee(`agenda:${agenda.id}`)) return undefined;
  const hit = bundle.peek(`agenda:${agenda.id}`);
  return hit && hit.ageMs <= gardeMs(agenda) ? { value: servis(agenda, hit.value as Evenement[]), fetchedAt: new Date(hit.fetchedAt), stale: false } : undefined;
}

/** Beside its copy, when the last reading of an agenda read by the scheduled event failed (tools/agenda.ts). */
export const echecPlanifie = (agenda: Agenda) => `echec:${agenda.id}`;
/** That failure's value when the site answered with no event and the copy was kept: it answered (`nonServie`). */
export const ECHEC_VIDE = "vide";
/**
 * That failure's value when the site answered but its read failed (cache.ts `illisible`): said apart, never as a site
 * that does not answer (01/12/2026). A failure written before (`true`) reads as one that did not answer.
 */
export const ECHEC_ILLISIBLE = "illisible";

/**
 * Why the copy of an agenda read by the scheduled event is not served, to be said rather than nothing (La Réunion's
 * times): its last good reading, when older than its `garde`; without a copy, its last reading that
 * failed (`essai`), or none yet (just put online). Undefined when it is served.
 */
export function nonServie(bundle: Pick<Bundle, "peek">, agenda: Agenda): { depuis: string } | { essai?: string; illisible?: true } | undefined {
  const local = (t: number) => toLocal(new Date(t).toISOString());
  const hit = bundle.peek(`agenda:${agenda.id}`);
  const failed = bundle.peek(echecPlanifie(agenda));
  const unread = failed?.value === ECHEC_ILLISIBLE ? { illisible: true as const } : {};
  if (!hit) return failed ? { essai: local(failed.fetchedAt), ...unread } : {};
  if (hit.ageMs <= gardeMs(agenda)) return undefined;
  // A try that failed after its last good reading: said as one, so that its site is said without answer (tools/agenda.ts
  // `silentOf`). On 24/11/2026, saintjoseph.re, read once on 23/11 at 18:26 and failing since, was said « dernière lecture
  // le 23/11 à 18:26 », and resume_du_jour no longer said that it did not answer. Not a site that answered with nothing
  // (ECHEC_VIDE): it answered.
  return failed && failed.value !== ECHEC_VIDE && failed.fetchedAt > hit.fetchedAt ? { essai: local(failed.fetchedAt), ...unread } : { depuis: local(hit.fetchedAt) };
}

/**
 * When the copy of an agenda read by the scheduled event is still served but its readings failed since (its site down,
 * not one that answered with nothing: ECHEC_VIDE), its last good reading and its last try (La Réunion's times), to be
 * said beside its events: on 28/11/2026 the Département's site answered 503 « en maintenance » from 26/11 at 22:00,
 * and its copy, served for 48 h, was said nowhere as not read again. Undefined otherwise, and when `nonServie` says it.
 */
export function echecDepuis(bundle: Pick<Bundle, "peek">, agenda: Agenda): { lu: string; essai: string; illisible?: true } | undefined {
  const hit = bundle.peek(`agenda:${agenda.id}`);
  const failed = bundle.peek(echecPlanifie(agenda));
  if (!hit || hit.ageMs > gardeMs(agenda) || !failed || failed.value === ECHEC_VIDE || failed.fetchedAt <= hit.fetchedAt) return undefined;
  const local = (t: number) => toLocal(new Date(t).toISOString());
  return { lu: local(hit.fetchedAt), essai: local(failed.fetchedAt), ...(failed.value === ECHEC_ILLISIBLE ? { illisible: true as const } : {}) };
}

/**
 * An agenda's events as they may be shown, from its copy whatever its age: without their sentence (`faits`) nor their
 * price (`sans_prix`), linking to the home page (`accueil`), and none whose link would lead to a site that submits any link to its agreement
 * (src/liens.ts, Saint-Benoît's), since an event is shown with its link; a link that is not the web's (http or https)
 * taken off, as where it is read (`duWeb`). Applied where a copy is served, not where it is read, so that a copy read
 * before its site's terms were known, or before its links were checked, is served as they ask too.
 */
export function servis(agenda: Agenda, events: Evenement[]): Evenement[] {
  const linked = events
    .filter((e) => !sansLien(agenda.accueil ?? e.lien))
    .map((e) => (e.lien && !httpUrl(e.lien) ? { ...e, lien: "" } : e));
  if (!agenda.faits && !agenda.sans_prix && !agenda.accueil) return linked;
  return linked.map((e) => {
    const out = { ...e };
    if (agenda.faits) delete out.description;
    if (agenda.sans_prix) delete out.prix;
    if (agenda.accueil) out.lien = agenda.accueil;
    return out;
  });
}

export interface Agenda {
  id: string;
  nom: string;
  source: SourceInfo;
  /** The site it is read on, when its source reads others too: the host the list of the sites that do not answer names after it. */
  adresse?: string;
  /** The commune of a mairie's agenda, for an event that names no other. */
  commune?: string;
  /** The communes whose agenda this is, when not only `commune` (an intercommunality's): what COVERED is made of. */
  couvre?: string[];
  /** The fetches one reading makes, when more than one: an invocation reads the agendas its subrequests allow. */
  requetes?: number;
  /**
   * Read by the scheduled event only (tools/agenda.ts, `refreshPlanned`), never by a question, its copy kept in KV
   * (PLANIFIES): a question serves it while it is younger than its `garde`, else goes without it.
   */
  planifie?: boolean;
  /** For an agenda read by the scheduled event: the seconds its copy is served, when not PLANIFIE_MAX_AGE_SECONDS. */
  garde?: number;
  /**
   * For an agenda read by the scheduled event: a reading that finds no event replaces the copy, its loader throwing
   * when the page is not read (a mairie's news: its list of articles read, none announcing an event any more).
   */
  videLu?: true;
  /** What is read of the commune when it is not an agenda (a mairie's news): said in the answer for that commune. */
  partiel?: string;
  /** For an agenda read by the scheduled event: the seconds between two readings, when not an hour. */
  relecture?: number;
  /**
   * For an agenda read by the scheduled event, with a `relecture`: read again only in the hour that starts this many
   * seconds after each multiple of its `relecture` (UTC), once, so that it does not fall with the others at 00:00 UTC.
   * Its first reading, with no copy yet, is not held back.
   */
  decalage?: number;
  /**
   * Published by clubs or associations (a league, the clubs' sites, the proposed events), not by a town hall nor a
   * hall: what the counter of /associations counts (web/associations.ts).
   */
  club?: boolean;
  /**
   * Read on its commune's own site: « site de la commune du Tampon », each of its events saying so with the hour it was
   * read, and anything the site's terms ask to show with it (Le Port's « © www.ville-port.re »).
   */
  site_commune?: string;
  /**
   * Its commune's written agreement asks « Source : <site_commune> » with the day read on each event: said in the tool's
   * answer too, not only on the pages (Bras-Panon's of 28/10/2026, L'Étang-Salé's of 06/11/2026).
   */
  mention?: true;
  /**
   * Read with its written agreement, which asks each of its events to name it: « Théâtre Luc Donat », said as
   * « Source : Théâtre Luc Donat (site lu le mardi 27/10 à 10:30) » (src/providers/autorisations.ts).
   */
  credit?: string;
  /** Its site's terms ask for an authorisation to reproduce it: its events keep their facts, without their sentence. */
  faits?: boolean;
  /** Its agreement does not cover the price: its events are shown without it, not even « Gratuit ». */
  sans_prix?: true;
  /** Its site's terms allow a link to its home page only: this page, for each of its events. */
  accueil?: string;
  /** It publishes its clubs' sports programmes (`programmeSportif`), which the tool sport links to: said when not read. */
  programmes?: true;
  /** One `cache.get("agenda:<id>", …)`, nothing else of the cache. */
  load: (cache: AgendaStore, now: Date) => Promise<Cached<Evenement[]>>;
}

const localDay = (now: Date) => new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
/** Any ISO time with its offset → La Réunion's: « 2026-10-28T09:00:00+04:00 » → « 2026-10-28T09:00 ». */
export const toLocal = (iso: string) => new Date(Date.parse(iso) + 4 * 3600_000).toISOString().slice(0, 16);
// NFKC: the posts copied from social networks write in « mathematical » letters (𝗩𝗔𝗖𝗔𝗡𝗖𝗘𝗦, 𝟮𝟰 𝗼𝗰𝘁𝗼𝗯𝗿𝗲).
const clean = (html: string) => strip(html).normalize("NFKC").replace(/\s+/g, " ").trim();

const BARE = new Map(Object.keys(INSEE).map((n) => [normalize(n).replace(/^(le|la|les|l) /, ""), n]));
/** The commune a field names: « TROIS BASSINS », « St Paul », « 97400 Saint-Denis ». */
export function communeOf(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const bare = normalize(text).replace(/\bst\b/g, "saint").replace(/\bste\b/g, "sainte").replace(/^(le|la|les|l) /, "");
  return BARE.get(bare) ?? communesIn(text)[0];
}

// ---------------------------------------------------------------- The Events Calendar (WordPress)

interface TribeEvent {
  id: number;
  title: string;
  description: string;
  url: string;
  all_day: boolean;
  start_date: string;
  end_date: string;
  cost: string;
  categories: { name: string }[];
  venue: { venue?: string; address?: string; city?: string } | unknown[];
  organizer?: { organizer?: string }[] | unknown;
}

/**
 * The hours as the mairie typed them. Saint-Paul's site is set to Paris time (« 08:00:00 », Europe/Paris, for its
 * « Matinées agricoles » at 8 h): its pages show 8h00, so the wall-clock hour is the one to keep, not the UTC one.
 */
const tribeTime = (s: string, allDay: boolean) => (allDay ? s.slice(0, 10) : s.slice(0, 16).replace(" ", "T"));

/** A venue's events away from home are titled after the place: « DKLO > TAN ROUGE ». */
function awayAt(title: string): string | undefined {
  const at = /(?:>|&gt;)\s*([^<>]+)$/.exec(title)?.[1];
  return at ? resolvePlace(at)?.lieu.commune : undefined;
}

/** The organisers the site names, each once; nothing when it names none. */
function organisers(o: TribeEvent["organizer"]): { organise_par?: string[] } {
  const names = Array.isArray(o) ? [...new Set(o.map((x) => clean((x as { organizer?: string })?.organizer ?? "")).filter(Boolean))] : [];
  return names.length ? { organise_par: names } : {};
}

/** A match of the volley league's calendar: « Vendredi 06/11/26 à 20:30 — TGV // VBC SD au gymnase: 12 ÈME KM ». */
export interface MatchLigue {
  /** The pool, as the league and the FFVB name it: « R1F », « 2MA ». */
  poule: string;
  /** Local, « 2026-11-06T20:30 ». */
  date: string;
  domicile: string;
  exterieur: string;
  gymnase?: string;
}

const JOURS = "(?:Lundi|Mardi|Mercredi|Jeudi|Vendredi|Samedi|Dimanche)";
// A pool's heading, « R1F Journée 05 », « 2MA Journée 02 »; a second « Journée 05 » under the same pool has none.
const POULE = /(?:^|\s)(R?\d[FM][AB]?) Journ[ée]e\b/g;
const MATCH = new RegExp(`${JOURS} (\\d\\d)/(\\d\\d)/(\\d\\d) à (\\d\\d):(\\d\\d) [—–-] (.+?) // (.+?) au gymnase ?: (.+?)(?= ${JOURS} \\d\\d/| Journ[ée]e\\b| R?\\d[FM][AB]? Journ|$)`, "g");

/** The matches the league's text of a weekend lists, each under its pool; none in another text. */
export function matchsLigue(text: string): MatchLigue[] {
  const heads = [...text.matchAll(POULE)].map((m) => ({ at: m.index!, poule: m[1] }));
  if (!heads.length) return [];
  return [...text.matchAll(MATCH)].flatMap((m) => {
    const poule = heads.filter((h) => h.at < m.index!).pop()?.poule;
    return poule ? [{ poule, date: `20${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}`, domicile: m[6].trim(), exterieur: m[7].trim(), gymnase: m[8].trim() || undefined }] : [];
  });
}

/**
 * The venue an event's text names at its head, when the site's field is empty: « Jeudi 05 novanm à 20h Théâtre des Sables
 * (L'Étang-Salé) » (Le Séchoir, 04/11/2026: a show of its partner placed at Le Séchoir, Saint-Leu, by default). Only
 * with an hour before it and a commune in the brackets.
 */
export function lieuDit(description: string): { lieu: string; commune: string } | undefined {
  const m = /(?:^|\s)à \d{1,2}h(?:\d\d)? ([^()]{3,60}?) \(([^()]{3,40})\)/.exec(description.slice(0, 200));
  const c = m ? communeOf(m[2]) : undefined;
  return m && c ? { lieu: m[1].trim(), commune: c } : undefined;
}

export function parseTribe(body: { events: TribeEvent[] }, nom: string, commune: string | undefined, home?: string): Evenement[] {
  // A venue's school performances (« Scolaires ») are not open to the public.
  return body.events.filter((e) => !e.categories.some((c) => /^scolaires?$/i.test(c.name.trim()))).map((e) => {
    const venue = Array.isArray(e.venue) ? {} : (e.venue as { venue?: string; address?: string; city?: string; geo_lat?: number | string; geo_lng?: number | string });
    // The venue's position, when the site gives one (a number or a text, nothing outside the island).
    const lat = Number(venue.geo_lat ?? NaN), lon = Number(venue.geo_lng ?? NaN);
    const debut = tribeTime(e.start_date, e.all_day);
    const fin = tribeTime(e.end_date, e.all_day);
    // Without the page builder's shortcodes some sites leave in the text (« [et_pb_section …] »), the last one often
    // cut short by the source.
    const description = clean(e.description).replace(/\[\/?[a-z][\w-]*(?:\s[^\]]*)?(?:\]|$)/g, " ").replace(/\s+/g, " ").trim();
    const statut = statusOf(clean(e.title), description);
    const matchs = matchsLigue(description);
    const own = [venue.venue, venue.address].map((x) => x && clean(x)).filter(Boolean).join(", ");
    // No venue in its field: the one its text names, before the site's own hall.
    const said = own ? undefined : lieuDit(description);
    return {
      ...(statut ? { statut } : {}),
      id: `${nom}:${e.id}`,
      titre: clean(e.title),
      seances: [{ debut, fin: fin !== debut ? fin : undefined }],
      lieu: own || said?.lieu || home,
      commune: communeOf(venue.city) ?? said?.commune ?? awayAt(e.title) ?? commune,
      ...(inReunion(lon, lat) ? { lon, lat } : {}),
      prix: clean(e.cost ?? "") || undefined,
      ...organisers(e.organizer),
      categories: e.categories.map((c) => clean(c.name)),
      ...extrait(description),
      ...(matchs.length ? { matchs } : {}),
      lien: duWeb(e.url),
      publie_par: nom,
    };
  });
}

/**
 * The events of a WordPress agenda (The Events Calendar) ending today or later, up to AHEAD_DAYS: `ends_after` the day
 * before today, La Réunion's. The API rounds `ends_after` to 23:59:59 of the day it is given and ignores the time
 * (the site echoes `ends_after=2026-11-05 23:59:59` for `2026-11-05 10:05:00`), which misled #791: with today's date
 * and time, a show ending tonight was left out (Bouches Cousues, 05/11 20:00). The day before keeps it, and keeps an
 * event begun before today (`start_date` left out the volley league's championships from 04/11 18:00 to 07/11 23:00
 * from 05/11 on). A session already over today comes back as with `start_date`: the tools leave it out (`inPeriod`).
 */
export function tribeUrl(site: string, now: Date): string {
  const veille = addDays(localDay(now), -1);
  return `${site}/wp-json/tribe/events/v1/events?ends_after=${veille}&end_date=${addDays(localDay(now), AHEAD_DAYS)}&per_page=50`;
}

/**
 * `ical`: the agenda's page, whose The Events Calendar export (`?ical=1`) is read when the site's API answers 404 while
 * its page still shows the events. The API is the one read first, as long as it may come back: it gives the events
 * begun before today and the venues' positions, the export does not. `seul`: the export alone, for an agenda whose
 * API has been gone long enough that asking it first only adds a read to each, its 404 then the export, one after the
 * other; set back by hand if the API comes back.
 */
export function tribe(id: string, nom: string, site: string, commune: string | undefined, source: SourceInfo = SOURCES.mairies, home?: string, ical?: { page: string; seul?: true }): Agenda {
  const exporte = async (now: Date) => parseIcs(await getBytes(source.id, `${ical!.page}?ical=1`, TIMEOUT_MS, HEADERS), nom, ical!.page, now, commune);
  return {
    id,
    nom,
    source,
    commune,
    adresse: site,
    load: (cache, now) =>
      cache.get(`agenda:${id}`, FRESH_SECONDS, async () => {
        if (ical?.seul) return exporte(now);
        try {
          return parseTribe(JSON.parse(await getText(source.id, tribeUrl(site, now), TIMEOUT_MS, HEADERS)), nom, commune, home);
        } catch (err) {
          if (!ical || !(err instanceof UpstreamError && err.status === 404)) throw err;
          const events = await exporte(now);
          console.log(`source ${source.id} (${id}) : API des événements en 404, export iCal lu (${events.length} événements)`);
          return events;
        }
      }),
  };
}

// ---------------------------------------------------------------- OpenAgenda

interface OaEvent {
  uid: number;
  title: Record<string, string>;
  description?: Record<string, string>;
  conditions?: Record<string, string> | null;
  keywords?: Record<string, string[]> | null;
  timings: { begin: string; end: string }[];
  location?: { name?: string; address?: string; city?: string; latitude?: number; longitude?: number } | null;
  canonicalUrl: string;
  /** 1 scheduled, 2 rescheduled, 3 moved online, 4 postponed, 5 full, 6 cancelled. */
  status?: number;
  image?: { base?: string; filename?: string } | null;
  imageCredits?: string | null;
  rights?: { license?: { id?: string }; licensor?: { name?: string } } | null;
}

/** The event's picture when its rights are the Licence Ouverte 2.0, with its credits or else its licensor as author. */
function oaImage(e: OaEvent): { image?: { url: string; auteur: string } } {
  const url = e.image?.base && e.image.filename ? httpUrl(`${e.image.base}${e.image.filename}`) : undefined;
  const auteur = clean(e.imageCredits ?? "") || clean(e.rights?.licensor?.name ?? "");
  return url && auteur && e.rights?.license?.id === "etalab-2.0" ? { image: { url, auteur } } : {};
}

const fr = (m: Record<string, string> | null | undefined) => (m ? m.fr ?? Object.values(m)[0] : undefined);
// The « conditions » field holds a price, a booking, or any other note: only the first two are a price.
const PRICE = /€|eur\b|gratuit|tarif|entr[ée]e|libre|inscri|r[ée]serv|payant/i;

const OA_STATUS: Record<number, Statut> = { 4: "reporté", 5: "complet", 6: "annulé" };

/**
 * An event's page on openagenda.com at its French address: the export gives /<agenda>/events/<id>, which answers 307
 * to /fr/<agenda>/events/<id> (the sitemap's outgoing links, 24/11/2026). A page in a language already
 * is left as it is.
 */
/**
 * An event's link as a source gives it, only when it is the web's (http or https), resolved against `base` when given;
 * "" otherwise (« javascript: », « data: »): the event is then shown without a link, as one a club proposes without
 * one. The pages check it again (web/html.ts `href`).
 */
const duWeb = (lien: string | undefined, base?: string): string => httpUrl(lien, base) ?? "";

const oaLien = (u: string) => u.replace(/^https:\/\/openagenda\.com\/(?![a-z]{2}\/)/, "https://openagenda.com/fr/");

export function parseOpenAgenda(body: { events: OaEvent[] }, nom: string): Evenement[] {
  return body.events.map((e) => {
    const l = e.location ?? {};
    const statut = (e.status && OA_STATUS[e.status]) || statusOf(clean(fr(e.title) ?? ""));
    return {
      ...(statut ? { statut } : {}),
      id: `openagenda:${e.uid}`,
      titre: clean(fr(e.title) ?? ""),
      seances: e.timings.map((t) => ({ debut: toLocal(t.begin), fin: toLocal(t.end) })),
      lieu: [l.name, l.address].filter(Boolean).join(", ") || undefined,
      commune: communeOf(l.city) ?? communeOf(l.address),
      lon: l.longitude ?? undefined,
      lat: l.latitude ?? undefined,
      prix: PRICE.test(fr(e.conditions) ?? "") ? clean(fr(e.conditions)!) : undefined,
      categories: (e.keywords?.fr ?? []).slice(0, 5),
      ...extrait(clean(fr(e.description) ?? "")),
      lien: duWeb(oaLien(e.canonicalUrl)),
      publie_par: nom,
      ...oaImage(e),
    };
  });
}

function openAgenda(id: string, nom: string, uid: number, couvre: string[], source: SourceInfo = SOURCES.openagenda): Agenda {
  return {
    id,
    nom,
    source,
    couvre,
    load: (cache) =>
      cache.get(`agenda:${id}`, FRESH_SECONDS, async () => {
        // The public export of the agenda's page, without a key (the v2 API needs one).
        const url = `https://openagenda.com/agendas/${uid}/events.v2.json?relative%5B%5D=current&relative%5B%5D=upcoming&size=100`;
        return parseOpenAgenda(JSON.parse(await getText(SOURCES.openagenda.id, url, TIMEOUT_MS, HEADERS)), nom);
      }),
  };
}

/**
 * The Ville de Saint-Denis's own agenda on OpenAgenda (« Médiathèque et bibliothèques de la Ville de Saint-Denis de la
 * Réunion », marked official), its site saintdenis.re refusing our reads: never read there by any other means. Empty
 * when added (30/11/2026: no event, past or to come): credited as read, its silence never said to be the Ville's, since
 * its site is not read. Licence Ouverte 2.0 (OpenAgenda's terms for a public agenda), its source named.
 */
export const SAINT_DENIS_OPENAGENDA: Agenda = { commune: "Saint-Denis", ...openAgenda("saint_denis_openagenda", "Ville de Saint-Denis, via OpenAgenda", 88167337, ["Saint-Denis"], {
  id: "agenda_saint_denis_openagenda",
  nom: "Agenda de la Ville de Saint-Denis sur OpenAgenda",
  organisme: "Ville de Saint-Denis",
  licence: "Licence Ouverte Etalab 2.0",
  attribution: "Ville de Saint-Denis, via OpenAgenda",
  url: "https://openagenda.com/fr/mediatheque-bibliotheques-st-denis-reunion",
}) };

// ---------------------------------------------------------------- RSS with the dates in the text

const MONTH = "(janv(?:ier)?|janvi[eé]|f[eé]v(?:rier)?|f[eé]vri[eé]|mars|avr(?:il)?|mai|juin|zuin|juil(?:let)?|zuiy[eé]|ao[uû]t|sept(?:embre)?|sektanm|septanm|oct(?:obre)?|oktob|nov(?:embre)?|novanm|d[eé]c(?:embre)?|d[eé]sanm)\\.?";
const DAY = "(\\d{1,2})(?:er)?";
const WEEKDAY = "(?:(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\\s+)?";
const YEAR = "(?:\\s+(20\\d\\d))?";
// « du 5 au 10 octobre 2026 », « 2 au 22 décembre », « 14-15 novembre », « du 30 octobre au 2 novembre »
const RANGE = new RegExp(`${WEEKDAY}${DAY}(?:\\s+${MONTH}${YEAR})?\\s*(?:au|-|–)\\s*${WEEKDAY}${DAY}\\s+${MONTH}${YEAR}`, "iu");
// « les 5, 12, 19 et 26 octobre 2026 », « 19 et 20 désanm », « vendredi 18 et samedi 19 septembre »
const LIST = new RegExp(`${DAY}((?:\\s*,\\s*\\d{1,2})*)\\s+et\\s+${WEEKDAY}${DAY}\\s+${MONTH}${YEAR}`, "iu");
// « mercredi 28 octobre 2026 »
const SINGLE = new RegExp(`${WEEKDAY}${DAY}\\s+${MONTH}${YEAR}`, "iu");
// « Octobre 2026 »: the whole month
const MONTH_ONLY = new RegExp(`^${MONTH}\\s+(20\\d\\d)\\b`, "iu");
// « de 6h à 14h », « De 9h00 à 16h00 », « 18h-23h »
const HOURS = /\b(\d{1,2})\s?h\s?(\d\d)?\s*(?:à|a|-|–)\s*(\d{1,2})\s?h\s?(\d\d)?/iu;
/** A start time alone, after its day: « à partir de 8h », « dès 19h30 », « à 20h » (Le Tampon, 24/11/2026). */
const START = /(?<!\p{L})(?:à partir de|dès|à)\s+(\d{1,2})\s?h\s?(\d\d)?(?![\d\p{L}])/iu;

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/**
 * The days a text announces, from its first date phrase. A date without its year is the next one after the item's
 * publication (an agenda announces what comes); the hours, when the text gives one span, apply to each day.
 */
export function datesIn(text: string, published: Date): Seance[] {
  const pub = localDay(published);
  const year = (m: number, d: number, y?: string) => {
    if (y) return Number(y);
    const py = Number(pub.slice(0, 4));
    // Published in late December about « 3 janvier »: next year. Two months of slack for a late post. Read in January
    // about « 31 décembre », the one just past: last year (a page that still lists it gave 31/12/2027).
    const day = iso(py, m, d);
    return day < addDays(pub, -60) ? py + 1 : day > addDays(pub, 300) ? py - 1 : py;
  };
  const hits = [
    { re: RANGE, kind: "range" },
    { re: LIST, kind: "list" },
    { re: SINGLE, kind: "single" },
    { re: MONTH_ONLY, kind: "month" },
  ].map((p) => ({ ...p, m: p.re.exec(text) })).filter((p) => p.m) as { re: RegExp; kind: string; m: RegExpExecArray }[];
  if (!hits.length) return [];
  hits.sort((x, y) => x.m.index - y.m.index || y.m[0].length - x.m[0].length);
  const { kind, m } = hits[0];
  let days: Seance[] = [];
  if (kind === "range") {
    const m2 = monthOf(m[5].toLowerCase())!;
    const m1 = m[2] ? monthOf(m[2].toLowerCase())! : m2;
    const y2 = year(m2, Number(m[4]), m[6]);
    const y1 = m[3] ? Number(m[3]) : m1 > m2 ? y2 - 1 : y2;
    days = [{ debut: iso(y1, m1, Number(m[1])), fin: iso(y2, m2, Number(m[4])) }];
  } else if (kind === "list") {
    const mo = monthOf(m[4].toLowerCase())!;
    const nums = [m[1], ...(m[2].match(/\d{1,2}/g) ?? []), m[3]].map(Number);
    const y = year(mo, nums[0], m[5]);
    days = nums.map((d) => ({ debut: iso(y, mo, d) }));
  } else if (kind === "single") {
    const mo = monthOf(m[2].toLowerCase())!;
    days = [{ debut: iso(year(mo, Number(m[1]), m[3]), mo, Number(m[1])) }];
  } else {
    const mo = monthOf(m[1].toLowerCase())!;
    const y = Number(m[2]);
    days = [{ debut: iso(y, mo, 1), fin: iso(y, mo, lastDay(y, mo)) }];
  }
  if (days.some((d) => Number(d.debut.slice(8, 10)) > lastDay(Number(d.debut.slice(0, 4)), Number(d.debut.slice(5, 7))))) return [];
  const after = text.slice(m.index, m.index + 400);
  const hm = (hh: string, mm?: string) => `${hh.padStart(2, "0")}:${mm ?? "00"}`;
  const h = HOURS.exec(after);
  if (h && days.every((d) => !d.fin) && Number(h[1]) < 24 && Number(h[3]) < 24) {
    days = days.map((d) => ({ debut: `${d.debut}T${hm(h[1], h[2])}`, fin: `${d.debut}T${hm(h[3], h[4])}` }));
  } else if (!h && days.every((d) => !d.fin)) {
    // No span: a start time alone, the first one after the day; two sites at 8h and 9h give 8h, the earliest said.
    const st = START.exec(after);
    if (st && Number(st[1]) < 24 && Number(st[2] ?? 0) < 60) days = days.map((d) => ({ debut: `${d.debut}T${hm(st[1], st[2])}` }));
  }
  return days;
}

const STAMP = /^\d{1,2}\s\p{L}+\s20\d\d\s\d\d:\d\d\s*/u;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const tag = (item: string, t: string) => new RegExp(`<${t}>([\\s\\S]*?)</${t}>`).exec(item)?.[1]?.replace(/^<!\[CDATA\[|\]\]>$/g, "").trim() ?? "";

export function parseRss(xml: string, nom: string, commune: string, first = false): Evenement[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, item]) => {
    const titre = clean(tag(item, "title"));
    // WordPress closes each excerpt with « L'article X est apparu en premier sur Le Tampon. »
    const full = clean(tag(item, "description")).replace(/\s*\[…\]\s*L.article .*$/u, " […]").trim();
    // A commune's own feed: without what comes before its text, the hour of its posting (iCagenda, « 24 Octobre 2026
    // 09:20 »), a label (« EVENEMENT », Drupal's « Texte de l'article ») or the title again.
    const texte = first ? full.replace(STAMP, "").replace(/^(?:[ÉE]V[ÉE]NEMENT\s+)?/iu, "").replace(new RegExp(`^${escapeRe(titre)}\\s*(?:Texte de l'article\\s*)?`, "u"), "") : full;
    const published = new Date(tag(item, "pubDate"));
    // An excerpt cut before its day (« un marché de Noël qui se tiendra… […] », Saint-André, 21/11/2026): the day in
    // the post's whole text, which WordPress gives in content:encoded; the excerpt stays what is shown.
    const whole = () => clean(tag(item, "content:encoded"));
    let seances = datesIn(titre, published).length ? datesIn(`${titre} ${texte}`, published)
      : datesIn(texte, published).length ? datesIn(texte, published) : datesIn(whole(), published);
    if (!seances.length) return [];
    // The excerpt gives the day without its hour (Le Tampon's, cut before « à partir de 8h », 24/11/2026): the hour of
    // that same day in the whole text. Its day stays the excerpt's: another day there is not taken.
    // The day said again lower in the text, the hour after it (Le Tampon's « le samedi 28 novembre 2026, sur deux
    // sites… à partir de 8h », 575 characters after the day at its head, 25/11/2026): each mention of a day read in turn.
    if (seances.every((x) => x.debut.length === 10 && !x.fin)) {
      const days = seances.map((x) => x.debut).join();
      const w = whole();
      const starts = [0, ...[...w.matchAll(new RegExp(SINGLE.source, "giu"))].map((x) => x.index).filter((i) => i > 0)];
      for (const i of starts) {
        const avec = datesIn(w.slice(i), published);
        if (avec.length && avec.map((x) => x.debut.slice(0, 10)).join() === days && avec[0].debut.length > 10) {
          seances = avec;
          break;
        }
      }
    }
    const lien = duWeb(clean(tag(item, "link")));
    const statut = statusOf(titre, texte);
    return [{
      ...(statut ? { statut } : {}),
      id: lien,
      titre: titre.replace(new RegExp(`^${DAY}[^:]{0,40}:\\s*`, "u"), ""),
      seances,
      commune,
      categories: [],
      ...extrait(texte),
      lien,
      publie_par: nom,
    }];
  });
}

/** `source`: a commune's own (mairie()), credited apart from the other mairies. */
function rss(id: string, nom: string, url: string, commune: string, source?: SourceInfo): Agenda {
  const from = source ?? SOURCES.mairies;
  return {
    id,
    nom,
    source: from,
    commune,
    adresse: url,
    load: (cache) => cache.get(`agenda:${id}`, FRESH_SECONDS, async () => parseRss(await getText(from.id, url, TIMEOUT_MS, HEADERS), nom, commune, !!source)),
  };
}

// ---------------------------------------------------------------- A mairie's news (WordPress, SPIP)

/**
 * A mairie with no agenda that announces some of its events in its news. An article is an event only when its title
 * (a feed's: its title or its first sentence) gives the event's day, today or later, and announces an event rather than
 * a service (annonceEvenement); anything else is left out, never guessed: an article whose day cannot be read is no
 * event. What comes of it is small municipal events, not an agenda (`partiel`). `annonce`: the sentence that gives the
 * day names the event when the title does not (« Noël en GRAND à Saint-Pierre », its « Spectacles » in its programme);
 * a title that is a service's notice is still left out.
 */
function newsEvent(titre: string, texte: string, dated: string, lien: string, published: Date, now: Date, nom: string, commune: string, annonce = false): Evenement[] {
  if (!annonceEvenement(titre) && !(annonce && !avisDeService(titre))) return [];
  const today = localDay(now);
  const seances = datesIn(dated, published).filter((s) => (s.fin ?? s.debut).slice(0, 10) >= today);
  if (!seances.length) return [];
  const statut = statusOf(titre, texte);
  return [{ ...(statut ? { statut } : {}), id: lien, titre, seances, commune, categories: [], ...extrait(texte), lien, publie_par: nom }];
}

interface WpPost { date: string; link: string; title: { rendered: string }; excerpt?: { rendered: string } }

/** WordPress posts: the day in the title (« … le 25 octobre », « … le 28 octobre 2026 »). */
export function parseWpNews(posts: WpPost[], nom: string, commune: string, now: Date): Evenement[] {
  return posts.flatMap((p) => {
    const titre = clean(p.title.rendered);
    // WordPress dates a post in the site's time (La Réunion's here), without an offset.
    return newsEvent(titre, clean(p.excerpt?.rendered ?? "").replace(/\s*\[(?:…|&hellip;)\]\s*$/u, ""), titre, duWeb(p.link), new Date(`${p.date}+04:00`), now, nom, commune);
  });
}

/** A SPIP feed: the day in the title or in the first sentence (« Du 7 au 11 novembre 2026, … »). */
export function parseSpipNews(xml: string, nom: string, commune: string, now: Date): Evenement[] {
  return [...xml.matchAll(/<item[^>]*>([\s\S]*?)<\/item>/g)].flatMap(([, item]) => {
    const titre = clean(tag(item, "title"));
    const texte = clean(tag(item, "description"));
    const published = new Date(tag(item, "dc:date") || tag(item, "pubDate"));
    return newsEvent(titre, texte, `${titre} ${premiere(texte)}`, clean(tag(item, "link")), published, now, nom, commune);
  });
}

/**
 * A Drupal site's news feed (Saint-Pierre's /rss.xml): each item's text starts with the node's title, its author's login
 * and the hour it was posted (« mar 17/11/2026 - 11:14 »), fields the theme puts before the body; without them, its
 * first sentence is the article's, where an announcement gives its day.
 */
export function parseDrupalNews(xml: string, nom: string, commune: string, now: Date): Evenement[] {
  return [...xml.matchAll(/<item[^>]*>([\s\S]*?)<\/item>/g)].flatMap(([, item]) => {
    const titre = clean(tag(item, "title"));
    const html = tag(item, "description").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&")
      .replace(/<span class="field field--name-(?:title|uid|created)\b[\s\S]*?<\/span>\s*(?:<\/span>)?/g, "");
    // The text without the node's dates, said as data below.
    const texte = clean(html.replace(/<div class="field field--name-field-(?:start|end)-date\b[\s\S]*?<\/div>/g, ""));
    const lien = duWeb(clean(tag(item, "link")));
    // An event's node gives its start, local (« 2026-11-06T18:00:00 »), and its end, in UTC in its <time>: as data.
    const start = /field--name-field-start-date[^>]*>\s*(?:<time datetime=")?(\d{4}-\d\d-\d\dT\d\d:\d\d)/.exec(html)?.[1];
    const endUtc = /field--name-field-end-date[\s\S]*?<time datetime="(\d{4}-\d\d-\d\dT\d\d:\d\d):\d\dZ"/.exec(html)?.[1];
    if (start) {
      const fin = endUtc ? new Date(Date.parse(`${endUtc}:00Z`) + 4 * 3600_000).toISOString().slice(0, 16) : undefined;
      const local = (x: string) => (x.endsWith("T00:00") ? x.slice(0, 10) : x);
      // An end before its start is the site's slip (« lun 19/01/2026 » for an event of 19/12/2026): its start alone.
      const seance = { debut: local(start), ...(fin && fin > start ? { fin: local(fin) } : {}) };
      if ((seance.fin ?? seance.debut).slice(0, 10) < localDay(now)) return [];
      const statut = statusOf(titre, texte);
      return [{ ...(statut ? { statut } : {}), id: lien, titre, seances: [seance], commune, categories: [], ...extrait(texte), lien, publie_par: nom }];
    }
    const published = new Date(tag(item, "pubDate"));
    // The day in its title or its first sentence, else in a sentence lower (« Rendez-vous ce samedi 19 décembre au stade
    // de football de Ligne Paradis. », the third, 14/12/2026). That sentence may name the event and its place.
    // A day said lower is an event's only when it is not a deadline (« Date limite de participation : 12 novembre 2026. »,
    // a questionnaire's) nor before the article (« Ce mercredi 28 octobre, a eu lieu l'inauguration », a report).
    const phrase = [premiere(texte), ...texte.split(/(?<=[.!?…])\s+/u)].find((p) => datesIn(p, published).length) ?? "";
    const enTete = datesIn(`${titre} ${premiere(texte)}`, published).length > 0;
    if (!enTete && (DELAI.test(phrase) || datesIn(phrase, published).every((x) => (x.fin ?? x.debut).slice(0, 10) < localDay(published)))) return [];
    // The sentence names the event; a service it says is judged from its day on (« Le programme détaillé sera
    // communiqué prochainement Dimanche 20 décembre 2026, la Ville de Saint-Pierre commémorera… », one sentence).
    const annonce = nommeEvenement(phrase) && !avisDeService(phrase.slice(jourIndex(phrase)));
    const lieu = lieuAnnonce(phrase.slice(jourIndex(phrase)));
    return newsEvent(titre, texte, enTete ? `${titre} ${premiere(texte)}` : phrase, lien, published, now, nom, commune, annonce)
      .map((e) => (lieu ? { ...e, lieu } : e));
  });
}

const DELAI = /date limite|jusqu['’]au|au plus tard|avant le(?![\p{L}])/iu;
/** Where a text's first date phrase starts, or 0. */
function jourIndex(text: string): number {
  const at = Math.min(...[RANGE, LIST, SINGLE].map((re) => re.exec(text)?.index ?? Infinity));
  return Number.isFinite(at) ? at : 0;
}

/**
 * The place an announcement's sentence gives, by its kind (« sur le site de Salahin, à la Ravine Blanche », « au stade de
 * football de Ligne Paradis »), with the district said after it; nothing when it says none of these, never guessed.
 */
const LIEU_ANNONCE = /(?<![\p{L}])(?:sur le|aux?|à la|à l['’]|dans le)\s+((?:sites?|stade|parc|jardins?|gymnase|plage|salle|théâtre|kiosque|front de mer|complexe|médiathèque|case|place)(?![\p{L}])[^.,;!?]{0,60}?)(?=\s*[.,;!?]|$)(?:,\s*(?:à la|au|à l['’]|à)\s+([^.,;!?]{2,40}))?/iu;
export function lieuAnnonce(phrase: string): string | undefined {
  const m = LIEU_ANNONCE.exec(phrase);
  if (!m) return undefined;
  const lieu = [m[1], m[2]].filter(Boolean).map((x) => x!.trim()).join(", ");
  return lieu.charAt(0).toUpperCase() + lieu.slice(1);
}

/**
 * Salazie's site lists its categories « Agenda » and « Actualités » as pages: its feeds lead back to them and its
 * robots.txt forbids /wp-json/. Each post is a loop item: its id, its title, its excerpt. Its page is `?p=<id>`, which
 * the site sends on to the post.
 */
export function salazieItems(html: string): { id: string; titre: string; texte: string; lien: string }[] {
  return html.split(/(?=<div[^>]*\be-loop-item\b)/).filter((part) => part.startsWith("<div")).flatMap((item) => {
    const id = /\bpost-(\d+)\b/.exec(item)?.[1];
    const titre = /<h1[^>]*elementor-heading-title[^>]*>([\s\S]*?)<\/h1>/.exec(item)?.[1];
    if (!id || !titre) return [];
    const texte = /theme-post-excerpt\.default">([\s\S]*?)<\/div>/.exec(item)?.[1] ?? "";
    return [{ id, titre: clean(titre), texte: clean(texte).replace(/\s*\[(?:…|&hellip;)\]\s*$/u, ""), lien: `${SALAZIE}/?p=${id}` }];
  });
}

/** Salazie's « Agenda »: the day as data, « Date de l'événement: 14/11/22 », today or later. */
export function parseSalazie(html: string, now: Date): Evenement[] {
  const today = localDay(now);
  return salazieItems(html).flatMap((it) => {
    const d = /Date de l[’']événement\s*:\s*(\d{1,2})\/(\d{1,2})\/(\d{2}(?:\d{2})?)/u.exec(it.texte);
    if (!d) return [];
    const debut = `${d[3].length === 2 ? `20${d[3]}` : d[3]}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}`;
    if (debut < today) return [];
    const texte = it.texte.slice(d.index + d[0].length).trim();
    const statut = statusOf(it.titre, texte);
    return [{ ...(statut ? { statut } : {}), id: it.lien, titre: it.titre, seances: [{ debut }], commune: "Salazie", categories: [], ...extrait(texte), lien: it.lien, publie_par: "Ville de Salazie" }];
  });
}

/**
 * Salazie's « Actualités »: an event only when its title or its first sentence gives its day (newsEvent). Its page dates
 * no post: a day without its year is not placed in one (an epoch's publication puts it in the past), never guessed.
 */
export function parseSalazieNews(html: string, now: Date): Evenement[] {
  return salazieItems(html).flatMap((it) => newsEvent(it.titre, it.texte, `${it.titre} ${premiere(it.texte)}`, it.lien, new Date(0), now, "Ville de Salazie", "Salazie"));
}

/**
 * A mairie's news, read again every hour: its copy is served an hour and fifty minutes, not 48 hours, so that an article
 * changed or taken off its site is so here within two hours, or its site said silent (asked by the mairie of Cilaos,
 * 26/10/2026). The list of its articles read, an empty reading is one: the last article announcing an event taken off.
 */
export const NEWS_GARDE_SECONDS = 110 * 60;

/** Whether a page of news is its list of articles: WordPress's JSON, a feed, Salazie's loop of posts. */
export const listeLue = (body: string) => /^\s*\[/.test(body) || /<(?:rss|feed)\b/.test(body) || /\be-loop-item\b/.test(body);

/** `aussi`: a second parse of the same reading, kept under `cle` in the store (Saint-Joseph's water notices, 27/11/2026). */
function news(id: string, nom: string, site: string, url: string, commune: string, parse: (body: string, now: Date) => Evenement[], licence = "Information publique (actualités municipales)", aussi?: { cle: string; lire: (body: string) => unknown }): Agenda {
  const source: SourceInfo = {
    id: `actus_${id}`,
    nom: `Actualités de la ${nom} (événements annoncés)`,
    organisme: nom,
    licence,
    attribution: nom,
    url: site,
  };
  return {
    id,
    nom,
    source,
    commune,
    planifie: true,
    garde: NEWS_GARDE_SECONDS,
    videLu: true,
    partiel: `seuls les événements annoncés dans les actualités de la ${nom} sont lus, ce n'est pas un agenda complet`,
    load: (cache, now) => cache.get(`agenda:${id}`, FRESH_SECONDS, async () => {
      const body = await getText(source.id, url, TIMEOUT_MS, HEADERS);
      if (!listeLue(body)) throw new Error("liste des articles illisible");
      if (aussi) cache.set?.(aussi.cle, aussi.lire(body));
      return parse(body, now);
    }),
  };
}

const WP_NEWS = "/wp-json/wp/v2/posts?per_page=20&_fields=date,link,title,excerpt";
const SALAZIE = "https://ville-salazie.fr";
export const ACTUS_MAIRIES: Agenda[] = [
  { ...news("saint_philippe", "Mairie de Saint-Philippe", "https://saintphilippe.re/", `https://saintphilippe.re${WP_NEWS}`, "Saint-Philippe",
    (body, now) => parseWpNews(JSON.parse(body), "Mairie de Saint-Philippe", "Saint-Philippe", now)), site_commune: "site de la commune de Saint-Philippe", faits: true },
  // Its category « Actualité » (17): the others are notices.
  { ...news("cilaos", "Ville de Cilaos", "https://ville-cilaos.fr/", `https://ville-cilaos.fr${WP_NEWS}&categories=17`, "Cilaos",
    (body, now) => parseWpNews(JSON.parse(body), "Ville de Cilaos", "Cilaos", now)), site_commune: "site de la commune de Cilaos", faits: true },
  // Its feed of articles; not `?page=ical`, whose dates are the articles' publication, not events.
  // Read once an hour for its news and for the water's notices it posts too (providers/agendas-planifies.ts).
  { ...news("saint_joseph", "Ville de Saint-Joseph", "https://saintjoseph.re/", "https://saintjoseph.re/spip.php?page=backend", "Saint-Joseph",
    (body, now) => parseSpipNews(body, "Ville de Saint-Joseph", "Saint-Joseph", now), undefined, { cle: AVIS_SAINT_JOSEPH, lire: parseSaintJoseph }), site_commune: "site de la commune de Saint-Joseph", faits: true },
  // Saint-Denis and Saint-Pierre: the commune's public information (autorisations.ts « publique », 20/11/2026); no
  // agenda on either site. Saint-Denis's SPIP feed (« À la une »); Saint-Pierre's Drupal feed, whose events give their
  // start and end as data (parseDrupalNews).
  // One request an hour each, by the scheduled event (BUDGET.md: worst event 401 of 550 subrequests); the facts only.
  { ...news("saint_denis", "Ville de Saint-Denis", "https://www.saintdenis.re/", "https://www.saintdenis.re/spip.php?page=backend", "Saint-Denis",
    (body, now) => parseSpipNews(body, "Ville de Saint-Denis", "Saint-Denis", now)), site_commune: "site de la commune de Saint-Denis", faits: true },
  { ...news("saint_pierre", "Mairie de Saint-Pierre", "https://www.saintpierre.re/", "https://www.saintpierre.re/rss.xml", "Saint-Pierre",
    (body, now) => parseDrupalNews(body, "Mairie de Saint-Pierre", "Saint-Pierre", now)), site_commune: "site de la commune de Saint-Pierre", faits: true },
  // Its news (Joomla), apart from its agenda (« saint_louis »): the events it announces there, such as the associations'
  // forum. A feed of the same shape as SPIP's.
  { ...news("saint_louis_actus", "Ville de Saint-Louis", "https://saintlouis.re/actualites", "https://saintlouis.re/actualites?format=feed&type=rss", "Saint-Louis",
    (body, now) => parseSpipNews(body, "Ville de Saint-Louis", "Saint-Louis", now), REPRISE_INFORMATION), site_commune: "site de la commune de Saint-Louis" },
  // Its category « Actualité » (4): its « À faire à Saint-Leu » has had nothing since March 2025. Its terms allow its
  // information and keep its « œuvres » (its texts, its photos): the facts only, without the article's sentence.
  { ...news("saint_leu", "Ville de Saint-Leu", "https://www.saintleu.re/", `https://www.saintleu.re${WP_NEWS}&categories=4`, "Saint-Leu",
    (body, now) => parseWpNews(JSON.parse(body), "Ville de Saint-Leu", "Saint-Leu", now), REPRISE_INFORMATION), site_commune: "site de la commune de Saint-Leu", faits: true },
  // Two types of its own: « agenda » and « actus ». Its posts are the council's deliberations and the mayor's orders.
  // Its terms ask for « https://www.ville-plainedespalmistes.fr » on what is taken from it.
  ...(["agenda", "actus"] as const).map((type) => {
    const read = news(`plaine_des_palmistes_${type}`, "Ville de La Plaine-des-Palmistes", "https://www.ville-plainedespalmistes.fr/", `https://www.ville-plainedespalmistes.fr/wp-json/wp/v2/${type}?per_page=20&_fields=date,link,title,excerpt`, "La Plaine-des-Palmistes",
      (body, now) => parseWpNews(JSON.parse(body), "Ville de La Plaine-des-Palmistes", "La Plaine-des-Palmistes", now), REPRISE_INFORMATION);
    // Its agenda credited as such, not as a second « Actualités ».
    return {
      ...read,
      ...(type === "agenda" && { source: { ...read.source, nom: "Agenda de la Ville de La Plaine-des-Palmistes (événements annoncés avec leur date)" } }),
      partiel: "seuls les événements que la Ville de La Plaine-des-Palmistes annonce avec leur date dans son agenda et ses actualités sont lus, ce n'est pas un agenda complet",
      site_commune: "site de la commune de La Plaine-des-Palmistes (©\u00a0https://www.ville-plainedespalmistes.fr)",
    };
  }),
  // No condition written on their sites: their facts only all the same, as for the others (wording validated on 25/10).
  { ...news("sainte_marie_actus", "Ville de Sainte-Marie", "https://www.ville-saintemarie.re/", `https://www.ville-saintemarie.re${WP_NEWS}`, "Sainte-Marie",
    (body, now) => parseWpNews(JSON.parse(body), "Ville de Sainte-Marie", "Sainte-Marie", now), `Information publique (actualités municipales)${SANS_CONDITION}`), site_commune: "site de la commune de Sainte-Marie", faits: true },
  { ...news("salazie_actus", "Ville de Salazie", `${SALAZIE}/`, `${SALAZIE}/category/actualites/`, "Salazie", parseSalazieNews, `Information publique (actualités municipales)${SANS_CONDITION}`),
    site_commune: "site de la commune de Salazie", faits: true },
];

// ---------------------------------------------------------------- IntraMuros (La Possession)

/**
 * The RSS of an agenda kept on IntraMuros, each date as data: `ev:startdate`, `ev:enddate`, and `xCal:rdate` for an
 * event on some days of a span (« Parentali'thé », one Wednesday a month). Midnight to 23:59:59 is a day without hours.
 */
export function parseIntraMuros(xml: string, nom: string, commune: string): Evenement[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, item]) => {
    const start = tag(item, "ev:startdate");
    const end = tag(item, "ev:enddate") || start;
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(start)) return [];
    const allDay = start.slice(11, 16) === "00:00" && end.slice(11, 16) === "23:59";
    const days = tag(item, "xCal:rdate").split(",").map((d) => d.trim()).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d));
    const span = (d: string) => (allDay ? { debut: d } : { debut: `${d}T${start.slice(11, 16)}`, fin: `${d}T${end.slice(11, 16)}` });
    const seances = days.length ? days.map(span)
      : allDay ? [{ debut: start.slice(0, 10), fin: end.slice(0, 10) !== start.slice(0, 10) ? end.slice(0, 10) : undefined }]
      : [{ debut: start.slice(0, 16), fin: end.slice(0, 16) }];
    const titre = clean(tag(item, "title"));
    const where = clean(tag(item, "ev:location"));
    const [lat, lon] = tag(item, "georss:point").split(/\s+/).map(Number);
    const category = clean(tag(item, "category"));
    const lien = duWeb(clean(tag(item, "link")));
    const statut = statusOf(titre);
    return [{
      ...(statut ? { statut } : {}),
      id: lien,
      titre,
      seances,
      // « La Possession », or the title again (« Agenda sportif du 22 au 24 octobre »), is no place.
      lieu: where && where !== titre && normalize(where) !== normalize(commune) ? where : undefined,
      commune: communeOf(where) ?? commune,
      lon: Number.isFinite(lon) ? lon : undefined,
      lat: Number.isFinite(lat) ? lat : undefined,
      categories: category ? [category] : [],
      lien,
      publie_par: nom,
    }];
  });
}

function intraMuros(id: string, nom: string, url: string, commune: string, source: SourceInfo): Agenda {
  return {
    id,
    nom,
    source,
    commune,
    load: (cache) => cache.get(`agenda:${id}`, FRESH_SECONDS, async () => parseIntraMuros(await getText(source.id, url, TIMEOUT_MS, HEADERS), nom, commune)),
  };
}

// ---------------------------------------------------------------- iCalendar (.ics)

/**
 * An agenda published as an iCalendar file (RFC 5545): the « adresse publique au format iCal » of a Google calendar,
 * Outlook's published calendar, Nextcloud's public link, The Events Calendar's `?ical=1`. Each VEVENT gives:
 * - DTSTART and DTEND: a day (VALUE=DATE, an all-day event whose DTEND is the day after the last), a UTC time (« Z »,
 *   said in La Réunion's hour) or a time with a TZID or none, kept as typed: a mairie's site set to Paris time still
 *   types its events in La Réunion's hour (Saint-Paul's `TZID=Europe/Paris`, like its The Events Calendar above);
 * - SUMMARY, LOCATION, URL, CATEGORIES, GEO, and the first sentence of DESCRIPTION (of its first line); STATUS:CANCELLED
 *   is « annulé »;
 * - RRULE: the occurrences in the days read, for FREQ DAILY, WEEKLY (BYDAY), MONTHLY (BYMONTHDAY, or BYDAY with its
 *   rank, « 1SA », « -1FR ») and YEARLY (DTSTART's day), with INTERVAL, COUNT and UNTIL; EXDATE takes days out, and
 *   a VEVENT with a RECURRENCE-ID replaces the day it names. Any other part of a rule (BYSETPOS, BYWEEKNO, BYYEARDAY,
 *   BYMONTH, BYHOUR, an hourly rule…) is not expanded: the event keeps its first date only.
 * Not read: DURATION, VTODO and VJOURNAL, and a private event (CLASS other than PUBLIC) or one without a SUMMARY, like
 * the « Occupé » of a calendar that shows only its busy hours.
 */
const ICS_MAX_SEANCES = 60;

/** The lines of the file, unfolded before decoding: a fold may cut a character in two (« é » is two bytes). */
function icsLines(data: ArrayBuffer | string): string[] {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  const out: number[] = [];
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    // CRLF or LF followed by a space or a tab: the line goes on.
    if (b === 13 && bytes[i + 1] === 10 && (bytes[i + 2] === 32 || bytes[i + 2] === 9)) { i += 2; continue; }
    if (b === 10 && (bytes[i + 1] === 32 || bytes[i + 1] === 9)) { i += 1; continue; }
    out.push(b);
  }
  return new TextDecoder().decode(new Uint8Array(out)).split(/\r?\n/).filter((l) => l.trim());
}

interface IcsProp {
  params: Record<string, string>;
  value: string;
}

/** « DTSTART;TZID="Indian/Reunion":20261031T080000 »: the name, its parameters (a quoted one may hold « : »), the value. */
function icsProp(line: string): [string, IcsProp] | undefined {
  let i = 0;
  let quoted = false;
  for (; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === ":" && !quoted) break;
  }
  if (i === line.length) return undefined;
  const [name, ...parts] = line.slice(0, i).split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  const params = Object.fromEntries(parts.map((p) => {
    const at = p.indexOf("=");
    return [p.slice(0, at).toUpperCase(), p.slice(at + 1).replace(/^"|"$/g, "")];
  }));
  return [name.toUpperCase(), { params, value: line.slice(i + 1) }];
}

/** A TEXT value: « \, » « \; » « \\ » and « \n » for a new line. */
const icsText = (s: string) => s.replace(/\\([\;,nN])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));
/** A list of TEXT values (CATEGORIES): split on the commas not escaped. */
const icsList = (s: string) => s.split(/(?<!\\),/).map((x) => clean(icsText(x))).filter(Boolean);

/** A day, and its hour when it has one, in La Réunion: « 20261031T040000Z » → 2026-10-31 08:00. */
interface IcsTime {
  day: string;
  hm?: string;
}

function icsTime(p: IcsProp | undefined): IcsTime | undefined {
  const m = p && /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)\d\d(Z)?)?$/.exec(p.value.trim());
  if (!m) return undefined;
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4] || p!.params.VALUE === "DATE") return { day };
  if (!m[6]) return { day, hm: `${m[4]}:${m[5]}` };
  const local = toLocal(`${day}T${m[4]}:${m[5]}:00Z`);
  return { day: local.slice(0, 10), hm: local.slice(11, 16) };
}

const minutes = (t: IcsTime) => Date.parse(`${t.day}T${t.hm ?? "00:00"}:00Z`) / 60_000;
const fromMinutes = (n: number) => new Date(n * 60_000).toISOString().slice(0, 16);
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/**
 * The days a VEVENT's RRULE gives up to `last`, its first included, at the hour `hm` of its DTSTART; undefined when a
 * part of the rule is not read.
 */
function icsDays(start: string, hm: string | undefined, rrule: string, last: string): string[] | undefined {
  const r = Object.fromEntries(rrule.split(";").map((kv) => kv.split("=") as [string, string]).map(([k, v]) => [k.toUpperCase(), v]));
  const known = new Set(["FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY", "BYMONTHDAY", "WKST"]);
  if (Object.keys(r).some((k) => !known.has(k))) return undefined;
  const interval = Math.max(1, Number(r.INTERVAL) || 1);
  const count = r.COUNT ? Number(r.COUNT) : Infinity;
  // UNTIL is an instant: « 20261026T235959Z » is the 27th at 3:59 here, and an occurrence at 19:00 that day is after it.
  const until = r.UNTIL ? icsTime({ params: {}, value: r.UNTIL }) : undefined;
  const end = until && until.day < last ? until.day : last;
  const before = (day: string) => !until || `${day}T${hm ?? "00:00"}` <= `${until.day}T${until.hm ?? "23:59"}`;
  const byday = r.BYDAY?.split(",").map((d) => /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(d.trim()));
  if (byday?.some((d) => !d)) return undefined;
  const bymonthday = r.BYMONTHDAY?.split(",").map(Number);
  const [y0, m0, d0] = start.split("-").map(Number);
  const days: string[] = [];
  const take = (day: string) => {
    if (day >= start && day <= end && before(day) && days.length < count) days.push(day);
  };
  // Each period of the rule (a day, a week, a month, a year), from the first, while its days can still be read.
  for (let n = 0; days.length < count && n < 20_000; n += interval) {
    if (r.FREQ === "DAILY") {
      const day = addDays(start, n);
      if (day > end) break;
      if (!byday || byday.some((d) => WEEKDAYS.indexOf(d![2]) === weekday(day))) take(day);
    } else if (r.FREQ === "WEEKLY") {
      // The week of DTSTART, from its Monday.
      const monday = addDays(addDays(start, -((weekday(start) + 6) % 7)), 7 * n);
      if (monday > end) break;
      const wanted = byday ? byday.map((d) => WEEKDAYS.indexOf(d![2])) : [weekday(start)];
      for (let k = 0; k < 7; k++) if (wanted.includes(weekday(addDays(monday, k)))) take(addDays(monday, k));
    } else if (r.FREQ === "MONTHLY" || r.FREQ === "YEARLY") {
      if (r.FREQ === "YEARLY" && (byday || bymonthday)) return undefined;
      const months = r.FREQ === "MONTHLY" ? n : 12 * n;
      const y = y0 + Math.floor((m0 - 1 + months) / 12);
      const m = ((m0 - 1 + months) % 12) + 1;
      if (iso(y, m, 1) > end) break;
      const size = lastDay(y, m);
      const found: number[] = [];
      if (byday) {
        for (const d of byday) {
          const all = Array.from({ length: size }, (_, i) => i + 1).filter((x) => weekday(iso(y, m, x)) === WEEKDAYS.indexOf(d![2]));
          const rank = d![1] ? Number(d![1]) : 0;
          found.push(...(rank === 0 ? all : [all.at(rank > 0 ? rank - 1 : rank)].filter((x): x is number => x !== undefined)));
        }
      } else {
        // A day the month lacks (the 31st, February the 29th) is skipped, as the RFC says.
        found.push(...(bymonthday ?? [d0]).map((x) => (x < 0 ? size + 1 + x : x)).filter((x) => x >= 1 && x <= size));
      }
      for (const x of [...new Set(found)].sort((a, b) => a - b)) take(iso(y, m, x));
    } else return undefined;
  }
  return days;
}

/**
 * `commune`: the agenda's, for an event whose place names none. `now`: only the occurrences from today to AHEAD_DAYS
 * ahead are kept, as the other readers ask their sources for, and an event with none is left out.
 */
export function parseIcs(data: ArrayBuffer | string, nom: string, page: string, now: Date, commune?: string): Evenement[] {
  const vevents: Map<string, IcsProp[]>[] = [];
  let current: Map<string, IcsProp[]> | undefined;
  let depth = 0;
  for (const line of icsLines(data)) {
    const prop = icsProp(line);
    if (!prop) continue;
    const [name, p] = prop;
    if (name === "BEGIN" && p.value.toUpperCase() === "VEVENT") { current = new Map(); depth = 0; continue; }
    if (!current) continue;
    // A VALARM inside the event has its own DESCRIPTION.
    if (name === "BEGIN") { depth++; continue; }
    if (name === "END" && depth) { depth--; continue; }
    if (name === "END") { vevents.push(current); current = undefined; continue; }
    if (!depth) current.set(name, [...(current.get(name) ?? []), p]);
  }
  const today = localDay(now);
  const last = addDays(today, AHEAD_DAYS);
  const one = (v: Map<string, IcsProp[]>, name: string) => v.get(name)?.[0];
  // The days a VEVENT with a RECURRENCE-ID replaces, by UID.
  const replaced = new Map<string, Set<string>>();
  for (const v of vevents) {
    const uid = one(v, "UID")?.value;
    const day = icsTime(one(v, "RECURRENCE-ID"))?.day;
    if (uid && day) replaced.set(uid, (replaced.get(uid) ?? new Set()).add(day));
  }
  return vevents.flatMap((v) => {
    const summary = one(v, "SUMMARY");
    const klass = one(v, "CLASS")?.value.toUpperCase();
    const start = icsTime(one(v, "DTSTART"));
    if (!summary || !start || (klass && klass !== "PUBLIC")) return [];
    const uid = one(v, "UID")?.value ?? `${start.day}:${summary.value}`;
    const recurrence = icsTime(one(v, "RECURRENCE-ID"))?.day;
    const endTime = icsTime(one(v, "DTEND"));
    // An all-day event ends the day before its DTEND; a timed one, at its DTEND.
    const length = endTime ? minutes(endTime) - minutes(start) - (start.hm ? 0 : 24 * 60) : undefined;
    const rule = one(v, "RRULE")?.value;
    const skip = new Set([
      ...(replaced.get(uid) ?? []),
      ...(v.get("EXDATE") ?? []).flatMap((x) => x.value.split(",").map((value) => icsTime({ params: x.params, value })?.day)),
    ]);
    const days = (!recurrence && rule && icsDays(start.day, start.hm, rule, last)) || [start.day];
    const seances = days
      .filter((day) => recurrence || !skip.has(day))
      .map((day): Seance => {
        const debut = start.hm ? `${day}T${start.hm}` : day;
        if (length === undefined || length <= 0) return { debut };
        const fin = fromMinutes(minutes({ day, hm: start.hm }) + length);
        return { debut, fin: start.hm ? fin : fin.slice(0, 10) };
      })
      .filter((s) => (s.fin ?? s.debut).slice(0, 10) >= today && s.debut.slice(0, 10) <= last)
      .slice(0, ICS_MAX_SEANCES);
    if (!seances.length) return [];
    const titre = clean(icsText(summary.value));
    // Its first line: a line break ends a sentence that has no full stop (« Journée d'observance\nPour masquer… »).
    const texte = clean(icsText(one(v, "DESCRIPTION")?.value ?? "").split("\n").find((l) => l.trim()) ?? "");
    const lieu = clean(icsText(one(v, "LOCATION")?.value ?? "")) || undefined;
    const [lat, lon] = (one(v, "GEO")?.value ?? "").split(";").map(Number);
    const statut = one(v, "STATUS")?.value.toUpperCase() === "CANCELLED" ? "annulé" : statusOf(titre, texte);
    return [{
      ...(statut ? { statut } : {}),
      id: `${nom}:${uid}${recurrence ? `:${recurrence}` : ""}`,
      titre,
      seances,
      lieu,
      commune: communeOf(lieu) ?? commune,
      lon: Number.isFinite(lon) && one(v, "GEO") ? lon : undefined,
      lat: Number.isFinite(lat) && one(v, "GEO") ? lat : undefined,
      categories: (v.get("CATEGORIES") ?? []).flatMap((c) => icsList(c.value)).slice(0, 5),
      description: (texte && lead(texte)) || undefined,
      lien: httpUrl(one(v, "URL")?.value.trim()) ?? page,
      publie_par: nom,
    }];
  });
}

/**
 * An agenda read from its iCalendar address. `page`: where a person sees the agenda, the link of an event that gives
 * none. A « webcal:// » address (Apple, Outlook) is read over https.
 */
export function ics(id: string, nom: string, url: string, page: string, source: SourceInfo, commune?: string): Agenda {
  const address = url.replace(/^webcals?:\/\//i, "https://");
  return {
    id,
    nom,
    source,
    commune,
    load: (cache, now) => cache.get(`agenda:${id}`, FRESH_SECONDS, async () => parseIcs(await getBytes(source.id, address, TIMEOUT_MS, HEADERS), nom, page, now, commune)),
  };
}

// ---------------------------------------------------------------- Petite-Île

/**
 * Petite-Île's agenda page: for each event its link, its title, « access_time » and the days (« Du 28 octobre au 31
 * octobre », « Le 14 octobre de 10h00 à 11h00 », without the year), « location_on » and the place, then the start of
 * its text. The page lists the past ones too, after the coming ones.
 */
export function parsePetiteIle(html: string, now: Date, nom = "Ville de Petite-Île"): Evenement[] {
  // The list only, from its first row to the footer: the menus around it are four fifths of the page.
  const from = html.indexOf("views-row");
  const to = html.indexOf("<footer", from);
  // An event without a place keeps its empty « location_on » block: taken out, else the start of its text would be
  // read as its place (« DON DE SANG - OFFREZ LE PLUS BEAU DES CADEAUX !… », 20/11/2026).
  const list = html.slice(Math.max(0, from), to > 0 ? to : undefined).replace(/>location_on<\/i>\s*<\/div>/g, "></i></div>");
  const t = tokens(list);
  const out: Evenement[] = [];
  for (let i = 1; i + 1 < t.length; i++) {
    if (t[i].t !== "access_time") continue;
    const titre = t[i - 1].t && clean(t[i - 1].t!);
    // The list gives the hours in UTC as if they were local (« de 05h00 à 08h00 » for « De 9h à 12h » on the event's
    // own page, whose <time> says 05:00:00Z): they are put back to La Réunion's.
    const seances = (t[i + 1].t ? datesIn(t[i + 1].t!, now) : []).map((x) => (x.debut.length > 10 ? { debut: toLocal(`${x.debut}:00Z`), fin: x.fin && toLocal(`${x.fin}:00Z`) } : x));
    let k = i - 2;
    while (k >= 0 && !t[k].href) k--;
    const href = t[k]?.href;
    const lien = httpUrl(href, "https://www.petite-ile.re/");
    if (!titre || !seances.length || !lien || !href?.includes("/agenda/")) continue;
    let j = i + 2;
    const lieu = t[j]?.t === "location_on" && t[j + 1]?.t ? clean(t[(j += 2) - 1].t!) : undefined;
    const texte = t[j]?.t ? clean(t[j].t!) : "";
    const statut = statusOf(titre, texte);
    out.push({
      ...(statut ? { statut } : {}),
      // The site writes its links with « /index.php/ » on one reading, without on the next: the key of the event's page
      // (tools/agenda.ts, ficheDe) comes from this id, and must not move with them.
      id: sansIndexPhp(lien),
      titre,
      seances,
      lieu: lieu && !/^commune(?: de |$)/i.test(lieu) ? lieu : undefined,
      commune: "Petite-Île",
      categories: [],
      ...extrait(texte ? texte.replace(/\.\.\.$/, "…") : ""),
      lien,
      publie_par: nom,
    });
  }
  return out;
}

const SAINT_LOUIS = mairie("saint_louis", "Ville de Saint-Louis", "https://saintlouis.re/agenda", REPRISE_INFORMATION);
const ETANG_SALE = mairie("etang_sale", "Ville de L'Étang-Salé", "https://www.letangsale.fr/mes-acces-rapides/telechargements/l-agenda-des-manifestations");
const LA_POSSESSION = mairie("la_possession", "Ville de La Possession", "https://www.lapossession.re/agenda");
// Its terms: « à des fins d'information et en aucune manière à des fins commerciales », « ne pas modifier », and its
// copyright on every copy (`site_commune`).
const LE_PORT = mairie("le_port", "Ville du Port", "https://www.ville-port.re/agenda/", REPRISE_INFORMATION);
/** The source its legal notice asks to name with what is taken from its site (read on 26/12/2026). */
export const TROIS_BASSINS_MENTION = "Commune de Trois-Bassins \u2013 trois-bassins.re";
const TROIS_BASSINS: SourceInfo = {
  ...mairie("trois_bassins", "Commune de Trois-Bassins", "https://trois-bassins.re/", `Information publique (agenda municipal), avec la source «\u00a0${TROIS_BASSINS_MENTION}\u00a0» (mentions légales du site)`),
  attribution: TROIS_BASSINS_MENTION,
};
// Its agenda page is read; each event links its own page since 20/11/2026 (the commune's public information,
// autorisations.ts « publique »), its home page before.
const PETITE_ILE = mairie("petite_ile", "Ville de Petite-Île", "https://www.petite-ile.re/");
const PETITE_ILE_AGENDA = "https://www.petite-ile.re/actualites/agenda/";

const SAINTE_MARIE = mairie("sainte_marie", "Ville de Sainte-Marie", "https://www.ville-saintemarie.re/agenda/", `Information publique (agenda municipal)${SANS_CONDITION}`);
const SALAZIE_AGENDA = mairie("salazie", "Ville de Salazie", `${SALAZIE}/category/10-agenda/`, `Information publique (agenda municipal)${SANS_CONDITION}`);

/** Read by the scheduled event: it publishes seldom (its last event, 21/02/2025, as read on 25/10/2026). */
const salazie: Agenda = {
  id: "salazie",
  nom: "Ville de Salazie",
  source: SALAZIE_AGENDA,
  commune: "Salazie",
  planifie: true,
  load: (cache, now) => cache.get("agenda:salazie", FRESH_SECONDS, async () => parseSalazie(await getText(SALAZIE_AGENDA.id, SALAZIE_AGENDA.url, TIMEOUT_MS, HEADERS), now)),
};

const BRAS_PANON = mairie("bras_panon", "Ville de Bras-Panon", "https://www.braspanon.re/fr/ev/2512733/agenda-1634");
const SAINT_ANDRE = mairie("saint_andre", "Ville de Saint-André", "https://www.saint-andre.re/category/agenda/");
// Its terms submit any link to its site to its agreement, its home page's too (src/liens.ts): the address read only.
const SAINT_BENOIT_AGENDA = "https://www.saint-benoit.re/evenements/general";
const SAINT_BENOIT = mairie("saint_benoit", "Ville de Saint-Benoît", SAINT_BENOIT_AGENDA);
const OTI_EST_SOURCE: SourceInfo = {
  id: "agenda_oti_est",
  nom: "Agenda de l'Office de tourisme intercommunal de l'Est (Côté Est Réunion)",
  organisme: "OTI EST REUNION",
  // Its legal notice: electronic reproduction with the source and « Droits réservés », no commercial use; « sans
  // modification » is the condition of paper (re-read on 26/10/2026).
  licence: "Reproduction électronique autorisée avec la source et la mention «\u00a0Droits réservés\u00a0», sans usage commercial (mentions légales de reunionest.fr)",
  attribution: OTI_EST,
  url: "https://www.reunionest.fr/agenda-et-evenements",
};
const EST = ["Saint-André", "Bras-Panon", "Saint-Benoît", "La Plaine-des-Palmistes", "Salazie", "Sainte-Rose"];

const brasPanon: Agenda = {
  id: "bras_panon",
  nom: "Ville de Bras-Panon",
  source: BRAS_PANON,
  commune: "Bras-Panon",
  // This month's page and the next one's: the 45 days ahead.
  requetes: 2,
  load: (cache, now) =>
    cache.get("agenda:bras_panon", FRESH_SECONDS, async () => {
      const day = localDay(now);
      const months = [day, `${addDays(`${day.slice(0, 7)}-01`, 32).slice(0, 7)}-01`].map((d) => `${d.slice(0, 4)}/${d.slice(5, 7)}`);
      const pages = await Promise.all(months.map((m) => getText(BRAS_PANON.id, `${BRAS_PANON.url}/${m}`, TIMEOUT_MS, HEADERS)));
      // An event of two months is on both pages.
      return [...new Map(pages.flatMap((h) => parseBrasPanon(h, now)).map((e) => [e.id, e])).values()];
    }),
};

const saintBenoit: Agenda = {
  id: "saint_benoit",
  nom: "Ville de Saint-Benoît",
  source: SAINT_BENOIT,
  commune: "Saint-Benoît",
  load: (cache, now) => cache.get("agenda:saint_benoit", FRESH_SECONDS, async () => parseSaintBenoit(await getText(SAINT_BENOIT.id, SAINT_BENOIT_AGENDA, TIMEOUT_MS, HEADERS), now)),
};

const otiEst: Agenda = {
  id: "oti_est",
  nom: "Office de tourisme de l'Est",
  source: OTI_EST_SOURCE,
  couvre: EST,
  load: (cache, now) => cache.get("agenda:oti_est", FRESH_SECONDS, async () => parseOtiEst(await getText(OTI_EST_SOURCE.id, OTI_EST_SOURCE.url, TIMEOUT_MS, HEADERS), now)),
};

const petiteIle: Agenda = {
  id: "petite_ile",
  nom: "Ville de Petite-Île",
  source: PETITE_ILE,
  commune: "Petite-Île",
  load: (cache, now) => cache.get("agenda:petite_ile", FRESH_SECONDS, async () => parsePetiteIle(await getText(PETITE_ILE.id, PETITE_ILE_AGENDA, TIMEOUT_MS, HEADERS), now)),
};

// ---------------------------------------------------------------- Bras-Panon, Saint-Benoît

/**
 * L'Étang-Salé's agenda (iCagenda), its whole list in one page (`?limit=50`): for each event its day, month, year and
 * hour, its category, the link to its page and its title, then the start of its text and « Lieu: » with the place when
 * the site gives one. Only what its written agreement of 06/11/2026 covers is kept: the title, the day, the hour, the
 * place and the link; neither the category nor the text, read only for a cancellation it says. An event of several
 * days says them in its title (« Compétitions sportives : 06 - 08 novembre »), or on its page (`finEtangSale`).
 */
export function parseEtangSale(html: string, now: Date, nom = "Ville de L'Étang-Salé"): Evenement[] {
  const from = html.indexOf('class="ic-list-events');
  if (from < 0) return [];
  const to = html.indexOf("</form>", from);
  const t = tokens(html.slice(from, to > 0 ? to : undefined));
  const isEvent = (x?: { href?: string }) => !!x?.href && /\/l-agenda-des-manifestations\/\d+-/.test(x.href);
  // An event's date comes before its link: day, month, year, the hour when there is one, the category when there is one.
  const yearOf = (i: number) => [i - 1, i - 2, i - 3].find((k) => /^\d{4}$/.test(t[k]?.t ?? ""));
  const out: Evenement[] = [];
  for (let i = 0; i < t.length; i++) {
    if (!isEvent(t[i]) || !t[i + 1]?.t) continue;
    const y = yearOf(i);
    if (y === undefined || y < 2) continue;
    const month = monthOf((t[y - 1].t ?? "").toLowerCase());
    const d = Number(t[y - 2].t);
    if (!month || !(d >= 1 && d <= 31)) continue;
    const day = `${t[y].t}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const hour = /^\d\d:\d\d$/.test(t[y + 1]?.t ?? "") ? t[y + 1].t : undefined;
    const titre = clean(t[i + 1].t!);
    // What comes after its title, up to the next event's date: the start of its text, then « Lieu: » and the place.
    let next = i + 2;
    while (next < t.length && !isEvent(t[next])) next++;
    const ny = next < t.length ? yearOf(next) : undefined;
    const after = t.slice(i + 2, ny === undefined ? next : Math.max(i + 2, ny - 2)).map((x) => x.t ?? "");
    const at = after.indexOf("Lieu:");
    const lieu = at >= 0 ? clean(after[at + 1] ?? "") : "";
    const texte = (at >= 0 ? after.slice(0, at) : after).join(" ");
    const span = datesIn(titre, now).find((s) => s.debut === day && s.fin);
    const lien = `https://www.letangsale.fr${t[i].href}`;
    const statut = statusOf(titre, texte);
    out.push({
      ...(statut ? { statut } : {}),
      id: lien,
      titre,
      seances: [span ?? { debut: hour ? `${day}T${hour}` : day }],
      lieu: lieu || undefined,
      commune: "L'Étang-Salé",
      categories: [],
      lien,
      publie_par: nom,
    });
  }
  return out;
}

/**
 * The last day an event's page gives when it lasts several (« Début : 7 Novembre 2026 », « Fin : 8 Novembre 2026 »),
 * « 2026-11-08 »; nothing for an event of one day (« Date : 13 Novembre 2026 ») nor for a page without its dates.
 */
export function finEtangSale(html: string): string | undefined {
  const t = tokens(html);
  const at = t.findIndex((x) => x.t === "Fin :");
  const m = at >= 0 ? /^(\d{1,2}) (\S+) (\d{4})$/.exec(clean(t[at + 1]?.t ?? "")) : null;
  const month = m && monthOf(m[2].toLowerCase());
  const d = m ? Number(m[1]) : 0;
  return m && month && d >= 1 && d <= 31 ? `${m[3]}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}` : undefined;
}

// An event of its list over a period (iCagenda: its link without a day, « /758-odyssea-reunion-2026 », where one on
// given days has it, « /762-aurus-monique-b-thomas/2026-11-10-20-00 ») may last several days, which the list does not
// say: its page gives its last day. Read for the ETANG_SALE_PAGES soonest of them whose title gives none, each kept
// ETANG_SALE_PAGE_SECONDS beside the agenda's copy (`agenda:etang_sale|<link>`): a page read once a week, not at
// each reading of the list. Without its page (no answer, no subrequest left), the event keeps the first day.
export const ETANG_SALE_PAGES = 3;
export const ETANG_SALE_PAGE_SECONDS = 7 * 86400;
const ETANG_SALE_SITE = "https://www.letangsale.fr/";
const surPeriode = (e: Evenement) => e.lien.startsWith(ETANG_SALE_SITE) && !/\/\d{4}-\d\d-\d\d-\d\d-\d\d$/.test(e.lien) && !e.seances[0]?.fin;

// The scheduled event reads this agenda (`planifie`) through a store whose `get` keeps nothing (tools/agenda.ts
// `refreshPlanned`): there, the pages read are kept in its bundle under one entry, by link with the time read, as
// Azenda.re's (`peek`, `set`), the pages of events no longer listed dropped; else (a question, a test) each page has its own
// entry beside the copy. Until 04/12/2026 the scheduled event read the three pages again at each reading of the list.
export const ETANG_SALE_LUES = "agenda:etang_sale|pages";
type PageLue = { fin: string | null; lu: number };

const etangSale: Agenda = {
  id: "etang_sale",
  nom: "Ville de L'Étang-Salé",
  source: ETANG_SALE,
  commune: "L'Étang-Salé",
  load: (store, now) => store.get("agenda:etang_sale", FRESH_SECONDS, async () => {
    const list = parseEtangSale(await getText(ETANG_SALE.id, `${ETANG_SALE.url}?limit=50`, TIMEOUT_MS, HEADERS), now);
    const lus = list.filter(surPeriode).sort((x, y) => x.seances[0].debut.localeCompare(y.seances[0].debut)).slice(0, ETANG_SALE_PAGES);
    const fins = new Map<string, string>();
    // The bundle's `peek` and `set` together: a `Cache` has an asynchronous `peek` of its own, and no `set`.
    const bundle = !!(store.peek && store.set);
    const avant = ((bundle ? store.peek!(ETANG_SALE_LUES) : undefined)?.value as Record<string, PageLue> | undefined) ?? {};
    const gardees: Record<string, PageLue> = {};
    await Promise.all(lus.map(async (e) => {
      const kept = avant[e.lien];
      try {
        const lirePage = async () => ({ fin: finEtangSale(await getText(ETANG_SALE.id, e.lien, TIMEOUT_MS, HEADERS)) ?? null });
        let fin: string | null;
        if (!bundle) fin = (await store.get(`agenda:etang_sale|${e.lien}`, ETANG_SALE_PAGE_SECONDS, lirePage)).value.fin;
        else if (kept && now.getTime() - kept.lu < ETANG_SALE_PAGE_SECONDS * 1000) fin = (gardees[e.lien] = kept).fin;
        else fin = (gardees[e.lien] = { ...(await lirePage()), lu: now.getTime() }).fin;
        if (fin && fin > e.seances[0].debut.slice(0, 10)) fins.set(e.id, fin);
      } catch (err) {
        // Its first day only, as the list gives it, or the page read before; said, without the page's address.
        if (kept) gardees[e.lien] = kept;
        if (kept?.fin && kept.fin > e.seances[0].debut.slice(0, 10)) fins.set(e.id, kept.fin);
        console.error(`source ${ETANG_SALE.id} : fiche non lue, l'événement garde son premier jour (${err instanceof Error ? err.message : String(err)})`);
      }
    }));
    if (bundle) store.set!(ETANG_SALE_LUES, gardees);
    return list.map((e) => (fins.has(e.id) ? { ...e, seances: [{ ...e.seances[0], fin: fins.get(e.id)! }] } : e));
  }),
};

/**
 * Bras-Panon's agenda, a page a month: for each event its link, its title, the days and hours (« 24 Octobre 2026
 * (09:00 - 10:00) », « 24 - 25 Octobre 2026 (09:00) »), « location_on » and the place, « account_balance_wallet » and
 * the price, then a sentence. Only what its written agreement of 28/10/2026 covers is kept: the title, the days and
 * hours, the place and the link; neither the price nor the sentence, read only for a cancellation it says.
 */
export function parseBrasPanon(html: string, now: Date, nom = "Ville de Bras-Panon"): Evenement[] {
  // The list only: from the link of its first event to the footer.
  const from = html.lastIndexOf('href="/fr/ev/', html.indexOf("location_on"));
  const to = html.indexOf("<footer", from);
  const t = tokens(html.slice(Math.max(0, from - 10), to > 0 ? to : undefined));
  const out: Evenement[] = [];
  for (let i = 0; i + 2 < t.length; i++) {
    const href = t[i].href;
    const titre = t[i + 1].t;
    const quand = t[i + 2].t;
    if (!href || !/^\/fr\/ev\/\d+\/\d+\//.test(href) || !titre || !quand) continue;
    const days = datesIn(quand, now);
    if (!days.length) continue;
    const h = /\((\d\d:\d\d)(?:\s*-\s*(\d\d:\d\d))?\)/.exec(quand);
    const seances = h && days.length === 1 && !days[0].fin ? [{ debut: `${days[0].debut}T${h[1]}`, ...(h[2] ? { fin: `${days[0].debut}T${h[2]}` } : {}) }] : days;
    const place: string[] = [];
    let texte = "";
    let j = i + 3;
    if (t[j]?.t === "location_on") for (j++; j < t.length && t[j].t && t[j].t !== "account_balance_wallet"; j++) place.push(t[j].t!);
    if (t[j]?.t === "account_balance_wallet") texte = t[j + 2]?.t ?? "";
    const lieu = place.filter((x) => !/^\d{5}\b/.test(x) && normalize(x) !== normalize("Bras-Panon")).join(", ");
    const lien = `https://www.braspanon.re${href}`;
    const statut = statusOf(clean(titre), texte);
    out.push({
      ...(statut ? { statut } : {}),
      id: lien,
      titre: clean(titre),
      seances,
      lieu: lieu || undefined,
      commune: "Bras-Panon",
      categories: [],
      lien,
      publie_par: nom,
    });
  }
  return out;
}

/**
 * Saint-Benoît's events: for each, its category (a link), its title, who it is for (« Tout public »), its days
 * (« Du 23 au 25 octobre », « Mercredi 28 octobre 2026 de 09h30 à 10h30 », without the year most often), its text, and
 * the link to its page. One without a date (« Tous les premiers jeudis du mois ») is left out.
 */
export function parseSaintBenoit(html: string, now: Date, nom = "Ville de Saint-Benoît"): Evenement[] {
  const from = html.indexOf('<article class="content shadow event');
  const t = tokens(html.slice(Math.max(0, from), html.lastIndexOf("</article>") + 10));
  const out: Evenement[] = [];
  let block: string[] = [];
  for (const x of t) {
    if (x.href && /\/evenements\/[a-z-]+$/.test(x.href)) {
      block = [];
      continue;
    }
    if (x.t) {
      block.push(x.t);
      continue;
    }
    if (!x.href || !/\/evenements\/articles\/\d+/.test(x.href) || block.length < 3) continue;
    const [, titre, ...rest] = block;
    block = [];
    // The days: the first short line after the title that has some.
    const at = rest.findIndex((r) => r.length < 120 && datesIn(r, now).length);
    if (at < 0) continue;
    const seances = datesIn(rest[at], now);
    const texte = rest.slice(at + 1).find((r) => r.length > 20);
    const statut = statusOf(clean(titre), texte);
    out.push({
      ...(statut ? { statut } : {}),
      id: x.href,
      titre: clean(titre),
      seances,
      commune: "Saint-Benoît",
      categories: at > 0 && rest[0].length < 40 ? [clean(rest[0])] : [],
      ...extrait(texte ? clean(texte) : ""),
      lien: duWeb(x.href, SAINT_BENOIT_AGENDA),
      publie_par: nom,
    });
  }
  return out;
}

// ---------------------------------------------------------------- Office de tourisme de l'Est

/**
 * The tourist office of the East's agenda: for each event its link, its days (« Le samedi 24 octobre 2026 », « Du 30
 * octobre 2026 au 1er novembre 2026 »), its title and its commune. Its terms allow a reproduction that cites « OTI EST
 * REUNION » with « Droits réservés » and alters nothing: each event says so, and its title is kept as written. The
 * markets that follow the events have no date.
 */
export function parseOtiEst(html: string, now: Date): Evenement[] {
  const from = html.indexOf('<main class="container-fluid">');
  const to = html.indexOf("Les marchés de l", from);
  const t = tokens(html.slice(Math.max(0, from), to > 0 ? to : undefined));
  const out: Evenement[] = [];
  for (let i = 0; i + 3 < t.length; i++) {
    const href = t[i].href;
    if (!href?.startsWith("https://www.reunionest.fr/agenda/") || !t[i + 1].t || !t[i + 2].t) continue;
    const seances = /^(?:Le|Du)\s/.test(t[i + 1].t!) ? datesIn(t[i + 1].t!, now) : [];
    if (!seances.length) continue;
    const titre = t[i + 2].t!;
    const statut = statusOf(titre);
    out.push({
      ...(statut ? { statut } : {}),
      id: href,
      titre,
      seances,
      commune: communeOf(t[i + 3].t),
      categories: [],
      lien: href,
      publie_par: OTI_EST,
    });
  }
  return out;
}

const NORD = ["Saint-Denis", "Sainte-Marie", "Sainte-Suzanne"];

/**
 * The volley league's calendar: its open tournaments (« King Saison 6 » solo and duo, « Green 3X3 »), all over the
 * island. Their place is often not given yet (« Infos à venir »): said so, never guessed.
 * Read by the scheduled event: the questions' subrequests all go to the communes' agendas.
 */
export const LIGUE_VOLLEY: Agenda = {
  ...tribe("lrvb", "Ligue réunionnaise de volley-ball", "https://lrvb.re", undefined, SPORT_SOURCES.lrvb_tournois, "lieu à venir (voir la page de la Ligue)"),
  planifie: true,
  club: true,
};

// ---------------------------------------------------------------- Sportsregions: the clubs' calendar

interface SportsEventLd {
  "@type"?: string;
  name?: string;
  startDate?: string;
  endDate?: string;
  location?: { name?: string; address?: { streetAddress?: string; addressLocality?: string; postalCode?: string } };
  organizer?: { name?: string; url?: string };
  sport?: string;
  url?: string;
}

// The portal's pages read at most, 30 events each (on 25/10/2026, the whole calendar on four: 109 events, eleven months).
const SR_PAGES = 5;
// The members' sessions (« Jeu libre - Adultes », « Entraînement jeunes »): not open to the public, kept for the members.
const CRENEAU = /\b(?:jeux? libres?|entra[iî]nements?|cr[ée]neaux?|s[ée]ances?)\b/i;
// The same title from the same club this many times in what is read: a regular session (the weekly dive outings).
const CRENEAU_FOIS = 3;

/** What a members' session is said to be: « réservé aux adhérents de Badminton Club de Saint-Pierre ». */
export const reserve = (e: Pick<Evenement, "organisateur" | "publie_par">) => `réservé aux adhérents de ${e.organisateur?.nom ?? e.publie_par}`;

/** Sportsregions' times are the club's wall-clock ones, marked « Z » all the same; 00:00 is the whole day. */
const srTime = (s: string) => (s.length < 16 || s.slice(11, 16) === "00:00" ? s.slice(0, 10) : s.slice(0, 16));

/**
 * The event's own place, when its club gave one: then the portal names it « Localisation », its address the event's
 * (« Gîte Bec a li, 4 chemin des Framboises », Cilaos). Else it is the club's address, named after the club.
 */
const lieuSaisi = (e: SportsEventLd) => !!e.location?.name && clean(e.location.name) !== clean(e.organizer?.name ?? "");

/** The commune a title names: « Journée 1 interclubs - Saint-Paul », « FITA Salle St André », « Compétition au Port ». */
function communeDuTitre(titre: string): string | undefined {
  const t = titre.replace(/\bSte?\b\.?(?=\s)/gi, (x) => (/e/i.test(x) ? "Sainte" : "Saint")).replace(/\b(?:au|du)\s+Port\b/gi, "Le Port");
  return communesIn(t)[0];
}

/**
 * The events of the portal's pages: those of the clubs of La Réunion (postal code 974), the members' sessions marked
 * (`reserve_adherents`). `adherents` and `ailleurs` count them, and the clubs left out, for the log.
 */
export function parseSportsregions(pages: string[]): { evenements: Evenement[]; adherents: number; ailleurs: number } {
  const all = pages.flatMap((html) =>
    [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => {
      try {
        const e = JSON.parse(m[1]) as SportsEventLd;
        return e["@type"] === "SportsEvent" && e.name && e.startDate && e.url ? [e] : [];
      } catch {
        return [];
      }
    }),
  );
  // Each once, by its link: a page may repeat the last one of the page before.
  const here = [...new Map(all.filter((e) => e.location?.address?.postalCode?.startsWith("974")).map((e) => [e.url, e])).values()];
  const club = (e: SportsEventLd) => clean(e.organizer?.name ?? "");
  const key = (e: SportsEventLd) => `${normalize(clean(e.name!))}|${club(e)}`;
  const times = new Map<string, number>();
  for (const e of here) times.set(key(e), (times.get(key(e)) ?? 0) + 1);
  const members = (e: SportsEventLd) => CRENEAU.test(e.name!) || times.get(key(e))! >= CRENEAU_FOIS;
  const evenements = here.map((e): Evenement => {
    const titre = clean(e.name!);
    const address = e.location?.address;
    const saisi = lieuSaisi(e);
    const debut = srTime(e.startDate!);
    const fin = e.endDate ? srTime(e.endDate) : undefined;
    const nom = club(e) || "un club";
    const commune = communeOf(address?.addressLocality);
    const lieu = saisi ? [clean(e.location!.name!), clean(address?.streetAddress ?? "")].filter((x) => x && !/^localisation$/i.test(x)).join(", ") : "";
    const duClub = saisi ? undefined : commune;
    const sport = e.sport && !/^divers$/i.test(e.sport.trim()) ? clean(e.sport) : undefined;
    const statut = statusOf(titre);
    const site = httpUrl(e.organizer?.url);
    return {
      ...(statut ? { statut } : {}),
      ...(members(e) ? { reserve_adherents: true } : {}),
      id: `sportsregions:${e.url}`,
      titre,
      seances: [{ debut, fin: fin && fin !== debut && fin !== debut.slice(0, 10) ? fin : undefined }],
      ...(lieu ? { lieu } : {}),
      commune: (saisi ? commune : undefined) ?? communeDuTitre(titre),
      categories: ["Sport", ...(sport ? [sport] : [])],
      description: `Organisé par ${nom}${duClub ? ` (${duClub})` : ""}`,
      lien: duWeb(e.url),
      publie_par: nom,
      organisateur: { nom, ...(duClub ? { commune: duClub } : {}), sport, ...(site ? { site } : {}) },
    };
  });
  return { evenements, adherents: evenements.filter((e) => e.reserve_adherents).length, ailleurs: all.filter((e) => !e.location?.address?.postalCode?.startsWith("974")).length };
}

/**
 * The calendar of the clubs of La Réunion on Sportsregions, the platform many clubs keep their site on: what each one
 * publishes in its « Événements » (competitions, open days, galas), 30 to a page, each in its JSON-LD (SportsEvent).
 * Its place (`location`) is the event's when the club gave one (lieuSaisi), else the club's address, never said as the
 * event's place: then only who organises it, and the event's commune only when its title names one. The members' sessions are kept, marked, and told only
 * to who says they are a member (tools/agenda.ts, tools/sport.ts: `adherent`). Read by the scheduled event every six
 * hours, its pages one after the other; the portal's RSS feed is not to be read (robots.txt), its pages are.
 */
export const SPORTSREGIONS: Agenda = {
  id: "sportsregions",
  nom: "Clubs sportifs (Sportsregions)",
  source: SPORT_SOURCES.sportsregions,
  requetes: SR_PAGES,
  planifie: true,
  relecture: 6 * 3600,
  club: true,
  load: (cache) =>
    cache.get("agenda:sportsregions", 6 * 3600, async () => {
      const url = SPORT_SOURCES.sportsregions.url;
      const pages = [await getText(SPORT_SOURCES.sportsregions.id, url, TIMEOUT_MS, HEADERS)];
      // The last page the first one links to: past SR_PAGES, the calendar's end is not read, and the log says so (a
      // line to watch: /associations promises the clubs « sous 48 h », true only while the calendar fits).
      const linked = Math.max(1, ...[...pages[0].matchAll(/[?&]page=(\d+)/g)].map((m) => +m[1]));
      const last = Math.min(SR_PAGES, linked);
      for (let n = 2; n <= last; n++) pages.push(await getText(SPORT_SOURCES.sportsregions.id, `${url}?page=${n}`, TIMEOUT_MS, HEADERS));
      const { evenements, adherents, ailleurs } = parseSportsregions(pages);
      console.log(`agenda sportsregions : ${pages.length} pages sur ${linked} liées, ${evenements.length} événements dont ${adherents} réservés aux adhérents, ${ailleurs} hors de La Réunion`);
      if (linked > SR_PAGES) console.warn(`agenda sportsregions : arrêt à ${SR_PAGES} pages (SR_PAGES), le calendrier en lie ${linked} : ses derniers événements ne sont pas lus`);
      return evenements;
    }),
};

// ---------------------------------------------------------------- The médiathèques of the East (CIREST)

/**
 * The CIREST, which runs the médiathèques of the East, publishes their programme as an article a month (« Médiathèque de
 * Bras-Panon : planning de septembre 2026 »). Its legal notice (read on 31/10/2026): « Les textes […] peuvent être
 * réutilisés pour tout usage en citant la source (www.cirest.fr) sans en modifier le sens ». Only Bras-Panon's and La
 * Plaine-des-Palmistes's: Saint-Benoît's site forbids its reproduction, and its programme is not taken from the CIREST
 * instead; Saint-André's comes with no programme of its own.
 */
export const CIREST_SOURCE: SourceInfo = {
  id: "agenda_cirest",
  nom: "Programmes des médiathèques de Bras-Panon et de La Plaine-des-Palmistes (CIREST)",
  organisme: "CIREST",
  licence: "Textes réutilisables pour tout usage en citant la source (www.cirest.fr), sans en modifier le sens (mentions légales de cirest.fr)",
  attribution: "CIREST (www.cirest.fr)",
  url: "https://www.cirest.fr/",
};
const CIREST_POSTS = "https://www.cirest.fr/wp-json/wp/v2/posts?search=m%C3%A9diath%C3%A8que&per_page=10&_fields=id,date,link,title,content";

/** The médiathèques read, the words of a title that name each, and how its events name the place. */
const MEDIATHEQUES: { commune: string; titre: RegExp; lieu: string }[] = [
  { commune: "Bras-Panon", titre: /bras[\s-]panon/i, lieu: "Médiathèque de Bras-Panon" },
  { commune: "La Plaine-des-Palmistes", titre: /plaine[\s-]des[\s-]palmistes|p(?:aulette|\.)\s*p[ée]gou/i, lieu: "Médiathèque Paulette Pégou" },
];
// A programme of several médiathèques, or of one whose site forbids its reproduction: none of its events.
const AUTRES_MEDIATHEQUES = /saint[\s-]beno[iî]t|saint[\s-]andr[ée]|de l['’]est\b|minienpoull|roussin|lacaussade/i;

// A line that starts with its day (« 🎨 Mercredi 9 septembre, de 14h à 16h », « 👉 Du 20 au 26 mai »), its hours after it.
const LIGNE_DATEE = new RegExp(`^(?:${WEEKDAY}${DAY}|du\\s+${DAY}(?:\\s+${MONTH})?\\s+au\\s+${DAY})\\s+${MONTH}${YEAR}(?:\\s*,?\\s*(?:de\\s+|à\\s+)?\\d{1,2}\\s?h\\s?(?:\\d\\d)?(?:\\s*(?:à|a|-|–)\\s*\\d{1,2}\\s?h\\s?(?:\\d\\d)?)?)?`, "iu");
// What a sentence of the programme says without a title of its own is shown under « Au programme de la médiathèque
// Paulette Pégou », the sentence below it.
export const cirestTitre = (lieu: string) => `Au programme de la ${lieu.charAt(0).toLowerCase()}${lieu.slice(1)}`;
const TITRE_MAX = 90;

/** A title made of the start of a line: its first sentence, cut at a comma when longer than TITRE_MAX. */
function titreDe(texte: string): string {
  let t = premiere(texte).replace(/[.…]$/u, "");
  if (t.length > TITRE_MAX) t = t.slice(0, t.indexOf(", ") > 0 ? t.indexOf(", ") : TITRE_MAX).trim();
  return t.length > TITRE_MAX ? `${t.slice(0, TITRE_MAX - 1).replace(/\s+\S*$/, "")}…` : t;
}

interface CirestPost { id: number; date: string; link: string; title: { rendered: string }; content: { rendered: string } }

/**
 * A programme's events, the days today or later only:
 * - a line that starts with its day and hours gives one, titled with what follows them on the line, or with the next
 *   line when nothing does (« Mercredi 9 septembre, de 14h à 16h » « Peinture sur galets – dès 6 ans »);
 * - in the prose of the article, each sentence that gives a day gives one, under cirestTitre(), the sentence as its
 *   text, and the médiathèque as its place only when the sentence names it (« la Fête du Patrimoine, organisée du 20 au
 *   22 septembre » is in the programme, not said to be at the médiathèque).
 * A day without its year is the next after the article's publication (datesIn); a service's notice (« fermeture ») is
 * never an event; an article that is not a programme or that names another médiathèque, nothing.
 */
export function parseCirest(posts: CirestPost[], now: Date): Evenement[] {
  const today = localDay(now);
  const avenir = (seances: Seance[]) => seances.filter((x) => (x.fin ?? x.debut).slice(0, 10) >= today);
  return posts.flatMap((p) => {
    const titre = clean(p.title.rendered);
    const m = MEDIATHEQUES.filter((x) => x.titre.test(titre));
    if (m.length !== 1 || !/m[ée]diath[èe]que/i.test(titre) || AUTRES_MEDIATHEQUES.test(titre) || avisDeService(titre)) return [];
    const { commune, lieu } = m[0];
    const published = new Date(`${p.date}+04:00`);
    const lignes = p.content.rendered.split(/<\/(?:p|li|h\d|div)>|<br\s*\/?>/i).map(clean).filter(Boolean);
    const out: Evenement[] = [];
    const add = (seances: Seance[], titreEv: string, texte: string, ici = true) => {
      const futures = avenir(seances);
      if (!futures.length || avisDeService(texte)) return;
      const statut = statusOf(titreEv, texte);
      const { description, ...reste } = extrait(texte);
      out.push({
        ...(statut ? { statut } : {}),
        id: `cirest:${p.id}:${out.length}`,
        titre: titreEv,
        seances: futures,
        ...(ici ? { lieu } : {}),
        commune,
        categories: [],
        ...(description && description.replace(/[.…]$/u, "") !== titreEv ? { description } : {}),
        ...reste,
        lien: duWeb(p.link),
        publie_par: "CIREST",
      });
    };
    for (let i = 0; i < lignes.length; i++) {
      const ligne = lignes[i];
      const d = LIGNE_DATEE.exec(ligne);
      if (d) {
        let suite = ligne.slice(d[0].length).replace(/^[\s,:–—-]+/u, "");
        if (!suite && i + 1 < lignes.length && !LIGNE_DATEE.test(lignes[i + 1])) suite = lignes[++i];
        if (suite) add(datesIn(d[0], published), titreDe(suite), suite);
        continue;
      }
      for (const phrase of ligne.split(/(?<=[.!?…])\s+(?=\p{Lu})/u)) add(datesIn(phrase, published), cirestTitre(lieu), phrase, /m[ée]diath[èe]que/i.test(phrase));
    }
    return out;
  });
}

/** Read by the scheduled event every six hours: a programme is published once a month. */
export const CIREST: Agenda = {
  id: "cirest",
  nom: "Médiathèques de Bras-Panon et de La Plaine-des-Palmistes",
  source: CIREST_SOURCE,
  couvre: MEDIATHEQUES.map((x) => x.commune),
  planifie: true,
  relecture: 6 * 3600,
  credit: "CIREST, www.cirest.fr",
  load: (cache, now) => cache.get("agenda:cirest", 6 * 3600, async () => parseCirest(JSON.parse(await getText(CIREST_SOURCE.id, CIREST_POSTS, TIMEOUT_MS, HEADERS)), now)),
};

/**
 * The CIREST's category « Événements à venir » (93): the festivals of the East it is a partner of (Dipavali, Détakali,
 * Gayar, Jours de Feu), about two posts a month, the only source of events for Sainte-Rose and Salazie (24/11/2026). The
 * same terms as its médiathèques' programmes: its texts reused with the source cited, its photos never.
 */
export const CIREST_EVENEMENTS_SOURCE: SourceInfo = {
  ...CIREST_SOURCE,
  id: "agenda_cirest_evenements",
  nom: "Événements à venir de l'Est (CIREST)",
  url: "https://www.cirest.fr/categorie/evenements-a-venir/",
};
const CIREST_EVENEMENTS_POSTS = "https://www.cirest.fr/wp-json/wp/v2/posts?categories=93&per_page=10&_fields=date,link,title,excerpt";
const CIREST_COMMUNES: readonly string[] = EST_CIREST.communes;

/**
 * A post is an event when its title or its first sentence gives its day, today or later (newsEvent: « Du 13 au 15
 * novembre 2026, Saint-André accueillera… »), in the commune that sentence or its title names, one of the CIREST's six;
 * naming none, or another, it is not placed, never guessed. A report written after the day (« a accueilli ») gives no
 * day in its first sentence. A médiathèque's programme is its own agenda's (CIREST, parseCirest).
 */
export function parseCirestEvenements(posts: WpPost[], now: Date): Evenement[] {
  return posts.flatMap((p) => {
    const titre = clean(p.title.rendered);
    if (/m[ée]diath[èe]que/i.test(titre)) return [];
    const texte = clean(p.excerpt?.rendered ?? "").replace(/\s*(?:…|&hellip;)\.?$/u, "");
    const dated = `${titre} ${premiere(texte)}`;
    const commune = communesIn(dated).find((c) => CIREST_COMMUNES.includes(c));
    if (!commune) return [];
    return newsEvent(titre, texte, dated, duWeb(p.link), new Date(`${p.date}+04:00`), now, "CIREST", commune);
  });
}

/** Read by the scheduled event every six hours, as its médiathèques' programmes are: one request, about two posts a month. */
export const CIREST_EVENEMENTS: Agenda = {
  id: "cirest_evenements",
  nom: "Événements à venir de l'Est (CIREST)",
  source: CIREST_EVENEMENTS_SOURCE,
  couvre: [...CIREST_COMMUNES],
  planifie: true,
  relecture: 6 * 3600,
  credit: "CIREST, www.cirest.fr",
  load: (cache, now) => cache.get("agenda:cirest_evenements", 6 * 3600, async () =>
    parseCirestEvenements(JSON.parse(await getText(CIREST_EVENEMENTS_SOURCE.id, CIREST_EVENEMENTS_POSTS, TIMEOUT_MS, HEADERS)), now)),
};

// ---------------------------------------------------------------- The TCO's « Agenda des manifestations » (tco.re)

/**
 * The agenda of the Territoire de l'Ouest (TCO), « L'Ouest i bouz » : the events it holds or supports in its five
 * communes (Dann Ker lé O, Trokafèt, Sèm'La Vie), a few a month. Read like a commune's site (rule of 24/11/2026 for the
 * five intercommunalities), slowly: its first page, every six hours. Credited « TCO, www.tco.re », its photos never taken.
 */
export const TCO_SOURCE: SourceInfo = {
  id: "agenda_tco",
  nom: "Agenda des manifestations de l'Ouest (TCO)",
  organisme: "Territoire de l'Ouest (TCO)",
  licence: "Information publique (agenda de l'intercommunalité)",
  attribution: "TCO (www.tco.re)",
  url: "https://www.tco.re/louest-i-bouz",
};
export const TCO_COMMUNES: readonly string[] = ["Le Port", "La Possession", "Saint-Paul", "Les Trois-Bassins", "Saint-Leu"];
/** Le Port by its Creole name, as the TCO writes it in a title (« Dann Ker lé O : nou dsann Lo Port ! », 28/11/2026). */
const TCO_KREOL: [RegExp, string][] = [[/\bLo Port\b/u, "Le Port"]];
const MOIS_COURTS: Record<string, string> = { jan: "01", feb: "02", fev: "02", mar: "03", apr: "04", avr: "04", may: "05", mai: "05", jun: "06", jui: "07", jul: "07", aug: "08", aou: "08", sep: "09", oct: "10", nov: "11", dec: "12" };

/**
 * Each card of the page: its first day in small print (« 28 Nov 2026 »), its title and link, its days in a line of their
 * own (« Le 28 novembre 2026 », « Du 16 novembre 2026 au 10 janvier 2027 ») and the start of its text. An event of today or
 * later, in the one commune of the TCO its title or that text names (« Alon mont' Trois-Bassins »); naming none or
 * several (« dans les 5 communes »), it is not placed, never guessed. A service's notice is never an event.
 */
export function parseTco(html: string, now: Date): Evenement[] {
  const today = localDay(now);
  return [...html.matchAll(/<article class="feature[^"]*">([\s\S]*?)<\/article>/g)].flatMap(([, card]) => {
    const a = /<a class="h5[^"]*" href="([^"]+)">([\s\S]*?)<\/a>/.exec(card);
    if (!a) return [];
    const lien = duWeb(a[1].replace(/&amp;/g, "&"), TCO_SOURCE.url);
    const titre = clean(a[2]);
    const jours = clean(/<em[^>]*>([\s\S]*?)<\/em>/.exec(card)?.[1] ?? "");
    const texte = clean(/<\/em>\s*<br\s*\/?>([\s\S]*?)<\/p>/.exec(card)?.[1] ?? "").replace(/\s*(?:\.\.\.|…)$/u, "");
    const petit = /(\d{1,2}) ([A-Za-zéû]{3})[a-zéû]* (\d{4})/.exec(clean(/<span class="type--fine-print">([\s\S]*?)<\/span>/.exec(card)?.[1] ?? ""));
    const mois = petit && MOIS_COURTS[normalize(petit[2]).slice(0, 3)];
    const publie = petit && mois ? new Date(`${petit[3]}-${mois}-${petit[1].padStart(2, "0")}T00:00:00+04:00`) : now;
    if (avisDeService(titre)) return [];
    const nomme = `${titre} ${premiere(texte)}`;
    const communes = new Set([...communesIn(nomme), ...TCO_KREOL.filter(([re]) => re.test(nomme)).map(([, c]) => c)]);
    const dans = [...communes].filter((c) => TCO_COMMUNES.includes(c));
    if (dans.length !== 1 || communes.size !== 1) return [];
    const seances = datesIn(`${jours} ${titre}`, publie).filter((x) => (x.fin ?? x.debut).slice(0, 10) >= today);
    if (!seances.length) return [];
    const statut = statusOf(titre, texte);
    return [{ ...(statut ? { statut } : {}), id: lien, titre, seances, commune: dans[0], categories: [], ...extrait(texte), lien, publie_par: "TCO" }];
  });
}

/** Read by the scheduled event every six hours: one request, its first page (eight events, the newest first). */
export const TCO: Agenda = {
  id: "tco",
  nom: "Agenda des manifestations de l'Ouest (TCO)",
  source: TCO_SOURCE,
  couvre: [...TCO_COMMUNES],
  planifie: true,
  relecture: 6 * 3600,
  credit: "TCO, www.tco.re",
  load: (cache, now) => cache.get("agenda:tco", 6 * 3600, async () => parseTco(await getText(TCO_SOURCE.id, TCO_SOURCE.url, TIMEOUT_MS, HEADERS), now)),
};

// ---------------------------------------------------------------- The Département's agenda (departement974.fr)

/**
 * The mention its legal notice makes compulsory (read on 31/10/2026): its public information « peut être reproduite
 * librement » without any change, with this mention and a link to the page it comes from.
 */
export const DEPARTEMENT_MENTION = "©\u00a0www.departement974.fr - Département de La Réunion";
export const DEPARTEMENT_SOURCE: SourceInfo = {
  id: "agenda_departement",
  nom: "Agenda du Département de La Réunion",
  organisme: "Département de La Réunion",
  licence: `Information publique, reproduction libre sans modification avec la mention «\u00a0${DEPARTEMENT_MENTION}\u00a0» et un lien vers la page (mentions légales de departement974.fr)`,
  attribution: DEPARTEMENT_MENTION,
  url: "https://www.departement974.fr/agenda",
};
const DEPARTEMENT = "https://www.departement974.fr";
/** The pages of its events read at most, beside its list: each gives the place, the hours and the price. */
export const DEPARTEMENT_PAGES = 6;
// Its pages take 4 s from the island (read on 31/10/2026), more from a data center far off: the agendas' 6 s cut its
// first reading online (31/10/2026). A planned agenda is read with its own delays, not `patiently` (tools/agenda.ts,
// refreshPlanned): this one, one page after the other, 105 s at most if the site hangs after its list.
export const DEPARTEMENT_TIMEOUT_MS = 15_000;

/**
 * Its list: each event's link and its title as it writes it. Since its new site (after its maintenance of 27/11-01/12/2026)
 * a card says only when it was published (« Publié le 2 mars 2026 »), never the event's days: those are on its page.
 */
export function departementListe(html: string): { lien: string; titre: string }[] {
  return html.split(/(?=<article\b)/).filter((a) => a.startsWith("<article")).flatMap((a) => {
    const m = /<a\b[^>]*\bhref="(\/agenda\/[^"?#]+)"[^>]*>([\s\S]*?)<\/a>/.exec(a);
    const titre = m && clean(m[2]);
    return m && titre ? [{ lien: `${DEPARTEMENT}${m[1]}`, titre }] : [];
  });
}

/**
 * An event's page: its days (« 4 décembre 2026 - 5 décembre 2026 »), place, hours (« 09:00 - 16:30 ») and price, as
 * its « Informations pratiques » boxes give them under their labels. Its e-mail and telephone boxes are never read.
 */
export function departementFiche(html: string): { quand?: string; lieu?: string; heures?: string; prix?: string } {
  const box = (label: string) => clean(new RegExp(`event-info__label">\\s*${label}\\s*</span>\\s*<div[^>]*>([\\s\\S]*?)</div>`).exec(html)?.[1] ?? "") || undefined;
  return { quand: box("Dates"), lieu: box("Lieu"), heures: box("Horaires"), prix: box("Tarif") };
}

/**
 * The Département's events, the days today or later: their title as it writes it, the days, and from their page the
 * place, the hours (on each day of one that lasts a day) and the price; never their text, which may not be changed. The
 * commune is the place's, else the one of its address (« Adresse : 28 Rue de Paris - 97400 Saint-Denis »).
 */
export function parseDepartement(liste: ReturnType<typeof departementListe>, fiches: Map<string, string>, now: Date): Evenement[] {
  const today = localDay(now);
  return liste.flatMap((it) => {
    const page = fiches.get(it.lien);
    if (!page) return [];
    const { quand, lieu, heures, prix } = departementFiche(page);
    const seances = datesIn(quand ?? "", now).filter((x) => (x.fin ?? x.debut).slice(0, 10) >= today);
    if (!seances.length) return [];
    const adresse = /Adresse\s*:\s*([^<\n]{5,120})/.exec(page)?.[1];
    // « 00:00 - 23:59 » (its Salon des créateurs, 01/12/2026, whose poster says 14h-20h and 10h-17h) is no hour written.
    const h = heures && !/^0?0[:H]00\s*-\s*23[:H]59$/i.test(heures) ? /(\d{1,2})[H:](\d\d)?\s*-\s*(\d{1,2})[H:](\d\d)?/i.exec(heures) : null;
    const hm = (hh: string, mm?: string) => `${hh.padStart(2, "0")}:${mm ?? "00"}`;
    const jours = h && seances.every((x) => !x.fin) ? seances.map((x) => ({ debut: `${x.debut}T${hm(h[1], h[2])}`, fin: `${x.debut}T${hm(h[3], h[4])}` })) : seances;
    const statut = statusOf(it.titre);
    return [{
      ...(statut ? { statut } : {}),
      id: it.lien,
      titre: it.titre,
      seances: jours,
      ...(lieu ? { lieu } : {}),
      commune: communeOf(lieu) ?? (adresse ? communesIn(adresse)[0] : undefined),
      ...(prix ? { prix } : {}),
      categories: [],
      lien: it.lien,
      publie_par: "Département de La Réunion",
    }];
  });
}

/**
 * Read by the scheduled event twice a day, between 06:00 and 07:00 and between 18:00 and 19:00 UTC, out of the busiest
 * passage: its list, then the pages of its first DEPARTEMENT_PAGES events (its list gives no days since 01/12/2026).
 */
export const DEPARTEMENT_AGENDA: Agenda = {
  id: "departement",
  nom: "Département de La Réunion",
  source: DEPARTEMENT_SOURCE,
  requetes: 1 + DEPARTEMENT_PAGES,
  planifie: true,
  relecture: 12 * 3600,
  decalage: 6 * 3600,
  credit: DEPARTEMENT_MENTION,
  faits: true,
  load: (cache, now) => cache.get("agenda:departement", 12 * 3600, async () => {
    const liste = departementListe(await getText(DEPARTEMENT_SOURCE.id, DEPARTEMENT_SOURCE.url, DEPARTEMENT_TIMEOUT_MS, HEADERS));
    // Its list gives no days since 01/12/2026: its first DEPARTEMENT_PAGES events are read (3 on 01/12), each page says
    // its days, and parseDepartement leaves out those past.
    const lus = liste.slice(0, DEPARTEMENT_PAGES);
    // One after the other: a page that does not answer leaves its event out, its days being on its page only, not the others.
    const fiches = new Map<string, string>();
    for (const it of lus) {
      try {
        fiches.set(it.lien, await getText(DEPARTEMENT_SOURCE.id, it.lien, DEPARTEMENT_TIMEOUT_MS, HEADERS));
      } catch (err) {
        console.warn(`agenda departement : page ${it.lien} illisible, l'événement est retiré (ses jours ne sont que sur sa page)`, err instanceof Error ? err.message : err);
      }
    }
    return parseDepartement(lus, fiches, now);
  }),
};

// The terms of each commune's site, read on 25/10/2026: those that ask for an authorisation to reproduce it (`faits`),
// those that allow a link to their home page only (`accueil`).
/** Every agenda that can be read, before the communes' authorisations (AGENDAS). */
export const LISIBLES: Agenda[] = [
  // Its API of events answers 404 since 06/11/2026 about 10:00, and was asked first at each reading until 07/11, its
  // 404 then the export: two reads one after the other, 19 visits waiting past 1 s from 02:32 to 05:47, 3 of them left
  // without a copy. The export alone since.
  { ...tribe("saint_paul", "Mairie de Saint-Paul", "https://www.mairie-saintpaul.re", "Saint-Paul", SOURCES.mairies, undefined, { page: "https://www.mairie-saintpaul.re/evenements/", seul: true }), site_commune: "site de la commune de Saint-Paul" },
  // Its terms ask for « www.ville-port.re » on what is taken from it.
  { ...tribe("le_port", "Ville du Port", "https://www.ville-port.re", "Le Port", LE_PORT), site_commune: "site de la commune du Port (©\u00a0www.ville-port.re)" },
  // Its legal notice asks for TROIS_BASSINS_MENTION as the source of what is taken from it: shown with each of its events.
  { ...tribe("trois_bassins", "Commune de Trois-Bassins", "https://trois-bassins.re", "Les Trois-Bassins", TROIS_BASSINS), site_commune: `site de la commune de Trois-Bassins (${TROIS_BASSINS_MENTION})`, mention: true },
  // Read by the scheduled event, as Le Séchoir is: read by the questions (04-07/11/2026), 21 of its readings were cut
  // at 6 s, the most after Le Séchoir's, and 213 views waited for it past 1 s.
  { ...tribe("sainte_marie", "Ville de Sainte-Marie", "https://www.ville-saintemarie.re", "Sainte-Marie", SAINTE_MARIE), site_commune: "site de la commune de Sainte-Marie", faits: true, planifie: true },
  { ...salazie, site_commune: "site de la commune de Salazie", faits: true },
  // Public information of the commune (autorisations.ts « publique », 20/11/2026): its feed, one request, kept an hour
  // (FRESH_SECONDS) in each data center that reads it, as before; the facts only, each with its
  // own page. Not by the scheduled event: its every-5-minutes budget has no request left (registre.ts).
  { ...rss("le_tampon", "Ville du Tampon", "https://letampon.fr/agenda/feed/", "Le Tampon"), site_commune: "site de la commune du Tampon", faits: true },
  // Its whole agenda, all its categories: « /agenda/evenements » has had nothing to come since September 2026. Read by
  // the scheduled event, as its news are: read by the questions from every data center, about 5 % of its reads were
  // refused (HTTP 403, 29/10-05/11/2026) and some data centers served a copy two or three days old; its news, read by
  // the scheduled event on the same site, had no failure.
  { ...rss("saint_louis", "Ville de Saint-Louis", "https://saintlouis.re/agenda?format=feed&type=rss", "Saint-Louis", SAINT_LOUIS), site_commune: "site de la commune de Saint-Louis", planifie: true },
  // Read with its written agreement of 16/11/2026, which covers its agenda: its whole feed, the médiathèques' events in it too.
  { ...rss("saint_andre", "Ville de Saint-André", "https://www.saint-andre.re/category/agenda/feed/", "Saint-André", SAINT_ANDRE), site_commune: "site de la commune de Saint-André", mention: true, faits: true },
  // Read by the scheduled event, which gives a slow site 30 s: read by the questions (04-07/11/2026), it was the agenda
  // most often too slow for a view (266 views in 3 days), 99 of its readings were cut at 6 s, and 37 views had no copy
  // of it at all, kept only in the data center that had read it.
  { ...tribe("sechoir", "Le Séchoir", "https://www.lesechoir.com", "Saint-Leu", SALLES_SOURCE, "Le Séchoir"), planifie: true },
  // Its list rather than its feed: the feed gives each event's day only as a stamp before its text, and no place. Read
  // by the scheduled event, as Le Séchoir is (24 views of 88 too slow for it without any copy, 04-07/11/2026), every
  // 3 hours: there its pages are read again at each reading, the list and ETANG_SALE_PAGES pages.
  { ...etangSale, site_commune: "site de la commune de L'Étang-Salé", mention: true, faits: true, programmes: true, planifie: true, requetes: 1 + ETANG_SALE_PAGES, relecture: 3 * 3600 },
  // La Possession, Petite-Île and Saint-Benoît: the commune's public information (autorisations.ts « publique »,
  // 20/11/2026), read by the questions, one request kept an hour in each data center;
  // the facts only, each with its own page.
  { ...intraMuros("la_possession", "Ville de La Possession", "https://www.lapossession.re/agenda/rss", "La Possession", LA_POSSESSION), site_commune: "site de la commune de La Possession", faits: true, programmes: true },
  { ...petiteIle, site_commune: "site de la commune de Petite-Île", faits: true },
  { ...brasPanon, site_commune: "site de la commune de Bras-Panon", mention: true, faits: true },
  { ...saintBenoit, site_commune: "site de la commune de Saint-Benoît", faits: true, programmes: true },
  otiEst,
  CIREST,
  CIREST_EVENEMENTS,
  TCO,
  DEPARTEMENT_AGENDA,
  // With its written agreement of 03/12/2026: the facts of each announcement and the link to its page (agenda-azenda.ts).
  AZENDA,
  openAgenda("cinor", "CINOR", 50316469, NORD),
  openAgenda("oti_nord", "Office de tourisme du Nord", 32570974, NORD),
  SAINT_DENIS_OPENAGENDA,
  LIGUE_VOLLEY,
  ...ACTUS_MAIRIES,
  SPORTSREGIONS,
  ...SALLES,
  PROPOSITIONS,
  CONNECTEURS,
];

/**
 * Not read at all, with nothing said in their place, until they agree. The OTI Est: reunionest.fr's robots.txt closes
 * its site to the AI crawlers (04/11/2026); its agreement is to be asked first.
 */
export const SUSPENDUS: ReadonlySet<string> = new Set(["oti_est"]);

/**
 * The agendas read: not those of a commune's site, a hall's or the clubs' calendar whose terms ask its authorisation,
 * until it is given (src/providers/autorisations.ts, `agenda:<id>`). One left out is not read, and its copies, already
 * kept, are not served.
 */
export const AGENDAS: Agenda[] = LISIBLES.filter((a) => autorisee(`agenda:${a.id}`) && !SUSPENDUS.has(a.id));

// The mairies' agendas credited by name: those read only, one left out until it agrees no longer named.
const mairiesLues = AGENDAS.filter((a) => a.source === SOURCES.mairies).map((a) => a.commune!);
const listed = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} et ${xs.at(-1)}` : xs.join(""));
SOURCES.mairies.nom = `Agendas des mairies ${listed(mairiesLues.map(de))}`;
SOURCES.mairies.attribution = `Villes ${listed(mairiesLues.map(de))}`;
/**
 * Each mairie's site among the mairies' agendas, as the list of the sites that do not answer names it (sans-reponse.ts):
 * the mairie and its own agenda as what is missing, never the agendas of all (21/11/2026: the row of letampon.fr named
 * « Communes de La Réunion », with the three mairies' agendas).
 */
export const HOTES_AGENDAS = Object.fromEntries(AGENDAS.filter((a) => a.source === SOURCES.mairies && a.adresse).map((a) => [
  new URL(a.adresse!).hostname.replace(/^www\./, ""),
  { nom: a.nom, manque: `Agenda ${/^(?:Ville|Mairie|Commune)\b/u.test(a.nom) ? `de la ${a.nom}` : de(a.nom)}`, source: SOURCES.mairies.id },
]));
// The same for the halls: those read only.
const sallesLues = AGENDAS.filter((a) => a.source === SALLES_SOURCE).map((a) => a.nom);
// One hall: « Programme du Séchoir ».
SALLES_SOURCE.nom = sallesLues.length === 1 ? `Programme ${sallesLues[0].replace(/^Le /, "du ").replace(/^La /, "de la ").replace(/^(?!du |de la )/, "de ")}` : `Programmes des salles : ${sallesLues.join(", ")}`;
SALLES_SOURCE.attribution = sallesLues.join(", ");
// Those read with their written agreement, each with its day.
SALLES_SOURCE.licence += AGENDAS.filter((a) => a.source === SALLES_SOURCE && NON_REPRISES[`agenda:${a.id}`]?.accordee_le)
  .map((a) => `\u00a0; ${a.nom} : repris avec son accord écrit du ${NON_REPRISES[`agenda:${a.id}`].accordee_le!.split("-").reverse().join("/")}`).join("");
// The communes read with their written agreement, each with its day, as the halls'.
for (const a of AGENDAS) {
  const le = AUTORISATIONS[`agenda:${a.id}`]?.accordee_le;
  if (le && a.source !== SOURCES.mairies) a.source.licence += `\u00a0; repris avec son accord écrit du ${le.split("-").reverse().join("/")}`;
}
// Its link, the TÉAT's programme, is Le Séchoir's site while the TÉAT is not read.
if (!AGENDAS.some((a) => a.id === "teat")) SALLES_SOURCE.url = "https://www.lesechoir.com";

// The sites of the agendas with a source of their own, spaced with the other sources that read them (http.ts
// `sharedSite`): a commune's news and its water or its power cuts, its news and its agenda. A source that several
// agendas share (the halls', the mairies' agendas, OpenAgenda) names one of their sites only: left out.
for (const a of AGENDAS) if (AGENDAS.filter((b) => b.source === a.source).length === 1) sharedSite(a.source.id, a.source.url);

/**
 * The home pages some events link to instead of their own page (`accueil`): opened in a new window, as the terms of
 * Le Tampon's and Petite-Île's sites ask.
 */
export const ACCUEILS = new Set(LISIBLES.flatMap((a) => (a.accueil ? [a.accueil] : [])));

/**
 * The communes whose own agenda is read (the CINOR's for the North), or that have a hall whose programme is.
 */
export const COVERED: string[] = [...new Set(AGENDAS.flatMap((a) => a.couvre ?? (a.commune ? [a.commune] : [])))];

/** Why a commune without any agenda read has none, when there is more to say than that. */
// Saint-Pierre's (« la page agenda de la mairie est vide ») left on 20/11/2026: its news are read (ACTUS_MAIRIES).
export const SANS_AGENDA: Record<string, string> = {};

/**
 * The communes' sports programmes in the agendas' last copy, for the sport tool: one read of the bundle, never a
 * source read for this. Each once, by its link.
 */
export async function programmesSportifs(cache: Pick<Cache, "bundle">): Promise<{ e: Evenement; agenda: Agenda; fetchedAt: Date }[]> {
  const [bundle, planned] = await Promise.all([cache.bundle(BUNDLE, BUNDLE_SYNC_SECONDS), planifiees(cache)]);
  return programmesIn(bundle, planned);
}

/**
 * What the sport tool takes from the agendas' last copies, in one read of each bundle (two reads of one at once would
 * see it empty): the volley league's tournaments, the clubs' events (Sportsregions), and the communes' sports
 * programmes when `programmes`.
 */
export async function sportDesAgendas(cache: Pick<Cache, "bundle">, programmes: boolean) {
  const [bundle, planned] = await Promise.all([cache.bundle(BUNDLE, BUNDLE_SYNC_SECONDS), planifiees(cache)]);
  return {
    programmes: programmes ? programmesIn(bundle, planned) : undefined,
    tournois: copiePlanifiee(planned, LIGUE_VOLLEY),
    clubs: copiePlanifiee(planned, SPORTSREGIONS),
    // Why either is not served, to be said.
    nonServies: { tournois: nonServie(planned, LIGUE_VOLLEY), clubs: nonServie(planned, SPORTSREGIONS) },
  };
}

/** From the questions' bundle, and the scheduled event's for the agendas it alone reads (L'Étang-Salé's), as preuve does. */
function programmesIn(bundle: Pick<Bundle, "peek">, planned: Pick<Bundle, "peek">): { e: Evenement; agenda: Agenda; fetchedAt: Date }[] {
  const seen = new Set<string>();
  return AGENDAS.flatMap((agenda) => {
    const own = agenda.planifie ? undefined : bundle.peek(`agenda:${agenda.id}`);
    const hit = agenda.planifie ? copiePlanifiee(planned, agenda) : own && { value: own.value as Evenement[], fetchedAt: new Date(own.fetchedAt) };
    // Each once by its own link, before it may be replaced by the site's home page.
    return servis(agenda, (hit ? hit.value : []).filter((e) => programmeSportif(e) && !seen.has(e.lien) && seen.add(e.lien)))
      .map((e) => ({ e, agenda, fetchedAt: hit!.fetchedAt }));
  });
}

/** The sources of the agendas read, each once. */
export const SOURCES_LUES: SourceInfo[] = [...new Set(AGENDAS.map((a) => a.source))];
