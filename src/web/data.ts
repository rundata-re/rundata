/**
 * What the web pages show, taken from the same code as the MCP tools and kept as one shared cache entry per page.
 *
 * A page is served from its last copy, however old (its times say so), and refreshed in the background once that
 * copy is older than a few minutes: crawlers and refreshes never wait for upstream sources, and a page served from
 * cache costs at most one subrequest (the edge read). Only a page never built in this data center waits, a few
 * seconds at most, and is otherwise sent without its live block while the build goes on.
 */
import * as nuages from "../tools/nuages.js";
import type { CielDeNuit, MerDeNuages } from "../tools/nuages.js";
import type { Jour } from "../tools/volcan.js";
import * as arome from "../providers/arome.js";
import { afterAnswer, isOnCopy, isScheduled, left, measured, reserve, unmeasured } from "../budget.js";
import { daysApart, distanceKm, localTime, sinceMidnight, toLineM } from "../geo.js";
import * as coraux from "../providers/coraux.js";
import { type Cache, type Cached, keepView, stampOf } from "../cache.js";
import { INSEE } from "../places/insee.js";
import { normalize, resolvePlace } from "../places/resolve.js";
import * as cal from "../providers/calendrier.js";
import * as annuaire from "../providers/annuaire.js";
import * as carburants from "../providers/carburants.js";
import * as edf from "../providers/edf.js";
import * as casudDech from "../providers/casud.js";
import * as tco from "../providers/tco.js";
import * as tcoCommuniques from "../providers/tco-communiques.js";
import * as dech from "../vie/decheteries.js";
import * as rt from "../providers/gtfsrt.js";
import * as transit from "../providers/transit.js";
import * as irve from "../providers/irve.js";
import * as velos from "../providers/velos.js";
import * as maregraphes from "../providers/maregraphes.js";
import * as mf from "../providers/vigilance.js";
import { qualiteAir, type Amateurs, type Measured } from "../tools/air.js";
import { calendrier } from "../tools/calendrier.js";
import { electricite } from "../tools/electricite.js";
import { pointsOf } from "./electricite-historique.js";
import { BEACHES, boueesLues, modelsOf, previsionAu, releveBlock, SEA_SOURCES, seaTour, serieLue, TOUR as SEA_TOUR, temperatureMer, waveLine, wavesNow } from "../tools/mer.js";
import { type Courbes, courbes as courbesMer } from "../tools/mer-courbes.js";
import * as crwSerie from "../providers/crw-serie.js";
import * as candhis from "../providers/candhis.js";
import { gaugeRow, gauges } from "../tools/maree.js";
import { amateur, islandTour, meteoActuelle } from "../tools/meteo.js";
import { previsionMeteo } from "../tools/prevision.js";
import type { Bloc as UvMesureBloc } from "../providers/uv-mesure.js";
import { buildChiffres, type Chiffres } from "./en-chiffres.js";
import { named } from "../tools/annuaire.js";
import { alertsFor, applyRealtime, busiestStops, completeMinutes, CONTACTS, type ContactReseau, departures, endedHere, findStops, nearStops, type PageRow, pageRow, realtimeFeeds, spread, stationDepartures, stopIds } from "../tools/transports.js";
import * as prefecture from "../providers/prefecture.js";
import type { Cyclone } from "../providers/prefecture.js";
import type { ReleveEntree } from "../providers/prefecture-copie.js";
import { ecoles, type ecolesBlock } from "../tools/ecoles.js";
import { cyclone, cycloneLevel, cycloneNow, cycloneOn, raised, vigilanceDite } from "../tools/vigilance.js";
import { COMMUNES as BIKE_COMMUNES, velosLibreService } from "../tools/velos.js";
import { bornesRecharge, count as countPoints, lastChange, stationRow } from "../tools/bornes.js";
import { ile, type Ile } from "../eau/ile.js";
import * as baignadesSource from "../providers/baignades.js";
import * as eauPotableSource from "../providers/eaupotable.js";
import { commonAt as eauCommon } from "../tools/eau.js";
import { credits, entreGuillemets } from "../tools/format.js";
import * as onf from "../providers/sentiers.js";
import * as feux from "../providers/feux.js";
import { enBoucle } from "../traces/bouts.js";
import { chiffresDits, marcheOnf } from "../tools/marche.js";
import { chiffresRandonnee, kmRandonnee, parcoursOf, traceRandonnee, type Parcours, type Pt, type Relief } from "../tools/parcours.js";
import { communesOf, type HorsCarte, horsGestion, type Recouvert, repere, routeRow, secteur, SECTEURS, sentiersRandonnee, trailKm, trailPlace } from "../tools/sentiers.js";
import { pathOf } from "./map.js";
import { MESURES, mesure } from "./mesure.js";
import { type PlusRecent, restrictionsEau } from "../tools/secheresse.js";
import { crues } from "../tools/crues.js";
import * as daeSource from "../providers/dae.js";
import { anyHour, byCommune as daeByCommune, daeRow, URGENCE as DAE_URGENCE } from "../tools/dae.js";
import { coupuresEau, doNotDrink, drySaid, type FluxMuet, type noticeRow } from "../tools/coupures.js";
import { avis as avisEau, SOURCE as AVIS_EAU } from "../providers/avis-eau.js";
import { lues } from "../eau/distributeurs.js";
import { type CourantAnswer, type courantBlock, courantCopy } from "../tools/courant.js";
import { type bulletinField, type cameraField, type NonOfficiel, volcanSeismes } from "../tools/volcan.js";
import type { Acces } from "../tools/volcan-acces.js";
import * as sportSource from "../providers/sport.js";
import { grandRaidRow, quand as sportDay, sportTool, type SportRow } from "../tools/sport.js";
import { cyclones, type activeRow, type carteOfficielle, type seasonRow, type suiviRow } from "../tools/cyclones.js";
import * as cmrs from "../providers/cmrs-carte.js";
import * as cmrsTrace from "../providers/cmrs-trace.js";
import { type Bulletins, HEURES_NON_LUES, historiqueMeteo, recordsReference, reperesMois, type RecordsReference, type ReperesMois } from "../tools/historique.js";
import { agenda, type EventRow } from "../tools/agenda.js";
import { mentionSalles, RESUME_REUNION_FR } from "../tools/non-repris.js";
import * as actuSource from "../providers/actualites.js";
import { A_SAVOIR as ACTU_A_SAVOIR, COUVERTURE as ACTU_COUVERTURE, infoRow, prefectureLueTexte, quand as newsTime, type InfoRow } from "../tools/actualites.js";
import { littoral, type Littoral } from "../tools/littoral.js";
import { type Observation, why } from "../types.js";
import { type Entree, FICHES, FICHES_EVERY_MS, PASSE_JOURS, registre } from "./fiches.js";
import * as traces from "../providers/traces.js";
import { recouvrements } from "../traces/recouvrements.js";
import { coastal, PAGES, type PlacePage } from "./places.js";
import { bloc as blocArretes, type BlocArretes } from "../providers/arretes-travaux.js";
import { attendu } from "../attentes.js";

export const FRESH_SECONDS = 5 * 60; // the stations publish every 6 minutes
/**
 * A copy younger than this is served as it is to a search engine's robot (web/site.ts `robotIndex`), without being built
 * again behind its answer: its page says when it was made (« Mis à jour à … »). On 11/12/2026, OAI-SearchBot read the
 * same pages of places some 40 times a day; 963 of its 1 704 views had their copy built again after the answer, 160 ms
 * of CPU each against 74 ms for a copy served as it was (Worker logs), for pages few people opened in between.
 */
export const ROBOT_COPY_SECONDS = 2 * 3600;
const KEEP_SECONDS = 24 * 3600;
export const WAIT_MS = 4000;
// Below this many subrequests left, a place page is built without its forecast rather than risk the limit.
const FORECAST_MIN_LEFT = 10;
// Below this many, without « en chiffres »: its reads are the day before (KV), the archive's stations (KV, a day kept)
// and their days (D1).
const CHIFFRES_MIN_LEFT = 4;
/** The « Repères du mois »: the stations' list, then two queries of the archive at most. */
const REPERES_MIN_LEFT = 3;
// A copy that lacks part of what it should show (`incomplete` of snapshot) is built again from this age, not after
// FRESH_SECONDS: by then what it lacked has usually come within reach (the stations stored, a source back).
const INCOMPLETE_RETRY_SECONDS = 60;

/** A place page's copy built without its forecast (FORECAST_MIN_LEFT): due at the next view, a minute on. */
export const withoutForecast = (d: PlaceData) => !d?.prevision;

export type Background = (work: Promise<unknown>) => void;

export interface StationNow {
  nom: string;
  /** The source's own id: for Météo-France, the commune's INSEE code and 3 digits. */
  id?: string;
  source: string;
  lon: number;
  lat: number;
  altitude_m: number;
  /** ISO time of the measurement. */
  time: string;
  stale: boolean;
  temperature?: number;
  humidite?: number;
  vent?: number;
  /** Where the wind comes from, in degrees. */
  direction?: number;
  rafales?: number;
  pluie_6min?: number;
  pluie_1h?: number;
  /** A station of an amateur network (SourceInfo `amateur`): hidden by default on the maps, listed apart. */
  amateur?: true;
}

export interface SeaNow {
  nom: string;
  valeur: number;
  /** Day of the satellite pass, YYYY-MM-DD. */
  jour: string;
  /** When the satellite passed, ISO; missing for a day's mean, and on a copy of /mer made before it was kept. */
  heure?: string;
  distance_km: number;
  /** NOAA's bleaching level (0 to 7) at the corals' point nearest the beach, and its day; missing without the grid. */
  coraux?: { niveau: number; jour: string };
}

export interface Credit {
  source: string;
  licence: string;
  attribution: string;
}

export interface HomeData {
  stations: StationNow[];
  /** Every station that measured, for the map of /meteo; missing on a copy made before it. */
  toutes?: StationNow[];
  /**
   * /meteo's map of the stations, drawn from `toutes` at the copy's build rather than at each view (most of the page's
   * work); missing on a copy made before it, or without a station: the page then draws it.
   */
  carte?: string;
  mer: SeaNow[];
  sources: Credit[];
  indisponibles: string[];
}

/** The answers of the tools for one place, as they would reach a model (parsed). */
export interface PlaceData {
  meteo?: MeteoAnswer;
  mer?: MerAnswer;
  prevision?: PrevisionAnswer;
  /** « <Lieu> en chiffres » (web/en-chiffres.ts); absent from a copy built before it, or when its reads failed. */
  chiffres?: Chiffres;
  /** « Repères du mois » (tools/historique.ts, reperesMois); absent from a copy built before it, or without a station near enough. */
  reperes?: ReperesMois;
}

export interface StationAnswer {
  station: string;
  /** Where it stands; absent from a copy built before it was given. */
  commune?: string;
  source: string;
  altitude_m: number;
  heure_mesure: string;
  age_min: number;
  mesures: Record<string, string>;
  /** Absent when there is nothing to say (since 30/11/2026: the answer's size). */
  avertissements?: string[];
  distance_km?: number;
  direction?: string;
  pertinence?: string;
  /** A station of an amateur network, given as a complement after the others (tools/meteo.ts), with its credit. */
  amateur?: boolean;
  nature?: string;
  credit?: string;
  lien?: string;
  /** The present weather and the sky of the airport at the same spot (METAR), beside a Météo-France station (tools/meteo.ts). */
  aeroport?: { station: string; source: string; heure_mesure: string; mesures: Record<string, string> };
}

export interface MeteoAnswer {
  resume: string;
  stations: StationAnswer[];
  /** The max and min since midnight at a Météo-France station (tools/temperature-du-jour.ts). */
  temperature_depuis_minuit?: DepuisMinuit;
  sources: Credit[];
}

export interface DepuisMinuit {
  station: string;
  distance_km: number;
  pertinence: string;
  periode: string;
  maximum: { valeur: number; unite: string; quand: string };
  minimum: { valeur: number; unite: string; quand: string };
  avertissements: string[];
}

export interface MerAnswer {
  resume: string;
  mesure?: { temperature_eau: string; jour_mesure: string; distance_km: number };
  etat_de_la_mer?: { maintenant: { heures: string; hauteur: string; periode?: string; venant?: string }; jours: { jour: string; hauteur_max: string }[] };
  /** The nearest Candhis buoy that measured, within 25 km (tools/mer.ts): said in `resume` with its hour and distance. */
  houle_mesuree?: { bouee: string; distance_km?: number; mesuree_a: string };
  /** The nearest buoy that measured the water (boueeEau, tools/mer.ts): said before the satellite, in `resume` too. */
  eau_mesuree_bouee?: { bouee: string; distance_km: number; mesuree_a: string; temperature_eau: string };
  sources: Credit[];
}

/** Today's rain without its hours (« 1,6 mm de pluie de 15\u00a0h à minuit » → « 1,6 mm de pluie »), where they are said once for the day. */
export const sansPeriode = (pluie: string, periode?: string) => (periode && pluie.endsWith(` ${periode}`) ? pluie.slice(0, -periode.length - 1) : pluie);

/**
 * A copy's forecast days from today's on, by their date (« mardi 27/10 »): a copy made the day before starts with a
 * day that is over. Days that carry no date of today are kept only from a copy made today.
 */
export function joursDuJour<J extends { jour: string }>(jours: J[] | undefined, fetchedAt: Date, now: Date): J[] {
  const local = new Date(now.getTime() + 4 * 3600_000).toISOString();
  const from = (jours ?? []).findIndex((j) => j.jour.endsWith(` ${local.slice(8, 10)}/${local.slice(5, 7)}`));
  return from >= 0 ? jours!.slice(from) : daysApart(fetchedAt, now) === 0 ? (jours ?? []) : [];
}

export interface PrevisionAnswer {
  resume: string;
  jours?: {
    jour: string;
    /** Today's: the hours its figures cover, « de 15\u00a0h à minuit » (tools/prevision.ts, restOfDay). */
    periode?: string;
    ciel_en_journee?: string;
    temperature_min?: string;
    temperature_max?: string;
    pluie?: string;
    rafales_max?: string;
    indice_uv_max?: string;
    /** Whose forecast the day's UV index is: Météo-France's today and tomorrow, Copernicus CAMS's after (tools/prevision.ts). */
    source_uv?: string;
    /** Tomorrow's index to come, before Météo-France's is read: none of CAMS's in its place (tools/prevision.ts uvAt). */
    indice_uv_attendu?: string;
    confiance?: string;
    confiance_pourquoi?: string;
  }[];
  /** The next 24 h in 3-hour steps; only what the place page reads (its UV index). */
  pas_de_3h?: { heures: string; indice_uv?: string }[];
  modele?: { nom: string; maille_km: number; run_du_modele?: string };
  /** In the Hauts: the cloud sea of the coming morning (tools/nuages.ts). */
  mer_de_nuages?: MerDeNuages;
  /** The sky of the coming night, from 18 h to 6 h (tools/nuages.ts); missing on a copy made before it. */
  ciel_de_nuit?: CielDeNuit;
  /** The UV index MEASURED at Moufia, near it (providers/uv-mesure.ts): the same words as the tool's. */
  indice_uv_mesure?: UvMesureBloc;
  avertissements?: string[];
  sources: Credit[];
}

const num = (o: Observation, variable: string) => {
  const v = o.readings.find((r) => r.variable === variable)?.valeur;
  return typeof v === "number" ? v : undefined;
};

function stationNow(o: Observation, stale: boolean): StationNow {
  const s = o.station;
  return {
    nom: s.nom,
    id: s.id,
    source: s.source,
    lon: s.lon,
    lat: s.lat,
    altitude_m: s.altitude_m,
    time: o.time.toISOString(),
    stale,
    temperature: num(o, "temperature"),
    humidite: num(o, "humidite"),
    vent: num(o, "vent_moyen"),
    direction: num(o, "vent_direction"),
    rafales: num(o, "rafales"),
    pluie_6min: num(o, "pluie_6min"),
    pluie_1h: num(o, "pluie_1h"),
    ...(amateur(s.source) ? { amateur: true } : {}),
  };
}

export const credit = (s: { nom: string; licence: string; attribution: string }): Credit => ({
  source: s.nom,
  licence: s.licence,
  attribution: s.attribution,
});

/**
 * The sea of the tour, from the copy of /mer that the scheduled event refreshes every 3 hours (partagees.ts), however
 * old: the day of each reading says its age. The page never asks the satellites itself: their servers can take more
 * than 10 s to answer, or not answer, which held the copy's refresh and those who wait for it.
 */
async function seaOfTour(cache: Cache, now: Date): Promise<{ mer: SeaNow[]; sources: Credit[] } | null> {
  // One in memory from the last 3 hours will do: the stores are asked only for a newer one (one read each).
  const copy = await cache.peek<SeaData>("web:mer", now.getTime() - 3 * 3600_000);
  if (!copy) return null;
  const mer = SEA_TOUR.flatMap((n) => {
    const b = copy.value.plages.find((x) => x.nom === resolvePlace(n)!.lieu.nom);
    if (b?.valeur == null || !b.jour || b.distance_km == null) return [];
    const reef = copy.value.coraux?.points.filter((p) => p.niveau != null).sort((x, y) => distanceKm(b.lon, b.lat, x.lon, x.lat) - distanceKm(b.lon, b.lat, y.lon, y.lat))[0];
    return [{ nom: b.nom, valeur: b.valeur, jour: b.jour, ...(b.heure && { heure: b.heure }), distance_km: b.distance_km, ...(reef && { coraux: { niveau: reef.niveau!, jour: copy.value.coraux!.jour } }) }];
  });
  const satellites = SEA_SOURCES.map((p) => p.nom);
  return mer.length ? { mer, sources: copy.value.sources.filter((s) => satellites.includes(s.source)) } : null;
}

export async function buildHome(cache: Cache, now = new Date()): Promise<HomeData> {
  const [air, sea] = await Promise.allSettled([islandTour(cache, now), seaOfTour(cache, now)]);
  const out: HomeData = { stations: [], mer: [], sources: [], indisponibles: [] };
  if (air.status === "fulfilled") {
    out.stations = air.value.tour.map(({ o, stale }) => stationNow(o, stale));
    out.toutes = air.value.all.map(({ o, stale }) => stationNow(o, stale));
    out.sources.push(...air.value.sources.map(credit));
    out.indisponibles.push(...air.value.down);
  } else console.error("page : tour de l'île indisponible", why(air.reason));
  if (sea.status === "fulfilled" && sea.value) {
    out.mer = sea.value.mer;
    out.sources.push(...sea.value.sources);
  } else out.indisponibles.push("Température de la mer par satellite");
  if (!out.stations.length && !out.mer.length) throw new Error("aucune donnée pour la page d'accueil");
  return out;
}

/** One spot of the coast on the page /mer; no value where the satellites saw nothing near it. */
export interface BeachNow {
  nom: string;
  commune: string;
  lon: number;
  lat: number;
  valeur?: number;
  jour?: string;
  /** When the satellite passed, ISO; missing for a day's mean. */
  heure?: string;
  distance_km?: number;
  /** The waves FORECAST near the beach; missing on a copy made before they were read. */
  houle?: { hauteur_m: number; maintenant: string; heure: string; max: string; max_jour: string; /** The wave model of this forecast (houle.WaveModel.nom); missing in a copy older code wrote. */ modele?: string };
}

export interface SeaData {
  plages: BeachNow[];
  /** The two tide gauges; missing on a copy made before they were read. */
  maree?: ReturnType<typeof gaugeRow>[];
  /** The corals' grid as a view of /mer last kept it, for the home page's map; missing when no view had read it. */
  coraux?: coraux.Coraux;
  /**
   * The Candhis buoys that measured in the last hours (providers/candhis.ts), each with its time `t` (epoch ms): the
   * page says them while they are recent at the view. Missing without the key, or on a copy made before.
   */
  bouees?: (ReturnType<typeof releveBlock> & { t: number })[];
  /**
   * The curves of « En courbes » and their figures (tools/mer-courbes.ts): the buoys' 30 days, the forecast at the
   * buoy, the satellite's 30 days off four beaches with the satellite copy's time. Missing on a copy made before.
   */
  courbes?: Courbes & { satellite_lu?: string };
  sources: Credit[];
}

