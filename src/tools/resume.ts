/**
 * « Résumé du jour » for a place (resume_du_jour): the weather measured now and forecast for today, the vigilance, the
 * sea, the electricity, the roads and the news of the commune, its water cuts and its events of the day, its town hall
 * and its sun, its market of the day, the state of its déchèteries (TCO, CASUD), the month's fuel prices and where to find the
 * duty pharmacy, in one call. Cut from the copies the site's pages keep (web/site.ts): only read, never built while the
 * call waits, so a call costs a dozen reads at most. A part without a recent copy is left out and named in
 * `non_inclus`, with the tool that answers it; the oldest of them is brought up to date after the answer when what
 * its build took last time is left of the invocation's subrequests.
 */
import { afterAnswer, costOf, left, measured } from "../budget.js";
import { breakerMs, type Cache, type Cached } from "../cache.js";
import { deNom } from "../articles.js";
import { distributeur, nomDit, partageLu, SITES_DISTRIBUTEURS } from "../eau/distributeurs.js";
import { distanceKm, jourEnLettres, localTime } from "../geo.js";
import { apart, noteLecture } from "../lectures.js";
import { normalize, type Place, resolvePlace, wholeIsland } from "../places/resolve.js";
import * as atmo from "../providers/atmo.js";
import * as cal from "../providers/calendrier.js";
import { SOLEIL_NOTE } from "./calendrier.js";
import * as actuSource from "../providers/actualites.js";
import * as annuaire from "../providers/annuaire.js";
import { phases, SOURCE as FUEL_SOURCE } from "../providers/carburants.js";
import * as edf from "../providers/edf.js";
import * as rt from "../providers/gtfsrt.js";
import * as transit from "../providers/transit.js";
import * as sante from "../sante/etablissements.js";
import * as col from "../vie/collecte.js";
import * as dech from "../vie/decheteries.js";
import * as marches from "../vie/marches.js";
import * as mf from "../providers/vigilance.js";
import * as volcanSrc from "../providers/volcan.js";
import { AGENDAS } from "../providers/agenda.js";
import { type Reading, why } from "../types.js";
import {
  type ActualitesAnswer,
  type AgendaAnswer,
  type AirAnswer,
  type Background,
  buildActualites,
  buildAgenda,
  buildAir,
  buildCalendrier,
  buildCommune,
  buildCoupures,
  buildCourant,
  buildDechets,
  buildElectricite,
  buildPlace,
  buildSea,
  buildTrafic,
  buildVolcan,
  type CalendrierAnswer,
  type CommuneData,
  type CoupuresAnswer,
  type Credit,
  type DechetsAnswer,
  type ElectriciteAnswer,
  FRESH_SECONDS,
  type HomeData,
  ISLAND_PEEK_MS,
  joursDuJour,
  type PlaceData,
  type SeaData,
  snapshot,
  type StationAnswer,
  type StationNow,
  type TraficAnswer,
  type VolcanAnswer,
  withoutForecast,
} from "../web/data.js";
import { anchorOf } from "../web/decheteries.js";
import { coastal, meteoPath, PAGES, pageOf, type PlacePage, PRINCIPAL, slugify } from "../web/places.js";
import { luLe, occurrences, repris, rienAnnonce, silentOf, sourcesServies } from "./agenda.js";
import { etatDit, HORAIRES_A_SAVOIR, hoursOn, openNow } from "./annuaire.js";
import { priceLine } from "./carburants.js";
import { ecoles, resumeLine } from "./ecoles.js";
import { compteAvis, muetPour } from "./coupures.js";
import { aheadRows, type CourantAnswer, followed, injoignable, shortOf } from "./courant.js";
import { when } from "./injoignable.js";
import { SITE_URL } from "./citer.js";
import * as elus from "../vie/elus.js";
import { PERIMEE_MIN, perimeeTexte } from "./electricite.js";
import { a, ailleurs, credits, de, fourchette, fr, le, notFound, placeBlock, placeWarning, show, text, when as measuredAt } from "./format.js";
import { coastText, cyclone, cycloneOn, forZone, zoneLevels, zoneShort, zoneText } from "./vigilance.js";
import { instant, type InfoRow } from "./actualites.js";
import * as inforoute from "../inforoute.js";
import { ENDS as LITTORAL_ENDS, forSummary, littoral, NONE as LITTORAL_NONE } from "./littoral.js";
import { enTete, fit, mieux } from "./representativeness.js";
import { amateur, natureStation, NETWORKS, OLD_MINUTES, stationCommune } from "./meteo.js";
import { boueeEau, SEA_SOURCES } from "./mer.js";
import * as candhis from "../providers/candhis.js";
import { alerteVolcan, releaseDay } from "../web/volcan-alerte.js";
import { ACCUEIL, NOTE_ACCUEIL } from "../providers/accueils-medias.js";

// How old an announcement of the route du Littoral may be to be told in a summary.
const LITTORAL_SUMMARY_HOURS = 12;

/** The copies a summary is cut from, each null or missing when there is none recent enough. */
export interface ResumeCopies {
  meteo?: Cached<PlaceData> | null;
  commune?: Cached<CommuneData> | null;
  vigilance?: Cached<mf.Vigilance> | null;
  air?: Cached<AirAnswer> | null;
  mer?: Cached<SeaData> | null;
  electricite?: Cached<ElectriciteAnswer> | null;
  actualites?: Cached<ActualitesAnswer> | null;
  trafic?: Cached<TraficAnswer> | null;
  coupures?: Cached<CoupuresAnswer> | null;
  agenda?: Cached<AgendaAnswer> | null;
  calendrier?: Cached<CalendrierAnswer> | null;
  dechets?: Cached<DechetsAnswer> | null;
  courant?: Cached<CourantAnswer> | null;
  volcan?: Cached<VolcanAnswer> | null;
  /** The Région's road communiqués in force that name the commune (src/inforoute.ts); not a copy of a page. */
  inforoute?: inforoute.Communique[];
}
type Part = Exclude<keyof ResumeCopies, "vigilance" | "inforoute">;
/** A part left out of the summary, why, and the tool that answers it. */
export interface LeftOut {
  partie: string;
  raison: string;
  outil: string;
  /** The page of rundata.re that shows it. */
  page: string;
}

interface Copy {
  key: string;
  build: (cache: Cache, now: Date) => Promise<unknown>;
  /** How old a copy may be and still say something of today, in minutes. */
  max: number;
  /** A copy of another day says nothing of today: an air index, the holidays. */
  sameDay?: boolean;
  /** What the part is, for `non_inclus`, and the tool that answers it. */
  nom: string;
  outil: string;
  /** Its page on the site, from the root. */
  page: string;
  /**
   * Built by the scheduled event only (web/partagees.ts), which reads its sources slowly: a page builds it only when it
   * has no copy at all, never to bring one up to date (web:courant: five mairies' sites, read again by two pages within
   * the same minute three times on 20/11/2026).
   */
  cron?: true;
}

const H = 60;
const SEA = "température de la mer";
/** The weather's copy kept in the summary for this long at most, minutes: past it, left out (usable()). */
const METEO_MAX_MIN = 30;
/** The weather of the place's copy, measured and forecast, in `non_inclus` when it is left out. */
export const METEO_NOM = "météo mesurée et prévue";

/** The copies of the commune's summary, for a place with its own weather page or not. */
function copiesOf(commune: PlacePage, place: PlacePage): Record<Part, Copy | undefined> {
  return {
    meteo: { key: `web:lieu:${place.slug}`, build: (c, now) => buildPlace(c, place, now), max: METEO_MAX_MIN, nom: METEO_NOM, outil: "meteo_actuelle et prevision_meteo", page: meteoPath(place.slug) },
    commune: { key: `web:commune:${commune.slug}`, build: (c, now) => buildCommune(c, commune, now), max: 24 * H, nom: "mairie et info trafic des bus", outil: "annuaire_services_publics et transports", page: `/communes/${commune.slug}` },
    air: { key: "web:air", build: buildAir, max: 12 * H, sameDay: true, nom: "qualité de l'air", outil: "qualite_air", page: "/air" },
    mer: coastal(commune) ? { key: "web:mer", build: buildSea, max: 36 * H, nom: SEA, outil: "temperature_mer", page: "/mer" } : undefined,
    electricite: { key: "web:electricite", build: buildElectricite, max: H, nom: "électricité", outil: "electricite", page: "/electricite" },
    actualites: { key: "web:actualites", build: buildActualites, max: 2 * H, nom: "actualités de la commune", outil: "actualites", page: "/actualites" },
    trafic: { key: "web:trafic", build: buildTrafic, max: 2 * H, nom: "routes, circulation et prix des carburants", outil: "actualites (sujet routes) et annuaire_services_publics (carburants)", page: "/trafic" },
    coupures: { key: "web:coupures", build: buildCoupures, max: 3 * H, nom: "coupures d'eau", outil: "coupures_eau", page: `/coupures-eau/${commune.slug}` },
    // Not sameDay: the copy lists two weeks and the day's events are taken from it by date, each with the hour its
    // source was read. A data center's copy of the day before was refused after midnight, the events left out until
    // the refresh after the answer (24/11/2026 at 03:32, a copy of 15:19).
    agenda: { key: "web:agenda", build: buildAgenda, max: 24 * H, nom: "événements du jour", outil: "evenements", page: "/evenements" },
    calendrier: { key: "web:calendrier", build: buildCalendrier, max: 24 * H, sameDay: true, nom: "jour férié et vacances", outil: "calendrier", page: "/calendrier" },
    // Only the TCO publishes the state of its skips: the other communes have no such part.
    dechets: dech.LIVE_COMMUNES.includes(commune.nom)
      ? { key: "web:dechets", build: buildDechets, max: 3 * H, nom: "état des déchèteries", outil: "annuaire_services_publics", page: `/decheteries#${anchorOf(commune.nom)}` }
      : undefined,
    // Only the mairies that relay EDF's notices: elsewhere nothing is said, rather than the same « we do not know » each day.
    courant: followed(commune.nom)
      ? { key: "web:courant", build: buildCourant, max: 6 * H, nom: "coupures d'électricité relayées par la mairie", outil: "electricite", page: "/electricite#coupures", cron: true }
      : undefined,
    // The communes of the volcano: the Enclos and the RN2 of the lava flows (Sainte-Rose, Saint-Philippe), the road of
    // the volcano (Le Tampon), the south flank (Saint-Joseph). Elsewhere the volcano is not the day's news.
    volcan: VOLCANO_COMMUNES.includes(commune.nom)
      ? { key: "web:volcan", build: buildVolcan, max: 3 * H, nom: "volcan", outil: "volcan_seismes", page: "/volcan" }
      : undefined,
  };
}

