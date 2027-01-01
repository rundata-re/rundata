/**
 * The web side of the server: the home page, one page per category (weather, vigilance, sea, volcano, buses, air,
 * electricity, calendar), one per commune with all of them (/communes/<commune>), one per commune or place for the
 * weather (/meteo/<lieu>), and what crawlers and link previews ask for
 * (robots.txt, sitemap.xml, the favicon). Null for any other path: the og:image, the relief and the font are files of
 * public/, served before the Worker.
 */
import { alerteVolcan, volcanNow, withVolcan } from "./volcan-alerte.js";
import { varySaveData, withSaveData } from "./fonds.js";
import { afterAnswer, isOnCopy, left, measured, onCopy } from "../budget.js";
import { ecrireTuiles, lireTuiles, reprendreDessins, type TuilesLues } from "./accueil-tuiles.js";
import { secret } from "../contexte.js";
import type { Cache, Cached } from "../cache.js";
import { sinceMidnight } from "../geo.js";
import { why } from "../types.js";
import {
  alerte,
  alerteVue,
  alerteLue,
  type BusData,
  type ReaderWaits,
  BANNER_WAIT_MS,
  buildAir,
  buildBus,
  buildCalendrier,
  buildCommune,
  buildElectricite,
  buildDechets,
  buildPlace,
  buildSea,
  seaWithBuoys,
  buildBornes,
  buildEau,
  buildSentiers,
  buildTrafic,
  fordNews,
  roadNewsNow,
  roadNewsRead,
  withRoadNews,
  buildRandonnees,
  RANDONNEES_TUILES,
  VOLCAN_ETAT,
  buildSecheresse,
  buildCoupures,
  buildSport,
  buildAgenda,
  buildEnfants,
  buildActualites,
  buildRoute,
  buildTrail,
  routeGpx,
  trailGpx,
  buildCrues,
  buildCyclones,
  buildHistorique,
  buildDae,
  buildVelos,
  buildVolcan,
  FRESH_SECONDS,
  snapshot,
  WAIT_MS,
  type OldCopy,
  vigilanceNow,
  cycloneDecisionNow,
  withoutForecast,
  type ActualitesAnswer,
  type Alerte,
  type Background,
  type AgendaAnswer,
  type PlaceData,
  type RandonneesAnswer,
  type VolcanAnswer,
} from "./data.js";
import { dessinsAccueil } from "./accueil-dessins.js";
import { OLD_MINUTES } from "../tools/meteo.js";
import { COMMUNES, communePage, communesPage, electionsPage, electionsPath } from "./commune.js";
import { type Entree, FICHES, ficheAttente, ficheGardee, ficheIssue, fichePage, fichePassee, ficheOf, ficheTerminee } from "./fiche-evenement.js";
import { buildEmploi, EMPLOI_TUILE, emploiPage } from "./emploi.js";
import { buildMarches, marchesPage } from "./marches-publics.js";
import { actualitesPage, bornesPage, busOutran, busPage, coupuresPage, daePage, eauPage, electricitePage, randonneesPage, secheressePage, tracePage, velosPage } from "./domains.js";
import { volcanPage } from "./volcan.js";
import { airPage } from "./air.js";
import { sportPage } from "./sport.js";
import { calendrierPage } from "./calendrier.js";
import { cruesPage } from "./crues.js";
import { sentiersPage } from "./sentiers.js";
import { traficPage } from "./trafic.js";
import { cyclonesPage } from "./cyclones.js";
import { historiquePage } from "./historique.js";
import { agendaPage } from "./agenda.js";
import { concertsPage, weekendPage } from "./evenements.js";
import { communePath as enfantsPath, enfantsCommunePage, enfantsPage } from "./enfants.js";
import { coupuresCommunePage } from "./coupures.js";
import { cloudSeaTold, hikesNear, summitOf } from "./liens.js";
import { LOGO_PETIT_SVG } from "./logo.js";
import { homePage } from "./home.js";
import { RELIEF_LEGER, RELIEF_PATH } from "./map.js";
import { ligne, mesure } from "./mesure.js";
import icons from "./icons.json" with { type: "json" };
import og from "./og.json" with { type: "json" };
import presse from "./presse.json" with { type: "json" };
import rubriques from "./og-rubriques.json" with { type: "json" };
import { nouveautesPage } from "./nouveautes.js";
import { bathingPage, PATH as BAIGNADE } from "./baignade.js";
import { buildMerHistorique, KEY as MER_HISTORIQUE_KEY, merHistoriquePage, PATH as MER_HISTORIQUE } from "./mer-historique.js";
import { carburantsPage } from "./carburants.js";
import { collectePage, communeOf } from "./collecte.js";
import * as tcoCommuniques from "../providers/tco-communiques.js";
import { decheteriesPage, pointsFile } from "./decheteries.js";
import { alertePage } from "./alerte-cyclone.js";
import { kitPage } from "./kit-cyclone.js";
import { pechePage } from "./peche.js";
import { ficheDonnees } from "../tools/terrain.js";
import { ALIASES as TERRAIN_ALIASES, asked as terrainAsked, PATH as TERRAIN, terrainPage } from "./terrain.js";
import { MODELE_CSV, publierPage } from "./publier.js";
import { passePage } from "./cyclones-passes.js";
import { PASSES, slugDuNom } from "../historique/cyclones-passes.js";
import { ecolesPage } from "./ecoles.js";
import { COMMUNES as COLLECTE_COMMUNES, communeSlug } from "../vie/collecte.js";
import { LIVE_COMMUNES } from "../vie/decheteries.js";
import * as carburants from "../providers/carburants.js";
import { aujourdhuiPage } from "./aujourdhui.js";
import { communeRss } from "./rss.js";
import { FEUX_PATH, feuxPage } from "./feux.js";
import * as crwSerie from "../providers/crw-serie.js";
import * as coraux from "../providers/coraux.js";
import * as feux from "../providers/feux.js";
import * as ovpfBulletin from "../providers/ovpf-bulletin.js";
import * as prefecture from "../providers/prefecture.js";
import { rafraichirConnecteurs, rafraichirPropositions } from "../tools/agenda.js";
import * as bord from "./bord.js";
import { flux, ICS_PATH, JSON_PATH } from "./flux-associations.js";
import { margin, scheduledEvery } from "./partagees.js";
import { ALIASES as ASSOCIATIONS_ALIASES, annuaire as annuaireAssociations, associationsPage, PATH as ASSOCIATIONS_PATH, preuve } from "./associations.js";
import { readCopies, refresh, resume } from "../tools/resume.js";
import { SCRIPT as ALLER_SCRIPT, SCRIPT_PATH as ALLER_PATH } from "./aller.js";
import { rejeuScript, rejeuScriptPath } from "./meteo-carte.js";
import { CURSEUR_FILE, curseurScript, curseurScriptPath } from "./carte-curseur.js";
import { cumulsScript, cumulsScriptPath } from "./pluie-cumuls.js";
import { chiffresScript, chiffresScriptPath } from "./en-chiffres.js";
import { notFoundPage, offlinePage } from "./pages.js";
import { seaPage } from "./mer-page.js";
import { vigilancePage } from "./vigilance-page.js";
import { placePage } from "./lieu-page.js";
import { legalPage } from "./legal-page.js";
import { buildMeteo, meteoPage } from "./meteo-page.js";
import { CSS, FONT_PATH, STYLE_PATH } from "./style.js";
import { OFFLINE_PATH, serviceWorker, SW_PATH } from "./pwa.js";
import { meteoPath, pageOf, PAGES, PRINCIPAL } from "./places.js";
import { pressePage, pressFigures, toolCount } from "./presse.js";
import { avisPost } from "./avis-envoi.js";
import * as connecteurs from "./connecteurs.js";
import * as alertesPush from "./alertes.js";
import { enLigne as alertesEnLigne } from "./alertes-drapeau.js";
import { alertesPage, PATH as ALERTES_PAGE } from "./alertes-page.js";
import * as espaceClub from "./club.js";
import { COMMUNIQUE_PATH, communique } from "./communiques.js";
import { INFOROUTE_PATH, inforoutePost } from "./inforoute.js";
import * as inforoute from "../inforoute.js";
import * as formulaires from "./propositions.js";
import * as traces from "../providers/traces.js";
import { SECTEURS, secteurOf } from "../traces/secteurs.js";
import { secteurPage } from "./randonnees.js";
import { aProposPage, llmsTxt } from "./a-propos.js";
import { PATH as VALEURS, valeursPage } from "./valeurs.js";
import { enPage, PATH as EN } from "./en.js";
import { PATH as JEUX_TRANSPORT, transportDonneesPage } from "./transport-donnees.js";
import { antennesPage, PATH as ANTENNES } from "./antennes.js";
import { fichesFile } from "./antennes-fiche.js";
import { couvertureFile } from "./couverture.js";
import { annuaireEcolesPage, PATH as ECOLES } from "./ecoles-annuaire.js";
import { cartePage, PATH as CARTE } from "./carte.js";
import * as sitesHs from "../providers/sites-hs.js";
import { applicationPage, PATH as APPLICATION } from "./application.js";
import { APK_PATH, APK_URL, appliPage, PATH as APPLI } from "./appli.js";
import { ouvrirDonneesPage, PATH as GUIDE } from "./ouvrir-donnees.js";
import { ALIASES as ENTREPRISES_ALIASES, DISCRETE as ENTREPRISES_DISCRETE, entreprisesPage, PATH as ENTREPRISES } from "./entreprises.js";
import { gardee } from "./sitemap-gardees.js";
import { enDirect, lireDates, preparerDates, type Registre } from "./dates-pages.js";
import { PATH as SANS_REPONSE, sansReponsePage } from "./sans-reponse.js";
import { chiffres, type Copie, inventaire, KEY as CHIFFRES_KEY, PATH as CHIFFRES } from "../chiffres.js";
import { chiffresPage } from "./chiffres.js";
import { toutesLesSources } from "../server.js";
import { etat as sansReponse, fraicheur as sansReponseFraicheur } from "../sans-reponse.js";
import { connecteurPage } from "./connecteur.js";
import { enTetes, SECURITY_TEXT, SECURITY_TXT } from "./securite.js";
import { typo, typoPage } from "./typo.js";
import { tripGonePage, tripPage } from "./trajet.js";
import { lineDay, searchStops, stopPageDepartures, TRIP_PATH, tripRun } from "../tools/transports.js";
import { ARRETS_RENOMMES, searchPage, stopPage } from "./arret.js";
import { LINE_PATH, linePages } from "./ligne.js";
import { LINE_NOINDEX, linePage } from "./ligne-page.js";
import { answer, askedOf, ITINERAIRE_PATH, itinerairePage } from "./itineraire.js";
import { endOf } from "../tools/itineraire.js";
import { STOP_PATH } from "./domains.js";
import { ARRETS_LISTE, arretsListeResponse } from "./arrets-autour.js";
import * as transit from "../providers/transit.js";
import { carteRoute } from "./vigilance-carte.js";
import { carteRoute as cmrsRoute } from "./cmrs-carte.js";
import { enChargement, INTERDITS, INTERDITS_SANS_ARRETS, revenir, robot, ROBOTS_REFUSES, ROBOTS_SANS_ARRETS } from "../robots.js";
import { PATH as PLUIE_RADAR, rainGrid } from "./pluie-radar.js";
import { historiqueResponse, PATH as ELECTRICITE_HISTORIQUE } from "./electricite-historique.js";
import { buildStation, STATION_PATH, STATIONS, stationOf, stationPage, stationPath } from "./station.js";
import { CUMULS_PATH, DUREES, type Fin, FINS, JOUR_FILE, PATHS as REJEU, rejeu, rejeuCumuls, rejeuFin, rejeuJour } from "./rejeu.js";
import { COUCHE_PATH, coucheResponse, RESUME_PATH, resumeResponse } from "./couches.js";
import { UV_HEADERS, UV_PATH, uvMoufia } from "./uv-moufia.js";
import { partageVideo, VIDEO_PATH } from "./partage-video.js";
import { audience, TEAM } from "../metrics.js";

/**
 * How long a browser keeps a page with the vigilance's banner: a minute, as the live pages. A banner raised or lifted is
 * never an hour late, on a page of fixed text either (test/vigilance-partout.test.ts, 24/11/2026).
 */
const BANNER_MAX_AGE = 60;