/** How long the copy of /mer waits for the corals' grid in KV, when its data center has none. */
const REEF_KV_WAIT_MS = 1_500;

/**
 * The corals' grid that a view of /mer last kept (providers/coraux.ts), never asked of NOAA here: the scheduled event
 * builds this copy and does not read the grid (web/site.ts). One read of KV at most, when the data center has none
 * of the last day.
 */
async function corauxGardes(cache: Cache, now: Date): Promise<coraux.Coraux | undefined> {
  try {
    // KV only when the data center's copy is older than a day: the grid has a new day once a day.
    return (await cache.peek<coraux.Coraux>(coraux.KEY, now.getTime() - 24 * 3600_000, REEF_KV_WAIT_MS))?.value;
  } catch (err) {
    console.error("copie de /mer : coraux gardés illisibles", why(err));
    return undefined;
  }
}

/**
 * The satellite's 30 days off four beaches that a view of /mer last kept (providers/crw-serie.ts), never asked of NOAA
 * here, as the corals' grid.
 */
async function serieMerGardee(cache: Cache, now: Date): Promise<Cached<crwSerie.SerieMer> | undefined> {
  try {
    return await cache.peek<crwSerie.SerieMer>(crwSerie.KEY, now.getTime() - 24 * 3600_000, REEF_KV_WAIT_MS);
  } catch (err) {
    console.error("copie de /mer : série satellite gardée illisible", why(err));
    return undefined;
  }
}

/**
 * The copy of /mer with the buoys as temperature_mer reads them at this view (the island's state the scheduled event
 * writes every 30 minutes, kept 2 minutes in memory), when newer than the copy's. The copy is rebuilt every few hours
 * for the satellites and the forecast; on 08/12/2026 at 07:41 the page still said the buoy of Saint-Pierre at 06:20,
 * where the tool gave 06:50.
 */
export async function seaWithBuoys(cache: Cache, data: Cached<SeaData> | null, now = new Date()): Promise<Cached<SeaData> | null> {
  if (!data) return data;
  const buoys = await boueesLues(cache, now);
  const had = Math.max(0, ...(data.value.bouees ?? []).map((b) => b.t));
  if (!buoys.length || Math.max(...buoys.map((b) => b.t)) <= had) return data;
  const sources = data.value.sources.some((s) => s.source === candhis.SOURCE.nom) ? data.value.sources : [...data.value.sources, credit(candhis.SOURCE)];
  return { ...data, value: { ...data.value, bouees: buoys.map((b) => ({ t: b.t, ...releveBlock(b) })), sources } };
}

export async function buildSea(cache: Cache, now = new Date()): Promise<SeaData> {
  const [t, tide, w, reef, buoys, serie, crw] = await Promise.all([seaTour(cache, now, BEACHES), gauges(cache, now), wavesNow(cache), corauxGardes(cache, now), boueesLues(cache, now), serieLue(cache), serieMerGardee(cache, now)]);
  const curves = courbesMer(serie, crw?.value, w ? previsionAu(w.value, now) : undefined, now);
  const withCurves = curves.bouees.length || curves.satellite;
  if (!t && !w) throw new Error("ni mesure satellite de la mer, ni prévision des vagues");
  // Without the satellites' grids (before the scheduled event first shares them, or a day after they last came): the
  // last copy's readings, each with its day, rather than a copy without the water's temperature that the home page
  // would keep 3 hours, or the scheduled event write to KV. A copy older code wrote may lack them.
  const last = t ? undefined : (await cache.peek<SeaData>("web:mer").catch(() => undefined))?.value;
  const satellites = SEA_SOURCES.map((p) => p.nom);
  const read = tide.some((g) => g.reading);
  const lines = BEACHES.map((n) => resolvePlace(n)!.lieu).map((p) => (w ? waveLine(w.value, p.lon, p.lat, now) : null));
  return {
    plages: BEACHES.map((n, i) => {
      const p = resolvePlace(n)!.lieu;
      const r = t?.readings[i].r;
      const before = last?.plages?.find((b) => b.nom === p.nom && b.valeur != null);
      const l = lines[i];
      return {
        nom: p.nom,
        commune: p.commune,
        lon: p.lon,
        lat: p.lat,
        ...(r
          ? { valeur: r.valeur, jour: r.mesure.jour_mesure, ...("passe" in r && { heure: r.passe }), distance_km: r.mesure.distance_km }
          : before ? { valeur: before.valeur, jour: before.jour, ...(before.heure && { heure: before.heure }), distance_km: before.distance_km } : {}),
        ...(l ? { houle: { hauteur_m: l.hauteur_m, maintenant: l.maintenant, heure: l.heure, max: l.max, max_jour: l.max_jour, modele: l.at.model.nom } } : {}),
      };
    }),
    ...(read ? { maree: tide.map((g) => gaugeRow(g, now)) } : {}),
    ...(reef && { coraux: reef }),
    ...(buoys.length ? { bouees: buoys.map((b) => ({ t: b.t, ...releveBlock(b) })) } : {}),
    ...(withCurves ? { courbes: { ...curves, ...(crw && curves.satellite ? { satellite_lu: crw.fetchedAt.toISOString() } : {}) } } : {}),
    sources: [
      ...(t ? t.used.map((g) => credit(g.source)) : (last?.sources?.filter((s) => satellites.includes(s.source)) ?? [])),
      ...(buoys.length || curves.bouees.length ? [credit(candhis.SOURCE)] : []),
      ...(curves.satellite ? [credit(crwSerie.SOURCE)] : []),
      ...modelsOf(lines.map((l) => l?.at)).map((m) => credit(m.source)),
      ...(read ? [credit(maregraphes.SOURCE)] : []),
    ],
  };
}

function answer<T>(r: { content: { text: string }[]; isError?: boolean }): T | undefined {
  return r.isError ? undefined : (JSON.parse(r.content[0].text) as T);
}

/**
 * What the measurements, the sea and « en chiffres » take, set aside from what the forecast sizes its downloads on while
 * they are read beside it (budget.ts `reserve`): 23 or 24 for a cold read of the measurements and 6 for the sea at
 * Saint-Paul, Saint-Pierre or Saint-Leu, and the figures' threshold (CHIFFRES_MIN_LEFT), each with a margin. With few
 * subrequests left, the measurements come first, as when the forecast was read after them.
 */
const METEO_RESERVE = 30;
const MER_RESERVE = 8;
const CHIFFRES_RESERVE = 6;

/**
 * The measurements, the sea and the forecast read at the same time, then « en chiffres » from the measurements, beside
 * the forecast; the « Repères du mois » beside them too. One after the other, a cold build took the sum of their reads:
 * 4.8 s from here on 24/11/2026 (the FFVL's beacons 1.8 s, the sea 0.9 s, the forecast 1 s, Météo-France's stations
 * 0.9 s), past the 4 s a person waits (WAIT_MS), who then got the page without its weather. Read together, a cold
 * build of Saint-Pierre or Saint-Paul from here takes 2.4 to 3.6 s instead of 4.3 to 6.0 s, with the same subrequests.
 * The forecast still sizes its downloads from the subrequests left, those of the others set aside for them.
 */
export async function buildPlace(cache: Cache, p: PlacePage, now = new Date()): Promise<PlaceData> {
  const out: PlaceData = {};
  const sea = coastal(p);
  const aside = [sea ? reserve(MER_RESERVE) : undefined, reserve(CHIFFRES_RESERVE), reserve(METEO_RESERVE)];
  const meteo = meteoActuelle(cache, p.lieu, now, "jour").then((r) => (out.meteo = answer<MeteoAnswer>(r))).finally(aside[2]);
  const mer = sea ? temperatureMer(cache, p.lieu, now, false).then((r) => void (out.mer = answer<MerAnswer>(r))).finally(aside[0]) : undefined;
  const prevision = (async () => {
    if (left() < FORECAST_MIN_LEFT) return;
    try {
      out.prevision = answer<PrevisionAnswer>(await previsionMeteo(cache, p.lieu, undefined, now));
    } catch (err) {
      console.error(`page ${p.slug} : prévision indisponible`, why(err));
    }
  })();
  const chiffres = meteo.then(async (m) => {
    aside[1]!();
    if (left() < CHIFFRES_MIN_LEFT) return;
    try {
      out.chiffres = await buildChiffres(cache, { nom: p.nom, lon: p.place.lon, lat: p.place.lat, altitude_m: p.place.altitude_m, commune: p.commune ? p.nom : p.place.commune }, m, now);
    } catch (err) {
      console.error(`page ${p.slug} : chiffres indisponibles`, why(err));
    }
  }, () => aside[1]!());
  const reperes = (async () => {
    if (left() < REPERES_MIN_LEFT) return;
    try {
      const r = await reperesMois(cache, p.place, now);
      if (r) out.reperes = r;
    } catch (err) {
      console.error(`page ${p.slug} : repères indisponibles`, why(err));
    }
  })();
  // The measurements and the sea fail the build as before (a page keeps its last copy); the rest never throws.
  await Promise.all([meteo, mer, prevision, chiffres, reperes]);
  if (!out.meteo && !out.prevision) throw new Error(`aucune donnée pour ${p.nom}`);
  return out;
}

/** The answer of a tool, or an error when it has none: the page then keeps its last copy. */
function needed<T>(r: { content: { text: string }[]; isError?: boolean }, what: string): T {
  const a = answer<T>(r);
  if (!a) throw new Error(`aucune donnée pour la page ${what}`);
  return a;
}

/**
 * The Enclos as the official texts say it: the prefecture's release (`communique`), in its title's own words (`mots`),
 * or the level of an alert whose title says nothing of it (`niveau`), the ban the plan's; an alert of the OVPF's above a
 * release out of alert (`ovpf`), closed by the plan; in vigilance from a release that says nothing of it, the plan's
 * rule (`vigilance`). Never pitonlive's (25/10/2026).
 */
export interface Enclos {
  communique?: { mots?: string; niveau?: string; jour: string; lien: string };
  ovpf?: { niveau: string; date: string; lien: string };
  vigilance?: true;
}

export interface VolcanAnswer {
  /** « Puis-je monter au volcan ? »: the official texts, place by place (tools/volcan-acces.ts). */
  puis_je_monter?: Acces;
  resume: string;
  etat?: {
    /** null in a copy made by a version before 0.168: pitonlive higher than a release that did not say it. */
    eruption_en_cours: boolean | null;
    niveau_orsec: string;
    /** The prefecture's phase could not be read and none was kept: `niveau_orsec` says to check it (tools/volcan.ts). */
    niveau_inconnu?: boolean;
    /** The level in force as the ORSEC plan defines it, with its page. */
    niveau_definition?: string;
    /** The level is the OVPF's, from this text post, newer and higher than the release (tools/volcan.ts `officiel`). */
    niveau_ovpf?: { date: string; lien: string };
    /** Whether it erupts is the OVPF's, from this text post: its start, or its end (`en_cours` false). */
    eruption_ovpf?: { en_cours: boolean; date: string; lien: string };
    /** pitonlive.com beyond the official texts, a last resort said as its own (tools/volcan.ts `nonOfficiel`). */
    pitonlive_non_officiel?: NonOfficiel;
    /** The OVPF's newest post is an image, newer than what the state comes from: the state may not account for it. */
    image_ovpf_plus_recente?: boolean;
    derniere_eruption?: { debut: string; fin: string; lien: string; source: string };
    /** A newer end of an eruption posted by the OVPF than the last eruption's dates: they are to bring up to date. */
    derniere_eruption_a_dater?: { date: string; lien: string };
    acces_enclos?: Enclos;
    /**
     * The prefecture's release, when its phase is the one given. `jour`: its day, « 2026-10-24 » (the hour is not
     * given); a copy made by an earlier version has `publie` instead, noon of that day (`releaseDay`, volcan-alerte.ts).
     */
    communique_prefecture?: { niveau: string; titre: string; lien: string; jour: string; publie?: string };
  };
  /** The episodes whose start and end a release writes (tools/volcan-historique.ts), as the AI reads them. */
  alertes_precedentes?: { note: string; episodes: { debut: string; fin: string; niveau: string; lien: string; puis?: string; citations?: { debut: string[]; fin: string } }[] };
  /** The collector's record of the alerts (buildVolcan only, for /volcan): the page's copy, not the tool's answer. */
  releve?: ReleveEntree[];
  /** `texte_lu_dans_l_image`: the text read in the first image (providers/ovpf-ocr.ts), its paragraphs separated by a blank line. */
  publications_ovpf?: { date: string; texte: string; lien?: string; image?: boolean; images?: number; texte_lu_dans_l_image?: string; a_lire?: string }[];
  seismes?: {
    sous_le_volcan: { "30_jours": number; "7_jours": number; magnitude_max_30j: number | null; type_magnitude_max_30j?: string };
    ailleurs_sur_l_ile: { "30_jours": number; magnitude_max_30j: number | null; type_magnitude_max_30j?: string };
    /**
     * Day of La Réunion « 2026-10-24 », oldest first; today `en_cours`. The catalogue silent: the day of its last read
     * counted `jusqu_a` its time, the days after `non_lu`, without a count (tools/volcan.ts `perDay`).
     */
    par_jour_sous_le_volcan?: Jour[];
    /** Served from the last copy: the counts end at that read, « 26/10 à 19:00 ». */
    lus_jusqu_au?: string;
    /** `type_magnitude`: « magnitude locale (ML) », the catalogue's for that event; absent from an older copy. */
    derniers: { heure: string; magnitude: number; type_magnitude?: string; profondeur_km: number; lieu: string }[];
    note: string;
    /** The OVPF's daily bulletin, which counts the events too small to be located: its link only. */
    bulletin_quotidien?: { texte: string; lien: string };
    /** Served from the last copy, the catalogue not answering: the sentence that says from which read. */
    copie?: string;
  };
  /** The OVPF-IPGP's site listed as silent on /sites-sans-reponse, in a sentence (tools/volcan.ts `ipgpMuet`). */
  injoignable?: string;
  /** The OVPF's daily preliminary bulletin, its mention and warning with it (tools/volcan.ts `bulletinField`). */
  bulletin_ovpf?: ReturnType<typeof bulletinField>;
  /** The OVPF's cameras: their page, and the last picture of one, served by rundata.re (tools/volcan.ts `cameraField`). */
  cameras_ovpf?: { texte: string; lien: string; derniere_image?: ReturnType<typeof cameraField> };
  avertissements: string[];
  sources: Credit[];
}

// With the collector's record of the alerts, which /volcan tells after the list written by hand.
export const buildVolcan = async (cache: Cache, now = new Date()): Promise<VolcanAnswer> => ({
  ...needed<VolcanAnswer>(await volcanSeismes(cache, now), "volcan"),
  releve: await prefecture.releveDuVolcan(cache),
});

/** Whether a commune's feed has an item of the volcano (web/rss.ts `volcanoItems`): above vigilance, or an eruption. */
export const volcanInFeed = (e: VolcanAnswer["etat"]) => !!e && (!!e.eruption_en_cours || (e.niveau_orsec !== "Vigilance" && !e.niveau_inconnu));

/**
 * What every page's banner (web/volcan-alerte.ts `volcanNow`), the home page's and the communes' tiles, their feeds and
 * /trafic read of /volcan's copy (cache.ts `keepView`): the state, the earthquakes' counts, the OVPF's newest post
 * without its text, the sources, and the summary only while a feed says it: 1 Ko of the copy's 15 in the test on a
 * quiet day, 5 of 16 during an alert (25/11/2026: the whole copy, 19 Ko, read 81 Mo a day, 25 by /bus/* for the banner
 * alone). A shared copy: the other data centers make it from KV's copy (web/partagees.ts `SharedFallback`).
 */
export const VOLCAN_ETAT = "web:volcan:etat";
export const volcanEtat = (v: VolcanAnswer): VolcanAnswer => {
  const q = typeof v.seismes === "object" && v.seismes ? v.seismes : undefined;
  const p0 = Array.isArray(v.publications_ovpf) ? v.publications_ovpf[0] : undefined;
  return {
    resume: volcanInFeed(v.etat) ? v.resume : "",
    ...(v.etat && { etat: v.etat }),
    ...(q && { seismes: { sous_le_volcan: q.sous_le_volcan, ailleurs_sur_l_ile: q.ailleurs_sur_l_ile, ...(q.lus_jusqu_au && { lus_jusqu_au: q.lus_jusqu_au }), derniers: [], note: "" } }),
    // The home page says when it is in images and whether their text was read elsewhere, never the text.
    ...(p0 && { publications_ovpf: [{ date: p0.date, texte: "", ...(p0.lien && { lien: p0.lien }), ...(p0.texte_lu_dans_l_image && { texte_lu_dans_l_image: "…" }) }] }),
    avertissements: [],
    sources: v.sources,
  };
};
// Written with the copy (cache.ts `keepView`): the banner finds it as current as /volcan's.
keepView("web:volcan", VOLCAN_ETAT, volcanEtat);

export interface AirAnswer {
  resume: string;
  /** The day the index of `communes` is forecast for, « 2026-11-06 » (atmo.ts `date_ech`); for the pages only. */
  echeance?: string;
  communes?: { commune: string; niveau: number; qualite: string; polluants: string[]; sous_indices?: Record<string, number> }[];
  /** Tomorrow's forecast, when Atmo Réunion diffused it: its summary, day, nature, diffusion and communes. */
  demain?: { resume: string; echeance: string; nature: string; diffusion?: string; communes?: NonNullable<AirAnswer["communes"]> };
  nature: string;
  /** When Atmo Réunion diffused the day's forecast, in a sentence (tools/air.ts `diffusion`). */
  diffusion?: string;
  /** The measures at the stations, raw, apart from the forecast; in the Worker only (providers/air-mesures.ts). */
  mesures_aux_stations?: { valeurs: Measured[]; lu_par_rundata: string; source: string };
  /** The sensors of private people, apart from the index; in the Worker only (providers/capteurs.ts). */
  capteurs_amateurs?: Amateurs;
  avertissements: string[];
  sources: Credit[];
}

export const buildAir = async (cache: Cache, now = new Date()) => needed<AirAnswer>(await qualiteAir(cache, undefined, now, true), "air");

export interface VeloStation {
  nom: string;
  commune: string;
  distance_m?: number;
  velos_electriques: number;
  trottinettes?: number;
  places_libres?: number;
  etat?: string;
  maj: string;
  /** Kept by the pages' copies for « Y aller »; the tool's answer has none. */
  lat?: number;
  lon?: number;
}

export interface VelosAnswer {
  resume: string;
  communes?: { commune: string; stations: number; velos_disponibles: number }[];
  stations: VeloStation[];
  service: string;
  donnees: string;
  sources: Credit[];
}

export const buildVelos = async (cache: Cache, now = new Date()) => needed<VelosAnswer>(await velosLibreService(cache, undefined, now, true), "velos");

/** A gauge as the tool gives it (tools/crues.ts, levelRow). */
export interface CruesStation {
  station: string;
  riviere: string;
  commune: string;
  hauteur_m: number | null;
  tendance_30_min?: "en hausse" | "en baisse" | "stable";
  heure_mesure?: string;
  debit_m3s?: number;
  crues_de_reference?: { nom: string; hauteur_m: number; debit_m3s: number | null }[];
  /** Measured more than half an hour ago. */
  avertissement?: string;
}

export interface CruesAnswer {
  resume: string;
  /** Absent when Vigicrues Réunion's vigilance could not be read (`indisponible`). */
  vigilance_crues?: {
    active: boolean;
    bulletin?: number;
    date?: string;
    observations?: string;
    anticipation?: string;
    aucun_bulletin_depuis?: string;
    rivieres: { nom: string; couleur: string; precedente: string }[];
  };
  stations: CruesStation[];
  indisponible?: string;
  sources: Credit[];
}