/** The communes whose summary says the volcano's state (copiesOf). */
export const VOLCANO_COMMUNES = ["Sainte-Rose", "Saint-Philippe", "Le Tampon", "Saint-Joseph"];

const COMMUNES = PAGES.filter((p) => p.commune);
const localDay = (d: Date) => new Date(d.getTime() + 4 * 3600_000).toISOString().slice(0, 10);
const hhmm = (d: Date) => localTime(d).split(" ")[1];
const DAY_FR = new Intl.DateTimeFormat("fr-FR", { timeZone: "Indian/Reunion", weekday: "long", day: "numeric", month: "long" });
// The news of the roads: their subjects (actualites), and how far back a headline still says something of today.
const ROADS = ["route", "mobilisation"];
const NEWS_HOURS = 12;
const NEWS_MAX = 4;
// The events of the day shown, the others counted and left to evenements: on the holiday of 11/11/2026, a full list of 10
// took Saint-Paul's summary to 11.8 KB, past the check's 10.5 KB (src/bin/check-sources.ts), each event ~250 bytes.
// resume()'s answer is kept in no copy: it is computed at each view (web/site.ts) and each call of the tool, from the
// copies, so no RENDU_REVISION to raise (web/revisions.ts).
const EVENTS_MAX = 5;
/** A commune's own site read within this many hours is said to announce nothing today; older, said as not read again since. */
export const SITE_RELU_HEURES = 24;
// A build whose cost was measured neither in this isolate nor with its copy is taken to cost this much (web/site.ts
// does the same).
const COST_UNKNOWN = 25;

/**
 * « 1 avis de coupure d'eau », the other notices (quality, return to normal) and those saying not to drink the water
 * apart: neither is a cut (tools/coupures.ts, compteAvis).
 */
function waterCount(avis: { titre: string; coupure?: unknown; ne_pas_boire?: boolean }[]): string {
  const c = compteAvis(avis);
  const parts = [
    c.coupures ? `${c.coupures} avis de coupure d'eau` : "",
    c.autres ? `${c.autres} ${c.coupures ? `autre${c.autres > 1 ? "s" : ""} ` : ""}avis sur l'eau` : "",
    c.ne_pas_boire ? `${c.ne_pas_boire} avis d'eau à ne pas boire dans les secteurs ${c.ne_pas_boire > 1 ? "des avis" : "de l'avis"}` : "",
  ].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")}, et ${parts.at(-1)}` : parts.join("");
}

const MARKETS_NOT_ALL = "D'après OpenStreetMap et les sites des mairies : tous les marchés n'y sont pas, et les jours peuvent avoir changé.";
const NO_DUTY = "rundata.re ne sait pas quelle pharmacie est de garde : seuls 3237.fr et le 32 37 le disent.";
const FUEL_NOTE = "Prix maximum fixés chaque mois par le préfet, les mêmes dans toute l'île.";

/** « sans plomb 2,00 €/L, gazole 1,80 €/L », as the prices are worded everywhere. */
function fuelShort(p: { produits: { produit: string; prix_eur: number }[] }): string {
  const litre = (re: RegExp, nom: string) => {
    const x = p.produits.find((y) => re.test(y.produit));
    return x ? `${nom} ${x.prix_eur.toFixed(2).replace(".", ",")} €/L` : "";
  };
  return [litre(/^supercarburant$/i, "sans plomb"), litre(/^gazole$/i, "gazole")].filter(Boolean).join(", ");
}

const NO_JAMS = "rundata.re ne mesure pas les bouchons : voir la carte officielle des bouchons, accidents et travaux sur https://www.infotrafic.re/ (Région Réunion), et https://rundata.re/trafic.";

/**
 * Why a part is left out when its copy was built by another revision (cache.ts, `outdated`): what it holds may be what
 * the code no longer allows (an event of an agenda since left unread), so it is not served, and is built again.
 */
export const UPDATING = "se met à jour, réessayer dans quelques minutes";

/**
 * Today's holiday and school holidays, and tomorrow's holiday: on the eve of All Saints' Day (31/10/2026) the block was
 * empty while calendrier said it. Undefined when there is nothing to say. The copy is today's (`sameDay`).
 */
function calendrierDuJour(c: CalendrierAnswer) {
  const out = {
    jour_ferie: c.jours_feries?.aujourd_hui ?? undefined,
    jour_ferie_demain: c.jours_feries?.prochains?.find((p) => p.dans_jours === 1)?.nom,
    vacances_scolaires: c.vacances_scolaires?.en_cours?.nom,
  };
  return Object.values(out).some((v) => v != null) ? out : undefined;
}

/** Whether a copy is recent enough for the summary of today. */
function usable(c: Copy, copy: Cached<unknown> | null | undefined, now: Date): copy is Cached<unknown> {
  if (!copy) return false;
  if (now.getTime() - copy.fetchedAt.getTime() > c.max * 60_000) return false;
  return !c.sameDay || localDay(copy.fetchedAt) === localDay(now);
}

/**
 * EDF's latest line past PERIMEE_MIN, said as electricite and /electricite say it: a line of Friday given on Monday was
 * read as the day's electricity (audit of the AI tools, 23/11/2026). Its age now: the copy's, plus the time since it was built.
 */
export function prodAge(prod: { heure_mesure: string; age_min?: number }, fetchedAt: Date, now: Date) {
  if (typeof prod.age_min !== "number") return {};
  const age = prod.age_min + Math.max(0, Math.round((now.getTime() - fetchedAt.getTime()) / 60_000));
  if (age <= PERIMEE_MIN) return {};
  return { perimee: true, avertissement: perimeeTexte(prod.heure_mesure.replace(" heure de La Réunion", ""), age) };
}

function weather(d: PlaceData, fetchedAt: Date, now: Date) {
  // A station far below or on the other side says little of the place: one that stands for it, when there is one.
  const s = enTete(d.meteo?.stations);
  // From today's, a copy of before midnight starting with yesterday (web/data.ts).
  const jours = joursDuJour(d.prevision?.jours, fetchedAt, now);
  // In the evening, tomorrow too: what is left of today is short.
  const evening = new Date(now.getTime() + 4 * 3600_000).getUTCHours() >= 17;
  if (!s && !jours.length) return undefined;
  // The UV index MEASURED at Moufia, near it, with its scope and CAMS's forecast for the place (avis n° 36, 19/12/2026):
  // the forecast's block of the place's copy, said for the day the copy was built only.
  const jour = (t: Date) => new Date(t.getTime() + 4 * 3600_000).toISOString().slice(0, 10);
  const uvMesure = jour(fetchedAt) === jour(now) ? d.prevision?.indice_uv_mesure : undefined;
  return {
    ...(uvMesure && { indice_uv_mesure: uvMesure }),
    mesure: s
      ? { station: s.station, commune: s.commune, altitude_m: s.altitude_m, distance_km: s.distance_km, heure_mesure: s.heure_mesure, mesures: s.mesures, avertissements: s.avertissements?.length ? s.avertissements : undefined }
      : undefined,
    prevision: jours.length
      ? { avertissement: "PRÉVISION de modèle, pas une mesure.", aujourd_hui: jours[0], demain: evening ? jours[1] : undefined, modele: d.prevision?.modele?.nom }
      : undefined,
  };
}

function vigilance(p: PlacePage, v: mf.Vigilance, now: Date) {
  // The zone of Météo-France, as its own, the commune only said to be in it: never a colour given to a commune.
  const zone = mf.ZONE_OF_COMMUNE[p.nom];
  const name = zoneShort(zone);
  const cyc = v.zones[mf.ISLAND]?.[mf.CYCLONE] ?? [];
  const alert = cycloneOn(cyc, now);
  return {
    zone: name || undefined,
    // « Vigilance météo : pas de vigilance pour l'Ouest (Météo-France), la zone de Saint-Paul. », « la zone du Tampon »: the zone named, never the commune coloured.
    maintenant: `Vigilance météo : ${zoneText(v, zone, now)} ${forZone(name)} (Météo-France), la zone ${de(p.nom)}.`,
    au_dessus_du_vert: zoneLevels(v, zone, now).above.length > 0,
    vagues_submersion: coastal(p) ? coastText(v) : undefined,
    alerte_cyclonique: alert ? cyclone(v, now) : undefined,
    /** The schools closed by the cyclone alert in force, in the validated words (tools/ecoles.ts). */
    ecoles: resumeLine(ecoles(v, now)),
    emise: localTime(new Date(v.emise)),
    officiel: mf.officiel(alert ? mf.OFFICIEL_CYCLONE : mf.OFFICIEL_VIGILANCE),
  };
}

/** The satellite's water temperature off the commune, and the sources of that copy (the sea's page, or else the weather page's). */
function seaSatellite(p: PlacePage, mer: SeaData | undefined, place: PlaceData | undefined) {
  const beaches = mer?.plages.filter((b) => b.commune === p.nom && b.valeur != null) ?? [];
  if (beaches.length) {
    const v = beaches.map((b) => b.valeur!);
    const [lo, hi] = [Math.round(Math.min(...v)), Math.round(Math.max(...v))];
    const row = { temperature_eau: lo === hi ? `${lo} °C` : `${lo} à ${hi} °C`, au_large_de: beaches.map((b) => b.nom), jour_mesure: beaches.map((b) => b.jour!).sort().pop(), mesure: "satellite" };
    return { row, sources: seaSources(mer!.sources) };
  }
  const m = place?.mer?.mesure;
  return m ? { row: { temperature_eau: m.temperature_eau, jour_mesure: m.jour_mesure, mesure: "satellite, au large" }, sources: seaSources(place!.mer!.sources) } : undefined;
}