const HTML = {
  "content-type": "text/html; charset=utf-8",
  // Short: the live block changes every few minutes, and the vigilance's banner with it; the data behind it has its own cache.
  "cache-control": `public, max-age=${BANNER_MAX_AGE}`,
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
};
const STATIC = "public, max-age=604800";
// A feed reader comes back every few minutes at most; the copies behind it change every few minutes too.
const RSS = { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, max-age=300", "access-control-allow-origin": "*", "x-content-type-options": "nosniff" };
// A trace downloads as a file; the ONF's state in it is an hour old at most. Never indexed: Googlebot read the traces
// as pages, 11 % of what it read of rundata.re, and counted them among those « explorées, non indexées » (Search
// Console, 20/11/2026); the trail's page, which links to its trace, is the one to find.
const GPX = { "content-type": "application/gpx+xml; charset=utf-8", "cache-control": "public, max-age=3600", "access-control-allow-origin": "*", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" };

/**
 * The search engines skip the addresses with `?maj=` (pages/ask): copies of a page made for the assistants, which
 * would spend the few pages a day a search engine reads on a new site. The assistants' fetchers still read them.
 * No robot follows a trip (web/trajet.ts): its page is not indexed, and it has an address per stop and per day, which
 * a stop's page links for each of its buses and which links back to each stop: a crawler went round them, 1 300 an hour.
 * The page that draws Météo-France's bulletin for Cloudflare's browser (web/vigilance-carte.ts) is not for anyone else.
 * What every robot is forbidden is INTERDITS (robots.ts), which the Worker also refuses to the robots that ignore it.
 * The robots of ROBOTS_SANS_ARRETS are forbidden the stops' pages too, in one group that repeats what every robot is
 * forbidden: a robot named in a group of its own follows that group only, never « * ». The robots of ROBOTS_REFUSES are
 * forbidden everything, and refused it.
 */
const DISALLOW = INTERDITS.map((p) => `Disallow: ${p}\n`).join("");
const SANS_ARRETS = ROBOTS_SANS_ARRETS.map((n) => `User-agent: ${n}\n`).join("") + INTERDITS_SANS_ARRETS.map((p) => `Disallow: ${p}\n`).join("");
const REFUSES = ROBOTS_REFUSES.map((n) => `User-agent: ${n}\n`).join("");
const ROBOTS = (origin: string) =>
  `User-agent: Googlebot\nUser-agent: GoogleOther\nUser-agent: Bingbot\nDisallow: /*?maj=\n${DISALLOW}Allow: /\n\nUser-agent: *\n${DISALLOW}Allow: /\n\n${SANS_ARRETS}Allow: /\n\n${REFUSES}Disallow: /\n\nSitemap: ${origin}/sitemap.xml\n`;

/** IndexNow (Bing, Yandex, Seznam, Naver): the key that proves rundata.re's submissions are ours. Public by design. */
export const INDEXNOW_KEY = "9cb4a2d427093776313488cb4d39b24a";
// Proves to the official MCP registry that rundata.re publishes re.rundata/*: the public half of the key that signs its publications.
const MCP_REGISTRY_AUTH = "v=MCPv1; k=ed25519; p=FTzDdb5aS1w9JIe6rHUyRBhGknTv/RhlS1oKdNz1+nE=";
// Proves to OpenAI's plugin portal that the MCP server is ours: the token the portal shows when the server is connected,
// served as it is (the Worker's secret OPENAI_APPS_CHALLENGE). Without it, the path is not found like any other.
const OPENAI_CHALLENGE = "/.well-known/openai-apps-challenge";

/**
 * The fetchers of AI assistants and search engines. A person gets a page without its live block rather than wait
 * more than a few seconds; these read the page once and answer from it, so they wait longer for a page that has no
 * copy, and for the refresh of a copy the scheduled event has left behind. A page's own copy (a place's, a station's,
 * a commune's) they wait for HOME_READER_WAIT_MS at most, then get it as it is, its time said (`ownWaits`): past
 * ~1.5 s, ChatGPT-User gives up. Not the crawlers that gather pages to train a model (ClaudeBot, GPTBot,
 * meta-externalagent): what they read is kept as it was, and the copy does for them.
 */
// rundata-check: the daily check of the sources (bin/check-sources.ts), which must see the data, not the cache.
// Google-InspectionTool: the Search Console's URL inspection, which reads a page once when its indexing is asked; taken
// for a person until 19/11/2026, it waited 4 s on /bus on 19/11 and was told to come back (503).
const READERS = /rundata-check\/|ChatGPT-User|OAI-SearchBot|Claude-User|Claude-SearchBot|Perplexity|MistralAI|meta-externalfetcher|facebookexternalhit|Googlebot|Google-InspectionTool|bingbot|Applebot|DuckAssistBot/i;
const READER_WAIT_MS = 25_000;
// The vigilance page waits longer than a banner for Météo-France: it is the page's whole content.
const VIGILANCE_WAIT_MS = 8000;
// How long a view of /mer waits for the corals' grid (providers/coraux.ts) when no data center has it yet.
const REEF_WAIT_MS = 2000;
// How long it waits for the island's last grid in KV when its data center has none of the day: past a day the grid is
// read again at the view, and from 05 to 12/12/2026 the first view of each day waited for NOAA 2 s, then went without the
// section (ERDDAP answering in more). The last grid, with its own day, is shown at once, the new one read behind.
const REEF_KEPT_WAIT_MS = 300;

/** The last corals' grid a view of /mer kept, however old, or nothing: what the page says of it has its own day. */
function reefKept(cache: Cache, now: Date): Promise<Cached<coraux.Coraux> | undefined> {
  return cache.peek<coraux.Coraux>(coraux.KEY, now.getTime() - 24 * 3600_000, REEF_KEPT_WAIT_MS).catch(() => undefined);
}
// The subrequests a tile's build is assumed to take when it was measured neither in this isolate nor with its copy.
const TILE_COST_UNKNOWN = 25;

export const isReader = (request: Request) => READERS.test(request.headers.get("user-agent") ?? "");

/** How long to wait for a page's data that this data center has never built, or has an old copy of (web/data.ts). */
const waitFor = (request: Request) => (isReader(request) ? READER_WAIT_MS : undefined);

// The scheduled event refreshes the shared copies at their rate (web/partagees.ts): a reader gets such a copy at once
// while it is within that rate and its margin (a copy written just before its slot waits for the next), and two events
// more (one a few minutes late, one left for the budget), its refresh going on behind. Waiting for it held Googlebot or
// ChatGPT-User up to 25 s on /crues, kept every 15 min (26/10/2026). Past that, the scheduled event has fallen behind:
// the reader waits for the refresh, as before. The daily check of the sources waits always: it must see the data, not a
// copy.
const SCHEDULED_SLACK_MS = 10 * 60_000;
const CHECK = /rundata-check\//i;
// Copies no scheduled event keeps, that a reader gets as they are within this age, their refresh going on behind. The
// hikers' page's (web:randonnees, also read by /randonnees/<secteur>): built from the ONF's map, which the scheduled event
// reads every hour, and AROME's grids; on 25/11/2026 at 23:02, OAI-SearchBot waited 10.8 s on
// /randonnees/hauts-de-l-ouest for it to be built again, AROME's grids slow.
const READER_KEEPS_MS: Record<string, number> = { "web:randonnees": 30 * 60_000 };
const readerWaits: ReaderWaits = (key, value, ageMs) => {
  if (READER_KEEPS_MS[key] != null) return ageMs > READER_KEEPS_MS[key];
  const every = scheduledEvery(key, value);
  return every == null || ageMs > every * 60_000 + margin(every) + SCHEDULED_SLACK_MS;
};
/**
 * Whether a stop's page gives `request` the real-time feed already read rather than wait for it (gtfsrt.ts
 * `realtimeKept`): the fetchers of assistants and search engines (READERS), and every other visitor that is not a
 * person by its headers (metrics.ts `audience`: a declared crawler such as GPTBot or SemrushBot, a script, a browser
 * from a cloud network). Over 48 h to 22/11/2026, GPTBot waited 0.9 s in the middle and Semrush 1.2 s for a feed read
 * during the view, up to 4.3 s when it fell silent at that read (Loki). A person still waits for the feed: the times
 * announced live are what they came for. The daily check of the sources waits too: it must see the data.
 */
export const keptFeed = (request: Request): boolean => {
  const reader = readerOf(request);
  if (reader !== false) return typeof reader === "function";
  const asn = (request as { cf?: { asn?: number } }).cf?.asn;
  return !["humain", TEAM].includes(audience(request.headers, typeof asn === "number" ? asn : undefined));
};

/** Whether `request`'s reader waits for a page's old copy to be refreshed (web/data.ts `snapshot`). */
export const readerOf = (request: Request): boolean | ReaderWaits =>
  isReader(request) && (CHECK.test(request.headers.get("user-agent") ?? "") || readerWaits);

// The home page: an assistant's fetcher waits for the weather's refresh this long at most, then gets the copy as it is,
// its time said, the refresh going on after the answer (a person's banner wait for the vigilance). From 04 to 07/11/2026,
// ChatGPT-User gave up 94 of its 118 reads of / before the page was sent, at 1,360 ms in the middle (none answered past
// 1,524 ms), while the page waited up to 25 s for the stations to be read again. Without any copy, the page goes without
// its live block, as a person's past WAIT_MS: its tiles say to reload it. The daily check of the sources still waits
// READER_WAIT_MS: it must see the data, not a copy.
export const HOME_READER_WAIT_MS = 800;

/** How long the home page waits for `request`: the weather's copy (and whether for its refresh), then the vigilance. */
export function homeWaits(request: Request): { meteo: number | undefined; reader: boolean | ReaderWaits; vigilance: number } {
  const reader = readerOf(request);
  if (!reader) return { meteo: undefined, reader, vigilance: BANNER_WAIT_MS };
  if (reader === true) return { meteo: READER_WAIT_MS, reader, vigilance: READER_WAIT_MS };
  return { meteo: HOME_READER_WAIT_MS, reader, vigilance: BANNER_WAIT_MS };
}

// A page's own copy (web:lieu, web:station, web:commune), kept by no scheduled event: a reader waited for its refresh
// up to READER_WAIT_MS whenever it was more than FRESH_SECONDS old. From 08 to 12/11/2026, OAI-SearchBot read the
// /meteo/<lieu> pages 264 times in 4 days, 2,383 ms in the middle (p90 4,931 ms), the stations, the radar, the FFVL,
// the METAR, Pioupiou and Open-Meteo read again before the answer, and ChatGPT-User gave up 3 of its 17 reads: the
// slowness of /meteo/piton-de-la-fournaise (2,644 ms in the middle) was theirs. It now waits as on the home page, the
// refresh going on after the answer, and without any copy the page goes without its live block. The daily check of
// the sources still waits READER_WAIT_MS.
/** How long a page waits for its own copy for `request`, and whether for its refresh (web/data.ts `snapshot`). */
export function ownWaits(request: Request): [number | undefined, boolean | ReaderWaits] {
  const reader = readerOf(request);
  if (!reader) return [undefined, false];
  return reader === true ? [READER_WAIT_MS, true] : [HOME_READER_WAIT_MS, true];
}

// A station's page (web/station.ts) is its last measure: its copy is kept by data center and built again only by a view
// there, so a person got it as it was, whatever its age that day, its refresh after the answer. On 23/11/2026 at 06:58,
// the first view of /meteo/station/97422445 (Bras-Sec) in its data center showed the measure of 06:06 while that of
// 06:48 was out. A person now waits for the refresh of a copy older than STATION_STALE_MINUTES (two slots of the
// 6-minute package and a margin), up to WAIT_MS, then gets the copy as it is, its measure dated. The same build as the
// refresh behind the answer: no request more.
export const STATION_STALE_MINUTES = 15;
const stationStale: ReaderWaits = (_key, _value, ageMs) => ageMs > STATION_STALE_MINUTES * 60_000;
/** How long a station's page waits for its copy for `request`, and whether for its refresh (web/data.ts `snapshot`). */
export function stationWaits(request: Request): [number | undefined, boolean | ReaderWaits] {
  return readerOf(request) ? ownWaits(request) : [undefined, stationStale];
}

// A page's own copy too old to be told as the present: older than OLD_MINUTES, where the place's page says « Ce n'est
// pas le temps qu'il fait maintenant », or made before midnight. Each data center keeps its own, rebuilt only by a view
// there: from 12 to 14/11/2026, readers were given 677 of them while they were rebuilt, 316 minutes old in the middle,
// up to 24 h (on 13/11 at 05:46, OAI-SearchBot read /meteo/saint-gilles-les-bains twice a second apart, from two data
// centers: copies 1,085 and 725 minutes old). The fetchers that answer someone now wait for its refresh until
// LIVE_READER_WAIT_MS, under ChatGPT-User's ~1.5 s, then get the page without its live block rather than old figures;
// the search engines' (OAI-SearchBot gave up none of 403 reads, the longest 21.7 s) wait for it until READER_WAIT_MS;
// a person, only for a copy made before midnight, until WAIT_MS, as before. A link's preview (facebookexternalhit)
// gets the copy, its measure dated; the daily check of the sources waits always (`ownWaits`).
const LIVE_READERS = /ChatGPT-User|Claude-User|Perplexity-User|MistralAI-User|meta-externalfetcher|DuckAssistBot/i;
const PREVIEWS = /facebookexternalhit/i;
export const LIVE_READER_WAIT_MS = 1300;
/** Whether `request` comes from a fetcher that answers someone now: never told to come back later (`site`). */
export const lecteurDirect = (request: Request) => LIVE_READERS.test(request.headers.get("user-agent") ?? "");
/** What a view of a page's own copy does with one too old to be told as the present (web/data.ts `OldCopy`). */
export function oldCopy(request: Request): OldCopy | undefined {
  const ua = request.headers.get("user-agent") ?? "";
  if (CHECK.test(ua) || PREVIEWS.test(ua)) return undefined;
  if (!isReader(request)) return { afterMs: Infinity, waitMs: WAIT_MS };
  return { afterMs: OLD_MINUTES * 60_000, waitMs: LIVE_READERS.test(ua) ? LIVE_READER_WAIT_MS : READER_WAIT_MS };
}

// A page's own copy that this data center has none of: a search engine's fetcher (a reader that answers no one now) waits
// for its build until READER_WAIT_MS, rather than HOME_READER_WAIT_MS, past which the page goes without its live block,
// « … se chargent », and a robot is told to come back (robots.ts). From 17 to 19/11/2026, 103 of the 127 robots' 503
// were that, answered at 850 to 1,000 ms: 76 to OAI-SearchBot, mostly on /meteo/<lieu> and /communes/<commune>. A
// build from nothing takes 3 to 8 s there; OAI-SearchBot gave up none of 403 reads, the longest 21.7 s. The fetchers
// that answer someone now keep their wait (`ownWaits`), as people.
/** How long a page waits for its own copy's build for `request` when this data center has none (web/data.ts `snapshot`). */
export const withoutCopy = (request: Request): number | undefined => (isReader(request) && !lecteurDirect(request) ? READER_WAIT_MS : undefined);

// The search engines' fetchers, which index a page and answer no one now: given the page's own copy of the day as it is,
// whatever its age, its refresh going on after the answer (web/data.ts `snapshot`), rather than a whole build before it.
// From 19 to 22/11/2026 (Worker logs, « réponse : »), on /communes/<commune>: Googlebot 15 views, 18 ms in the middle;
// people 118, 0.68 s, p90 2.1 s; OAI-SearchBot 69, 2.3 s, p90 3.8 s, 17 past 3 s, up to 25 s; from 21 to 22/11, its p90
// 4.9 s on /meteo/<lieu> (122 views, up to 17.5 s) and 4.6 s on /aujourdhui/<commune>. Its slow views each built the
// page from nothing (75 to 100 subrequests): the copy of the place (web/data.ts ISLAND_PAGES for the communes), built by
// the views only, was past OLD_MINUTES where few read it, and counted as none for it. A measure past OLD_MINUTES is said
// so on /meteo/<lieu> (web/lieu-page.ts) and /communes/<commune> (web/commune.ts), and left out of /aujourdhui/<commune>
// past 30 minutes (tools/resume.ts `METEO_MAX_MIN`); the vigilance banner is read apart, as for every view. A copy from
// before midnight still waits for its refresh, as before; the fetchers that answer someone now, people and the daily
// check of the sources keep theirs.
// Google-InspectionTool: the Search Console's URL inspection, read once when an indexing is asked, which indexes the page
// too: it waited for the rebuild of a copy older than OLD_MINUTES, 12 of its 40 reads of /communes/<commune> past 2 s
// from 21 to 24/11/2026 (Worker logs).
const INDEXERS = /OAI-SearchBot|Googlebot|Google-InspectionTool|bingbot|Applebot|Claude-SearchBot/i;
/** Whether `request` comes from a search engine's fetcher that indexes the page (`INDEXERS`). */
export const indexeur = (request: Request) => {
  const ua = request.headers.get("user-agent") ?? "";
  return INDEXERS.test(ua) && !CHECK.test(ua) && !lecteurDirect(request);
};
// The robots of search engines that index the pages, for later: a copy of the day younger than ROBOT_COPY_SECONDS is
// given to them as it is, its time written on the page, and not built again behind their answer (web/data.ts
// `snapshot`). On 11/12/2026, they took some 400 000 ms of the Worker's CPU, most of it to rebuild copies few people
// opened (OAI-SearchBot 209 000, Amazonbot 42 000, KeenableBot 39 000). The fetchers that answer someone now
// (LIVE_READERS), a link's preview, the Search Console's URL inspection (asked once, to see the page as it is) and the
// daily check of the sources are not among them, and keep their waits.
const ROBOTS_INDEX = /OAI-SearchBot|Claude-SearchBot|Googlebot|bingbot|Applebot|KeenableBot|Amazonbot|ExaSearchBot|PerplexityBot|DuckDuckBot|YandexBot|Baiduspider/i;
/** Whether `request` comes from a search engine's robot that a recent copy does for (`ROBOTS_INDEX`). */
export const robotIndex = (request: Request) => {
  const ua = request.headers.get("user-agent") ?? "";
  return ROBOTS_INDEX.test(ua) && !CHECK.test(ua) && !PREVIEWS.test(ua) && !/Google-InspectionTool/i.test(ua) && !lecteurDirect(request);
};

/**
 * How a view of /communes/<commune>, /meteo/<lieu> or /aujourdhui/<commune> waits for its own copies (`snapshot`'s
 * `waitMs`, `reader`, `old`, `withoutCopyMs`): as `ownWaits`, `oldCopy` and `withoutCopy` say, but for a search engine's
 * fetcher, the copy of the day at once.
 */
export function indexWaits(request: Request, now: Date): [number | undefined, boolean | ReaderWaits, OldCopy | undefined, number | undefined] {
  if (!indexeur(request)) return [...ownWaits(request), oldCopy(request), withoutCopy(request)];
  // A copy of the day is never too old for it; one from before midnight is useless here, KV waited for longer.
  return [HOME_READER_WAIT_MS, false, { afterMs: Infinity, waitMs: READER_WAIT_MS, uselessAfterMs: sinceMidnight(now) * 1000 }, withoutCopy(request)];
}

/** `snapshot`'s waits for a place's weather (web:lieu), its forecast not counted in its completeness (`withoutForecast`). */
const placeWaits = (request: Request, now: Date) => {
  const [waitMs, reader, old, without] = indexWaits(request, now);
  return [waitMs, reader, withoutForecast, old, without] as const;
};

/** Waits as `waits` says, or as the reader would. */
const alsoWaits = (waits: ReaderWaits, reader: boolean | ReaderWaits): ReaderWaits => (key, value, ageMs) =>
  waits(key, value, ageMs) || (typeof reader === "function" ? reader(key, value, ageMs) : reader);

/** A page without its live block is not kept, nor one from a copy of another revision (web/data.ts `snapshot`): the next load should have it. */
export const htmlFor = (data: unknown) => (data && !(data as { outdated?: boolean }).outdated ? HTML : { ...HTML, "cache-control": "no-store" });

/**
 * A page from its copies, `render(true)`. A copy the code can no longer read (CACHE_FORMAT not raised, cache.ts) makes
 * the render throw: the page is then rendered without its live block, `render(false)`, never kept, and its own copies
 * are built again after the response (`again`), so that the next view has them.
 */
function page(path: string, render: (live: boolean) => string, data: unknown, background: Background, again: (() => Promise<unknown>)[] = []): Response {
  try {
    return new Response(render(true), { headers: htmlFor(data) });
  } catch (err) {
    console.error(`page ${path} : rendu impossible avec ses copies, rendue sans elles`, why(err));
    for (const build of again) background(afterAnswer(build).catch((e) => console.error(`page ${path} : reconstruction impossible`, why(e))));
    return new Response(render(false), { headers: htmlFor(null) });
  }
}

/** Whether the volcano's copy says it is in alert; a copy that cannot be read is left to `page` to rebuild. */
const inAlert = (v: VolcanAnswer) => {
  try {
    return alerteVolcan(v);
  } catch {
    return false;
  }
};

/** The copy under `key` built again, whatever its age: the one there broke a page. */
const rebuild = (cache: Cache, key: string, build: () => Promise<unknown>) => () => cache.get(key, 0, () => measured(key, build));

const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
let icoBytes: Uint8Array<ArrayBuffer> | undefined;
let swText: string | undefined;

/**
 * The domain pages: built from a tool's answer, kept like the other pages (web/data.ts). `waits`: whether every visitor,
 * not only an assistant's reader, waits for the refresh of an old copy (`snapshot`), for a page that would say something
 * wrong from it.
 */
// The oldest copy of /bus a view shows as it is, its refresh after the answer: past it, the view waits for the refresh
// (WAIT_MS for a person), since the next departures and their delays change by the minute. The scheduled event writes
// a new copy every 5 minutes (web/partagees.ts SHARED): a copy past 10 minutes means it missed one.
export const BUS_MAX_AGE_MS = 10 * 60_000;

export const DOMAINS: Record<string, { key: string; build: (cache: Cache, now: Date) => Promise<any>; page: (origin: string, data: Cached<any> | null, now: Date, alerte?: Alerte, avec?: any) => string; waits?: ReaderWaits; /** Another page's copy the page also shows, read as it is (never built for it). */ avec?: string }> = {
  // The records of /historique's stations of reference, from its copy (block « Records »).
  "/meteo": { key: "web:meteo", build: buildMeteo, page: meteoPage, avec: "web:historique" },
  "/volcan": { key: "web:volcan", build: buildVolcan, page: volcanPage },
  "/air": { key: "web:air", build: buildAir, page: airPage },
  "/electricite": { key: "web:electricite", build: buildElectricite, page: electricitePage },
  "/calendrier": { key: "web:calendrier", build: buildCalendrier, page: calendrierPage },
  // A copy past what it knows of a station would say « Pas de départ prévu » there (web/domains.ts `busOutran`); one older
  // than BUS_MAX_AGE_MS would give delays long changed: both are refreshed before they are shown.
  "/bus": { key: "web:bus", build: (cache, now) => buildBus(now, cache), page: busPage, waits: (_key, value, ageMs) => ageMs > BUS_MAX_AGE_MS || (value as BusData).gares.some((g) => busOutran(g, ageMs)) },
  "/trafic": { key: "web:trafic", build: buildTrafic, page: traficPage },
  "/velos": { key: "web:velos", build: buildVelos, page: velosPage },
  "/bornes": { key: "web:bornes", build: buildBornes, page: bornesPage },
  "/eau": { key: "web:eau", build: buildEau, page: eauPage },
  "/randonnees": { key: "web:randonnees", build: buildRandonnees, page: randonneesPage },
  "/sentiers": { key: "web:sentiers", build: buildSentiers, page: sentiersPage },
  "/secheresse": { key: "web:secheresse", build: buildSecheresse, page: secheressePage },
  "/coupures-eau": { key: "web:coupures", build: buildCoupures, page: coupuresPage },
  "/defibrillateurs": { key: "web:dae", build: buildDae, page: daePage },
  // Its copy is shared, refreshed every 30 minutes by the scheduled event (web/partagees.ts): a reader gets it at once
  // where it comes, as /crues's (`readerOf`). Built by its view before, a robot waited for its 40 sources whenever its
  // copy was more than 5 minutes old there, 2.7 s in the middle over 7 days and up to 12 s (Loki, 20/11/2026).
  "/sport": { key: "web:sport", build: buildSport, page: sportPage },
  "/decheteries": { key: "web:dechets", build: (cache) => buildDechets(cache), page: decheteriesPage },
  "/cyclones": { key: "web:cyclones", build: buildCyclones, page: cyclonesPage },
  "/crues": { key: "web:crues", build: buildCrues, page: cruesPage },
  "/historique": { key: "web:historique", build: buildHistorique, page: historiquePage },
  // The sea's history from D1 (web/mer-historique.ts): its summary kept 6 hours, the page's copy built from it.
  [MER_HISTORIQUE]: { key: MER_HISTORIQUE_KEY, build: buildMerHistorique, page: merHistoriquePage },
  // Its copy, which the events' own pages and the agendas' tiles cut, is shared too, refreshed every 30 minutes by the
  // scheduled event (web/partagees.ts): a reader gets it at once, as /sport's, rather than wait for the slowest agenda.
  "/evenements": { key: "web:agenda", build: buildAgenda, page: agendaPage },
  // Parts of the events page's copy, with their own title for what people search.
  "/evenements/ce-week-end": { key: "web:agenda", build: buildAgenda, page: weekendPage },
  "/evenements/concerts": { key: "web:agenda", build: buildAgenda, page: concertsPage },
  "/actualites": { key: "web:actualites", build: buildActualites, page: actualitesPage },
  // Shared as /evenements's (web/partagees.ts): a data center with no copy reads the island's from KV rather than build it.
  "/enfants": { key: "web:enfants", build: buildEnfants, page: enfantsPage },
  "/emploi": { key: "web:emploi", build: buildEmploi, page: emploiPage },
  "/marches-publics": { key: "web:marches-publics", build: buildMarches, page: marchesPage },
};

/** How to build each category page's copy, by its cache key: what the home page and the commune pages show as tiles. */
const BUILDS: Record<string, (cache: Cache, now: Date) => Promise<unknown>> = {
  ...Object.fromEntries(Object.values(DOMAINS).map((d) => [d.key, d.build])),
  "web:mer": buildSea,
};
// The home page's tiles besides the weather and the vigilance; a commune page's besides its own.
// The news first: on a day of mobilisation its headlines go above the tiles.
export const HOME_TILES = ["web:actualites", "web:volcan", "web:air", "web:electricite", "web:calendrier", "web:bus", "web:trafic", "web:velos", "web:bornes", "web:eau", "web:sentiers", "web:secheresse", "web:coupures", "web:sport", "web:cyclones", "web:historique", "web:agenda", "web:crues", "web:emploi", "web:marches-publics"];
// A commune's feed: the copies besides the vigilance (web/rss.ts).
const RSS_TILES = ["web:coupures", "web:randonnees", "web:volcan"];
// web:marches-publics: the commune's open notices, with the link to /marches-publics?commune=<slug> (web/commune.ts).
export const COMMUNE_TILES = ["web:air", "web:mer", "web:volcan", "web:electricite", "web:calendrier", "web:coupures", "web:secheresse", "web:eau", "web:randonnees", "web:agenda", "web:marches-publics"];

/**
 * How young a tile's copy is to be shown without being brought up to date: FRESH_SECONDS, and made since the last
 * midnight in La Réunion, however young, since its words of the day would be yesterday's (web/data.ts, `snapshot`).
 */
export const tileFreshMs = (now: Date) => Math.min(FRESH_SECONDS, sinceMidnight(now)) * 1000;

/**
 * The last copy of each of these pages, without building them: building them all would not fit in one invocation.
 * Once the page's own data is fresh, those of another revision and the oldest of the others (or one never built) are
 * brought up to date afterwards, as far as the invocation's subrequests go (tools/resume.ts, `refresh`). `own`
 * undefined: a page without data of its own (a feed), which never holds up a refresh.
 */
/** The small view a tile reads of a large copy (data.ts `randonneesTuiles`), by the copy's key: its build and refresh stay the copy's. */
const TILE_VIEWS: Record<string, string> = { "web:randonnees": RANDONNEES_TUILES, "web:volcan": VOLCAN_ETAT, "web:emploi": EMPLOI_TUILE };
const peekTile = (cache: Cache, key: string, freshAfter: number) => cache.peek<any>(TILE_VIEWS[key] ?? key, freshAfter);

/** What the home page reads before it is written: its weather, the vigilance and its tiles, all at once. */
type HomeReads = [Cached<Awaited<ReturnType<typeof buildMeteo>>> | null, Awaited<ReturnType<typeof vigilanceNow>>, TuilesLues];

/**
 * The home page's reads, started with the volcano's state (`site`) rather than after it, the tiles with the weather
 * rather than after it: on a bench that plays the data center's cache, KV and the Worker's six connections, a view whose
 * data center's copies were over five minutes old answered in 912 ms reading them one stage after the other.
 */
function homeReads(request: Request, cache: Cache, background: Background, now: Date, volcanRead?: Promise<unknown>): Promise<HomeReads> {
  const waits = homeWaits(request);
  const fresh = tileFreshMs(now);
  // The volcano's tile reads the view the banner has just read (`volcanNow`): once in this isolate's memory, not twice.
  const peek = (k: string) => (k === "web:volcan" && volcanRead ? volcanRead.then(() => peekTile(cache, k, now.getTime() - fresh)) : peekTile(cache, k, now.getTime() - fresh));
  return Promise.all([
    snapshot(cache, DOMAINS["/meteo"].key, () => buildMeteo(cache, now), background, now, waits.meteo, waits.reader),
    vigilanceNow(cache, background, waits.vigilance, now),
    lireTuiles(cache, HOME_TILES, peek, now),
  ]);
}

async function tileCopies(cache: Cache, keys: string[], background: Background, own: Cached<unknown> | null | undefined, now: Date, read?: (Cached<any> | undefined)[]): Promise<(Cached<any> | null)[]> {
  // One read each, as long as the invocation has subrequests left: a tile past them waits for the next view.
  const budget = left();
  const fresh = tileFreshMs(now);
  const copies = read ?? await Promise.all(keys.map((k, i) => (i < budget ? peekTile(cache, k, now.getTime() - fresh) : Promise.resolve(undefined))));
  // A copy of another revision is shown until its turn, which comes first (cache.ts, `outdated`).
  const age = (c: Cached<unknown> | null | undefined) => (c && !c.outdated ? now.getTime() - c.fetchedAt.getTime() : Infinity);
  // Only what the tiles' builds took last time (here, or where their copies were built) and is left: otherwise their
  // pages or a later visit bring them up to date.
  if (own === undefined || (own && age(own) < FRESH_SECONDS * 1000)) {
    const due = keys.flatMap((key, i) => (age(copies[i]) >= fresh ? [{ key, build: () => BUILDS[key](cache, now), age: age(copies[i]), outdated: copies[i]?.outdated, cost: copies[i]?.cost, builtAt: copies[i]?.fetchedAt.getTime(), failedAt: copies[i]?.failedAt }] : []));
    refresh(cache, due, background, TILE_COST_UNKNOWN, now.getTime());
  }
  return copies.map((c) => c ?? null);
}

const localDay = (d: string | Date) => new Date(new Date(d).getTime() + 4 * 3600_000).toISOString().slice(0, 10);

/**
 * The pages of the list (web/sitemap-gardees.ts) that are open, each with the day it last changed what it says, from the
 * register the scheduled event keeps (web/dates-pages.ts); no <lastmod> for one it does not know yet. Search engines
 * use that date only when it is always exact: never « today » nor the day of a reading. No <changefreq>, which they ignore.
 */
function sitemap(origin: string, dates: Registre | undefined): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    adressesSitemap().map((u) => `<url><loc>${origin}${u}</loc>${dates?.[u]?.[1] ? `<lastmod>${localDay(new Date(dates[u][1]))}</lastmod>` : ""}</url>`).join("\n") +
    `\n</urlset>\n`;
}

/** The addresses of the sitemap: those of the list that are open. The others stay online and linked, in noindex (web/pages.ts `layout`). */
export const adressesSitemap = (): string[] => siteUrls().filter(gardee);

/**
 * Every page of the site, in the list or not (an address written another way leads to them too, `proche`). Without the
 * stops' pages when `arrets` is false: finding them all costs 20 to 35 ms of CPU in a new isolate (Node, 23/12/2026),
 * for `proche` at an address that is not a stop's.
 */
export function siteUrls(arrets = true): string[] {
  const urls: string[] = [...["/", ...Object.keys(DOMAINS), "/vigilance", "/ecoles-cyclone", "/alerte-cyclone", "/mer", "/peche", CARTE, "/collecte", ...COLLECTE_COMMUNES.map((c) => `/collecte/${communeSlug(c)}`)], "/communes", "/kit-cyclone", TERRAIN, ECOLES, "/publier", ...COMMUNES.map((p) => `/communes/${p.slug}`), ...COMMUNES.map((p) => electionsPath(p)), ...COMMUNES.map((p) => `/coupures-eau/${p.slug}`), ...COMMUNES.map((p) => `/aujourdhui/${p.slug}`), ...COMMUNES.map((p) => enfantsPath(p)),
    // The busiest stops only (scripts/build-transit.py): the others' pages are not indexed.
    ...(arrets ? [...transit.stopPages().values()].filter((p) => p.indexe).map((p) => `${STOP_PATH}/${p.slug}`) : []),
    ...PAGES.filter((p) => !PRINCIPAL[p.slug]).map((p) => `/meteo/${p.slug}`), ...STATIONS.map((x) => stationPath(x.id)), ...SECTEURS.map((x) => `/randonnees/${x.slug}`), ...traces.RANDONNEES.map((r) => `/randonnees/${r.slug}`),
    ...Object.values(traces.SENTIERS).map((t) => `/sentiers/${t.slug}`), ...["/presse", "/a-propos", VALEURS, EN, JEUX_TRANSPORT, APPLICATION, GUIDE, "/mcp", "/confidentialite", "/conditions", BAIGNADE, ...PASSES.map((c) => `/cyclones/${c.slug}`)],
    ...(formulaires.enLigne() ? [ASSOCIATIONS_PATH, formulaires.PROPOSER_PATH] : []),
    // The alerts on the phone once open (web/alertes-drapeau.ts): before, the page answers 404.
    ...(alertesEnLigne() ? [ALERTES_PAGE] : []),
    "/nouveautes", ANTENNES, SANS_REPONSE, CHIFFRES, "/carburants",
    // The fires' page only once FIRMS's key is there: before, it says the detection is not active.
    ...(feux.enabled() ? [FEUX_PATH] : []),
    // The companies' space once it is announced: in noindex before (web/entreprises.ts DISCRETE).
    ...(ENTREPRISES_DISCRETE ? [] : [ENTREPRISES])];
  return urls;
}

// The sitemap's pages as a set, made at the first address not found, again only when a page comes in or goes out; the
// stops' pages are not in it, asked of transit only for an address under STOP_PATH (`proche`).
let known: { cle: string; chemins: Set<string> } | undefined;
const pagesConnues = () => {
  const cle = `${feux.enabled()} ${formulaires.enLigne()} ${alertesEnLigne()}`;
  if (known?.cle !== cle) known = { cle, chemins: new Set(siteUrls(false)) };
  return known.chemins;
};

/**
 * An address no page of the site has, nor any written another way: a file (« /config.json », « /index.php »), a part
 * starting with a dot (« /.env », « /.git/config ») or WordPress's (« /wp-login.php »), asked by robots looking for a
 * flaw. Answered 404 without reading the list of the pages (`proche`): no page's address has a dot or starts with
 * « /wp- » (test/proche-404.test.ts).
 */
export const sansPage = (path: string): boolean => /\/\.|\.[a-z0-9]{1,8}\/?$|^\/wp-/i.test(path);

/**
 * The page meant by an address not found, written another way: in capitals, with accents, « _ » for « - », « st- » and
 * « ste- » for « saint- » and « sainte- », an apostrophe (« aujourd'hui »), or the section in the singular (« /randonnee »).
 * Only a page of the sitemap, never the address asked itself: no redirect to another 404, no loop. Not /mcp, the
 * connector's address, answered in place (app.ts).
 */
export function proche(path: string): string | undefined {
  if (path === "/" || /^\/mcp(\/|$)/i.test(path) || sansPage(path)) return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return undefined;
  }
  const n = decoded.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]/g, "").replace(/_/g, "-")
    .split("/").map((x) => x.replace(/(^|-)st(e?)-/g, (_, a: string, e: string) => `${a}saint${e}-`)).join("/").replace(/\/+$/, "") || "/";
  // A trip's address is never one of the sitemap (robots.txt forbids them): its 404 is the most frequent of the site (3 952
  // of 8 372 trips asked in a day, 23/12/2026, robots nearly all), answered without the list of the pages.
  if (n.startsWith(`${TRIP_PATH}/`)) return undefined;
  const pages = pagesConnues();
  const [, first, ...rest] = n.split("/");
  const page = (c: string) => pages.has(c) || (c.startsWith(`${STOP_PATH}/`) && transit.stopPages().get(c.slice(STOP_PATH.length + 1))?.indexe === true);
  return [n, `/${[`${first}s`, ...rest].join("/")}`].find((c) => c !== path && page(c));
}