/** The island's rivers: the tool's answer without a place, every gauge. */
export const buildCrues = async (cache: Cache, now = new Date()) => needed<CruesAnswer>(await crues(cache, undefined, now), "crues");

/** `id`: the station's in the national base, its row's anchor on /bornes (missing on a copy made before it). */
export type BorneStation = ReturnType<typeof stationRow> & {
  id?: string; lon: number; lat: number; adresse?: string; libres: number; total: number;
  /** Missing on a copy made before them: the points neither free nor counted in `total` alone (« aucun libre » said only of a station whose points are taken). */
  occupes?: number; hors_service?: number; inconnus?: number;
};

export interface BornesAnswer {
  resume: string;
  communes: { commune: string; stations: number; points: number; libres?: number }[];
  recharge_rapide: ReturnType<typeof stationRow>[];
  /** Every station of the island, for the page (not in the tool's answer). */
  stations: BorneStation[];
  recharge: string;
  donnees: string;
  /** The latest change of state in the national file (ISO): its state is that of then, not of its reading. */
  etat_jusqu_a?: string;
  avertissement?: string;
  sources: Credit[];
}

/** The tool's overview, plus every station; without the live state the page keeps its last copy. */
export async function buildBornes(cache: Cache, now = new Date()): Promise<BornesAnswer> {
  const a = needed<Omit<BornesAnswer, "stations">>(await bornesRecharge(cache, undefined, false, now), "bornes");
  if (a.communes.every((c) => c.libres == null)) throw new Error("état des bornes indisponible");
  const live = (await irve.live(cache)).value;
  const stations = irve.STATIONS.map((s) => {
    const c = countPoints([s], live);
    return {
      ...stationRow(s, live, now, undefined, false), id: s.id, lon: s.lon, lat: s.lat, ...(s.adresse ? { adresse: s.adresse } : {}),
      libres: c.libres, total: c.total, occupes: c.occupes, hors_service: c.hors_service, inconnus: c.autres,
    };
  });
  // The page's own instant of the operators' state (ISO), whatever the tool says it in (Réunion time, for an assistant).
  const etat = lastChange(live);
  return { ...a, etat_jusqu_a: etat, stations };
}

export type EauAnswer = Ile & {
  a_savoir: ReturnType<typeof eauCommon>;
  sources: Credit[];
  /**
   * The distributors' « ne pas boire » notices in force, by commune, in coupures_eau's words (drySaid, 23/11/2026):
   * shown on the commune's line. Absent when the notices could not be read: then nothing is said either way.
   */
  ne_pas_boire?: Record<string, { dit: string; lien?: string }>;
};

/** The bathing sites and the tap water of every commune, gathered by the workflow (src/eau/ile.ts). */
export async function buildEau(cache: Cache, now = new Date()): Promise<EauAnswer> {
  const { value } = await ile(cache, now);
  const avis = await avisEau(cache).then((r) => r.value, (err: unknown) => {
    console.error("source avis_eau indisponible pour /eau:", why(err));
    return undefined;
  });
  const dry = avis ? value.communes.flatMap((c) => {
    const n = doNotDrink(avis, c.commune);
    return n ? [[c.commune, { dit: drySaid(n, c.commune), lien: n.lien }] as const] : [];
  }) : [];
  return {
    ...value,
    a_savoir: eauCommon(now),
    sources: credits([eauPotableSource.SOURCE, baignadesSource.SOURCE, ...(dry.length ? [AVIS_EAU] : [])]),
    ...(avis ? { ne_pas_boire: Object.fromEntries(dry) } : {}),
  };
}

export interface SentiersAnswer {
  resume: string;
  fermes_par_commune: { commune: string; sentiers_fermes: { sentier: string; cause?: string; precision?: string; longueur_km?: number; ferme_en_partie?: boolean; longueur_fermee_km?: number; page?: string; randonnees?: { nom: string; slug: string }[] }[] }[];
  routes_forestieres_fermees: { route: string; circulation: string; cause?: string; precision?: string }[];
  carte_mise_a_jour?: string;
  /** When rundata.re read the ONF's map (ISO), said beside the map's own date: « relue le 04/11 à 14:05 ». */
  carte_lue?: string;
  a_savoir: string[];
  sources: Credit[];
  /** The middle of each closed trail, for the map (not in the tool's answer). */
  points: { nom: string; lon: number; lat: number }[];
  /** The middle of each forest road closed to traffic, from the same map: the home page's map. Missing on an older copy. */
  routes_points?: { nom: string; lon: number; lat: number }[];
  /** How many trails the ONF manages, open or closed (providers/sentiers.ts, `geres`). */
  suivis: number;
  /** How many trails of its map it does not manage or gives no state for; missing on an older copy. */
  sans_etat?: number;
  /** The hikes with a GPS trace, from the bundle. */
  randonnees: { nom: string; slug: string; km: number; dplus: number; boucle: boolean }[];
  /** The fires seen by satellite in the 24 hours before the build, and when they were read; missing without FIRMS (providers/feux.ts). */
  feux?: feux.Feux & { lu?: string };
}

/** The tool's overview of the island, plus where each closed trail is. */
export async function buildSentiers(cache: Cache, now = new Date()): Promise<SentiersAnswer> {
  const a = needed<Omit<SentiersAnswer, "points" | "suivis" | "randonnees" | "feux">>(await sentiersRandonnee(cache, undefined, now), "sentiers");
  // The answer's fires again (once per invocation), as points for the map.
  const fires = await feux.feuxNow(cache, now);
  const read = await onf.carte(cache, now);
  const carte = read.value;
  const points = carte.sentiers
    .filter((t) => t.statut === "fermé" && !t.par && t.points.length)
    .map((t) => {
      const [lon, lat] = t.points[Math.floor(t.points.length / 2)];
      return { nom: t.nom, lon, lat };
    });
  const routes_points = carte.routes
    .filter((r) => /interdit/i.test(r.circulation) && r.points.length)
    .map((r) => {
      const [lon, lat] = r.points[Math.floor(r.points.length / 2)];
      return { nom: r.nom, lon, lat };
    });
  const randonnees = [...traces.RANDONNEES]
    .sort((x, y) => x.nom.localeCompare(y.nom, "fr"))
    .map((r) => ({ nom: r.nom, slug: r.slug, km: kmRandonnee(r), dplus: chiffresRandonnee(r).dplus ?? r.dplus, boucle: r.boucle }));
  // Each closed trail with the hikes it cuts, as the hikes' own pages say it.
  const fermes_par_commune = a.fermes_par_commune.map((c) => ({ ...c, sentiers_fermes: c.sentiers_fermes.map((t) => ({ ...t, randonnees: hikesCut(t.sentier, carte.sentiers) })) }));
  return { ...a, carte_lue: read.fetchedAt.toISOString(), fermes_par_commune, points, routes_points, suivis: onf.geres(carte.sentiers).size, sans_etat: onf.sansEtat(carte.sentiers), randonnees, ...(fires ? { feux: { detections: fires.detections, satellites: fires.satellites, lu: fires.fetchedAt.toISOString() } } : {}) };
}

/** The hikes that follow an ONF trail, by its name. */
export const hikesThrough = (nom: string) => traces.RANDONNEES.filter((r) => r.sentiers_onf.includes(nom)).map((r) => ({ nom: r.nom, slug: r.slug }));

/**
 * The hikes a closed trail cuts: all those through it when one of its own sections is closed, else (closed only where another
 * trail's closed section lies on it) those that follow that stretch: PR25, not GR R1 nor GR R2, at La Nouvelle - Maison Laclos.
 */
function hikesCut(nom: string, sentiers: onf.Sentier[]) {
  const shut = sentiers.filter((s) => s.nom === nom && s.statut === "fermé");
  return hikesThrough(nom).filter((h) => shut.some((s) => !s.par || s.par.suivi.includes(h.slug)));
}

// ---------------------------------------------------------------- the hikers' page: every hike and trail, filterable

type Etat = "ouvert" | "fermé" | "inconnu";
/** The notices of a hike's trails outside the ONF's management, or nothing. */
function noticesOf(troncons: { sentier: string; etat: string; cause?: string; precision?: string }[]): { avis?: string[] } {
  const avis = troncons.filter((t) => t.etat !== "fermé" && t.etat !== "ouvert" && (t.cause || t.precision)).map((t) => `${t.sentier}${t.etat === "hors gestion ONF" ? " (hors gestion ONF)" : ""}, ${horsGestion(t)}`);
  return avis.length ? { avis } : {};
}

const etatOf = (s: onf.Statut): Etat => (s === "ouvert" || s === "fermé" ? s : "inconnu");

export interface HikeCard {
  /** What its open trails are beyond it: closed in part elsewhere, or open on a part only. */
  a_savoir?: string[];
  /** Its key on the map and in the filter. */
  k: string;
  nom: string;
  slug: string;
  km: number;
  dplus: number;
  dmoins: number;
  alt_max?: number;
  boucle: boolean;
  secteur: string;
  /** Its ONF trails closed now, with why and until when. */
  fermes: { sentier: string; slug?: string; cause?: string; precision?: string }[];
  /** Its ONF trails outside the ONF's management: state unknown. */
  inconnus: string[];
  /** Their notices on the ONF's map, quoted (« Sentier Bayonne (hors gestion ONF), sur la carte de l'ONF : “Fermé le …” »). */
  avis?: string[];
  /** How many ONF trails it follows. */
  onf: number;
}

export interface TrailItem {
  k: string;
  nom: string;
  slug?: string;
  /** The commune of its first section, said beside its name in the lists. */
  commune: string;
  /** Every commune it runs through (communesOf, the tool's rule): its communes' pages and feeds count it. */
  communes: string[];
  km: number;
  dplus?: number;
  dmoins?: number;
  etat: Etat;
  /** Closed in part only, some of its pieces being open; or open in part only, the rest without a state. */
  partiel?: boolean;
  cause?: string;
  precision?: string;
  boucle: boolean;
  randonnees: { nom: string; slug: string }[];
}

export interface RandonneesAnswer {
  randonnees: HikeCard[];
  secteurs: { secteur: string; communes: string[]; sentiers: TrailItem[] }[];
  /** The map's lines, already projected: the hikes, and each piece of an ONF trail with its state. */
  lignes: { k: string; genre: "randonnee" | "sentier"; etat: Etat | ""; d: string; href: string; nom: string }[];
  fermes: number;
  suivis: number;
  carte_mise_a_jour?: string;
  /** When rundata.re read the ONF's map (ISO), said beside the map's own date: « relue le 04/11 à 14:05 ». */
  carte_lue?: string;
  sources: Credit[];
  /** The fires seen by satellite in the 24 hours before the build, for the communes' tiles; missing without FIRMS. */
  feux?: feux.Feux;
  /** The cloud sea of the coming morning over the Hauts, summits and villages; missing without AROME's grids. */
  hauts?: (MerDeNuages & { nom: string; slug?: string; enclos?: boolean })[];
}

/**
 * What the weather pages (« Randonner autour de… »), the communes' hiking tiles and their feeds read of /randonnees's
 * copy (cache.ts `keepView`): the hikes' cards, the trails by sector, the fires, the map's dates and the sources.
 * Not the map's lines nor the cloud sea, nor each trail's hikes, nor the trails without a state, which a tile never
 * names nor counts (web/liens.ts `communeHikes`, web/rss.ts `trailItems`): 85 Ko of the copy's 173 in the test
 * (25/11/2026: the whole copy read 42 Mo a day by /meteo/* and 30 by /communes/*).
 */
export const RANDONNEES_TUILES = "web:randonnees:tuiles";
export const randonneesTuiles = (v: RandonneesAnswer): RandonneesAnswer => {
  const { hauts: _hauts, ...rest } = v;
  return { ...rest, lignes: [], secteurs: v.secteurs.map((z) => ({ ...z, sentiers: z.sentiers.filter((t) => t.etat !== "inconnu").map((t) => ({ ...t, randonnees: [] })) })) };
};
// Written with the copy (cache.ts `keepView`): the pages that read it find it as current as /randonnees's.
keepView("web:randonnees", RANDONNEES_TUILES, randonneesTuiles);

// The Hauts whose morning the hikers' page tells, in the validated order; `slug`, their weather page; `enclos`, the way
// down into the Enclos, forbidden during a volcano alert.
const HAUTS: { nom: string; lieu: string; slug?: string; precision?: string; enclos?: boolean }[] = [
  { nom: "Maïdo", lieu: "Maïdo", slug: "maido" },
  { nom: "Piton des Neiges", lieu: "Piton des Neiges" },
  { nom: "Pas de Bellecombe", precision: "volcan", lieu: "Pas de Bellecombe", slug: "piton-de-la-fournaise", enclos: true },
  { nom: "Plaine des Cafres", lieu: "Plaine des Cafres", slug: "plaine-des-cafres" },
  { nom: "Cilaos", lieu: "Cilaos", slug: "cilaos" },
  { nom: "Hell-Bourg", lieu: "Hell-Bourg", slug: "hell-bourg" },
];
// Kept for the rest of the page's build while the AROME grids are read (they are prefetched: a few reads).
const HAUTS_RESERVE = 8;

/** The cloud sea of the coming morning at each of the Hauts, from the AROME grids; undefined when they are not there. */
async function hautsNow(cache: Cache, now: Date): Promise<RandonneesAnswer["hauts"]> {
  try {
    const d = await arome.prepare(cache, nuages.morningStarts(now), HAUTS_RESERVE);
    if (!d) return undefined;
    const out = HAUTS.flatMap((h) => {
      const p = resolvePlace(h.lieu)!.lieu;
      const mn = nuages.merDeNuages(arome.atPlace(d, p), p, now, { nom: h.nom, precision: h.precision });
      return mn ? [{ nom: h.nom, slug: h.slug, ...(h.enclos ? { enclos: true } : {}), ...mn }] : [];
    });
    return out.length ? out : undefined;
  } catch (err) {
    console.error(`source ${arome.SOURCE.id} indisponible (mer de nuages) :`, why(err));
    return undefined;
  }
}

const CROSSING_KM = 40;

/** Every hike with its trace and every ONF trail, with their state now and where they are; and the island's map of them. */
export async function buildRandonnees(cache: Cache, now = new Date()): Promise<RandonneesAnswer> {
  const [read, fires, hauts] = await Promise.all([onf.carte(cache, now), feux.feuxNow(cache, now), hautsNow(cache, now)]);
  const carte = read.value;
  const byName = new Map<string, onf.Sentier[]>();
  for (const s of carte.sentiers) byName.set(s.nom, [...(byName.get(s.nom) ?? []), s]);

  const routes = [...traces.RANDONNEES].sort((x, y) => x.nom.localeCompare(y.nom, "fr"));
  const randonnees: HikeCard[] = routes.map((r, i) => {
    const row = routeRow(r, carte, now);
    const longest = traces.decode([...r.lignes].sort((a, b) => b.length - a.length)[0] ?? "");
    const middle = longest[Math.floor(longest.length / 2)];
    // Its figures as its page says them (tools/parcours.ts): a duplicate or variant left out counts nowhere.
    const c = chiffresRandonnee(r);
    const km = kmRandonnee(r);
    return {
      k: `r${i}`,
      nom: r.nom,
      slug: r.slug,
      km,
      dplus: c.dplus ?? r.dplus,
      dmoins: c.dmoins ?? r.dmoins,
      alt_max: c.alt_max ?? r.alt_max,
      boucle: r.boucle,
      // Computed with the traces; a crossing of the island has no one sector.
      secteur: r.secteur ?? (r.secteurs && r.secteurs.length > 1 ? "plusieurs secteurs" : km >= CROSSING_KM ? "plusieurs secteurs" : middle ? secteur(...middle).secteur : ""),
      fermes: (row.troncons_onf ?? []).filter((t) => t.etat === "fermé").map((t) => ({ sentier: t.sentier, slug: traces.SENTIERS[t.sentier]?.slug, cause: t.cause, precision: t.precision })),
      inconnus: (row.troncons_onf ?? []).filter((t) => t.etat !== "fermé" && t.etat !== "ouvert").map((t) => t.sentier),
      ...((n) => (n.length ? { a_savoir: n } : {}))((row.troncons_onf ?? []).flatMap((t) => (t.a_savoir ? [`${t.sentier}, ${t.a_savoir}`] : []))),
      ...noticesOf(row.troncons_onf ?? []),
      onf: r.sentiers_onf.length,
    };
  });

  const names = [...byName.keys()].sort((x, y) => x.localeCompare(y, "fr"));
  const items: (TrailItem & { secteur: string })[] = names.map((nom, i) => {
    const parts = byName.get(nom)!;
    const shut = parts.find((x) => x.statut === "fermé");
    const open = parts.some((x) => x.statut === "ouvert");
    const where = trailPlace(nom, parts);
    const stats = traces.SENTIERS[nom];
    return {
      k: `s${i}`,
      nom,
      slug: stats?.slug,
      commune: where.commune,
      communes: communesOf(parts),
      secteur: where.secteur,
      km: trailKm(nom, parts),
      dplus: stats?.dplus,
      dmoins: stats?.dmoins,
      etat: shut ? "fermé" : open ? "ouvert" : "inconnu",
      ...(onf.enPartieFerme(parts) || (!shut && carte.restes?.[nom]) ? { partiel: true } : {}),
      cause: shut?.cause,
      precision: shut?.info,
      boucle: enBoucle(stats?.slug),
      randonnees: hikesThrough(nom),
    };
  });
  const secteurs = SECTEURS.map((z) => {
    const list = items.filter((t) => t.secteur === z.nom);
    return { secteur: z.nom, communes: [...new Set(list.map((t) => t.commune))].sort((x, y) => x.localeCompare(y, "fr")), sentiers: list.map(({ secteur: _, ...t }) => t) };
  }).filter((z) => z.sentiers.length);

  const key = new Map(items.map((t) => [t.nom, t]));
  const lignes: RandonneesAnswer["lignes"] = [
    ...randonnees.map((h, i) => ({ k: h.k, genre: "randonnee" as const, etat: "" as const, d: routes[i].lignes.map((l) => pathOf(traces.decode(l))).join(""), href: `/randonnees/${h.slug}`, nom: h.nom })),
    ...carte.sentiers.filter((x) => x.points.length > 1).map((x) => {
      const t = key.get(x.nom)!;
      return { k: t.k, genre: "sentier" as const, etat: etatOf(x.statut), d: pathOf(x.points), href: t.slug ? `/sentiers/${t.slug}` : "/sentiers", nom: x.nom };
    }),
  ].filter((l) => l.d);
  return {
    ...(hauts ? { hauts } : {}),
    randonnees,
    secteurs,
    lignes,
    fermes: items.filter((t) => t.etat === "fermé").length,
    suivis: items.length,
    carte_mise_a_jour: carte.mise_a_jour,
    carte_lue: read.fetchedAt.toISOString(),
    sources: credits([traces.SOURCES.osm, onf.SOURCE, traces.SOURCES.ign, ...(fires ? [feux.SOURCE] : [])]),
    ...(fires ? { feux: { detections: fires.detections, satellites: fires.satellites } } : {}),
  };
}

// ---------------------------------------------------------------- a trail's or a hike's page

const PROFILE_MAX = 400;

/** The altitude every so often along the pieces, end to end, for the profile: a few hundred points at most. */
export function profileOf(pieces: traces.Point[][]): { km: number; ele: number }[] {
  const out: { km: number; ele: number }[] = [];
  let km = 0;
  for (const p of pieces) {
    for (let i = 0; i < p.length; i++) {
      if (i) km += distanceKm(p[i - 1].lon, p[i - 1].lat, p[i].lon, p[i].lat);
      if (p[i].ele != null) out.push({ km: Math.round(km * 1000) / 1000, ele: p[i].ele! });
    }
  }
  const every = Math.ceil(out.length / PROFILE_MAX);
  return out.filter((_, i) => i % every === 0 || i === out.length - 1);
}