/** The nearest buoy of /mer's copy that measured the water, as temperature_mer takes it (boueeEau, tools/mer.ts). */
const seaBuoy = (p: PlacePage, mer: SeaData | undefined, now: Date) => boueeEau(mer?.bouees ?? [], p.place, now);

/**
 * The water's temperature off the commune: the buoy first when one measures near it, then the satellite (the validated
 * rule of 24/11/2026: « la bouée d'abord quand elle mesure », the satellite said as such); the satellite alone else.
 */
function sea(p: PlacePage, mer: SeaData | undefined, place: PlaceData | undefined, now: Date) {
  const sat = seaSatellite(p, mer, place);
  const near = seaBuoy(p, mer, now);
  if (!near) return sat;
  const row = {
    temperature_eau: near.b.temperature_eau!,
    mesure: `bouée ${near.b.bouee} du Cerema, à ${fr(Math.round(near.km))} km, à ${near.b.mesuree_a.split(" ").pop()}`,
    bouee: near.b.bouee,
    reseau: near.b.reseau,
    distance_km: Math.round(near.km * 10) / 10,
    mesuree_a: near.b.mesuree_a,
    ...(sat ? { satellite: sat.row } : {}),
  };
  return { row, sources: credits([candhis.SOURCE]).concat(sat?.sources ?? []) };
}

const SATELLITES = SEA_SOURCES.map((x) => x.nom);

/**
 * The summary gives the water's temperature only, a measure by satellite: the satellites' sources, not the forecast of
 * the waves nor the tide gauges of /mer. A copy whose list names no satellite keeps it whole (rule 3, never fewer).
 */
function seaSources(all: Credit[] | undefined): Credit[] | undefined {
  const own = all?.filter((c) => SATELLITES.includes(c.source)) ?? [];
  return own.length ? own : all;
}

/**
 * The commune's ATMO index only: Atmo Réunion's, not the measures at the stations nor the amateur sensors, which the
 * summary does not give; nothing when the commune has no index in the copy. A list without the index's keeps it whole.
 */
function airSources(shown: boolean, all: Credit[] | undefined): Credit[] | undefined {
  if (!shown) return undefined;
  const own = all?.filter((c) => c.source === atmo.SOURCE.nom) ?? [];
  return own.length ? own : all;
}

/**
 * The volcano's state for a commune of the volcano (VOLCANO_COMMUNES), from the copy of /volcan, whose level and
 * eruption are the official texts' alone (tools/volcan.ts): the ORSEC level and who gives it, the eruption when one is
 * under way, the prefecture's release. pitonlive.com is never here, as on the banner of the pages (web/volcan-alerte.ts).
 */
function volcano(v: VolcanAnswer) {
  const e = v.etat;
  if (!e || typeof e !== "object") return undefined;
  const a = alerteVolcan(v);
  const niveau = e.niveau_inconnu ? undefined : e.niveau_orsec;
  const by = e.niveau_ovpf ? "OVPF" : "préfecture";
  const eruption = a?.eruption === true;
  const eruptionBy = e.eruption_ovpf?.en_cours ? "OVPF" : "préfecture";
  const c = e.communique_prefecture;
  return {
    texte: `volcan : ${eruption ? `éruption en cours (${eruptionBy}), ` : ""}${niveau ? `niveau ${niveau} du plan ORSEC (${by})` : `niveau du plan ORSEC ${e.niveau_orsec}`}`,
    bloc: {
      niveau_orsec: e.niveau_orsec,
      niveau_d_apres: niveau ? (by === "OVPF" ? volcanSrc.OVPF.organisme : "préfecture de La Réunion") : undefined,
      eruption_en_cours: eruption ? `oui, d'après ${eruptionBy === "OVPF" ? "l'OVPF" : "la préfecture"}` : undefined,
      alerte: !!a,
      communique_prefecture: c ? { titre: c.titre, lien: c.lien, jour: releaseDay(c) } : undefined,
      ovpf: e.niveau_ovpf ?? (e.eruption_ovpf?.en_cours ? { date: e.eruption_ovpf.date, lien: e.eruption_ovpf.lien } : undefined),
      page: `${SITE_URL}/volcan`,
    },
  };
}

/** The volcano's sources: the prefecture's and the OVPF's texts, not the seismic catalogue nor pitonlive.com. */
function volcanoSources(all: Credit[] | undefined): Credit[] | undefined {
  const own = all?.filter((c) => c.source === volcanSrc.PREFECTURE.nom || c.source === volcanSrc.OVPF.nom) ?? [];
  return own.length ? own : all;
}

// The ATMO index of the summary is Atmo Réunion's forecast for the day (qualite_air says the same).
const AIR_NATURE = "PRÉVISION du jour, calculée par Atmo Réunion : pas une mesure.";

/** The town hall's hours of a day its directory entry gives none for (a weekend, a weekday it never opens): the whole day. */
export const MAIRIE_FERMEE = "fermée aujourd'hui";

/**
 * Today is a holiday: the town hall's published hours are a week's, so it is said probably closed, never « ouverte »
 * (11/11/2026 would have said it open at 10:00 in the 24 communes).
 */
const holidayText = (nom: string) => `Aujourd'hui est férié (${nom}) : la mairie est sans doute fermée, à vérifier auprès d'elle.`;

/** « 1,5 km », « 11 km ». */
const km = (d: number) => (d < 10 ? `${d.toFixed(1).replace(".", ",")}\u00a0km` : `${Math.round(d)}\u00a0km`);

// A link to a medium's home page (Freedom, as its terms ask) says so, in the actualites tool's words (lien_accueil).
const newsRow = (i: ActualitesAnswer["infos"][number]) => ({
  quand: i.quand,
  media: i.media,
  titre: i.titre,
  lien: i.lien,
  lien_accueil: ACCUEIL[i.media] === i.lien ? NOTE_ACCUEIL[i.media] : undefined,
});

/**
 * The sources of the weather shown, never those of what the summary does not say: the network of the station given
 * (Météo-France for a station of Météo-France, not the airports' METAR nor the wind beacons), and the forecast's when a
 * day of it is given. The radar is not in the summary. Rule 3: what is credited is what the answer holds.
 */
function weatherSources(d: PlaceData | undefined, w: ReturnType<typeof weather>): Credit[] {
  if (!d || !w) return [];
  const all = d.meteo?.sources ?? [];
  const s = w.mesure ? enTete(d.meteo?.stations) : undefined;
  const network = s && NETWORKS.find((n) => n.id === s.source)?.nom;
  const own = network ? all.filter((c) => c.source === network) : [];
  // A measure shown whose network is not told (no station, an id NETWORKS lacks, a list without it): every network, as
  // for an agenda not told, never a measure credited to no one.
  return [...(w.mesure ? (own.length ? own : all) : []), ...(w.prevision ? (d.prevision?.sources ?? []) : [])];
}

/**
 * The agendas of the events the summary gives, not every agenda of the island read for /evenements: an event is
 * credited to the agenda that publishes it (its `publie_par`). One whose agenda is not told (proposed on rundata.re, read
 * on an association's platform, its state from the news) keeps the whole list, never fewer sources than the answer holds.
 */
function agendaSources(events: { publie_par: string; statut_d_apres?: unknown }[], all: Credit[] | undefined): Credit[] | undefined {
  if (!events.length) return undefined;
  const of = events.map((e) => (e.statut_d_apres ? [] : AGENDAS.filter((a) => a.nom === e.publie_par)));
  if (of.some((x) => !x.length)) return sourcesServies(all);
  return sourcesServies(credits(of.flat().map((a) => a.source)));
}

/** Every source the parts used, once each. */
function sourcesOf(lists: (Credit[] | undefined)[]): Credit[] {
  const seen = new Set<string>();
  return lists.flat().filter((c): c is Credit => !!c && !seen.has(c.source) && !!seen.add(c.source));
}

export type Resume = ReturnType<typeof resume>;

/**
 * The summary of one commune, from the copies given (each recent enough, or missing): what the tool answers and the
 * page shows. The weather is that of the place asked when it has its own page (Maïdo, Hell-Bourg), else the commune's.
 * `lieu`: the place asked when it is not the commune and has no weather page of its own (a beach, a quarter).
 * `meteoDuLieu`: how much of the weather given is the place's own (resumeDuJour builds it at the place): all of it, or
 * its measure only, the forecast being the commune's centre's (`"mesure"`, said so). Without it, all of it is the
 * centre's, said with how far it is from the place (Boucan Canot, 04/11/2026: the station and its distance were the
 * centre of Saint-Paul's, 11 km away, and the forecast's rain 8 times the beach's).
 */