/** The site's pages, each with the volcano's banner while the volcano is in alert (web/volcan-alerte.ts), in French typography (web/typo.ts). */
export async function site(request: Request, cache: Cache, background: Background, now = new Date()): Promise<Response | null> {
  // Nothing of the moment in them: answered before the volcano's state is read.
  const file = new URL(request.url).pathname;
  const style = stylesheet(file) ?? allerScript(file) ?? rejeuFile(file) ?? curseurFile(file) ?? cumulsFile(file) ?? chiffresFile(file) ?? fichesFile(file) ?? couvertureFile(file) ?? pointsFile(file) ?? ogFile(file) ?? imageFile(file);
  if (style) return style;
  // The private page of an internal trial, behind its secret link: nothing else read, and the site's 404 without it,
  // never kept nor indexed (web/uv-moufia.ts).
  if (file.startsWith(UV_PATH)) return (await uvMoufia(request)) ?? introuvable(await notFound(request));
  // A video handed to Threads for a day, read from KV: nothing else read, the site's 404 once gone (web/partage-video.ts).
  if (file.startsWith(VIDEO_PATH)) return (await partageVideo(request)) ?? introuvable(await notFound(request));
  // The bus trips, kept a minute at the edge (web/bord.ts): the copy as it was served.
  const copie = await bord.lire(request);
  if (copie) return copie;
  // A search engine's robot: the recent copies as they are (`robotIndex`).
  if (robotIndex(request)) onCopy();
  // The register of the pages' dates too, for a page whose date it gives (web/dates-pages.ts).
  // The home page's reads, with the volcano's state rather than after it (`homeReads`).
  const volcanRead = volcanNow(cache, now);
  const home = file === "/" && (request.method === "GET" || request.method === "HEAD") ? homeReads(request, cache, background, now, volcanRead) : undefined;
  home?.catch(() => undefined);
  const [volcan] = await Promise.all([volcanRead, gardee(file) && !enDirect(file) ? preparerDates(cache) : undefined]);
  const built = await withVolcan(volcan, () => withSaveData(request, () => pages(request, cache, background, now, home)));
  // An address not found, near a page's (« /Meteo/Saint-Paul », « /randonnee »): that page, the search kept.
  if ((!built.value || built.value.status === 404) && (request.method === "GET" || request.method === "HEAD")) {
    const url = new URL(request.url);
    const to = proche(url.pathname);
    if (to) return new Response(null, { status: 301, headers: { location: `${to}${url.search}`, "cache-control": STATIC } });
  }
  const typed = await typoPage(built.value);
  // A page whose data is not read yet (« … se charge ») is never handed to a robot: it is told to come back (robots.ts).
  // Not a fetcher that answers someone now (ChatGPT-User…): a 503 is no answer at all to its user, where the page
  // without its live block says at least what it has; on 14/11/2026, /meteo/cilaos and /meteo/salazie answered it 503
  // once its copy was refused for its age (#1081).
  if (typed?.status === 200 && (typed.headers.get("content-type") ?? "").startsWith("text/html") && robot(request) && !lecteurDirect(request) && enChargement(await typed.clone().text())) return revenir();
  // A page whose picture depends on Save-Data says so to the shared caches that keep it a minute.
  const r = typed && built.varie ? varySaveData(typed) : typed;
  if (r?.status === 200 && request.method === "GET" && bord.gardeDe(new URL(request.url))) background(bord.garder(request, r.clone()));
  return r;
}