const ETAT_CLASS: Record<string, string> = { ouvert: "ouvert", fermé: "ferme" };
const lineOf = (points: traces.Point[], etat: string) => ({ etat: ETAT_CLASS[etat] ?? "inconnu", points: points.map((x) => [x.lon, x.lat] as [number, number]) });

/**
 * How much of a trace's length is closed, from 0 to 1: `ferme` tells each of its segments. `m`: the metres closed besides,
 * under another trail's name. Missing when nothing is.
 */
function partFermee(pieces: traces.Point[][], ferme: (piece: number, a: traces.Point, b: traces.Point) => boolean, m = 0): { part_fermee?: number } {
  let total = 0, shut = m / 1000;
  pieces.forEach((p, k) => p.forEach((b, i) => {
    if (!i) return;
    const km = distanceKm(p[i - 1].lon, p[i - 1].lat, b.lon, b.lat);
    total += km;
    if (ferme(k, p[i - 1], b)) shut += km;
  }));
  return shut && total ? { part_fermee: Math.min(1, Math.round((shut / total) * 1000) / 1000) } : {};
}

export interface TraceAnswer {
  nom: string;
  slug: string;
  /** « sentier » for an ONF trail, « randonnee » for a hike of OpenStreetMap. */
  genre: "sentier" | "randonnee";
  km: number;
  dplus?: number;
  dmoins?: number;
  alt_min?: number;
  alt_max?: number;
  boucle?: boolean;
  /** The state, in a sentence. */
  etat: string;
  ferme: boolean;
  /** The part of its length closed, from 0 to 1 (partFermee); missing when nothing is. */
  part_fermee?: number;
  /** `par`: another trail's closed section drawn on this one (onf.avecRecouvrements), over `m` metres. */
  troncons: { sentier?: string; etat: string; cause?: string; precision?: string; page?: string; par?: { nom: string; m: number }; a_savoir?: string }[];
  /** What the map gives no state for, of a trail it says open elsewhere. */
  reste?: onf.Reste;
  /** Of `randonnees`, the slugs of those cut when the trail is closed on a part only; missing when it cuts them all. */
  coupees?: string[];
  /** No single course: its communes are in no order. */
  sans_ordre?: true;
  lignes: ReturnType<typeof lineOf>[];
  profil: { km: number; ele: number }[];
  /**
   * Why its climb, descent and profile are not said (tools/parcours.ts reliefOf): a trace broken by a gap, a jump or a
   * kilometre too steep. Its figures and its profile are then left out, never said wrong.
   */
  profil_casse?: Relief["casse"];
  /** A hike's figures and profile leave out a variant (tools/parcours.ts partielDit): the sentence that says so. */
  profil_partiel?: string;
  /** What an ONF trail's figures count or leave out (tools/marche.ts chiffresDits). */
  chiffres_dits?: string;
  /** The other trace: the hikes an ONF trail is part of, or nothing. */
  randonnees: { nom: string; slug: string }[];
  /** A hike's ONF trails closed now, and those whose state is not known. */
  fermes: { sentier: string; cause?: string; precision?: string; page?: string }[];
  inconnus: { sentier: string; page?: string }[];
  /** A hike's start, for « Y aller »: only when the ONF's map was read and nothing on the way is closed. */
  depart?: { lat: number; lon: number };
  /** The forest roads closed to traffic near a hike's start (ROAD_NEAR_M), and when the ONF's map was read. */
  routes_fermees?: { routes: { route: string; cause?: string }[]; lu: string };
  /** An ONF trail its map of the day no longer lists: said instead of a state (tools/sentiers.ts horsCarte). */
  hors_carte?: HorsCarte;
  /** When the ONF last edited its map (ISO), for the line under the trace's map; missing when it was not read. */
  carte_mise_a_jour?: string;
  /** When rundata.re read the ONF's map (ISO), said beside the map's own date: « relue le 04/11 à 14:05 ». */
  carte_lue?: string;
  sources: Credit[];
  /** « Le parcours en détail » (web/parcours.ts); missing from a copy built before it. */
  parcours?: Parcours;
}

/**
 * A forest road closed to traffic this close to a hike's start (metres) takes « Y aller » away: it may be the way there.
 * Above the ONF map's generalisation (0.001°, about 100 m): on 30/10/2026, 14 of the 41 starts lay this close to a forest
 * road, none to a closed one.
 */
export const ROAD_NEAR_M = 300;

export { toLineM } from "../geo.js";

/** An open trail's state in its copy; the page adds the map's date (web/domains.ts, tracePage). */
export const OUVERT_ONF = "Ouvert d'après l'ONF";
/** The same for a trail open on a part only: the page links the map at its end. */
export const OUVERT_PARTIE_ONF = `${onf.majuscule(onf.OUVERT_EN_PARTIE)}, d'après l'ONF`;
/** « la carte de l'ONF du 24/11 », from a trail's sentence off the map (horsCarte). */
const HORS_CARTE = (h: HorsCarte) => /la carte de l'ONF(?: du \d\d\/\d\d)?/.exec(h.texte)![0];

/**
 * A trail neither open nor closed on the ONF's map whose section still carries a notice there (« Fermé le 02/06/26 »
 * beside « hors gestion ONF »): the notice in the state, quoted, so that the lead and the preview do not say « état non
 * connu » under a line that says « Fermé ».
 */
export function noticeOf(troncons: { cause?: string; info?: string }[]): string | undefined {
  const x = troncons.find((t) => t.cause || t.info);
  const said = x && [x.cause, x.info].filter((v): v is string => !!v).join(" · ");
  return said ? `Hors gestion ONF\u00a0; sur la carte de l'ONF\u00a0: ${entreGuillemets(said)}` : undefined;
}

/**
 * The figures of a trace: from its relief when its altitudes were read (the series of its profile, so that climb minus
 * descent is its arrival minus its start), none when that series is broken, else those of the bundle.
 */
function chiffres(bundle: { dplus?: number; dmoins?: number; alt_min?: number; alt_max?: number }, relief: Relief | undefined) {
  if (!relief) return { dplus: bundle.dplus, dmoins: bundle.dmoins, alt_min: bundle.alt_min, alt_max: bundle.alt_max };
  // No single walk: no climb, its altitudes still true.
  if (relief.casse === "parcours") return { profil_casse: relief.casse, alt_min: relief.alt_min, alt_max: relief.alt_max };
  if (relief.casse) return { profil_casse: relief.casse };
  return { dplus: relief.dplus, dmoins: relief.dmoins, alt_min: relief.alt_min, alt_max: relief.alt_max };
}

const dits = (t: traces.SentierStats, c: { dplus?: number }) => { const s = chiffresDits({ cas: t.cas, dplus: c.dplus }); return { ...(s && { chiffres_dits: s }), ...((t.cas === "boucle" || t.cas === "reseau") && { sans_ordre: true as const }) }; };

/** A trace's points for its surroundings (tools/parcours.ts), with their altitude. */
export const ptsOf = (pieces: traces.Point[][]): Pt[][] => pieces.map((x) => x.map((y): Pt => (y.ele != null ? [y.lon, y.lat, y.ele] : [y.lon, y.lat])));

/** Where a closed section of another trail lies on the trail `nom` (src/traces/recouvrements.ts). */
const recouvrementDe = (x: Recouvert, nom: string) => recouvrements.find((r) => r.sur === nom && r.par === x.par.nom && r.m === x.par.m);
const pointsDe = (x: Recouvert, nom: string): traces.Point[] => (recouvrementDe(x, nom)?.points ?? []).map(([lon, lat]) => ({ lon, lat }));
const coupees = (nom: string, xs: Recouvert[]) => hikesThrough(nom).filter((h) => xs.some((x) => recouvrementDe(x, nom)?.suivi.includes(h.slug))).map((h) => h.slug);

/** Without the map's index: a trail with a section without a state, or on which another trail is drawn, is not said open all along. */
const douteux = (nom: string, troncons: traces.TraceOnf["troncons"]) => troncons.some((x) => x.statut !== "ouvert") || recouvrements.some((r) => r.sur === nom);

/** An ONF trail: its line and state read from the ONF, its altitudes from the IGN. */
export async function buildTrail(cache: Cache, t: { nom: string } & traces.SentierStats, now = new Date()): Promise<TraceAnswer> {
  // Of the whole map only its index (tools/sentiers.ts `repere`): its date, and whether this trail is still on it. Its
  // trail is read on its own.
  const [got, read] = await Promise.all([traces.traceOnf(cache, t).then((x) => x.value, (err: unknown) => err), repere(cache).catch(() => null)]);
  const carte = read?.value;
  // Off the map of the day: neither open nor closed, its kept trace drawn without a state (tools/sentiers.ts horsCarte).
  const hors = carte?.hors[t.nom];
  // Not found on the map nor by its name: the error, as before, for a trail the map still lists.
  if (got instanceof Error && !hors) throw got;
  const tr = got instanceof Error ? null : (got as traces.TraceOnf);
  if (hors) {
    const ordre = tr ? marcheOnf(t, tr.troncons) : undefined;
    const pieces = ordre ? ordre.troncons.map((x) => x.points) : [];
    const m = traces.measure(pieces);
    const c = chiffres({ dplus: t.dplus ?? m.dplus, dmoins: t.dmoins ?? m.dmoins, alt_min: t.alt_min ?? m.alt_min, alt_max: t.alt_max ?? m.alt_max }, ordre?.relief);
    return {
      nom: t.nom,
      slug: t.slug,
      genre: "sentier",
      km: t.km || m.km,
      ...c,
      etat: `Plus sur ${HORS_CARTE(hors)}\u00a0: état non connu`,
      ferme: false,
      troncons: [],
      lignes: pieces.map((x) => lineOf(x, "inconnu")),
      ...dits(t, c),
      profil: ordre && !c.profil_casse ? profileOf(ordre.pieces) : [],
      randonnees: hikesThrough(t.nom),
      fermes: [],
      inconnus: [],
      hors_carte: hors,
      carte_mise_a_jour: carte?.mise_a_jour,
      carte_lue: carte?.lue,
      sources: credits([onf.SOURCE, traces.SOURCES.ign]),
      parcours: parcoursOf(ptsOf(pieces), t.nom, t.slug, carte),
    };
  }
  if (!tr) throw new Error(`trace absente : ${t.nom}`);
  const ordre = marcheOnf(t, tr.troncons);
  const pieces = ordre.troncons.map((x) => x.points);
  const m = traces.measure(pieces);
  const c = chiffres({ dplus: t.dplus ?? m.dplus, dmoins: t.dmoins ?? m.dmoins, alt_min: t.alt_min ?? m.alt_min, alt_max: t.alt_max ?? m.alt_max }, ordre.relief);
  const recouverts = carte?.recouverts?.[t.slug] ?? [];
  const reste = carte?.restes?.[t.slug];
  const shut: { cause?: string; info?: string }[] = [...tr.troncons.filter((x) => x.statut === "fermé"), ...recouverts];
  const open = onf.enPartieFerme([...tr.troncons, ...recouverts.map((x) => ({ statut: "fermé", par: x.par }))]) || tr.troncons.some((x) => x.statut === "ouvert");
  // Sections without a state all drawn on the open or closed ones (Sentier du Grand Bord): nothing of the trail lacks one.
  const connus = tr.troncons.filter((x) => x.statut === "ouvert" || x.statut === "fermé");
  const couvert = !!carte?.restes && !reste && connus.some((x) => x.statut === "ouvert");
  const states = [...new Map((couvert ? connus : tr.troncons).map((x) => [`${x.statut}|${x.cause ?? ""}`, { etat: x.statut, cause: x.cause, precision: x.info }])).values()];
  return {
    nom: t.nom,
    slug: t.slug,
    genre: "sentier",
    km: t.km || m.km,
    ...c,
    etat: shut.length
      ? onf.nuance(shut[0], now) ? `${onf.motifs(shut[0], now).join(" · ")}${open ? ", en partie" : ""}` : closedState(shut[0].cause, shut[0].info, open)
      : open ? (reste || (!carte && douteux(t.nom, tr.troncons)) ? OUVERT_PARTIE_ONF : OUVERT_ONF) : noticeOf(tr.troncons) ?? (tr.troncons.some((x) => x.statut === "hors gestion ONF") ? "Hors gestion ONF : état non connu" : "État non connu"),
    ...(reste && { reste }),
    ferme: shut.length > 0,
    ...partFermee(pieces, (k) => ordre.troncons[k].statut === "fermé", recouverts.reduce((s, x) => s + (x.par.m ?? 0), 0)),
    troncons: [...states, ...recouverts.map((x) => {
      const slug = traces.SENTIERS[x.par.nom]?.slug;
      return { sentier: x.par.nom, etat: "fermé", cause: x.cause, precision: x.info, ...(slug && { page: `/sentiers/${slug}` }), par: x.par };
    })],
    // Closed under another name only: the hikes that follow that stretch, or that closed trail.
    ...(recouverts.length && !tr.troncons.some((x) => x.statut === "fermé") && { coupees: coupees(t.nom, recouverts) }),
    // The closed stretch over the trail's own line.
    lignes: [...ordre.troncons.filter((x) => !couvert || x.statut === "ouvert" || x.statut === "fermé").map((x) => lineOf(x.points, x.statut)), ...recouverts.map((x) => lineOf(pointsDe(x, t.nom), "fermé"))],
    ...dits(t, c),
    profil: c.profil_casse ? [] : profileOf(ordre.pieces),
    randonnees: hikesThrough(t.nom),
    fermes: [],
    inconnus: [],
    carte_mise_a_jour: carte?.mise_a_jour,
    carte_lue: carte?.lue,
    sources: credits([onf.SOURCE, traces.SOURCES.ign]),
    parcours: parcoursOf(ptsOf(pieces), t.nom, t.slug, carte),
  };
}

/** A hike of OpenStreetMap, from the bundle; the state of the ONF trails it follows, live. */
export async function buildRoute(cache: Cache, r: traces.Randonnee, now = new Date()): Promise<TraceAnswer> {
  const read = await onf.carte(cache, now).catch(() => null);
  const carte = read?.value ?? null;
  const row = carte ? routeRow(r, carte, now) : null;
  const pieces = traces.routePieces(r);
  // Its profile, its figures and its start follow its main trace, in the order one walks it (tools/parcours.ts).
  const principal = traceRandonnee(r).principal;
  const c = chiffresRandonnee(r);
  const slugOf = (nom: string) => traces.SENTIERS[nom]?.slug;
  const troncons = (row?.troncons_onf ?? r.sentiers_onf.map((sentier) => ({ sentier, etat: "inconnu" as const, cause: undefined, precision: undefined })))
    .map((x) => ({ sentier: x.sentier, etat: x.etat as string, cause: x.cause, precision: x.precision, ...("a_savoir" in x && x.a_savoir ? { a_savoir: x.a_savoir } : {}), page: slugOf(x.sentier) && `/sentiers/${slugOf(x.sentier)}` }));
  const fermes = troncons.filter((x) => x.etat === "fermé");
  // « Y aller » to the start (the white dot of the map): never without the ONF's map, past a closed trail or by a
  // closed forest road.
  const start = principal[0]?.[0];
  const roads = start && carte ? carte.routes.filter((x) => /interdit/i.test(x.circulation) && toLineM(start.lon, start.lat, x.points) <= ROAD_NEAR_M) : [];
  // The closed stretches are cut from the hike's own pieces (traces.portionsOf): the same points.
  const portions = fermes.flatMap((f) => traces.portionsOf(r, f.sentier, pieces));
  const closed = new Set(portions.flatMap((p) => p.slice(1).map((b, i) => `${p[i].lon},${p[i].lat},${b.lon},${b.lat}`)));
  return {
    nom: r.nom,
    slug: r.slug,
    genre: "randonnee",
    km: kmRandonnee(r),
    ...c,
    boucle: r.boucle,
    etat: row ? row.etat.charAt(0).toUpperCase() + row.etat.slice(1) : "État des sentiers de l'ONF indisponible pour le moment",
    ferme: !!row?.troncons_onf?.some((x) => x.etat === "fermé"),
    ...partFermee(pieces, (_, a, b) => closed.has(`${a.lon},${a.lat},${b.lon},${b.lat}`)),
    troncons,
    // The hike in one colour, its stretches on a closed trail over it in red.
    lignes: [
      ...pieces.map((p) => ({ etat: "", points: p.map((x) => [x.lon, x.lat] as [number, number]) })),
      ...portions.map((p) => lineOf(p, "fermé")),
    ],
    profil: c.profil_casse ? [] : profileOf(principal),
    randonnees: [],
    fermes: fermes.map(({ sentier, cause, precision, page }) => ({ sentier, cause, precision, page })),
    inconnus: troncons.filter((x) => x.etat !== "fermé" && x.etat !== "ouvert").map(({ sentier, page }) => ({ sentier: sentier!, page })),
    depart: start && row && !fermes.length && !roads.length ? { lat: start.lat, lon: start.lon } : undefined,
    routes_fermees: read && roads.length && !fermes.length
      ? { routes: roads.map((x) => ({ route: x.nom, cause: x.cause })), lu: sportDay(new Date(read.fetchedAt.getTime() + 4 * 3600_000).toISOString().slice(0, 16)) }
      : undefined,
    carte_mise_a_jour: carte?.mise_a_jour,
    carte_lue: read?.fetchedAt.toISOString(),
    sources: credits([traces.SOURCES.osm, onf.SOURCE, traces.SOURCES.ign]),
    parcours: parcoursOf(ptsOf(pieces), r.nom),
  };
}

const stamp = (now: Date) => {
  const l = new Date(now.getTime() + 4 * 3600_000).toISOString();
  return `${l.slice(8, 10)}/${l.slice(5, 7)}/${l.slice(0, 4)} à ${l.slice(11, 16)}`;
};
const figures = (x: { km: number; dplus?: number; dmoins?: number }) =>
  `${x.km ? `${String(x.km).replace(".", ",")} km` : "longueur non connue"}${x.dplus != null ? `, dénivelé +${x.dplus} m / -${x.dmoins ?? 0} m` : ""}`;

// A cause the ONF opens with the state itself (« Fermé suite aux éboulis… », « Danger Fermé suite… »).
const SAID_SHUT = /^(Danger )?Fermée?(?: (.*))?$/i;

/**
 * A closed trail's state as its page and preview open with it: « Fermé : cause (info) », « En partie fermé : … » when
 * some of it is open. A cause that already says « Fermé » is not told twice: « Fermé suite aux éboulis… », « Fermé :
 * danger, suite aux éboulis… ».
 */
export function closedState(cause: string | undefined, info: string | undefined, partial: boolean): string {
  const head = partial ? "En partie fermé" : "Fermé";
  const m = cause?.match(SAID_SHUT);
  const said = !cause ? head : !m ? `${head} : ${cause}` : m[1] ? `${head} : danger${m[2] ? `, ${m[2]}` : ""}` : m[2] ? `${head} ${m[2]}` : head;
  return `${said}${info ? ` (${info})` : ""}`;
}