export function resume(commune: PlacePage, l: ResumeCopies, now: Date, leftOut: LeftOut[] = [], lieu?: { nom: string; lon: number; lat: number }, meteoDuLieu?: "tout" | "mesure") {
  const today = localDay(now);
  const nom = commune.nom;
  const w = l.meteo ? weather(l.meteo.value, l.meteo.fetchedAt, now) : undefined;
  const away = lieu && w ? distanceKm(commune.place.lon, commune.place.lat, lieu.lon, lieu.lat) : 0;
  const far = !!lieu && away >= 1;
  const centre = far && !meteoDuLieu ? `météo du centre ${de(nom)}, à ${km(away)} ${de(lieu!.nom)}` : undefined;
  // The place's own measure under the centre's forecast: the forecast said as the centre's, where it is given.
  const forecastAway = far && meteoDuLieu === "mesure";
  const meteo = w && centre
    ? { ...w, lieu: `centre ${de(nom)}`, avertissement: `Météo du centre ${de(nom)}, à ${km(away)} ${de(lieu!.nom)} : la station, sa distance et la prévision sont celles du centre. Pour ${le(lieu!.nom)} même : meteo_actuelle et prevision_meteo.` }
    : w && forecastAway && w.prevision
      ? { ...w, lieu: lieu!.nom, avertissement: `Prévision du centre ${de(nom)}, à ${km(away)} ${de(lieu!.nom)}\u00a0: celle ${de(lieu!.nom)} n'a pas pu être calculée cette fois. La mesure est celle de la station la plus proche ${de(lieu!.nom)}.` }
      : w && lieu && meteoDuLieu ? { ...w, lieu: lieu.nom } : w;
  const news = [...(l.actualites?.value.en_direct ?? []), ...(l.actualites?.value.infos ?? [])]
    .filter((i) => i.communes?.includes(nom) && now.getTime() - Date.parse(instant(i.publie, now)) < NEWS_HOURS * 3600_000);
  const roads = news.filter((i) => i.sujets?.some((s) => ROADS.includes(s)));
  // The Région's communiqués in force that name the commune: a closure, said in the summary and under `circulation`.
  const region = inforoute.enCours(l.inforoute ?? [], now);
  const others = news.filter((i) => !roads.includes(i));
  // At either end of the route du Littoral, its announcement of the last hours: from the news already read, none older.
  // A day alone (`instant`) taken as its noon for the comparisons, as the provider dates it.
  const asRead = (r: InfoRow) => ({ ...r, publie: instant(r.publie, now), heure: r.il_y_a != null });
  const read = l.actualites && {
    infos: [...l.actualites.value.en_direct, ...l.actualites.value.infos].map(asRead),
    prefecture: l.actualites.value.prefecture.map((r) => ({ ...r, publie: instant(r.publie, now), heure: false })),
  };
  // None in the last hours: said so (the validated words) when the copy reaches that far back, a copy cut short
  // (NEWS_LISTED, web/data.ts) could have left one out; and not when an older one was read, which is not « none ».
  const covered = !!read && read.infos.some((i) => now.getTime() - Date.parse(i.publie) >= LITTORAL_SUMMARY_HOURS * 3600_000);
  const road = LITTORAL_ENDS.includes(nom) && read
    ? forSummary(littoral(read, now, LITTORAL_SUMMARY_HOURS), now) ?? (covered && !littoral(read, now) ? LITTORAL_NONE : undefined)
    : undefined;
  const avis = l.coupures?.value.avis.filter((n) => n.communes.includes(nom)) ?? [];
  const dist = distributeur(nom, now);
  // Its distributor's feed did not answer at the last read (tools/coupures.ts).
  const waterSilent = dist?.avis ? muetPour(l.coupures?.value.injoignable, nom, avis.length, now) : undefined;
  const events = (l.agenda?.value.evenements ?? []).filter((r) => r.commune === nom && repris(r) && occurrences(r).some((o) => o.du <= today && today <= o.au));
  // The commune's own agendas that did not answer (its site's news, read by the scheduled event): said with the hour
  // of the try, so that the other sources' events are not read as the whole of the commune's day (rule 3 ter).
  const eventsSilent = l.agenda ? silentOf(l.agenda.value.indisponible, nom, localTime(l.agenda.fetchedAt), now, l.agenda.value.non_lus, l.agenda.value.illisibles) : [];
  // In a few words, as the commune's tile says it (web/liens.ts): « site de la Ville de Saint-Denis sans réponse (le 20/11 à 05:40) ».
  // A site that answered but could not be read: « lecture échouée », as the commune's tile says it (01/12/2026).
  const eventsSaid = eventsSilent.map((x) => `${x.site.replace(/^le /, "")}${x.illisible ? "\u00a0: lecture échouée" : " sans réponse"} (${when(x.at)})`).join(", ");
  // Its own site read, none today: said with the hour of the read, as evenements says it, so that « aucun » is not
  // taken for a commune not read (23/11/2026). Read more than a day ago, « none » is no longer said: the site may have
  // published since. Not when its site is already said without answer.
  const sitesRead = events.length || eventsSilent.length ? [] : (l.agenda?.value.sites_lus?.[nom] ?? []).map((x) => ({ ...x, a_jour: now.getTime() - Date.parse(x.lu_le) < SITE_RELU_HEURES * 3600_000 }));
  const sitesFresh = rienAnnonce(sitesRead.filter((x) => x.a_jour));
  const sitesOld = sitesRead.filter((x) => !x.a_jour).map((x) => `le ${x.site} n'a pas pu être relu depuis ${luLe(x.lu_le)}`).join(", ");
  const sitesSaid = `${sitesFresh ? `, ${sitesFresh}` : ""}${sitesOld ? `\u00a0; ${sitesOld}` : ""}`;
  // The EVENTS_MAX shown: those with a state first (ANNULÉ, REPORTÉ, complet), which the server's rule says first and
  // which no one should travel for, the others in the agenda's order; the same list credited.
  const shown = [...events.filter((r) => r.statut), ...events.filter((r) => !r.statut)].slice(0, EVENTS_MAX);
  const mairie = l.commune?.value.mairie;
  const open = mairie ? openNow(mairie, now) : null;
  // Today's holiday, from the calendar's copy of today (sameDay); without it, computed (feries.ts), as the markets do:
  // the copy of the day before is refused at midnight and made again only at 00:10, and the town hall was said « ouvre à
  // 07:30 » on the 01/01 in between.
  const calcule = marches.ferieDu(today);
  const ferie = l.calendrier ? (l.calendrier.value.jours_feries?.aujourd_hui ?? undefined) : calcule && calcule[0].toUpperCase() + calcule.slice(1);
  const volc = l.volcan && VOLCANO_COMMUNES.includes(nom) ? volcano(l.volcan.value) : undefined;
  const sun = cal.sun(today, commune.place.lon, commune.place.lat, cal.horizonDe(commune.place));
  const prod = l.electricite?.value.production;
  const airHere = l.air?.value.communes?.find((x) => normalize(x.commune) === normalize(nom));
  const c = l.calendrier?.value;
  const v = l.vigilance ? vigilance(commune, l.vigilance.value, now) : undefined;
  // Without the sea's page, the weather page's own reading of the sea, when it has one: then the sea is not left out.
  const seaPart = coastal(commune) ? sea(commune, l.mer?.value, l.meteo?.value, now) : undefined;
  const mer = seaPart?.row;
  const out = mer ? leftOut.filter((x) => x.partie !== SEA) : leftOut;
  // Held today, then those open all week, then those whose days no source gives, with the town hall's page.
  const held = marches.heldOn(nom, now);
  // A market held today by its source but with no hour we can trust is never « the market of today »: it is said with
  // where its hours were looked for, and the town hall's site.
  const markets = held.filter((m) => m.horaires_aujourd_hui !== marches.NOT_FOUND);
  const hoursMissing = held.filter((m) => m.horaires_aujourd_hui === marches.NOT_FOUND);
  const marketsHeld = markets.filter((m) => !m.pas_tenu && !m.ferie);
  const marketsNot = markets.filter((m) => m.pas_tenu);
  const marketsHoliday = markets.filter((m) => m.ferie);
  const allWeek = marches.apart(nom, now);
  const daysMissing = marches.sansJours(nom);
  // The town hall's page of its markets, else its site when a market's days or hours are missing.
  const townHall = marches.lienMairie(nom) ?? (daysMissing.length || hoursMissing.length ? mairie?.site : undefined);
  // A market with neither a name of its own nor hours is left out: « Marché, heures non données » tells nothing. The
  // town hall's page above stays (Saint-André, 20/11/2026).
  const noHours = hoursMissing.filter((m) => !marches.sansNom(m));
  const noDays = daysMissing.filter((m) => !marches.sansNom(m));
  // A town hall's market says where it comes from, and the date of its page when it gives one.
  // An announced change: the town hall's site and the day of its announcement (« site de la mairie de Saint-Joseph
  // (annonce du 07/12/2026) »), said after « d'après le » as the others.
  const by = (m: marches.Lieu & marches.Exception) =>
    m.annonce ? `site de la mairie ${de(m.commune)} (annonce du ${m.annonce.du})` : m.source === marches.OSM ? undefined : `site de la mairie ${de(m.commune)}${m.source.date ? ` (page du ${marches.dayMonthYear(m.source.date)})` : ""}`;
  // A market moved by an announcement keeps its page, which gives its place and usual hours, and cites the announcement,
  // which gives its day: both with their date, as the line of the market says « annonce du 07/12/2026 ».
  const listed = [...markets, ...noHours, ...allWeek, ...noDays];
  const announced = markets.flatMap((m) => (m.annonce ? [marches.sourceAnnonce(m.annonce, m.source)] : []));
  const marketSources = [...new Map([...listed.map((m) => m.source), ...announced].map((s) => [s.nom, s])).values()];
  // The prices of another month are not this month's; an order read before its 1st is not in force yet.
  const fuel = l.trafic?.value.carburants;
  const inForce = fuel && phases(fuel, now).vigueur;
  const prices = inForce && inForce.depuis.slice(0, 7) === today.slice(0, 7) ? inForce : undefined;
  // A site's state older than its staff's last round says nothing of now (vie/decheteries.ts).
  const sites = l.dechets && dech.LIVE_COMMUNES.includes(nom) ? dech.sitesNow(l.dechets.value.etats, now).filter((s) => s.commune === nom) : undefined;
  const fresh = sites?.filter((s) => s.a_jour) ?? [];
  const green = fresh.filter((s) => s.accepte.includes("déchets verts")).length;
  const power = l.courant && followed(nom) ? aheadRows(l.courant.value, nom, now) : [];
  // A mairie not read until it agrees: what is said instead (tools/non-repris.ts).
  // Its site did not answer at the last read: said, never left as no cut (tools/courant.ts).
  const powerSilent = l.courant ? injoignable(l.courant.value, nom, localTime(l.courant.fetchedAt), now) : undefined;

  const t = meteo?.mesure?.mesures.temperature;
  const f = meteo?.prevision?.aujourd_hui;
  const bins = col.COMMUNES.includes(nom);
  // What asks to act first, in the order of /aujourdhui's top (web/aujourdhui.ts, urgent()): the water not to drink,
  // the vigilance above green, the cyclone alert, the schools. Said first in the summary and in `avertissement`.
  const dry = avis.filter((n) => n.ne_pas_boire).length;
  const waterText = l.coupures ? (avis.length ? `${waterCount(avis)}${waterSilent ? ` (${waterSilent.court})` : ""}` : waterSilent ? `coupures d'eau : ${waterSilent.court}` : dist?.avis ? noCutSaid(dist.par ?? dist.nom, l.coupures.fetchedAt, now) : "") : "";
  const avertissement = [
    dry ? `Eau à ne pas boire\u00a0: ${dry} avis en cours ${a(nom)}, dans les secteurs nommés par ${dry > 1 ? "les avis" : "l'avis"} (coupures_eau, avec ${dry > 1 ? "leurs liens" : "son lien"}).` : "",
    v?.au_dessus_du_vert ? v.maintenant : "",
    v?.alerte_cyclonique ?? "",
    v?.ecoles && (v.au_dessus_du_vert || v.alerte_cyclonique) ? v.ecoles : "",
  ].filter(Boolean).join(" ") || undefined;
  const resumeText = [
    `${nom}, ${jourEnLettres(now, DAY_FR)}`,
    dry ? waterText : "",
    // Whose weather it is, when not the commune's: the centre's, or the place's own.
    centre ?? (far && meteoDuLieu && w ? `météo ${de(lieu!.nom)}` : ""),
    // A measure of another day (before midnight, or a station silent since) with its day, as the page says it.
    t ? `${t} mesurés ${mesureDite(meteo!.mesure!.heure_mesure, now)} (station ${meteo!.mesure!.station}${ailleurs(meteo!.mesure!, nom)})` : "",
    f?.temperature_min && f.temperature_max
      ? `${forecastAway ? `prévision du centre ${de(nom)}${f.periode ? ` ${f.periode}` : " du jour"}\u00a0: ` : f.periode ? `prévision ${f.periode}\u00a0: ` : "prévision du jour "}${fourchette(f.temperature_min, f.temperature_max)}${f.ciel_en_journee ? `, ${f.ciel_en_journee}` : ""}`
      : "",
    // The alert's own full stop dropped too: the summary's « ; » follows it (23/11/2026).
    v ? `${v.maintenant.replace(/\.$/, "")}${v.alerte_cyclonique ? `, ${v.alerte_cyclonique.replace(/\.$/, "")}` : ""}` : "",
    v?.ecoles ? v.ecoles.replace(/\.$/, "") : "",
    volc?.texte ?? "",
    dry ? "" : waterText,
    // None found is not none held: the agendas read are not all of them, the commune's own site may not be read at all.
    l.agenda
      ? events.length
        ? `${events.length} événement${events.length > 1 ? "s" : ""} aujourd'hui${eventsSaid ? `, ${eventsSaid}` : ""}`
        : `aucun événement trouvé aujourd'hui dans les agendas lus (incomplets)${sitesSaid}${eventsSaid ? `, ${eventsSaid}` : ""}`
      : "",
    region.length ? `${region.length} annonce${region.length > 1 ? "s" : ""} de la Région sur les routes\u00a0: ${inforoute.ordre(region, now).slice(0, 2).map(({ c }) => `«\u00a0${c.titre}\u00a0»`).join(", ")}` : "",
    roads.length ? `${roads.length} info${roads.length > 1 ? "s" : ""} sur les routes ou des blocages` : "",
    // Every notice of today or later the mairie relays, each with every range of its day (tools/courant.ts, shortOf).
    power.map((x) => shortOf(x, now)).join("\u00a0; "),
    // Held today; not held, by an announcement of the town hall; a public holiday, the town hall not having said: never
    // « marché aujourd'hui » for the last two.
    // One level of brackets: « Marché forain du Sud Sauvage de 6 h à 12 h (au lieu du vendredi 25/12) ».
    marketsHeld.length ? `marché aujourd'hui : ${marketsHeld.map((m) => `${m.nom} ${m.horaires_aujourd_hui}`).join(", ")}` : "",
    marketsNot.length ? `pas de marché aujourd'hui : ${marketsNot.map((m) => `${m.nom}, ${m.horaires_aujourd_hui.replace(marches.PAS_CE_JOUR, "")}`).join(", ")}` : "",
    marketsHoliday.length ? `marché, jour férié : ${marketsHoliday.map((m) => `${m.nom}, ${m.horaires_aujourd_hui.replace(marches.JOUR_FERIE, "")}`).join(", ")}` : "",
    prices && fuelShort(prices) ? `carburants (prix maximum) : ${fuelShort(prices)}` : "",
    // « sur 3 à jour » when a site is left out of the count: each site says its own time in `decheteries` (27/11/2026).
    fresh.length ? `déchets verts acceptés dans ${green} déchèterie${green > 1 ? "s" : ""} sur ${fresh.length}${fresh.length < sites!.length ? " à jour" : ""}` : "",
    bins ? `collecte des déchets : le jour de votre rue sur rundata.re/collecte/${col.communeSlug(nom)}` : "",
    "pharmacie de garde : 3237.fr",
  ].filter(Boolean).join("\u00a0; ") + ".";

  const routesIle = l.trafic?.value.medias?.length ? l.trafic.value.medias.slice(0, 3) : undefined;
  const busAlerts = l.commune?.value.bus?.alertes?.length ? l.commune.value.bus.alertes : undefined;
  const calendrier = c ? calendrierDuJour(c) : undefined;
  // Rule 3, part by part: the sources of what the answer holds, never those of a part it leaves empty (06/11/2026,
  // Saint-Paul: the news, the buses, the forest roads, Sainte-Marie's power cuts and the calendar credited, none shown).
  // The commune's copy, its mairie's or its buses' only; a list that names neither is kept whole, never a value credited to no one.
  const commune_ = (keep: string[]) => {
    const all = l.commune?.value.sources ?? [];
    const own = all.filter((x) => keep.includes(x.source));
    return own.length ? own : all;
  };
  const elu = elus.elusDe(nom);
  const shownSources = [
    weatherSources(l.meteo?.value, meteo), l.vigilance ? credits([mf.SOURCE]) : undefined, airSources(!!airHere, l.air?.value.sources), seaPart?.sources,
    prod ? credits([edf.SOURCE]) : undefined,
    road || roads.length || others.length ? l.actualites?.value.sources : undefined,
    routesIle
      ? credits([
          ...(routesIle.some((m) => m.source !== actuSource.SOURCES.prefecture.organisme) ? [actuSource.SOURCES.medias] : []),
          ...(routesIle.some((m) => m.source === actuSource.SOURCES.prefecture.organisme) ? [actuSource.SOURCES.prefecture] : []),
        ])
      : undefined,
    prices ? credits([FUEL_SOURCE]) : undefined,
    region.length ? credits([inforoute.SOURCE]) : undefined,
    l.coupures?.value.sources, agendaSources(shown, l.agenda?.value.sources), calendrier ? l.calendrier?.value.sources : undefined,
    mairie ? commune_([annuaire.SOURCE.nom]) : undefined, busAlerts ? commune_([transit.SOURCE.nom, rt.SOURCE.nom]) : undefined,
    sites?.length ? l.dechets?.value.sources : undefined, volc ? volcanoSources(l.volcan!.value.sources) : undefined, power.length ? l.courant!.value.sources : undefined, marketSources.length ? credits(marketSources) : undefined, credits([sante.ARS_GARDE]),
    elu ? credits([elus.SOURCE]) : undefined,
  ];

  return {
    /** Said first by the assistant, before the day: the water not to drink, the vigilance above green, the cyclone alert. */
    avertissement,
    commune: nom,
    resume: resumeText,
    meteo,
    vigilance: v,
    mer,
    volcan: volc?.bloc,
    air: airHere ? { nature: AIR_NATURE, jour: `${today.slice(8, 10)}/${today.slice(5, 7)}`, diffusion: l.air!.value.diffusion, indice_atmo: airHere.niveau, qualite: airHere.qualite, polluants: airHere.polluants.length ? airHere.polluants : undefined } : undefined,
    electricite: prod
      ? { heure: prod.heure_mesure, ...prodAge(prod, l.electricite!.fetchedAt, now), renouvelable_pct: prod.renouvelable_pct, total_mw: prod.total_mw, signal: l.electricite!.value.meteo_electricite?.maintenant?.signal, signal_mis_a_jour: l.electricite!.value.meteo_electricite?.mis_a_jour }
      : undefined,
    circulation: {
      mesure_des_bouchons: NO_JAMS,
      carte_officielle: "https://www.infotrafic.re/",
      ...inforoute.pourOutils(region, now),
      route_du_littoral: road,
      infos_routes: l.actualites ? roads.slice(0, NEWS_MAX).map(newsRow) : undefined,
      routes_ile: routesIle,
      bus: busAlerts,
    },
    actualites: l.actualites ? others.slice(0, 3).map(newsRow) : undefined,
    coupures_eau: l.coupures
      ? {
          avis: avis.map((n) => ({ titre: n.titre, coupure: n.coupure, secteurs: n.secteurs, secteurs_complets: n.secteurs_complets, ne_pas_boire: n.ne_pas_boire, lien: n.lien })),
          // A name, the distributor whose notices are read; a shared commune read through the CIREST alone names none.
          distributeur: dist?.partage && dist.par ? undefined : dist?.nom,
          // Who publishes the notices read, when not the distributor (the CIREST, a mairie).
          publie_par: dist?.par,
          // Shared between distributors: each with its networks, apart, and the one not read said so (src/eau/distributeurs.ts).
          partage: dist?.partage ? partageLu(nom, { ...dist, partage: dist.partage }) : undefined,
          // When the notices were read, the copy's time and never the call's: « 06/11 14:15 ».
          lus_le: localTime(l.coupures.fetchedAt),
          // Notices not read: the distributor named, and its site when it has one to give (Sudéau's for Saint-Joseph and Le Tampon),
          // said as where its notices are published, never « not read » on a page of the sitemap (23/11/2026).
          note: avis.length || dist?.avis ? undefined
            : !dist ? `Pour les coupures d'eau ${a(nom)}, renseignez-vous auprès de la mairie.`
            : SITES_DISTRIBUTEURS[dist.nom] ? `${nomDit(dist)} publie ses avis de coupure sur son site, rubrique «\u00a0L'eau dans ma commune\u00a0»\u00a0; la mairie peut aussi vous renseigner.`
            : `${nomDit(dist)} prévient ses abonnés des coupures par ses propres avis\u00a0; la mairie peut aussi vous renseigner.`,
          site_distributeur: avis.length || dist?.avis || !dist ? undefined : SITES_DISTRIBUTEURS[dist.nom],
          injoignable: waterSilent && { texte: waterSilent.texte, site: waterSilent.site },
        }
      : undefined,
    evenements_du_jour: l.agenda
      ? {
          liste: shown.map((r) => ({ titre: r.titre, quand: r.quand, lieu: r.lieu, prix: r.prix, statut: r.statut, lien: r.lien, source: r.source })),
          autres: events.length > EVENTS_MAX ? events.length - EVENTS_MAX : undefined,
          outil: events.length > EVENTS_MAX ? "evenements" : undefined,
          page: events.length > EVENTS_MAX ? `${SITE_URL}/evenements` : undefined,
          aucun: events.length ? undefined : "Aucun événement trouvé aujourd'hui dans les agendas que lit rundata.re : ils sont incomplets, ce n'est pas la preuve qu'il ne se passe rien.",
          sites_lus: sitesRead.length ? sitesRead.map((x) => ({ site: x.site, lu_le: localTime(new Date(x.lu_le)), a_jour: x.a_jour })) : undefined,
          injoignable: eventsSilent.length ? { texte: eventsSilent.map((x) => x.texte).join(" "), court: eventsSaid, site: eventsSilent[0].lien } : undefined,
        }
      : undefined,
    calendrier,
    soleil: { lever: hhmm(sun.lever), coucher: hhmm(sun.coucher), note: SOLEIL_NOTE },
    mairie: mairie
      ? {
          ouverte: ferie ? null : open,
          jour_ferie: ferie ? holidayText(ferie) : undefined,
          horaires_aujourd_hui: ferie ? undefined : hoursOn(mairie, now) ?? (open === null ? undefined : MAIRIE_FERMEE),
          // Closed at this hour on a day it opens: when it opens, reopens or closed, as the page says it.
          etat: ferie ? undefined : etatDit(mairie, now),
          adresse: mairie.adresse,
          telephone: mairie.telephone,
          avertissement: HORAIRES_A_SAVOIR,
        }
      : undefined,
    // The RNE's mayor and deputies: their name and office only, with the day of the ministry's file (vie/elus.ts).
    elus: elu
      ? {
          maire: elus.nomDe(elu.maire),
          adjoints: elu.adjoints.map((a) => ({ fonction: elus.fonctionDe(a), nom: elus.nomDe(a) })),
          donnees_du: elus.MIS_A_JOUR,
        }
      : undefined,
    coupures_electricite: power.length || powerSilent ? { avis: power.length ? power : undefined, injoignable: powerSilent && { texte: powerSilent.texte, site: powerSilent.site } } : undefined,
    marches_du_jour: markets.length || noHours.length || allWeek.length || noDays.length || townHall
      ? {
          liste: markets.map((m) => ({ nom: m.nom, horaires_aujourd_hui: m.horaires_aujourd_hui, pas_tenu: m.pas_tenu, ferie: m.ferie, adresse: m.adresse ?? undefined, lien: m.annonce?.lien ?? m.lien, carte: m.osm, source: m.source.nom, d_apres: by(m) })),
          permanents: allWeek.length ? allWeek.map((m) => ({ nom: m.nom, horaires: m.horaires, horaires_aujourd_hui: m.horaires_aujourd_hui, adresse: m.adresse ?? undefined, lien: m.lien, carte: m.osm, source: m.source.nom, d_apres: by(m) })) : undefined,
          heures_non_trouvees: noHours.length ? noHours.map((m) => ({ nom: m.nom, manque: `heures non données ${marches.cherchesDans(m)}${m.ferie ? `\u00a0; ${marches.FERIE} (${m.ferie})` : ""}`, adresse: m.adresse ?? undefined, lien: m.lien, carte: m.osm })) : undefined,
          jours_non_trouves: noDays.length ? noDays.map((m) => ({ nom: m.nom, manque: `jours et heures non donnés ${marches.cherchesDans(m)}`, adresse: m.adresse ?? undefined, lien: m.lien, carte: m.osm })) : undefined,
          mairie: townHall ? { texte: `Jours et horaires des marchés : site de la mairie ${de(nom)}`, site: townHall } : undefined,
          avertissement: MARKETS_NOT_ALL,
        }
      : undefined,
    decheteries: sites
      ? {
          sites: sites.map((s) => ({
            nom: s.nom,
            // An old state says its time in `etat`: not twice.
            mis_a_jour: s.a_jour ? s.mis_a_jour : undefined,
            // Its intercommunality not answering: « non disponible », as annuaire_services_publics says.
            etat: dech.unread(s, l.dechets?.value.absents) ? "non disponible" : s.a_jour ? "à jour" : s.mis_a_jour ? `dernière mise à jour à ${s.mis_a_jour}, à vérifier sur place` : "pas de mise à jour",
            accepte: s.a_jour ? s.accepte : undefined,
            benne_pleine: s.a_jour ? s.refuse : undefined,
          })),
          page: `${SITE_URL}/decheteries#${anchorOf(nom)}`,
        }
      : undefined,
    // The days change from a street to the next: the commune's page, never « collecte aujourd'hui ».
    collecte_dechets: bins ? { texte: `Collecte des déchets : le jour de votre rue sur rundata.re/collecte/${col.communeSlug(nom)}.`, page: `${SITE_URL}/collecte/${col.communeSlug(nom)}` } : undefined,
    carburants: prices ? { prix_maximum: fuelShort(prices) || undefined, prix_maximums: prices.produits.map(priceLine), depuis: prices.depuis, a_savoir: FUEL_NOTE, lien: fuel!.lien } : undefined,
    pharmacie_de_garde: { site: sante.GARDE.site, telephone: sante.GARDE.telephone, quand: sante.GARDE.quand, a_savoir: NO_DUTY },
    non_inclus: out.length ? out : undefined,
    sources: sourcesOf(shownSources),
  };
}