const STYLE_FILE = /^\/style-\w+\.css$/;

/**
 * The pages' stylesheet (web/style.ts), kept a year at its address. Another address, asked by a page of an earlier
 * version (a copy kept offline, a version still rolling out), gets today's for a few minutes only.
 */
function stylesheet(path: string): Response | null {
  if (!STYLE_FILE.test(path)) return null;
  return new Response(CSS, {
    headers: { "content-type": "text/css; charset=utf-8", "cache-control": path === STYLE_PATH ? "public, max-age=31536000, immutable" : "public, max-age=300", "x-content-type-options": "nosniff" },
  });
}

const OG_FILE = /^\/og\/([a-z0-9-]+)\.[0-9a-f]+\.png$/;
/** Each share picture of public/og/ by its name (scripts/build-og.py): « mer » → « /og/mer.8705e349af.png ». */
const OG_PICTURES = new Map([og.png_4x5, ...rubriques.flatMap((r) => [r.png, r.png_4x5])].map((p) => [OG_FILE.exec(p)![1], p]));

/**
 * A share picture asked by an earlier fingerprint, as a post shared before a new picture keeps it (Facebook and WhatsApp
 * read its preview again): led to today's. The static files answer before the Worker, so only a missing one comes here.
 */
function ogFile(path: string): Response | null {
  const name = OG_FILE.exec(path)?.[1];
  const now = name === undefined ? undefined : OG_PICTURES.get(name);
  if (!now || now === path) return null;
  return new Response(null, { status: 301, headers: { location: now, "cache-control": "public, max-age=3600" } });
}

const IMAGE_FILE = /^\/(presse|icons)\/([a-z0-9-]+)\.[0-9a-f]{10}\.(jpg|webp|png)$/;
/**
 * Each fingerprinted picture of public/presse/ (scripts/build-presse.py) and public/icons/ (scripts/build-icons.py, the
 * install window's captures) by its name and type, built at the first ask (CAPTURES is declared further down): « presse/rundata-cilaos.jpg » → « /presse/rundata-cilaos.d5d14859e5.jpg ».
 */