/** An ONF trail's GPX: its state when downloaded in the description, the ONF as author. */
export async function trailGpx(cache: Cache, origin: string, t: { nom: string } & traces.SentierStats, now = new Date()): Promise<string> {
  const [{ value: tr }, carte] = await Promise.all([traces.traceOnf(cache, t), repere(cache).catch(() => null)]);
  const recouverts = carte?.value.recouverts?.[t.slug] ?? [];
  // The sections and the figures of the page: in the order one walks them, the figures of their relief.
  const ordre = marcheOnf(t, tr.troncons);
  const shut = ordre.troncons.filter((x) => x.statut === "fermé");
  const etat = shut.length
    ? onf.nuance(shut[0], now) ? onf.motifs(shut[0], now).join(" · ") : `FERMÉ${shut[0].cause ? ` (${shut[0].cause})` : ""}${shut[0].info ? `, ${shut[0].info}` : ""}`
    : recouverts.length ? `EN PARTIE FERMÉ. ${recouverts.map(onf.recouvertDit).join(" ").replace(/\.$/, "")}`
    : tr.troncons.some((x) => x.statut === "ouvert") ? (carte?.value.restes?.[t.slug] || (!carte && douteux(t.nom, tr.troncons)) ? onf.OUVERT_EN_PARTIE : "ouvert") : `${tr.troncons.some((x) => x.statut === "hors gestion ONF") ? "hors gestion ONF, " : ""}état non connu`;
  return traces.gpx({
    nom: t.nom,
    description: `${t.nom}, sentier de l'ONF à La Réunion : ${figures({ km: t.km, ...chiffres(t, ordre.relief) })}. État d'après la carte de l'ONF le ${stamp(now)} : ${etat}. ` +
      "Trace : ONF La Réunion. Altitudes : IGN, RGE ALTI (Licence Ouverte). Un sentier fermé est interdit\u00a0; vérifier son état et la vigilance météo avant de partir.",
    page: `${origin}/sentiers/${t.slug}`,
    auteur: "ONF La Réunion",
    pieces: ordre.troncons.map((x) => x.points),
    waypoints: [
      ...shut.map((x) => closedPoint(t.nom, x.cause, x.info, x.points[0], now)),
      ...recouverts.map((x) => closedPoint(x.par.nom, x.cause, x.info, pointsDe(x, t.nom)[0], now)),
    ],
    now,
  });
}

/** Where a closed trail starts, as a GPX waypoint: its name says it in the hiker's GPS app. */
function closedPoint(nom: string, cause: string | undefined, info: string | undefined, at: traces.Point, now: Date): traces.Waypoint {
  return {
    lon: at.lon,
    lat: at.lat,
    ele: at.ele,
    nom: `FERMÉ : ${nom}${cause ? ` – ${cause}` : ""}`,
    // Open on weekends by its notice: said so, without « interdit », which a Saturday would make wrong. Past the
    // notice's last day, the notice is quoted and « interdit » is back.
    description: onf.ouvertWeekEnd({ cause, info }, now)
      ? `${onf.motifs({ cause, info }, now).join(" · ")}.`
      : onf.nuance({ cause, info }, now)
        ? `${onf.motifs({ cause, info }, now).join(" · ")}. S'y engager est interdit.`
        : `Sentier fermé d'après la carte de l'ONF${cause ? ` : ${cause}` : ""}${info ? ` (${info})` : ""}. S'y engager est interdit.`,
  };
}

/** Where the hike enters one of its ONF trails: its first stretch along it, or else its point nearest that trail. */
function entry(r: traces.Randonnee, pieces: traces.Point[][], nom: string, carte: onf.Carte): traces.Point | undefined {
  const first = traces.portionsOf(r, nom, pieces)[0]?.[0];
  if (first) return first;
  const line = carte.sentiers.filter((s) => s.nom === nom).flatMap((s) => s.points);
  let best: traces.Point | undefined;
  let min = Infinity;
  for (const p of pieces.flat()) {
    for (const [lon, lat] of line) {
      const d = distanceKm(p.lon, p.lat, lon, lat);
      if (d < min) [best, min] = [p, d];
    }
  }
  return best;
}

/** A hike's GPX, from the bundle: OpenStreetMap as author (ODbL), the ONF trails' state when downloaded, a waypoint where each closed one starts. */
export async function routeGpx(cache: Cache, origin: string, r: traces.Randonnee, now = new Date()): Promise<string> {
  const carte = await onf.carte(cache, now).then((c) => c.value).catch(() => null);
  const row = carte ? routeRow(r, carte, now) : null;
  const etat = row ? row.etat : "état des sentiers de l'ONF indisponible au téléchargement";
  // Every piece but one lying on another (Sentier du Trou de Fer, 550 m): a variant stays, the hike's own.
  const doublons = traceRandonnee(r).doublons;
  const all = traces.routePieces(r);
  const pieces = all.filter((_, k) => !doublons.includes(k));
  const waypoints = (row?.troncons_onf ?? []).filter((t) => t.etat === "fermé").flatMap((t) => {
    // Its portions point into the bundle's pieces, all of them.
    const at = entry(r, all, t.sentier, carte!);
    return at ? [closedPoint(t.sentier, t.cause, t.precision, at, now)] : [];
  });
  return traces.gpx({
    nom: r.nom,
    description: `${r.nom}, itinéraire de randonnée à La Réunion : ${figures({ km: kmRandonnee(r), ...chiffresRandonnee(r) })}${r.boucle ? ", en boucle" : ""}. Sentiers de l'ONF le ${stamp(now)} : ${etat}. ` +
      "Itinéraire © les contributeurs d'OpenStreetMap (ODbL). Altitudes : IGN, RGE ALTI (Licence Ouverte). Un sentier fermé est interdit\u00a0; vérifier son état et la vigilance météo avant de partir.",
    page: `${origin}/randonnees/${r.slug}`,
    auteur: "© les contributeurs d'OpenStreetMap",
    licence: "https://opendatacommons.org/licenses/odbl/1-0/",
    pieces,
    waypoints,
    now,
  });
}

export interface SecheresseAnswer {
  resume: string;
  communes: { commune: string; eau_du_robinet?: string; rivieres_et_sources?: string; nappes?: string; vigieau_differe?: { ressource: string; arrete: string; vigieau: string }[] }[];
  arrete_du?: string;
  /** The order the levels are from, when VigiEau still serves an older one or gives other levels (tools/secheresse.ts `enVigueur`). */
  arrete?: { numero: string; signe_le?: string; en_vigueur_depuis?: string; publie: string; lien: string; remplace: string };
  /** VigiEau still serves the order this one replaced: said with its date. */
  vigieau?: string;
  /** A newer drought order seen in the prefecture's recueil, not taken into account yet (tools/secheresse.ts `plusRecent`). */
  arrete_plus_recent?: PlusRecent;
  echelle: string;
  a_savoir: string;
  sources: Credit[];
  /** What a private person may not do at each level of the tap water, from one commune at that level. */
  interdits: { niveau: string; communes: string[]; restrictions: { usage: string; restriction: string }[] }[];
}

/** The island's overview, plus what each level forbids to a private person. */
export async function buildSecheresse(cache: Cache, now = new Date()): Promise<SecheresseAnswer> {
  void now;
  const a = needed<Omit<SecheresseAnswer, "interdits">>(await restrictionsEau(cache, undefined), "sécheresse");
  const levels = [...new Set(a.communes.map((c) => c.eau_du_robinet).filter((x): x is string => !!x))];
  const interdits = [];
  for (const niveau of levels) {
    const communes = a.communes.filter((c) => c.eau_du_robinet === niveau).map((c) => c.commune);
    const one = needed<{ restrictions_eau_du_robinet?: { usage: string; restriction: string }[] }>(await restrictionsEau(cache, communes[0]), "sécheresse");
    interdits.push({ niveau, communes, restrictions: one.restrictions_eau_du_robinet ?? [] });
  }
  return { ...a, interdits };
}

/** When the notices of a coupures copy were read: the read it was built from, not the copy's own hour (24/11/2026). */
/** `site`: a commune's site of notices, read at its own hour (Saint-Joseph's feed): that hour. */
export const lusLe = (c: { value: CoupuresAnswer; fetchedAt: Date | string }, site?: string) => (site && c.value.avis_lus_le_par_site?.[site]) || c.value.avis_lus_le || c.fetchedAt;

export interface CoupuresAnswer {
  resume: string;
  ne_pas_boire?: string[];
  avis: ReturnType<typeof noticeRow>[];
  /** The feeds that did not answer at the last read (tools/coupures.ts). */
  injoignable?: FluxMuet[];
  /** When the notices were read (ISO), which the copy may postdate. Absent from a copy built before 24/11/2026. */
  avis_lus_le?: string;
  /** The sites read at their own hour (ISO), not with the others: Saint-Joseph's feed, read with its news. */
  avis_lus_le_par_site?: Record<string, string>;
  couverture: string;
  a_savoir: string;
  sources: Credit[];
  communes_suivies: string[];
  /**
   * For each commune a notice names, its DERNIERS_AVIS latest, past ones too, as long as their feed still lists them:
   * for the commune's page (web/coupures.ts). Absent from a copy built before 14/11/2026.
   */
  derniers_avis?: Record<string, DernierAvis[]>;
  /** For each commune in derniers_avis, the publication of the oldest notice its feeds still list: the page says from when they go back. */
  plus_ancien_avis?: Record<string, string>;
  /** Sainte-Suzanne's orders allowing runéo's works (providers/arretes-travaux.ts), for its page; absent before 20/11/2026 or when never read. */
  arretes_sainte_suzanne?: BlocArretes;
}

/** A commune's notice, in force or past: when it was published, by whom, and its link. */
export interface DernierAvis {
  publie: string;
  /** Its day only is known (La Créole): no time told. */
  jour?: true;
  titre: string;
  distributeur: string;
  lien?: string;
}

export const DERNIERS_AVIS = 5;

export async function buildCoupures(cache: Cache, now = new Date()): Promise<CoupuresAnswer> {
  const a = needed<Omit<CoupuresAnswer, "communes_suivies">>(await coupuresEau(cache, undefined, now, true), "coupures");
  // Sainte-Suzanne's orders allowing runéo's works: one request, read every 30 minutes at most.
  const arretes = await blocArretes(cache, now);
  // The feeds' read the tool has just made, from memory: no request more.
  const derniers: Record<string, DernierAvis[]> = {};
  const oldest: Record<string, string> = {};
  try {
    for (const n of (await avisEau(cache)).value) {
      for (const c of n.communes) {
        if (!oldest[c] || Date.parse(n.publie) < Date.parse(oldest[c])) oldest[c] = n.publie;
        const list = (derniers[c] ??= []);
        if (list.length < DERNIERS_AVIS) list.push({ publie: n.publie, ...(n.jour ? { jour: true as const } : {}), titre: n.titre, distributeur: n.distributeur, ...(n.lien ? { lien: n.lien } : {}) });
      }
    }
  } catch {
    // The tool's answer stands without them: the page then shows the notices in force only.
    return { ...a, communes_suivies: lues(now), ...(arretes && { arretes_sainte_suzanne: arretes }) };
  }
  return { ...a, communes_suivies: lues(now), derniers_avis: derniers, plus_ancien_avis: oldest, ...(arretes && { arretes_sainte_suzanne: arretes }) };
}

export type { CourantAnswer };
/**
 * The power cuts relayed by the mairies: only the scheduled event builds it, into KV (web/partagees.ts). A question
 * builds it only where there is no copy (tools/resume.ts `cron`), once for all (cache.ts `claim`): it reads the mairies.
 * The notices kept from the copy before are judged young at `now`, the build's hour, never the clock's.
 */
export const buildCourant = async (cache?: Cache, now = new Date()): Promise<CourantAnswer> => {
  if (cache && !isScheduled() && !(await cache.claim("web:courant"))) throw new Error("web:courant : lecture déjà en cours ailleurs, pas de copie à servir");
  return courantCopy(cache && (await cache.peek<CourantAnswer>("web:courant").catch(() => undefined)), now);
};

export interface SportAnswer {
  resume: string;
  a_venir?: SportRow[];
  /** When `a_venir` lists only the first: how many there are. */
  a_venir_en_tout?: number;
  /** And the sports of all of them. */
  sports_a_venir?: string[];
  resultats?: SportRow[];
  /** When `resultats` lists only the most recent: how many there are, said on the page as by the tool. */
  resultats_en_tout?: number;
  /** The days the answer covers, its results from `du`. */
  periode?: { du: string; au: string };
  indisponible?: string[];
  non_couvert: string;
  sources: Credit[];
  classements: { competition: string; lignes: sportSource.Rang[]; lien: string; muet?: { texte: string; site: string } }[];
  /** The competitions whose page did not answer (tools/injoignable.ts). */
  injoignable?: { competition: string; texte: string; site: string }[];
  /** The volley championships' calendar and standings unavailable, why and the last read (tools/sport.ts `volleyIndisponible`). */
  volley_indisponible?: string;
  /** The LSAR's calendar of the year not published yet (tools/sport.ts `calendrierAutoAttendu`). */
  calendrier_auto?: string;
  grand_raid?: ReturnType<typeof grandRaidRow>;
  programmes_communes?: { type: string; commune?: string; titre: string; dates: string; lien: string; source: string; publie_par: string; lu_le: string }[];
  programmes_a_savoir?: string;
}

/** The tool's answer for the whole island, with the standings and the last Grand Raid, which it gives only when asked. */
export async function buildSport(cache: Cache, now = new Date()): Promise<SportAnswer> {
  const a = needed<Omit<SportAnswer, "classements" | "grand_raid">>(await sportTool(cache, undefined, undefined, undefined, now), "sport");
  const [hb, vb, gr] = await Promise.all([
    sportSource.championnats(cache, "handball").catch(() => undefined),
    sportSource.championnats(cache, "volley").catch(() => undefined),
    sportSource.grandRaid(cache, now).catch(() => undefined),
  ]);
  const classements = [...(hb?.value ?? []), ...(vb?.value ?? [])].map((c) => {
    const competition = `${c.sport === "handball" ? "Handball" : "Volley-ball"}, ${c.nom}`;
    const muet = c.muet ? a.injoignable?.find((x) => x.competition.toLowerCase() === competition.toLowerCase()) : undefined;
    return { competition, lignes: c.classement, lien: c.lien, ...(muet && { muet: { texte: muet.texte, site: muet.site } }) };
  });
  // The page says Réunion La 1ère's and the sports sites not read apart, under its sources (tools/non-repris.ts).
  const { non_repris: _n, ...rest } = a as typeof a & { non_repris?: string };
  return { ...rest, classements, grand_raid: gr ? grandRaidRow(gr.value) : undefined };
}

export interface CyclonesAnswer {
  resume: string;
  alerte_cyclonique?: string;
  /** The alert read from the vigilance's last copy: the time of that read (tools/vigilance.ts `lectureGardee`). */
  lecture_alerte?: string;
  /** The prefecture's cyclone section or the prefecture itself not answering: a decision may be missing (tools/cyclones.ts). */
  injoignable?: string;
  vie_quotidienne?: string;
  ecoles?: ReturnType<typeof ecolesBlock>;
  systemes_actifs?: ReturnType<typeof activeRow>[];
  /** While GDACS has none: the systems the RSMC follows, from its bulletins (providers/cmrs-trace.ts). */
  suivi_cmrs?: ReturnType<typeof suiviRow>[];
  carte_officielle?: ReturnType<typeof carteOfficielle>;
  /** The page's own: what to show of the RSMC's map (providers/cmrs-carte.ts), while a system is active or followed by the RSMC. */
  carte?: cmrs.Carte;
  /** The page's own: the path travelled by each active system, from the RSMC's bulletins, once Météo-France agrees (providers/cmrs-trace.ts). */
  parcours?: cmrsTrace.Parcours[];
  /** Absent while GDACS's list was never read: the page is then built from the RSMC's bulletins alone (`buildCyclones`). */
  saison_en_cours?: { nom: string; systemes: ReturnType<typeof seasonRow>[] };
  saison_precedente?: { nom: string; systemes: ReturnType<typeof seasonRow>[] };
  a_savoir: string;
  phases_alerte: string;
  saison: string;
  /** « Consulter le site officiel de Météo-France : https://meteofrance.re/fr/cyclone ». */
  officiel: string;
  consulter: Record<string, string>;
  sources: Credit[];
}

/** The last 30 days at six stations, one per climate of the island, against their normal. */
export interface HistoriqueAnswer {
  resume: string;
  /** The records of its stations of reference, for /meteo's block « Records » (tools/historique.ts). */
  records_reference?: RecordsReference[];
  /** The records of the stations of reference not read (the archive did not answer): /meteo says so. */
  records_non_lus?: true;
  /** Yesterday's hours at Saint-Denis not read (the hourly archive did not answer): /historique says so. */
  heures_non_lues?: true;
  periode: { du: string; au: string; jours: number };
  stations: {
    zone: string;
    station: string;
    altitude_m: number;
    lon: number;
    lat: number;
    pluie?: { total_mm: number; jours_de_pluie: number; jours_mesures?: number; jours_periode?: number; normale_mm?: number; rapport_a_la_normale?: string; jour_le_plus_pluvieux?: { date: string; mm: number } };
    temperatures?: { maximales_moyenne?: number; maximales_normale?: number; minimales_moyenne?: number; minimales_normale?: number; jours_mesures_maximales?: number; jours_mesures_minimales?: number; jours_periode?: number; jour_le_plus_chaud?: { date: string; tx: number } };
    ensoleillement?: { heures_par_jour?: number; normale_heures_par_jour?: number; jours_gris: number; jours_ensoleilles: number; jours_mesures: number; jours_mesures_heures?: number; jours_periode?: number };
    /** Each day of the period, oldest first, for the charts: a field without a measure that day is left out. */
    jours?: { date: string; pluie_mm?: number; tmin?: number; tmax?: number; soleil_h?: number; soleil_pct?: number }[];
    /** The normal of each day, 1991-2020 (tools/historique.ts, dailyNormals). */
    normale_jour?: { pluie_mm?: number[]; tmax?: number[]; tmin?: number[]; soleil_h?: number[] };
  }[];
  a_savoir: string[];
  /** Météo-France's monthly climate bulletins, linked the same on the page and in the tool (tools/historique.ts). */
  bulletin_climatique?: Bulletins;
  sources: Credit[];
  /** Yesterday and last night hour by hour at Saint-Denis, when the hourly archive answers. */
  heures?: HourlyAnswer;
}

export interface HourlyAnswer {
  resume: string;
  avertissements?: string[];
  heure_par_heure: {
    stations: { station: string; mesure: string }[];
    heures: { heure: string; pluie_mm?: number; temperature?: number; vent_kmh?: number; vent_de?: string; rafale_kmh?: number; soleil_min?: number }[];
  };
}

const HOURLY_PLACE = "Saint-Denis";

export async function buildHistorique(cache: Cache, now = new Date()): Promise<HistoriqueAnswer> {
  const d = needed<HistoriqueAnswer>(await historiqueMeteo(cache, undefined, { series: true }, now), "historique");
  const day = (t: number) => new Date(t + 4 * 3600_000).toISOString().slice(0, 10);
  try {
    // The page shows no UV index: the one measured at Moufia, in KV, is not read for it.
    const h = answer<HourlyAnswer>(await historiqueMeteo(cache, HOURLY_PLACE, { du: day(now.getTime() - 86_400_000), au: day(now.getTime()), detail: "heure", uvMesure: false }, now));
    if (h?.heure_par_heure?.heures.length) d.heures = h;
    else if (!h || h.avertissements?.includes(HEURES_NON_LUES)) d.heures_non_lues = true;
  } catch (err) {
    console.error("page historique : heures indisponibles", why(err));
    d.heures_non_lues = true;
  }
  try {
    const r = await recordsReference(cache, now);
    if (r.length) d.records_reference = r;
  } catch (err) {
    console.error("page historique : records indisponibles", why(err));
    d.records_non_lus = true;
  }
  return d;
}

/** The tool's answer for the island. */
export async function buildCyclones(cache: Cache, now = new Date()): Promise<CyclonesAnswer> {
  // GDACS's list never read (no copy, its API silent): the tool's error still says the systems the RSMC follows, from
  // its bulletins; the page says them too rather than failing.
  const r = await cyclones(cache, undefined, now);
  const repli = "isError" in r && r.isError ? (JSON.parse(r.content[0].text) as Partial<CyclonesAnswer>) : undefined;
  const a = repli?.suivi_cmrs?.length ? (repli as CyclonesAnswer) : needed<CyclonesAnswer>(r, "cyclones");
  const active = !!a.systemes_actifs?.length;
  // The RSMC's map while a system is active or followed by the RSMC; the path travelled, only while GDACS has one.
  const [carte, parcours] = await Promise.all([
    active || a.suivi_cmrs?.length ? cmrs.kept() : undefined,
    active ? cmrsTrace.kept(now) : [],
  ]);
  return { ...a, ...(carte && { carte }), ...(parcours.length && { parcours }) };
}