/**
 * The summary with a note on the place asked set after its opening (the commune and the day, and the water not to drink
 * when it is said): « Saint-Paul, samedi 24 octobre. Plusieurs lieux… Météo de… ».
 */
export function apresAlertes(resume: string, note: string, eau: boolean): string {
  const parts = resume.split("\u00a0; ");
  const head = parts.slice(0, eau ? 2 : 1).join("\u00a0; ").replace(/\.$/, "");
  const rest = parts.slice(eau ? 2 : 1).join("\u00a0; ");
  return rest ? `${head}. ${note} ${rest[0].toUpperCase()}${rest.slice(1)}` : `${head}. ${note}`;
}

/** The commune of a place, and its own weather page when it has one (the principal one's, for a page sent there). */
export function placeOf(lieu: string): { commune: PlacePage; place: PlacePage; res: NonNullable<ReturnType<typeof resolvePlace>> } | undefined {
  const res = resolvePlace(lieu);
  const commune = res && COMMUNES.find((p) => p.nom === res.lieu.commune);
  if (!res || !commune) return undefined;
  const own = PAGES.find((p) => p.place.nom === res.lieu.nom && p.place.commune === res.lieu.commune);
  // A page sent to another's for good (places.ts `PRINCIPAL`, L'Hermitage to Saint-Gilles-les-Bains): the weather and
  // the name of the page shown there, never a copy the site no longer builds.
  const shown = own && PRINCIPAL[own.slug] ? pageOf(PRINCIPAL[own.slug]) ?? own : own;
  return { commune, place: shown ?? commune, res };
}