let images: Map<string, string> | undefined;
const IMAGES = () => (images ??= new Map(
  [...Object.values(presse).flatMap((v) => [v.hd, v.vignette]), ...Object.values(icons), ...CAPTURES.map((c) => c.src)]
    .map((p) => [IMAGE_FILE.exec(p), p] as const)
    .filter(([m]) => m)
    .map(([m, p]) => [`${m![1]}/${m![2]}.${m![3]}`, p]),
));

/**
 * A press picture or an icon asked by an earlier fingerprint, as Googlebot still does from its image index (the press
 * page's visuals and the old flag icon, 404 on 20/11/2026): led to today's file of the same name and type, as ogFile
 * does for the share pictures. A name no longer in public/ (the flag icon, replaced by the logo) keeps the 404: another
 * picture is not the same one.
 */
function imageFile(path: string): Response | null {
  const m = IMAGE_FILE.exec(path);
  const now = m ? IMAGES().get(`${m[1]}/${m[2]}.${m[3]}`) : undefined;
  if (!now || now === path) return null;
  return new Response(null, { status: 301, headers: { location: now, "cache-control": "public, max-age=3600" } });
}

const ALLER_FILE = /^\/aller-\w+\.js$/;

/** The « Y aller » sheet's script (web/aller.ts), kept a year at its address, as the stylesheet. */
function allerScript(path: string): Response | null {
  if (!ALLER_FILE.test(path)) return null;
  return new Response(ALLER_SCRIPT, {
    headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": path === ALLER_PATH ? "public, max-age=31536000, immutable" : "public, max-age=300", "x-content-type-options": "nosniff" },
  });
}

const REJEU_FILE = /^\/meteo\/rejeu-\w+\.js$/;

/** The script of /carte's time cursor (web/carte-curseur.ts), asked on its first touch, kept a year at its address. */
function curseurFile(path: string): Response | null {
  if (!CURSEUR_FILE.test(path)) return null;
  return new Response(curseurScript(), {
    headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": path === curseurScriptPath() ? "public, max-age=31536000, immutable" : "public, max-age=300", "x-content-type-options": "nosniff" },
  });
}

/** The script of /meteo's replay bar (web/meteo-carte.ts), asked on its first touch, kept a year at its address. */
function rejeuFile(path: string): Response | null {
  if (!REJEU_FILE.test(path)) return null;
  return new Response(rejeuScript(), {
    headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": path === rejeuScriptPath() ? "public, max-age=31536000, immutable" : "public, max-age=300", "x-content-type-options": "nosniff" },
  });
}

const CHIFFRES_FILE = /^\/meteo\/chiffres-\w+\.js$/;

/** The script of « <Lieu> en chiffres » (web/en-chiffres.ts), the same for every place, kept a year at its address. */
function chiffresFile(path: string): Response | null {
  if (!CHIFFRES_FILE.test(path)) return null;
  return new Response(chiffresScript(), {
    headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": path === chiffresScriptPath() ? "public, max-age=31536000, immutable" : "public, max-age=300", "x-content-type-options": "nosniff" },
  });
}

const CUMULS_FILE = /^\/meteo\/cumuls-\w+\.js$/;

/** The script of /meteo's « Pluie tombée » (web/pluie-cumuls.ts), asked when its visitor comes near it, kept a year at its address. */
function cumulsFile(path: string): Response | null {
  if (!CUMULS_FILE.test(path)) return null;
  return new Response(cumulsScript(), {
    headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": path === cumulsScriptPath() ? "public, max-age=31536000, immutable" : "public, max-age=300", "x-content-type-options": "nosniff" },
  });
}

/**
 * Addresses typed or guessed for a page that has another name: the events page was first published as /agenda, and
 * people guess /sorties or /sortir for it; the English address of who makes a site, the legal notice now in /conditions,
 * the sources counted and listed on /chiffres.
 */
const ALIASES: Record<string, string> = {
  "/agenda": "/evenements",
  "/sorties": "/evenements",
  "/sortir": "/evenements",
  // The day of one commune is at /aujourdhui/<commune>: without one, the list of the communes (UX review of 04/11/2026).
  "/aujourdhui": "/communes",
  "/about": "/a-propos",
  "/mentions-legales": "/conditions#mentions-legales",
  "/sources": CHIFFRES,
  "/randos": "/randonnees",
  // The companies' and bodies' space (web/entreprises.ts): « /organismes », « /open-data ».
  ...Object.fromEntries(ENTREPRISES_ALIASES.map((a) => [a, ENTREPRISES])),
  // The fiche of an address (web/terrain.ts): the words people search for it.
  ...Object.fromEntries(TERRAIN_ALIASES.map((a) => [a, TERRAIN])),
};