export interface AgendaAnswer {
  resume: string;
  nombre: number;
  evenements?: EventRow[];
  autres?: string;
  indisponible?: string[];
  /** Those of `indisponible` left to the next question, not silent (tools/agenda.ts). */
  remises?: string[];
  /** The agendas read by the scheduled event whose copy is not served, with why (tools/agenda.ts, nonLus). */
  non_lus?: string[];
  /** Those of `indisponible` and `non_lus` whose site answered but whose read failed (tools/agenda.ts `illisibles`). */
  illisibles?: string[];
  /** The halls whose site is not read until they agree (tools/non-repris.ts, mentionSalles). */
  non_repris?: string;
  couverture: string;
  a_savoir: string;
  sources: Credit[];
  ce_week_end: EventRow[];
  /** When the oldest of the agendas served was read, ISO (tools/agenda.ts `oldestRead`). */
  lus_le?: string;
  /** Each commune's own sites read, at their oldest read (tools/agenda.ts `sitesLus`): its tile says one with nothing. */
  sites_lus?: Record<string, { site: string; lu_le: string }[]>;
  /** The mairies whose sites were all read and announce nothing to come, dated (tools/agenda.ts, mairiesMuettes). */
  mairies_sans_evenement?: string[];
  /** The days it covers, « vendredi 06/11 » to « jeudi 19/11 » (tools/agenda.ts `periode`). */
  periode?: { du: string; au: string; soir?: boolean };
}

// The pages list every event of the two weeks and of the weekend, the connector at most 25 an answer.
const PAGE_EVENTS = 300;

/**
 * The events' register for their own pages (web/fiche-evenement.ts): one read of the durable store, and one write at
 * most an hour whatever the number of builds (one a data center), about 50 to 70 KB. A failure leaves it to the next.
 */
async function keepFiches(cache: Cache, rows: EventRow[], now: Date): Promise<void> {
  try {
    const kept = await cache.kept<Entree[]>(FICHES);
    if (kept && now.getTime() - kept.fetchedAt.getTime() < FICHES_EVERY_MS) return;
    await cache.keep(FICHES, registre(kept?.value, rows, new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 10)), (PASSE_JOURS + 15) * 86400);
  } catch (e) {
    console.warn(`registre des événements : ${why(e)}`);
  }
}

/** The next two weeks for the whole island, and this weekend's apart: the same agendas, read once. */
export async function buildAgenda(cache: Cache, now = new Date()): Promise<AgendaAnswer> {
  const a = needed<Omit<AgendaAnswer, "ce_week_end">>(await agenda(cache, undefined, undefined, undefined, now, PAGE_EVENTS, false, true), "agenda");
  const weekend = answer<{ evenements?: EventRow[] }>(await agenda(cache, undefined, "ce_week_end", undefined, now, PAGE_EVENTS, false, true));
  // reunion.fr's agenda, not read, is the page's own note under its sources (noteReunionFr): not in its description.
  const resume = a.resume.replace(`\u00a0; ${RESUME_REUNION_FR}`, "");
  await keepFiches(cache, a.evenements ?? [], now);
  return { ...a, resume, non_repris: mentionSalles().join(" ") || undefined, ce_week_end: weekend?.evenements ?? [] };
}

export interface EnfantsAnswer {
  /** The agenda's activities for children in the next two weeks, and this weekend's apart. */
  evenements: EventRow[];
  ce_week_end: EventRow[];
  indisponible?: string[];
}

/**
 * The agenda's part of the children's page: the places are bundled with the server (vie/enfants.ts). An agenda that
 * cannot be read leaves the page with its places.
 */
export async function buildEnfants(cache: Cache, now = new Date()): Promise<EnfantsAnswer> {
  const all = answer<{ evenements?: EventRow[]; indisponible?: string[] }>(await agenda(cache, undefined, undefined, "enfants", now, PAGE_EVENTS, false, true));
  const weekend = answer<{ evenements?: EventRow[] }>(await agenda(cache, undefined, "ce_week_end", "enfants", now, undefined, false, true));
  return { evenements: all?.evenements ?? [], ce_week_end: weekend?.evenements ?? [], ...(all?.indisponible?.length ? { indisponible: all.indisponible } : {}) };
}

export interface ActualitesAnswer {
  /** The last 24 hours, newest first, the live entries apart: the NEWS_LISTED newest. */
  infos: InfoRow[];
  /** How many there are in the last 24 hours, the live entries apart, as actualites counts them: more than `infos` lists. */
  total?: number;
  en_direct: InfoRow[];
  prefecture: InfoRow[];
  /** The prefecture's site did not answer since `prefecture` was read: said with that time (tools/injoignable.ts). */
  prefecture_injoignable?: { texte: string; site: string };
  /** Whether people are in the streets or roads blocked: a live blog, or news of it in the last hours. */
  chaud: boolean;
  /** The newest news of a mobilisation in the last HOT_HOURS hours, said by the home's tile under « mobilisation en cours »:
   * `chaud` alone can come from a live blog on anything else (an accident on the road, 04/11/2026). */
  mobilisation?: InfoRow;
  indisponible: string[];
  /** Those of `indisponible` whose site answered but whose read failed (providers/actualites.ts `illisibles`). */
  illisibles?: string[];
  /** When the news were read (ISO, UTC), while no medium answers since (providers/actualites.ts `mediasLus`). */
  medias_lus?: string;
  couverture: string;
  a_savoir: string;
  sources: Credit[];
}

const NEWS_HOURS = 24;
const NEWS_LISTED = 40;
const HOT_HOURS = 6;

/** The prefecture's list kept, said with the time it was read (tools/actualites.ts `prefectureLueTexte`), its site linked. */
export function prefectureSilent(f: actuSource.Fil, now: Date): { texte: string; site: string } | undefined {
  const texte = prefectureLueTexte(f, now);
  return texte ? { texte, site: actuSource.SOURCES.prefecture.url } : undefined;
}

/** The island's news of the last day, as the page lists it. */
export async function buildActualites(cache: Cache, now = new Date()): Promise<ActualitesAnswer> {
  const f = (await actuSource.fil(cache, now)).value;
  const since = new Date(now.getTime() - NEWS_HOURS * 3600_000).toISOString();
  const recent = new Date(now.getTime() - HOT_HOURS * 3600_000).toISOString();
  const day = f.infos.filter((i) => i.publie >= since);
  const articles = day.filter((i) => !i.direct);
  return {
    infos: articles.slice(0, NEWS_LISTED).map((i) => infoRow(i, now)),
    total: articles.length,
    en_direct: day.filter((i) => i.direct).slice(0, 12).map((i) => infoRow(i, now)),
    prefecture: f.prefecture.slice(0, 4).map((i) => infoRow(i, now)),
    prefecture_injoignable: prefectureSilent(f, now),
    chaud: day.some((i) => i.publie >= recent && (i.direct || i.sujets.includes("mobilisation"))),
    mobilisation: ((m) => (m ? infoRow(m, now) : undefined))(day.find((i) => i.publie >= recent && i.sujets.includes("mobilisation"))),
    indisponible: f.indisponible,
    ...(f.illisibles?.length ? { illisibles: f.illisibles } : {}),
    ...(f.mediasLus && { medias_lus: f.mediasLus }),
    couverture: ACTU_COUVERTURE,
    a_savoir: ACTU_A_SAVOIR,
    sources: credits([actuSource.SOURCES.medias, actuSource.SOURCES.prefecture]),
  };
}

export interface DaeAnswer {
  total: number;
  communes: { commune: string; lon: number; lat: number; nombre: number; toute_heure: number; liste: (ReturnType<typeof daeRow> & { lat: number; lon: number })[] }[];
  urgence: string;
}

const DAE_LISTED = 12;

/** Static (the list is bundled): by commune, those reachable at any hour first. */
export async function buildDae(): Promise<DaeAnswer> {
  return {
    total: daeSource.DAES.length,
    communes: daeByCommune().map(({ commune, list }) => ({
      commune,
      lon: list.reduce((n, d) => n + d.lon, 0) / list.length,
      lat: list.reduce((n, d) => n + d.lat, 0) / list.length,
      nombre: list.length,
      toute_heure: list.filter(anyHour).length,
      liste: list.slice(0, DAE_LISTED).map((d) => ({ ...daeRow(d), lat: d.lat, lon: d.lon })),
    })),
    urgence: DAE_URGENCE,
  };
}

export interface ElectriciteAnswer {
  resume: string;
  /** The power cuts the mairies relay, as the copy web:courant had them when this copy was built. */
  coupures_annoncees?: ReturnType<typeof courantBlock>;
  production?: {
    heure_mesure: string;
    age_min: number;
    /** With `avertissement`, when the line was older than PERIMEE_MIN at the copy's build (tools/electricite.ts). */
    perimee?: true;
    avertissement?: string;
    total_mw: number;
    parts: { filiere: string; mw: number; part_pct: number; renouvelable: boolean }[];
    renouvelable_pct: number;
    statut: string;
  };
  meteo_electricite?: {
    maintenant?: { /** « 06/11 14:00 », the hour the signal is for; missing on an older copy. */ de?: string; signal: string; recharge_conseillee_pct?: number };
    periodes_de_tension: { quand: string; signal: string; recharge_conseillee_pct?: number }[];
    jusqu_au?: string;
    /** When EDF last updated the signal's dataset, « 30/10 22:00 ». */
    mis_a_jour?: string;
    explication: string;
  };
  /** The page's own: the island's production over EDF's last 24 hours, for the chart of /electricite (electricite-carte.ts). */
  journee?: Journee;
  avertissements: string[];
  sources: Credit[];
}

/**
 * The last 24 hours, a point every 5 minutes: `debut` (ISO) and each point's minutes after it, the renewable and the
 * other filières' MW (`produced`, the batteries left out) and EDF's total. `mis_a_jour`: EDF's update, « 31/10 05:15 ».
 */
export interface Journee {
  debut: string;
  points: [number, number, number, number][];
  /**
   * Each point's MW by filière, as the map's legend names them (electricite-carte.ts, FILIERES): solar, wind, hydro,
   * bioénergies (EDF's bioénergies, and its columns `charbon` and `diesel`, its biomass and bioliquid), thermique non
   * renouvelable (the turbines), the batteries giving out (never their charging). Absent from a page's copy kept before
   * it.
   */
  mix?: [number, number, number, number, number, number][];
  mis_a_jour?: string;
  /** rundata.re's archive's first hour (ISO, providers/edf.ts `archiver`), written in the page under the chart. */
  archive_depuis?: string;
}

/** EDF's lines as the chart's points, or undefined when there are too few to draw. */
/** The span of EDF's live dataset, and a step more. */
const DAY_SPAN_MS = (24 * 60 + 5) * 60_000;

export function journeeOf(j: edf.Journee): Journee | undefined {
  const read = j.lignes.filter((l) => !Number.isNaN(Date.parse(l.date)) && typeof l.total === "number");
  // The 24 hours before the latest line only: on 31/10/2026 the dataset also held a stray line of 06/10.
  const end = Math.max(...read.map((l) => Date.parse(l.date)));
  const lignes = read.filter((l) => Date.parse(l.date) >= end - DAY_SPAN_MS).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  if (lignes.length < 2) return undefined;
  const t0 = Date.parse(lignes[0].date);
  return {
    debut: new Date(t0).toISOString(),
    ...pointsOf(lignes.map((l) => [Date.parse(l.date), l]), t0),
    ...(j.mis_a_jour && { mis_a_jour: localTime(new Date(j.mis_a_jour)) }),
  };
}

/** The tool's answer, and the 24 hours of the chart: read beside it, a day that does not answer leaves the chart out. */
export const buildElectricite = async (cache: Cache, now = new Date()): Promise<ElectriciteAnswer> => {
  // One read of EDF's production for both (31/10/2026): the 24 hours, and their latest line for the rest of the page;
  // the day unread, the latest line alone, as the tool reads it.
  const day = edf.journee(cache).catch((err) => (console.error(`source ${edf.SOURCE.id} indisponible (24 h):`, why(err)), undefined));
  const a = await electricite(cache, now, undefined, day.then((c) => (c ? edf.latest(c) : edf.mix(cache))), true);
  const d = needed<ElectriciteAnswer>(a, "électricité");
  const c = await day;
  // The day's hours into rundata.re's archive, at most once an hour, outside the copy's cost and with what is left;
  // its failure leaves the copy as it is.
  const depuis = c ? await unmeasured(() => edf.archiver(cache, c.value, now)) : undefined;
  const j = c && journeeOf(c.value);
  return j ? { ...d, journee: { ...j, ...(depuis && { archive_depuis: depuis }) } } : d;
};

export interface CalendrierAnswer {
  resume: string;
  jours_feries?: { aujourd_hui: string | null; prochains: { date: string; nom: string; dans_jours: number }[]; note: string };
  vacances_scolaires?: {
    en_cours: { nom: string; debut: string; reprise_des_cours: string } | null;
    a_venir: { nom: string; debut: string; reprise_des_cours: string }[];
    note: string;
  };
  soleil?: { lieu: string; lever: string; coucher: string; duree_du_jour: string; note: string };
  /** The school year under way (from July, the one that starts in August) and the next once published, every break of each. */
  annees_scolaires?: { annee: string; vacances: { nom: string; debut: string; reprise: string | null }[] }[];
  sources: Credit[];
}

/** The tool says « indisponible » for a source that failed; with both down, the page keeps its last copy. */
export async function buildCalendrier(cache: Cache, now = new Date()): Promise<CalendrierAnswer> {
  const a = needed<Record<string, unknown>>(await calendrier(cache, undefined, now), "calendrier");
  const part = <T>(v: unknown) => (typeof v === "object" && v !== null ? (v as T) : undefined);
  const out = { ...a, jours_feries: part(a.jours_feries), vacances_scolaires: part(a.vacances_scolaires) } as CalendrierAnswer;
  if (!out.jours_feries && !out.vacances_scolaires) throw new Error("aucune donnée pour la page calendrier");
  // The same list the tool has just read, from the cache.
  const all = out.vacances_scolaires ? (await cal.schoolBreaks(cache).catch(() => undefined))?.value : undefined;
  if (all) {
    const [y, m] = new Date(now.getTime() + 4 * 3600_000).toISOString().split("-").map(Number);
    const first = m >= 7 ? y : y - 1;
    out.annees_scolaires = [`${first}-${first + 1}`, `${first + 1}-${first + 2}`]
      .map((annee) => ({ annee, vacances: all.filter((b) => b.annee_scolaire === annee).map(({ nom, debut, reprise }) => ({ nom, debut, reprise })) }))
      .filter((x) => x.vacances.length);
  }
  return out;
}

/**
 * The bus stations shown on the page /bus, as the tool finds them. « Gare Routière » is the very name of one network's
 * stop at Saint-Denis and Saint-Paul, which would come before Car Jaune's: « gare » there, for the order of the others.
 */
export const GARES = [
  "gare Saint-Denis",
  "gare routière Saint-Pierre",
  "gare Saint-Paul",
  "gare routière du Tampon",
  "gare routière Saint-André",
  "gare routière Saint-Benoît",
  "gare routière Saint-Louis",
  "gare Saint-Joseph",
];

export interface GareNow {
  commune: string;
  /** The stop's name in each network that serves it, and its page (/bus/arret/<page>). */
  arrets: { nom: string; reseau: string; page?: string }[];
  departs: PageRow[];
  /** The networks there whose published timetables have ended, said beside the others' departures (tools/transports.ts `endedHere`). */
  fin?: string;
  /**
   * Minutes after the copy's time until which `departs` holds every departure kept by the page's rule: how far its
   * list looked, or the first departure it left out (a fourth of a line, a ninth of the station). Past that, the copy
   * no longer knows what leaves next, and an empty list is not « no bus » (web/domains.ts `busOutran`).
   */
  complet_min?: number;
}

export interface BusData {
  gares: GareNow[];
  reseaux: { nom: string; exploitant: string; lignes: number; valide_jusqu_au: string | null; contact?: ContactReseau }[];
  /** The networks whose departures come with their real-time feed, and the time of the feed (« 20:56 »). */
  temps_reel?: { reseau: string; heure: string }[];
  /** Their traffic alerts in force. */
  alertes?: { reseau: string; titre: string; detail?: string }[];
  sources: Credit[];
}

/** The traffic alerts in force on these networks' feeds, each once. */
function allAlerts(feeds: Map<string, rt.Realtime>, now: Date) {
  const out: { reseau: string; titre: string; detail?: string }[] = [];
  for (const [net, f] of feeds) {
    for (const a of f.alerts) {
      if (rt.active(a, now.getTime() / 1000) && !out.some((x) => rt.alertKey(x.titre, x.detail) === rt.alertKey(a.titre, a.texte))) out.push({ reseau: transit.NETWORKS[net].nom, titre: a.titre, detail: a.texte });
    }
  }
  return out;
}

const feedTimes = (feeds: Map<string, rt.Realtime>) =>
  // « 05/11 05:04 »: the page says it with its day (« le 05/11 à 05:04 »).
  [...feeds].map(([n, f]) => ({ reseau: transit.NETWORKS[n].nom, heure: localTime(new Date(f.at * 1000)) }));

/**
 * The stop groups of the bus stations (GARES), found once: the stops are bundled, so a search gives the same until the
 * next deployment. It took about 11 ms of the 20 of each copy of /bus, every 5 minutes (Node, 23/12/2026).
 */
let gares: transit.StopGroup[][] | undefined;
const garesTrouvees = () => (gares ??= GARES.map((q) => findStops(q).groups).filter((groups) => groups.length));

/**
 * The networks, always; the next departures at the main bus stations where the timetables are at hand (the Worker),
 * with the real-time feeds when `cache` is given.
 */
export async function buildBus(now = new Date(), cache?: Cache): Promise<BusData> {
  const lines = new Map<string, number>();
  for (const [net] of transit.ROUTES) lines.set(net, (lines.get(net) ?? 0) + 1);
  const reseaux = Object.entries(transit.NETWORKS).map(([id, n]) => ({ nom: n.nom, exploitant: n.exploitant, lignes: lines.get(id) ?? 0, valide_jusqu_au: n.valide_jusqu_au, ...(CONTACTS[id] ? { contact: CONTACTS[id] } : {}) }));
  const gares: GareNow[] = [];
  const feeds = cache && transit.enabled() ? await realtimeFeeds(rt.withRealtime(), cache, now) : new Map<string, rt.Realtime>();
  if (transit.enabled()) {
    const stations = garesTrouvees();
    const lists = await stationDepartures(stations, now);
    stations.forEach((groups, i) => {
      const fin = endedHere(groups, now);
      const all = applyRealtime(lists[i].departs, feeds, now);
      const kept = spread(all, 8);
      gares.push({
        commune: groups[0].commune,
        arrets: groups.map((g) => ({ nom: g.nom, reseau: transit.NETWORKS[g.reseau]?.nom ?? g.reseau, ...(transit.pageOfStop(g.ids[0]) ? { page: transit.pageOfStop(g.ids[0])!.slug } : {}) })),
        departs: kept.map(pageRow(now)),
        ...(fin ? { fin } : {}),
        complet_min: completeMinutes(all, kept, lists[i].horizon),
      });
    });
  }
  // Only the networks whose departures shown come from their feed.
  const used = new Set(gares.flatMap((g) => g.departs.filter((d) => d.retard_min !== undefined || d.temps_reel).map((d) => d.reseau)));
  const times = feedTimes(feeds).filter((t) => used.has(t.reseau));
  const alertes = allAlerts(feeds, now);
  const live = { ...(times.length ? { temps_reel: times } : {}), ...(alertes.length ? { alertes } : {}) };
  return { gares, reseaux, ...live, sources: [credit(transit.SOURCE), ...(times.length || alertes.length ? [credit(rt.SOURCE)] : [])] };
}

// ---------------------------------------------------------------- circulation: what we have, without traffic data

/** The forest roads people drive to: the volcano, the Maïdo, Bébour-Bélouve. */
const MAIN_ROADS = /\((RF05|RF08|RF02)\)/;
// A delay under this is the timetable's slack, not the road.
export const LATE_MIN = 3;