/**
 * « La Réunion » asked as the place of the day's summary, which is a commune's (24/11/2026: « Lieu introuvable à La
 * Réunion : « La Réunion » » until then): the communes, each with its day's page, and the tools that answer for the whole
 * island.
 */
export function dayOfTheIsland() {
  return text({
    resume: `Le résumé du jour se fait par commune\u00a0: donner l'une des ${COMMUNES.length} communes de La Réunion (Saint-Denis, Saint-Paul, Saint-Pierre, Le Tampon…), ou un lieu, rapporté à sa commune.`,
    communes: COMMUNES.map((p) => ({ nom: p.nom, lien: `${SITE_URL}/aujourdhui/${p.slug}` })),
    toute_l_ile: ["vigilance_meteo", "meteo_actuelle", "prevision_meteo", "actualites", "evenements", "electricite", "volcan_seismes"],
  });
}

/** A copy a view may bring up to date after its answer. */
export interface Stale {
  key: string;
  build: () => Promise<unknown>;
  /** Its age, ms; Infinity without a copy. */
  age: number;
  /** Built by another revision of its family (cache.ts, `outdated`). */
  outdated?: boolean;
  /** What its build took where it was built, from its copy. */
  cost?: number;
  /** When its copy was built, ms. */
  builtAt?: number;
  /** When its last build failed, ms (cache.ts `echec`): until the breaker closes, its copy is served without one. */
  failedAt?: number;
}