async function pages(request: Request, cache: Cache, background: Background, now: Date, home?: Promise<HomeReads>): Promise<Response | null> {
  const url = new URL(request.url);
  const origin = url.origin;
  const path = url.pathname;
  // The site's 404 with the vigilance's banner, as every page: an address gone under a red alert still says it.
  const missing = async () => new Response(notFoundPage(origin, path, await alerte(cache, background, now)), { status: 404, headers: HTML });

  // One address per page: « /a-propos/ » goes to « /a-propos », the search kept, and an alias to its page in one step.
  // Slashes in front never make it another site's address: « //exemple.com/ » goes to « /exemple.com ». « /mcp/ » is the
  // connector's address too, answered in place (app.ts): a client may not follow a redirect. The associations' short
  // addresses go to their page in one step below, with their query.
  const bare = path.length > 1 && path.endsWith("/") && path !== "/mcp/" ? `/${path.replace(/^\/+|\/+$/g, "")}` : path;
  const to = Object.hasOwn(ALIASES, bare) ? ALIASES[bare] : bare !== path && !ASSOCIATIONS_ALIASES.includes(bare) ? `${bare}${url.search}` : undefined;
  if (to) return new Response(null, { status: 301, headers: { location: to, "cache-control": STATIC } });

  // The alerts on the phone (web/alertes.ts), on the trial Worker until the flag.
  if (alertesEnLigne() && path.startsWith("/alertes/")) {
    const r = await alertesPush.route(request, path);
    if (r) return r;
  }
  // Its page, indexed and in the sitemap once the alerts are open: a public page, nothing personal on it.
  if (alertesEnLigne() && path === ALERTES_PAGE) {
    return new Response(alertesPage(origin, await alerte(cache, background, now)), { headers: HTML });
  }
  // The feedback form at the bottom of every page (web/avis.ts).
  if (path === "/avis") return avisPost(request, now);
  // The events read by the team in organisers' press releases, for the moderation (web/propositions.ts).
  if (path === COMMUNIQUE_PATH) return communique(request, now);
  // The Région's road communiqués, read by the team in its e-mails, published at once (src/inforoute.ts).
  if (path === INFOROUTE_PATH) return inforoutePost(request, now);
  // The clubs' and associations' forms (web/propositions.ts), once their page goes out.
  if (formulaires.enLigne()) {
    // The space's page: the agendas' last copy for its proof, and the vigilance's banner.
    if (path === ASSOCIATIONS_PATH || path === `${ASSOCIATIONS_PATH}/`) {
      const [a, p, rep] = await Promise.all([alerte(cache, background, now), preuve(cache, now), annuaireAssociations(url)]);
      return new Response(associationsPage(origin, p, a, rep), { headers: HTML });
    }
    if (ASSOCIATIONS_ALIASES.includes(path.replace(/\/$/, ""))) return Response.redirect(`${origin}${ASSOCIATIONS_PATH}${new URL(request.url).search}`, 301);
    if (path === formulaires.LIEN_PATH) return formulaires.lienPost(request, now);
    if (path === formulaires.PROPOSER_PATH || path === `${formulaires.PROPOSER_PATH}/`) return formulaires.proposer(request, now, await alerte(cache, background, now));
    if (path === ICS_PATH || path === JSON_PATH) return flux(request, path, now);
    if (path.startsWith(formulaires.PROPOSITION_PATH)) return formulaires.proposition(request, now, await alerte(cache, background, now), () => rafraichirPropositions(cache, now));
    // « Relier votre plateforme » (web/connecteurs.ts), once the associations' platforms are read.
    if (connecteurs.enLigne()) {
      if (path === connecteurs.RELIER_PATH || path === `${connecteurs.RELIER_PATH}/`) return connecteurs.relier(request, now, await alerte(cache, background, now));
      if (path === connecteurs.CONFIRMER_PATH) return connecteurs.confirmerRelier(request, now, await alerte(cache, background, now));
      if (path.startsWith(connecteurs.CONNEXION_PATH)) return connecteurs.connexion(request, now, await alerte(cache, background, now), () => rafraichirConnecteurs(cache, now));
    }
    // The clubs' own space (web/club.ts), once its directory is read and « Mon agenda » publishes.
    if (espaceClub.enLigne()) {
      if (path === espaceClub.CLUB_PATH || path === `${espaceClub.CLUB_PATH}/`) return espaceClub.trouver(request, await alerte(cache, background, now));
      if (path === espaceClub.DEMANDE_PATH) return espaceClub.demande(request, cache, now, await alerte(cache, background, now));
      if (path.startsWith(espaceClub.ACCES_PATH)) return espaceClub.acces(request, now, await alerte(cache, background, now));
      if (path.startsWith(espaceClub.ESPACE_PATH)) return espaceClub.monAgenda(request, now, await alerte(cache, background, now));
    }
  }
  if (path === "/") {
    const [meteo, vigilance, lues] = await (home ?? homeReads(request, cache, background, now));
    const [actualites, volcan, air, electricite, calendrier, bus, trafic, velos, bornes, eau, sentiers, secheresse, coupures, sport, cyclones, historique, agenda, crues, emploi, marches] = await tileCopies(cache, HOME_TILES, background, meteo, now, lues.copies);
    const h = { meteo, vigilance, volcan, air, electricite, calendrier, bus, trafic, velos, bornes, eau, sentiers, secheresse, coupures, sport, cyclones, historique, agenda, actualites, crues, emploi, marches };
    // The map's drawings: from the grouped tiles when they are this page's (web/accueil-tuiles.ts), else kept for every
    // isolate in KV (web/accueil-dessins.ts); the page draws only what they miss.
    reprendreDessins(lues, h, now);
    await dessinsAccueil(cache, h, now, background);
    ecrireTuiles(cache, HOME_TILES, lues, h, now, background);
    return page(path, (live) => (live
      ? homePage(origin, h, now, alerteLue(vigilance, now))
      : homePage(origin, null, now)), meteo, background, [rebuild(cache, DOMAINS["/meteo"].key, () => buildMeteo(cache, now))]);
  }
  // The bins' days: the bundled calendars and the day; read, the vigilance's banner and in the West the TCO's notices.
  const collecte = /^\/collecte(?:\/([a-z-]+))?\/?$/.exec(path);
  if (collecte) {
    const commune = collecte[1] ? communeOf(collecte[1]) : undefined;
    if (collecte[1] && !commune) return (await missing());
    // The TCO's notices, on /collecte and its communes' pages only (a collection put off); a feed that fails said as such.
    // Read alongside the banner, not after it: one after the other, their two reads of KV added up (about 0.2 s).
    const west = !commune || (tcoCommuniques.TCO_COMMUNES as readonly string[]).includes(commune);
    const [a, avis] = await Promise.all([alerte(cache, background, now), west ? tcoCommuniques.communiques(cache).then((r) => r.value, () => null) : undefined]);
    return new Response(collectePage(origin, now, commune, a, avis), { headers: HTML });
  }
  // A past cyclone: the bundled measures, nothing read but the vigilance's banner.
  const passe = /^\/cyclones\/([a-z0-9-]+)\/?$/.exec(path);
  if (passe) {
    const c = PASSES.find((x) => x.slug === passe[1]);
    // The name without its year leads to its page, as people type it.
    const nom = c ? undefined : slugDuNom(passe[1]);
    if (nom) return new Response(null, { status: 301, headers: { location: `/cyclones/${nom}`, "cache-control": STATIC } });
    if (!c) return (await missing());
    const a = await alerte(cache, background, now);
    return new Response(passePage(origin, c, a), { headers: HTML });
  }
  if (path === "/vigilance" || path === "/vigilance/") {
    const data = await vigilanceNow(cache, background, waitFor(request) ?? VIGILANCE_WAIT_MS, now);
    return page(path, (live) => (live ? vigilancePage(origin, data, now, alerteLue(data, now)) : vigilancePage(origin, null, now)), data, background);
  }
  // The guide for those who publish, written once: nothing read but the vigilance's banner.
  if (path === "/publier" || path === "/publier/") {
    const a = await alerte(cache, background, now);
    return new Response(publierPage(origin, a), { headers: HTML });
  }
  if (path === "/publier/modele-agenda.csv") {
    return new Response(MODELE_CSV, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="modele-agenda.csv"', "cache-control": STATIC, "access-control-allow-origin": "*", "x-content-type-options": "nosniff" } });
  }
  // The schools, bundled (vie/ecoles.ts), built once: nothing read but the vigilance's banner. The collège of an address
  // is found in the browser, in the commune's file of public/carte-scolaire/, which never reaches the Worker.
  if (path === ECOLES || path === `${ECOLES}/`) return new Response(annuaireEcolesPage(origin, await alerte(cache, background, now)), { headers: { ...HTML } });
  // The plan's list, nothing read but the vigilance's banner.
  if (path === "/kit-cyclone" || path === "/kit-cyclone/") {
    const a = await alerte(cache, background, now);
    return new Response(kitPage(origin, a), { headers: HTML });
  }
  // The rules of the day, computed from the decrees in the code (tools/peche.ts): nothing read but the vigilance's banner.
  // The fiche of an address (web/terrain.ts): read at each view through the sources' cache (tools/terrain.ts), the
  // page itself never kept, at the edge nor in a browser's cache, when it holds what someone typed.
  if (path === TERRAIN) {
    const commune = COMMUNES.find((p) => p.slug === url.searchParams.get("commune"));
    const adresse = terrainAsked(url.searchParams.get("adresse") ?? "", commune);
    const [r, a] = await Promise.all([adresse ? ficheDonnees(cache, adresse, now) : undefined, alerte(cache, background, now)]);
    return new Response(terrainPage(origin, adresse, r, commune, a), { headers: { ...HTML, "cache-control": adresse ? "no-store" : HTML["cache-control"] } });
  }
  if (path === "/peche" || path === "/peche/") {
    const a = await alerte(cache, background, now);
    return new Response(pechePage(origin, a, now), { headers: HTML });
  }
  if (path === "/alerte-cyclone" || path === "/alerte-cyclone/") {
    const [data, decision] = await Promise.all([
      vigilanceNow(cache, background, waitFor(request) ?? VIGILANCE_WAIT_MS, now),
      cycloneDecisionNow(cache, background, waitFor(request) ?? VIGILANCE_WAIT_MS),
    ]);
    const rubrique = await prefecture.rubriqueNonLue(cache, now).catch(() => undefined);
    return page(path, (live) => (live ? alertePage(origin, data, now, alerteLue(data, now), decision, rubrique) : alertePage(origin, null, now)), data, background);
  }
  if (path === "/ecoles-cyclone" || path === "/ecoles-cyclone/") {
    const [data, decision] = await Promise.all([
      vigilanceNow(cache, background, waitFor(request) ?? VIGILANCE_WAIT_MS, now),
      cycloneDecisionNow(cache, background, waitFor(request) ?? VIGILANCE_WAIT_MS),
    ]);
    const rubrique = await prefecture.rubriqueNonLue(cache, now).catch(() => undefined);
    return page(path, (live) => (live ? ecolesPage(origin, data, now, alerteLue(data, now), decision, rubrique) : ecolesPage(origin, null, now)), data, background);
  }
  if (path === "/mer" || path === "/mer/") {
    // The corals' grid, read at the view (once a day for every data center, in KV), never by the scheduled event. The
    // view waits for it REEF_WAIT_MS at most: past that, the page goes without the section, and the read ends after
    // the response, for the next views.
    const reefRead = coraux.coraux(cache).catch((err) => (console.error(`source ${coraux.SOURCE.id} indisponible:`, why(err)), null));
    background(reefRead);
    // The satellite's 30 days off four beaches for « En courbes », read as the corals' grid, never waited for: the
    // copy takes what the last view kept (web/data.ts).
    background(crwSerie.serieMer(cache).catch((err) => console.error(`source ${crwSerie.SOURCE.id} : série indisponible:`, why(err))));
    const [data, a, reef] = await Promise.all([
      // The buoys as the tool reads them, never older than the copy's (seaWithBuoys).
      snapshot(cache, "web:mer", () => buildSea(cache, now), background, now, waitFor(request), readerOf(request)).then((d) => seaWithBuoys(cache, d, now)),
      alerte(cache, background, now),
      Promise.race([reefRead, reefKept(cache, now).then((kept) => kept ?? new Promise<undefined>((resolve) => setTimeout(resolve, REEF_WAIT_MS)))]),
    ]);
    return page(path, (live) => seaPage(origin, live ? data : null, now, a, reef), data, background, [rebuild(cache, "web:mer", () => buildSea(cache, now))]);
  }
  // The traffic page's copy lasts minutes; the media's headlines on the roads are those of the view.
  if (path === "/trafic" || path === "/trafic/") {
    // The Région's communiqués in force: read at most every few minutes, never kept in the page's copy.
    const [data, vue, news, routes] = await Promise.all([
      snapshot(cache, "web:trafic", () => buildTrafic(cache, now), background, now, waitFor(request), readerOf(request)),
      alerteVue(cache, background, now),
      roadNewsNow(cache, background, now),
      inforoute.enVigueur(cache, now),
    ]);
    return page(path, (live) => traficPage(origin, live && data ? { ...data, value: withRoadNews(data.value, news, now) } : null, now, vue.alerte, routes, vue.lue), data, background, [rebuild(cache, "web:trafic", () => buildTrafic(cache, now))]);
  }
  // The rivers' copy lasts minutes; the headlines on the fords are those of the view, as on /trafic.
  if (path === "/crues" || path === "/crues/") {
    const [data, a, news] = await Promise.all([
      snapshot(cache, "web:crues", () => buildCrues(cache, now), background, now, waitFor(request), readerOf(request)),
      alerte(cache, background, now),
      roadNewsRead(cache, background, now),
    ]);
    const fords = news && { annonces: fordNews(news.value, now), lue: news.fetchedAt };
    return page(path, (live) => cruesPage(origin, live ? data : null, now, a, fords), data, background, [rebuild(cache, "web:crues", () => buildCrues(cache, now))]);
  }
  // A commune's places for children on its map: the copy of /enfants, its agenda kept to the commune.
  const kids = /^\/enfants\/([a-z-]+)\/?$/.exec(path);
  if (kids) {
    const p = pageOf(kids[1]);
    if (!p?.commune) return (await missing());
    const [data, a] = await Promise.all([
      snapshot(cache, DOMAINS["/enfants"].key, () => buildEnfants(cache, now), background, now, waitFor(request), readerOf(request)),
      alerte(cache, background, now),
    ]);
    return page(path, (live) => enfantsCommunePage(origin, p, live ? data : null, now, a), data, background, [rebuild(cache, DOMAINS["/enfants"].key, () => buildEnfants(cache, now))]);
  }
  // A commune's water: the copy of /coupures-eau, and the last ones of /secheresse and /eau as they are.
  const water = /^\/coupures-eau\/([a-z-]+)\/?$/.exec(path);
  if (water) {
    const p = pageOf(water[1]);
    if (!p?.commune) return (await missing());
    const [coupures, a] = await Promise.all([
      snapshot(cache, "web:coupures", () => buildCoupures(cache, now), background, now, waitFor(request), readerOf(request)),
      alerte(cache, background, now),
    ]);
    const [secheresse, eau] = await tileCopies(cache, ["web:secheresse", "web:eau"], background, coupures, now);
    return page(path, (live) => coupuresCommunePage(origin, p, live ? { coupures, secheresse, eau } : { coupures: null, secheresse: null, eau: null }, now, a), coupures, background, [rebuild(cache, "web:coupures", () => buildCoupures(cache, now))]);
  }
  // The fires seen by satellite, with the last copy of /sentiers and the vigilance; never a build of the trails' page.
  if (path === FEUX_PATH || path === `${FEUX_PATH}/`) {
    const [fires, vigilance, [tuile]] = await Promise.all([
      feux.feuxNow(cache, now),
      vigilanceNow(cache, background, waitFor(request) ?? BANNER_WAIT_MS, now),
      tileCopies(cache, ["web:sentiers"], background, undefined, now),
    ]);
    // A search engine's robot, or the pass that dates the pages, in a data center with no copy of /sentiers: built for it
    // (some 12 subrequests) rather than « se charge », which kept the page undated and answered them 503.
    const sentiers = tuile ?? (isOnCopy() ? await snapshot(cache, "web:sentiers", () => buildSentiers(cache, now), background, now, waitFor(request), readerOf(request)) : null);
    const a = alerteLue(vigilance, now);
    // Without what the satellites saw, the page is not kept: the next view should have it.
    return new Response(feuxPage(origin, { fires, sentiers, vigilance }, now, a), { headers: htmlFor(fires ?? (feux.enabled() ? null : true)) });
  }
  if (path === "/volcan" || path === "/volcan/") {
    const [data, a] = await Promise.all([
      snapshot(cache, "web:volcan", () => buildVolcan(cache, now), background, now, waitFor(request), readerOf(request)),
      alerte(cache, background, now),
    ]);
    // During an alert, what the media say of it: their copy as it is, never built for this page.
    const news = data && inAlert(data.value) ? await cache.peek<ActualitesAnswer>("web:actualites").catch(() => undefined) : undefined;
    return page(path, (live) => (live ? volcanPage(origin, data, now, a, news?.value) : volcanPage(origin, null, now, a)), data, background, [rebuild(cache, "web:volcan", () => buildVolcan(cache, now))]);
  }
  // An event's own page (web/fiche-evenement.ts): the copy of /evenements, and the weather copy of its commune as it is.
  const fiche = ficheOf(path);
  if (fiche) {
    const d = DOMAINS["/evenements"];
    const [data, a] = await Promise.all([
      snapshot(cache, d.key, () => d.build(cache, now), background, now, waitFor(request), d.waits ? alsoWaits(d.waits, readerOf(request)) : readerOf(request)),
      alerte(cache, background, now),
    ]);
    const rows = (data?.value as AgendaAnswer | undefined)?.evenements;
    // The register is read only for an event the copy does not list (over, or an address never known).
    const kept = rows?.some((x) => x.fiche === fiche) ? undefined : await cache.kept<Entree[]>(FICHES).catch(() => undefined);
    const copie = data?.value as AgendaAnswer | undefined;
    const nonLus = [...(copie?.non_lus ?? []), ...(copie?.indisponible ?? []), ...(copie?.illisibles ?? [])];
    const issue = ficheIssue(path, fiche, data ? (rows ?? []) : undefined, kept?.value, localDay(now), (nom) => COMMUNES.some((p) => p.nom === nom), nonLus);
    if ("vers" in issue) return Response.redirect(`${origin}${issue.vers}`, 301);
    // Over, its page once indexed: its commune's day, with its next outings (23/11/2026: a page that only said « a eu
    // lieu » lost the visitors a search engine still sent to it).
    if ("commune" in issue) return Response.redirect(`${origin}/aujourdhui/${COMMUNES.find((p) => p.nom === issue.commune)!.slug}`, 301);
    if ("page" in issue) {
      const r = issue.page;
      const c = r.commune ? COMMUNES.find((p) => p.nom === r.commune) : undefined;
      const meteo = c ? await cache.peek<PlaceData>(`web:lieu:${c.slug}`, now.getTime() - FRESH_SECONDS * 1000).catch(() => undefined) : undefined;
      return page(path, () => fichePage(origin, r, data!, meteo?.value, a), data, background, [rebuild(cache, d.key, () => d.build(cache, now))]);
    }
    if ("passee" in issue) return new Response(fichePassee(origin, issue.passee, a), { headers: { ...HTML } });
    if ("gardee" in issue) return new Response(ficheGardee(origin, issue.gardee, a), { headers: { ...HTML } });
    if (issue.statut === 503) return new Response(ficheAttente(origin, path, a), { status: 503, headers: { ...HTML, "cache-control": "no-store", "retry-after": "30" } });
    if (issue.statut === 404) return (await missing());
    return new Response(ficheTerminee(origin, path, a), { status: 410, headers: { ...HTML } });
  }
  const domain = DOMAINS[path.replace(/(.)\/$/, "$1")];
  if (domain) {
    const [data, a, avec] = await Promise.all([
      snapshot(cache, domain.key, () => domain.build(cache, now), background, now, waitFor(request), domain.waits ? alsoWaits(domain.waits, readerOf(request)) : readerOf(request)),
      alerte(cache, background, now),
      domain.avec ? cache.peek<unknown>(domain.avec).catch(() => undefined) : undefined,
    ]);
    const t = Date.now();
    const res = page(path, (live) => domain.page(origin, live ? data : null, now, a, live ? avec?.value : undefined), data, background, [rebuild(cache, domain.key, () => domain.build(cache, now))]);
    // The agendas' cold views, step by step (web/mesure.ts).
    const said = ligne(domain.key, mesure(), Date.now() - t);
    if (said) console.log(said);
    return res;
  }
  const sector = /^\/randonnees\/([a-z-]+)\/?$/.exec(path);
  const s = sector ? secteurOf(sector[1]) : undefined;
  if (s) {
    // The hikers' page's copy, and the weather page's as it is: a sector's page builds nothing of its own.
    const [data, a, meteo] = await Promise.all([
      snapshot(cache, DOMAINS["/randonnees"].key, () => buildRandonnees(cache, now), background, now, waitFor(request), readerOf(request)),
      alerte(cache, background, now),
      s.meteo ? cache.peek<PlaceData>(`web:lieu:${s.meteo}`, now.getTime() - FRESH_SECONDS * 1000).catch(() => undefined) : undefined,
    ]);
    return page(path, (live) => secteurPage(origin, s, live ? data : null, live ? meteo ?? null : null, now, a), data, background, [rebuild(cache, DOMAINS["/randonnees"].key, () => buildRandonnees(cache, now))]);
  }
  const trace = /^\/(sentiers|randonnees)\/([a-z0-9-]+)(\.gpx)?\/?$/.exec(path);
  if (trace) {
    const [, dir, slug, file] = trace;
    const t = dir === "sentiers" ? traces.sentier(slug) : undefined;
    const r = dir === "randonnees" ? traces.randonnee(slug) : undefined;
    if (!t && !r) return (await missing());
    if (file) {
      try {
        const body = t ? await trailGpx(cache, origin, t, now) : await routeGpx(cache, origin, r!, now);
        return new Response(body, { headers: { ...GPX, "content-disposition": `attachment; filename="${slug}.gpx"` } });
      } catch {
        return new Response("Trace indisponible pour le moment : la carte de l'ONF ne répond pas. Réessayer dans quelques minutes.", { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "retry-after": "300" } });
      }
    }
    const [data, a] = await Promise.all([
      snapshot(cache, `web:${dir}:${slug}`, () => (t ? buildTrail(cache, t, now) : buildRoute(cache, r!, now)), background, now, waitFor(request), readerOf(request)),
      alerte(cache, background, now),
    ]);
    // A summit's trail links to the morning's cloud sea there, only while the page it leads to tells it: its last copy,
    // as it is, never built for this page.
    const summit = summitOf((data?.value.lignes ?? []).flatMap((l) => l.points));
    const told = summit && cloudSeaTold(summit, await cache.peek<PlaceData & RandonneesAnswer>(summit.copy, now.getTime() - FRESH_SECONDS * 1000).catch(() => undefined));
    return page(path, (live) => tracePage(origin, t ? "sentier" : "randonnee", slug, t?.nom ?? r!.nom, live ? data : null, now, a, told ? summit : undefined), data, background, [rebuild(cache, `web:${dir}:${slug}`, () => (t ? buildTrail(cache, t, now) : buildRoute(cache, r!, now)))]);
  }
  if (path === "/presse" || path === "/presse/") {
    // Its live counts are read from copies already here: a few minutes in browsers is enough.
    return new Response(pressePage(origin, await pressFigures(cache), await alerte(cache, background, now)), { headers: { ...HTML } });
  }
  if (path === "/carburants" || path === "/carburants/") {
    const [data, a] = await Promise.all([carburants.prix(cache, now).catch(() => null), alerte(cache, background, now)]);
    return page(path, (live) => carburantsPage(origin, live ? data : null, now, a), data, background);
  }
  if (path === "/nouveautes" || path === "/nouveautes/") {
    return new Response(nouveautesPage(origin, await alerte(cache, background, now)), { headers: { ...HTML } });
  }
  // With the vigilance's banner, and so as short-lived as the others: a calm lagoon must not stay above an alert.
  if (path === BAIGNADE || path === `${BAIGNADE}/`) {
    const a = await alerte(cache, background, now);
    return new Response(bathingPage(origin, now, a), { headers: HTML });
  }
  // Who makes the site, and the connector's page for a browser (app.ts sends only those here): nothing read but the vigilance's banner.
  if (path === "/a-propos" || path === "/a-propos/") {
    return new Response(aProposPage(origin, await alerte(cache, background, now)), { headers: { ...HTML } });
  }
  // The map of layers (web/carte.ts): built once, nothing read but the vigilance's banner; its layers are asked by its script.
  if (path === CARTE || path === `${CARTE}/`) return new Response(cartePage(origin, await alerte(cache, background, now)), { headers: { ...HTML } });
  // The antennas, bundled (vie/antennes.ts), and the copy of the mobile sites out of service (one read, kept an hour in
  // the data center's cache), with the vigilance's banner.
  if (path === ANTENNES || path === `${ANTENNES}/`) {
    const [hs, a] = await Promise.all([sitesHs.sites(cache), alerte(cache, background, now)]);
    return new Response(antennesPage(origin, hs, now, a), { headers: { ...HTML } });
  }
  // The datasets of transport.data.gouv.fr the site reads (the MMTIS access point's request of 13/11/2026): the same.
  if (path === JEUX_TRANSPORT) {
    return new Response(transportDonneesPage(origin, await alerte(cache, background, now)), { headers: { ...HTML } });
  }
  // The one page in English: nothing read but the vigilance's banner, as /valeurs.
  if (path === EN || path === `${EN}/`) {
    return new Response(enPage(origin, await alerte(cache, background, now)), { headers: { ...HTML } });
  }
  // What rundata.re stands for: nothing read but the vigilance's banner, as /a-propos.
  if (path === VALEURS || path === `${VALEURS}/`) {
    return new Response(valeursPage(origin, await alerte(cache, background, now)), { headers: { ...HTML } });
  }
  // The Android app's trial version: never indexed (noindex in the page and in its header), out of the sitemap, linked
  // from nowhere on the site. Its file is the GitHub pre-release's asset; the short address follows the version.
  if (path === APPLI) {
    return new Response(appliPage(origin, await alerte(cache, background, now)), { headers: { ...HTML, "x-robots-tag": "noindex" } });
  }
  if (path === APK_PATH) return new Response(null, { status: 302, headers: { location: APK_URL, "cache-control": "public, max-age=300", "x-robots-tag": "noindex" } });
  // How to put the site on the home screen, browser by browser: the same.
  if (path === APPLICATION || path === `${APPLICATION}/`) {
    return new Response(applicationPage(origin, await alerte(cache, background, now)), { headers: { ...HTML } });
  }
  // The guide to publishing one's information openly: the same.
  if (path === GUIDE || path === `${GUIDE}/`) {
    return new Response(ouvrirDonneesPage(origin, await alerte(cache, background, now)), { headers: { ...HTML } });
  }
  // The companies' and bodies' space: the same, in noindex and out of the sitemap until it is announced (DISCRETE).
  if (path === ENTREPRISES || path === `${ENTREPRISES}/`) {
    return new Response(entreprisesPage(origin, await alerte(cache, background, now)), { headers: { ...HTML } });
  }
  // rundata.re en chiffres: what the code counts, and the last copy of what the sources do (chiffres.ts); never a source.
  if (path === CHIFFRES || path === `${CHIFFRES}/`) {
    const [copie, a] = await Promise.all([cache.peek<Copie>(CHIFFRES_KEY).catch(() => undefined), alerte(cache, background, now)]);
    const sources = toutesLesSources();
    return new Response(chiffresPage(origin, chiffres(sources, copie, now, toolCount(cache)), inventaire(sources), a), { headers: { ...HTML } });
  }
  // The sites that do not answer: their rows read at most every 15 minutes (sans-reponse.ts), whatever the visits.
  if (path === SANS_REPONSE || path === `${SANS_REPONSE}/`) {
    const [e, a] = await Promise.all([sansReponse(cache, now).catch(() => undefined), alerte(cache, background, now)]);
    const lecture = !e ? { illisible: true as const } : e.pasRelue ? { relue: e.lu } : undefined;
    // Not kept by the browsers for 15 minutes when the list was not read: the next visit asks again. Kept as long as the
    // copy is good (a minute during the recheck's half hour, sans-reponse.ts `fraicheur`): a page seen at 06:01 is not
    // shown again until 06:16 (23/11/2026).
    return new Response(sansReponsePage(origin, e?.lignes ?? [], e?.passage, a, lecture, now), { headers: { ...HTML, "cache-control": lecture ? "no-store" : `public, max-age=${Math.min(BANNER_MAX_AGE, sansReponseFraicheur(now))}` } });
  }
  if (path === "/mcp" || path === "/mcp/") {
    return new Response(connecteurPage(origin, await alerte(cache, background, now)), { headers: { ...HTML, vary: "accept" } });
  }
  if (path === "/llms.txt") {
    return new Response(llmsTxt(origin), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" } });
  }
  if (path === "/confidentialite" || path === "/conditions") {
    return new Response(legalPage(origin, path.slice(1) as "confidentialite" | "conditions", await alerte(cache, background, now)), { headers: { ...HTML } });
  }
  // The radar's rain for /meteo's map, asked by its script: data, not a page.
  if (path === PLUIE_RADAR) return rainGrid(cache);
  if (path === ELECTRICITE_HISTORIQUE) return historiqueResponse(cache);
  // The replay bar's files, one a length, asked by the same script when its visitor plays (rejeu.ts).
  const duree = DUREES.find((d) => REJEU[d] === path);
  if (duree) return rejeu(duree, cache, background, now);
  // Their finer files, and a day's, asked for more images (rejeu.ts).
  const fin = (Object.keys(FINS) as Fin[]).find((f) => FINS[f] === path);
  if (fin) return rejeuFin(fin, cache, background, now);
  // The 24 hours with the lame d'eau in mm, asked by /meteo's « Pluie tombée » (pluie-cumuls.ts).
  if (path === CUMULS_PATH) return rejeuCumuls(cache, background, now);
  const jour = JOUR_FILE.exec(path);
  if (jour) return (await rejeuJour(jour[1], cache, background, now)) ?? (await missing());
  // The figures of /carte's « En direct » band, from its layers' copies (couches.ts).
  if (path === RESUME_PATH) return resumeResponse(cache, now);
  // A layer of /carte, asked by its script when its box is ticked (couches.ts): data, not a page.
  if (path.startsWith(COUCHE_PATH)) return (await coucheResponse(path, cache, now)) ?? (await missing());
  // A station's page (web/station.ts): its copy built like a commune's, kept by station.
  if (path.startsWith(`${STATION_PATH}/`)) {
    const id = path.slice(STATION_PATH.length + 1).replace(/\/$/, "");
    if (!stationOf(id)) return (await missing());
    const [data, a] = await Promise.all([
      snapshot(cache, `web:station:${id}`, () => buildStation(cache, id, now), background, now, ...stationWaits(request), undefined, oldCopy(request), withoutCopy(request)),
      alerte(cache, background, now),
    ]);
    return page(path, (live) => stationPage(origin, live ? data : null, id, now, a), data, background, [rebuild(cache, `web:station:${id}`, () => buildStation(cache, id, now))]);
  }
  if (path.startsWith("/meteo/")) {
    const slug = path.slice("/meteo/".length).replace(/\/$/, "");
    const p = pageOf(slug);
    if (!p) return (await missing());
    // A place whose page would say what another's says (places.ts `PRINCIPAL`): sent there for good, nothing built. On
    // 20/11/2026 at 11:41, /meteo/l-hermitage, then a page out of the index, still gave OAI-SearchBot a 503 while its copy was built.
    if (PRINCIPAL[p.slug]) return new Response(null, { status: 301, headers: { location: `${meteoPath(p.slug)}${new URL(request.url).search}`, "cache-control": STATIC } });
    const [data, a] = await Promise.all([
      snapshot(cache, `web:lieu:${p.slug}`, () => buildPlace(cache, p, now), background, now, ...placeWaits(request, now)),
      alerte(cache, background, now),
    ]);
    // The state of the hikes around: the hikers' page's last copy, as it is, never built for this page.
    const hikes = hikesNear(p.place.lon, p.place.lat).length ? await cache.peek<RandonneesAnswer>(RANDONNEES_TUILES, now.getTime() - FRESH_SECONDS * 1000).catch(() => undefined) : undefined;
    return page(path, (live) => (live ? placePage(origin, p, data, now, a, hikes ?? null) : placePage(origin, p, null, now, a)), data, background, [rebuild(cache, `web:lieu:${p.slug}`, () => buildPlace(cache, p, now))]);
  }
  if (path === "/communes" || path === "/communes/") {
    return new Response(communesPage(origin, await alerte(cache, background, now)), { headers: HTML });
  }
  if (path.startsWith("/aujourdhui/")) {
    const p = pageOf(path.slice("/aujourdhui/".length).replace(/\/$/, ""));
    if (!p?.commune) return (await missing());
    // The weather is built when it has no copy, as on the commune's page; the rest only read (tools/resume.ts).
    const vigilance = vigilanceNow(cache, background, waitFor(request) ?? BANNER_WAIT_MS, now);
    const place = await snapshot(cache, `web:lieu:${p.slug}`, () => buildPlace(cache, p, now), background, now, ...placeWaits(request, now));
    // The weather's copy as the snapshot gave it: not read again (the read could be one subrequest too many).
    const { copies, leftOut } = await readCopies(cache, p, p, now, background, vigilance, { meteo: place });
    return page(path, (live) => (live
      ? aujourdhuiPage(origin, p, resume(p, copies, now, leftOut), copies.meteo ?? place, alerteLue(copies.vigilance, now), copies.commune?.value.mairie, now)
      : aujourdhuiPage(origin, p, resume(p, {}, now, leftOut), null, undefined, undefined, now)), place, background, [rebuild(cache, `web:lieu:${p.slug}`, () => buildPlace(cache, p, now))]);
  }
  // A commune's alerts as RSS: the copies of the pages, never a build of its own (web/rss.ts).
  const feed = /^\/communes\/([a-z-]+)\.rss$/.exec(path);
  if (feed) {
    const p = pageOf(feed[1]);
    if (!p?.commune) return new Response("Flux inconnu : voir https://rundata.re/communes", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
    const [vigilance, [coupures, randonnees, volcan]] = await Promise.all([
      vigilanceNow(cache, background, BANNER_WAIT_MS, now),
      tileCopies(cache, RSS_TILES, background, undefined, now),
    ]);
    // Without one of its copies, the feed says less than it should: kept a minute only.
    const whole = vigilance && coupures && randonnees && volcan;
    return new Response(communeRss(origin, p, { vigilance, coupures, randonnees, volcan }, now), { headers: whole ? RSS : { ...RSS, "cache-control": "public, max-age=60" } });
  }
  // A commune's elections, on their own page: from the package, nothing fetched.
  const elec = /^\/communes\/([^/]+)\/elections\/?$/.exec(path);
  if (elec) {
    const p = pageOf(elec[1]!);
    const html = p?.commune ? electionsPage(origin, p, await alerte(cache, background, now)) : undefined;
    return html
      ? new Response(html, { headers: { ...HTML } })
      : (await missing());
  }
  if (path.startsWith("/communes/")) {
    const p = pageOf(path.slice("/communes/".length).replace(/\/$/, ""));
    if (!p?.commune) return (await missing());
    const [waitMs, reader, old, without] = indexWaits(request, now);
    const [place, commune, vigilance] = await Promise.all([
      snapshot(cache, `web:lieu:${p.slug}`, () => buildPlace(cache, p, now), background, now, waitMs, reader, withoutForecast, old, without),
      snapshot(cache, `web:commune:${p.slug}`, () => buildCommune(cache, p, now), background, now, waitMs, reader, undefined, old, without),
      vigilanceNow(cache, background, waitFor(request) ?? BANNER_WAIT_MS, now),
    ]);
    // The West's communes have their déchèteries' tile too (the TCO publishes them).
    const tiles = LIVE_COMMUNES.includes(p.nom) ? [...COMMUNE_TILES, "web:dechets"] : COMMUNE_TILES;
    const [[air, mer, volcan, electricite, calendrier, coupures, secheresse, eau, randonnees, agenda, marches, dechets], hs] = await Promise.all([tileCopies(cache, tiles, background, place, now), sitesHs.sites(cache)]);
    return page(path, (live) => (live
      ? communePage(origin, p, { place, commune, vigilance, air, mer, volcan, electricite, calendrier, coupures, secheresse, eau, randonnees, agenda, dechets, hs, marches }, now, alerteLue(vigilance, now))
      : communePage(origin, p, { place: null, commune: null, vigilance: null, air: null, mer: null, volcan: null, electricite: null, calendrier: null, coupures: null, secheresse: null, eau: null, randonnees: null, agenda: null, dechets: null }, now)),
    place, background, [rebuild(cache, `web:lieu:${p.slug}`, () => buildPlace(cache, p, now)), rebuild(cache, `web:commune:${p.slug}`, () => buildCommune(cache, p, now))]);
  }
  // The search for a journey: the form alone, or the journeys read from the timetables at each search (web/itineraire.ts).
  if (path === ITINERAIRE_PATH || path === `${ITINERAIRE_PATH}/`) {
    const asked = askedOf(url.searchParams);
    if (!asked) return new Response(itinerairePage(origin, undefined, await alerte(cache, background, now), now), { headers: { ...HTML } });
    if (!transit.enabled()) return new Response(itinerairePage(origin, { asked, quand: "", indisponible: true, de: endOf(asked.de), a: endOf(asked.a) }, await alerte(cache, background, now), now), { status: 503, headers: { ...HTML, "cache-control": "no-store", "retry-after": "60" } });
    const started = Date.now();
    const r = await answer(asked, now);
    if (r.search) console.log(`trajet en bus : ${r.search.lectures.requetes} lectures D1, ${r.search.lectures.lignes} lignes, ${r.search.trajets.length} trajets, ${Date.now() - started} ms${r.search.trop_large ? ", trop large" : ""}`);
    return new Response(itinerairePage(origin, r, await alerte(cache, background, now), now), { status: r.indisponible ? 503 : 200, headers: { ...HTML, "cache-control": r.indisponible ? "no-store" : HTML["cache-control"] } });
  }
  // A bus line's page: read from the timetables at each view, never kept, as a stop's (web/ligne-page.ts).
  if (path.startsWith(`${LINE_PATH}/`)) {
    const p = linePages().get(path.slice(LINE_PATH.length + 1).replace(/\/$/, ""));
    if (!p) return new Response(notFoundPage(origin, path), { status: 404, headers: HTML });
    let day: Awaited<ReturnType<typeof lineDay>>;
    try {
      if (!transit.enabled()) throw new Error("horaires indisponibles ici");
      day = await lineDay(p.routes, now);
    } catch (err) {
      console.error(`page ${path} : horaires indisponibles`, why(err));
      return new Response(tripGonePage(origin, path, undefined, await alerte(cache, background, now), true), { status: 503, headers: { ...HTML, "cache-control": "no-store", "retry-after": "60" } });
    }
    return new Response(linePage(origin, p, day, now, await alerte(cache, background, now)), { headers: { ...HTML, "cache-control": "public, max-age=300", ...(LINE_NOINDEX ? { "x-robots-tag": "noindex" } : {}) } });
  }
  // A stop's page, and the search for one: read from the timetables at each view, never kept (web/arret.ts).
  // The stops' list of « Arrêts autour de moi » (web/arrets-autour.ts): loaded on the click, the same for everyone.
  if (path === ARRETS_LISTE) return arretsListeResponse();
  if (path === STOP_PATH || path === `${STOP_PATH}/`) {
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
    if (!q) return new Response(null, { status: 302, headers: { location: "/bus", "cache-control": "no-store" } });
    // The stops are bundled: the search reads nothing.
    const found = searchStops(q);
    // One stop: its page at once.
    if (found.length === 1) return new Response(null, { status: 302, headers: { location: `${STOP_PATH}/${found[0].slug}`, "cache-control": "public, max-age=300" } });
    return new Response(searchPage(origin, q, found, await alerte(cache, background, now)), { headers: { ...HTML } });
  }
  if (path.startsWith(`${STOP_PATH}/`)) {
    const slug = path.slice(STOP_PATH.length + 1).replace(/\/$/, "");
    const p = transit.stopPages().get(slug);
    // A stop its network renamed: its page of today.
    if (!p && Object.hasOwn(ARRETS_RENOMMES, slug)) return new Response(null, { status: 301, headers: { location: `${STOP_PATH}/${ARRETS_RENOMMES[slug]}${url.search}`, "cache-control": STATIC } });
    if (!p) return (await missing());
    let d: Awaited<ReturnType<typeof stopPageDepartures>>;
    try {
      if (!transit.enabled()) throw new Error("horaires indisponibles ici");
      // A robot gets the real-time feed already read, refreshed after the answer; the daily check of the sources waits for it (gtfsrt.ts `realtimeKept`).
      d = await stopPageDepartures(p.groups, now, cache, keptFeed(request) ? background : undefined);
    } catch (err) {
      console.error(`page ${path} : horaires indisponibles`, why(err));
      return new Response(tripGonePage(origin, path, undefined, await alerte(cache, background, now), true), { status: 503, headers: { ...HTML, "cache-control": "no-store", "retry-after": "60" } });
    }
    return new Response(stopPage(origin, p, d, now, await alerte(cache, background, now)), { headers: HTML });
  }
  // A bus's trip, from a departure: read from the timetables, its page kept a minute at the edge (web/trajet.ts, web/bord.ts).
  const trajet = path.startsWith(`${TRIP_PATH}/`) ? /^\/bus\/trajet\/([a-z]+)\/(\d+)\/([^/]+)\/?$/.exec(path) : null;
  if (trajet || path.startsWith(`${TRIP_PATH}/`)) {
    const net = trajet && transit.NETWORKS[trajet[1]] ? trajet[1] : undefined;
    const jour = /^\d{8}$/.test(url.searchParams.get("jour") ?? "") ? Number(url.searchParams.get("jour")) : undefined;
    const arret = /^\d+$/.test(url.searchParams.get("arret") ?? "") && net ? transit.NETWORKS[net].first_stop + Number(url.searchParams.get("arret")) : undefined;
    // The address without the stop clicked on: one canonical page per trip and day.
    const canonical = `${path}${jour !== undefined ? `?jour=${jour}` : ""}`;
    const id = (() => {
      try {
        return trajet ? decodeURIComponent(trajet[3]) : undefined;
      } catch {
        return undefined;
      }
    })();
    let trip: Awaited<ReturnType<typeof tripRun>>;
    try {
      trip = net && id && transit.enabled() ? await tripRun(net, Number(trajet![2]), id, jour, now, cache, arret) : undefined;
    } catch (err) {
      console.error(`page ${path} : horaires indisponibles`, why(err));
      return new Response(tripGonePage(origin, canonical, net, await alerte(cache, background, now), true), { status: 503, headers: { ...HTML, "cache-control": "no-store", "retry-after": "60" } });
    }
    const a = await alerte(cache, background, now);
    // An old link names its stop by its number then: its page, if that number is still a stop of the trip's network.
    const named = arret !== undefined ? transit.pageOfStop(arret) : undefined;
    if (!trip) return new Response(tripGonePage(origin, canonical, net, a, false, named?.groups.some((g) => g.reseau === net && g.ids.includes(arret!)) ? named : undefined), { status: 404, headers: HTML });
    return new Response(tripPage(origin, canonical, trip, arret, now, a), { headers: HTML });
  }
  if (path === `/${INDEXNOW_KEY}.txt`) {
    return new Response(INDEXNOW_KEY, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": STATIC } });
  }
  const defiOpenai = path === OPENAI_CHALLENGE ? secret("defiOpenai") : undefined;
  if (defiOpenai) {
    return new Response(defiOpenai, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
  if (path === "/.well-known/mcp-registry-auth") {
    return new Response(MCP_REGISTRY_AUTH, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": STATIC } });
  }
  // Whom to tell of a security flaw (web/securite.ts); the older address at the root leads to it (RFC 9116, §3).
  if (path === SECURITY_TXT) {
    return new Response(SECURITY_TEXT, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
  }
  if (path === "/security.txt") {
    return new Response(null, { status: 301, headers: { location: SECURITY_TXT, "cache-control": "public, max-age=3600" } });
  }
  // Météo-France's official map of the vigilance: its picture, its bulletin, the page of the browser (web/vigilance-carte.ts).
  if (path.startsWith("/vigilance/")) {
    const r = await carteRoute(path, url);
    if (r) return r;
  }
  // The RSMC's forecast track map, by its fingerprint (web/cmrs-carte.ts).
  if (path.startsWith("/cyclones/carte/")) {
    const r = await cmrsRoute(path);
    if (r) return r;
  }
  if (path === "/robots.txt") {
    return new Response(ROBOTS(origin), {
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=86400" },
    });
  }
  if (path === "/sitemap.xml") {
    // An hour: the dates come in page by page all day long.
    return new Response(sitemap(origin, await lireDates(cache)), { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
  }
  if (path === SW_PATH) {
    // Checked again at each visit: a new version reaches the phones at once (web/pwa.ts). The light relief, the one
    // a phone's maps take (RELIEF_SCRIPT): the full one, for a wider or zoomed map and the home page's, kept by the
    // browser's cache, and the light one in its place when the network fails.
    return new Response((swText ??= serviceWorker([STYLE_PATH, FONT_PATH, RELIEF_LEGER, ALLER_PATH, "/favicon.svg", icons["192"]], icons["192"], { [RELIEF_PATH]: RELIEF_LEGER })), {
      headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache", "x-content-type-options": "nosniff" },
    });
  }
  if (path === OFFLINE_PATH) {
    return new Response(offlinePage(origin), { headers: { ...HTML, "cache-control": "public, max-age=3600" } });
  }
  if (path === "/manifest.webmanifest") {
    return new Response(JSON.stringify(manifest()), { headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=86400" } });
  }
  if (path === ovpfBulletin.CAMERA_PATH) {
    // The OVPF's camera, shown on /volcan with the observatory's agreement of 09/12/2026.
    return ovpfBulletin.cameraImage(cache).catch((err: unknown) => {
      console.error("volcan : image de la caméra de l'OVPF non lue", why(err));
      // No picture kept, in this data center or in KV, and the observatory silent: a picture that says so, never a broken one.
      return new Response(ovpfBulletin.CAMERA_ABSENTE_SVG, { status: 503, headers: { "content-type": "image/svg+xml", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    });
  }
  if (path === "/favicon.svg") {
    // The small symbol: a tab shows it at 16 px.
    return new Response(LOGO_PETIT_SVG, { headers: { "content-type": "image/svg+xml", "cache-control": STATIC } });
  }
  if (path === "/favicon.ico") {
    // A PNG, 48 px: the favicon services (Google's, which claude.ai asks for a connector's icon) read it better than SVG.
    return new Response((icoBytes ??= bytes(icons.ico)), { headers: { "content-type": "image/png", "cache-control": STATIC } });
  }
  if (path === "/apple-touch-icon.png" || path === "/apple-touch-icon-precomposed.png") {
    // Asked at the root by tools that do not read the page's <link rel="apple-touch-icon">: the tile at 180. Not for
    // ever (302, a day): the tile's name changes with its content.
    return new Response(null, { status: 302, headers: { location: icons["180"], "cache-control": "public, max-age=86400" } });
  }
  return null;
}

/**
 * The phone captures that the install window shows (a 360×640 screen at ×3, so 1080×1920, WebP at quality 70), in
 * public/icons/ named after their content: taken on a calm page, no alert in big and nothing relative, and taken
 * again when the page changes much, not at each version. Each label is also the picture's text for a screen reader.
 */
export const CAPTURES = [
  { src: "/icons/capture-accueil.42b10697b2.webp", label: "La Réunion en direct, avec la carte des températures mesurées" },
  { src: "/icons/capture-meteo.a30f6162cd.webp", label: "La météo mesurée aux stations de l'île" },
];

/**
 * What a phone needs to keep the site on its home screen, like an app: its name, its icons (scripts/build-icons.py)
 * and where it opens, `?ref=pwa` so that the visits from the icon are counted apart (src/metrics.ts); a long press
 * on the icon opens the pages most used away from network.
 */
export function manifest() {
  return {
    name: "rundata.re · La Réunion 974 en direct",
    short_name: "rundata.re",
    description: "Météo mesurée, vigilance, volcan, routes, sentiers : La Réunion en direct, gratuit et sans compte.",
    lang: "fr",
    start_url: "/?ref=pwa",
    // The app's identity. Without it a browser takes start_url, query included: the same value keeps the apps
    // installed before as the same app, never a second one. Never changed after, even if start_url does.
    id: "/?ref=pwa",
    scope: "/",
    display: "standalone",
    background_color: "#0b1f36",
    theme_color: "#0b1f36",
    icons: [
      { src: icons["192"], sizes: "192x192", type: "image/png", purpose: "any" },
      { src: icons["512"], sizes: "512x512", type: "image/png", purpose: "any" },
      // Full square, the symbol inside the safe zone: the phone cuts its own corners or circle.
      { src: icons["512-maskable"], sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: icons["symbole-svg"], sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      { name: "Météo", url: "/meteo?ref=pwa" },
      { name: "Vigilance", url: "/vigilance?ref=pwa" },
      { name: "Randonnées", url: "/randonnees?ref=pwa" },
    ].map((s) => ({ ...s, icons: [{ src: icons["192"], sizes: "192x192", type: "image/png" }] })),
    screenshots: CAPTURES.map((c) => ({ ...c, sizes: "1080x1920", type: "image/webp", form_factor: "narrow" })),
  };
}

/** The site's 404 for an address that carries a secret: never kept, nor indexed. */
async function introuvable(r: Response): Promise<Response> {
  const headers = new Headers(r.headers);
  headers.set("cache-control", UV_HEADERS["cache-control"]);
  headers.set("x-robots-tag", UV_HEADERS["x-robots-tag"]);
  headers.set("referrer-policy", UV_HEADERS["referrer-policy"]);
  return new Response(r.body, { status: 404, headers });
}

/** Any other address a browser asks for: a page that leads back to the communes. */
export async function notFound(request: Request): Promise<Response> {
  const html = typo(notFoundPage(new URL(request.url).origin, new URL(request.url).pathname));
  return new Response(html, { status: 404, headers: { ...HTML, ...(await enTetes(html)) } });
}