export interface TraficAnswer {
  /** The buses late on leaving the main bus stations, and the networks' notices (detours): what the feeds say. */
  bus: {
    retards: { gare: string; reseau: string; ligne: string; direction: string; heure: string; retard_min: number }[];
    /** How many departures with a real-time time were looked at. */
    suivis: number;
    temps_reel: { reseau: string; heure: string }[];
    alertes: { reseau: string; titre: string; detail?: string }[];
  } | null;
  /** The ONF's forest roads: those closed to traffic, and the state of the main ones. */
  routes_forestieres: {
    interdites: { route: string; cause?: string; precision?: string }[];
    principales: { route: string; circulation: string; cause?: string; precision?: string }[];
    mise_a_jour?: string;
  } | null;
  /** The Enclos of the volcano, from the volcano's page when it has been built. */
  enclos?: Enclos;
  /** The month's maximum fuel prices, set by the prefect. */
  carburants?: carburants.Prix;
  /** What the media report on the roads and the blockades in the last hours, newest first. */
  medias?: { titre: string; lien: string; source: string; heure?: string }[];
  /** The route du Littoral as last announced by the media or the prefecture (tools/littoral.ts); null when the news was read and none did, absent when it was not read. */
  littoral?: Littoral | null;
  sources: Credit[];
}

/**
 * Around the traffic, which no open source measures: the buses' delays and detours (the bus page's data), the forest
 * roads of the ONF, the Enclos. Each part on its own: one source down leaves the others.
 */
// The news of the roads on /trafic: the subjects, how far back, how many.
const ROAD_NEWS = ["route", "mobilisation"];
const ROAD_NEWS_HOURS = 6;
const ROAD_NEWS_MAX = 6;
// A headline is told here when its title is about the roads or the street, not only its text: the subjects come from
// the summary too, and a live entry on the night's fires (« Rentrez vos poubelles ! ») or on postponed matches is no
// news of the roads. A gathering is, but not a sporting one.
export const ROAD_TITLE = new RegExp(String.raw`\b(?:barrages?(?! (?:de takamaka|hydro\w*|d irrigation)\b)|blocages?|bloqu\w*|filtrants?|manifestation\w*|manifestant\w*|rassembl\w*(?! sporti)|cortege|operation escargot|routes?|inforoutes?|circulation|${actuSource.TRAFIC}|bouchons?|embouteillage\w*|${actuSource.ACCIDENT}|rn ?\d+|quatre voies|littoral|basculement|radiers?|deviation\w*|chaussee|deplacements?|rond point|bus)\b`);
// The préfecture's communiqués on the protests and the roads (bilans, bans, closures): dated by the day only, kept a
// day, two at most, above the media's.
const PREFECTURE_HOURS = 24;
const PREFECTURE_MAX = 2;
// The news older than this is read again after the response, for the next view: on a day of blockades, /trafic should
// not wait for someone to open /actualites. Not more often than once a minute per isolate, and only with the
// subrequests it takes (the feeds, the préfecture, the live pages, the store).
const ROAD_NEWS_STALE_SECONDS = 15 * 60;
const ROAD_NEWS_RETRY_MS = 60_000;
const ROAD_NEWS_MIN_LEFT = 14;
let roadNewsAsked = -Infinity;

/** The headlines of the last hours on the roads, the blockades and the protests, newest first. */
export function roadNews(news: actuSource.Fil | undefined, now: Date): NonNullable<TraficAnswer["medias"]> {
  const after = (h: number) => new Date(now.getTime() - h * 3600_000).toISOString();
  const onRoads = (i: actuSource.Info) => i.sujets.some((s) => ROAD_NEWS.includes(s));
  const row = (i: actuSource.Info) => ({ titre: i.titre, lien: i.lien, source: `${i.media}${i.direct ? ", en direct" : ""}`, heure: newsTime(i, now) });
  const prefecture = (news?.prefecture ?? []).filter((i) => i.publie >= after(PREFECTURE_HOURS) && onRoads(i)).slice(0, PREFECTURE_MAX);
  const medias = (news?.infos ?? []).filter((i) => i.publie >= after(ROAD_NEWS_HOURS) && onRoads(i) && ROAD_TITLE.test(normalize(i.titre))).slice(0, ROAD_NEWS_MAX);
  return [...prefecture, ...medias].map(row);
}

/**
 * The news as last read (for /actualites, the tool, the home page's tile), without reading the feeds for this view.
 * When there is none (a new version, a data center that never read it) or it is old, it is read again afterwards.
 */
export async function roadNewsRead(cache: Cache, background: Background, now = new Date()): Promise<Cached<actuSource.Fil> | undefined> {
  const got = await cache.peek<actuSource.Fil>(actuSource.KEY, now.getTime() - ROAD_NEWS_STALE_SECONDS * 1000).catch(() => undefined);
  const old = !got || now.getTime() - got.fetchedAt.getTime() > ROAD_NEWS_STALE_SECONDS * 1000;
  if (old && now.getTime() - roadNewsAsked > ROAD_NEWS_RETRY_MS && left() >= ROAD_NEWS_MIN_LEFT) {
    roadNewsAsked = now.getTime();
    background(actuSource.fil(cache, now).catch((err) => console.error("trafic : actualités indisponibles", why(err))));
  }
  return got;
}
export const roadNewsNow = async (cache: Cache, background: Background, now = new Date()) => (await roadNewsRead(cache, background, now))?.value;

// The headlines on the fords, for /crues: by their title only, the préfecture's of the last day, then the media's of the
// last hours. An announcement, never the state of a ford: that is on infotrafic.re, which nothing here reads.
const FORD_TITLE = /\bradiers?\b/;
const FORD_MAX = 6;

/**
 * The headlines of the préfecture and the media that name a ford, with their source and their time. `jour`: the time
 * with its day (« aujourd'hui à 03:30 »), for the tool crues_rivieres, whose answer has no heading to say the day.
 */