/**
 * What the builds one view starts after its answer (`refresh`) may take together, estimated. A view of the home page
 * after deploys that raised several families started five tiles' builds together (sport, events, buses, cyclones,
 * bikes: about 100 subrequests after the answer, 06/11/2026 21:06), and the handball's pages were refused for the
 * budget. The other builds wait for the next views, their copy served meanwhile.
 */
export const AFTER_ANSWER_CAP = 60;

/**
 * Brings these copies up to date after the answer: every one of another revision, then the oldest of the others. After
 * a deploy that raised several families, a page seldom seen would otherwise take a view for each: on 26/10/2026, the
 * first view of /aujourdhui/le-tampon after the deploy rebuilt the electricity's copy, and the events stayed « Se met à
 * jour » until the next one, eleven minutes later. Each only while what its build took (the most of `costOf` and its
 * copy's, else `unknown`) is left, counted with the builds started before it, and within AFTER_ANSWER_CAP with them:
 * one that does not fit waits for a later view. The first always goes within what is left, past the cap if it is
 * dearer, so that none waits for ever. One whose last build failed a moment ago is left out, not counted: the cache
 * would serve its copy without building it (cache.ts, the breaker). Those of another revision go in the order of their
 * last try, the longest ago first, so that one that keeps failing does not stay first. The keys of the builds started.
 */
export function refresh(cache: Cache, stale: Stale[], background: Background, unknown: number, now = Date.now()): string[] {
  const due = stale.filter((s) => s.failedAt == null || now - s.failedAt >= breakerMs(FRESH_SECONDS));
  const tried = (s: Stale) => s.failedAt ?? s.builtAt ?? 0;
  const oldest = due.filter((s) => !s.outdated).sort((a, b) => b.age - a.age)[0];
  let room = left();
  let planned = 0;
  const started: string[] = [];
  for (const s of [...due.filter((x) => x.outdated).sort((a, b) => tried(a) - tried(b)), ...(oldest ? [oldest] : [])]) {
    const cost = Math.max(costOf(s.key) ?? 0, s.cost ?? 0) || unknown;
    if (cost > room || (started.length > 0 && planned + cost > AFTER_ANSWER_CAP)) continue;
    room -= cost;
    planned += cost;
    started.push(s.key);
    // Once the response is given (budget.ts `afterAnswer`): the page's own reads first.
    background(afterAnswer(() => apart(() => cache.get(s.key, FRESH_SECONDS, () => measured(s.key, s.build)))).catch((err) => console.error(`page ${s.key} : rafraîchissement impossible`, why(err))));
  }
  return started;
}

/** The vigilance, or null when Météo-France does not answer or it is not plugged in. */
function vigilanceOf(cache: Cache): Promise<Cached<mf.Vigilance> | null> {
  return mf.enabled() ? mf.vigilance(cache).catch((err) => (console.error(`source ${mf.SOURCE.id} indisponible:`, why(err)), null)) : Promise.resolve(null);
}

/**
 * Reads the copies of the commune's summary, keeps those recent enough, names the others, and brings them up to date
 * after the answer when `background` is given (`refresh`), as the tiles are: one kept but older than FRESH_SECONDS
 * too, else it would stay as it is until it is too old to keep (31/10/2026: the electricity of 05:45 at 06:12 in the
 * summary, 06:05 on its page; two water notices where the tool said one). `vigilance`: the
 * vigilance as the caller has it already (a page waits for it only a moment), else it is read here. `held`: the
 * copies the caller has already (a page builds its weather), neither read again nor refreshed here.
 */
/**
 * No notice read: « pas d'avis », never « pas de coupure », with who publishes the notices read and when they were read
 * (wording validated on 22/11/2026), as the tool coupures_eau and the page /coupures-eau say it. The day with the hour when the
 * copy is not of today.
 */
export function noCutSaid(publisher: string, readAt: Date, now: Date): string {
  const [day, hour] = localTime(readAt).split(" ");
  const at = day === localTime(now).split(" ")[0] ? `à ${hour}` : `le ${day} à ${hour}`;
  return `pas d'avis de coupure récent ou à venir ${deNom(publisher)}, lu ${at}`;
}


/** « à 15:30 » for a measure of today (`heure_mesure`, « 30/12 15:30 »), « le 30/12 à 15:30 » for one of another day. */
function mesureDite(heure: string, now: Date): string {
  const [jour, temps] = heure.split(" ");
  if (!temps) return `à ${jour}`;
  return jour === localTime(now).split(" ")[0] ? `à ${temps}` : `le ${jour} à ${temps}`;
}
export async function readCopies(cache: Cache, commune: PlacePage, place: PlacePage, now: Date, background?: Background, vigilance?: Promise<Cached<mf.Vigilance> | null>, held: Partial<Record<Part, Cached<any> | null>> = {}) {
  const parts = Object.entries(copiesOf(commune, place)).filter((e): e is [Part, Copy] => !!e[1]);
  // One read each, as long as the invocation has subrequests left.
  const budget = left();
  let reads = 0;
  const [peeked, vig] = await Promise.all([
    Promise.all(parts.map(([name, c]) => (name in held ? Promise.resolve(held[name] ?? undefined) : reads++ < budget ? cache.peek<any>(c.key, now.getTime() - FRESH_SECONDS * 1000).catch(() => undefined) : Promise.resolve(undefined)))),
    vigilance ?? vigilanceOf(cache),
  ]);
  const copies: ResumeCopies = { vigilance: vig };
  const leftOut: LeftOut[] = [];
  const due: Stale[] = [];
  parts.forEach(([name, c], i) => {
    const copy = peeked[i];
    // Built by another revision: left out, however recent, and brought up to date first (`UPDATING`).
    if (copy?.outdated) {
      leftOut.push({ partie: c.nom, raison: UPDATING, outil: c.outil, page: `${SITE_URL}${c.page}` });
      if (!(name in held) && !c.cron) due.push({ key: c.key, build: () => c.build(cache, now), age: Infinity, outdated: true, cost: copy.cost, builtAt: copy.fetchedAt.getTime(), failedAt: copy.failedAt });
      return;
    }
    if (usable(c, copy, now)) {
      (copies as Record<string, unknown>)[name] = copy;
      // The answer says how fresh it is from what it was served (tools/fraicheur.ts): these copies.
      noteLecture({ key: c.key, fetchedAt: copy.fetchedAt.getTime(), stale: false, freshSeconds: FRESH_SECONDS });
      const age = now.getTime() - copy.fetchedAt.getTime();
      if (!(name in held) && !c.cron && age >= FRESH_SECONDS * 1000) due.push({ key: c.key, build: () => c.build(cache, now), age, cost: copy.cost, builtAt: copy.fetchedAt.getTime(), failedAt: copy.failedAt });
      return;
    }
    leftOut.push({ partie: c.nom, raison: copy ? `copie de ${localTime(copy.fetchedAt)}, trop ancienne` : "pas de copie récente", outil: c.outil, page: `${SITE_URL}${c.page}` });
    if (!(name in held) && (!c.cron || !copy)) due.push({ key: c.key, build: () => c.build(cache, now), age: copy ? now.getTime() - copy.fetchedAt.getTime() : Infinity, cost: copy?.cost, builtAt: copy?.fetchedAt.getTime(), failedAt: copy?.failedAt });
  });
  if (!vig) leftOut.push({ partie: "vigilance", raison: mf.enabled() ? "Météo-France ne répond pas" : "vigilance non branchée", outil: "vigilance_meteo", page: `${SITE_URL}/vigilance` });
  return { copies, leftOut, refreshed: background ? refresh(cache, due, background, COST_UNKNOWN, now.getTime()) : [] };
}

/** The short answer, the tool's default (Claude's directory asks for frugal answers): what it leaves out, and where. */
export const COURT = "Réponse courte : sans la liste de ce qu'accepte chaque déchèterie, ni le prix de chaque carburant, ni la liste des adjoints au maire. Le détail : rappeler l'outil avec detail, ou la page de la journée de la commune (lien).";

/**
 * The summary without its long lists, every warning and every link kept. Its sources, half of the answer, keep their
 * name and licence, what the rule « Citer » of the instructions asks for; their attributions are in the answer with detail.
 */
export function court(r: Resume) {
  const fuel = r.carburants && (({ prix_maximums: _, ...c }) => c)(r.carburants);
  return {
    ...r,
    decheteries: r.decheteries && { ...r.decheteries, sites: r.decheteries.sites.map(({ accepte: _, ...s }) => s) },
    carburants: fuel,
    elus: r.elus && (({ adjoints, ...e }) => ({ ...e, adjoints_au_maire: adjoints.length }))(r.elus),
    sources: r.sources.map(({ source, licence }) => ({ source, licence })),
    detail: COURT,
  };
}

/**
 * The weather's copy made before midnight: refused without waiting for its refresh (web/data.ts `OldCopy`). One older
 * than METEO_MAX_MIN, which usable() leaves out: the island's copy in KV waited for as when the data center has none.
 */
const VEILLE_REFUSEE = { afterMs: Infinity, waitMs: 0, uselessAfterMs: METEO_MAX_MIN * 60_000 };

/** The copy of the island's stations, that of /meteo (web/data.ts buildHome): every station that measured. */
export const STATIONS_KEY = "web:meteo";
/** The forecast alone, said in `non_inclus` when the measure comes from the island's stations (`fromStations`). */
export const PREVISION_NOM = "prévision météo";
/** How many of the nearest stations `fromStations` ranks, of the 150 or so of the island (CPU: fit for each). */
const NEAREST_STATIONS = 40;