export function fordNews(news: actuSource.Fil | undefined, now: Date, jour = false): { titre: string; lien: string; source: string; heure: string }[] {
  const after = (h: number) => new Date(now.getTime() - h * 3600_000).toISOString();
  const onFords = (i: actuSource.Info) => FORD_TITLE.test(normalize(i.titre));
  const row = (i: actuSource.Info) => ({ titre: i.titre, lien: i.lien, source: `${i.media}${i.direct ? ", en direct" : ""}`, heure: jour ? newsTime(i, now) : newsTime(i, now).replace(/^aujourd'hui à /, "") });
  const prefecture = (news?.prefecture ?? []).filter((i) => i.publie >= after(PREFECTURE_HOURS) && onFords(i)).slice(0, PREFECTURE_MAX);
  const medias = (news?.infos ?? []).filter((i) => i.publie >= after(ROAD_NEWS_HOURS) && onFords(i)).slice(0, FORD_MAX);
  return [...prefecture, ...medias].map(row);
}

/** The page's data with the headlines of now: the page's copy lasts minutes, a blockade should not wait for it. */
export function withRoadNews(d: TraficAnswer, news: actuSource.Fil | undefined, now: Date): TraficAnswer {
  const medias = roadNews(news, now);
  const road = news && littoral(news, now);
  const credit = credits([
    ...(medias.some((m) => m.source !== actuSource.SOURCES.prefecture.organisme) || road?.annonces.some((a) => !a.prefecture) ? [actuSource.SOURCES.medias] : []),
    ...(medias.some((m) => m.source === actuSource.SOURCES.prefecture.organisme) || road?.annonces.some((a) => a.prefecture) ? [actuSource.SOURCES.prefecture] : []),
  ]);
  const ours = new Set(credits([actuSource.SOURCES.medias, actuSource.SOURCES.prefecture]).map((c) => c.source));
  const { medias: _, littoral: __, ...rest } = d;
  return {
    ...rest,
    ...(medias.length ? { medias } : {}),
    ...(news ? { littoral: road ?? null } : {}),
    sources: [...d.sources.filter((s) => !ours.has(s.source)), ...credit],
  };
}

export async function buildTrafic(cache: Cache, now = new Date()): Promise<TraficAnswer> {
  const [bus, carte, volcan, fuel] = await Promise.all([
    cache.get("web:bus", FRESH_SECONDS, () => buildBus(now, cache)).then((c) => c.value).catch((err) => (console.error("trafic : bus indisponibles", why(err)), null)),
    onf.carte(cache, now).then((c) => c.value).catch((err) => (console.error("trafic : routes forestières indisponibles", why(err)), null)),
    cache.peek<VolcanAnswer>(VOLCAN_ETAT, now.getTime() - FRESH_SECONDS * 1000).catch(() => null),
    carburants.prix(cache, now).then((c) => c.value).catch((err) => (console.error("trafic : prix des carburants indisponibles", why(err)), null)),
  ]);
  const live = bus?.gares.flatMap((g) => g.departs.filter((d) => d.retard_min !== undefined).map((d) => ({ gare: g.commune, d }))) ?? [];
  const roads = carte?.routes ?? [];
  return {
    bus: bus
      ? {
          retards: live.filter(({ d }) => d.retard_min! >= LATE_MIN)
            .sort((a, b) => b.d.retard_min! - a.d.retard_min!)
            .map(({ gare, d }) => ({ gare, reseau: d.reseau, ligne: d.ligne, direction: d.direction, heure: d.heure, retard_min: d.retard_min! })),
          suivis: live.length,
          temps_reel: bus.temps_reel ?? [],
          alertes: bus.alertes ?? [],
        }
      : null,
    routes_forestieres: carte
      ? {
          interdites: roads.filter((r) => /interdit/i.test(r.circulation)).map((r) => ({ route: r.nom, cause: r.cause, precision: r.info })),
          // One line per road: the ONF's map cuts some in sections with their own hours.
          principales: [...new Set(roads.filter((r) => MAIN_ROADS.test(r.nom)).map((r) => r.nom))].map((nom) => {
            const parts = roads.filter((r) => r.nom === nom);
            const shut = parts.find((r) => /interdit/i.test(r.circulation));
            return { route: nom, circulation: shut?.circulation ?? [...new Set(parts.map((r) => r.circulation))].join("\u00a0; "), cause: shut?.cause, precision: shut?.info };
          }),
          mise_a_jour: carte.mise_a_jour,
        }
      : null,
    ...(volcan?.value.etat?.acces_enclos ? { enclos: volcan.value.etat.acces_enclos } : {}),
    ...(fuel ? { carburants: fuel } : {}),
    // The media's headlines are added when the page is served (withRoadNews), not kept in its copy.
    sources: [...(bus ? bus.sources : []), ...(carte ? credits([onf.SOURCE]) : []), ...(fuel ? credits([carburants.SOURCE]) : [])],
  };
}

/** The déchèteries of the TCO and the CASUD: what each skip took when the staff last said so; the page reads it against the time. */
export interface DechetsAnswer {
  etats: tco.Etat[];
  /** The intercommunalities that did not answer: their sites' state is unknown, not old. */
  absents?: ("tco" | "casud")[];
  /** The TCO's notices that close or disrupt a déchèterie, read with its sites; none when it did not answer. */
  avis?: tcoCommuniques.Communique[];
  /** The TCO's notices could not be read: a closure would not be said. */
  avis_non_lus?: true;
  sources: Credit[];
}

export async function buildDechets(cache: Cache): Promise<DechetsAnswer> {
  // Each intercommunality read on its own (dech.meteo); none answering is a failure, so the copy before is kept. The
  // other communes' sites, on the same page, are the ADEME's directory's (vie/decheteries.ts).
  const live = await dech.meteo(cache);
  if (!live.tco && !live.casud) throw new Error("ni le TCO ni la CASUD n'ont répondu");
  const absents = [...(live.tco ? [] : ["tco" as const]), ...(live.casud ? [] : ["casud" as const])];
  // The TCO's notices about its déchèteries (« fermée le … »), shown against the time by the page (tco-communiques.ts).
  const avis = live.tco ? await tcoCommuniques.communiques(cache).then((r) => r.value.filter((c) => c.sujet === "decheterie"), () => null) : undefined;
  return {
    etats: live.etats,
    ...(absents.length ? { absents } : {}),
    ...(avis ? { avis } : avis === null ? { avis_non_lus: true as const } : {}),
    sources: credits([...(live.tco ? [tco.SOURCE] : []), ...(avis ? [tcoCommuniques.SOURCE] : []), ...(live.casud ? [casudDech.SOURCE] : []), dech.ADEME]),
  };
}

/** What a commune's page adds to its weather: its town hall, and the next buses at its bus station or near its centre. */
export interface CommuneData {
  mairie?: annuaire.Office;
  bus?: {
    /** At the commune's bus station, or at the stops nearest its centre. */
    gare: boolean;
    /** Its stops, each with its page (/bus/arret/<page>), which the commune's page links. */
    arrets: { nom: string; reseau: string; page?: string }[];
    departs: PageRow[];
    /** As a station's of /bus (`GareNow`). */
    complet_min?: number;
    fin?: string;
    alertes?: { reseau: string; lignes?: string[]; titre: string; detail?: string }[];
    /** The commune's stops most served, the page's FAQ links (tools/transports.ts `busiestStops`). */
    desservis?: { nom: string; page: string }[];
  };
  /** The commune's Altervélo stations, those with bikes first (Saint-Pierre, Saint-Louis, L'Étang-Salé). */
  velos?: VeloStation[];
  /**
   * The commune's point-justice nearest its centre, or the island's nearest one when it has none (`km`, straight line),
   * leaving out those of a prison or the EPSMR (annuaire.RESERVED).
   */
  justice?: { lieu: annuaire.Office; dans_la_commune: number; km?: number };
  sources: Credit[];
}

/**
 * The commune's bus station, when « gare <commune> » finds stops by that name (not Le Port's « Gare Maritime »);
 * otherwise the stops nearest its centre.
 */
export function communeStops(p: PlacePage): { gare: boolean; groups: transit.StopGroup[] } {
  const { groups, near } = findStops(`gare ${p.nom}`);
  if (!near.length && groups.length && groups.every((g) => /\bgare\b/i.test(g.nom) && !/maritime/i.test(g.nom))) return { gare: true, groups };
  return { gare: false, groups: nearStops(p.place.lon, p.place.lat).map((x) => x.g) };
}

/** The town hall itself, not the other offices of the commune that the search for « mairie » also finds. */
async function townHall(cache: Cache, p: PlacePage): Promise<annuaire.Office | undefined> {
  const list = (await annuaire.search(cache, "mairie", INSEE[p.nom])).value;
  return list.find(annuaire.isTownHall) ?? named(list, "mairie")[0];
}

/** The commune's point-justice nearest its centre, or the nearest one elsewhere: see `CommuneData.justice`. */
export async function pointJustice(cache: Cache, p: PlacePage): Promise<CommuneData["justice"]> {
  const all = (await annuaire.justice(cache)).value.filter((o) => o.type === "point_justice" && !annuaire.RESERVED.test(o.nom));
  const here = all.filter((o) => o.insee === INSEE[p.nom]);
  const km = (o: annuaire.Office) => (o.lon != null && o.lat != null ? distanceKm(p.place.lon, p.place.lat, o.lon, o.lat) : Infinity);
  const lieu = [...(here.length ? here : all)].sort((a, b) => km(a) - km(b))[0];
  if (!lieu) return undefined;
  const d = km(lieu);
  return { lieu, dans_la_commune: here.length, ...(!here.length && Number.isFinite(d) ? { km: Math.round(d) } : {}) };
}

export async function buildCommune(cache: Cache, p: PlacePage, now = new Date()): Promise<CommuneData> {
  const out: CommuneData = { sources: [] };
  const [mairie, bus, bikes, justice] = await Promise.allSettled([
    townHall(cache, p),
    (async () => {
      if (!transit.enabled()) return undefined;
      const { gare, groups } = communeStops(p);
      if (!groups.length) return undefined;
      // The passes read once: for the departures, near and far, and for the lines the alerts name.
      const read = await transit.passes(stopIds(groups));
      let list = await departures(groups, now, 3 * 3600, read);
      let horizon = 3 * 3600;
      if (list.length < 3) [list, horizon] = [await departures(groups, now, 20 * 3600, read), 20 * 3600];
      const feeds = await realtimeFeeds(groups.map((g) => g.reseau), cache, now);
      const all = applyRealtime(list, feeds, now);
      const shown = spread(all, 6);
      const fin = endedHere(groups, now);
      const alertes = alertsFor(groups, shown, feeds, now, read);
      // Its most served stops, for the FAQ: none said when they cannot be read, the rest of the block kept.
      const desservis = await busiestStops(p.nom, now).catch((err) => (console.error(`page ${p.slug} : arrêts les plus desservis indisponibles`, why(err)), []));
      return {
        gare,
        arrets: groups.map((g) => ({ nom: g.nom, reseau: transit.NETWORKS[g.reseau]?.nom ?? g.reseau, ...(transit.pageOfStop(g.ids[0]) ? { page: transit.pageOfStop(g.ids[0])!.slug } : {}) })),
        departs: shown.map(pageRow(now)),
        ...(fin ? { fin } : {}),
        complet_min: completeMinutes(all, shown, horizon),
        ...(alertes.length ? { alertes } : {}),
        ...(desservis.length ? { desservis: desservis.map(({ nom, page }) => ({ nom, page })) } : {}),
      };
    })(),
    BIKE_COMMUNES.includes(p.nom) ? velosLibreService(cache, p.nom, now, true).then((r) => answer<VelosAnswer>(r)?.stations) : Promise.resolve(undefined),
    pointJustice(cache, p),
  ]);
  if (mairie.status === "fulfilled" && mairie.value) {
    out.mairie = mairie.value;
    out.sources.push(credit(annuaire.SOURCE));
  } else if (mairie.status === "rejected") console.error(`page ${p.slug} : mairie indisponible`, why(mairie.reason));
  if (bus.status === "fulfilled" && bus.value) {
    out.bus = bus.value;
    out.sources.push(credit(transit.SOURCE));
    if (bus.value.departs.some((d) => "retard_min" in d || "temps_reel" in d)) out.sources.push(credit(rt.SOURCE));
  } else if (bus.status === "rejected") console.error(`page ${p.slug} : bus indisponibles`, why(bus.reason));
  if (bikes.status === "fulfilled" && bikes.value?.length) {
    out.velos = bikes.value;
    out.sources.push(credit(velos.SOURCE));
  } else if (bikes.status === "rejected") console.error(`page ${p.slug} : vélos indisponibles`, why(bikes.reason));
  if (justice.status === "fulfilled" && justice.value) {
    out.justice = justice.value;
    if (!out.mairie) out.sources.push(credit(annuaire.SOURCE));
  } else if (justice.status === "rejected") console.error(`page ${p.slug} : points-justice indisponibles`, why(justice.reason));
  if (!out.mairie && !out.bus) throw new Error(`aucune donnée de commune pour ${p.nom}`);
  return out;
}

/** The banner of every page while a vigilance is above green: its worst colour and one sentence. */
export interface Alerte {
  couleur: number;
  texte: string;
  /** Crèches and schools closed by the cyclone alert in force: the banner links to /ecoles-cyclone. */
  ecoles?: boolean;
  /** The cyclone pré-alerte: a banner without colour (pages.ts cycloneVg). */
  neutre?: boolean;
  /**
   * What the banner's line on a phone says (pages.ts `vigilanceLigne`): the cyclone alert's level and whether it is
   * only announced, or the worst colour with its phenomena and zones, as Météo-France names them.
   */
  court: { cyclone: number; prevue: boolean } | { couleur: string; phenomenes: string[]; zones: string[] };
  /** When the vigilance was read, said after the banner's words once more than 15 min ago (`vigilanceLue`). */
  lue?: string;
}

export const BANNER_WAIT_MS = 1500;

export function alerteOf(v: mf.Vigilance, now: Date): Alerte | undefined {
  const periods = v.zones[mf.ISLAND]?.[mf.CYCLONE];
  if (cycloneOn(periods, now)) {
    const c = cycloneLevel(periods, now);
    return { couleur: c, texte: `Météo-France : ${cyclone(v, now)}`, ecoles: ecoles(v, now).fermees || undefined, neutre: c === 2 || undefined, court: { cyclone: c, prevue: cycloneNow(periods, now) < 2 } };
  }
  const r = raised(v);
  if (!r.length) return undefined;
  // The worst colour's phenomena and zones, each once.
  const worst = r.filter((x) => x.max === r[0].max);
  const once = (xs: string[]) => [...new Set(xs)];
  const court = { couleur: r[0].couleur_max, phenomenes: once(worst.map((x) => x.phenomene)), zones: once(worst.map((x) => x.zone)) };
  return { couleur: r[0].max, texte: `Vigilance Météo-France : ${vigilanceDite(r, "comptees").join(", ")}.`, court };
}

// The last vigilance kept is served however old while Météo-France is late or fails: the tile and the banner say when
// it was read once that is more than 15 min ago, and that Météo-France has not answered since beyond an hour.
const LUE_AFTER_MS = 15 * 60_000;
const SANS_REPONSE_AFTER_MS = 3600_000;

/** « lue à 04:10 », then « lue à 04:10, sans réponse depuis », with the day when not today's; nothing within 15 min. */
export function vigilanceLue(at: Date, now: Date): string | undefined {
  const age = now.getTime() - at.getTime();
  if (age <= LUE_AFTER_MS) return undefined;
  const [day, time] = localTime(at).split(" ");
  const when = `le ${day} à ${time}`;
  return `lue ${when}${age > SANS_REPONSE_AFTER_MS ? ", sans réponse depuis" : ""}`;
}

/**
 * Météo-France's vigilance, waited for at most `waitMs` (then left to finish in the background for the next page),
 * the last one kept being served meanwhile, however old: the page says when it was read (`vigilanceLue`). Null when
 * the key is missing, or nothing was ever read.
 */
export async function vigilanceNow(cache: Cache, background: Background, waitMs: number, now = new Date()): Promise<Cached<mf.Vigilance> | null> {
  if (!mf.enabled()) return null;
  const started = Date.now();
  // A copy that needs no time said (`LUE_AFTER_MS`) is served without waiting for Météo-France, read again after the
  // answer: from 19 to 26/11/2026, 47 views waited the whole BANNER_WAIT_MS (1.9 to 2 s for /bus/arret/*, robots at
  // night) to be given in the end the copy they had, 39 of them a copy 7.5 to 10.5 minutes old.
  const work = attendu("vigilance", mf.vigilance(cache, LUE_AFTER_MS / 1000));
  try {
    const got = await within(work, waitMs);
    if (got) return got;
    // A copy in memory recent enough to need no time said will do; else the data center's may be newer.
    const kept = await cache.peek<mf.Vigilance>(mf.KEY, now.getTime() - LUE_AFTER_MS).catch(() => undefined);
    background(lateRead(mf.SOURCE.id, work, started, waitMs, kept?.fetchedAt));
    return kept ? { ...kept, stale: true } : null;
  } catch (err) {
    console.error(`source ${mf.SOURCE.id} indisponible:`, why(err));
    return null;
  }
}

/**
 * The prefecture's last decision on the cyclone alert, waited for at most `waitMs` like the vigilance, the last one kept
 * being served meanwhile, as old as it is: it says its day. Null without one.
 */
export async function cycloneDecisionNow(cache: Cache, background: Background, waitMs: number): Promise<Cyclone | null> {
  const started = Date.now();
  const work = attendu("alerte cyclonique", prefecture.cyclone(cache));
  try {
    const got = await within(work, waitMs);
    if (got) return got.value;
    const kept = await prefecture.keptCyclone(cache);
    background(lateRead(prefecture.SOURCE.id, work, started, waitMs, kept?.value ? kept.fetchedAt : undefined));
    return kept?.value ?? null;
  } catch (err) {
    console.error(`source ${prefecture.SOURCE.id} indisponible:`, why(err));
    return null;
  }
}

/** The banner of a vigilance read (`alerteOf`), with when it was read once that is more than 15 min ago. */
export function alerteLue(v: Cached<mf.Vigilance> | null | undefined, now: Date): Alerte | undefined {
  const a = v ? alerteOf(v.value, now) : undefined;
  const lue = a && vigilanceLue(v!.fetchedAt, now);
  return lue ? { ...a, lue } : a;
}

/** The banner for a page: never throws, never holds a page more than a second and a half. */
export async function alerte(cache: Cache, background: Background, now = new Date()): Promise<Alerte | undefined> {
  return (await alerteVue(cache, background, now)).alerte;
}

/**
 * The banner, and whether the vigilance was read at all: a page that says « no vigilance above green » says it only
 * when it was (`lue`), never when Météo-France did not answer in time or its copy could not be read.
 */
export async function alerteVue(cache: Cache, background: Background, now = new Date()): Promise<{ alerte?: Alerte; lue: boolean }> {
  const v = await vigilanceNow(cache, background, BANNER_WAIT_MS, now);
  try {
    return { alerte: alerteLue(v, now), lue: !!v };
  } catch (err) {
    // A copy the code can no longer read must not cost every page its answer (web/site.ts).
    console.error("vigilance : bandeau impossible", why(err));
    return { lue: false };
  }
}

/**
 * The line that says a source was later than a page waited for it (`waitMs`), what the page was given instead (the
 * read kept from `kept`, or nothing), and how long the source took in the end: to count how often a kept read stands in.
 */
function lateRead(source: string, work: Promise<unknown>, started: number, waitMs: number, kept: Date | undefined): Promise<void> {
  const served = kept ? `lecture gardée du ${localTime(kept)} servie` : "aucune lecture gardée servie";
  const line = (end: string) => `source ${source} trop lente : ${served}, ${end} après ${Date.now() - started} ms (attente ${waitMs} ms)`;
  // A source that fails with a read kept answers that read, stale.
  return work.then(
    (got) => console.warn(line((got as { stale?: boolean } | null)?.stale ? "échec" : "lue")),
    (err) => console.warn(line("échec"), why(err)),
  );
}

/** `work`, or null if it takes longer than `ms`. */
async function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ms)));
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The page copies kept for the whole island in the durable store (the Worker's KV), behind memory and the data center's
 * cache, and written there by the view that built them (`Cache.island`), not by the scheduled event (web/partagees.ts):
 * a data center whose copy is older than FRESH_SECONDS serves the one built last anywhere. The weather of the home page
 * and of /meteo: kept by data center, from 07 to 08/11/2026 the assistants and robots reading / were given a copy 299 min
 * old in the middle, up to 1 370, though it was built again after each of their views, in their own data center only.
 * At most one write of KV per build, one every FRESH_SECONDS: 288 a day at most, 195 at the traffic of those days.
 *
 * The page of each of the 24 communes, its own copy and its place's weather (web:commune:<commune>, web:lieu:<commune>):
 * from 17 to 20/11/2026, OAI-SearchBot read /communes/<commune> 65 times, 41 of them past 2 s (up to 13 s), each a whole
 * build of 70 to 90 subrequests, its data center (in the United States) having no copy or one too old; the robots
 * waited 0.54 s in the middle, 3.1 s at the 90th percentile and up to 22 s over 7 days (Analytics Engine). Built by the
 * views only, never by the scheduled event (each would take some 80 of its 600 subrequests). A view writes KV only when
 * KV has no copy of the last FRESH_SECONDS (`Cache.getFrom`): one write per key every 5 minutes.
 *
 * The weather of the 6 places that are not communes (web:lieu:<lieu>: Piton de la Fournaise, Maïdo, Plaine des Cafres,
 * Hell-Bourg, L'Hermitage, Saint-Gilles-les-Bains), since 22/11/2026: kept by data center only, a view where it had none
 * built /meteo/<lieu> from nothing, 30 to 55 subrequests before the answer, up to WAIT_MS for a person and 17.5 s for
 * OAI-SearchBot (21 to 22/11). Read 327 times in 7 days, in 231 slots of 5 minutes. 55 keys in all, 475 200 writes a
 * month at most (BUDGET.md; test/meteo-ile.test.ts keeps all of KV's writes under `KV_WRITES_CEILING`).
 */
export const ISLAND_PAGES = new Set(["web:meteo", ...PAGES.filter((p) => p.commune).map((p) => `web:commune:${p.slug}`), ...PAGES.map((p) => `web:lieu:${p.slug}`)]);
/**
 * How long a view waits for the island's copy in KV, ms, when its data center's is older than FRESH_SECONDS: past it,
 * the data center's copy is served, as before. A read of KV slower than a tool call's time was seen three times on
 * 09/11/2026 (air:mesures); the home page's reader waits HOME_READER_WAIT_MS (800) in all, this included.
 */
export const ISLAND_PEEK_MS = 300;
/**
 * That wait when the data center has no copy at all, ms: past it, the page is built from nothing, 60 to 120 subrequests
 * and 3 to 8 s before the answer, or no live block for a person past WAIT_MS. From 19 to 21/11/2026, 8 % of the views
 * of /aujourdhui/<commune> waited more than 3 s (p99 6.9 s), mostly people and Facebook's preview from the groups'
 * links, each a whole build of web:lieu, while KV had a copy of the current revision 4 to 36 minutes old. Within the
 * view's own wait (`waitMs`, `withoutCopyMs`).
 */
export const ISLAND_ALONE_MS = 2000;

/**
 * The last copy of a page's data and when it was built, refreshed in the background when older than
 * FRESH_SECONDS. Null when there is none yet and it takes more than a few seconds to build.
 *
 * A copy of another revision (a deploy changed what its page shows) is built again at once; while that build is past
 * the wait, the copy is served as it is if it is less than KEEP_SECONDS old, `outdated` (not kept: web/site.ts), rather
 * than a page that says it is loading (29/10/2026, /actualites right after the deploy of #471). An older one is not:
 * what its page says in the present (« depuis 24 h », « suit la journée en direct ») would be wrong.
 *
 * `reader`: the fetcher of an AI assistant, which reads the page once and answers from it. It waits up to `waitMs`
 * for an old copy to be refreshed instead of getting it as it is; when it is a function, only if that says so
 * (`ReaderWaits`).
 *
 * `incomplete`: whether a copy lacks part of what it should show; such a copy is due after INCOMPLETE_RETRY_SECONDS.
 *
 * A copy made before the last midnight in La Réunion is due whatever its age, and every view waits up to `waitMs` for
 * it to be built again, as a reader does: what it says of the day (« aujourd'hui », the forecast's first day, a count
 * of days) would be yesterday's. Past the wait it is never served, with `old` or without: the page goes without its
 * live block (24/12/2026, the home page and /evenements were given copies of 23:45 to 23:58 after midnight). A copy
 * made at 23:58 is 3 minutes old at 00:01, within FRESH_SECONDS.
 *
 * `old`: what a view does with a copy too old to be told as the present (`OldCopy`).
 *
 * `withoutCopyMs`: how long a view waits for the build when this data center has no copy it can serve (none, or one
 * older than KEEP_SECONDS), in place of `waitMs`
 * (web/site.ts `withoutCopy`).
 */
/** Whether a reader waits for the refresh of the copy of `key`, `ageMs` old, rather than get it as it is. */
export type ReaderWaits = (key: string, value: unknown, ageMs: number) => boolean;

/**
 * A copy older than `afterMs`, or made before the last midnight in La Réunion: its refresh is waited for up to `waitMs`
 * (from the view's start), and past it the view gets no copy, its page without its live block, rather than one
 * whose figures would be taken for the present. From 12 to 14/11/2026, a page's own copy (web:lieu, web:commune) was
 * given 677 times to a reader while it was rebuilt, 316 minutes old in the middle, up to 24 h: each data center keeps
 * its own, rebuilt only by a view there (web/site.ts `oldCopy`).
 */
export interface OldCopy {
  afterMs: number;
  waitMs: number;
  /**
   * Past this age, ms (`afterMs` when not given), the data center's copy is of no use to the reader: the island's copy
   * in KV is waited for as when there is none (ISLAND_ALONE_MS). On 21/11/2026 at 19:35, resume_du_jour at
   * Saint-Pierre found its data center's web:lieu 5 h old, waited 300 ms for KV and left the weather out; the same
   * call a minute later had it.
   */
  uselessAfterMs?: number;
}

/** The copies whose refresh this isolate runs after an answer, by key (`snapshot`): one at a time each. */
const behind = new Set<string>();

/** As `snapshotOf`, noted for a slow view's line as « copie <key> » (attentes.ts). */
export function snapshot<T>(...args: Parameters<typeof snapshotOf<T>>): Promise<Cached<T> | null> {
  return attendu(`copie ${args[1]}`, snapshotOf<T>(...args));
}

async function snapshotOf<T>(
  cache: Cache,
  key: string,
  build: () => Promise<T>,
  background: Background,
  now = new Date(),
  waitMs = WAIT_MS,
  reader: boolean | ReaderWaits = false,
  incomplete?: (value: T) => boolean,
  old?: OldCopy,
  withoutCopyMs?: number,
): Promise<Cached<T> | null> {
  // Each build is measured: a tile is brought up to date only when what it took last time is left (web/site.ts).
  // The agendas' pages are also timed step by step, their copy's write included (web/mesure.ts).
  const m = MESURES.has(key) ? mesure() : undefined;
  const run = async () => {
    const t = Date.now();
    try {
      return await measured(key, build);
    } finally {
      if (m) [m.construction, m.finConstruction] = [Date.now() - t, Date.now()];
    }
  };
  const written = <C>(p: Promise<C>) => {
    if (m) p.then(() => m.finConstruction != null && (m.ecriture ??= Date.now() - m.finConstruction), () => undefined);
    return p;
  };
  // One read of the stores: a copy fresh in memory, else the newest there is (the data center's cache, KV behind it
  // for the shared copies); its refresh below starts from it rather than reading them again.
  const island = ISLAND_PAGES.has(key);
  // The island's copy waited for ISLAND_PEEK_MS at most, and that wait taken from the reader's (`waitMs`).
  const start = Date.now();
  // A copy the view would not serve (older than KEEP_SECONDS, or than what `old` takes) counts as none there.
  const uselessAfterMs = Math.min(KEEP_SECONDS * 1000, old?.uselessAfterMs ?? old?.afterMs ?? Infinity);
  const seen = await cache.peek<T>(key, now.getTime() - Math.min(FRESH_SECONDS, sinceMidnight(now)) * 1000, island ? Math.min(ISLAND_PEEK_MS, waitMs) : undefined,
    island ? Math.min(ISLAND_ALONE_MS, withoutCopyMs ?? waitMs) : undefined, now.getTime() - uselessAfterMs).catch(() => undefined);
  if (island) {
    waitMs = Math.max(0, waitMs - (Date.now() - start));
    if (withoutCopyMs != null) withoutCopyMs = Math.max(0, withoutCopyMs - (Date.now() - start));
  }
  const any = written(cache.getFrom(key, seen, KEEP_SECONDS, run, island ? FRESH_SECONDS : undefined));
  // A copy out of date by its revision alone (a deploy changed how the page is drawn), less than KEEP_SECONDS old,
  // made since midnight and young enough for `old`: served at once, its build behind, rather than after the whole wait
  // (800 ms for a reader, 4 s for a person on 19/11/2026, then the same copy). The first view in each data center after
  // a deploy gets the drawing before. The daily check of the sources (`reader` true, no `old`) still waits for the new
  // one, as a link's preview does.
  const seenAge = seen ? now.getTime() - seen.fetchedAt.getTime() : Infinity;
  if (seen?.outdated && (reader !== true || old) && seenAge < KEEP_SECONDS * 1000 && daysApart(seen.fetchedAt, now) === 0 && !(old && seenAge > old.afterMs)) {
    background(any.catch(() => undefined));
    // The same line as past the wait below: one count of the views given a copy of another revision.
    console.log(`copie ancienne servie pendant la construction : ${key}, révision ${seen.stamp ?? "sans"}→${stampOf(key, cache.version)}, âge ${Math.round(seenAge / 60_000)} min`);
    return seen;
  }
  let got: Cached<T> | null;
  try {
    // No copy in this data center that can be served (none at all, or older than KEEP_SECONDS, built again): the wait
    // of a view that would otherwise get the page without its live block. From 19/11 19:01 to 20/11/2026 11:41, after
    // #1132, five robots' 503 were still answered at 850 to 982 ms, a copy there but more than a day old: a page read
    // less than once a day in that data center.
    got = await within(any, seenAge < KEEP_SECONDS * 1000 ? waitMs : (withoutCopyMs ?? waitMs));
  } catch (err) {
    console.error(`page ${key} : données indisponibles`, why(err));
    return null;
  }
  if (!got) {
    background(any.catch(() => undefined));
    const age = seen && now.getTime() - seen.fetchedAt.getTime();
    // Of another revision and of the day only: one of the day before would say it as today's, as above.
    if (seen?.outdated && age! < KEEP_SECONDS * 1000 && daysApart(seen.fetchedAt, now) === 0) {
      console.log(`copie ancienne servie pendant la construction : ${key}, révision ${seen.stamp ?? "sans"}→${stampOf(key, cache.version)}, âge ${Math.round(age! / 60_000)} min`);
      return seen;
    }
    return null;
  }
  const yesterday = daysApart(got.fetchedAt, now) > 0;
  const freshFor = Math.min(incomplete?.(got.value) ? INCOMPLETE_RETRY_SECONDS : FRESH_SECONDS, sinceMidnight(now));
  const age = now.getTime() - got.fetchedAt.getTime();
  if (age > freshFor * 1000) {
    // A search engine's robot: a copy of the day younger than ROBOT_COPY_SECONDS, as it is, nothing built for it.
    if (isOnCopy() && !yesterday && age < ROBOT_COPY_SECONDS * 1000) return got;
    const tooOld = old && (yesterday || age > old.afterMs);
    const waits = yesterday || (typeof reader === "function" ? reader(key, got.value, age) : reader);
    // A refresh no one waits for, while this isolate already has one of this copy going: the copy as it is, no second
    // build (the Worker shares no build between requests, cache.ts `dedupe`).
    if (!tooOld && !waits && behind.has(key)) return got;
    const refreshed = () => written(cache.getFrom(key, got, freshFor, run, island ? FRESH_SECONDS : undefined)).catch((err) => console.error(`page ${key} : rafraîchissement impossible`, why(err)));
    // No one waits for it: started once the response is given (budget.ts `afterAnswer`), the copy served as it is.
    if (!tooOld && !waits) {
      behind.add(key);
      background(afterAnswer(refreshed).finally(() => behind.delete(key)));
      return got;
    }
    const logged = refreshed();
    if (tooOld) {
      const newer = await within(logged, Math.max(0, old.waitMs - (Date.now() - start)));
      // A refresh that failed gives the same copy back: refused as well.
      if (newer && newer.fetchedAt > got.fetchedAt) return newer;
      // Counted in the logs: how often a view went without its live block rather than get an old copy.
      console.log(`copie refusée pour son âge : ${key}, âge ${Math.round(age / 60_000)} min${yesterday ? ", d'avant minuit" : ""}`);
      background(logged);
      return null;
    }
    if (waits) {
      const newer = await within(logged, waitMs);
      // A refresh that failed gives the last copy back, `stale`: of the day before, refused as below.
      if (newer && !(yesterday && newer.stale)) return newer;
      // A copy of the day before is refused even when the page passes no `old`: past the wait, the page goes without its
      // live block rather than say yesterday's day as today's (24/12/2026 at 00:05, /evenements/… gave a copy of 23:45).
      if (yesterday) {
        console.log(`copie refusée pour son âge : ${key}, âge ${Math.round(age / 60_000)} min, d'avant minuit`);
        background(logged);
        return null;
      }
      // The reader got the copy as it was: its age, to see what an assistant was given (the home page waits 800 ms).
      console.log(`copie servie au lecteur pendant son rafraîchissement : ${key}, âge ${Math.round(age / 60_000)} min`);
    }
    behind.add(key);
    background(logged.finally(() => behind.delete(key)));
  }
  return got;
}