/** A station of the island's copy, as its observation (tools/meteo.ts): the units its network gives. */
function readingsOf(s: StationNow): Reading[] {
  const mf = s.source === "meteofrance";
  const out: Reading[] = [];
  const add = (variable: string, valeur: number | undefined, unite: string, nature: Reading["nature"] = "mesure") => {
    if (valeur != null) out.push({ variable, valeur, unite, nature });
  };
  add("temperature", s.temperature, "°C");
  // A METAR's humidity is computed from its dew point (providers/metar.ts).
  add("humidite", s.humidite, "%", s.source === "metar" ? "derive" : "mesure");
  add("vent_moyen", s.vent, "km/h");
  add("vent_direction", s.direction, "° (d'où vient le vent)");
  add("rafales", s.rafales, "km/h");
  add("pluie_6min", s.pluie_6min, mf ? "mm en 6 min" : "mm");
  add("pluie_1h", s.pluie_1h, mf ? "mm en 1 h" : "mm");
  return out;
}

/**
 * The weather measured at `at`, from the copy of the island's stations, when the place's copy is too old to give
 * (24/11/2026, Saint-Philippe at 12:50: its copy of 11:20 left out, while meteo_actuelle gave Le Baril measured at
 * 12:42). A read of that copy, never of a source: its stations ranked as meteo_actuelle ranks them (fit, mieux), an
 * amateur one left out, as one whose measure is older than OLD_MINUTES; each said with its time, its distance and how
 * well it speaks for the place. Null when that copy is too old as well, or the invocation has no subrequest left.
 */
export async function fromStations(cache: Cache, at: Place, now: Date): Promise<Cached<PlaceData> | null> {
  if (left() < 1) return null;
  const copy = await cache.peek<HomeData>(STATIONS_KEY, now.getTime() - FRESH_SECONDS * 1000, ISLAND_PEEK_MS).catch(() => undefined);
  if (!copy || now.getTime() - copy.fetchedAt.getTime() > METEO_MAX_MIN * 60_000) return null;
  const ranked = (copy.value.toutes ?? copy.value.stations)
    .filter((s) => !s.amateur && !amateur(s.source) && now.getTime() - Date.parse(s.time) <= OLD_MINUTES * 60_000)
    // The nearest NEAREST_STATIONS only, ranked: a station farther than they are does not come first (fit counts the km).
    .map((s) => ({ s, km: distanceKm(at.lon, at.lat, s.lon, s.lat) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, NEAREST_STATIONS)
    .map(({ s }) => ({ s, f: fit(at, { source: s.source, id: s.id ?? s.nom, nom: s.nom, lon: s.lon, lat: s.lat, altitude_m: s.altitude_m, variables: [] }) }))
    .sort((a, b) => mieux(a.f, b.f));
  // The station the summary names (enTete: with a temperature, the first « bonne », else « moyenne »), alone: weather()
  // gives that one only, and its commune (communeAt, about 0,3 ms off Météo-France's network) is looked up for it only.
  const warm = ranked.filter(({ s }) => s.temperature != null);
  const head = warm.find(({ f }) => f.pertinence === "bonne") ?? warm.find(({ f }) => f.pertinence !== "faible") ?? warm[0];
  if (!head) return null;
  const { s, f } = head;
  const { avertissements, score: _score, versant: _versant, ecart_altitude_m: _ecart, ...rest } = f;
  const t = measuredAt(new Date(s.time), now);
  const station: StationAnswer = {
    station: s.nom,
    commune: stationCommune({ source: s.source, id: s.id ?? "", lon: s.lon, lat: s.lat }),
    source: s.source,
    nature: natureStation(s.source),
    altitude_m: s.altitude_m,
    heure_mesure: t.heure_mesure,
    age_min: t.age_min,
    mesures: Object.fromEntries(readingsOf(s).map((r) => [r.variable, show(r)])),
    ...rest,
    avertissements: [...avertissements, ...(s.stale ? ["Source momentanément injoignable : dernière valeur connue."] : [])],
  };
  const stations = [station];
  noteLecture({ key: STATIONS_KEY, fetchedAt: copy.fetchedAt.getTime(), stale: false, freshSeconds: FRESH_SECONDS });
  return { value: { meteo: { resume: "", stations, sources: copy.value.sources } }, fetchedAt: copy.fetchedAt, stale: false };
}

/**
 * How long the call waits for the refresh of a weather copy older than FRESH_SECONDS, ms: then the copy as it is, its
 * measure dated, its refresh going on after the answer. The wait of /aujourdhui/<commune> for an assistant that answers
 * someone now (web/site.ts HOME_READER_WAIT_MS, `ownWaits`). It waited WAIT_MS (4 s): from 17 to 24/11/2026 (Analytics
 * Engine), the 126 calls that built nothing answered in 9 ms in the middle, the 73 that built one copy in 1,252 ms, and
 * the 72 that built six or more in 4,199 ms, the wait's end.
 */
export const RESUME_REFRESH_WAIT_MS = 800;
/**
 * How long the call waits for the build of a weather copy this data center has none of, ms (web/site.ts
 * LIVE_READER_WAIT_MS): past it, the weather is left out, said in `non_inclus` with meteo_actuelle, and its build goes on
 * after the answer for the next call.
 */
export const RESUME_BUILD_WAIT_MS = 1300;

/**
 * The parts an answer of resume_du_jour left out (`non_inclus`), for its point in Analytics Engine (blob12, server.ts):
 * how often the weather is missing, read over days (24/11/2026). Their names only, never the place nor a value.
 */
export function partiesLaissees(r: { content?: { type: string; text?: string }[] }): string | undefined {
  try {
    const a = JSON.parse(r.content?.find((c) => c.type === "text")?.text ?? "") as { non_inclus?: { partie: string }[] };
    return a.non_inclus?.length ? a.non_inclus.map((x) => x.partie).join(", ").slice(0, 200) : undefined;
  } catch {
    return undefined;
  }
}

/** `detail` false (the tool's default): the short answer, court(); the page reads resume() whole. */
export async function resumeDuJour(cache: Cache, lieu: string, now = new Date(), background?: Background, detail = true) {
  if (wholeIsland(lieu)) return dayOfTheIsland();
  const found = placeOf(lieu);
  if (!found) return notFound(lieu);
  const { commune, place, res } = found;
  // The weather as /aujourdhui has it (web/site.ts): built when it has no copy, and one older than FRESH_SECONDS
  // refreshed, waited for a moment as by an assistant reading the page. Read as kept, it was 20 to 30 min older than
  // the page's (31/10/2026, Le Tampon: 21,1 °C measured at 05:48 in the tool, 19,9 °C at 06:06 on the page).
  const vigilance = vigilanceOf(cache);
  // A copy made before midnight is refused at once, its refresh going on after the answer: usable() would leave it out
  // all the same. On 16/11/2026 at 05:17, Saint-Louis's, 958 min old, was waited for 4 s and then left out (4,207 ms).
  const weatherOf = (p: PlacePage) =>
    snapshot(cache, `web:lieu:${p.slug}`, () => buildPlace(cache, p, now), background ?? (() => undefined), now, RESUME_REFRESH_WAIT_MS, true, withoutForecast, VEILLE_REFUSEE, RESUME_BUILD_WAIT_MS).catch(() => null);
  // A place without a weather page of its own (a lieu-dit, a beach): its own weather, built as a page's (buildPlace:
  // meteo_actuelle and prevision_meteo at the place asked), under its own key. The commune's centre's only for what that
  // build lacks, said so (Grand Coude, 06/11/2026: the coast's 24,9 °C for a place at 1 121 m, whose station read 16,4 °C).
  const asked = place === commune && normalize(res.lieu.nom) !== normalize(commune.nom) ? res.lieu : undefined;
  const here = asked ? await weatherOf({ slug: slugify(`${asked.nom} ${asked.commune}`), nom: asked.nom, lieu, place: asked, commune: false }) : null;
  const centre = !here?.value.meteo || !here.value.prevision ? await weatherOf(place) : null;
  const meteo = !here?.value.meteo ? centre
    : here.value.prevision || !centre?.value.prevision ? here
    : { ...here, value: { ...here.value, prevision: centre.value.prevision } };
  const meteoDuLieu = !here?.value.meteo ? undefined : meteo === here ? "tout" as const : "mesure" as const;
  const [{ copies, leftOut }, routes] = await Promise.all([
    readCopies(cache, commune, place, now, background, vigilance, { meteo }),
    inforoute.enVigueur(cache, now),
  ]);
  copies.inforoute = inforoute.deLaCommune(routes, commune.nom);
  // The place's copy too old, or out of date by its revision: the measure from the island's stations, as meteo_actuelle
  // gives it, and only the forecast left out.
  const gone = copies.meteo ? -1 : leftOut.findIndex((x) => x.partie === METEO_NOM);
  const stations = gone >= 0 ? await fromStations(cache, asked ?? place.place, now) : null;
  if (stations) {
    copies.meteo = stations;
    leftOut[gone] = { ...leftOut[gone], partie: PREVISION_NOM, outil: "prevision_meteo" };
  }
  // A place with a weather page of its own (Maïdo, Hell-Bourg): its weather is its own, named so, never the commune's
  // (20/11/2026: the Maïdo's 9 °C given as Saint-Paul's).
  const propre = place !== commune ? { nom: place.nom, lon: place.place.lon, lat: place.place.lat } : undefined;
  const r = resume(commune, copies, now, leftOut, asked ?? propre, asked ? (stations ? "tout" : meteoDuLieu) : propre && "tout");
  // A place found on part of its name (« Maurice », Fond Maurice at Les Avirons) or one of several of that name: said
  // after the commune and the day, and after the water not to drink, never before an alert (20/11/2026).
  const said = placeWarning(lieu, res);
  const day = said ? { ...r, resume: apresAlertes(r.resume, said, !!r.avertissement?.startsWith("Eau à ne pas boire")) } : r;
  // Cited by its page, « La journée d'une commune », which shows what the answer says (23/11/2026; the commune's page
  // before, which says other things): `lien` and `citer` take it from `page` (citer.ts).
  const page = `${SITE_URL}/aujourdhui/${commune.slug}`;
  return text({ ...(day.avertissement && { avertissement: day.avertissement }), lieu: placeBlock(lieu, res), ...(detail ? day : court(day)), page });
}
